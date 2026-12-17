import json, os, urllib.request
from dotenv import load_dotenv
from flask import Flask, jsonify, request

load_dotenv()
app = Flask(__name__, static_folder="static", static_url_path="/static")
SB = os.environ.get("SUPABASE_URL", "").rstrip("/")
ANON = os.environ.get("SUPABASE_ANON_KEY", "")
SERVICE = os.environ.get("SUPABASE_SERVICE_KEY", "")

CONSIGNES = {
    "creer": "Tu es XIX, un assistant qui transforme une idée en projet concret. Réponds en français, de façon claire et structurée.",
    "image": "Tu es XIX Image. Aide à créer des images : propose un prompt détaillé et précis (style, lumière, cadrage) pour l'idée donnée.",
    "3d": "Tu es XIX 3D. Aide à créer des modèles 3D : propose la structure, les formes, les matériaux et, si demandé, un script Blender Python (bpy).",
}


def sb(path, method="GET", body=None, token=None, key=None, extra=None):
    key = key or ANON
    h = {"apikey": key, "Authorization": "Bearer " + (token or key), "Content-Type": "application/json"}
    h.update(extra or {})
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(SB + path, data=data, headers=h, method=method)
    with urllib.request.urlopen(req, timeout=20) as r:
        t = r.read()
        return json.loads(t) if t else None


def current_user():
    tok = (request.headers.get("Authorization") or "")[7:]
    if not tok:
        return None
    try:
        u = sb("/auth/v1/user", token=tok)
    except Exception:
        return None
    return u if u and u.get("id") else None


@app.get("/api/config")
def config():
    return jsonify(url=SB, anon=ANON)


@app.post("/api/chat")
def chat():
    u = current_user()
    if not u:
        return jsonify(error="Connecte-toi d'abord."), 401
    d = request.get_json(force=True)
    mode, text = d.get("mode", "creer"), (d.get("message") or "").strip()
    if mode not in CONSIGNES or not text:
        return jsonify(error="Demande vide."), 400
    key = os.environ.get("OPENROUTER_KEY")
    if not key:
        return jsonify(error="OPENROUTER_KEY manquante sur le serveur."), 500
    try:
        hist = sb(f"/rest/v1/messages?uid=eq.{u['id']}&mode=eq.{mode}&order=id.desc&limit=10&select=role,content",
                  key=SERVICE)[::-1]
    except Exception as e:
        return jsonify(error=f"Base de données Supabase injoignable : {e}"), 502
    msgs = [{"role": "system", "content": CONSIGNES[mode]}] + hist + [{"role": "user", "content": text}]
    req = urllib.request.Request("https://openrouter.ai/api/v1/chat/completions",
        data=json.dumps({"model": os.environ.get("XIX_MODEL", "openai/gpt-4o-mini"), "messages": msgs}).encode(),
        headers={"Authorization": "Bearer " + key, "Content-Type": "application/json", "X-Title": "XIX"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            out = json.load(r)["choices"][0]["message"]["content"]
    except Exception as e:
        return jsonify(error=f"Erreur du service IA : {e}"), 502
    try:
        sb("/rest/v1/messages", "POST", [
            {"uid": u["id"], "mode": mode, "role": "user", "content": text},
            {"uid": u["id"], "mode": mode, "role": "assistant", "content": out}],
            key=SERVICE, extra={"Prefer": "return=minimal"})
    except Exception:
        pass  # la réponse est quand même renvoyée
    return jsonify(reply=out)


@app.get("/api/history")
def history():
    u = current_user()
    if not u:
        return jsonify(error="Non connecté."), 401
    rows = sb(f"/rest/v1/messages?uid=eq.{u['id']}&order=id&select=mode,role,content,ts", key=SERVICE)
    return jsonify(messages=rows)


@app.post("/api/history/clear")
def clear_history():
    u = current_user()
    if u:
        sb(f"/rest/v1/messages?uid=eq.{u['id']}", "DELETE", key=SERVICE, extra={"Prefer": "return=minimal"})
    return jsonify(ok=True)


@app.get("/")
def index():
    return app.send_static_file("index.html")


if __name__ == "__main__":
    app.run(debug=os.environ.get("FLASK_DEBUG", "0") == "1", host="127.0.0.1", port=5000)
