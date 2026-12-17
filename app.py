import json, os, re, sqlite3, urllib.error, urllib.request
from dotenv import load_dotenv
from flask import Flask, g, jsonify, redirect, request, session, url_for
from authlib.integrations.flask_client import OAuth
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import check_password_hash, generate_password_hash

load_dotenv()
app = Flask(__name__, static_folder="static", static_url_path="/static")
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)
app.secret_key = os.environ.get("SECRET_KEY", "change-moi")
app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax",
                  SESSION_COOKIE_SECURE=os.environ.get("RENDER") is not None)
DB = os.path.join(os.path.dirname(__file__), "xix.db")
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

CONSIGNES = {
    "creer": "Tu es XIX, un assistant qui transforme une idée en projet concret. Réponds en français, de façon claire et structurée.",
    "image": "Tu es XIX Image. Aide à créer des images : propose un prompt détaillé et précis (style, lumière, cadrage) pour l'idée donnée.",
    "3d": "Tu es XIX 3D. Aide à créer des modèles 3D : propose la structure, les formes, les matériaux et, si demandé, un script Blender Python (bpy).",
}


def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def close_db(_):
    c = g.pop("db", None)
    if c:
        c.close()


with sqlite3.connect(DB) as c:
    c.executescript("""
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL,
      name TEXT, pw TEXT, provider TEXT DEFAULT 'email');
    CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, uid INTEGER NOT NULL,
      mode TEXT, role TEXT, content TEXT, ts DATETIME DEFAULT CURRENT_TIMESTAMP);""")


def user():
    uid = session.get("uid")
    if not uid:
        return None
    return db().execute("SELECT id,email,name,provider FROM users WHERE id=?", (uid,)).fetchone()


def login_as(email, name, provider):
    email = email.lower()
    row = db().execute("SELECT id FROM users WHERE email=?", (email,)).fetchone()
    if row:
        uid = row["id"]
    else:
        uid = db().execute("INSERT INTO users(email,name,provider) VALUES(?,?,?)",
                           (email, name or email.split("@")[0], provider)).lastrowid
        db().commit()
    session.clear()
    session["uid"] = uid


# ---------- Comptes email ----------
@app.post("/api/register")
def register():
    d = request.get_json(force=True)
    email, pw, name = (d.get("email") or "").strip().lower(), d.get("password") or "", (d.get("name") or "").strip()
    if not EMAIL.match(email):
        return jsonify(error="Email invalide."), 400
    if len(pw) < 8:
        return jsonify(error="Mot de passe : 8 caractères minimum (lettres, chiffres et symboles acceptés)."), 400
    if db().execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
        return jsonify(error="Un compte existe déjà avec cet email."), 409
    uid = db().execute("INSERT INTO users(email,name,pw) VALUES(?,?,?)",
                       (email, name or email.split("@")[0], generate_password_hash(pw))).lastrowid
    db().commit()
    session.clear()
    session["uid"] = uid
    return jsonify(ok=True)


@app.post("/api/login")
def login():
    d = request.get_json(force=True)
    row = db().execute("SELECT id,pw FROM users WHERE email=?", ((d.get("email") or "").strip().lower(),)).fetchone()
    if not row or not row["pw"] or not check_password_hash(row["pw"], d.get("password") or ""):
        return jsonify(error="Email ou mot de passe incorrect."), 401
    session.clear()
    session["uid"] = row["id"]
    return jsonify(ok=True)


@app.post("/api/logout")
def logout():
    session.clear()
    return jsonify(ok=True)


@app.get("/api/me")
def me():
    u = user()
    prov = {"google": bool(os.environ.get("GOOGLE_CLIENT_ID")), "microsoft": bool(os.environ.get("MS_CLIENT_ID"))}
    return jsonify(user=dict(u) if u else None, providers=prov)


