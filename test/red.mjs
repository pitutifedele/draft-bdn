// Prueba de red contra un servidor real (local o publicado):
//   node test/red.mjs http://localhost:8787
// Juega una copa entera con ocho conexiones independientes, incluyendo trampas y cortes.
import WebSocket from "ws";
import assert from "node:assert/strict";
const base = process.argv[2] ?? "http://localhost:8787";
const post = async (p, apodo) => (await fetch(base + p, { method: "POST", body: JSON.stringify({ apodo }) })).json();
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const espera = async (f, que, ms = 40000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error("tiempo agotado: " + que); await dormir(15); } };
class Cel {
  constructor(token, cod) { Object.assign(this, { token, cod, avisos: [], goles: new Map() }); }
  abrir() {
    return new Promise((ok) => {
      this.ws = new WebSocket(`${base.replace("http", "ws")}/api/salas/${this.cod}/ws`);
      this.ws.on("open", () => this.di({ t: "hola", token: this.token }));
      this.ws.on("message", (d) => { const m = JSON.parse(d); if (m.t === "estado") { this.mirar(m); this.e = m; ok(this); } else this.avisos.push(m), m.t === "afuera" && ok(this); });
    });
  }
  mirar(m) {
    assert.ok(!/"(ataque|defensa|arco|token|linea)"/.test(JSON.stringify(m)), "dato privado en la red");
    for (const [i, p] of (m.partidos ?? []).entries()) {
      for (const g of p.goles) { assert.ok(p.inicio + g.t <= m.ahora); const k = `${i}:${g.min}`; if (!this.goles.has(k)) this.goles.set(k, { ...g, visto: Date.now(), atraso: m.ahora - p.inicio - g.t }); }
      if (!p.fin && p.goles.length) this.huboVivo = true;
    }
  }
  di(x) { this.ws.send(JSON.stringify(x)); }
  yo() { return this.e.jugadores.find((j) => j.id === this.e.yo); }
}
const a = await post("/api/salas", "Tucson"); assert.ok(a.token);
assert.ok((await post("/api/salas/ZZZZZZ/unirse", "Nadie")).error);
assert.match((await post(`/api/salas/${a.codigo}/unirse`, " tucsón ")).error, /apodo/);
const otros = await Promise.all(["Velociraptors", "La 12 de Abril", "Los del fondo", "Papá Noel FC", "Reno United", "Turrón CF", "Pan Dulce"].map((n) => post(`/api/salas/${a.codigo}/unirse`, n)));
assert.ok((await post(`/api/salas/${a.codigo}/unirse`, "Noveno")).error);
const c = await Promise.all([a, ...otros].map((x) => new Cel(x.token, a.codigo).abrir()));
const intruso = await new Cel("f".repeat(48), a.codigo).abrir(); assert.equal(intruso.avisos[0].t, "afuera");
c[3].di({ t: "iniciar" }); await espera(() => c[3].avisos.length, "rechazo al no anfitrión"); assert.equal(c[3].e.fase, "sala");
c[0].di({ t: "iniciar" }); await espera(() => c.every((x) => x.e.fase === "draft"), "inicio");
assert.equal(new Set(c.map((x) => x.e.limite)).size, 1, "reloj común");
console.log("✓ sala, cupo, duplicados, intruso y permisos");

