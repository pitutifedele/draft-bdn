// Genera test/cartas-prueba.csv: nombres y atributos INVENTADOS, solo para los tests.
import { writeFileSync } from "node:fs";
let s = 7; const r = () => ((s = (s * 48271) % 2147483647) / 2147483647);
const f = ["Nombre;Año;Tipo;Media;Ataque;Defensa;Arco"];
// 28 jugadores de campo, 45 cartas: 17 con dos años. 7 arqueros, 9 cartas.
for (let i = 1; i <= 28; i++) for (let v = 0; v < (i <= 17 ? 2 : 1); v++) {
  const base = 58 + r() * 24, sesgo = (r() - 0.5) * 36;
  const a = Math.round(Math.min(96, Math.max(30, base + sesgo))), d = Math.round(Math.min(96, Math.max(30, base - sesgo)));
  f.push(`Prueba ${String(i).padStart(2, "0")};${2018 + v * 3};Campo;${Math.round((a + d) / 2)};${a};${d};`);
}
for (let i = 1; i <= 7; i++) for (let v = 0; v < (i <= 2 ? 2 : 1); v++) {
  const g = Math.round(62 + r() * 28); f.push(`Arquero ${i};${2019 + v * 3};Arquero;${g};;;${g}`);
}
writeFileSync(new URL("cartas-prueba.csv", import.meta.url), f.join("\n") + "\n");
