// XIX : moteur sans interface. Il parle à ton serveur (/api/...), jamais directement à OpenRouter.
const XIX = (() => {
  const INTERDITS = /\b(nue?s?|nudite|nude|naked|nsfw|porn\w*|sex\w*|erotique\w*|erotic\w*|hentai|viols?|rape\w*|gore|decapit\w*|mutil\w*|tortur\w*|suicid\w*|automutil\w*)\b/;
  let historique = [];

  const lire = () => {
    try { return JSON.parse(localStorage.getItem("xix_exemples")) || []; } catch { return []; }
  };

  async function api(chemin, corps) {
    const r = await fetch("/api/" + chemin, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corps),
      signal: AbortSignal.timeout(180000)
    });
    const donnees = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(donnees.error?.message || donnees.error || "Erreur du service " + r.status);
    return donnees;
  }

  function reduire(source, l, h) {
    const k = Math.min(1, 1024 / Math.max(l, h));
    const c = document.createElement("canvas");
    c.width = l * k; c.height = h * k;
    c.getContext("2d").drawImage(source, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.8);
  }

  const attendre = (el, evt) => new Promise((ok, non) => {
    el.addEventListener(evt, ok, { once: true });
    el.addEventListener("error", () => non(new Error("Fichier illisible.")), { once: true });
  });

  // Photo : 1 image. Vidéo : 6 images réparties (le son est ignoré).
  async function images(f) {
    const photo = f.type.startsWith("image/");
    if (!photo && !f.type.startsWith("video/")) throw new Error("Envoie une photo ou une vidéo.");
    const url = URL.createObjectURL(f);
    try {
      if (photo) {
        const img = new Image();
        img.src = url;
        await img.decode();
        return [reduire(img, img.width, img.height)];
      }
      const v = document.createElement("video");
      v.muted = true; v.preload = "auto"; v.src = url;
      await attendre(v, "loadeddata");
      if (!isFinite(v.duration)) throw new Error("Durée de la vidéo inconnue.");
      const liste = [];
      for (let i = 0; i < 6; i++) {
        const pret = attendre(v, "seeked");
        v.currentTime = v.duration * (i + 0.5) / 6;
        await pret;
        liste.push(reduire(v, v.videoWidth, v.videoHeight));
      }
      return liste;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function dureeVideo(f) {
    const url = URL.createObjectURL(f);
    try {
      const v = document.createElement("video");
      v.preload = "metadata"; v.src = url;
      await attendre(v, "loadedmetadata");
      if (!isFinite(v.duration)) throw new Error("Durée de la vidéo inconnue.");
      return v.duration;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function proches(demande, nombre = 2) {
    const mots = t => new Set(t.toLowerCase().match(/[\p{L}\d]{3,}/gu) || []);
    const q = mots(demande);
    return lire()
      .map(e => [[...mots(e.demande)].filter(m => q.has(m)).length, e])
      .filter(p => p[0] > 0).sort((a, b) => b[0] - a[0]).slice(0, nombre)
      .flatMap(p => [{ role: "user", content: p[1].demande }, { role: "assistant", content: p[1].reponse }]);
  }

  return {
    // const texte = await XIX.envoyer("Analyse ça", fichier)  (fichier facultatif)
    async envoyer(demande, fichier) {
      const vues = fichier ? await images(fichier) : [];
      const note = fichier?.type.startsWith("video/") ? "\n(6 images d'une vidéo, dans l'ordre, sans le son.)" : "";
      const contenu = [{ type: "text", text: demande + note },
        ...vues.map(url => ({ type: "image_url", image_url: { url } }))];
      const r = await api("chat", { messages: [...proches(demande), ...historique.slice(-8), { role: "user", content: contenu }] });
      const reponse = r.choices?.[0]?.message?.content;
      if (!reponse) throw new Error("Réponse vide, réessaie.");
      historique.push({ role: "user", content: demande }, { role: "assistant", content: reponse });
      return reponse;
    },

    // Spécialisé 3D : renvoie le texte de la réponse (script Blender + explication).
    // Les exemples mémorisés ou importés les plus proches servent de modèles à l'IA.
    async creer3D(demande) {
      const r = await api("3d", { messages: [...proches(demande, 3), { role: "user", content: demande }] });
      const reponse = r.choices?.[0]?.message?.content;
      if (!reponse) throw new Error("Réponse vide, réessaie.");
      return reponse;
    },

    // L'IA regarde la vidéo (6 images) et propose un plan de montage (effets et sons).
    // Donne ensuite le plan à Montage.rendre(fichier, plan).
    async planMontage(demande, fichier) {
      if (!fichier || !fichier.type.startsWith("video/")) throw new Error("Envoie une vidéo.");
      const vues = await images(fichier);
      const duree = await dureeVideo(fichier);
      const contenu = [{ type: "text", text: "Durée : " + duree.toFixed(2) + " secondes.\nDemande : " + demande },
        ...vues.map(url => ({ type: "image_url", image_url: { url } }))];
      const r = await api("montage", { messages: [{ role: "user", content: contenu }] });
      const t = r.choices?.[0]?.message?.content;
      if (!t) throw new Error("Réponse vide, réessaie.");
      try { return JSON.parse(t); } catch { throw new Error("Plan de montage illisible, réessaie."); }
    },

    // Renvoie une scène 3D (objet JSON) à donner à scene.importerJSON(...) du Modeleur3D.
    async creerScene(demande) {
      const r = await api("scene", { messages: [{ role: "user", content: demande }] });
      const t = r.choices?.[0]?.message?.content;
      if (!t) throw new Error("Réponse vide, réessaie.");
      const a = t.indexOf("{"), b = t.lastIndexOf("}");
      if (a < 0 || b <= a) throw new Error("L'IA n'a pas renvoyé de scène lisible, réessaie.");
      try { return JSON.parse(t.slice(a, b + 1)); } catch { throw new Error("Scène illisible, réessaie."); }
    },

    // Récupère seulement le code du premier bloc ``` ... ``` d'une réponse.
    extraireCode(reponse) {
      const m = reponse.match(/```\w*\n([\s\S]*?)```/);
      return m ? m[1].trim() : reponse;
    },

    // Charge la bibliothèque d'exemples 3D du site. Renvoie le nombre d'exemples ajoutés.
    async importerExemples3D() {
      const r = await fetch("/exemples_3d.json");
      if (!r.ok) throw new Error("Bibliothèque 3D introuvable.");
      const nouveaux = await r.json();
      const liste = lire();
      let ajoutes = 0;
      for (const e of nouveaux) {
        if (!liste.some(x => x.demande === e.demande)) { liste.push(e); ajoutes++; }
      }
      try { localStorage.setItem("xix_exemples", JSON.stringify(liste)); } catch { throw new Error("Mémoire du navigateur pleine ou bloquée."); }
      return ajoutes;
    },

    // Renvoie une image en data URL. Souvent payant : préviens la personne avant.
    // Le vrai filtre de contenu est sur le serveur ; celui-ci évite juste un aller-retour.
    async creerImage(demande) {
      const simple = demande.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
      if (INTERDITS.test(simple)) throw new Error("Demande refusée : contenu non autorisé.");
      const r = await api("image", { prompt: demande });
      const d = r.data?.[0];
      if (!d?.b64_json) throw new Error("Aucune image reçue.");
      return "data:" + (d.media_type || "image/png") + ";base64," + d.b64_json;
    },

    // Garde une bonne réponse comme exemple. Renvoie false si c'est impossible.
    memoriser(demande, reponse) {
      const liste = lire().filter(e => e.demande !== demande);
      liste.push({ demande, reponse });
      try { localStorage.setItem("xix_exemples", JSON.stringify(liste)); return true; } catch { return false; }
    },

    exporterExemples() {
      return lire().map(e => JSON.stringify({ messages: [
        { role: "user", content: e.demande },
        { role: "assistant", content: e.reponse }] })).join("\n");
    },

    nouvelleDiscussion() { historique = []; }
  };
})();