let disputas = 0;
for (let r = 1; r <= 5; r++) {
  await espera(() => c.every((x) => x.e.fase !== "draft" || x.e.ronda === r), "ronda " + r);
  const t0 = Date.now(), lim = c[0].e.limite;
  if (r === 2) { // corte y reconexión en pleno draft
    const antes = c[5].yo().plantel; c[5].ws.close(); await espera(() => !c[0].e.jugadores.find((j) => j.apodo === "Reno United").conectado, "ver desconexión");
    await c[5].abrir(); assert.deepEqual(c[5].yo().plantel, antes); assert.equal(c[5].e.limite, lim);
  }
  if (r === 3) { // uno no elige: vence el reloj
    for (const x of c.slice(1)) while (!x.yo().eligio && x.e.ronda === 3) { x.di({ t: "elegir", ronda: 3, carta: x.e.mano.find((s) => !s.tomada).id }); await dormir(60); }
    await espera(() => c[0].e.ronda === 4, "vencimiento", 32000);
    const d = Date.now() - lim; assert.ok(d >= -20 && d < 1500, "venció a " + d); assert.equal(c[0].yo().plantel.length, 3);
    console.log(`✓ reloj vencido a los 30 s (+${d} ms) con asignación automática`); continue;
  }
  // Disputa real: dos celulares piden la misma carta a la vez.
  for (const x of c) for (const y of c) if (!disputas && x !== y) {
    const k = x.e.mano.find((s) => y.e.mano.some((z) => z.id === s.id)); if (!k) continue; disputas++;
    x.di({ t: "elegir", ronda: r, carta: k.id }); y.di({ t: "elegir", ronda: r, carta: k.id });
    await espera(() => [x, y].some((q) => q.avisos.some((m) => /ganaron/.test(m.msg))), "disputa");
    assert.equal([x, y].filter((q) => q.yo().plantel.some((p) => p.id === k.id)).length, 1);
  }
  await Promise.all(c.map(async (x) => { while (x.e.fase === "draft" && x.e.ronda === r && !x.yo().eligio) { x.di({ t: "elegir", ronda: r, carta: x.e.mano.find((s) => !s.tomada).id }); await dormir(80); } }));
  await espera(() => c.every((x) => x.e.fase !== "draft" || x.e.ronda > r), "cierre");
  if (r !== 2) assert.ok(Date.now() - t0 < 8000, "si eligen los ocho no se espera el reloj");
}
assert.ok(disputas); await espera(() => c.every((x) => x.e.fase === "copa"), "copa");
const todas = c[0].e.jugadores.flatMap((j) => j.plantel.map((p) => p.id)); assert.equal(new Set(todas).size, 40);
for (const j of c[0].e.jugadores) { assert.equal(j.plantel.filter((p) => p.arquero).length, 1); assert.equal(new Set(j.plantel.map((p) => p.nombre)).size, 5); }
console.log("✓ draft: disputa atómica, reconexión, 40 cartas únicas, planteles válidos");

await espera(() => c[2].huboVivo, "primer gol", 30000);
c[2].ws.close(); await dormir(1500); c[2].goles.clear(); await c[2].abrir();
assert.deepEqual(c[2].e.partidos.map((p) => p.eqs), c[1].e.partidos.map((p) => p.eqs));
await espera(() => c.every((x) => x.e.fase === "campeon"), "campeón", 120000);
for (const x of c) assert.deepEqual({ ...x.e, yo: 0, ahora: 0 }, { ...c[0].e, yo: 0, ahora: 0 }, "todos ven lo mismo");
let desf = 0, atr = 0;
for (const [k, g] of c[0].goles) for (const x of c) if (x !== c[2]) { const o = x.goles.get(k); assert.equal(o.nombre, g.nombre); desf = Math.max(desf, Math.abs(o.visto - g.visto)); atr = Math.max(atr, o.atraso); }
for (const p of c[0].e.partidos) assert.ok(p.finT <= 19700);
console.log(`✓ copa: 7 partidos, ${c[0].goles.size} goles idénticos en todos (desfase máx. ${desf} ms, atraso máx. del servidor ${atr} ms), reconexión en vivo`);
c[0].di({ t: "revancha" }); await espera(() => c.every((x) => x.e.fase === "sala"), "revancha");
c[0].di({ t: "salir" }); await espera(() => c[1].e.jugadores.length === 7, "salida"); assert.equal(c[1].e.anfitrion, c[1].e.yo);
console.log("✓ revancha y traspaso de anfitrión"); process.exit(0);
