// Montage : montage vidéo sans interface (effets visuels + effets sonores), dans le navigateur.
//
//   const plan = await XIX.planMontage("rends ça plus dynamique", fichierVideo);  // l'IA propose
//   const blob = await Montage.rendre(fichierVideo, plan, { onProgres: p => console.log(p) });
//   Montage.telecharger(blob, "ma-video");                                        // fichier .webm
//
// Le rendu se fait en temps réel : une vidéo de 30 s demande environ 30 s. Garde l'onglet ouvert.
// Les filtres de couleur ne marchent pas dans Safari ; Chrome et Firefox conviennent.
const Montage = (() => {
  const EFFETS = ["fondu_entrant", "fondu_sortant", "noir_et_blanc", "sepia", "contraste", "luminosite", "saturation", "flash", "vignette", "zoom", "tremblement", "texte"];
  const SONS = ["whoosh", "boom", "bip", "ding", "impact"];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const num = (v, d) => (typeof v === "number" && isFinite(v) ? v : d);

  // Nettoie un plan (venant de l'IA ou de toi) : tout est ramené à des valeurs sûres.
  function verifierPlan(plan, duree) {
    if (!(duree > 0)) throw new Error("Durée de la vidéo inconnue.");
    const p = plan && typeof plan === "object" ? plan : {};
    const coupe = { debut: clamp(num(p.coupe?.debut, 0), 0, duree), fin: clamp(num(p.coupe?.fin, duree), 0, duree) };
    if (coupe.fin - coupe.debut < 0.5) { coupe.debut = 0; coupe.fin = duree; }
    const effets = (Array.isArray(p.effets) ? p.effets : []).filter(e => e && EFFETS.includes(e.type)).slice(0, 40).map(e => {
      const debut = clamp(num(e.debut, coupe.debut), coupe.debut, coupe.fin);
      let fin = clamp(num(e.fin, debut + 1), debut, coupe.fin);
      const o = { type: e.type, debut, fin };
      if (e.type === "flash") o.fin = Math.min(coupe.fin, debut + clamp(fin - debut, 0.1, 0.5));
      if (e.type === "texte") {
        o.texte = String(e.texte ?? "").slice(0, 60);
        o.position = ["haut", "centre", "bas"].includes(e.position) ? e.position : "centre";
        o.couleur = /^#[0-9a-f]{6}$/i.test(String(e.couleur)) ? e.couleur : "#ffffff";
        o.taille = clamp(num(e.taille, 72), 24, 160);
      }
      if (e.type === "zoom") o.force = clamp(num(e.force, 1.3), 1, 2);
      if (e.type === "tremblement") o.force = clamp(num(e.force, 8), 1, 30);
      if (e.type === "luminosite") o.valeur = clamp(num(e.valeur, 0.2), -0.5, 0.5);
      if (e.type === "contraste") o.valeur = clamp(num(e.valeur, 1.3), 0.5, 2);
      if (e.type === "saturation") o.valeur = clamp(num(e.valeur, 1.5), 0, 3);
      return o;
    });
    const sons = (Array.isArray(p.sons) ? p.sons : []).filter(s => s && SONS.includes(s.type)).slice(0, 20).map(s => ({
      type: s.type, debut: clamp(num(s.debut, coupe.debut), coupe.debut, coupe.fin), volume: clamp(num(s.volume, 0.8), 0, 1)
    }));
    return { coupe, vitesse: clamp(num(p.vitesse, 1), 0.5, 2), effets, sons };
  }

  // Ce qu'il faut dessiner au temps t (secondes de la vidéo d'origine).
  function etatA(plan, t) {
    const etat = { filtre: [], noir: 0, blanc: 0, vignette: false, zoom: 1, tremblement: 0, textes: [] };
    for (const e of plan.effets) {
      if (t < e.debut || t > e.fin) continue;
      const prog = e.fin > e.debut ? (t - e.debut) / (e.fin - e.debut) : 1;
      if (e.type === "fondu_entrant") etat.noir = Math.max(etat.noir, 1 - prog);
      if (e.type === "fondu_sortant") etat.noir = Math.max(etat.noir, prog);
      if (e.type === "flash") etat.blanc = Math.max(etat.blanc, 1 - prog);
      if (e.type === "noir_et_blanc") etat.filtre.push("grayscale(1)");
      if (e.type === "sepia") etat.filtre.push("sepia(1)");
      if (e.type === "contraste") etat.filtre.push("contrast(" + e.valeur + ")");
      if (e.type === "luminosite") etat.filtre.push("brightness(" + (1 + e.valeur) + ")");
      if (e.type === "saturation") etat.filtre.push("saturate(" + e.valeur + ")");
      if (e.type === "vignette") etat.vignette = true;
      if (e.type === "zoom") etat.zoom = Math.max(etat.zoom, 1 + (e.force - 1) * Math.sin(prog * Math.PI / 2));
      if (e.type === "tremblement") etat.tremblement = Math.max(etat.tremblement, e.force);
      if (e.type === "texte" && e.texte) etat.textes.push(e);
    }
    etat.filtre = etat.filtre.join(" ") || "none";
    return etat;
  }

  // ---------- Effets sonores synthétisés (aucun fichier à télécharger) ----------
  function bruit(audio, secondes) {
    const n = Math.floor(audio.sampleRate * secondes), b = audio.createBuffer(1, n, audio.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const s = audio.createBufferSource(); s.buffer = b;
    return s;
  }
  function jouerSon(audio, sortie, type, volume = 0.8) {
    const t0 = audio.currentTime, g = audio.createGain();
    g.connect(sortie);
    const osc = (forme, f1, f2, duree) => {
      const o = audio.createOscillator(); o.type = forme;
      o.frequency.setValueAtTime(f1, t0); o.frequency.exponentialRampToValueAtTime(f2, t0 + duree);
      o.connect(g); o.start(t0); o.stop(t0 + duree);
    };
    const declin = duree => { g.gain.setValueAtTime(volume, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + duree); };
    if (type === "bip") { g.gain.setValueAtTime(volume * 0.4, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.15); osc("square", 880, 880, 0.15); }
    if (type === "ding") { declin(0.9); osc("sine", 1320, 1320, 0.9); }
    if (type === "boom") { declin(0.8); osc("sine", 90, 35, 0.8); }
    if (type === "impact") {
      declin(0.4); osc("sine", 70, 40, 0.4);
      const n = bruit(audio, 0.25), f = audio.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 1200;
      n.connect(f); f.connect(g); n.start(t0);
    }
    if (type === "whoosh") {
      const n = bruit(audio, 0.8), f = audio.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 1.2;
      f.frequency.setValueAtTime(250, t0); f.frequency.exponentialRampToValueAtTime(4000, t0 + 0.7);
      g.gain.setValueAtTime(0.001, t0); g.gain.linearRampToValueAtTime(volume, t0 + 0.35); g.gain.linearRampToValueAtTime(0.001, t0 + 0.8);
      n.connect(f); f.connect(g); n.start(t0);
    }
  }
  function ecouterSon(type) { // pour tester un son au haut-parleur
    const audio = new AudioContext();
    jouerSon(audio, audio.destination, type, 0.8);
    setTimeout(() => audio.close(), 1500);
  }

  const attendre = (el, evt) => new Promise((ok, non) => {
    el.addEventListener(evt, ok, { once: true });
    el.addEventListener("error", () => non(new Error("Vidéo illisible par le navigateur.")), { once: true });
  });

  // Enregistre la vidéo montée en temps réel. Renvoie un Blob .webm.
  async function rendre(fichier, plan, options = {}) {
    if (typeof MediaRecorder === "undefined") throw new Error("Ce navigateur ne sait pas enregistrer de vidéo.");
    const url = URL.createObjectURL(fichier);
    const video = document.createElement("video");
    video.src = url; video.playsInline = true; video.preload = "auto";
    try {
      await attendre(video, "loadedmetadata");
      const p = verifierPlan(plan, video.duration);
      const k = Math.min(1, (options.largeurMax || 1280) / video.videoWidth);
      const W = Math.max(2, Math.round(video.videoWidth * k / 2) * 2), H = Math.max(2, Math.round(video.videoHeight * k / 2) * 2);
      const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
      const ctx = canvas.getContext("2d");

      const audio = new AudioContext(), dest = audio.createMediaStreamDestination();
      audio.createMediaElementSource(video).connect(dest); // le son d'origine va seulement dans l'enregistrement
      video.playbackRate = p.vitesse;
      video.currentTime = p.coupe.debut;
      await attendre(video, "seeked");

      const flux = canvas.captureStream(30);
      dest.stream.getAudioTracks().forEach(piste => flux.addTrack(piste));
      const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find(m => MediaRecorder.isTypeSupported(m));
      const rec = new MediaRecorder(flux, { mimeType: mime, videoBitsPerSecond: 5000000 });
      const morceaux = []; rec.ondataavailable = e => { if (e.data.size) morceaux.push(e.data); };
      const sons = [...p.sons].sort((a, b) => a.debut - b.debut);

      return await new Promise((resolve, reject) => {
        rec.onerror = () => reject(new Error("Enregistrement impossible."));
        rec.onstop = () => resolve(new Blob(morceaux, { type: "video/webm" }));
        const dessiner = () => {
          const t = video.currentTime, etat = etatA(p, t);
          ctx.save();
          ctx.filter = etat.filtre;
          const dx = etat.tremblement ? (Math.random() * 2 - 1) * etat.tremblement : 0, dy = etat.tremblement ? (Math.random() * 2 - 1) * etat.tremblement : 0;
          ctx.translate(W / 2 + dx, H / 2 + dy); ctx.scale(etat.zoom, etat.zoom);
          ctx.drawImage(video, -W / 2, -H / 2, W, H);
          ctx.restore();
          if (etat.vignette) {
            const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
            v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,0.7)");
            ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
          }
          for (const e of etat.textes) {
            let taille = e.taille * k; ctx.font = "bold " + taille + "px sans-serif";
            while (taille > 12 && ctx.measureText(e.texte).width > W * 0.9) { taille -= 4; ctx.font = "bold " + taille + "px sans-serif"; }
            ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = e.couleur;
            ctx.shadowColor = "rgba(0,0,0,0.8)"; ctx.shadowBlur = 8;
            ctx.fillText(e.texte, W / 2, e.position === "haut" ? H * 0.12 : e.position === "bas" ? H * 0.88 : H / 2);
            ctx.shadowBlur = 0;
          }
          if (etat.noir > 0) { ctx.fillStyle = "rgba(0,0,0," + etat.noir + ")"; ctx.fillRect(0, 0, W, H); }
          if (etat.blanc > 0) { ctx.fillStyle = "rgba(255,255,255," + etat.blanc + ")"; ctx.fillRect(0, 0, W, H); }
          while (sons.length && sons[0].debut <= t) { const s = sons.shift(); jouerSon(audio, dest, s.type, s.volume); }
          if (options.onProgres) options.onProgres(clamp((t - p.coupe.debut) / (p.coupe.fin - p.coupe.debut), 0, 1));
          if (t >= p.coupe.fin || video.ended) { rec.stop(); video.pause(); return; }
          requestAnimationFrame(dessiner);
        };
        rec.start(250);
        audio.resume().then(() => video.play()).then(() => requestAnimationFrame(dessiner)).catch(reject);
      }).finally(() => audio.close());
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function telecharger(blob, nom = "montage") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = nom + ".webm"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return { EFFETS, SONS, verifierPlan, rendre, telecharger, ecouterSon, _test: { etatA } };
})();
if (typeof module !== "undefined") module.exports = Montage;
