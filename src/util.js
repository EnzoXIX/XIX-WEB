// Petits outils partagés par le serveur.
export class Erreur extends Error {
  constructor(statut, message) { super(message); this.statut = statut; }
}

export const json = (corps, statut = 200, entetes = {}) =>
  new Response(JSON.stringify(corps), { status: statut, headers: { "Content-Type": "application/json", ...entetes } });

export async function lireJson(request, max = 6_000_000) {
  const texte = await request.text();
  if (texte.length > max) throw new Erreur(413, "Demande trop lourde.");
  try { return JSON.parse(texte || "{}"); } catch { throw new Erreur(400, "JSON invalide."); }
}
