// La tarjeta "Velocidad" mide desde el servidor real cuanto tarda la base de datos. Solo para administradores.
process.env.SESSION_SECRET = 'secreto-de-prueba-123456'; process.env.DASHBOARD_PASSWORD = 'clave-del-dueno-123'; process.env.BOT_SIN_ESPERA = '1';
const assert = require('assert'), auth = require('../lib/auth'), h = require('../api/panel.js');
const llamar = async (token, body) => { let out; const res = { status(c) { this.c = c; return this; }, json(o) { out = o; return this; }, setHeader() {}, end() {} };
  await h({ method: 'POST', headers: { authorization: 'Bearer ' + token, host: 'x.test', 'x-forwarded-proto': 'https', 'content-type': 'application/json' }, query: {}, url: '/api/panel', socket: {}, body }, res); return { c: res.c, out }; };
(async () => {
  const l = await auth.login('admin', 'clave-del-dueno-123');
  const r = await llamar(l.token, { accion: 'velocidad' });
  assert.strictEqual(r.c, 200, JSON.stringify(r.out)); assert(r.out.ok && typeof r.out.ms === 'number' && r.out.min <= r.out.max && typeof r.out.almacen === 'string' && typeof r.out.diez_juntas === 'number', 'devuelve los tiempos');
  await auth.agregar({ nombre: 'Agente', usuario: 'agente1', password: 'clave-agente-123', rol: 'agente' });
  const la = await auth.login('agente1', 'clave-agente-123');
  const r2 = await llamar(la.token, { accion: 'velocidad' });
  assert.strictEqual(r2.c, 403, 'un agente no puede medir');
  console.log('velocidad OK (' + r.out.ms + ' ms)'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
