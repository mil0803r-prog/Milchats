// La llamada de entrada del panel no debe pedir las lecturas una detras de otra: con la base de datos lejos (Vercel en EE.UU., Supabase en Sao Paulo)
// cada espera en fila cuesta ~140 ms. Antes eran ~20 esperas (2,9 s); ahora las independientes salen juntas.
process.env.SESSION_SECRET = 'secreto-de-prueba-123456'; process.env.DASHBOARD_PASSWORD = 'clave-del-dueno-123'; process.env.BOT_SIN_ESPERA = '1';
const assert = require('assert'), MS = 100;
const store = require('../lib/store');
let calls = 0;
for (const k of ['get', 'getMany', 'lista', 'set', 'push', 'borrar', 'primeraVez', 'listaPor']) {
  const f = store[k]; if (typeof f !== 'function') continue;
  store[k] = async (...a) => { calls++; await new Promise((r) => setTimeout(r, MS)); return f.apply(store, a); };
}
const auth = require('../lib/auth'), h = require('../api/panel.js');
(async () => {
  const l = await auth.login('admin', 'clave-del-dueno-123'); calls = 0;
  const req = { method: 'GET', headers: { authorization: 'Bearer ' + l.token, host: 'x.test', 'x-forwarded-proto': 'https' }, query: {}, url: '/api/panel', socket: {} };
  let out; const res = { status(c) { this.c = c; return this; }, json(o) { out = o; return this; }, setHeader(k, v) { this.h = { ...(this.h || {}), [k]: v }; }, end() {} };
  const t = Date.now(); await h(req, res); const dt = Date.now() - t;
  assert.strictEqual(res.c, 200, 'responde bien');
  assert(/total;dur=\d+/.test((res.h || {})['Server-Timing'] || ''), 'informa cuanto tardo cada etapa (Server-Timing)');
  assert(out && out.comentarios && out.mensajes && out.flujos && out.paginas && out.perfiles && out.anuncios !== undefined && out.igIds && out.recordatorios && out.productos && out.anunciosIA, 'trae todo lo del panel');
  assert(dt < 14 * MS, `la entrada tardo ${dt} ms con ${calls} consultas: hay demasiadas esperas en fila (tope ${14 * MS} ms)`);
  console.log(`panel rapido OK (${dt} ms, ${calls} consultas)`); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
