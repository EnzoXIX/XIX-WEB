// Comptes, sessions, clés API et quotas (base D1, binding "DB").
import { Erreur, json, lireJson } from "./util.js";

const enc = new TextEncoder();
const alea = n => crypto.getRandomValues(new Uint8Array(n));
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const deb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
const b64url = buf => b64(buf).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async texte => hex(await crypto.subtle.digest("SHA-256", enc.encode(texte)));

const ITERATIONS = 100000; // maximum accepté par Cloudflare Workers
const SESSION_MS = 30 * 24 * 3600 * 1000;
const MAX_CLES = 5;
const DUMMY = "pbkdf2$" + ITERATIONS + "$" + b64(new Uint8Array(16)) + "$" + b64(new Uint8Array(32));

async function deriver(mdp, sel, iterations) {
  const cle = await crypto.subtle.importKey("raw", enc.encode(mdp), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: sel, iterations }, cle, 256));
}
async function hacherMdp(mdp) {
  const sel = alea(16);
  return "pbkdf2$" + ITERATIONS + "$" + b64(sel) + "$" + b64(await deriver(mdp, sel, ITERATIONS));
}
async function verifierMdp(mdp, stocke) {
  const [, iter, sel, attendu] = stocke.split("$");
  const calcule = await deriver(mdp, deb64(sel), Number(iter));
  const ref = deb64(attendu);
  let diff = calcule.length ^ ref.length;
  for (let i = 0; i < calcule.length; i++) diff |= calcule[i] ^ (ref[i] || 0);
  return diff === 0;
}

// Un identifiant est un pseudo (3 à 32 caractères : lettres, chiffres, point, tiret, tiret bas) OU un email.
// Il est stocké en minuscules dans la colonne "email" (le nom de la colonne est historique).
function normaliserIdentifiant(valeur) {
  if (typeof valeur !== "string") return null;
  const v = valeur.trim().toLowerCase();
  if (v.includes("@")) return v.length <= 254 && /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(v) ? v : null;
  return /^[a-z0-9][a-z0-9._-]{2,31}$/.test(v) ? v : null;
}
const MSG_IDENTIFIANT = "Pseudo invalide : 3 à 32 caractères (lettres, chiffres, point, tiret ou tiret bas), ou un email.";

