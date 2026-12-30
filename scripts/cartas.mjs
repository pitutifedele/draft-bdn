// Lee data/cartas.csv, lo valida contra la base aprobada (35 jugadores, 54 cartas)
// y genera src/cartas.gen.js. Ese archivo solo lo usa el servidor: nunca va a public/.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const raiz = new URL("..", import.meta.url);
const ruta = process.env.CARTAS || fileURLToPath(new URL("data/cartas.csv", raiz));
const esPrueba = Boolean(process.env.CARTAS);

function fallar(msgs) {
  console.error("\n✗ No se puede continuar: problema con " + ruta);
  for (const m of [].concat(msgs)) console.error("  - " + m);
  console.error("");
  process.exit(1);
}

if (!existsSync(ruta)) fallar("Falta el archivo. Guardá ahí el CSV con las 54 cartas, separado por punto y coma.");

const simple = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const lineas = readFileSync(ruta, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
const enc = lineas[0].split(";").map(simple);
const col = (...alias) => enc.findIndex((h) => alias.some((a) => h === a || h.startsWith(a + " ") || h.startsWith(a + "_")));
const idx = {
  nombre: col("jugador", "nombre"),
  anio: col("ano", "anio", "version", "temporada"),
  tipo: col("tipo", "posicion", "perfil", "puesto", "rol"),
  media: col("media", "ovr", "general"),
  ataque: col("ataque", "ata", "atq"),
  defensa: col("defensa", "def"),
  arco: col("arco", "arq", "arquero"),
};
const faltan = Object.entries(idx).filter(([k, i]) => i < 0 && k !== "tipo").map(([k]) => k);
if (faltan.length) fallar(`No encuentro estas columnas en el encabezado: ${faltan.join(", ")}. Encabezado leído: ${lineas[0]}`);

const errores = [];
const num = (s) => { const t = (s ?? "").trim().replace(",", "."); return t === "" || /^[-–—]$/.test(t) ? null : Number(t); };
const cartas = lineas.slice(1).map((l, i) => {
  const c = l.split(";");
  const f = `fila ${i + 2}`;
  const nombre = (c[idx.nombre] ?? "").trim().replace(/\s+/g, " ");
  const anio = (c[idx.anio] ?? "").trim();
  const media = num(c[idx.media]), ataque = num(c[idx.ataque]), defensa = num(c[idx.defensa]), arco = num(c[idx.arco]);
  const tipoTxt = idx.tipo >= 0 ? simple(c[idx.tipo] ?? "") : "";
  const arquero = tipoTxt ? /^(arq|gk|portero)/.test(tipoTxt) : arco > 0 && !ataque && !defensa;
  if (!nombre || !anio) errores.push(`${f}: falta nombre o año`);
  if (!Number.isInteger(media)) errores.push(`${f} (${nombre}): la media visible tiene que ser entera`);
  if (arquero ? !(arco > 0) : !(ataque > 0 && defensa > 0)) errores.push(`${f} (${nombre} ${anio}): faltan atributos`);
  return arquero
    ? { nombre, anio, arquero, media, arco }
    : { nombre, anio, arquero, media, ataque, defensa };
});
// Mismo jugador y año solo puede repetirse si una versión es de campo y otra de arco.
const vistas = new Set();
for (const c of cartas) {
  const k = `${c.nombre}|${c.anio}|${c.arquero}`;
  if (vistas.has(k)) errores.push(`Carta repetida: ${c.nombre} ${c.anio}`);
  vistas.add(k);
}
const campo = cartas.filter((c) => !c.arquero), arcos = cartas.filter((c) => c.arquero);
const personas = new Set(cartas.map((c) => c.nombre));
const espera = (q, n, v) => n === v || errores.push(`${q}: esperaba ${v}, hay ${n}`);
espera("Cartas en total", cartas.length, 54);
espera("Cartas de campo", campo.length, 45);
espera("Cartas de arquero", arcos.length, 9);
espera("Jugadores distintos", personas.size, 35);
if (!esPrueba) for (const n of ["casas", "chula"])
  espera(`Versiones de arquero de ${n}`, arcos.filter((c) => simple(c.nombre).split(" ").includes(n)).length, 2);
if (errores.length) fallar(errores);

const barra = (v, vs) => { const a = Math.min(...vs), b = Math.max(...vs); return a === b ? 3 : 1 + Math.round((5 * (v - a)) / (b - a)); };
const at = campo.map((c) => c.ataque), de = campo.map((c) => c.defensa);
cartas.forEach((c, i) => { c.id = i; if (!c.arquero) c.barras = [barra(c.ataque, at), barra(c.defensa, de)]; });

writeFileSync(new URL("src/cartas.gen.js", raiz),
  `// Generado por scripts/cartas.mjs. No editar: cambiá data/cartas.csv.\nexport const CARTAS = ${JSON.stringify(cartas, null, 1)};\n`);
console.log(`✓ ${cartas.length} cartas (${campo.length} de campo, ${arcos.length} de arquero), ${personas.size} jugadores${esPrueba ? " — DATOS DE PRUEBA" : ""}`);
