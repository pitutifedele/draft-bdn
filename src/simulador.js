// Simulador de partidos. Corre SOLO en el servidor y usa los atributos originales,
// nunca la media visible.
export const PARAMS = {
  pesoRendimiento: 0.7,
  pesoAzar: 0.3,
  resistenciaCampo: 0.7,
  resistenciaArco: 0.3,
  golesBase: 1.5, // goles esperados de un equipo cuando ataque y resistencia se equiparan
  sensibilidad: 0.54, // cuánto mueve la diferencia de nivel
  tope: 2.2, // la ventaja de nivel se satura: ningún favorito es invencible
  maxGoles: 8,
};

// Tiempos reales de un partido, en ms desde el pitazo inicial.
export const TIEMPOS = {
  reloj: 12600, // minuto 1 al 90 (siempre a la misma velocidad: no delata un empate)
  final90: 13400, // pitazo final, o arranque de los penales
  penal: 400, // un remate cada 400 ms
  maxPenales: 14,
  cierre: 400,
};

const prom = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const varianza = (v) => { const m = prom(v); return prom(v.map((x) => (x - m) ** 2)); };

// Escala tomada de la propia base, para que 70/30 valga con cualquier rango de atributos.
export function escala(cartas) {
  const campo = cartas.filter((c) => !c.arquero), arcos = cartas.filter((c) => c.arquero);
  const { resistenciaCampo: rc, resistenciaArco: ra } = PARAMS;
  const at = campo.map((c) => c.ataque), de = campo.map((c) => c.defensa), ar = arcos.map((c) => c.arco);
  return {
    centro: prom(at) - (rc * prom(de) + ra * prom(ar)),
    desvio: Math.sqrt(varianza(at) / 4 + (rc ** 2 * varianza(de)) / 4 + ra ** 2 * varianza(ar)) || 1,
  };
}

export function fuerza(plantel) {
  const campo = plantel.filter((c) => !c.arquero), arq = plantel.find((c) => c.arquero);
  return {
    ataque: prom(campo.map((c) => c.ataque)),
    resistencia: PARAMS.resistenciaCampo * prom(campo.map((c) => c.defensa)) + PARAMS.resistenciaArco * arq.arco,
  };
}

const normal = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

export function golesEsperados(ataque, resistencia, esc, ruido = 0) {
  const p = PARAMS;
  const z = p.tope * Math.tanh((ataque - resistencia - esc.centro) / esc.desvio / p.tope);
  return p.golesBase * Math.exp(p.sensibilidad * (p.pesoRendimiento * z + p.pesoAzar * ruido));
}

function poisson(l, r) {
  const L = Math.exp(-l); let k = 0, p = 1;
  do { k++; p *= r(); } while (p > L);
  return Math.min(k - 1, PARAMS.maxGoles);
}

function goleador(campo, r) {
  const pesos = campo.map((c) => c.ataque ** 3);
  let x = r() * pesos.reduce((a, b) => a + b, 0);
  for (let i = 0; i < campo.length; i++) if ((x -= pesos[i]) < 0) return campo[i];
  return campo[campo.length - 1];
}

function penales(planteles, esc, r) {
  const f = planteles.map(fuerza);
  const arco = planteles.map((p) => p.find((c) => c.arquero));
  // Patean los cuatro de campo (mejor ataque primero) y después el arquero.
  const orden = planteles.map((p) => [...p.filter((c) => !c.arquero).sort((a, b) => b.ataque - a.ataque), p.find((c) => c.arquero)]);
  const prob = [0, 1].map((e) => {
    const z = (f[e].ataque - f[1 - e].resistencia - esc.centro) / esc.desvio;
    return Math.min(0.86, Math.max(0.62, 0.75 + 0.03 * z));
  });
  const primero = r() < 0.5 ? 0 : 1;
  const tiros = [], goles = [0, 0], pateados = [0, 0];
  const patear = (e, gol) => {
    tiros.push({ eq: e, carta: orden[e][pateados[e] % 5].id, gol });
    pateados[e]++; if (gol) goles[e]++;
  };
  const definido = () => [0, 1].some((e) => goles[e] > goles[1 - e] + (5 - pateados[1 - e]));
  for (let i = 0; i < 10 && !definido(); i++) { const e = (primero + i) % 2; patear(e, r() < prob[e]); }
  // Muerte súbita; en el último par permitido se sortea quién convierte, así siempre hay ganador.
  while (goles[0] === goles[1]) {
    const o = primero, u = 1 - primero;
    if (tiros.length + 2 >= TIEMPOS.maxPenales) { const g = r() < 0.5; patear(o, g); patear(u, !g); }
    else { patear(o, r() < prob[o]); patear(u, r() < prob[u]); }
  }
  return { tiros, goles };
}

// Línea temporal única y completa de un partido. `t` = ms desde el inicio.
export function simular(plantelA, plantelB, esc, r) {
  const planteles = [plantelA, plantelB];
  const f = planteles.map(fuerza);
  const libres = Array.from({ length: 90 }, (_, i) => i + 1);
  const goles = [];
  for (const e of [0, 1]) {
    const n = poisson(golesEsperados(f[e].ataque, f[1 - e].resistencia, esc, normal(r)), r);
    const campo = planteles[e].filter((c) => !c.arquero);
    for (let i = 0; i < n; i++) {
      const min = libres.splice(Math.floor(r() * libres.length), 1)[0];
      goles.push({ min, eq: e, carta: goleador(campo, r).id, t: Math.round(((min - 0.5) / 90) * TIEMPOS.reloj) });
    }
  }
  goles.sort((a, b) => a.min - b.min);
  const marcador = [0, 1].map((e) => goles.filter((g) => g.eq === e).length);
  if (marcador[0] !== marcador[1])
    return { goles, marcador, penales: null, ganador: marcador[0] > marcador[1] ? 0 : 1, fin: TIEMPOS.final90 };
  const p = penales(planteles, esc, r);
  p.tiros.forEach((x, i) => (x.t = TIEMPOS.final90 + TIEMPOS.penal * (i + 1)));
  return { goles, marcador, penales: p, ganador: p.goles[0] > p.goles[1] ? 0 : 1, fin: p.tiros.at(-1).t + TIEMPOS.cierre };
}