// Code de secours : permet de retrouver un compte sans email. Affiché une seule fois, jamais stocké en clair.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sans les lettres qu'on confond (I, L, O, 0, 1)
function nouveauCodeSecours() {
  let c = "";
  for (const b of alea(16)) c += ALPHABET[b % ALPHABET.length];
  return c.match(/.{4}/g).join("-");
}
const hashSecours = code => sha256("secours:" + String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, ""));
function egaux(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function lireCookie(request, nom) {
  for (const part of (request.headers.get("Cookie") || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === nom) return v.join("=");
  }
  return null;
}

// ---------- Limites d'essais (connexion, inscription) ----------
async function compter(env, cle, fenetre) {
  const t = Date.now();
  const l = await env.DB.prepare("SELECT n, fin FROM essais WHERE cle = ?").bind(cle).first();
  if (l && l.fin > t) {
    await env.DB.prepare("UPDATE essais SET n = n + 1 WHERE cle = ?").bind(cle).run();
    return l.n + 1;
  }
  await env.DB.prepare("INSERT OR REPLACE INTO essais (cle, n, fin) VALUES (?, 1, ?)").bind(cle, t + fenetre).run();
  return 1;
}
async function estBloque(env, cle, max) {
  const l = await env.DB.prepare("SELECT n, fin FROM essais WHERE cle = ?").bind(cle).first();
  return !!l && l.fin > Date.now() && l.n >= max;
}
const effacer = (env, cle) => env.DB.prepare("DELETE FROM essais WHERE cle = ?").bind(cle).run();

// ---------- Sessions ----------
async function ouvrirSession(env, id, identifiant, extra = {}) {
  const token = hex(alea(32));
  const maintenant = Date.now();
  await env.DB.prepare("DELETE FROM sessions WHERE expire < ?").bind(maintenant).run();
  await env.DB.prepare("INSERT INTO sessions (hash, user_id, expire) VALUES (?, ?, ?)")
    .bind(await sha256(token), id, maintenant + SESSION_MS).run();
  return json({ ok: true, identifiant, email: identifiant, ...extra }, 200, {
    "Set-Cookie": "xix_session=" + token + "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=" + SESSION_MS / 1000
  });
}

// Renvoie { user: {id, email}, via: "session" | "cle" } ou null.
export async function authentifier(request, env) {
  const auth = request.headers.get("Authorization") || "";
  const brute = auth.startsWith("Bearer xix_") ? auth.slice(7).trim() : request.headers.get("X-API-Key");
  if (brute && brute.startsWith("xix_")) {
    const h = await sha256(brute);
    const l = await env.DB.prepare("SELECT c.id AS cle_id, u.id, u.email FROM cles c JOIN users u ON u.id = c.user_id WHERE c.hash = ?").bind(h).first();
    if (!l) return null;
    await env.DB.prepare("UPDATE cles SET derniere = ? WHERE id = ?").bind(Date.now(), l.cle_id).run();
    return { user: { id: l.id, email: l.email }, via: "cle" };
  }
  const token = lireCookie(request, "xix_session");
  if (!token) return null;
  const l = await env.DB.prepare("SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expire > ?")
    .bind(await sha256(token), Date.now()).first();
  return l ? { user: { id: l.id, email: l.email }, via: "session" } : null;
}

async function utilisateurSession(request, env) {
  const a = await authentifier(request, env);
  if (!a || a.via !== "session") throw new Erreur(401, "Connecte-toi d'abord.");
  return a.user;
}

// ---------- Points par jour (par compte, et au total pour protéger ton porte-monnaie) ----------
const jour = () => new Date().toISOString().slice(0, 10);
const ajouterUsage = (env, id, cout) =>
  env.DB.prepare("INSERT INTO usage (user_id, jour, n) VALUES (?, ?, ?) ON CONFLICT(user_id, jour) DO UPDATE SET n = n + ? RETURNING n")
    .bind(id, jour(), cout, cout).first();

export async function consommer(env, userId, cout) {
  const limite = Number(env.LIMITE_JOUR) || 60, limiteGlobale = Number(env.LIMITE_GLOBALE) || 1500;
  const u = await ajouterUsage(env, userId, cout);
  if (u.n > limite) return { ok: false, raison: "Limite de " + limite + " points par jour atteinte. Reviens demain." };
  const g = await ajouterUsage(env, 0, cout);
  if (g.n > limiteGlobale) return { ok: false, raison: "Le site a atteint sa limite du jour. Réessaie demain." };
  return { ok: true, restant: limite - u.n, limite };
}

// ---------- Routes /api/compte/* et /api/cles/* ----------
async function inscription(request, env, ip) {
  const corps = await lireJson(request, 10000);
  const identifiant = normaliserIdentifiant(corps.identifiant ?? corps.email);
  const motdepasse = corps.motdepasse;
  if (!identifiant) throw new Erreur(400, MSG_IDENTIFIANT);
  if (typeof motdepasse !== "string" || motdepasse.length < 10 || motdepasse.length > 200) {
    throw new Erreur(400, "Le mot de passe doit faire entre 10 et 200 caractères.");
  }
  if (await compter(env, "ins:" + ip, 3600000) > 5) throw new Erreur(429, "Trop d'inscriptions depuis cette connexion. Réessaie plus tard.");
  const mdp = await hacherMdp(motdepasse);
  const code = nouveauCodeSecours();
  let r;
  try {
    r = await env.DB.prepare("INSERT INTO users (email, mdp, cree, secours) VALUES (?, ?, ?, ?)")
      .bind(identifiant, mdp, Date.now(), await hashSecours(code)).run();
  } catch (err) {
    if (/UNIQUE/i.test(String(err.message))) throw new Erreur(409, "Cet identifiant est déjà pris. Choisis-en un autre.");
    throw err;
  }
  return ouvrirSession(env, r.meta.last_row_id, identifiant, { codeSecours: code });
}

async function connexion(request, env, ip) {
  const corps = await lireJson(request, 10000);
  const motdepasse = corps.motdepasse;
  const e = normaliserIdentifiant(corps.identifiant ?? corps.email);
  const cles = ["con:" + (e || "?") + ":" + ip, "con-ip:" + ip];
  if ((await estBloque(env, cles[0], 8)) || (await estBloque(env, cles[1], 40))) {
    throw new Erreur(429, "Trop d'essais. Réessaie dans 15 minutes.");
  }
  const l = e ? await env.DB.prepare("SELECT id, mdp FROM users WHERE email = ?").bind(e).first() : null;
  // Même travail si l'identifiant n'existe pas, pour ne pas révéler quels comptes existent.
  const ok = await verifierMdp(String(motdepasse || "").slice(0, 200), l ? l.mdp : DUMMY);
  if (!l || !ok) {
    for (const c of cles) await compter(env, c, 15 * 60000);
    throw new Erreur(401, "Identifiant ou mot de passe incorrect.");
  }
  await effacer(env, cles[0]);
  return ouvrirSession(env, l.id, e);
}

// Mot de passe oublié : identifiant + code de secours. Le code est renouvelé après usage.
async function reinitialiser(request, env, ip) {
  const c = await lireJson(request, 10000);
  const identifiant = normaliserIdentifiant(c.identifiant ?? c.email);
  const nouveau = c.nouveauMotdepasse;
  const cles = ["rec:" + (identifiant || "?") + ":" + ip, "rec-ip:" + ip];
  if ((await estBloque(env, cles[0], 5)) || (await estBloque(env, cles[1], 20))) throw new Erreur(429, "Trop d'essais. Réessaie dans 15 minutes.");
  if (typeof nouveau !== "string" || nouveau.length < 10 || nouveau.length > 200) {
    throw new Erreur(400, "Le nouveau mot de passe doit faire entre 10 et 200 caractères.");
  }
  const mdp = await hacherMdp(nouveau);
  const l = identifiant ? await env.DB.prepare("SELECT id, secours FROM users WHERE email = ?").bind(identifiant).first() : null;
  const attendu = l?.secours || "";
  const bon = egaux(await hashSecours(c.codeSecours), attendu);
  if (!l || !attendu || !bon) {
    for (const k of cles) await compter(env, k, 15 * 60000);
    throw new Erreur(401, "Identifiant ou code de secours incorrect.");
  }
  const code = nouveauCodeSecours();
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET mdp = ?, secours = ? WHERE id = ?").bind(mdp, await hashSecours(code), l.id),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(l.id)
  ]);
  await effacer(env, cles[0]);
  return ouvrirSession(env, l.id, identifiant, { codeSecours: code });
}

