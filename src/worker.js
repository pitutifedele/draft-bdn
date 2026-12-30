import { DurableObject } from "cloudflare:workers";
import { CARTAS } from "./cartas.gen.js";
import { crearJuego, MINIMO, MS_ANFITRION } from "./juego.js";

const LETRAS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sin 0/O ni 1/I/L
const VIDA = 3 * 60 * 60 * 1000; // una sala sin actividad se borra a las 3 horas

const azar = () => { const v = crypto.getRandomValues(new Uint32Array(2)); return ((v[0] >>> 5) * 67108864 + (v[1] >>> 6)) / 9007199254740992; };
const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const json = (x, status = 200) => Response.json(x, { status, headers: { "cache-control": "no-store" } });
const codigoNuevo = () => Array.from({ length: 6 }, () => LETRAS[Math.floor(azar() * LETRAS.length)]).join("");

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const m = url.pathname.match(/^\/api\/salas(?:\/([A-Z2-9]{6})(?:\/(unirse|ws))?)?$/);
    if (!m) return json({ error: "No existe." }, 404);
    const [, codigo, accion] = m;
    const origen = req.headers.get("origin");
    if (origen && origen !== url.origin) return json({ error: "Origen no permitido." }, 403);

    if (accion === "ws") {
      if (req.headers.get("upgrade") !== "websocket") return json({ error: "Se esperaba un WebSocket." }, 426);
      return env.SALAS.get(env.SALAS.idFromName(codigo)).fetch(req);
    }
    if (codigo && !accion && req.method === "GET") return json(await env.SALAS.get(env.SALAS.idFromName(codigo)).resumen());
    if (req.method !== "POST" || (codigo && !accion)) return json({ error: "Método no permitido." }, 405);

    let apodo;
    try { const txt = await req.text(); if (txt.length > 500) throw 0; apodo = JSON.parse(txt).apodo; } catch { return json({ error: "Pedido inválido." }, 400); }
    if (codigo) { const r = await env.SALAS.get(env.SALAS.idFromName(codigo)).unirse(apodo); return json(r, r.error ? 409 : 200); }
    for (let i = 0; i < 5; i++) {
      const c = codigoNuevo();
      const r = await env.SALAS.get(env.SALAS.idFromName(c)).crear(c, apodo);
      if (!r.existe) return json(r, r.error ? 400 : 200);
    }
    return json({ error: "No se pudo crear la sala. Probá de nuevo." }, 503);
  },
};

