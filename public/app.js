// Cliente: solo dibuja lo que manda el servidor. No decide nada del juego.
const $ = (s, r = document) => r.querySelector(s);
const app = $("#app");
const DEMORA = 300; // todos dibujan el partido 300 ms detrás del servidor: así coinciden
const RELOJ = 12600, FINAL90 = 13400;
const ETAPAS = ["Cuartos de final", "Semifinal", "Final"];
const ESTRELLA = "M12 1.500l3.200 6.700 7.300 1-5.300 5.100 1.300 7.300L12 18.100l-6.500 3.500 1.300-7.300L1.500 9.200l7.300-1z";

const mem = {};
const guardar = (k, v) => { mem[k] = v; try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };
const leer = (k) => { try { return localStorage.getItem(k) ?? mem[k] ?? null; } catch { return mem[k] ?? null; } };

function h(tag, props, ...hijos) {
  const svg = ["svg", "path", "g", "circle"].includes(tag);
  const el = svg ? document.createElementNS("http://www.w3.org/2000/svg", tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === false || v == null) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k === "cls" ? "class" : k, v === true ? "" : v);
  }
  el.append(...hijos.flat(9).filter((x) => x !== null && x !== undefined && x !== false).map((x) => (x instanceof Node ? x : String(x))));
  return el;
}
// Reemplaza una sección solo si cambió su contenido (así no se pierden toques ni animaciones).
function pon(sel, clave, fn) {
  const el = typeof sel === "string" ? $(sel, app) : sel; if (!el) return;
  const k = JSON.stringify(clave); if (el._k === k) return;
  el._k = k; el.replaceChildren(...[fn()].flat().filter(Boolean));
}
let vistaActual = "";
function pantalla(nombre, fn) { if (vistaActual === nombre) return; vistaActual = nombre; app.replaceChildren(fn()); scrollTo(0, 0); }
function avisar(txt) { const p = h("p", null, txt); $("#avisos").append(p); setTimeout(() => p.remove(), 3200); }
const estrella = (cls) => h("svg", { viewBox: "0 0 24 24", cls, "aria-hidden": "true" }, h("path", { d: ESTRELLA }));

// ---------- Conexión ----------
let est = null, ws = null, codigo = null, token = null, intento = 0, reintento = 0, desfase = 0, mejorPing = Infinity, ultimo = 0;
const ahoraServidor = () => Date.now() + desfase;
const mandar = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); else avisar("Sin conexión. Esperá un segundo."); };

