import test, { before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { crearJuego, MS_RONDA } from "../src/juego.js";
import { simular, escala, TIEMPOS } from "../src/simulador.js";

// Sin CSV real (o con PRUEBA=1) se usan cartas inventadas.
import { existsSync } from "node:fs";
const real = existsSync(new URL("../data/cartas.csv", import.meta.url)) && !process.env.PRUEBA;
const env = { ...process.env }; if (!real) env.CARTAS = "test/cartas-prueba.csv"; else delete env.CARTAS;
execFileSync("node", ["scripts/cartas.mjs"], { env });
const { CARTAS } = await import("../src/cartas.gen.js");

const semilla = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const armar = (cartas, r) => { const j = crearJuego(cartas, r), e = j.nuevo("PRUEBA"); for (let i = 0; i < 8; i++) assert.equal(j.entrar(e, "p" + i, "t" + i, "Equipo " + i), null); assert.equal(j.iniciar(e, "p0", 0), null); return { j, e }; };

function validar(j, e) {
  const todas = e.jugadores.flatMap((x) => x.plantel);
  assert.equal(new Set(todas).size, 40, "carta repetida entre equipos");
  for (const x of e.jugadores) {
    const p = x.plantel.map((id) => j.porId.get(id));
    assert.equal(p.length, 5);
    assert.equal(p.filter((c) => c.arquero).length, 1);
    assert.equal(new Set(p.map((c) => c.nombre)).size, 5, "misma persona dos veces");
  }
}
// estrategia: elige una carta de la mano o null (deja vencer el reloj)
function draft(cartas, r, estrategia) {
  const { j, e } = armar(cartas, r); let t = 0;
  while (e.fase === "draft") {
    const ronda = e.ronda, orden = e.jugadores.map((x) => x.id).sort(() => r() - 0.5);
    for (const id of orden) {
      const jug = j.jugador(e, id), mano = e.manos[id].filter((s) => !s.tomada);
      assert.ok(mano.length > 0, "mano vacía");
      const p = jug.plantel.map((x) => j.porId.get(x));
      for (const s of mano) {
        const c = j.porId.get(s.id);
        assert.ok(!e.jugadores.some((o) => o.plantel.includes(s.id)), "ofrece una carta tomada");
        assert.ok(!p.some((x) => x.nombre === c.nombre), "ofrece a la misma persona");
        assert.ok(!(c.arquero && p.some((x) => x.arquero)), "ofrece un segundo arquero");
        if (ronda === 5 && !p.some((x) => x.arquero)) assert.ok(c.arquero, "ronda 5 sin arquero: solo arqueros");
      }
      const c = estrategia(mano.map((s) => j.porId.get(s.id)), id, r);
      if (c) assert.equal(j.elegir(e, id, ronda, c.id, t + 1000), null);
      if (e.ronda !== ronda || e.fase !== "draft") break;
    }
    if (e.fase === "draft" && e.ronda === ronda) { assert.equal(j.avanzar(e, e.limite - 1), false); t = e.limite; assert.equal(j.avanzar(e, t), true); }
  }
  validar(j, e);
  return { j, e };
}
const al = (v, r) => v[Math.floor(r() * v.length)];
const estrategias = {
  azar: (m, _, r) => al(m, r),
  nadieElige: () => null,
  mitadDesconectada: (m, id, r) => (Number(id[1]) < 4 ? null : al(m, r)),
  acaparanArqueros: (m, _, r) => m.find((c) => c.arquero) ?? al(m, r),
  evitanArqueros: (m, _, r) => m.find((c) => !c.arquero) ?? al(m, r),
  mejorMedia: (m) => m.reduce((a, b) => (b.media > a.media ? b : a)),
};
for (const [n, f] of Object.entries(estrategias))
  test(`400 drafts válidos: ${n}`, () => { for (let s = 0; s < 400; s++) draft(CARTAS, semilla(s + 1), f); });

test("también con arqueros que además son jugadores de campo", () => {
  const nombres = [...new Set(CARTAS.filter((c) => !c.arquero).map((c) => c.nombre))]; let i = 0;
  const mixtas = CARTAS.map((c) => (c.arquero ? { ...c, nombre: nombres[i++ % 5] } : c));
  for (let s = 0; s < 300; s++) for (const f of [estrategias.azar, estrategias.evitanArqueros]) draft(mixtas, semilla(s + 1), f);
});

test("dos participantes con la misma carta: gana el primero y al otro se la reponen sin tocar el reloj", () => {
  let casos = 0;
  for (let s = 1; s < 60; s++) {
    const { j, e } = armar(CARTAS, semilla(s));
    for (const a of e.jugadores) for (const b of e.jugadores) {
      if (a === b || a.eligio || b.eligio) continue;
      const x = e.manos[a.id].find((c) => e.manos[b.id].some((d) => d.id === c.id)); if (!x) continue;
      const lim = e.limite;
      assert.equal(j.elegir(e, a.id, 1, x.id, 10), null);
      assert.match(j.elegir(e, b.id, 1, x.id, 10), /ganaron de mano/);
      assert.equal(e.limite, lim); assert.equal(b.eligio, false);
      assert.ok(e.manos[b.id].some((c) => c.antes === x.id)); assert.equal(e.manos[b.id].length, 5);
      casos++;
    }
  }
  assert.ok(casos > 50);
});

test("no se puede elegir dos veces, ni en otra ronda, ni una carta ajena a la mano", () => {
  const { j, e } = armar(CARTAS, semilla(5));
  const ajena = CARTAS.find((c) => !e.manos.p1.some((s) => s.id === c.id));
  assert.ok(j.elegir(e, "p1", 1, ajena.id, 1)); assert.ok(j.elegir(e, "p1", 2, e.manos.p1[0].id, 1)); assert.ok(j.elegir(e, "p1", 1, "x", 1));
  assert.equal(j.elegir(e, "p1", 1, e.manos.p1[0].id, 1), null); assert.ok(j.elegir(e, "p1", 1, e.manos.p1[1].id, 1));
});

test("sala: apodos únicos, cupo de ocho y solo inicia el anfitrión", () => {
  const j = crearJuego(CARTAS, semilla(1)), e = j.nuevo("X");
  assert.equal(j.entrar(e, "a", "t", "Ramón"), null);
  for (const m of ["ramon", " RAMÓN ", "Ra", "R"].slice(0, 2).concat("x", "", null, "a".repeat(17))) assert.ok(j.entrar(e, "z", "t", m), String(m));
  for (let i = 0; i < 6; i++) j.entrar(e, "q" + i, "t", "Eq " + i);
  assert.equal(j.entrar(e, "h", "t", "Octavo"), null);
  assert.ok(j.entrar(e, "n", "t", "Noveno")); assert.ok(j.iniciar(e, "h", 0)); assert.equal(j.iniciar(e, "a", 0), null);
});

test("copa completa: cuadro, límite de 20 s y nada del futuro ni atributos en las vistas", () => {
  let conPenales = 0;
  for (let s = 1; s <= 150; s++) {
    const { j, e } = draft(CARTAS, semilla(s), estrategias.azar);
    let t = e.torneo.inicio - 9000, fin = 0;
    while (e.fase === "copa") {
      for (const pid of ["p0", "p5"]) {
        const v = j.vista(e, pid, t), txt = JSON.stringify(v);
        assert.ok(!/ataque|defensa|"arco"|linea|token|resistencia/.test(txt), "se filtró algo privado");
        for (const p of v.partidos) {
          for (const x of [...p.goles, ...(p.penales ?? [])]) assert.ok(p.inicio + x.t <= t, "se filtró el futuro");
          if (!p.fin) assert.equal(p.ganador, undefined);
        }
      }
      const n = j.proximo(e, t); assert.ok(n > t); t = n; j.avanzar(e, t);
      if (++fin > 500) assert.fail("no termina");
    }
    const ps = e.torneo.partidos; assert.equal(ps.length, 7); assert.ok(e.campeon);
    for (const p of ps) {
      const l = p.linea; if (l.penales) conPenales++;
      assert.ok(l.fin <= 20000 - 300, `dura ${l.fin}`); assert.equal(l.marcador[0] === l.marcador[1], Boolean(l.penales));
      l.goles.forEach((g, i) => {
        assert.ok(g.min >= 1 && g.min <= 90 && (!i || g.min > l.goles[i - 1].min));
        const c = j.porId.get(g.carta); assert.ok(!c.arquero && j.jugador(e, p.eqs[g.eq]).plantel.includes(g.carta), "goleador ajeno al plantel");
      });
    }
    assert.deepEqual([ps[4].eqs, ps[5].eqs].flat(), ps.slice(0, 4).map((p) => p.eqs[p.linea.ganador]));
    assert.deepEqual(ps[6].eqs, [ps[4], ps[5]].map((p) => p.eqs[p.linea.ganador]));
    const v = j.vista(e, "p3", t); assert.equal(v.campeon, e.campeon);
    assert.equal(j.revancha(e, "p0"), null); assert.equal(e.jugadores.length, 8);
  }
  assert.ok(conPenales > 50);
});

test("penales: siempre hay ganador y no hay remates de más", () => {
  const r = semilla(9), esc = escala(CARTAS), campo = CARTAS.filter((c) => !c.arquero), arq = CARTAS.filter((c) => c.arquero);
  let n = 0;
  for (let i = 0; i < 20000; i++) {
    const l = simular([...campo.slice(0, 4), arq[0]], [...campo.slice(4, 8), arq[1]], esc, r); if (!l.penales) continue; n++;
    const [a, b] = l.penales.goles; assert.notEqual(a, b); assert.ok(l.penales.tiros.length <= TIEMPOS.maxPenales);
  }
  assert.ok(n > 2000);
});

test("de 2 a 8 personas: la CPU completa los ocho equipos sin sacarle cartas a nadie", () => {
  const solo = crearJuego(CARTAS, semilla(1)), x = solo.nuevo("X"); solo.entrar(x, "p0", "t", "Solo"); assert.ok(solo.iniciar(x, "p0", 0));
  for (let n = 2; n <= 8; n++) for (let s = 1; s <= 150; s++) {
    const r = semilla(s * 10 + n), j = crearJuego(CARTAS, r), e = j.nuevo("X");
    for (let i = 0; i < n; i++) j.entrar(e, "p" + i, "t" + i, i ? "Eq " + i : "cpu renos");
    assert.equal(j.iniciar(e, "p0", 0), null);
    assert.equal(e.jugadores.length, 8); assert.equal(e.jugadores.filter((q) => q.cpu).length, 8 - n);
    assert.equal(new Set(e.jugadores.map((q) => q.apodo.toLowerCase())).size, 8);
    while (e.fase === "draft") {
      const ronda = e.ronda;
      for (let i = 0; i < n; i++) {
        const mano = e.manos["p" + i]; if (!i) assert.ok(mano.length && mano.every((c) => !c.antes && !c.tomada), "mano limpia al abrir");
        if (s % 3 || i) assert.equal(j.elegir(e, "p" + i, ronda, al(mano.filter((c) => !c.tomada), r).id, 1), null);
      }
      if (e.fase === "draft" && e.ronda === ronda) j.avanzar(e, e.limite);
    }
    validar(j, e); while (e.fase === "copa") j.avanzar(e, e.torneo.fin);
    assert.equal(e.torneo.partidos.length, 7);
    assert.equal(j.revancha(e, "p0"), null); assert.equal(e.jugadores.length, n);
  }
});
