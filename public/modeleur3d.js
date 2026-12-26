// Modeleur3D : petite base 3D dans le navigateur (WebGL), sans interface.
// Axes comme Blender : X droite, Y avant, Z haut, en mètres.
// Chaque forme mesure 1 m avant mise à l'échelle : on change sa taille avec "echelle".
//
//   const scene = Modeleur3D.creer(document.getElementById("zone3d"));   // un <canvas>
//   scene.ajouter("cube", { position: [0, 0, 0.5], couleur: [1, 0, 0] });
//   scene.demarrer();
//   scene.importerJSON(await XIX.creerScene("une table avec 4 pieds"));
//   Modeleur3D.telecharger("modele.obj", scene.exporterOBJ());
const Modeleur3D = (() => {
  const TYPES = ["cube", "sphere", "cylindre", "cone", "plan", "tore"];
  const MAX_OBJETS = 300;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const nombre = (v, defaut) => (typeof v === "number" && isFinite(v) ? v : defaut);
  const vec3 = (v, defaut, a, b) =>
    Array.isArray(v) && v.length === 3 ? v.map((x, i) => clamp(nombre(x, defaut[i]), a, b)) : defaut.slice();

  // ---------- Géométries (boîte de 1 m centrée sur l'origine, Z vers le haut) ----------
  function cube() {
    const pos = [], nor = [], idx = [];
    const faces = [
      [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
      [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
      [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]
    ];
    for (const [n, u, v] of faces) {
      const base = pos.length / 3;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        for (let k = 0; k < 3; k++) pos.push(0.5 * n[k] + 0.5 * a * u[k] + 0.5 * b * v[k]);
        nor.push(...n);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    return { pos, nor, idx };
  }

  function sphere(S = 24, R = 12) {
    const pos = [], nor = [], idx = [];
    for (let i = 0; i <= R; i++) {
      const t = (i / R) * Math.PI;
      for (let j = 0; j <= S; j++) {
        const p = (j / S) * 2 * Math.PI;
        const x = Math.sin(t) * Math.cos(p), y = Math.sin(t) * Math.sin(p), z = Math.cos(t);
        pos.push(x / 2, y / 2, z / 2); nor.push(x, y, z);
      }
    }
    for (let i = 0; i < R; i++) for (let j = 0; j < S; j++) {
      const a = i * (S + 1) + j, b = a + S + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    return { pos, nor, idx };
  }

  function capot(pos, nor, idx, z, S) {
    const centre = pos.length / 3, signe = Math.sign(z);
    pos.push(0, 0, z); nor.push(0, 0, signe);
    for (let j = 0; j <= S; j++) {
      const p = (j / S) * 2 * Math.PI;
      pos.push(0.5 * Math.cos(p), 0.5 * Math.sin(p), z); nor.push(0, 0, signe);
    }
    for (let j = 0; j < S; j++) idx.push(centre, centre + 1 + j, centre + 2 + j);
  }

  function cylindre(S = 32) {
    const pos = [], nor = [], idx = [];
    for (let j = 0; j <= S; j++) {
      const p = (j / S) * 2 * Math.PI, c = Math.cos(p), s = Math.sin(p);
      pos.push(0.5 * c, 0.5 * s, -0.5, 0.5 * c, 0.5 * s, 0.5);
      nor.push(c, s, 0, c, s, 0);
    }
    for (let j = 0; j < S; j++) { const a = 2 * j; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    capot(pos, nor, idx, -0.5, S); capot(pos, nor, idx, 0.5, S);
    return { pos, nor, idx };
  }

  function cone(S = 32) {
    const pos = [], nor = [], idx = [], k = 1 / Math.sqrt(1.25);
    for (let j = 0; j <= S; j++) {
      const p = (j / S) * 2 * Math.PI, c = Math.cos(p), s = Math.sin(p);
      pos.push(0.5 * c, 0.5 * s, -0.5, 0, 0, 0.5);
      nor.push(c * k, s * k, 0.5 * k, c * k, s * k, 0.5 * k);
    }
    for (let j = 0; j < S; j++) { const a = 2 * j; idx.push(a, a + 2, a + 1); }
    capot(pos, nor, idx, -0.5, S);
    return { pos, nor, idx };
  }

  function plan() {
    return {
      pos: [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0],
      nor: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], idx: [0, 1, 2, 0, 2, 3]
    };
  }

  function tore(U = 32, V = 16) {
    const pos = [], nor = [], idx = [], R = 0.35, r = 0.15;
    for (let i = 0; i <= U; i++) {
      const u = (i / U) * 2 * Math.PI;
      for (let j = 0; j <= V; j++) {
        const v = (j / V) * 2 * Math.PI, w = R + r * Math.cos(v);
        pos.push(w * Math.cos(u), w * Math.sin(u), r * Math.sin(v));
        nor.push(Math.cos(v) * Math.cos(u), Math.cos(v) * Math.sin(u), Math.sin(v));
      }
    }
    for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) {
      const a = i * (V + 1) + j, b = a + V + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    return { pos, nor, idx };
  }

  // Retourne les triangles à l'envers pour que tous regardent vers l'extérieur.
  function orienter(g) {
    for (let t = 0; t < g.idx.length; t += 3) {
      const [a, b, c] = [g.idx[t], g.idx[t + 1], g.idx[t + 2]];
      const P = i => [g.pos[3 * i], g.pos[3 * i + 1], g.pos[3 * i + 2]];
      const [p0, p1, p2] = [P(a), P(b), P(c)];
      const e1 = p1.map((v, k) => v - p0[k]), e2 = p2.map((v, k) => v - p0[k]);
      const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      let d = 0;
      for (let k = 0; k < 3; k++) d += cr[k] * (g.nor[3 * a + k] + g.nor[3 * b + k] + g.nor[3 * c + k]);
      if (d < 0) { g.idx[t + 1] = c; g.idx[t + 2] = b; }
    }
    return g;
  }

  const FABRIQUES = { cube, sphere, cylindre, cone, plan, tore };
  const cacheGeo = {};
  const geometrie = type => cacheGeo[type] || (cacheGeo[type] = orienter(FABRIQUES[type]()));

  // ---------- Matrices (colonnes, comme WebGL) ----------
  function rotation(rDeg) {
    const [x, y, z] = rDeg.map(d => (d * Math.PI) / 180);
    const [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
    // R = Rz * Ry * Rx (ordre XYZ de Blender)
    return [
      [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
      [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
      [-sy, cy * sx, cy * cx]
    ];
  }
  function matriceModele(o) {
    const R = rotation(o.rotation), s = o.echelle, t = o.position;
    return [
      R[0][0] * s[0], R[1][0] * s[0], R[2][0] * s[0], 0,
      R[0][1] * s[1], R[1][1] * s[1], R[2][1] * s[1], 0,
      R[0][2] * s[2], R[1][2] * s[2], R[2][2] * s[2], 0,
      t[0], t[1], t[2], 1
    ];
  }
  // Pour les normales : R * S^-1 (valable même avec une échelle différente par axe)
  function matriceNormale(o) {
    const R = rotation(o.rotation), s = o.echelle;
    return [
      R[0][0] / s[0], R[1][0] / s[0], R[2][0] / s[0],
      R[0][1] / s[1], R[1][1] / s[1], R[2][1] / s[1],
      R[0][2] / s[2], R[1][2] / s[2], R[2][2] / s[2]
    ];
  }
  const multiplier = (a, b) => {
    const o = new Array(16).fill(0);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return o;
  };
  const perspective = (fov, ratio, near, far) => {
    const f = 1 / Math.tan(fov / 2);
    return [f / ratio, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
  };
  function regarder(oeil, cible, haut) {
    const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
    const croix = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const f = norm(cible.map((v, i) => v - oeil[i]));
    const s = norm(croix(f, haut)), u = croix(s, f);
    const pt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    return [s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, -pt(s, oeil), -pt(u, oeil), pt(f, oeil), 1];
  }

  // ---------- Données de la scène (sans affichage) ----------
  function normaliser(type, o, id) {
    return {
      id, type,
      nom: String(o.nom || type + "_" + id).slice(0, 40),
      position: vec3(o.position, [0, 0, 0], -1000, 1000),
      rotation: vec3(o.rotation, [0, 0, 0], -36000, 36000),
      echelle: vec3(o.echelle, [1, 1, 1], 0.001, 1000),
      couleur: couleurDe(o.couleur, [0.8, 0.8, 0.8])
    };
  }
  const copie = o => JSON.parse(JSON.stringify(o));
  // Accepte [r, v, b] entre 0 et 1, ou un texte "#rrggbb".
  function couleurDe(v, defaut) {
    if (typeof v === "string" && /^#?[0-9a-f]{6}$/i.test(v.trim())) {
      const h = v.trim().replace("#", "");
      return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
    }
    return vec3(v, defaut, 0, 1);
  }

  function donnees() {
    let objets = [], compteur = 0;
    const api = {
      surChangement: null,
      _objets: () => objets,
      ajouter(type, options = {}) {
        if (!TYPES.includes(type)) throw new Error("Forme inconnue : " + type + ". Formes permises : " + TYPES.join(", "));
        if (objets.length >= MAX_OBJETS) throw new Error("Maximum " + MAX_OBJETS + " objets.");
        const o = normaliser(type, options, ++compteur);
        objets.push(o);
        return copie(o);
      },
      modifier(id, options) {
        const i = objets.findIndex(o => o.id === id);
        if (i < 0) throw new Error("Objet introuvable : " + id);
        const ancien = objets[i];
        objets[i] = normaliser(ancien.type, { ...ancien, ...options }, ancien.id);
        return copie(objets[i]);
      },
      // Change la couleur d'un objet (peindre) : [r, v, b] entre 0 et 1, ou "#rrggbb".
      peindre(id, couleur) { return api.modifier(id, { couleur }); },
      peindreTout(couleur) { objets.forEach(o => { o.couleur = couleurDe(couleur, o.couleur); }); return objets.length; },
      supprimer(id) { const n = objets.length; objets = objets.filter(o => o.id !== id); return objets.length < n; },
      vider() { objets = []; },
      liste() { return objets.map(copie); },
      exporterJSON() { return JSON.stringify({ objets: objets.map(copie) }, null, 2); },
      // Accepte un objet ou du texte JSON. Tout ou rien : si une forme est invalide, rien n'est changé.
      importerJSON(source) {
        let donnee = source;
        if (typeof source === "string") {
          const a = source.indexOf("{"), b = source.lastIndexOf("}");
          try { donnee = JSON.parse(source.slice(a, b + 1)); } catch { throw new Error("JSON illisible."); }
        }
        if (!donnee || !Array.isArray(donnee.objets)) throw new Error('JSON invalide : il faut { "objets": [...] }.');
        if (donnee.objets.length > MAX_OBJETS) throw new Error("Trop d'objets (maximum " + MAX_OBJETS + ").");
        const nouveaux = donnee.objets.map((o, i) => {
          if (!o || !TYPES.includes(o.type)) throw new Error("Forme inconnue à la position " + (i + 1) + ".");
          return normaliser(o.type, o, i + 1);
        });
        objets = nouveaux; compteur = nouveaux.length;
        return nouveaux.length;
      },
      // Fichier OBJ (Z vers le haut). Dans Blender : Fichier > Importer > Wavefront (.obj),
      // puis règle l'axe vertical sur Z. Si le modèle est couché, change cet axe.
      exporterOBJ() {
        let texte = "# Exporté par XIX (Z vers le haut, mètres)\n", decalage = 0;
        for (const o of objets) {
          const g = geometrie(o.type), M = matriceModele(o), N = matriceNormale(o);
          const n = g.pos.length / 3;
          texte += "o " + o.nom.replace(/\s+/g, "_") + "\n";
          for (let i = 0; i < n; i++) {
            const [x, y, z] = [g.pos[3 * i], g.pos[3 * i + 1], g.pos[3 * i + 2]];
            texte += "v " + [0, 1, 2].map(r => (M[r] * x + M[4 + r] * y + M[8 + r] * z + M[12 + r]).toFixed(5)).join(" ") + "\n";
          }
          for (let i = 0; i < n; i++) {
            const [x, y, z] = [g.nor[3 * i], g.nor[3 * i + 1], g.nor[3 * i + 2]];
            const v = [0, 1, 2].map(r => N[r] * x + N[3 + r] * y + N[6 + r] * z);
            const l = Math.hypot(...v) || 1;
            texte += "vn " + v.map(c => (c / l).toFixed(5)).join(" ") + "\n";
          }
          for (let t = 0; t < g.idx.length; t += 3) {
            const f = [0, 1, 2].map(k => { const i = g.idx[t + k] + decalage + 1; return i + "//" + i; });
            texte += "f " + f.join(" ") + "\n";
          }
          decalage += n;
        }
        return texte;
      }
    };
    return api;
  }

  // ---------- Affichage WebGL ----------
  const VS = "attribute vec3 aPos;attribute vec3 aNor;uniform mat4 uVP;uniform mat4 uModele;uniform mat3 uNormale;varying vec3 vN;void main(){vN=uNormale*aNor;gl_Position=uVP*uModele*vec4(aPos,1.0);}";
  const FS = "precision mediump float;varying vec3 vN;uniform vec3 uCouleur;uniform float uLumiere;void main(){vec3 n=normalize(vN);float d=max(dot(n,normalize(vec3(0.4,-0.6,0.8))),0.0);vec3 c=uLumiere>0.5?uCouleur*(0.35+0.65*d):uCouleur;gl_FragColor=vec4(c,1.0);}";

  function creer(canvas, options = {}) {
    const gl = canvas.getContext("webgl", { antialias: true });
    if (!gl) throw new Error("WebGL n'est pas disponible sur cet appareil.");
    const d = donnees();
    const fond = vec3(options.fond, [0.1, 0.1, 0.16], 0, 1);

    const shader = (type, source) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, source); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("Shader : " + gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("Programme 3D : " + gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const loc = {
      pos: gl.getAttribLocation(prog, "aPos"), nor: gl.getAttribLocation(prog, "aNor"),
      vp: gl.getUniformLocation(prog, "uVP"), modele: gl.getUniformLocation(prog, "uModele"),
      normale: gl.getUniformLocation(prog, "uNormale"), couleur: gl.getUniformLocation(prog, "uCouleur"),
      lumiere: gl.getUniformLocation(prog, "uLumiere")
    };
    const tampon = (cible, donneesTab, Type) => {
      const b = gl.createBuffer();
      gl.bindBuffer(cible, b); gl.bufferData(cible, new Type(donneesTab), gl.STATIC_DRAW);
      return b;
    };
    const tampons = {};
    const pourType = type => tampons[type] || (tampons[type] = (() => {
      const g = geometrie(type);
      return { pos: tampon(gl.ARRAY_BUFFER, g.pos, Float32Array), nor: tampon(gl.ARRAY_BUFFER, g.nor, Float32Array),
        idx: tampon(gl.ELEMENT_ARRAY_BUFFER, g.idx, Uint16Array), n: g.idx.length };
    })());

    // Grille au sol et axes
    const lignes = [], axeX = [0, 0, 0.002, 10, 0, 0.002], axeY = [0, 0, 0.002, 0, 10, 0.002];
    for (let i = -10; i <= 10; i++) if (i !== 0) lignes.push(-10, i, 0, 10, i, 0, i, -10, 0, i, 10, 0);
    const grille = { pos: tampon(gl.ARRAY_BUFFER, lignes, Float32Array), n: lignes.length / 3 };
    const axes = { x: tampon(gl.ARRAY_BUFFER, axeX, Float32Array), y: tampon(gl.ARRAY_BUFFER, axeY, Float32Array) };
    gl.vertexAttrib3f(loc.nor, 0, 0, 1);

    const cam = { yaw: -0.9, pitch: 0.5, dist: 8, cible: [0, 0, 0.5] };
    const reinitialiserCamera = () => Object.assign(cam, { yaw: -0.9, pitch: 0.5, dist: 8, cible: [0, 0, 0.5] });

    function dessiner() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const l = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== l || canvas.height !== h) { canvas.width = l; canvas.height = h; }
      gl.viewport(0, 0, l, h);
      gl.clearColor(fond[0], fond[1], fond[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);

      const oeil = [
        cam.cible[0] + cam.dist * Math.cos(cam.pitch) * Math.cos(cam.yaw),
        cam.cible[1] + cam.dist * Math.cos(cam.pitch) * Math.sin(cam.yaw),
        cam.cible[2] + cam.dist * Math.sin(cam.pitch)
      ];
      const vp = multiplier(perspective(0.8, l / h, 0.1, 500), regarder(oeil, cam.cible, [0, 0, 1]));
      gl.uniformMatrix4fv(loc.vp, false, new Float32Array(vp));
      const identite = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
      gl.uniformMatrix4fv(loc.modele, false, identite);
      gl.uniformMatrix3fv(loc.normale, false, new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]));

      gl.disableVertexAttribArray(loc.nor);
      gl.vertexAttrib3f(loc.nor, 0, 0, 1);
      gl.uniform1f(loc.lumiere, 0);
      const ligne = (b, n, c) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.enableVertexAttribArray(loc.pos); gl.vertexAttribPointer(loc.pos, 3, gl.FLOAT, false, 0, 0);
        gl.uniform3f(loc.couleur, c[0], c[1], c[2]); gl.drawArrays(gl.LINES, 0, n);
      };
      ligne(grille.pos, grille.n, [0.3, 0.3, 0.38]);
      ligne(axes.x, 2, [0.9, 0.2, 0.2]);
      ligne(axes.y, 2, [0.2, 0.8, 0.3]);

      gl.enableVertexAttribArray(loc.nor);
      gl.uniform1f(loc.lumiere, 1);
      for (const o of d._objets()) {
        const t = pourType(o.type);
        gl.uniformMatrix4fv(loc.modele, false, new Float32Array(matriceModele(o)));
        gl.uniformMatrix3fv(loc.normale, false, new Float32Array(matriceNormale(o)));
        gl.uniform3f(loc.couleur, o.couleur[0], o.couleur[1], o.couleur[2]);
        gl.bindBuffer(gl.ARRAY_BUFFER, t.pos);
        gl.enableVertexAttribArray(loc.pos); gl.vertexAttribPointer(loc.pos, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, t.nor);
        gl.vertexAttribPointer(loc.nor, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, t.idx);
        gl.drawElements(gl.TRIANGLES, t.n, gl.UNSIGNED_SHORT, 0);
      }
    }

    let actif = false;
    const boucle = () => { if (!actif) return; dessiner(); requestAnimationFrame(boucle); };

    // Souris et doigt : glisser = tourner, molette = zoom
    let glisse = null;
    const bas = e => { glisse = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); };
    const bouge = e => {
      if (!glisse) return;
      cam.yaw -= (e.clientX - glisse.x) * 0.01;
      cam.pitch = clamp(cam.pitch + (e.clientY - glisse.y) * 0.01, -1.5, 1.5);
      glisse = { x: e.clientX, y: e.clientY };
    };
    const haut = () => { glisse = null; };
    const molette = e => { e.preventDefault(); cam.dist = clamp(cam.dist * Math.exp(e.deltaY * 0.001), 1, 100); };
    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", bas);
    canvas.addEventListener("pointermove", bouge);
    canvas.addEventListener("pointerup", haut);
    canvas.addEventListener("pointercancel", haut);
    canvas.addEventListener("wheel", molette, { passive: false });

    return Object.assign(d, {
      camera: cam, reinitialiserCamera, dessiner,
      // Renvoie l'image actuelle de la 3D (data URL), par exemple pour l'afficher dans une <img>.
      capturer(type = "image/png") { dessiner(); return canvas.toDataURL(type); },
      demarrer() { if (!actif) { actif = true; boucle(); } },
      arreter() { actif = false; },
      detruire() {
        actif = false;
        canvas.removeEventListener("pointerdown", bas);
        canvas.removeEventListener("pointermove", bouge);
        canvas.removeEventListener("pointerup", haut);
        canvas.removeEventListener("pointercancel", haut);
        canvas.removeEventListener("wheel", molette);
      }
    });
  }

  function telecharger(nom, texte, type = "text/plain") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([texte], { type }));
    a.download = nom;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return { TYPES, donnees, creer, telecharger, _test: { geometrie, matriceModele, matriceNormale } };
})();
if (typeof module !== "undefined") module.exports = Modeleur3D;
