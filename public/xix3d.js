// XIX3D : tout-en-un. Tu décris, tu vois la 3D. Aucun code de forme à écrire.
// Charge dans cet ordre : xix.js, modeleur3d.js, xix3d.js
//
//   const vue = XIX3D.creer(document.getElementById("zone3d"));   // un <canvas>
//   vue.cube("#cc3333");                                          // un cube tout de suite
//   await vue.decrire("une épée en cubes avec une gemme bleue");  // l'IA fabrique, tu vois
//   vue.peindre("#00aa55");                                       // peint tout le modèle
//   const png = vue.image();                                      // aperçu en image
const XIX3D = (() => {
  function lien(nom, href) {
    const a = document.createElement("a");
    a.href = href; a.download = nom; a.click();
  }

  return {
    creer(canvas, options) {
      const scene = Modeleur3D.creer(canvas, options);
      scene.demarrer();
      return {
        scene,

        // Un cube posé au sol, sans IA et sans code.
        cube(couleur = "#cc3333") {
          scene.vider();
          scene.ajouter("cube", { nom: "Cube", position: [0, 0, 0.5], couleur });
        },

        // L'IA fabrique la scène à partir d'une phrase. Renvoie le nombre de formes.
        async decrire(demande) {
          const donnees = await XIX.creerScene(demande);
          // On vérifie avant de remplacer : la scène actuelle reste si l'IA ne renvoie rien.
          if (!Array.isArray(donnees?.objets) || donnees.objets.length === 0) {
            throw new Error("Aucune forme créée (demande refusée ou trop vague).");
          }
          return scene.importerJSON(donnees);
        },

        // Peinture : sans numéro, tout le modèle ; avec un numéro, un seul objet.
        peindre(couleur, id) {
          if (id === undefined) return scene.peindreTout(couleur);
          return scene.peindre(id, couleur);
        },

        liste: () => scene.liste(),
        vider: () => scene.vider(),
        reinitialiserCamera: () => scene.reinitialiserCamera(),

        // Aperçu en image (data URL PNG), à mettre dans une <img src="...">.
        image: () => scene.capturer("image/png"),
        telechargerImage(nom = "modele") { lien(nom + ".png", scene.capturer("image/png")); },

        // Fichiers : .obj pour Blender, .json pour garder la scène et la recharger plus tard.
        telechargerOBJ(nom = "modele") { Modeleur3D.telecharger(nom + ".obj", scene.exporterOBJ()); },
        sauvegarder(nom = "scene") { Modeleur3D.telecharger(nom + ".json", scene.exporterJSON(), "application/json"); },
        charger(texteJson) { return scene.importerJSON(texteJson); },

        detruire: () => scene.detruire()
      };
    }
  };
})();
if (typeof module !== "undefined") module.exports = XIX3D;
