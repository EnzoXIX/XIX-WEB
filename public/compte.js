// XIXCompte : comptes et clés API, sans interface.
//   await XIXCompte.inscrire("moi@mail.fr", "un-mot-de-passe-long");   // 10 caractères minimum
//   await XIXCompte.connecter(email, motdepasse);
//   const infos = await XIXCompte.moi();            // { email, points_utilises, limite } ou erreur si pas connecté
//   const k = await XIXCompte.creerCle("mon site"); // k.cle n'est affichée QU'UNE FOIS
const XIXCompte = (() => {
  async function appeler(chemin, corps, methode = "POST") {
    const r = await fetch("/api/" + chemin, {
      method: methode,
      headers: { "Content-Type": "application/json" },
      body: methode === "GET" ? undefined : JSON.stringify(corps || {})
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Erreur " + r.status);
    return d;
  }
  return {
    inscrire: (email, motdepasse) => appeler("compte/inscription", { email, motdepasse }),
    connecter: (email, motdepasse) => appeler("compte/connexion", { email, motdepasse }),
    deconnecter: () => appeler("compte/deconnexion"),
    moi: () => appeler("compte/moi", null, "GET"),
    supprimerCompte: motdepasse => appeler("compte/supprimer", { motdepasse }),
    creerCle: nom => appeler("cles/creer", { nom }),
    listerCles: async () => (await appeler("cles/liste", null, "GET")).cles,
    supprimerCle: id => appeler("cles/supprimer", { id })
  };
})();
if (typeof module !== "undefined") module.exports = XIXCompte;
