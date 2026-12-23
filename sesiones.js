// Sesiones de entrenamiento (microciclo en calendario) y biblioteca de ejercicios. Solo cuerpo técnico.
// Usa de app.js: state, canEdit, isClubCoordinator, supabaseRequest, teamFixtures, escapeHtml...
// Los datos van en tablas propias (supabase-sesiones.sql), no en el estado de la temporada: así un
// entrenador que guarda una sesión no choca con quien está guardando un partido.
// Si las tablas todavía no existen, funciona en «modo prueba»: todo se queda en este navegador.
const Sesiones = (() => {
  const h = (v) => escapeHtml(v ?? "").replaceAll("`", "&#096;");
  const CARGAS = { "Baja (activación)": ["b", "Baja", "espacios cortos"], Fuerza: ["f", "Fuerza", "espacios cortos"], Resistencia: ["r", "Resistencia", "espacios grandes"], Velocidad: ["v", "Velocidad", "espacios cortos"] };
  const EDADES = ["Prebenjamín", "Benjamín", "Alevín", "Infantil", "Cadete", "Juvenil", "Regional"];
  const PARTES = ["Calentamiento", "Fase principal", "Vuelta a la calma"];
  const MODALIDADES = ["Fútbol 7", "Fútbol 11", "Los dos"];
  const LISTAS = {
    modalidad: ["Modalidad", MODALIDADES],
    parte: ["Parte de la sesión", ["Calentamiento", "Calentamiento o principal", "Principal", "Vuelta a la calma"]],
    tipo: ["Tipo", ["Rondo", "Posesión", "Juego de posición", "Rueda de pases", "Enfrentamiento", "Espacio reducido", "Partido reducido", "Partido condicionado", "Situación táctica", "Finalización", "Evoluciones", "ABP", "Porteros", "Físico", "Lúdico", "Estiramientos"]],
    carga: ["Carga", Object.keys(CARGAS)],
    exig: ["Exigencia (1 a 10)", ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]],
    fase: ["Fase del juego", ["Ataque", "Defensa", "Ataque y defensa", "Ataque y transición", "Transiciones"]],
    sector: ["Sector", ["Inicio", "Creación", "Finalización", "Todos"]],
    carril: ["Carril", ["Centro", "Banda", "Todos"]],
    linea: ["Línea", ["Todas", "Porteros", "Defensas", "Medios", "Delanteros", "Defensas y medios", "Medios y delanteros"]],
    grupo: ["Grupo", ["Individual / duelos", "Grupo reducido", "Por líneas", "Equipo"]],
    desde: ["Edad desde", EDADES],
    hasta: ["Edad hasta", EDADES]
  };
  const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
  const ui = { vista: "semana", lunes: "", mes: "", filtros: {}, cargado: false, cargando: false, error: "", sesionesDe: "" };
  const db = { modo: "remoto", ej: new Map(), ses: new Map(), img: new Map() };

  // ---------- Datos ----------
  const miEmail = () => (authSession?.user?.email || "").toLocaleLowerCase("es");
  const faltaTabla = (e) => /PGRST205|PGRST202|42P01|Could not find the table|does not exist/i.test(String(e?.message || e));
  let idb = null;
  function kv(modo, fn) {
    idb ||= new Promise((ok, mal) => {
      const r = indexedDB.open("ferreries-sesiones-prueba", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
    });
    return idb.then((b) => new Promise((ok, mal) => {
      const t = b.transaction("kv", modo), q = fn(t.objectStore("kv"));
      t.oncomplete = () => ok(q?.result); t.onerror = () => mal(t.error);
    }));
  }
  const lee = (k) => kv("readonly", (s) => s.get(k)), escribe = (k, v) => kv("readwrite", (s) => s.put(v, k));
  const guardaPrueba = async () => { await escribe("ej", [...db.ej.values()]); await escribe("ses", [...db.ses.values()]); };

  async function carga(forzar = false) {
    const equipo = state.activeTeamId;
    if (!authSession?.access_token || ui.cargando) return;
    if (!forzar && ui.cargado && ui.sesionesDe === equipo) return;
    ui.cargando = true; ui.error = "";
    try {
      if (!ui.cargado || forzar) {
        try {
          const f = [];
          for (let i = 0; ; i += 1000) {
            const p = await supabaseRequest(`ferreries_ejercicios?select=id,autor,visibilidad,ficha,dibujo,con_imagen&borrado=eq.false&order=creado.asc,id.asc&limit=1000&offset=${i}`);
            f.push(...(p || [])); if (!p || p.length < 1000) break;
          }
          db.modo = "remoto"; db.ej = new Map(f.map((e) => [e.id, e]));
        } catch (error) {
          if (!faltaTabla(error)) throw error;
          db.modo = "prueba";
          db.ej = new Map(((await lee("ej")) || []).map((e) => [e.id, e]));
          db.ses = new Map(((await lee("ses")) || []).map((s) => [s.id, s]));
        }
      }
      if (db.modo === "remoto") {
        const s = canEdit() ? await supabaseRequest(`ferreries_sesiones?select=id,equipo,fecha,datos&equipo=eq.${encodeURIComponent(equipo)}&order=fecha.asc&limit=1000`) : [];
        db.ses = new Map((s || []).map((x) => [x.id, x]));
      }
      ui.cargado = true; ui.sesionesDe = equipo;
    } catch (error) {
      console.error(error); ui.error = "No se han podido cargar los datos. Comprueba la conexión y vuelve a intentarlo.";
    } finally { ui.cargando = false; }
    if (state.activeTeamId !== equipo) return carga();
    repinta();
  }
  async function guardaSesion(s) {
    if (db.modo === "remoto") await supabaseRequest("ferreries_sesiones?on_conflict=id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify([{ id: s.id, equipo: s.equipo, fecha: s.fecha, datos: s.datos }]) });
    db.ses.set(s.id, s);
    if (db.modo === "prueba") await guardaPrueba();
  }
  async function borraSesion(id) {
    if (db.modo === "remoto") await supabaseRequest(`ferreries_sesiones?id=eq.${encodeURIComponent(id)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
    db.ses.delete(id);
    if (db.modo === "prueba") await guardaPrueba();
  }
  async function guardaEjercicio(e, esNuevo, imagen) {
    const cuerpo = { visibilidad: e.visibilidad, ficha: e.ficha, dibujo: e.dibujo, con_imagen: e.con_imagen };
    if (db.modo === "remoto") {
      if (esNuevo) await supabaseRequest("ferreries_ejercicios", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify([{ id: e.id, ...cuerpo }]) });
      else {
        const r = await supabaseRequest(`ferreries_ejercicios?id=eq.${encodeURIComponent(e.id)}&select=id`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(cuerpo) });
        if (!r?.length) throw new Error("Este ejercicio solo lo puede cambiar quien lo creó o un coordinador.");
      }
      if (imagen) await supabaseRequest("ferreries_ejercicio_imagenes?on_conflict=ejercicio_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify([{ ejercicio_id: e.id, imagen }]) });
    }
    db.ej.set(e.id, e);
    if (imagen) db.img.set(e.id, imagen);
    if (db.modo === "prueba") { if (imagen) await escribe(`img:${e.id}`, imagen); await guardaPrueba(); }
  }
  // No se elimina de verdad: las sesiones antiguas que lo usan siguen mostrando su dibujo.
  async function borraEjercicio(id) {
    if (db.modo === "remoto") {
      const r = await supabaseRequest(`ferreries_ejercicios?id=eq.${encodeURIComponent(id)}&select=id`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ borrado: true }) });
      if (!r?.length) throw new Error("Este ejercicio solo lo puede borrar quien lo creó o un coordinador.");
    }
    db.ej.delete(id);
    if (db.modo === "prueba") await guardaPrueba();
  }
  const buenaImagen = (s) => /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(s || "");
  async function traeImagenes(ids) {
    const faltan = [...new Set(ids)].filter((i) => !db.img.has(i));
    if (faltan.length && db.modo === "prueba") for (const i of faltan) db.img.set(i, (await lee(`img:${i}`)) || "");
    else if (faltan.length) {
      const lista = faltan.map((i) => `"${i.replace(/["\\]/g, "")}"`).join(",");
      const r = await supabaseRequest(`ferreries_ejercicio_imagenes?select=ejercicio_id,imagen&ejercicio_id=in.(${encodeURIComponent(lista)})`);
      faltan.forEach((i) => db.img.set(i, ""));
      (r || []).forEach((x) => db.img.set(x.ejercicio_id, x.imagen));
    }
  }
  // Las miniaturas se piden de pocas en pocas, según aparecen en pantalla.
  let cola = new Map(), reloj = null;
  const mira = new IntersectionObserver((en) => {
    en.filter((x) => x.isIntersecting).forEach(({ target }) => { mira.unobserve(target); cola.set(target, target.dataset.img); });
    if (cola.size && !reloj) reloj = setTimeout(async () => {
      const lote = [...cola]; cola = new Map(); reloj = null;
      for (let i = 0; i < lote.length; i += 12) {
        const p = lote.slice(i, i + 12);
        try { await traeImagenes(p.map((x) => x[1])); } catch (error) { console.error(error); }
        p.forEach(([el, id]) => { const s = db.img.get(id); if (buenaImagen(s)) { const im = new Image(); im.alt = "Dibujo del ejercicio"; im.src = s; el.replaceChildren(im); } else el.textContent = "Sin dibujo"; });
      }
    }, 80);
  }, { rootMargin: "200px" });
  const vigila = (raiz) => raiz.querySelectorAll("[data-img]").forEach((el) => mira.observe(el));
  const dibujo = (e) => (e.con_imagen ? `<div class="ses-dib" data-img="${h(e.id)}"></div>` : e.dibujo ? `<div class="ses-dib">${Pizarra.svg(e.dibujo)}</div>` : '<div class="ses-dib ses-dib-no">Sin dibujo</div>');

  // ---------- Utilidades ----------
  const num = (v) => { const n = parseFloat(String(v ?? "").replace(",", ".")); return n > 0 ? n : 0; };
  const fm = (v) => String(Math.round(v * 10) / 10).replace(".", ",");
  const minutos = (f) => { const s = num(f.series), m = num(f.min); return s && m ? Math.round(s * m + (s - 1) * num(f.desc2)) : Math.round(m); };
  const m2 = (f) => { const a = num(f.sup) || num(f.largo) * num(f.ancho), j = num(f.jug); return a && j ? Math.round(a / j) : 0; };
  const espacio = (f) => f.espacio || (num(f.largo) && num(f.ancho) ? `${fm(num(f.largo))} x ${fm(num(f.ancho))} m` : "");
  const chip = (c) => (CARGAS[c] ? `<span class="ses-c ses-c-${CARGAS[c][0]}">${CARGAS[c][1]}</span>` : "");
  const corto = (t, c) => `<span class="ses-c ses-c-${c}">${t[0]}<em>${t.slice(1)}</em></span>`;
  const fecha = (iso, op) => new Intl.DateTimeFormat("es-ES", op).format(new Date(`${iso}T00:00:00`));
  const lunesDe = (iso) => { const d = new Date(`${iso}T00:00:00`); return addDaysIso(iso, -((d.getDay() + 6) % 7)); };
  const dif = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86400000);
  const edadEquipo = () => { const t = normalizeSearchText(`${state.activeTeamId} ${currentTeam()?.name || ""}`); return EDADES.find((e) => t.includes(normalizeSearchText(e))) || ""; };
  const pequenos = () => ["Prebenjamín", "Benjamín", "Alevín"].includes(edadEquipo());
  const puedeEditar = (e) => e.autor === miEmail() || (e.visibilidad === "comun" && isClubCoordinator());
  function autorDe(e) {
    if (e.ficha.fuente) return e.ficha.fuente;
    if (e.autor === miEmail()) return "Mío";
    const c = Object.entries(TEAM_LOGIN_ACCOUNTS).find(([, x]) => x.email === e.autor);
    return c ? shortTeamName(teamName(c[1].teamId)) : "Coordinación";
  }
  function avisa(t) {
    let el = document.querySelector(".ses-toast");
    if (!el) { el = document.createElement("div"); el.className = "ses-toast"; el.setAttribute("role", "status"); }
    (document.querySelector("dialog.ses-dlg[open]:last-of-type") || document.body).append(el);
    el.textContent = t; clearTimeout(avisa.t); avisa.t = setTimeout(() => el.remove(), 3500);
  }
  async function intenta(boton, fn) {
    boton.disabled = true;
    try { await fn(); return true; } catch (error) { console.error(error); avisa(/^(Este|La) /.test(error.message) ? error.message : "No se ha podido guardar. Comprueba la conexión y vuelve a intentarlo."); return false; } finally { boton.disabled = false; }
  }
  function ventana(html, clase = "") {
    const d = document.createElement("dialog");
    d.className = `ses-dlg ${clase}`; d.innerHTML = html; document.body.append(d);
    d.addEventListener("close", () => { d.remove(); });
    d.addEventListener("cancel", (e) => { if (d.antesDeCerrar && !d.antesDeCerrar()) e.preventDefault(); });
    d.querySelectorAll("[data-cerrar]").forEach((b) => { b.onclick = () => { if (!d.antesDeCerrar || d.antesDeCerrar()) d.close(); }; });
    d.showModal(); return d;
  }
  const activa = () => state.activeView === "statistics" && ["sessions", "library"].includes(statisticsTab);
  function repinta() { if (activa()) { renderStatistics(); applyAccessMode(); } }

  // ---------- Microciclo ----------
  function partidos(desde, hasta) {
    const v = new Map();
    teamFixtures().filter((f) => !f.bye && f.when >= desde && f.when <= hasta).forEach((f) => v.set(f.when, { fecha: f.when, texto: `${f.ownSide === "home" ? "Contra" : "En campo de"} ${f.rival}`, hora: f.exact?.time || "", segura: Boolean(f.exact?.date) }));
    activeMatches().filter((m) => m.date >= desde && m.date <= hasta && !v.has(m.date)).forEach((m) => v.set(m.date, { fecha: m.date, texto: `${m.home} – ${m.away}`, hora: "", segura: true }));
    return v;
  }
  const diasEquipo = () => db.ses.get(`cfg:${state.activeTeamId}`)?.datos?.dias || [];
  const semana = (l) => db.ses.get(`sem:${state.activeTeamId}:${l}`)?.datos || {};
  const sesionesDia = (f) => [...db.ses.values()].filter((s) => s.fecha === f && s.equipo === state.activeTeamId);
  // Carga propuesta para cada día de entreno, según cuántas sesiones hay y cuándo fue el último partido.
  function propuesta(lunes) {
    const j = partidos(addDaysIso(lunes, -8), addDaysIso(lunes, 13)), r = {};
    const dias = diasEquipo().map((d) => addDaysIso(lunes, d)).filter((f) => !j.has(f)).sort();
    if (pequenos()) { dias.forEach((f, i) => { r[f] = { carga: "", texto: ["Técnica y coordinación", "Juego con balón en grupo", "Partidos reducidos y finalización"][i % 3] }; }); return r; }
    const plan = { 1: ["Resistencia"], 2: ["Resistencia", "Velocidad"], 3: ["", "Resistencia", "Velocidad"], 4: ["Baja (activación)", "Fuerza", "Resistencia", "Velocidad"] }[dias.length] || ["Baja (activación)", "Fuerza", "Resistencia", "Velocidad", ...Array(3).fill("Baja (activación)")];
    dias.forEach((f, i) => {
      const antes = [...j.keys()].filter((x) => x < f).sort().pop(), luego = [...j.keys()].filter((x) => x > f).sort()[0];
      const pasados = antes ? dif(antes, f) : 9, faltan = luego ? dif(f, luego) : 9;
      let c = plan[i] || (pasados <= 1 ? "Baja (activación)" : "Velocidad"), nota = "";
      if (pasados <= 1) { c = "Baja (activación)"; nota = "Se jugó ayer: recuperación para los que jugaron y trabajo en espacio corto para el resto."; }
      else if (faltan <= 1 && ["Resistencia", "Fuerza"].includes(c)) { c = "Velocidad"; nota = "Mañana hay partido: poco volumen."; }
      else if (c === "Velocidad" && faltan <= 2) nota = "Poco volumen y ABP: el partido está cerca.";
      r[f] = { carga: c, nota, texto: `${CARGAS[c][1]} · ${CARGAS[c][2]}` };
    });
    return r;
  }
  const minutosSesion = (d) => (d.partes || []).flatMap((x) => x.it || []).reduce((a, i) => a + num(i.min), 0);
  const cinta = () => (db.modo === "prueba" ? '<p class="ses-aviso"><strong>Modo prueba.</strong> Falta activar la base de datos: lo que guardes se queda solo en este navegador.</p>' : "");

  function htmlSesiones() {
    if (!authSession?.access_token) return '<div class="empty-state">Las sesiones solo las ve el cuerpo técnico. Inicia sesión para verlas.</div>';
    if (!canEdit()) return '<div class="empty-state">Las sesiones de este equipo solo las ven su entrenador y los coordinadores. Elige tu equipo en el menú.</div>';
    if (ui.error) return `<div class="empty-state">${h(ui.error)} <button class="secondary-button" type="button" data-s="recarga">Reintentar</button></div>`;
    if (!ui.cargado || ui.sesionesDe !== state.activeTeamId) { carga(); return '<div class="empty-state">Cargando las sesiones…</div>'; }
    ui.lunes ||= lunesDe(todayIso()); ui.mes ||= todayIso().slice(0, 7);
    const mes = ui.vista === "mes", l = ui.lunes, dom = addDaysIso(l, 6);
    const titulo = mes ? fecha(`${ui.mes}-01`, { month: "long", year: "numeric" }) : `${fecha(l, { day: "numeric", month: "short" })} – ${fecha(dom, { day: "numeric", month: "short" })}`;
    return `${cinta()}
      <div class="ses-barra"><div class="ses-nav"><button type="button" class="secondary-button" data-s="menos" aria-label="${mes ? "Mes anterior" : "Semana anterior"}">‹</button><h2>${h(titulo)}</h2><button type="button" class="secondary-button" data-s="mas" aria-label="${mes ? "Mes siguiente" : "Semana siguiente"}">›</button><button type="button" class="secondary-button" data-s="hoy">Hoy</button></div>
        <div class="ses-seg" role="group" aria-label="Vista"><button type="button" data-s="semana" aria-pressed="${!mes}">Semana</button><button type="button" data-s="mes" aria-pressed="${mes}">Mes</button></div></div>
      ${mes ? htmlMes() : htmlSemana()}`;
  }
  function htmlSemana() {
    const l = ui.lunes, j = partidos(l, addDaysIso(l, 6)), pr = propuesta(l), dias = diasEquipo(), hoy = todayIso(), sem = semana(l);
    const tot = {}; let suma = 0;
    const cols = DIAS.map((n, i) => {
      const f = addDaysIso(l, i), s = sesionesDia(f), p = j.get(f), q = pr[f];
      s.forEach((x) => { const m = minutosSesion(x.datos), c = x.datos.carga || "Sin carga"; tot[c] = (tot[c] || 0) + m; suma += m; });
      return `<section class="ses-dia ${f === hoy ? "es-hoy" : ""} ${p || s.length || q ? "" : "es-libre"}"><h3>${n} <span>${fecha(f, { day: "numeric", month: "short" })}</span></h3>
        ${p ? `<div class="ses-partido"><strong>Partido${p.hora ? ` · ${h(p.hora)}` : ""}</strong>${h(p.texto)}${p.segura ? "" : "<small>Día por confirmar</small>"}</div>` : ""}
        ${s.map((x) => { const d = x.datos, k = (d.partes || []).flatMap((y) => y.it || []).length; return `<button type="button" class="ses-tarjeta" data-abre="${h(x.id)}">${chip(d.carga)}<strong>${h(d.titulo || "Sesión")}</strong><small>${k} ${k === 1 ? "ejercicio" : "ejercicios"} · ${minutosSesion(d)} min</small></button>`; }).join("")}
        ${q && !s.length ? `<div class="ses-prop"><small>Propuesta</small>${chip(q.carga)}<span>${h(q.carga ? CARGAS[q.carga][2] : q.texto)}</span>${q.nota ? `<small>${h(q.nota)}</small>` : ""}</div>` : ""}
        <button type="button" class="${q && !s.length ? "primary-button" : "ses-mas"}" data-crea="${f}">${s.length ? "Otra sesión" : "Crear sesión"}</button></section>`;
    }).join("");
    return `<div class="ses-dias-cfg"><span>Días de entreno</span>${DIAS.map((n, i) => `<button type="button" data-dia="${i}" aria-pressed="${dias.includes(i)}" aria-label="${n}">${n === "Miércoles" ? "X" : n[0]}</button>`).join("")}${dias.length ? "" : "<small>Márcalos una vez y la app propondrá la carga de cada día.</small>"}</div>
      <div class="ses-semana">${cols}</div>
      <div class="ses-pie"><section class="panel"><h3>Objetivos de la semana</h3><textarea id="ses-objetivos" rows="4" maxlength="1500" placeholder="De 3 a 5 objetivos: lo que salió del último partido y lo que pide el próximo rival">${h(sem.objetivos)}</textarea><button type="button" class="secondary-button" data-s="objetivos">Guardar objetivos</button></section>
        <section class="panel"><h3>Reparto de la semana</h3>${suma ? Object.entries(tot).map(([c, m]) => `<div class="ses-reparto"><span>${h(CARGAS[c]?.[1] || c)}</span><i class="ses-c-${CARGAS[c]?.[0] || "x"}" style="width:${Math.max(4, Math.round((m / suma) * 60))}%"></i><b>${m} min</b></div>`).join("") : '<p class="meta">Cuando montes las sesiones verás aquí los minutos de cada carga.</p>'}
          <button type="button" class="secondary-button" data-s="copia">Copiar aquí la semana anterior</button></section></div>`;
  }
  function htmlMes() {
    const ini = lunesDe(`${ui.mes}-01`), j = partidos(ini, addDaysIso(ini, 41)), hoy = todayIso();
    let c = ""; const n = addDaysIso(ini, 35).slice(0, 7) === ui.mes ? 42 : 35;
    for (let i = 0; i < n; i++) {
      const f = addDaysIso(ini, i), s = sesionesDia(f), p = j.get(f);
      c += `<button type="button" class="ses-mdia ${f.slice(0, 7) === ui.mes ? "" : "es-otro"} ${f === hoy ? "es-hoy" : ""}" data-ve="${f}" aria-label="${h(fecha(f, { weekday: "long", day: "numeric", month: "long" }))}${p ? ", partido" : ""}${s.length ? `, ${s.length} sesiones` : ""}"><b>${Number(f.slice(8))}</b>${p ? corto("Partido", "p") : ""}${s.map((x) => (CARGAS[x.datos.carga] ? corto(CARGAS[x.datos.carga][1], CARGAS[x.datos.carga][0]) : corto("Sesión", "x"))).join("")}</button>`;
    }
    return `<div class="ses-mes">${DIAS.map((d) => `<span>${d.slice(0, 3)}</span>`).join("")}${c}</div><p class="meta">Toca un día para abrir su semana. P: partido. B: baja, F: fuerza, R: resistencia, V: velocidad.</p>`;
  }
  const nuevaSesion = (f) => { const q = propuesta(lunesDe(f))[f]; return { id: `s:${crypto.randomUUID()}`, equipo: state.activeTeamId, fecha: f, datos: { titulo: "", carga: q?.carga || "", duracion: 90, objetivo: "", material: "", notas: "", partes: PARTES.map((n) => ({ n, it: [] })) } }; };
  const clon = (o) => JSON.parse(JSON.stringify(o));

  // ---------- Editor de sesión ----------
  function editorSesion(orig, esNueva = false) {
    const s = clon(orig), d = s.datos; let sucio = false;
    d.partes = PARTES.map((n) => (d.partes || []).find((x) => x.n === n) || { n, it: [] });
    const v = ventana(`<div class="ses-cab"><h2>${esNueva ? "Nueva sesión" : "Sesión"}</h2><div><button type="button" class="secondary-button" data-e="hoja">Hoja</button><button type="button" class="primary-button" data-e="guarda">Guardar</button><button type="button" class="secondary-button" data-cerrar>Cerrar</button></div></div>
      <div class="ses-cuerpo"><div class="ses-g4"><label>Día<input type="date" data-c="fecha" value="${h(s.fecha)}"></label><label>Duración del entreno (min)<input type="number" inputmode="numeric" min="10" max="240" data-c="duracion" value="${h(d.duracion)}"></label><label>Carga del día<select data-c="carga"><option value="">Sin indicar</option>${Object.keys(CARGAS).map((c) => `<option ${c === d.carga ? "selected" : ""}>${c}</option>`).join("")}</select></label><label>Título<input data-c="titulo" maxlength="80" value="${h(d.titulo)}" placeholder="Por ejemplo: salida de balón"></label></div>
        <label>Objetivo de la sesión<textarea rows="2" maxlength="600" data-c="objetivo">${h(d.objetivo)}</textarea></label>
        <div data-e="partes"></div>
        <div class="ses-g2"><label>Material<textarea rows="2" maxlength="600" data-c="material">${h(d.material)}</textarea></label><label>Notas<textarea rows="2" maxlength="1500" data-c="notas">${h(d.notas)}</textarea></label></div>
        ${esNueva ? "" : '<div class="ses-acc"><button type="button" class="secondary-button" data-e="copia">Copiar a otro día</button><input type="date" data-e="otro" aria-label="Día al que copiar"><button type="button" class="ses-rojo" data-e="borra">Eliminar sesión</button></div>'}</div>`, "ses-grande");
    const q = (k) => v.querySelector(`[data-e="${k}"]`);
    v.antesDeCerrar = () => !sucio || confirm("Hay cambios sin guardar. ¿Salir sin guardar?");
    function pinta() {
      const total = minutosSesion(d), max = num(d.duracion);
      q("partes").innerHTML = `<p class="ses-total ${max && total > max ? "es-mal" : ""}"><strong>${total} min</strong> de ${max || "–"}${max && total > max ? `: te pasas ${total - max} min` : max && total ? `: quedan ${max - total} min` : ""}</p>${d.partes.map((p, a) => {
        const huecos = Math.max(0, (a === 1 ? 3 : 1) - p.it.length);
        return `<section class="ses-parte"><h3>${p.n}<span>${p.it.reduce((x, i) => x + num(i.min), 0)} min</span></h3>${p.it.map((i, b) => {
          const mal = a === 1 && d.carga && i.f.carga && i.f.carga !== d.carga;
          return `<div class="ses-item">${dibujo({ id: i.eid, con_imagen: i.img, dibujo: i.d })}<div class="ses-item-t"><button type="button" class="ses-link" data-ver="${a}.${b}">${h(i.f.nombre)}</button><div>${chip(i.f.carga)} ${h([espacio(i.f), num(i.f.jug) ? `${i.f.jug} jug.` : ""].filter(Boolean).join(" · "))}</div>${mal ? `<small class="ses-ojo">No cuadra con el día: es de ${h((CARGAS[i.f.carga]?.[1] || i.f.carga).toLowerCase())}.</small>` : ""}<input data-nota="${a}.${b}" maxlength="200" aria-label="Nota del ejercicio" placeholder="Nota para este día" value="${h(i.nota)}"></div>
            <label class="ses-min">Min<input type="number" inputmode="numeric" min="0" max="180" data-min="${a}.${b}" value="${h(i.min)}"></label><div class="ses-orden"><button type="button" data-sube="${a}.${b}" aria-label="Subir" ${b ? "" : "disabled"}>↑</button><button type="button" data-baja="${a}.${b}" aria-label="Bajar" ${b < p.it.length - 1 ? "" : "disabled"}>↓</button><button type="button" data-quita="${a}.${b}" aria-label="Quitar">✕</button></div></div>`;
        }).join("")}${Array.from({ length: Math.max(1, huecos) }, (_, k) => `<button type="button" class="ses-hueco" data-mas="${a}">${huecos ? `+ Añadir ejercicio${a === 1 ? ` ${p.it.length + k + 1}` : ""}` : "+ Añadir otro"}</button>`).join("")}</section>`;
      }).join("")}`;
      vigila(v);
    }
    const par = (t) => t.split(".").map(Number);
    const guarda = async () => { s.fecha = v.querySelector('[data-c="fecha"]').value; if (!s.fecha) { avisa("Elige el día de la sesión."); return false; } if (!(await intenta(q("guarda"), () => guardaSesion(clon(s))))) return false; sucio = false; repinta(); return true; };
    v.addEventListener("input", (e) => {
      const t = e.target;
      if (t.dataset.c) { sucio = true; if (t.dataset.c !== "fecha") d[t.dataset.c] = t.value; if (["carga", "duracion"].includes(t.dataset.c)) pinta(); }
      if (t.dataset.nota) { sucio = true; const [a, b] = par(t.dataset.nota); d.partes[a].it[b].nota = t.value; }
    });
    v.addEventListener("change", (e) => { if (e.target.dataset.min) { sucio = true; const [a, b] = par(e.target.dataset.min); d.partes[a].it[b].min = Math.round(num(e.target.value)); pinta(); } });
    v.addEventListener("click", async (e) => {
      const t = e.target.closest("button"); if (!t) return;
      const k = t.dataset;
      const mueve = (x, n) => { const [a, b] = par(x), it = d.partes[a].it; [it[b], it[b + n]] = [it[b + n], it[b]]; sucio = true; pinta(); };
      if (k.mas) elegir(Number(k.mas), d.carga, (ej) => { d.partes[Number(k.mas)].it.push({ eid: ej.id, min: minutos(ej.ficha) || 15, nota: "", f: clon(ej.ficha), d: ej.dibujo ? clon(ej.dibujo) : null, img: ej.con_imagen }); sucio = true; pinta(); });
      if (k.sube) mueve(k.sube, -1);
      if (k.baja) mueve(k.baja, 1);
      if (k.quita) { const [a, b] = par(k.quita); d.partes[a].it.splice(b, 1); sucio = true; pinta(); }
      if (k.ver) { const [a, b] = par(k.ver), i = d.partes[a].it[b]; detalle({ id: i.eid, ficha: i.f, dibujo: i.d, con_imagen: i.img }, false); }
      if (k.e === "guarda" && (await guarda())) { avisa("Sesión guardada."); if (esNueva) v.close(); }
      if (k.e === "hoja") hoja(s);
      if (k.e === "borra" && confirm("¿Eliminar esta sesión? No se puede recuperar.") && (await intenta(t, () => borraSesion(s.id)))) { sucio = false; v.close(); repinta(); }
      if (k.e === "copia") {
        const f = q("otro").value; if (!f) { avisa("Elige el día al que copiarla."); return; }
        const n = clon(s); n.id = `s:${crypto.randomUUID()}`; n.fecha = f;
        if (await intenta(t, () => guardaSesion(n))) { avisa(`Copiada al ${fecha(f, { weekday: "long", day: "numeric", month: "long" })}.`); repinta(); }
      }
    });
    pinta();
  }
  function hoja(s) {
    const d = s.datos;
    const v = ventana(`<div class="ses-cab ses-noimp"><h2>Hoja para el campo</h2><div><button type="button" class="primary-button" data-i>Imprimir o guardar PDF</button><button type="button" class="secondary-button" data-cerrar>Cerrar</button></div></div>
      <div class="ses-cuerpo ses-hoja"><header><h2>${h(d.titulo || "Sesión de entrenamiento")}</h2><p>${h(currentTeam()?.name)} · ${s.fecha ? h(fecha(s.fecha, { weekday: "long", day: "numeric", month: "long" })) : ""} · ${minutosSesion(d)} min ${chip(d.carga)}</p>${d.objetivo ? `<p><strong>Objetivo:</strong> ${h(d.objetivo)}</p>` : ""}${d.material ? `<p><strong>Material:</strong> ${h(d.material)}</p>` : ""}</header>
      ${d.partes.filter((p) => p.it.length).map((p) => `<h3>${p.n}</h3>${p.it.map((i) => `<article>${dibujo({ id: i.eid, con_imagen: i.img, dibujo: i.d })}<div><h4>${h(i.f.nombre)} <span>${h(i.min)} min</span></h4><p class="ses-datos">${h([espacio(i.f), num(i.f.jug) ? `${i.f.jug} jugadores` : "", num(i.f.series) && num(i.f.min) ? `${i.f.series} x ${fm(num(i.f.min))} min` : ""].filter(Boolean).join(" · "))}</p><p>${h(i.f.desc)}</p>${i.f.reglas ? `<p><strong>Reglas:</strong> ${h(i.f.reglas)}</p>` : ""}${i.f.claves ? `<p><strong>Corregir:</strong> ${h(i.f.claves)}</p>` : ""}${i.nota ? `<p><strong>Nota:</strong> ${h(i.nota)}</p>` : ""}${i.f.fuente ? `<small>Fuente: ${h(i.f.fuente)}</small>` : ""}</div></article>`).join("")}`).join("") || '<p class="empty-state">Añade ejercicios a la sesión para ver la hoja.</p>'}
      ${d.notas ? `<p><strong>Notas:</strong> ${h(d.notas)}</p>` : ""}</div>`, "ses-grande");
    vigila(v);
    v.querySelector("[data-i]").onclick = async (e) => {
      const ids = [...v.querySelectorAll("[data-img]")].map((x) => x.dataset.img); e.target.disabled = true;
      try { await traeImagenes(ids); } catch (error) { console.error(error); }
      v.querySelectorAll("[data-img]").forEach((el) => { const x = db.img.get(el.dataset.img); if (buenaImagen(x) && !el.querySelector("img")) { const im = new Image(); im.src = x; el.replaceChildren(im); } });
      await Promise.all([...v.querySelectorAll("img")].map((im) => im.decode().catch(() => {}))); e.target.disabled = false;
      // Se imprime una copia fuera de la ventana: dentro, el navegador la corta por el desplazamiento.
      document.querySelector(".ses-papel")?.remove();
      const papel = document.createElement("div"); papel.className = "ses-papel ses-hoja"; papel.innerHTML = v.querySelector(".ses-hoja").innerHTML;
      const quita = () => papel.remove(); window.addEventListener("afterprint", quita, { once: true }); v.addEventListener("close", quita, { once: true });
      document.body.append(papel); await Promise.all([...papel.querySelectorAll("img")].map((im) => im.decode().catch(() => {}))); window.print();
    };
  }

  // ---------- Biblioteca ----------
  // Modalidad del ejercicio. Si la ficha no la dice, se deduce de los jugadores y de la edad (fútbol 7 hasta alevín, fútbol 11 desde infantil).
  function modalidad(f) {
    if (MODALIDADES.includes(f.modalidad)) return f.modalidad;
    if (num(f.jug) > 16 || EDADES.indexOf(f.desde) >= 3) return MODALIDADES[1];
    const ha = EDADES.indexOf(f.hasta); return ha >= 0 && ha < 3 ? MODALIDADES[0] : MODALIDADES[2];
  }
  const modEquipo = () => { const i = EDADES.indexOf(edadEquipo()); return i < 0 ? "" : MODALIDADES[i < 3 ? 0 : 1]; };
  const conDibujo = (e) => Number(Boolean(e.con_imagen || e.dibujo));
  function filtra(f) {
    const q = normalizeSearchText(f.q || "").split(/\s+/).filter(Boolean), ed = EDADES.indexOf(f.edad);
    return [...db.ej.values()].filter((e) => {
      const x = e.ficha;
      if (f.parte && !(x.parte === f.parte || (x.parte === "Calentamiento o principal" && ["Calentamiento", "Principal"].includes(f.parte)))) return false;
      if (f.mod && ![f.mod, "Los dos"].includes(modalidad(x))) return false;
      if (f.seccion && seccionDe(e) !== f.seccion) return false;
      if (["tipo", "carga"].some((k) => f[k] && x[k] !== f[k])) return false;
      if (f.sector && x.sector !== f.sector && x.sector !== "Todos") return false;
      if (ed >= 0 && ((x.desde && EDADES.indexOf(x.desde) > ed) || (x.hasta && EDADES.indexOf(x.hasta) < ed))) return false;
      if (num(f.jug) && num(x.jug) > num(f.jug)) return false;
      if (f.origen === "mios" && (e.autor !== miEmail() || x.fuente)) return false;
      if (f.origen === "club" && (x.fuente || e.visibilidad !== "comun")) return false;
      if (f.origen?.startsWith("f:") && x.fuente !== f.origen.slice(2)) return false;
      const t = normalizeSearchText([x.nombre, x.desc, x.tipo, x.fase, x.linea, x.ref].join(" "));
      return q.every((p) => t.includes(p));
    }).sort((a, b) => conDibujo(b) - conDibujo(a)); // primero los que tienen dibujo
  }
  // Secciones de la biblioteca: cada una junta varios tipos.
  const SECCIONES = [["Rondos", ["Rondo"]], ["Juegos de posición y posesión", ["Juego de posición", "Posesión"]], ["Espacios reducidos y duelos", ["Espacio reducido", "Partido reducido", "Enfrentamiento"]], ["Situaciones tácticas", ["Situación táctica", "Evoluciones"]], ["Finalización", ["Finalización"]], ["Partidos tácticos", ["Partido condicionado"]], ["Balón parado", ["ABP"]], ["Porteros", ["Porteros"]], ["Físico y pases", ["Físico", "Rueda de pases"]], ["Juegos y estiramientos", ["Lúdico", "Estiramientos"]]];
  const seccionDe = (e) => (SECCIONES.find((x) => x[1].includes(e.ficha.tipo)) || ["Sin sección"])[0];
  const opcion = (v, t, s) => `<option value="${h(v)}" ${v === s ? "selected" : ""}>${h(t)}</option>`;
  function htmlFiltros(f) {
    const fu = [...new Set([...db.ej.values()].map((e) => e.ficha.fuente).filter(Boolean))].sort();
    const s = (k, n, o) => `<select data-f="${k}" aria-label="${n}">${opcion("", n, f[k])}${o.map((x) => opcion(x, x, f[k])).join("")}</select>`;
    return `<div class="ses-seg ses-mod" role="group" aria-label="Modalidad">${["", ...MODALIDADES.slice(0, 2)].map((x) => `<button type="button" data-mod="${x}" aria-pressed="${(f.mod || "") === x}">${x || "Todos"}</button>`).join("")}</div><div class="ses-filtros"><input type="search" data-f="q" aria-label="Buscar" placeholder="Buscar ejercicio" value="${h(f.q)}">${s("parte", "Parte", ["Calentamiento", "Principal", "Vuelta a la calma"])}${s("carga", "Carga", Object.keys(CARGAS))}${s("sector", "Sector", ["Inicio", "Creación", "Finalización"])}${s("seccion", "Sección", SECCIONES.map((x) => x[0]))}${s("edad", "Edad", EDADES)}<input type="number" inputmode="numeric" min="1" data-f="jug" aria-label="Máximo de jugadores" placeholder="Máx. jugadores" value="${h(f.jug)}"><select data-f="origen" aria-label="Origen">${opcion("", "Todos los orígenes", f.origen)}${opcion("mios", "Creados por mí", f.origen)}${opcion("club", "Creados en el club", f.origen)}${fu.map((x) => opcion(`f:${x}`, x, f.origen)).join("")}</select></div>`;
  }
  const tarjeta = (e) => { const f = e.ficha; return `<button type="button" class="ses-ej" data-ej="${h(e.id)}">${dibujo(e)}<strong>${h(f.nombre)}</strong><span>${chip(f.carga)}${e.visibilidad === "privada" ? '<span class="ses-c ses-c-x">Privado</span>' : ""}</span><small>${h([{ "Fútbol 7": "F7", "Fútbol 11": "F11" }[modalidad(f)] || "F7 y F11", f.tipo, minutos(f) ? `${minutos(f)} min` : "", num(f.jug) ? `${f.jug} jug.` : ""].filter(Boolean).join(" · "))}</small><small>${h(autorDe(e))}</small></button>`; };
  // Lista con filtros: se usa igual en la pantalla Ejercicios y al elegir uno para la sesión.
  function montaLista(raiz, f, alTocar, ordena) {
    let max = 48;
    const lista = raiz.querySelector("[data-lista]"), cuenta = raiz.querySelector("[data-cuenta]");
    const pinta = () => {
      let r = filtra(f); if (ordena) r = ordena(r);
      cuenta.textContent = `${r.length} ${r.length === 1 ? "ejercicio" : "ejercicios"}`;
      const grupos = f.seccion || f.q ? [] : [...SECCIONES.map((x) => x[0]), "Sin sección"].map((n) => [n, r.filter((e) => seccionDe(e) === n)]).filter((g) => g[1].length);
      if (grupos.length > 1) lista.innerHTML = grupos.map(([n, g]) => `<div class="ses-sec"><h3>${h(n)} <span>${g.length}</span></h3>${g.length > 4 ? `<button type="button" class="secondary-button" data-sec="${h(n)}" aria-label="Ver todos: ${h(n)}">Ver todos</button>` : ""}</div>${g.slice(0, 4).map(tarjeta).join("")}`).join("");
      else lista.innerHTML = r.length ? r.slice(0, max).map(tarjeta).join("") + (r.length > max ? '<button type="button" class="ses-hueco" data-mas-lista>Ver más</button>' : "") : `<div class="empty-state">${db.ej.size ? "Ningún ejercicio cumple esos filtros." : "La biblioteca está vacía. Crea el primer ejercicio."}</div>`;
      vigila(lista);
    };
    raiz.querySelector(".ses-filtros").addEventListener("input", (e) => { const k = e.target.dataset.f; if (!k) return; f[k] = e.target.value; max = 48; pinta(); });
    raiz.querySelector(".ses-mod").addEventListener("click", (e) => { const b = e.target.closest("[data-mod]"); if (!b) return; f.mod = b.dataset.mod; b.parentElement.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); max = 48; pinta(); });
    lista.addEventListener("click", (e) => { if (e.target.closest("[data-mas-lista]")) { max += 48; pinta(); return; } const sec = e.target.closest("[data-sec]"); if (sec) { f.seccion = sec.dataset.sec; raiz.querySelector('[data-f="seccion"]').value = f.seccion; max = 48; pinta(); raiz.querySelector(".ses-mod").scrollIntoView({ block: "start" }); return; } const t = e.target.closest("[data-ej]"); if (t && db.ej.has(t.dataset.ej)) alTocar(db.ej.get(t.dataset.ej)); });
    pinta(); return pinta;
  }
  function htmlBiblioteca() {
    if (!authSession?.access_token) return '<div class="empty-state">La biblioteca de ejercicios solo la ve el cuerpo técnico. Inicia sesión para verla.</div>';
    if (ui.error) return `<div class="empty-state">${h(ui.error)} <button class="secondary-button" type="button" data-s="recarga">Reintentar</button></div>`;
    if (!ui.cargado) { carga(); return '<div class="empty-state">Cargando los ejercicios…</div>'; }
    return `${cinta()}<div class="ses-barra"><p class="meta" data-cuenta></p><div class="ses-nav">${isClubCoordinator() ? '<button type="button" class="secondary-button" data-s="importa">Importar archivo</button><input type="file" accept=".json,application/json" data-archivo hidden>' : ""}<button type="button" class="primary-button" data-s="nuevo">Nuevo ejercicio</button></div></div>${htmlFiltros(ui.filtros)}<div class="ses-lista" data-lista></div>`;
  }
  function elegir(parte, cargaDia, alElegir) {
    const f = { parte: ["Calentamiento", "Principal", "Vuelta a la calma"][parte], edad: edadEquipo(), mod: modEquipo() };
    const v = ventana(`<div class="ses-cab"><h2>Elegir ejercicio</h2><div><button type="button" class="primary-button" data-n>Nuevo ejercicio</button><button type="button" class="secondary-button" data-cerrar>Cerrar</button></div></div><div class="ses-cuerpo"><p class="meta"><span data-cuenta></span> para ${PARTES[parte].toLowerCase()}${cargaDia && parte === 1 ? `. Primero, los de ${CARGAS[cargaDia][1].toLowerCase()}` : ""}.</p>${htmlFiltros(f)}<div class="ses-lista" data-lista></div></div>`, "ses-grande");
    const coge = (e) => { v.close(); alElegir(e); };
    const orden = (r) => (cargaDia && parte === 1 ? [...r].sort((a, b) => (b.ficha.carga === cargaDia) - (a.ficha.carga === cargaDia)) : r);
    const pinta = montaLista(v, f, (e) => detalle(e, true, () => coge(e), pinta), orden);
    v.querySelector("[data-n]").onclick = () => editorEjercicio(null, (e) => coge(e), { parte: LISTAS.parte[1][parte ? parte + 1 : 0], carga: parte === 1 ? cargaDia : "", modalidad: f.mod });
  }
  function detalle(e, acciones = true, elegirEste = null, trasCambio = () => {}) {
    const f = e.ficha, url = safeExternalUrl(f.enlace || ""), vid = safeExternalUrl(f.video || ""), ed = acciones && puedeEditar(e);
    const datos = [["Espacio", espacio(f)], ["Jugadores", f.jug], ["Por jugador", m2(f) ? `${m2(f)} m²` : ""], ["Series", num(f.series) && num(f.min) ? `${f.series} x ${fm(num(f.min))} min` : ""], ["Descanso", num(f.desc2) ? `${fm(num(f.desc2))} min` : ""], ["Exigencia", f.exig ? `${f.exig} de 10` : ""], ["Fase", f.fase], ["Sector", f.sector], ["Línea", f.linea], ["Modalidad", modalidad(f) === "Los dos" ? "Fútbol 7 y fútbol 11" : modalidad(f)], ["Edad", f.desde ? `${f.desde} a ${f.hasta || "Regional"}` : ""]].filter((x) => x[1]);
    const v = ventana(`<div class="ses-cab"><h2>${h(f.nombre)}</h2><div>${elegirEste ? '<button type="button" class="primary-button" data-d="elige">Añadir a la sesión</button>' : ""}<button type="button" class="secondary-button" data-cerrar>Cerrar</button></div></div>
      <div class="ses-cuerpo ses-detalle">${dibujo(e)}<div><p>${chip(f.carga)} ${h([f.tipo, f.parte].filter(Boolean).join(" · "))}</p><dl>${datos.map(([a, b]) => `<div><dt>${a}</dt><dd>${h(b)}</dd></div>`).join("")}</dl>
        ${[["Descripción", f.desc], ["Reglas", f.reglas], ["Variantes", f.variantes], ["Puntos clave", f.claves]].filter((x) => x[1]).map(([a, b]) => `<h3>${a}</h3><p class="ses-txt">${h(b)}</p>`).join("")}
        <p class="meta">${f.fuente ? `Fuente: ${h(f.fuente)}${f.ref ? ` (${h(f.ref)})` : ""}` : acciones ? `Creado por: ${h(autorDe(e))}` : ""}</p>${url ? `<a href="${h(url)}" target="_blank" rel="noopener">Abrir el original</a> ` : ""}${vid ? `<a href="${h(vid)}" target="_blank" rel="noopener">Ver el vídeo</a>` : ""}
        ${acciones ? `<div class="ses-acc">${ed ? '<button type="button" class="secondary-button" data-d="edita">Editar</button>' : ""}<button type="button" class="secondary-button" data-d="duplica">Duplicar y adaptar</button>${ed ? '<button type="button" class="ses-rojo" data-d="borra">Borrar</button>' : ""}</div>` : ""}</div></div>`);
    vigila(v);
    const fin = () => { v.close(); trasCambio(); repinta(); };
    v.addEventListener("click", async (x) => {
      const k = x.target.closest("[data-d]")?.dataset.d;
      if (k === "elige") { v.close(); elegirEste(); }
      if (k === "edita") editorEjercicio(e, fin);
      if (k === "duplica") { if (e.con_imagen) await traeImagenes([e.id]).catch(() => {}); editorEjercicio({ ...clon(e), id: null, visibilidad: e.visibilidad, ficha: { ...clon(f), nombre: `${f.nombre} (copia)` }, imagen: db.img.get(e.id) }, fin); }
      if (k === "borra" && confirm("¿Borrar este ejercicio de la biblioteca? Las sesiones que ya lo usan no cambian.") && (await intenta(x.target, () => borraEjercicio(e.id)))) fin();
    });
  }

  // ---------- Editor de ejercicio ----------
  function editorEjercicio(orig, alGuardar, inicio = {}) {
    const nuevo = !orig?.id, f = orig ? { ...clon(orig.ficha), modalidad: modalidad(orig.ficha) } : { ...inicio };
    let foto = orig?.con_imagen ? orig.imagen || db.img.get(orig.id) || "" : "", fotoNueva = nuevo && foto ? foto : "", usaFoto = Boolean(orig?.con_imagen), sucio = false, dib = orig?.dibujo || Pizarra.vacia();
    const ent = (k, n, x = "") => `<label>${n}<input data-c="${k}" value="${h(f[k])}" ${x}></label>`, area = (k, n, r, p = "") => `<label>${n}<textarea data-c="${k}" rows="${r}" maxlength="4000" placeholder="${p}">${h(f[k])}</textarea></label>`;
    const v = ventana(`<div class="ses-cab"><h2>${nuevo ? "Nuevo ejercicio" : "Editar ejercicio"}</h2><div><button type="button" class="primary-button" data-e="guarda">Guardar</button><button type="button" class="secondary-button" data-cerrar>Cerrar</button></div></div>
      <div class="ses-editor"><div class="ses-ed-dib"><div class="ses-seg" role="group" aria-label="Tipo de dibujo"><button type="button" data-t="p">Pizarra</button><button type="button" data-t="f">Foto o imagen</button></div><div data-e="pizarra" class="pz"></div><div data-e="foto" hidden><div data-e="previa" class="ses-previa"></div><button type="button" class="secondary-button" data-e="sube">Elegir foto o imagen</button><input type="file" accept="image/*" data-e="archivo" hidden><p class="meta">Vale una foto de la libreta. Procura que no salgan jugadores.</p></div></div>
      <div class="ses-ed-ficha">${ent("nombre", "Nombre", 'maxlength="120"')}${area("desc", "Descripción de la tarea", 5, "Cómo se organiza y qué hace cada equipo")}${area("reglas", "Reglas y puntuación", 3)}${area("variantes", "Variantes: más fácil o más difícil", 2)}${area("claves", "Puntos clave para corregir", 2)}
        <div class="ses-g3">${ent("largo", "Largo (m)", 'type="number" inputmode="decimal" min="1" step="any"')}${ent("ancho", "Ancho (m)", 'type="number" inputmode="decimal" min="1" step="any"')}${ent("jug", "Jugadores", 'type="number" inputmode="numeric" min="1"')}${ent("series", "Series", 'type="number" inputmode="numeric" min="1"')}${ent("min", "Min. por serie", 'type="number" inputmode="decimal" min="0" step="any"')}${ent("desc2", "Descanso (min)", 'type="number" inputmode="decimal" min="0" step="any"')}</div><p class="ses-aviso" data-e="calc"></p>
        <div class="ses-g2">${Object.entries(LISTAS).map(([k, [n, o]]) => `<label>${n}<select data-c="${k}"><option value="">Sin indicar</option>${(f[k] && !o.includes(String(f[k])) ? [f[k], ...o] : o).map((x) => `<option ${String(f[k] ?? "") === x ? "selected" : ""}>${h(x)}</option>`).join("")}</select></label>`).join("")}</div>${ent("video", "Enlace de vídeo", 'type="url" maxlength="400" placeholder="https://"')}
        <label>Quién lo ve<select data-e="vis"><option value="comun">Común: todos los entrenadores</option><option value="privada" ${orig?.visibilidad === "privada" ? "selected" : ""}>Privado: solo yo</option></select></label></div></div>`, "ses-grande");
    const q = (k) => v.querySelector(`[data-e="${k}"]`);
    v.antesDeCerrar = () => !sucio || confirm("Hay cambios sin guardar. ¿Salir sin guardar?");
    Pizarra.crear(q("pizarra"), dib, (d) => { dib = d; sucio = true; calc(); });
    function calc() {
      const r = m2(f), t = minutos(f), n = usaFoto ? 0 : dib.it.filter((o) => o.t === "p").length;
      q("calc").textContent = [t ? `Tiempo total: ${t} min.` : "", r ? `${r} m² por jugador: ${r <= 100 ? "espacio corto, suele ser fuerza." : r >= 130 ? "espacio grande, suele ser resistencia." : "espacio intermedio, decide según el ritmo."}` : "", n && n !== num(f.jug) ? `En la pizarra hay ${n} jugadores.` : ""].filter(Boolean).join(" ") || "Pon medidas, jugadores y tiempos para ver los cálculos.";
    }
    function modo() {
      v.querySelectorAll("[data-t]").forEach((b) => { if (["p", "f"].includes(b.dataset.t) && b.parentElement.classList.contains("ses-seg")) b.setAttribute("aria-pressed", String((b.dataset.t === "f") === usaFoto)); });
      q("pizarra").hidden = usaFoto; q("foto").hidden = !usaFoto; q("previa").replaceChildren();
      if (buenaImagen(foto)) { const im = new Image(); im.alt = "Dibujo elegido"; im.src = foto; q("previa").append(im); }
      calc();
    }
    v.querySelector(".ses-seg").addEventListener("click", (e) => { const t = e.target.closest("[data-t]"); if (t) { usaFoto = t.dataset.t === "f"; sucio = true; modo(); } });
    q("sube").onclick = () => q("archivo").click();
    q("archivo").onchange = async (e) => {
      const a = e.target.files[0]; if (!a) return;
      try { foto = fotoNueva = await reduce(a); sucio = true; modo(); } catch (error) { console.error(error); avisa("No se ha podido abrir esa imagen. Prueba con JPG o PNG."); }
    };
    v.addEventListener("input", (e) => { const k = e.target.dataset.c; if (!k) { if (e.target.dataset.e === "vis") sucio = true; return; } f[k] = e.target.value; sucio = true; if (["largo", "ancho"].includes(k)) { delete f.sup; delete f.espacio; } calc(); });
    q("guarda").onclick = async (e) => {
      f.nombre = (f.nombre || "").trim();
      if (!f.nombre) { avisa("Ponle un nombre al ejercicio."); v.querySelector('[data-c="nombre"]').focus(); return; }
      if (usaFoto && !foto) { avisa("Elige una imagen o vuelve a la pizarra."); return; }
      const g = { id: orig?.id || crypto.randomUUID(), autor: nuevo ? miEmail() : orig.autor, visibilidad: q("vis").value, ficha: f, dibujo: !usaFoto && dib.it.length ? dib : null, con_imagen: usaFoto };
      if (await intenta(e.target, () => guardaEjercicio(g, nuevo, usaFoto ? fotoNueva : ""))) { sucio = false; v.close(); avisa("Ejercicio guardado."); repinta(); alGuardar(g); }
    };
    if (usaFoto && !foto && orig?.id) traeImagenes([orig.id]).then(() => { foto ||= db.img.get(orig.id) || ""; modo(); }).catch(console.error);
    modo();
  }
  async function reduce(archivo) {
    const b = await createImageBitmap(archivo), k = Math.min(1, 1100 / Math.max(b.width, b.height)), c = document.createElement("canvas");
    c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height);
    for (const cal of [0.75, 0.6, 0.45]) { const s = c.toDataURL("image/webp", cal), r = s.startsWith("data:image/webp") ? s : c.toDataURL("image/jpeg", cal); if (r.length < 600000) return r; }
    throw new Error("Imagen demasiado grande");
  }
  // Archivo { v: 1, ejercicios: [{ id, visibilidad, ficha, imagen }] }. Los que ya existen no se tocan.
  async function importa(archivo, boton) {
    let L;
    try { const j = JSON.parse(await archivo.text()); L = (j.v === 1 && Array.isArray(j.ejercicios) ? j.ejercicios : []).filter((e) => typeof e.id === "string" && e.ficha?.nombre && ["comun", "privada"].includes(e.visibilidad)); } catch { L = []; }
    if (!L.length) { avisa("Ese archivo no tiene ejercicios para importar."); return; }
    // A los que ya están solo se les completa lo que les falte: el dibujo y la modalidad.
    const faltaDib = (e, y) => buenaImagen(e.imagen) && !conDibujo(y), faltaMod = (e, y) => MODALIDADES.includes(e.ficha.modalidad) && !y.ficha.modalidad;
    const sinDibujo = L.filter((e) => { const y = db.ej.get(e.id); return y && puedeEditar(y) && (faltaDib(e, y) || faltaMod(e, y)); });
    L = L.filter((e) => !db.ej.has(e.id));
    if (!L.length && !sinDibujo.length) { avisa("Todos esos ejercicios ya están en la biblioteca."); return; }
    const plan = [L.length ? `Se van a añadir ${L.length} ejercicios: ${L.filter((e) => e.visibilidad === "comun").length} comunes y ${L.filter((e) => e.visibilidad === "privada").length} privados.` : "", sinDibujo.length ? `Se completarán ${sinDibujo.length} que ya están (dibujo o modalidad).` : ""].filter(Boolean).join(" ");
    if (!confirm(`${plan} ¿Seguir?`)) return;
    const texto = boton.textContent, cab = { Prefer: "resolution=ignore-duplicates,return=minimal" };
    const ok = await intenta(boton, async () => {
      for (let i = 0; i < L.length; i += 20) {
        const p = L.slice(i, i + 20), im = p.filter((e) => buenaImagen(e.imagen)); boton.textContent = `Importando ${i + p.length} de ${L.length}`;
        if (db.modo === "remoto") {
          await supabaseRequest("ferreries_ejercicios?on_conflict=id", { method: "POST", headers: cab, body: JSON.stringify(p.map((e) => ({ id: e.id, visibilidad: e.visibilidad, ficha: e.ficha, dibujo: null, con_imagen: im.includes(e) }))) });
          if (im.length) await supabaseRequest("ferreries_ejercicio_imagenes?on_conflict=ejercicio_id", { method: "POST", headers: cab, body: JSON.stringify(im.map((e) => ({ ejercicio_id: e.id, imagen: e.imagen }))) });
        } else for (const e of im) await escribe(`img:${e.id}`, e.imagen);
        p.forEach((e) => db.ej.set(e.id, { id: e.id, autor: miEmail(), visibilidad: e.visibilidad, ficha: e.ficha, dibujo: null, con_imagen: im.includes(e) }));
      }
      if (db.modo === "prueba") await guardaPrueba();
      let n = 0;
      for (const e of sinDibujo) { const y = db.ej.get(e.id), d = faltaDib(e, y); boton.textContent = `Completando ${++n} de ${sinDibujo.length}`; await guardaEjercicio({ ...y, ficha: faltaMod(e, y) ? { ...y.ficha, modalidad: e.ficha.modalidad } : y.ficha, con_imagen: y.con_imagen || d }, false, d ? e.imagen : ""); }
    });
    boton.textContent = texto; if (ok) avisa([L.length ? `${L.length} ejercicios añadidos.` : "", sinDibujo.length ? `${sinDibujo.length} completados.` : ""].filter(Boolean).join(" ")); repinta();
  }

  // ---------- Enlace con la app ----------
  const html = (tab) => `<div class="ses" data-ses>${tab === "library" ? htmlBiblioteca() : htmlSesiones()}</div>`;
  function enlaza(raiz, tab) {
    const r = raiz.querySelector("[data-ses]"); if (!r) return;
    if (tab === "library" && r.querySelector("[data-lista]")) montaLista(r, ui.filtros, (e) => detalle(e));
    r.querySelector("[data-archivo]")?.addEventListener("change", (e) => { const a = e.target.files[0]; if (a) importa(a, r.querySelector('[data-s="importa"]')); e.target.value = ""; });
    r.addEventListener("click", async (e) => {
      const t = e.target.closest("button"); if (!t) return;
      const k = t.dataset, mes = ui.vista === "mes";
      const mueve = (n) => { if (mes) { const [a, m] = ui.mes.split("-").map(Number), d = new Date(a, m - 1 + n, 1); ui.mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; } else { ui.lunes = addDaysIso(ui.lunes, 7 * n); ui.mes = addDaysIso(ui.lunes, 3).slice(0, 7); } repinta(); };
      if (k.s === "recarga") { ui.error = ""; carga(true); }
      if (k.s === "menos") mueve(-1);
      if (k.s === "mas") mueve(1);
      if (k.s === "hoy") { ui.lunes = lunesDe(todayIso()); ui.mes = todayIso().slice(0, 7); repinta(); }
      if (k.s === "semana" || k.s === "mes") { ui.vista = k.s; repinta(); }
      if (k.ve) { ui.lunes = lunesDe(k.ve); ui.vista = "semana"; repinta(); }
      if (k.crea) editorSesion(nuevaSesion(k.crea), true);
      if (k.abre && db.ses.has(k.abre)) editorSesion(db.ses.get(k.abre));
      if (k.s === "nuevo") editorEjercicio(null, () => {}, ui.filtros.mod ? { modalidad: ui.filtros.mod } : { hasta: "Regional" });
      if (k.s === "importa") r.querySelector("[data-archivo]").click();
      if (k.dia) { const d = new Set(diasEquipo()), n = Number(k.dia); if (d.has(n)) d.delete(n); else d.add(n); if (await intenta(t, () => guardaSesion({ id: `cfg:${state.activeTeamId}`, equipo: state.activeTeamId, fecha: null, datos: { dias: [...d].sort() } }))) repinta(); }
      if (k.s === "objetivos") { const objetivos = r.querySelector("#ses-objetivos").value.trim(); if (await intenta(t, () => guardaSesion({ id: `sem:${state.activeTeamId}:${ui.lunes}`, equipo: state.activeTeamId, fecha: null, datos: { objetivos } }))) avisa("Objetivos guardados."); }
      if (k.s === "copia") {
        const de = addDaysIso(ui.lunes, -7), S = [...db.ses.values()].filter((s) => s.fecha && s.equipo === state.activeTeamId && s.fecha >= de && s.fecha < ui.lunes);
        if (!S.length) { avisa("La semana anterior no tiene sesiones."); return; }
        if (!confirm(`Se copiarán ${S.length} ${S.length === 1 ? "sesión" : "sesiones"} de la semana anterior, cada una en su mismo día. ¿Seguir?`)) return;
        await intenta(t, async () => { for (const s of S) await guardaSesion({ ...clon(s), id: `s:${crypto.randomUUID()}`, fecha: addDaysIso(s.fecha, 7) }); }); repinta();
      }
    });
  }
  // Si cambia quien ha entrado, no se queda en memoria nada de la cuenta anterior.
  let quien = miEmail();
  setInterval(() => { if (miEmail() !== quien) { quien = miEmail(); db.ej.clear(); db.ses.clear(); db.img.clear(); ui.cargado = false; ui.sesionesDe = ""; ui.filtros = {}; repinta(); } }, 1500);
  return { html, enlaza };
})();
if (state.activeView === "statistics" && ["sessions", "library"].includes(statisticsTab)) renderStatistics();