function conectar() {
  clearTimeout(reintento);
  if (!token) return;
  if (ws) { ws.onclose = ws.onmessage = null; ws.close(); }
  const s = (ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/salas/${codigo}/ws`));
  ultimo = Date.now();
  s.onopen = () => { s.send(JSON.stringify({ t: "hola", token })); mejorPing = Infinity; for (let i = 0; i < 4; i++) setTimeout(() => ping(s), i * 250); };
  s.onmessage = (ev) => {
    ultimo = Date.now();
    const m = JSON.parse(ev.data);
    if (m.t === "pong") { const rtt = Date.now() - m.c; if (rtt < mejorPing) { mejorPing = rtt; desfase = m.s + rtt / 2 - Date.now(); } }
    else if (m.t === "aviso") avisar(m.msg);
    else if (m.t === "afuera") salir(m.msg);
    else if (m.t === "estado") { intento = 0; $("#red").hidden = true; if (mejorPing === Infinity) desfase = m.ahora - Date.now(); recibir(m); }
  };
  s.onclose = () => { if (ws !== s) return; $("#red").hidden = false; reintento = setTimeout(conectar, Math.min(5000, 400 * 2 ** intento++)); };
}
const ping = (s = ws) => { if (s?.readyState === 1) s.send(JSON.stringify({ t: "ping", c: Date.now() })); };
setInterval(() => {
  if (!token || document.hidden) return;
  if (ws?.readyState === 1 && Date.now() - ultimo > 32000) return conectar(); // conexión muerta
  ping();
}, 15000);
addEventListener("online", () => token && conectar());
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !token) return;
  if (ws?.readyState !== 1) { intento = 0; conectar(); } else { mejorPing = Infinity; ping(); }
  pantallaEncendida();
});
async function pantallaEncendida() { try { if (est && est.fase !== "sala") await navigator.wakeLock?.request("screen"); } catch {} }

function salir(msg) {
  if (codigo) guardar("bdn:" + codigo, null);
  const s = ws; ws = null; token = null; est = null; clearTimeout(reintento); if (s) { s.onclose = null; s.close(); }
  codigo = null; $("#red").hidden = true;
  history.replaceState(null, "", "/"); inicio(); if (msg) avisar(msg);
}
function entrarA(c, t) {
  codigo = c; token = t; guardar("bdn:" + c, t);
  history.replaceState(null, "", "/?sala=" + c); conectar();
}
const nombreCarta = (c) => `${c.nombre} ${c.anio}`;
let elegida = null, viendo = null;
function recibir(m) {
  const antes = est; est = m;
  const yo = m.jugadores.find((j) => j.id === m.yo), yoA = antes?.jugadores.find((j) => j.id === m.yo);
  if (m.fase !== antes?.fase) pantallaEncendida();
  if (m.fase === "draft") {
    if (antes?.ronda !== m.ronda) elegida = null;
    const perdida = elegida !== null && !yo.eligio && !m.mano.some((c) => c.id === elegida && !c.tomada);
    if (perdida) { const c = antes?.mano?.find((x) => x.id === elegida); if (c) avisar(`Te ganaron de mano a ${nombreCarta(c)}`); elegida = null; }
  }
  if (antes?.fase === "draft" && yoA && !yoA.eligio && yo.plantel?.length > yoA.plantel.length && (m.ronda !== antes.ronda || m.fase !== "draft") && fichando !== yo.plantel.at(-1).id)
    avisar(`Se acabó el tiempo: te tocó ${nombreCarta(yo.plantel.at(-1))}`);
  if (m.fase === "sala") viendo = null;
  dibujar();
}
let fichando = null;

// ---------- Inicio ----------
function dibujoArbol() {
  return h("svg", { viewBox: "0 0 132 118", "aria-hidden": "true" },
    h("path", { d: "M66 26v16M32 66V42h68v24M14 92V66h36v26M82 92V66h36v26", fill: "none", stroke: "#FAF4E7", "stroke-width": 4, "stroke-linecap": "round", "stroke-linejoin": "round" }),
    ...[14, 50, 82, 118].map((x, i) => h("circle", { cx: x, cy: 98, r: 7, fill: i % 2 ? "#C7A660" : "#9C2437" })),
    h("path", { d: ESTRELLA, fill: "#C7A660", transform: "translate(50 -3) scale(1.330)" }));
}
function inicio(modo = null, cod = "") {
  vistaActual = "";
  pantalla("inicio", () => {
    const err = h("p", { cls: "error", role: "alert", hidden: true });
    const apodo = h("input", { name: "apodo", maxlength: 16, required: true, minlength: 2, autocomplete: "off", placeholder: "Ej.: Los del fondo", value: leer("bdn:apodo") ?? "" });
    const inCod = h("input", { name: "codigo", cls: "codigo", maxlength: 6, required: true, autocomplete: "off", autocapitalize: "characters", spellcheck: "false", value: cod });
    const enviar = async (ev) => {
      ev.preventDefault();
      const b = $("button.btn", ev.target); b.disabled = true; err.hidden = true;
      const c = inCod.value.trim().toUpperCase();
      try {
        if (modo === "unir" && !/^[A-Z2-9]{6}$/.test(c)) throw new Error("El código tiene 6 letras o números.");
        const previo = modo === "unir" && leer("bdn:" + c);
        if (previo) return entrarA(c, previo);
        const r = await fetch(modo === "unir" ? `/api/salas/${c}/unirse` : "/api/salas", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ apodo: apodo.value }) });
        const d = await r.json(); if (d.error) throw new Error(d.error);
        guardar("bdn:apodo", apodo.value.trim()); entrarA(d.codigo, d.token);
      } catch (e) { err.textContent = e instanceof TypeError || e instanceof SyntaxError ? "No hay conexión con el servidor. Probá de nuevo." : e.message; err.hidden = false; b.disabled = false; }
    };
    return h("section", { cls: "inicio" },
      h("div", { cls: "marca" }, dibujoArbol(), h("h1", null, "Draft BDN"), h("p", null, "Copa de Navidad")),
      modo === null
        ? h("div", { cls: "pila" },
            h("button", { cls: "btn", onclick: () => inicio("crear") }, "Crear sala"),
            h("button", { cls: "btn claro", onclick: () => inicio("unir") }, "Unirme a una sala"),
            h("p", { cls: "nota", style: "text-align:center" }, "Ocho equipos, cinco rondas de draft y un campeón."))
        : h("form", { cls: "pila", onsubmit: enviar },
            modo === "unir" && h("label", null, "Código de la sala", inCod),
            h("label", null, "Tu apodo o equipo", apodo), err,
            h("button", { cls: "btn" }, modo === "unir" ? "Entrar a la sala" : "Crear sala"),
            h("button", { cls: "link", type: "button", onclick: () => { history.replaceState(null, "", "/"); inicio(); } }, "Volver")));
  });
}

// ---------- Sala ----------
function dibujarSala() {
  const soy = est.anfitrion === est.yo, n = est.jugadores.length, link = `${location.origin}/?sala=${est.codigo}`;
  pantalla("sala", () => h("section", { cls: "sala" },
    h("header", null, h("div", null, h("p", { cls: "nota" }, "Código de la sala"), h("b", null, est.codigo)), h("h2", { id: "cuenta" })),
    h("div", { cls: "dos" },
      h("a", { cls: "btn claro", target: "_blank", rel: "noopener", href: "https://wa.me/?text=" + encodeURIComponent(`Sumate a la Copa de Navidad del Draft BDN 🎄⚽\n${link}\nCódigo: ${est.codigo}`) }, "WhatsApp"),
      h("button", { cls: "btn linea", onclick: async () => { try { await navigator.clipboard.writeText(link); avisar("Enlace copiado"); } catch { prompt("Copiá el enlace:", link); } } }, "Copiar enlace")),
    h("ol", { cls: "lugares" }), h("div", { cls: "pie" })));
  pon("#cuenta", n, () => `${n} de ${est.cupo}`);
  pon(".lugares", [est.jugadores, est.anfitrion], () => Array.from({ length: est.cupo }, (_, i) => {
    const j = est.jugadores[i];
    if (!j) return h("li", { cls: "libre" }, h("i"), h("span", null, "Lugar libre"));
    const nota = [j.id === est.yo && "vos", j.id === est.anfitrion && "anfitrión", !j.conectado && "sin conexión"].filter(Boolean).join(", ");
    return h("li", null, h("i"), h("span", null, j.apodo), nota && h("small", null, nota),
      soy && j.id !== est.yo && h("button", { onclick: () => confirm(`¿Sacar a ${j.apodo} de la sala?`) && mandar({ t: "sacar", id: j.id }), "aria-label": `Sacar a ${j.apodo}` }, "Sacar"));
  }));
  const linea = est.jugadores.filter((j) => j.conectado).length, listo = linea >= est.minimo, vacios = est.cupo - n;
  const cpu = vacios === 0 ? "" : vacios === 1 ? "La CPU completa el lugar que falta." : `La CPU completa los ${vacios} lugares que faltan.`;
  pon(".pie", [soy, n, listo], () => [
    listo && cpu && h("p", { cls: "nota" }, cpu),
    soy ? h("button", { cls: "btn", disabled: !listo, onclick: () => mandar({ t: "iniciar" }) }, listo ? "Empezar el draft" : "Falta al menos una persona más")
        : h("p", null, listo ? "Empieza cuando el anfitrión lo decida." : "Falta al menos una persona más conectada."),
    h("button", { cls: "link", onclick: () => { if (confirm("¿Salir de la sala? Tu lugar queda libre.")) { mandar({ t: "salir" }); salir(); } } }, "Salir de la sala")]);
}

// ---------- Cartas ----------
const segmentos = (n, cls) => h("div", { cls: "seg " + cls }, Array.from({ length: 6 }, (_, i) => h("i", { cls: i < n ? "on" : "" })));
function interiorCarta(c) {
  return [h("span", { cls: "media" }, c.media), h("span", { cls: "nom" }, c.nombre, h("small", null, c.anio)),
    c.arquero ? h("span", { cls: "guante" }, "ARQUERO") : h("span", { cls: "stats" }, h("span", null, "ATAQUE", segmentos(c.barras[0], "a")), h("span", null, "DEFENSA", segmentos(c.barras[1], "d")))];
}
function fichas(plantel) {
  const arq = plantel.find((c) => c.arquero), campo = plantel.filter((c) => !c.arquero);
  return Array.from({ length: 5 }, (_, i) => {
    const c = i < 4 ? campo[i] : arq;
    return c ? h("div", { cls: "ficha" + (c.arquero ? " arq" : "") }, h("b", null, c.media), h("span", null, c.nombre), h("span", null, c.anio))
             : h("div", { cls: "ficha vacia" }, i < 4 ? "Campo" : "Arquero");
  });
}

// ---------- Draft ----------
function dibujarDraft() {
  const yo = est.jugadores.find((j) => j.id === est.yo);
  pantalla("draft", () => h("section", { cls: "draft" },
    h("div", { cls: "reloj" }, h("h2", { id: "ronda" }), h("b", { id: "seg" }), h("div", { cls: "barra" }, h("i"))),
    h("div", { cls: "quienes", "aria-label": "Quiénes ya eligieron" }),
    h("div", { cls: "mano" }, Array.from({ length: 5 }, () => h("div"))),
    h("div", { cls: "barra-abajo" }, h("div", { cls: "equipo", "aria-label": "Tu equipo" }), h("button", { cls: "btn", id: "fichar", onclick: confirmar }))));
  const falta = Math.max(0, est.limite - ahoraServidor()), seg = Math.ceil(falta / 1000);
  pon("#ronda", est.ronda, () => `Ronda ${est.ronda} de 5`);
  pon("#seg", seg, () => String(Math.min(30, seg)));
  $(".barra i", app).style.transform = `scaleX(${Math.min(1, falta / 30000)})`;
  $(".reloj", app).classList.toggle("apuro", seg <= 7);
  pon(".quienes", est.jugadores.map((j) => [j.apodo, j.eligio, j.conectado]), () => est.jugadores.map((j) =>
    h("span", { cls: (j.eligio ? "si" : "") + (j.conectado ? "" : " off"), title: j.apodo + (j.eligio ? ": ya eligió" : ": eligiendo") }, j.apodo)));
  const mano = $(".mano", app), ultima = yo.eligio ? yo.plantel.at(-1).id : null;
  mano.classList.toggle("lista", yo.eligio);
  [...mano.children].forEach((hueco, i) => {
    const c = est.mano[i];
    pon(hueco, [est.ronda, c, c && elegida === c.id, yo.eligio, ultima], () => {
      if (!c) return null;
      const perdio = c.antes && hueco._antes !== c.antes.id + "/" + c.id; hueco._antes = c.antes && c.antes.id + "/" + c.id;
      return h("button", { cls: `carta${elegida === c.id ? " sel" : ""}${c.id === ultima ? " mia sel" : ""}${c.tomada ? " fuera" : ""}`, disabled: c.tomada || yo.eligio, "aria-pressed": String(elegida === c.id),
        onclick: () => { elegida = c.id; dibujar(); } }, interiorCarta(c),
        c.tomada ? h("span", { cls: "sello fijo" }, "Tomada") : perdio && h("span", { cls: "sello" }, `${nombreCarta(c.antes)}: tomada`));
    });
  });
  pon(".equipo", yo.plantel, () => fichas(yo.plantel));
  const c = est.mano.find((x) => x.id === elegida), b = $("#fichar", app);
  b.disabled = yo.eligio || !c;
  pon(b, [yo.eligio, elegida, c?.nombre], () => yo.eligio ? "Listo. Esperando al resto" : c ? `Fichar a ${nombreCarta(c)}` : "Tocá una carta para elegir");
}
function confirmar() { if (elegida === null) return; fichando = elegida; mandar({ t: "elegir", ronda: est.ronda, carta: elegida }); }

// ---------- Copa ----------
// Recorta el partido al instante que se está mostrando en pantalla.
function enPantalla(p, T) {
  const t = T - p.inicio, goles = p.goles.filter((g) => g.t <= t), pen = p.penales && t >= FINAL90 ? p.penales.filter((x) => x.t <= t) : null;
  const fin = p.fin && t >= p.finT;
  return { ...p, tt: t, empezo: t >= 0, goles, pen, fin, tantos: [0, 1].map((e) => goles.filter((g) => g.eq === e).length), penG: pen && [0, 1].map((e) => pen.filter((x) => x.eq === e && x.gol).length), ganador: fin ? p.ganador : null };
}
const apodo = (id) => est.jugadores.find((j) => j.id === id)?.apodo ?? "";
let golesVistos = new Set();

function arbol(ps, foco) {
  const caja = (i) => {
    const p = ps[i];
    if (!p) { // todavía sin definir: mostrar a los que ya se clasificaron
      const de = i < 6 ? [ps[(i - 4) * 2], ps[(i - 4) * 2 + 1]] : [ps[4], ps[5]];
      return h("div", { cls: "cruce" }, de.map((q) => h("div", null, h("span", { cls: q?.fin ? "" : "espera" }, q?.fin ? apodo(q.eqs[q.ganador]) : "Por definir"))));
    }
    const mio = p.eqs.includes(est.yo);
    return h("button", { cls: `cruce${mio ? " mio" : ""}${i === foco ? " viendo" : ""}`, disabled: !p.empezo, onclick: () => { viendo = { i, etapa: est.etapa }; dibujar(); scrollTo({ top: 0, behavior: "smooth" }); } },
      [0, 1].map((e) => h("div", { cls: p.fin ? (p.ganador === e ? "gana" : "pierde") : "" }, h("span", null, apodo(p.eqs[e])), h("b", null, p.empezo ? p.tantos[e] + (p.penG ? ` (${p.penG[e]})` : "") : ""))));
  };
  const rama = (d) => h("svg", { cls: "rama", viewBox: "0 0 100 16", preserveAspectRatio: "none", "aria-hidden": "true" }, h("path", { d, "vector-effect": "non-scaling-stroke" }));
  return [estrella("estrella"), h("div", { cls: "fila f1" }, caja(6)), rama("M50 0v8M25 16V8h50v8"), h("div", { cls: "fila f2" }, caja(4), caja(5)),
    rama("M25 0v8M12.500 16V8h25v8M75 0v8M62.500 16V8h25v8"), h("div", { cls: "fila f4" }, [0, 1, 2, 3].map(caja))];
}

function dibujarCopa(T) {
  const ps = est.partidos.map((p) => enPantalla(p, T));
  // Etapa que se está mostrando: la última que ya arrancó en pantalla.
  const vivos = ps.filter((p) => p.empezo), etapa = vivos.length ? Math.max(...vivos.map((p) => p.etapa)) : -1;
  let foco = ps.findIndex((p) => p.etapa === etapa && p.eqs.includes(est.yo));
  const mio = foco >= 0;
  if (foco < 0) foco = ps.findIndex((p) => p.etapa === etapa);
  if (viendo && ps[viendo.i]?.empezo && viendo.etapa === est.etapa) foco = viendo.i;
  const prox = ps.find((p) => !p.empezo), falta = prox ? Math.ceil((prox.inicio - T) / 1000) : 0;

  pantalla("copa", () => h("section", { cls: "copa" }, h("div", { cls: "titulo" }), h("div", { id: "cancha" }), h("div", null, h("p", { cls: "fila-tit", id: "tit-arbol" }, "Camino a la final"), h("div", { cls: "arbol" }))));
  const tit = etapa < 0 ? "Sorteo listo" : ETAPAS[ps[foco].etapa];
  pon(".titulo", [tit, falta, !!prox], () => [h("h2", null, tit), prox && h("span", null, `${etapa < 0 ? "Arranca" : ETAPAS[prox.etapa]} en ${Math.max(0, falta)}`)]);

  if (etapa < 0) {
    const yo = est.jugadores.find((j) => j.id === est.yo), m = ps.find((p) => p.eqs.includes(est.yo));
    pon("#cancha", ["previa"], () => h("div", { cls: "partido mio", style: "min-height:0;display:grid;gap:14px" },
      h("h3", { style: "font-size:26px;text-align:center" }, `Te toca contra ${apodo(m.eqs.find((x) => x !== est.yo))}`), h("div", { cls: "equipo" }, fichas(yo.plantel))));
  } else {
    const p = ps[foco];
    if (!$("#cancha .tantos", app) || $("#cancha", app)._foco !== foco) {
      const c = $("#cancha", app); c._k = null; c._foco = foco;
      c.replaceChildren(h("div", { cls: "partido" + (p.eqs.includes(est.yo) ? " mio" : "") },
        h("div", { cls: "equipos" }, p.eqs.map((x) => h("h3", null, apodo(x)))),
        h("div", { cls: "tantos" }, h("b", { id: "t0" }), h("span", { id: "min" }), h("b", { id: "t1" })),
        h("div", { id: "pen" }), h("div", { cls: "goles" }, h("div", { id: "g0" }), h("div", { id: "g1" })), h("p", { cls: "fin-p", id: "finp" })));
    }
    const min = Math.min(90, Math.max(1, Math.ceil((p.tt / RELOJ) * 90)));
    const rel = p.fin ? "Final" : p.pen ? "Penales" : `${min}′`;
    pon("#min", rel, () => { $("#min", app).className = "min" + (p.fin || p.pen ? " txt" : ""); return document.createTextNode(rel); });
    for (const e of [0, 1]) {
      const gs = p.goles.filter((g) => g.eq === e), nuevo = (g) => p.tt - g.t < 1000;
      pon("#t" + e, p.tantos[e], () => { const el = $("#t" + e, app); el.classList.remove("sube"); if (gs.some(nuevo)) { void el.offsetWidth; el.classList.add("sube"); } return document.createTextNode(p.tantos[e]); });
      pon("#g" + e, gs.length, () => gs.map((g) => h("p", { cls: nuevo(g) ? "nuevo" : "" }, `${g.nombre} ${g.min}′`)));
    }
    pon("#pen", p.pen && p.pen.length, () => p.pen && h("div", { cls: "pen" }, [0, 1].map((e) => h("div", null, p.pen.filter((x) => x.eq === e).map((x) => h("i", { cls: x.gol ? "" : "no" })), h("span", null, p.penG[e])))));
    const fin = p.fin ? (p.etapa === 2 ? `${apodo(p.eqs[p.ganador])} es campeón` : `Avanza ${apodo(p.eqs[p.ganador])}`) + (p.pen ? " por penales" : "") : "";
    pon("#finp", fin, () => document.createTextNode(fin || (mio || p.eqs.includes(est.yo) ? "" : "Estás de espectador. Tocá otro cruce para verlo.")));
    for (const g of p.goles) {
      const k = `${est.codigo}/${p.inicio}/${foco}/${g.min}`; if (golesVistos.has(k)) continue; golesVistos.add(k);
      if (p.tt - g.t < 900) { const d = h("div", null, "¡GOL!", h("small", null, `${g.nombre} ${g.min}′`)); $("#gol").replaceChildren(d); setTimeout(() => d.remove(), 1250); }
    }
  }
  pon(".arbol", [ps.map((p) => [p.eqs, p.empezo, p.tantos, p.penG, p.ganador, p.fin]), etapa < 0 ? -1 : foco, est.etapa], () => arbol(ps, etapa < 0 ? -1 : foco));
}

// ---------- Campeón ----------
function dibujarCampeon() {
  const f = est.partidos[6], g = f.ganador, yo = est.campeon === est.yo;
  const pen = f.penales && [0, 1].map((e) => f.penales.filter((x) => x.eq === e && x.gol).length);
  pantalla("campeon", () => {
    const ps = est.partidos.map((p) => enPantalla(p, Infinity));
    const orden = [...est.jugadores].sort((a, b) => (b.id === est.campeon) - (a.id === est.campeon));
    if (!matchMedia("(prefers-reduced-motion:reduce)").matches) setTimeout(() => {
      const s = $(".campeon", app); if (!s) return;
      for (let i = 0; i < 42; i++) { const x = h("i", { cls: "papel", style: `left:${Math.random() * 100}vw;background:${["#C7A660", "#FAF4E7", "#9C2437"][i % 3]};animation-duration:${2.2 + Math.random() * 2.5}s;animation-delay:${Math.random() * 1.2}s` }); x.onanimationend = () => x.remove(); s.append(x); }
    });
    return h("section", { cls: "campeon" },
      h("div", { cls: "podio" }, estrella(), h("p", null, yo ? "¡Saliste campeón!" : "Campeón de la Copa de Navidad"), h("h1", null, apodo(est.campeon)),
        h("div", { cls: "res" }, `${apodo(f.eqs[0])} ${f.marcador[0]} – ${f.marcador[1]} ${apodo(f.eqs[1])}`, pen && h("br"), pen && `Penales: ${pen[0]} – ${pen[1]}`)),
      h("div", { cls: "pie", style: "margin:0" }), h("div", { cls: "arbol" }, arbol(ps, -1)),
      h("div", { cls: "planteles" }, orden.map((j) => h("div", null, h("h3", null, j.apodo), h("div", { cls: "equipo" }, fichas(j.plantel))))));
  });
  for (const b of app.querySelectorAll(".campeon .cruce")) b.disabled = true;
  const soy = est.anfitrion === est.yo;
  pon(".pie", soy, () => soy ? h("button", { cls: "btn", onclick: () => mandar({ t: "revancha" }) }, "Jugar otra copa") : h("p", { cls: "nota" }, "El anfitrión puede armar otra copa con las mismas personas."));
}

function dibujar() {
  if (!est) return;
  const T = ahoraServidor() - DEMORA;
  if (est.fase === "sala") return dibujarSala();
  if (est.fase === "draft") return dibujarDraft();
  const f = est.partidos[6];
  if (est.fase === "campeon" && T >= f.inicio + f.finT + 2500) return dibujarCampeon();
  dibujarCopa(T);
}
setInterval(() => { if (est && est.fase !== "sala" && !document.hidden) dibujar(); }, 80);

const pedida = new URLSearchParams(location.search).get("sala")?.toUpperCase() ?? "";
if (/^[A-Z2-9]{6}$/.test(pedida)) { const t = leer("bdn:" + pedida); if (t) entrarA(pedida, t); else inicio("unir", pedida); } else inicio();