// Una instancia por sala. Es la única autoridad: estado, reloj, reparto y partidos.
export class Sala extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.j = crearJuego(CARTAS, azar);
    this.e = null;
    ctx.blockConcurrencyWhile(async () => { this.e = (await ctx.storage.get("estado")) ?? null; });
  }

  crear(codigo, apodo) {
    if (this.e) return { existe: true };
    this.e = this.j.nuevo(codigo);
    const r = this.sumar(apodo);
    if (r.error) this.e = null;
    return r;
  }
  unirse(apodo) {
    if (!this.e) return { error: "No encontramos esa sala. Revisá el código." };
    return this.sumar(apodo);
  }
  resumen() {
    if (!this.e) return { existe: false };
    return { existe: true, abierta: this.e.fase === "sala", ocupados: this.e.jugadores.length };
  }
  sumar(apodo) {
    const id = hex(4), token = hex(24);
    const error = this.j.entrar(this.e, id, token, apodo);
    if (error) return { error };
    this.publicar();
    return { codigo: this.e.codigo, token };
  }

  fetch() {
    const [cliente, servidor] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(servidor); // API de hibernación: sin costo mientras está quieto
    return new Response(null, { status: 101, webSocket: cliente });
  }

  conectados(menos) {
    const s = new Set();
    for (const ws of this.ctx.getWebSockets()) if (ws !== menos && ws.readyState === 1) { const a = ws.deserializeAttachment(); if (a) s.add(a.id); }
    return s;
  }
  mandar(ws, x) { try { ws.send(JSON.stringify(x)); } catch {} }

  // Guarda, programa el próximo aviso y le manda a cada celular solo su propia vista.
  publicar({ guardar = true, menos } = {}) {
    const ahora = Date.now();
    if (guardar) this.ctx.storage.put("estado", this.e);
    this.programar(ahora);
    const con = this.conectados(menos);
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (ws === menos || !a) continue;
      if (this.j.jugador(this.e, a.id)) this.mandar(ws, this.j.vista(this.e, a.id, ahora, con));
      else { this.mandar(ws, { t: "afuera", msg: "Ya no estás en esta sala." }); ws.close(4001, "afuera"); }
    }
  }
  programar(ahora) {
    const px = [this.j.proximo(this.e, ahora), this.e.anfitrionAusente || null].filter((x) => x !== null);
    this.ctx.storage.setAlarm(px.length ? Math.min(...px) : ahora + VIDA);
  }

  async alarm() {
    if (!this.e) return;
    const ahora = Date.now();
    if (["sala", "campeon"].includes(this.e.fase) && !this.e.anfitrionAusente) {
      if (this.conectados().size) return this.ctx.storage.setAlarm(ahora + VIDA);
      this.e = null;
      return this.ctx.storage.deleteAll();
    }
    let cambio = this.j.avanzar(this.e, ahora);
    if (this.e.anfitrionAusente && ahora >= this.e.anfitrionAusente) { this.relevarAnfitrion(); cambio = true; }
    else if (cambio) this.controlarAnfitrion();
    this.publicar({ guardar: cambio });
  }

  // Fuera del juego en sí, un anfitrión desconectado tiene 45 s para volver.
  controlarAnfitrion(menos) {
    const quieta = ["sala", "campeon"].includes(this.e.fase);
    if (!quieta || this.conectados(menos).has(this.e.anfitrion)) this.e.anfitrionAusente = 0;
    else this.e.anfitrionAusente ||= Date.now() + MS_ANFITRION;
  }
  // Si el anfitrión se fue en la sala o al final, otro conectado puede seguir.
  relevarAnfitrion() {
    const con = this.conectados();
    this.e.anfitrionAusente = 0;
    if (con.has(this.e.anfitrion)) return;
    const otro = this.e.jugadores.find((j) => con.has(j.id));
    if (otro) this.e.anfitrion = otro.id;
  }

  webSocketMessage(ws, dato) {
    if (typeof dato !== "string" || dato.length > 500) return ws.close(1009, "mensaje inválido");
    let m; try { m = JSON.parse(dato); } catch { return; }
    if (!m || typeof m !== "object") return;
    if (m.t === "ping") return this.mandar(ws, { t: "pong", c: m.c, s: Date.now() });

    if (m.t === "hola") {
      const j = typeof m.token === "string" && this.e?.jugadores.find((x) => x.token === m.token);
      if (!j) { this.mandar(ws, { t: "afuera", msg: "La sala ya no existe o tu lugar se liberó." }); return ws.close(4001, "afuera"); }
      ws.serializeAttachment({ id: j.id });
      this.j.avanzar(this.e, Date.now());
      this.controlarAnfitrion();
      return this.publicar();
    }

    // La identidad sale del token validado en "hola", nunca del mensaje.
    const yo = ws.deserializeAttachment()?.id;
    if (!yo || !this.e || !this.j.jugador(this.e, yo)) return;
    const ahora = Date.now();
    let cambio = this.j.avanzar(this.e, ahora);
    let error = null;
    if (m.t === "elegir") error = this.j.elegir(this.e, yo, m.ronda, m.carta, ahora);
    else if (m.t === "iniciar") error = this.e.fase === "sala" && this.conectados().size < MINIMO ? "Tiene que haber al menos dos personas conectadas." : this.j.iniciar(this.e, yo, ahora);
    else if (m.t === "revancha") error = this.j.revancha(this.e, yo);
    else if (m.t === "salir" && this.e.fase === "sala") this.j.sacar(this.e, yo);
    else if (m.t === "sacar" && this.e.fase === "sala" && yo === this.e.anfitrion && m.id !== yo) this.j.sacar(this.e, m.id);
    else return;
    if (error) this.mandar(ws, { t: "aviso", msg: error });
    if (!error || cambio) this.publicar();
  }

  webSocketClose(ws, codigo) {
    try { ws.close(codigo === 1005 || codigo === 1006 ? 1000 : codigo); } catch {}
    this.seFue(ws);
  }
  webSocketError(ws) { this.seFue(ws); }
  seFue(ws) {
    const a = ws.deserializeAttachment();
    if (!a || !this.e || !this.j.jugador(this.e, a.id)) return;
    this.controlarAnfitrion(ws);
    this.publicar({ menos: ws });
  }
}