# ---------- Google & Microsoft (OAuth / OpenID Connect) ----------
oauth = OAuth(app)
if os.environ.get("GOOGLE_CLIENT_ID"):
    oauth.register("google", client_id=os.environ["GOOGLE_CLIENT_ID"],
                   client_secret=os.environ.get("GOOGLE_CLIENT_SECRET"),
                   server_metadata_url="https://accounts.google.com/.well-known/openid-configuration",
                   client_kwargs={"scope": "openid email profile"})
if os.environ.get("MS_CLIENT_ID"):
    oauth.register("microsoft", client_id=os.environ["MS_CLIENT_ID"],
                   client_secret=os.environ.get("MS_CLIENT_SECRET"),
                   server_metadata_url="https://login.microsoftonline.com/common/v2.0/.well-known/openid-configuration",
                   client_kwargs={"scope": "openid email profile", "claims_options": {"iss": {"essential": False}}})


@app.get("/login/<prov>")
def social_login(prov):
    if prov not in ("google", "microsoft") or not hasattr(oauth, prov):
        return redirect("/?error=Connexion+" + prov.capitalize() + "+pas+encore+activée+sur+le+serveur+(clés+manquantes).")
    return getattr(oauth, prov).authorize_redirect(url_for("social_callback", prov=prov, _external=True))


@app.get("/auth/<prov>")
def social_callback(prov):
    try:
        info = getattr(oauth, prov).authorize_access_token()["userinfo"]
        email = info.get("email") or info.get("preferred_username")
        if not email:
            raise ValueError("pas d'email")
        login_as(email, info.get("name"), prov)
    except Exception:
        return redirect("/?error=Connexion+" + prov + "+échouée")
    return redirect("/")


# ---------- IA ----------
@app.post("/api/chat")
def chat():
    u = user()
    if not u:
        return jsonify(error="Connecte-toi d'abord."), 401
    d = request.get_json(force=True)
    mode, text = d.get("mode", "creer"), (d.get("message") or "").strip()
    if mode not in CONSIGNES or not text:
        return jsonify(error="Demande vide."), 400
    key = os.environ.get("OPENROUTER_KEY")
    if not key:
        return jsonify(error="OPENROUTER_KEY manquante dans le fichier .env."), 500
    hist = db().execute("SELECT role,content FROM messages WHERE uid=? AND mode=? ORDER BY id DESC LIMIT 10",
                        (u["id"], mode)).fetchall()[::-1]
    msgs = [{"role": "system", "content": CONSIGNES[mode]}] + [dict(h) for h in hist] + [{"role": "user", "content": text}]
    req = urllib.request.Request("https://openrouter.ai/api/v1/chat/completions",
        data=json.dumps({"model": os.environ.get("XIX_MODEL", "openai/gpt-4o-mini"), "messages": msgs}).encode(),
        headers={"Authorization": "Bearer " + key, "Content-Type": "application/json", "X-Title": "XIX"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            out = json.load(r)["choices"][0]["message"]["content"]
    except Exception as e:
        return jsonify(error=f"Erreur du service IA : {e}"), 502
    for role, content in (("user", text), ("assistant", out)):
        db().execute("INSERT INTO messages(uid,mode,role,content) VALUES(?,?,?,?)", (u["id"], mode, role, content))
    db().commit()
    return jsonify(reply=out)


@app.get("/api/history")
def history():
    u = user()
    if not u:
        return jsonify(error="Non connecté."), 401
    rows = db().execute("SELECT mode,role,content,ts FROM messages WHERE uid=? ORDER BY id", (u["id"],)).fetchall()
    return jsonify(messages=[dict(r) for r in rows])


@app.post("/api/history/clear")
def clear_history():
    u = user()
    if u:
        db().execute("DELETE FROM messages WHERE uid=?", (u["id"],))
        db().commit()
    return jsonify(ok=True)


@app.get("/")
def index():
    return app.send_static_file("index.html")


if __name__ == "__main__":
    app.run(debug=os.environ.get("FLASK_DEBUG", "0") == "1", host="127.0.0.1", port=5000)
