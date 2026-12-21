// Point d'entrée du serveur : routage, connexion obligatoire, points par jour.
import { Erreur, json, lireJson } from "./util.js";
import { authentifier, consommer, compte } from "./auth.js";
import * as ia from "./ia.js";

const MAX_PAR_MINUTE = 40; // par adresse IP, filet de sécurité (mémoire d'un serveur seulement)
// Points consommés par demande. Les images coûtent cher, donc beaucoup de points.
const ROUTES_IA = {
  chat: [1, ia.chat], "3d": [1, ia.modele3d], scene: [1, ia.scene], montage: [3, ia.montage], image: [10, ia.image]
};

const visites = new Map();
function tropRapide(ip) {
  const t = Date.now();
  const recents = (visites.get(ip) || []).filter(x => t - x < 60000);
  recents.push(t);
  visites.set(ip, recents);
  if (visites.size > 5000) visites.clear();
  return recents.length > MAX_PAR_MINUTE;
}

async function traiter(request, env, url) {
  if (!env.DB) throw new Erreur(500, "Serveur mal configuré : base de données non reliée.");
  const ip = request.headers.get("CF-Connecting-IP") || "inconnu";
  if (tropRapide(ip)) throw new Erreur(429, "Trop de demandes, attends une minute.");

  // Une page d'un autre site ne peut pas utiliser le compte d'une personne connectée.
  const origine = request.headers.get("Origin");
  if (origine && origine !== "null" && new URL(origine).host !== url.host) throw new Erreur(403, "Origine refusée.");

  const route = url.pathname.slice(5);
  const reponseCompte = await compte(request, env, route, ip);
  if (reponseCompte) return reponseCompte;

  const cible = ROUTES_IA[route];
  if (!cible) throw new Erreur(404, "Route inconnue.");
  if (request.method !== "POST") throw new Erreur(405, "Méthode non permise.");
  if (!env.OPENROUTER_KEY) throw new Erreur(500, "Serveur mal configuré : clé OpenRouter manquante.");

  const a = await authentifier(request, env);
  if (!a) throw new Erreur(401, "Connecte-toi ou utilise une clé API pour utiliser XIX.");
  const corps = await lireJson(request);
  const q = await consommer(env, a.user.id, cible[0]);
  if (!q.ok) throw new Erreur(429, q.raison);

  const reponse = await cible[1](env, corps);
  const sortie = new Response(reponse.body, reponse);
  sortie.headers.set("X-Points-Restants", String(q.restant));
  return sortie;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      return await traiter(request, env, url);
    } catch (e) {
      if (e instanceof Erreur) return json({ error: e.message }, e.statut);
      console.error(e);
      return json({ error: "Erreur du serveur." }, 500);
    }
  }
};