async function deconnexion(request, env) {
  const token = lireCookie(request, "xix_session");
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE hash = ?").bind(await sha256(token)).run();
  return json({ ok: true }, 200, { "Set-Cookie": "xix_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0" });
}

async function moi(request, env) {
  const a = await authentifier(request, env);
  if (!a) throw new Erreur(401, "Pas connecté.");
  const u = await env.DB.prepare("SELECT n FROM usage WHERE user_id = ? AND jour = ?").bind(a.user.id, jour()).first();
  const limite = Number(env.LIMITE_JOUR) || 60;
  return json({ identifiant: a.user.email, email: a.user.email, points_utilises: u ? u.n : 0, limite });
}

async function supprimerCompte(request, env) {
  const user = await utilisateurSession(request, env);
  const { motdepasse } = await lireJson(request, 10000);
  const l = await env.DB.prepare("SELECT mdp FROM users WHERE id = ?").bind(user.id).first();
  if (!l || !(await verifierMdp(String(motdepasse || "").slice(0, 200), l.mdp))) throw new Erreur(401, "Mot de passe incorrect.");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM cles WHERE user_id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM usage WHERE user_id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM users WHERE id = ?").bind(user.id)
  ]);
  return json({ ok: true }, 200, { "Set-Cookie": "xix_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0" });
}

async function creerCle(request, env) {
  const user = await utilisateurSession(request, env);
  const { nom } = await lireJson(request, 2000);
  if (typeof nom !== "string" || nom.trim().length < 1 || nom.length > 40) throw new Erreur(400, "Donne un nom à la clé (1 à 40 caractères).");
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM cles WHERE user_id = ?").bind(user.id).first();
  if (n.n >= MAX_CLES) throw new Erreur(400, "Maximum " + MAX_CLES + " clés. Supprime-en une d'abord.");
  const brute = "xix_" + b64url(alea(24));
  const r = await env.DB.prepare("INSERT INTO cles (user_id, nom, prefixe, hash, cree) VALUES (?, ?, ?, ?, ?)")
    .bind(user.id, nom.trim(), brute.slice(0, 8), await sha256(brute), Date.now()).run();
  return json({ id: r.meta.last_row_id, nom: nom.trim(), cle: brute, avertissement: "Copie cette clé maintenant : elle ne sera plus jamais affichée." });
}

async function listerCles(request, env) {
  const user = await utilisateurSession(request, env);
  const r = await env.DB.prepare("SELECT id, nom, prefixe, cree, derniere FROM cles WHERE user_id = ? ORDER BY id").bind(user.id).all();
  return json({ cles: r.results });
}

async function supprimerCle(request, env) {
  const user = await utilisateurSession(request, env);
  const { id } = await lireJson(request, 2000);
  const r = await env.DB.prepare("DELETE FROM cles WHERE id = ? AND user_id = ?").bind(Number(id), user.id).run();
  return json({ supprimee: r.meta.changes > 0 });
}

const ROUTES = {
  "compte/inscription": ["POST", inscription], "compte/connexion": ["POST", connexion],
  "compte/deconnexion": ["POST", deconnexion], "compte/reinitialiser": ["POST", reinitialiser], "compte/moi": ["GET", moi],
  "compte/supprimer": ["POST", supprimerCompte],
  "cles/creer": ["POST", creerCle], "cles/liste": ["GET", listerCles], "cles/supprimer": ["POST", supprimerCle]
};

// Renvoie une Response, ou null si la route n'est pas une route de compte.
export async function compte(request, env, route, ip) {
  const r = ROUTES[route];
  if (!r) return null;
  if (request.method !== r[0]) throw new Erreur(405, "Méthode non permise.");
  return r[1](request, env, ip);
}
