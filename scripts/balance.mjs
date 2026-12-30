// Balance del simulador con las cartas cargadas. Uso: npm run balance
import { existsSync } from "node:fs";
if (!existsSync(new URL("../src/cartas.gen.js", import.meta.url))) { console.error("Primero corré: npm run cartas"); process.exit(1); }
const { CARTAS } = await import("../src/cartas.gen.js");
const { simular, escala, fuerza } = await import("../src/simulador.js");
const { crearJuego } = await import("../src/juego.js");
const r = Math.random, esc = escala(CARTAS), N = 20000;
const campo = CARTAS.filter((c) => !c.arquero), arcos = CARTAS.filter((c) => c.arquero);
const top = (f) => { const v = []; for (const c of [...campo].sort((a, b) => f(b) - f(a))) if (v.length < 4 && !v.some((x) => x.nombre === c.nombre)) v.push(c); return v; };
const arq = [...arcos].sort((a, b) => a.arco - b.arco), medio = arq[4];
const T = {
  medio: [...top((c) => -Math.abs(c.ataque + c.defensa - 2 * (campo.reduce((a, x) => a + x.ataque + x.defensa, 0) / 90))), medio],
  mejor: [...top((c) => c.ataque + c.defensa), arq.at(-1)], peor: [...top((c) => -c.ataque - c.defensa), arq[0]],
  atacante: [...top((c) => c.ataque - c.defensa), medio], defensivo: [...top((c) => c.defensa - c.ataque), medio],
};
function serie(n, a, b) {
  let g = [0, 0], w = 0, e = 0; const m = {};
  for (let i = 0; i < N; i++) { const l = simular(a, b, esc, r); g[0] += l.marcador[0]; g[1] += l.marcador[1]; w += l.ganador === 0; e += !!l.penales; const k = l.marcador.join("-"); m[k] = (m[k] ?? 0) + 1; }
  const top = Object.entries(m).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([k, v]) => `${k} ${((100 * v) / N).toFixed(0)}%`).join(", ");
  console.log(`${n.padEnd(24)} goles ${(g[0] / N).toFixed(2)}-${(g[1] / N).toFixed(2)}  avanza el 1º ${((100 * w) / N).toFixed(1)}%  penales ${((100 * e) / N).toFixed(1)}%  | ${top}`);
}
serie("iguales", T.medio, T.medio); serie("mejor vs peor", T.mejor, T.peor); serie("mejor vs medio", T.mejor, T.medio);
serie("atacante vs medio", T.atacante, T.medio); serie("defensivo vs medio", T.defensivo, T.medio);
serie("atacante vs defensivo", T.atacante, T.defensivo); serie("atacante vs atacante", T.atacante, T.atacante); serie("defensivo vs defensivo", T.defensivo, T.defensivo);
// Planteles reales de drafts al azar
let fav = 0, tot = 0, gol = 0, pen = 0, max = 0; const camp = Array(8).fill(0);
for (let k = 0; k < 1500; k++) {
  const j = crearJuego(CARTAS, r), e = j.nuevo("B"); for (let i = 0; i < 8; i++) j.entrar(e, "p" + i, "", "Eq " + i); j.iniciar(e, "p0", 0);
  while (e.fase === "draft") j.avanzar(e, e.limite); while (e.fase === "copa") j.avanzar(e, e.torneo.fin);
  const niv = (id) => { const f = fuerza(j.jugador(e, id).plantel.map((x) => j.porId.get(x))); return f.ataque + f.resistencia; };
  for (const p of e.torneo.partidos) { const l = p.linea; tot++; fav += niv(p.eqs[l.ganador]) >= niv(p.eqs[1 - l.ganador]); const s = l.marcador[0] + l.marcador[1]; gol += s; max = Math.max(max, ...l.marcador); pen += !!l.penales; }
  camp[e.jugadores.map((x) => x.id).sort((a, b) => niv(b) - niv(a)).indexOf(e.campeon)]++;
}
console.log(`\nEn 1500 copas: ${(gol / tot).toFixed(2)} goles por partido, máximo de un equipo ${max}, penales ${((100 * pen) / tot).toFixed(1)}%, avanza el de mejor plantel ${((100 * fav) / tot).toFixed(1)}%`);
console.log("Campeón según ranking de plantel (1º a 8º): " + camp.map((x) => ((100 * x) / 1500).toFixed(0) + "%").join("  "));
