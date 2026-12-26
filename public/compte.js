// XIXCompte : comptes et clés API, sans interface.
//   const d = await XIXCompte.inscrire("mon_pseudo", "un-mot-de-passe-long"); // pseudo OU email ; 10 caractères minimum
//   d.codeSecours  // à montrer UNE FOIS : il permet de retrouver le compte sans email
//   await XIXCompte.connecter("mon_pseudo", motdepasse);
//   await XIXCompte.reinitialiser("mon_pseudo", codeSecours, "nouveau-mot-de-passe-long");
//   const infos = await XIXCompte.moi();            // { identifiant, points_utilises, limite } ou erreur si pas connecté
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
    inscrire: (identifiant, motdepasse) => appeler("compte/inscription", { identifiant, motdepasse }),
    connecter: (identifiant, motdepasse) => appeler("compte/connexion", { identifiant, motdepasse }),
    reinitialiser: (identifiant, codeSecours, nouveauMotdepasse) => appeler("compte/reinitialiser", { identifiant, codeSecours, nouveauMotdepasse }),
    deconnecter: () => appeler("compte/deconnexion"),
    moi: () => appeler("compte/moi", null, "GET"),
    supprimerCompte: motdepasse => appeler("compte/supprimer", { motdepasse }),
    creerCle: nom => appeler("cles/creer", { nom }),
    listerCles: async () => (await appeler("cles/liste", null, "GET")).cles,
    supprimerCle: id => appeler("cles/supprimer", { id })
  };
})();
if (typeof module !== "undefined") module.exports = XIXCompte;
