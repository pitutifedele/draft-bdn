// Reglas del juego, sin red ni almacenamiento: recibe estado, hora y azar.
import { simular, escala, TIEMPOS } from "./simulador.js";

export const CUPO = 8, MINIMO = 2, RONDAS = 5, MANO = 5, CAMPO = 4;
export const MS_RONDA = 30000, MS_SORTEO = 9000, MS_PAUSA = 7000, MS_ANFITRION = 45000;
// Equipos que completan los lugares vacíos. "CPU" adelante para que nadie los confunda con una persona.
const CPUS = ["CPU Renos", "CPU Trineo", "CPU Turrón", "CPU Sidra", "CPU Muérdago", "CPU Pesebre", "CPU Pan Dulce", "CPU Garrapiñada"];
export const ETAPAS = ["Cuartos de final", "Semifinales", "Final"];

export const normalizar = (s) =>
  s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export function limpiarApodo(s) {
  if (typeof s !== "string") return null;
  const t = s.replace(/[\p{C}<>]/gu, "").replace(/\s+/g, " ").trim();
  return t.length >= 2 && [...t].length <= 16 && normalizar(t) ? t : null;
}

export function crearJuego(cartas, azar) {
  const porId = new Map(cartas.map((c) => [c.id, c]));
  const esc = escala(cartas);
  const ent = (n) => Math.floor(azar() * n);
  const mezclar = (v) => { v = [...v]; for (let i = v.length - 1; i > 0; i--) { const j = ent(i + 1); [v[i], v[j]] = [v[j], v[i]]; } return v; };
  const versiones = {};
  for (const c of cartas) if (!c.arquero) versiones[c.nombre] = (versiones[c.nombre] ?? 0) + 1;
  const maxVersiones = Math.max(...Object.values(versiones));
  const hayMixtos = cartas.some((c) => c.arquero && versiones[c.nombre]);

  const nuevo = (codigo) => ({ codigo, fase: "sala", jugadores: [], anfitrion: null, ronda: 0, limite: 0, manos: {}, torneo: null, anfitrionAusente: 0 });
  const jugador = (e, id) => e.jugadores.find((j) => j.id === id);
  const plantel = (j) => j.plantel.map((id) => porId.get(id));
  const ocupadas = (e) => new Set(e.jugadores.flatMap((j) => j.plantel));

  // ---------- Sala ----------
  function entrar(e, id, token, apodo) {
    if (e.fase !== "sala") return "La copa ya empezó.";
    if (e.jugadores.length >= CUPO) return "La sala está completa.";
    const limpio = limpiarApodo(apodo);
    if (!limpio) return "El apodo tiene que tener entre 2 y 16 caracteres.";
    if (e.jugadores.some((j) => normalizar(j.apodo) === normalizar(limpio))) return "Ese apodo ya está en la sala. Probá con otro.";
    e.jugadores.push({ id, token, apodo: limpio, plantel: [], eligio: false });
    e.anfitrion ??= id;
    return null;
  }
  function sacar(e, id) {
    e.jugadores = e.jugadores.filter((j) => j.id !== id);
    if (e.anfitrion === id) { e.anfitrion = e.jugadores[0]?.id ?? null; e.anfitrionAusente = 0; }
  }

  // ---------- Garantía de planteles válidos ----------
  // ¿Pueden los ocho completar 4 de campo + 1 arquero, sin repetir carta ni persona dentro
  // de un equipo, si `pid` se queda con `carta`? Busca un reparto concreto que lo demuestre.
  function completable(e, pid, carta) {
    const usadas = ocupadas(e); usadas.add(carta.id);
    const eqs = e.jugadores.map((j) => {
      const p = plantel(j); if (j.id === pid) p.push(carta);
      const campo = p.filter((c) => !c.arquero).length;
      return { pers: new Set(p.map((c) => c.nombre)), falta: CAMPO - campo, arq: p.length === campo };
    });
    if (eqs.some((q) => q.falta < 0)) return false;
    const libres = cartas.filter((c) => !usadas.has(c.id));
    const campo = libres.filter((c) => !c.arquero), arcos = libres.filter((c) => c.arquero);
    const N = eqs.reduce((a, q) => a + q.falta, 0), K = eqs.filter((q) => q.arq).length;
    if (campo.length < N || arcos.length < K) return false;
    // Atajo: sobran tantas cartas que cualquier orden de reparto funciona.
    const sobraCampo = eqs.every((q) => {
      if (!q.falta) return true;
      const bloq = campo.filter((c) => q.pers.has(c.nombre)).length + (hayMixtos && q.arq ? maxVersiones : 0);
      return Math.ceil((campo.length - (N - q.falta) - bloq) / maxVersiones) >= q.falta;
    });
    const sobraArco = eqs.every((q) => !q.arq || arcos.filter((c) => !q.pers.has(c.nombre)).length >= K);
    if (sobraCampo && sobraArco) return true;
    for (let i = 0; i < (hayMixtos ? 8 : 1); i++) if (repartir(eqs, campo, mezclar(arcos))) return true;
    return false;
  }
  function repartir(eqs, campo, arcos) {
    // 1) Un arquero por equipo que lo necesite (emparejamiento bipartito).
    const dueno = new Map();
    const buscar = (q, vis) => {
      for (const c of arcos) {
        if (vis.has(c.id) || q.pers.has(c.nombre)) continue;
        vis.add(c.id);
        if (!dueno.has(c.id) || buscar(dueno.get(c.id), vis)) { dueno.set(c.id, q); return true; }
      }
      return false;
    };
    for (const q of eqs) if (q.arq && !buscar(q, new Set())) return false;
    const persArq = new Map([...dueno].map(([id, q]) => [q, porId.get(id).nombre]));
    // 2) Jugadores de campo: flujo máximo equipo → (equipo, persona) → carta.
    const deCarta = new Map(); // carta -> equipo
    const tiene = (q, n) => [...deCarta].find(([id, x]) => x === q && porId.get(id).nombre === n)?.[0];
    const aumentar = (q, vis) => {
      for (const c of campo) {
        const k = c.id;
        if (vis.has(k) || q.pers.has(c.nombre) || persArq.get(q) === c.nombre || tiene(q, c.nombre) !== undefined) continue;
        vis.add(k);
        const otro = deCarta.get(k);
        if (!otro) { deCarta.set(k, q); return true; }
        deCarta.delete(k); deCarta.set(k, q);
        if (aumentar(otro, vis)) return true;
        deCarta.set(k, otro);
      }
      return false;
    };
    for (const q of eqs) for (let i = 0; i < q.falta; i++) if (!aumentar(q, new Set())) return false;
    return true;
  }

  function elegible(e, j, c, usadas) {
    if (usadas.has(c.id)) return false;
    const p = plantel(j);
    if (p.some((x) => x.nombre === c.nombre)) return false;
    const conArq = p.some((x) => x.arquero), campo = p.filter((x) => !x.arquero).length;
    if (c.arquero ? conArq : campo >= CAMPO) return false;
    return completable(e, j.id, c);
  }
  // Una carta elegible al azar que no esté ya en la mano.
  function robar(e, j, mano, usadas) {
    const enMano = new Set(mano.map((s) => s.id));
    for (const c of mezclar(cartas)) if (!enMano.has(c.id) && elegible(e, j, c, usadas)) return c;
    return null;
  }

  // ---------- Draft ----------
  function iniciar(e, pid, ahora) {
    if (e.fase !== "sala") return "La copa ya empezó.";
    if (pid !== e.anfitrion) return "Solo el anfitrión puede iniciar.";
    if (e.jugadores.length < MINIMO) return "Tienen que ser al menos dos.";
    const usados = new Set(e.jugadores.map((j) => normalizar(j.apodo)));
    const nombres = mezclar(CPUS.filter((n) => !usados.has(normalizar(n))));
    for (let i = 0; e.jugadores.length < CUPO; i++)
      e.jugadores.push({ id: "cpu" + i, token: null, cpu: true, apodo: nombres[i] ?? `CPU ${i + 1}`, plantel: [], eligio: false });
    e.fase = "draft"; e.ronda = 0;
    abrirRonda(e, ahora);
    return null;
  }
  function abrirRonda(e, ahora) {
    e.ronda++; e.limite = ahora + MS_RONDA; e.manos = {};
    const usadas = ocupadas(e);
    for (const j of e.jugadores) {
      j.eligio = false;
      const mano = (e.manos[j.id] = []);
      while (mano.length < MANO) { const c = robar(e, j, mano, usadas); if (!c) break; mano.push({ id: c.id, tomada: false, antes: null }); }
    }
    // La CPU ficha antes de que se muestren las manos: nunca le saca a nadie una carta que ya vio.
    // Mira dos cartas de su mano y se queda con la de mejor media.
    for (const j of mezclar(e.jugadores)) if (j.cpu) {
      const op = mezclar(e.manos[j.id].filter((s) => !s.tomada)).slice(0, 2).map((s) => porId.get(s.id));
      fichar(e, j, op.reduce((a, b) => (b.media > a.media ? b : a)).id);
    }
    for (const j of e.jugadores) if (!j.cpu) e.manos[j.id] = e.manos[j.id].filter((s) => !s.tomada).map((s) => ({ ...s, antes: null }));
  }
  // Todo el método es síncrono: dentro del Durable Object nadie puede intercalarse.
  function elegir(e, pid, ronda, cartaId, ahora) {
    const j = jugador(e, pid);
    if (e.fase !== "draft" || !j) return "Ahora no se puede elegir.";
    if (ronda !== e.ronda) return "Esa ronda ya cerró.";
    if (j.eligio) return "Ya elegiste en esta ronda.";
    if (!e.manos[pid].some((s) => s.id === cartaId && !s.tomada)) return "Te ganaron de mano: esa carta ya no está.";
    fichar(e, j, cartaId);
    if (e.jugadores.every((x) => x.eligio)) cerrarRonda(e, ahora);
    return null;
  }
  function fichar(e, j, cartaId) {
    const usadas = ocupadas(e);
    if (usadas.has(cartaId)) throw new Error("carta duplicada");
    j.plantel.push(cartaId); j.eligio = true; usadas.add(cartaId);
    for (const o of e.jugadores) {
      if (o.eligio) continue;
      const mano = e.manos[o.id];
      mano.forEach((s, i) => {
        if (s.tomada) return;
        const c = porId.get(s.id), perdida = s.id === cartaId;
        if (!perdida && elegible(e, o, c, usadas)) return;
        const nueva = robar(e, o, mano, usadas);
        if (nueva) mano[i] = { id: nueva.id, tomada: false, antes: perdida ? s.id : null };
        else s.tomada = true;
      });
    }
  }
  function vencerRonda(e, ahora) {
    for (const j of mezclar(e.jugadores)) if (!j.eligio) {
      const op = e.manos[j.id].filter((s) => !s.tomada);
      const id = op.length ? op[ent(op.length)].id : robar(e, j, [], ocupadas(e))?.id;
      if (id === undefined) throw new Error("sin opciones");
      fichar(e, j, id);
    }
    cerrarRonda(e, ahora);
  }
  function cerrarRonda(e, ahora) {
    if (e.ronda < RONDAS) return abrirRonda(e, ahora);
    e.manos = {}; e.limite = 0; e.fase = "copa";
    e.torneo = { etapa: 0, partidos: [], inicio: 0, fin: 0 };
    armarEtapa(e, 0, mezclar(e.jugadores.map((j) => j.id)), ahora + MS_SORTEO);
  }

  // ---------- Mundialito ----------
  function armarEtapa(e, etapa, ids, inicio) {
    const t = e.torneo;
    Object.assign(t, { etapa, inicio, fin: 0 });
    for (let i = 0; i < ids.length; i += 2) {
      const linea = simular(plantel(jugador(e, ids[i])), plantel(jugador(e, ids[i + 1])), esc, azar);
      t.partidos.push({ etapa, eqs: [ids[i], ids[i + 1]], inicio, linea });
      t.fin = Math.max(t.fin, inicio + linea.fin);
    }
  }
  function cerrarEtapa(e) {
    const t = e.torneo;
    const gan = t.partidos.filter((p) => p.etapa === t.etapa).map((p) => p.eqs[p.linea.ganador]);
    if (t.etapa === 2) { e.fase = "campeon"; e.campeon = gan[0]; }
    else armarEtapa(e, t.etapa + 1, gan, t.fin + MS_PAUSA);
  }
  function revancha(e, pid) {
    if (e.fase !== "campeon") return "Todavía no terminó la copa.";
    if (pid !== e.anfitrion) return "Solo el anfitrión puede armar la revancha.";
    e.fase = "sala"; e.ronda = 0; e.torneo = null; e.campeon = null;
    e.jugadores = e.jugadores.filter((j) => !j.cpu);
    for (const j of e.jugadores) { j.plantel = []; j.eligio = false; }
    return null;
  }

  // ---------- Tiempo ----------
  // Aplica todo lo que ya venció. Devuelve true si cambió algo estructural.
  function avanzar(e, ahora) {
    let cambio = false;
    if (e.fase === "draft" && ahora >= e.limite) { vencerRonda(e, ahora); cambio = true; }
    while (e.fase === "copa" && ahora >= e.torneo.fin) { cerrarEtapa(e); cambio = true; }
    return cambio;
  }
  // Próximo instante en que hay algo para avisar (gol, penal, final, vencimiento).
  function proximo(e, ahora) {
    if (e.fase === "draft") return e.limite;
    if (e.fase !== "copa") return null;
    const t = e.torneo, ev = [t.inicio, t.fin];
    for (const p of t.partidos) if (p.etapa === t.etapa) {
      const { goles, penales, fin } = p.linea;
      for (const x of [...goles, ...(penales?.tiros ?? []), { t: TIEMPOS.final90 }, { t: fin }]) ev.push(p.inicio + x.t);
    }
    const f = ev.filter((x) => x > ahora);
    return f.length ? Math.min(...f) : ahora;
  }

  // ---------- Vistas: lo único que sale hacia los celulares ----------
  const publica = (id) => {
    const { nombre, anio, arquero, media, barras } = porId.get(id);
    return { id, nombre, anio, arquero, media, ...(barras && { barras }) };
  };
  function verPartido(p, ahora) {
    const t = ahora - p.inicio, l = p.linea, fin = t >= l.fin;
    const nom = (x) => ({ eq: x.eq, nombre: porId.get(x.carta).nombre, t: x.t });
    const goles = l.goles.filter((g) => g.t <= t).map((g) => ({ ...nom(g), min: g.min }));
    const v = { etapa: p.etapa, eqs: p.eqs, inicio: p.inicio, goles, marcador: [0, 1].map((e) => goles.filter((g) => g.eq === e).length), penales: null, fin };
    if (l.penales && t >= TIEMPOS.final90) v.penales = l.penales.tiros.filter((x) => x.t <= t).map((x) => ({ ...nom(x), gol: x.gol }));
    if (fin) { v.ganador = l.ganador; v.finT = l.fin; }
    return v;
  }
  function vista(e, pid, ahora, conectados = new Set()) {
    const v = {
      t: "estado", ahora, codigo: e.codigo, fase: e.fase, yo: pid, anfitrion: e.anfitrion, cupo: CUPO, minimo: MINIMO,
      jugadores: e.jugadores.map((j) => ({
        id: j.id, apodo: j.apodo, cpu: Boolean(j.cpu), conectado: Boolean(j.cpu) || conectados.has(j.id), eligio: e.fase === "draft" && j.eligio,
        // Los planteles ajenos se muestran recién al terminar el draft.
        plantel: e.fase === "draft" && j.id !== pid ? null : j.plantel.map(publica),
      })),
    };
    if (e.fase === "draft") {
      v.ronda = e.ronda; v.limite = e.limite;
      v.mano = e.manos[pid].map((s) => ({ ...publica(s.id), tomada: s.tomada, antes: s.antes === null ? null : publica(s.antes) }));
    }
    if (e.torneo) { v.etapa = e.torneo.etapa; v.partidos = e.torneo.partidos.map((p) => verPartido(p, ahora)); }
    if (e.fase === "campeon") v.campeon = e.campeon;
    return v;
  }

  return { nuevo, entrar, sacar, jugador, iniciar, elegir, revancha, avanzar, proximo, vista, completable, porId };
}
