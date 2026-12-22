// Pizarra para dibujar ejercicios. Independiente del resto de la app:
//   Pizarra.svg(datos)                 -> dibujo como texto SVG (miniaturas, hoja para el campo)
//   Pizarra.crear(caja, datos, cambio) -> pizarra editable dentro de «caja»; llama a cambio(datos)
// datos = { campo, fondo, tam, col: {A,B,C,G}, it: [...] }, con posiciones de 0 a 1000.
const Pizarra = (() => {
  const CAMPO = { medio: [73, 57.5], entero: [110, 73], area: [73, 33], libre: [40, 30] };
  const PAL = ["#d7263d", "#ffd23f", "#2f8fff", "#ffffff", "#12213f", "#ff7a1a", "#111111", "#7a3fd1"];
  const NOM = { A: "Equipo A", B: "Equipo B", C: "Comodín", G: "Portero", balon: "Balón", cono: "Cono", pica: "Pica", valla: "Valla", porteria: "Portería", mini: "Miniportería", aro: "Aro", escalera: "Escalera", pase: "Pase", mov: "Movimiento", cond: "Conducción", tiro: "Tiro", zona: "Zona", texto: "Texto", mover: "Mover" };
  const TABS = { Jugadores: ["mover", "A", "B", "C", "G"], Material: ["mover", "balon", "cono", "pica", "valla", "porteria", "mini", "aro", "escalera"], Flechas: ["mover", "pase", "mov", "cond", "tiro"], Zonas: ["mover", "zona", "texto"] };
  const LINEAS = ["pase", "mov", "cond", "tiro"];
  const MATERIAL = ["balon", "cono", "pica", "valla", "porteria", "mini", "aro", "escalera"];
  const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt()};`);
  const copia = (o) => JSON.parse(JSON.stringify(o));
  const vacia = () => ({ campo: "medio", fondo: "cesped", tam: 1, col: { A: PAL[0], B: PAL[1], C: PAL[2], G: PAL[6] }, it: [] });

  // Los dibujos vienen de la base de datos (los escriben otras personas): solo pasan números, colores y
  // tipos conocidos, para que nada de lo guardado pueda colarse como código en la página.
  function limpia(d) {
    const base = vacia();
    if (!d || typeof d !== "object") return base;
    const n = (v, x = 0) => (Number.isFinite(Number(v)) ? Math.round(Math.min(1000, Math.max(-1000, Number(v))) * 10) / 10 : x);
    const color = (c, x) => (/^#[0-9a-f]{6}$/i.test(c) ? c : x);
    const it = (Array.isArray(d.it) ? d.it : []).slice(0, 300).map((o) => {
      if (o?.t === "p" && "ABCG".includes(o.k) && o.k) return { t: "p", k: o.k, n: String(o.n ?? "").slice(0, 3), x: n(o.x), y: n(o.y) };
      if (o?.t === "m" && MATERIAL.includes(o.k)) return { t: "m", k: o.k, x: n(o.x), y: n(o.y), r: n(o.r) };
      if (o?.t === "l" && LINEAS.includes(o.k)) return { t: "l", k: o.k, x: n(o.x), y: n(o.y), x2: n(o.x2), y2: n(o.y2), c: [n(o.c?.[0]), n(o.c?.[1])] };
      if (o?.t === "z") return { t: "z", x: n(o.x), y: n(o.y), w: Math.max(0, n(o.w)), h: Math.max(0, n(o.h)), c: color(o.c, "#ffffff") };
      if (o?.t === "t") return { t: "t", x: n(o.x), y: n(o.y), s: String(o.s ?? "").slice(0, 40) };
      return null;
    }).filter(Boolean);
    return {
      campo: CAMPO[d.campo] ? d.campo : base.campo,
      fondo: d.fondo === "blanco" ? "blanco" : "cesped",
      tam: [0.75, 1, 1.3].includes(Number(d.tam)) ? Number(d.tam) : 1,
      col: Object.fromEntries(Object.entries(base.col).map(([k, v]) => [k, color(d.col?.[k], v)])),
      it
    };
  }

  const alto = (d) => (1000 * CAMPO[d.campo][1]) / CAMPO[d.campo][0];
  function campo(d) {
    const [W] = CAMPO[d.campo], k = 1000 / W, h = alto(d), verde = d.fondo === "cesped";
    let s = `<rect width="1000" height="${h}" fill="${verde ? "#3f8f45" : "#fff"}"/>`;
    if (verde) for (let i = 0; i < 10; i += 2) s += `<rect x="${i * 100}" width="100" height="${h}" fill="#4a9b50"/>`;
    const medio = `<path d="M0 0H68V52.5H0Z M13.84 0V16.5H54.16V0 M24.84 0V5.5H43.16V0 M26.69 16.5A9.15 9.15 0 0 0 41.31 16.5 M24.85 52.5A9.15 9.15 0 0 1 43.15 52.5"/><circle cx="34" cy="11" r=".3"/><path d="M30.34 0V-2H37.66V0"/>`;
    const g = (b) => `<g transform="scale(${k}) translate(2.5 2.5)" fill="none" stroke="${verde ? "#fff" : "#7d8799"}" stroke-width=".28">${b}</g>`;
    if (d.campo === "medio" || d.campo === "area") s += g(medio);
    if (d.campo === "entero") s += g(`<g transform="matrix(0 1 1 0 0 0)">${medio}</g><g transform="matrix(0 1 -1 0 105 0)">${medio}</g>`);
    return s;
  }
  const curva = (a, b, c, t) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * b + t * t * c;
  const punto = (o, t) => [curva(o.x, (o.x + o.x2) / 2 + o.c[0] * 2, o.x2, t), curva(o.y, (o.y + o.y2) / 2 + o.c[1] * 2, o.y2, t)];
  const claro = (c) => { const n = parseInt(c.slice(1), 16); return (n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 > 140; };
  function flecha(o, tinta) {
    const L = Math.hypot(o.x2 - o.x, o.y2 - o.y) || 1, A = punto(o, Math.max(0, 1 - 26 / L)), a = Math.atan2(o.y2 - A[1], o.x2 - A[0]);
    const w = o.k === "tiro" ? 9 : 5, P = [], fin = Math.max(0, 1 - 16 / L);
    for (let i = 0; i <= 60; i++) {
      const t = (fin * i) / 60;
      let [x, y] = punto(o, t);
      if (o.k === "cond" && t < fin - 0.08) {
        const [u, v] = punto(o, t + 0.01), an = Math.atan2(v - y, u - x), s = Math.sin((t * L) / 9) * 9;
        x -= Math.sin(an) * s; y += Math.cos(an) * s;
      }
      P.push(`${x.toFixed(1)} ${y.toFixed(1)}`);
    }
    const r = (w + 15) * 1.35, tip = (b) => `${(o.x2 - Math.cos(a + b) * r).toFixed(1)},${(o.y2 - Math.sin(a + b) * r).toFixed(1)}`;
    return `<path d="M${P.join("L")}" fill="none" stroke="${tinta}" stroke-width="${w}" stroke-linejoin="round"${o.k === "mov" ? ' stroke-dasharray="17 11"' : ""}/><polygon points="${o.x2},${o.y2} ${tip(0.45)} ${tip(-0.45)}" fill="${tinta}"/>`;
  }
  function arco(w, h) {
    let s = `<path d="M${-w} 0V${-h}H${w}V0Z" fill="#ffffffb0"/>`;
    for (let x = -w + 10; x < w; x += 10) s += `<path d="M${x} 0V${-h}" stroke="#555" stroke-width="1"/>`;
    for (let y = -8; y > -h; y -= 8) s += `<path d="M${-w} ${y}H${w}" stroke="#555" stroke-width="1"/>`;
    return `${s}<path d="M${-w} 0V${-h}H${w}V0" fill="none" stroke="#111" stroke-width="5"/>`;
  }
  const MAT = {
    balon: () => '<circle r="13" fill="#fff" stroke="#111" stroke-width="2.5"/><path d="M0-6 6-1 4 6H-4L-6-1Z" fill="#111"/>',
    cono: () => '<path d="M0-19 14 13H-14Z" fill="#ff7a1a" stroke="#7a3200" stroke-width="2"/><path d="M-19 14H19" stroke="#7a3200" stroke-width="5" stroke-linecap="round"/>',
    pica: () => '<ellipse cy="26" rx="13" ry="5" fill="#111"/><path d="M0 26V-32" stroke="#ffd23f" stroke-width="7" stroke-linecap="round"/>',
    valla: () => '<path d="M-26 15V-13H26V15" fill="none" stroke="#111" stroke-width="10"/><path d="M-26 15V-13H26V15" fill="none" stroke="#ffd23f" stroke-width="6"/>',
    porteria: () => arco(50, 30), mini: () => arco(26, 18),
    aro: () => '<circle r="20" fill="none" stroke="#111" stroke-width="8"/><circle r="20" fill="none" stroke="#ff4fa0" stroke-width="5"/>',
    escalera: () => '<rect x="-62" y="-15" width="124" height="30" fill="#0003" stroke="#ffd23f" stroke-width="5"/><path d="M-37-15V15M-12-15V15M13-15V15M38-15V15" stroke="#ffd23f" stroke-width="4"/>'
  };
  const ficha = (c, n, r = 27) => `<circle r="${r}" fill="${c}" stroke="${claro(c) ? "#111" : "#fff"}" stroke-width="3"/><text y="${r * 0.36}" text-anchor="middle" font-family="Arial Narrow,Arial,sans-serif" font-weight="700" font-size="${String(n).length > 2 ? r * 0.8 : r * 1.12}" fill="${claro(c) ? "#111" : "#fff"}">${esc(n)}</text>`;
  function elemento(o, d) {
    const z = d.tam, tinta = d.fondo === "cesped" ? "#ffffff" : "#12213f";
    if (o.t === "z") return `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" fill="${o.c}" fill-opacity=".18" stroke="${d.fondo === "blanco" && o.c === "#ffffff" ? "#12213f" : o.c}" stroke-width="4" stroke-dasharray="14 8"/>`;
    if (o.t === "l") return flecha(o, tinta);
    if (o.t === "t") return `<text x="${o.x}" y="${o.y}" text-anchor="middle" font-family="Arial,sans-serif" font-weight="600" font-size="${32 * z}" fill="${tinta}" stroke="${d.fondo === "cesped" ? "#1d4d22" : "#fff"}" stroke-width="5" paint-order="stroke">${esc(o.s)}</text>`;
    return `<g transform="translate(${o.x} ${o.y}) scale(${z})${o.r ? ` rotate(${o.r})` : ""}">${o.t === "p" ? ficha(d.col[o.k], o.n) : MAT[o.k]()}</g>`;
  }
  const ORDEN = { z: 0, l: 1, m: 2, t: 4, p: 3 };
  const pinta = (d) => campo(d) + d.it.map((o, i) => [o, i]).sort((a, b) => ORDEN[a[0].t] - ORDEN[b[0].t] || a[1] - b[1]).map(([o]) => elemento(o, d)).join("");
  function svg(datos, etiqueta = "Dibujo del ejercicio") {
    const d = limpia(datos);
    return `<svg viewBox="0 0 1000 ${alto(d)}" role="img" aria-label="${esc(etiqueta)}">${pinta(d)}</svg>`;
  }

  function crear(caja, datos, cambio = () => {}) {
    let d = limpia(datos), util = "mover", tab = "Jugadores", sel = -1, atras = [], delante = [], acto = null, nuevo = null, antes = null;
    caja.innerHTML = `
      <div class="pz-opts"><select data-p="campo" aria-label="Tipo de campo"><option value="medio">Medio campo</option><option value="entero">Campo entero</option><option value="area">Zona de área</option><option value="libre">Espacio libre</option></select>
        <select data-p="fondo" aria-label="Fondo"><option value="cesped">Césped</option><option value="blanco">Blanco (papel)</option></select>
        <select data-p="tam" aria-label="Tamaño de las fichas"><option value="0.75">Fichas pequeñas</option><option value="1">Fichas medianas</option><option value="1.3">Fichas grandes</option></select>
        <button type="button" class="pz-b" data-p="undo">Deshacer</button><button type="button" class="pz-b" data-p="redo">Rehacer</button><button type="button" class="pz-b" data-p="vaciar">Vaciar</button></div>
      <svg data-p="campo-svg" class="pz-campo" tabindex="0" role="application" aria-label="Campo. Elige una herramienta y toca para colocarla."></svg>
      <div class="pz-sel" data-p="sel" aria-live="polite"></div>
      <div class="pz-tabs" data-p="tabs" role="tablist"></div><div class="pz-tools" data-p="tools"></div>`;
    const $ = (k) => caja.querySelector(`[data-p="${k}"]`), P = $("campo-svg");
    const foto = () => JSON.stringify(d);
    const asas = (o) => (o.t === "l" ? [["ini", o.x, o.y], ["cur", ...punto(o, 0.5)], ["fin", o.x2, o.y2]] : o.t === "z" ? [["nw", o.x, o.y], ["se", o.x + o.w, o.y + o.h]] : []);
    function dibuja() {
      P.setAttribute("viewBox", `0 0 1000 ${alto(d)}`);
      let s = pinta(d) + (nuevo ? elemento(nuevo, d) : "");
      const o = d.it[sel];
      if (o) s += o.t === "l" || o.t === "z"
        ? asas(o).map(([k, x, y]) => `<circle cx="${x}" cy="${y}" r="17" fill="${k === "cur" ? "#fff" : "#ffd23f"}" stroke="#12213f" stroke-width="4"/>`).join("")
        : `<circle cx="${o.x}" cy="${o.y - (o.t === "t" ? 10 : 0)}" r="${44 * d.tam}" fill="none" stroke="#ffd23f" stroke-width="6" stroke-dasharray="12 7"/>`;
      P.innerHTML = s;
      $("undo").disabled = !atras.length; $("redo").disabled = !delante.length;
      $("campo").value = d.campo; $("fondo").value = d.fondo; $("tam").value = String(d.tam);
    }
    const metros = (o) => { const k = CAMPO[d.campo][0] / 1000; return [Math.max(1, Math.round(Math.max(o.w, o.h) * k)), Math.max(1, Math.round(Math.min(o.w, o.h) * k))]; };
    function barra() {
      const o = d.it[sel];
      if (!o) {
        $("sel").innerHTML = `<p>${util === "mover" ? "Toca un elemento para cambiarlo, o arrástralo." : LINEAS.includes(util) ? `${NOM[util]}: arrastra desde el inicio hasta el final.` : util === "zona" ? "Arrastra para dibujar la zona." : `${NOM[util]}: toca el campo para colocar.`}</p>`;
        return;
      }
      let s = "";
      if (o.t === "p") s += `<input data-n aria-label="Número o letra" maxlength="3" value="${esc(o.n)}">`;
      if (o.t === "t") s += `<input data-s aria-label="Texto" maxlength="40" value="${esc(o.s)}">`;
      if (o.t === "z") s += `<p>${metros(o).join(" x ")} m</p>`;
      if (o.t === "m" && !["balon", "cono", "aro", "pica"].includes(o.k)) s += '<button type="button" class="pz-b" data-a="rot">Girar</button>';
      if (o.t === "l" && (o.c[0] || o.c[1])) s += '<button type="button" class="pz-b" data-a="rec">Recta</button>';
      s += '<button type="button" class="pz-b" data-a="dup">Duplicar</button><button type="button" class="pz-b" data-a="del">Borrar</button>';
      if (o.t === "p" || o.t === "z") s += PAL.map((c) => `<button type="button" class="pz-sw" data-c="${c}" aria-label="Cambiar color"><i style="background:${c}"></i></button>`).join("");
      $("sel").innerHTML = s;
    }
    const icono = (k) => {
      if (k === "mover") return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m6 3 13 9-6 1.5L10 20Z"/></svg>';
      if (d.col[k]) return `<svg viewBox="-32 -32 64 64">${ficha(d.col[k], k === "G" ? "P" : k)}</svg>`;
      if (MAT[k]) return `<svg viewBox="-66 -42 132 80">${MAT[k]()}</svg>`;
      if (k === "zona") return '<svg viewBox="0 0 46 28"><rect x="6" y="4" width="34" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-dasharray="5 3"/></svg>';
      if (k === "texto") return '<svg viewBox="0 0 46 28"><path d="M13 5H33M23 5V24" stroke="currentColor" stroke-width="3.5"/></svg>';
      return `<svg viewBox="0 0 170 60">${flecha({ k, x: 6, y: 30, x2: 164, y2: 30, c: [0, 0] }, "currentColor")}</svg>`;
    };
    function menu() {
      $("tabs").innerHTML = Object.keys(TABS).map((t) => `<button type="button" role="tab" aria-selected="${t === tab}" data-t="${t}">${t}</button>`).join("");
      $("tools").innerHTML = TABS[tab].map((k) => `<button type="button" data-k="${k}" aria-pressed="${k === util}">${icono(k)}${NOM[k]}</button>`).join("");
    }
    const todo = () => { dibuja(); barra(); };
    function historia(b) { if (b !== foto()) { atras.push(b); if (atras.length > 80) atras.shift(); delante = []; cambio(copia(d)); } }
    function cambia(fn) { const b = foto(); fn(); historia(b); todo(); }
    function vuelve(a, b) { if (!a.length) return; b.push(foto()); d = JSON.parse(a.pop()); sel = -1; cambio(copia(d)); todo(); menu(); }
    const siguiente = (k) => (k === "C" ? "C" : k === "G" ? "P" : String(d.it.filter((o) => o.k === k).reduce((a, o) => Math.max(a, Number(o.n) || 0), 0) + 1));
    const pos = (e) => { const r = P.getBoundingClientRect(), h = alto(d), l = (v, m) => Math.round(Math.min(m, Math.max(0, v))); return [l(((e.clientX - r.left) / r.width) * 1000, 1000), l(((e.clientY - r.top) / r.height) * h, h)]; };
    // Se busca por posición (no por el elemento tocado) para que el toque no se pierda al redibujar.
    function busca(x, y) {
      let b = -1, bd = 1e9;
      d.it.forEach((o, i) => {
        let D = 1e9, R = 0;
        if (o.t === "p" || o.t === "m") { D = Math.hypot(o.x - x, o.y - (["porteria", "mini"].includes(o.k) && !o.r ? 12 : 0) - y); R = ["porteria", "escalera"].includes(o.k) ? 58 : 44; }
        else if (o.t === "t") { D = Math.max(Math.abs(o.x - x) - o.s.length * 8, Math.abs(o.y - 10 - y)); R = 30; }
        else if (o.t === "l") { for (let t = 0; t <= 1; t += 0.04) { const [u, v] = punto(o, t); D = Math.min(D, Math.hypot(u - x, v - y) + 15); } R = 41; }
        else if (x > o.x - 15 && x < o.x + o.w + 15 && y > o.y - 15 && y < o.y + o.h + 15) { D = 500; R = 600; }
        if (D <= R && D < bd) { bd = D; b = i; }
      });
      return b;
    }
    P.addEventListener("pointerdown", (e) => {
      if (acto || e.button) return;
      e.preventDefault(); P.focus({ preventScroll: true });
      try { P.setPointerCapture(e.pointerId); } catch { /* algunos navegadores no lo permiten */ }
      const [x, y] = pos(e), b = foto(), s = d.it[sel], linea = LINEAS.includes(util), id = e.pointerId;
      const asa = s && asas(s).find((a) => Math.hypot(a[1] - x, a[2] - y) < 36);
      if (asa) { acto = { id, m: asa[0], o: s, b, x, y, c: copia(s) }; return; }
      if (linea || util === "zona") { sel = -1; nuevo = linea ? { t: "l", k: util, x, y, x2: x, y2: y, c: [0, 0] } : { t: "z", x, y, w: 0, h: 0, c: "#ffffff" }; acto = { id, m: "nuevo", b, x, y }; dibuja(); return; }
      let i = busca(x, y);
      if (i >= 0 && d.it[i].t === "z" && util !== "mover") i = -1;
      if (i < 0 && util !== "mover") { d.it.push(d.col[util] ? { t: "p", k: util, n: siguiente(util), x, y } : util === "texto" ? { t: "t", x, y, s: "Texto" } : { t: "m", k: util, x, y, r: 0 }); i = d.it.length - 1; }
      sel = i; acto = i < 0 ? null : { id, m: "mueve", o: d.it[i], b, x, y, c: copia(d.it[i]) }; todo();
    });
    P.addEventListener("pointermove", (e) => {
      if (!acto || e.pointerId !== acto.id) return;
      const [x, y] = pos(e), { o, c, m } = acto, dx = x - acto.x, dy = y - acto.y;
      if (m === "nuevo") { if (nuevo.t === "l") { nuevo.x2 = x; nuevo.y2 = y; } else { nuevo.x = Math.min(x, acto.x); nuevo.y = Math.min(y, acto.y); nuevo.w = Math.abs(dx); nuevo.h = Math.abs(dy); } }
      else if (m === "mueve") { if (!acto.ya && Math.hypot(dx, dy) < 7) return; acto.ya = true; o.x = c.x + dx; o.y = c.y + dy; if (o.t === "l") { o.x2 = c.x2 + dx; o.y2 = c.y2 + dy; } }
      else if (m === "ini") { o.x = x; o.y = y; } else if (m === "fin") { o.x2 = x; o.y2 = y; }
      else if (m === "cur") o.c = [x - (o.x + o.x2) / 2, y - (o.y + o.y2) / 2];
      else if (m === "nw") { o.x = Math.min(x, c.x + c.w - 20); o.y = Math.min(y, c.y + c.h - 20); o.w = c.x + c.w - o.x; o.h = c.y + c.h - o.y; }
      else if (m === "se") { o.w = Math.max(20, x - o.x); o.h = Math.max(20, y - o.y); }
      dibuja();
    });
    const suelta = (e) => {
      if (!acto || e.pointerId !== acto.id) return;
      const a = acto; acto = null;
      if (nuevo) { const g = nuevo; nuevo = null; if (e.type === "pointerup" && (g.t === "l" ? Math.hypot(g.x2 - g.x, g.y2 - g.y) > 35 : g.w > 25 && g.h > 25)) { d.it.push(g); sel = d.it.length - 1; } }
      if (e.type === "pointercancel") d = JSON.parse(a.b);
      if (sel >= d.it.length) sel = -1;
      historia(a.b); todo();
    };
    P.addEventListener("pointerup", suelta); P.addEventListener("pointercancel", suelta);
    P.addEventListener("keydown", (e) => {
      const o = d.it[sel], v = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) vuelve(delante, atras); else vuelve(atras, delante); }
      else if (o && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); cambia(() => { d.it.splice(sel, 1); sel = -1; }); }
      else if (o && v) { e.preventDefault(); cambia(() => { o.x += v[0]; o.y += v[1]; if (o.t === "l") { o.x2 += v[0]; o.y2 += v[1]; } }); }
    });
    $("sel").addEventListener("click", (e) => {
      const t = e.target.closest("button"), o = d.it[sel];
      if (!t || !o) return;
      const a = t.dataset.a, c = t.dataset.c;
      cambia(() => {
        if (c) { if (o.t === "z") o.c = c; else d.col[o.k] = c; }
        if (a === "rot") o.r = ((o.r || 0) + 45) % 360;
        if (a === "rec") o.c = [0, 0];
        if (a === "del") { d.it.splice(sel, 1); sel = -1; }
        if (a === "dup") { const n = copia(o); n.x += 50; n.y += 50; if (n.t === "l") { n.x2 += 50; n.y2 += 50; } if (n.t === "p" && "AB".includes(n.k)) n.n = siguiente(n.k); d.it.push(n); sel = d.it.length - 1; }
      });
      if (c) menu();
    });
    $("sel").addEventListener("focusin", () => { antes = foto(); });
    $("sel").addEventListener("input", (e) => { const o = d.it[sel]; if (!o) return; if ("n" in e.target.dataset) o.n = e.target.value; if ("s" in e.target.dataset) o.s = e.target.value; dibuja(); cambio(copia(d)); });
    $("sel").addEventListener("change", () => { if (antes) { historia(antes); antes = foto(); dibuja(); } });
    $("tabs").addEventListener("click", (e) => { const t = e.target.closest("button"); if (!t) return; tab = t.dataset.t; util = TABS[tab][1]; sel = -1; menu(); todo(); });
    $("tools").addEventListener("click", (e) => { const t = e.target.closest("button"); if (!t) return; util = t.dataset.k; sel = -1; menu(); todo(); });
    $("undo").onclick = () => vuelve(atras, delante); $("redo").onclick = () => vuelve(delante, atras);
    $("vaciar").onclick = () => cambia(() => { d.it = []; sel = -1; });
    $("campo").onchange = (e) => cambia(() => { const a = alto(d); d.campo = e.target.value; const k = alto(d) / a; d.it.forEach((o) => { o.y *= k; if (o.t === "l") o.y2 *= k; if (o.t === "z") o.h *= k; }); });
    $("fondo").onchange = (e) => cambia(() => { d.fondo = e.target.value; });
    $("tam").onchange = (e) => cambia(() => { d.tam = Number(e.target.value); });
    menu(); todo();
    return { datos: () => copia(d), jugadores: () => d.it.filter((o) => o.t === "p").length };
  }
  return { svg, crear, limpia, vacia };
})();
