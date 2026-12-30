# Draft BDN · Copa de Navidad

Juego web multijugador para 2 a 8 celulares: sala privada, draft simultáneo y mundialito.
Siempre juegan ocho equipos: la CPU completa los lugares vacíos.
Funciona con Cloudflare Workers + Durable Objects (una instancia por sala) y archivos estáticos.

## Publicarlo gratis (unos 5 minutos, desde una computadora)

1. Instalá **Node.js 22 o más nuevo** desde https://nodejs.org (versión LTS).
2. Creá una cuenta gratuita en https://dash.cloudflare.com/sign-up y confirmá el mail. Elegí el plan **Free**.
3. Descomprimí este proyecto y abrí una terminal **dentro de la carpeta** `draft-bdn`.
4. Ejecutá, de a una línea:

   ```
   npm ci
   npx wrangler login
   npm run deploy
   ```

   - `wrangler login` abre el navegador: tocá **Allow**.
   - La primera vez, `deploy` puede pedirte un subdominio `workers.dev`: aceptá y elegí un nombre.
5. Al final aparece el link público: `https://draft-bdn.TU-SUBDOMINIO.workers.dev`. Ese es el juego.

El subdominio nuevo puede tardar unos minutos en responder.

**Para probar sin cuenta:** `npx wrangler deploy --temporary` da un link real que dura 60 minutos.
Con el "Claim URL" que muestra lo pasás a tu cuenta; no compartas esa dirección, quien la abre se queda con el proyecto.

Para actualizar el juego después de un cambio: `npm run deploy` otra vez. Hacelo cuando no haya una copa en curso.

## Plan gratuito (consultado el 30/12/2026)

100.000 pedidos y 13.000 GB-s por día para Durable Objects; los archivos estáticos no consumen cuota.
Una copa usa una parte muy chica. Si se pasara el límite, el juego deja de responder hasta las 21:00 de Argentina (00:00 UTC); en el plan Free no se cobra.
Fuente: https://developers.cloudflare.com/durable-objects/platform/pricing/

## Probarlo en la computadora

```
npm run dev                                 # abre http://localhost:8787
npm test                                    # reglas, planteles, tiempos y privacidad
node test/red.mjs http://localhost:8787     # copa completa con ocho conexiones reales
npm run balance                             # estadísticas del simulador
```

`test/red.mjs` también acepta el link público, para comprobar la publicación. Tarda unos 2 minutos.

## Dónde está cada cosa

| Archivo | Qué hace |
|---|---|
| `data/cartas.csv` | Las 54 cartas. Se validan en cada publicación; si algo no cierra, no publica. |
| `src/juego.js` | Reglas: sala, draft, garantía de planteles, cuadro y qué ve cada uno. |
| `src/simulador.js` | Goles y penales. `PARAMS` tiene los valores de balance. |
| `src/worker.js` | Servidor: conexiones, reloj, guardado y seguridad. |
| `public/` | Lo que se ve en el celular. No incluye atributos numéricos. |

## Decisiones

- La **media visible** nunca entra al simulador. Las barras muestran 6 niveles, no el número.
- Los minutos 1 a 90 duran siempre 12,6 s. Los penales entran en el tiempo reservado: ningún partido pasa de 20 s.
- El celular recibe cada gol recién cuando ocurre. Todos dibujan con 300 ms de demora para coincidir.
- Si el anfitrión se desconecta en la sala o al final, a los 45 s toma el lugar otro participante.
- Una sala sin nadie conectado se borra a las 3 horas de la última actividad.
