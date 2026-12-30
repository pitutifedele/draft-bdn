// Copa con solo dos personas conectadas: node test/dos.mjs http://localhost:8787
import WebSocket from "ws";
import assert from "node:assert/strict";
const base = process.argv[2] ?? "http://localhost:8787";
const post = async (p, apodo) => (await fetch(base + p, { method: "POST", body: JSON.stringify({ apodo }) })).json();
const espera = async (f, que, ms = 90000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error("tiempo agotado: " + que); await new Promise((r) => setTimeout(r, 20)); } };
const abrir = (token, cod) => new Promise((ok) => {
  const c = { avisos: [], ws: new WebSocket(`${base.replace("http", "ws")}/api/salas/${cod}/ws`), di: (x) => c.ws.send(JSON.stringify(x)) };
  c.ws.on("open", () => c.di({ t: "hola", token }));
  c.ws.on("message", (d) => { const m = JSON.parse(d); if (m.t === "estado") { c.e = m; ok(c); } else c.avisos.push(m); });
});
const a = await post("/api/salas", "Uno"), A = await abrir(a.token, a.codigo);
A.di({ t: "iniciar" }); await espera(() => A.avisos.length, "rechazo con una persona"); assert.equal(A.e.fase, "sala");
const b = await post(`/api/salas/${a.codigo}/unirse`, "Dos");
A.di({ t: "iniciar" }); await espera(() => A.avisos.length === 2, "rechazo: el segundo no está conectado");
const B = await abrir(b.token, a.codigo), t0 = Date.now();
A.di({ t: "iniciar" }); await espera(() => B.e.fase === "draft", "inicio");
assert.equal(A.e.jugadores.filter((j) => j.cpu).length, 6);
for (let r = 1; r <= 5; r++) for (const c of [A, B]) {
  await espera(() => c.e.ronda === r, "ronda " + r);
  while (c.e.fase === "draft" && c.e.ronda === r && !c.e.jugadores.find((j) => j.id === c.e.yo).eligio) { c.di({ t: "elegir", ronda: r, carta: c.e.mano.find((s) => !s.tomada).id }); await new Promise((q) => setTimeout(q, 60)); }
}
await espera(() => A.e.fase === "copa", "copa"); assert.ok(Date.now() - t0 < 8000, "la CPU no demora las rondas");
await espera(() => A.e.fase === "campeon" && B.e.fase === "campeon", "campeón"); assert.equal(A.e.campeon, B.e.campeon);
A.di({ t: "revancha" }); await espera(() => B.e.fase === "sala", "revancha"); assert.equal(B.e.jugadores.length, 2);
console.log("✓ copa completa con dos personas y seis equipos de la CPU"); process.exit(0);
