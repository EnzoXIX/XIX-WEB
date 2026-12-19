// EditeurImage : éditeur d'image sans interface. Chaque côté fait toujours entre 400 et 2450 pixels.
//
//   const editeur = EditeurImage.creer();
//   await editeur.charger(fichier);            // réduit ou agrandit pour respecter 400 à 2450
//   editeur.luminosite(20);
//   document.body.append(editeur.canvas);      // à toi de l'afficher où tu veux
//   await editeur.telecharger("image", "png");
const EditeurImage = (() => {
  const MIN = 400, MAX = 2450, MAX_ANNULER = 5;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  function verifierTaille(l, h) {
    if (!Number.isInteger(l) || !Number.isInteger(h)) throw new Error("La taille doit être en nombres entiers.");
    if (l < MIN || h < MIN || l > MAX || h > MAX) {
      throw new Error("Taille refusée : " + l + " x " + h + ". Chaque côté doit être entre " + MIN + " et " + MAX + " pixels.");
    }
  }

  // Adapte une taille quelconque à la limite en gardant les proportions.
  // Si c'est impossible (image très allongée), chaque côté est ramené dans la limite et "deformee" vaut true.
  function calculerTaille(l, h) {
    if (!(l > 0) || !(h > 0) || !isFinite(l) || !isFinite(h)) throw new Error("Image sans taille valide.");
    const s = Math.min(1, MAX / Math.max(l, h));
    let L = l * s, H = h * s, deformee = false;
    const petit = Math.min(L, H);
    if (petit < MIN) {
      const s2 = MIN / petit;
      if (Math.max(L, H) * s2 <= MAX) { L *= s2; H *= s2; }
      else { L = clamp(L, MIN, MAX); H = clamp(H, MIN, MAX); deformee = true; }
    }
    return { largeur: clamp(Math.round(L), MIN, MAX), hauteur: clamp(Math.round(H), MIN, MAX), deformee };
  }

  function creer() {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const historique = [];
    canvas.width = 800; canvas.height = 800;
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, 800, 800);

    const sauver = () => {
      historique.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
      if (historique.length > MAX_ANNULER) historique.shift();
    };
    const autreCanvas = (l, h) => {
      const c = document.createElement("canvas");
      c.width = l; c.height = h;
      const x = c.getContext("2d");
      x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high";
      return [c, x];
    };
    const remplacer = source => {
      sauver();
      canvas.width = source.width; canvas.height = source.height;
      ctx.drawImage(source, 0, 0);
    };
    const pixels = fonction => {
      sauver();
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      fonction(img.data);
      ctx.putImageData(img, 0, 0);
    };
    const nombreValide = (v, nom, a, b) => {
      if (typeof v !== "number" || !isFinite(v) || v < a || v > b) throw new Error(nom + " doit être un nombre entre " + a + " et " + b + ".");
    };

    return {
      canvas, MIN, MAX,
      taille: () => ({ largeur: canvas.width, hauteur: canvas.height }),

      async charger(fichier) {
        let bitmap;
        try { bitmap = await createImageBitmap(fichier); } catch { throw new Error("Fichier image illisible."); }
        try {
          const t = calculerTaille(bitmap.width, bitmap.height);
          const [c, x] = autreCanvas(t.largeur, t.hauteur);
          x.drawImage(bitmap, 0, 0, t.largeur, t.hauteur);
          remplacer(c);
          return t;
        } finally { bitmap.close(); }
      },
      nouveau(l, h, couleur = "#ffffff") {
        verifierTaille(l, h);
        sauver();
        canvas.width = l; canvas.height = h;
        ctx.fillStyle = couleur; ctx.fillRect(0, 0, l, h);
      },
      redimensionner(l, h) {
        verifierTaille(l, h);
        const [c, x] = autreCanvas(l, h);
        x.drawImage(canvas, 0, 0, l, h);
        remplacer(c);
      },
      recadrer(x, y, l, h) {
        verifierTaille(l, h);
        if (![x, y].every(Number.isInteger) || x < 0 || y < 0 || x + l > canvas.width || y + h > canvas.height) {
          throw new Error("La zone dépasse de l'image.");
        }
        const [c, cx] = autreCanvas(l, h);
        cx.drawImage(canvas, x, y, l, h, 0, 0, l, h);
        remplacer(c);
      },
      pivoter(degres) {
        if (![90, 180, 270].includes(degres)) throw new Error("Rotation permise : 90, 180 ou 270.");
        const quart = degres !== 180;
        const [c, x] = autreCanvas(quart ? canvas.height : canvas.width, quart ? canvas.width : canvas.height);
        x.translate(c.width / 2, c.height / 2);
        x.rotate((degres * Math.PI) / 180);
        x.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
        remplacer(c);
      },
      retourner(sens) {
        if (sens !== "h" && sens !== "v") throw new Error('Sens permis : "h" ou "v".');
        const [c, x] = autreCanvas(canvas.width, canvas.height);
        if (sens === "h") { x.translate(c.width, 0); x.scale(-1, 1); } else { x.translate(0, c.height); x.scale(1, -1); }
        x.drawImage(canvas, 0, 0);
        remplacer(c);
      },
      luminosite(v) {
        nombreValide(v, "La luminosité", -100, 100);
        pixels(d => { for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] = clamp(d[i + k] + v * 2.55, 0, 255); });
      },
      contraste(v) {
        nombreValide(v, "Le contraste", -100, 100);
        const c = v * 2.55, f = (259 * (c + 255)) / (255 * (259 - c));
        pixels(d => { for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] = clamp(f * (d[i + k] - 128) + 128, 0, 255); });
      },
      niveauxDeGris() {
        pixels(d => { for (let i = 0; i < d.length; i += 4) { const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; d[i] = d[i + 1] = d[i + 2] = g; } });
      },
      inverser() {
        pixels(d => { for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] = 255 - d[i + k]; });
      },
      rectangle(x, y, l, h, couleur = "#000000") { sauver(); ctx.fillStyle = couleur; ctx.fillRect(x, y, l, h); },
      ligne(x1, y1, x2, y2, couleur = "#000000", epaisseur = 4) {
        nombreValide(epaisseur, "L'épaisseur", 1, 200);
        sauver();
        ctx.strokeStyle = couleur; ctx.lineWidth = epaisseur; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      },
      ecrire(texte, x, y, taillePx = 48, couleur = "#000000") {
        nombreValide(taillePx, "La taille du texte", 8, 600);
        sauver();
        ctx.fillStyle = couleur; ctx.font = taillePx + "px sans-serif"; ctx.textBaseline = "top";
        ctx.fillText(String(texte).slice(0, 500), x, y);
      },
      annuler() {
        const d = historique.pop();
        if (!d) return false;
        canvas.width = d.width; canvas.height = d.height;
        ctx.putImageData(d, 0, 0);
        return true;
      },
      // format : "png", "jpeg" ou "webp". Renvoie un Blob.
      exporter(format = "png", qualite = 0.92) {
        if (!["png", "jpeg", "webp"].includes(format)) throw new Error('Format permis : "png", "jpeg" ou "webp".');
        return new Promise((ok, non) => canvas.toBlob(b => (b ? ok(b) : non(new Error("Export impossible."))), "image/" + format, qualite));
      },
      async telecharger(nom = "image", format = "png") {
        const blob = await this.exporter(format);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = nom + "." + (format === "jpeg" ? "jpg" : format);
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }
    };
  }

  return { MIN, MAX, creer, calculerTaille, verifierTaille };
})();
if (typeof module !== "undefined") module.exports = EditeurImage;
