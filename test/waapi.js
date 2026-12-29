// WhatsApp API oficial: se prueba contra Meta ANTES de guardar, el token queda cifrado y nunca vuelve completo.
const assert = require('assert');
process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x'; process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
delete process.env.WA_API_TOKEN;
const TOKEN = 'EAAG' + 'x'.repeat(60);
let respuesta = { status: 200, json: { id: '109876543210', display_phone_number: '+57 300 123 4567', verified_name: 'Mil Store', quality_rating: 'GREEN' } };
const llamadas = [];
global.fetch = async (url, opts = {}) => {
  llamadas.push({ url: String(url), auth: (opts.headers || {}).Authorization });
  if (!String(url).startsWith('https://graph.facebook.com/')) throw new Error('llamada inesperada: ' + url);
  return { ok: respuesta.status === 200, status: respuesta.status, json: async () => respuesta.json };
};
const store = require('../lib/store');
const waapi = require('../lib/waapi');
const panel = require('../api/panel');
async function llamar(h, req) {
  let status = 200, body; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { body = o; return res; }, end(b) { body = b; return res; } };
  await h(req, res); return { status, body };
}
(async () => {
  assert.strictEqual((await waapi.leer()).conectado, false);
  await assert.rejects(waapi.conectar({ token: '', phone_id: '109876543210' }), /Pega el token/);
  await assert.rejects(waapi.conectar({ token: 'corto', phone_id: '109876543210' }), /no parece completo/);
  await assert.rejects(waapi.conectar({ token: TOKEN, phone_id: '12' }), /Identificador del número/);
  assert.strictEqual(llamadas.length, 0, 'datos mal escritos ni siquiera llegan a Meta');
  // Meta rechaza el token: no se guarda nada
  respuesta = { status: 401, json: { error: { code: 190, message: 'Invalid OAuth access token' } } };
  await assert.rejects(waapi.conectar({ token: TOKEN, phone_id: '109876543210' }), /no es válido o ya venció/);
  assert.strictEqual((await waapi.leer()).conectado, false, 'si Meta lo rechaza, no queda guardado');
  // bien
  respuesta = { status: 200, json: { id: '109876543210', display_phone_number: '+57 300 123 4567', verified_name: 'Mil Store', quality_rating: 'GREEN' } };
  const r = await waapi.conectar({ token: TOKEN, phone_id: ' 1098-7654-3210 ', waba_id: '555666777888' });
  assert.strictEqual(r.conectado, true); assert.strictEqual(r.numero, '+57 300 123 4567'); assert.strictEqual(r.nombre, 'Mil Store'); assert.strictEqual(r.phone_id, '109876543210'); assert.strictEqual(r.token_fin, '…' + TOKEN.slice(-4));
  assert.strictEqual(llamadas.at(-1).auth, 'Bearer ' + TOKEN);
  assert(!JSON.stringify(r).includes(TOKEN), 'el token completo jamas vuelve');
  const guardado = JSON.stringify(await store.get('config:wa_api'));
  assert(!guardado.includes(TOKEN) && guardado.includes('enc1:'), 'en la base queda cifrado');
  // reconectar sin repetir el token (cambia solo el nombre/numero) usa el guardado
  const r2 = await waapi.conectar({ phone_id: '109876543210' });
  assert.strictEqual(r2.conectado, true);
  // panel: solo administrador
  let x = await llamar(panel, { method: 'POST', headers: {}, body: { accion: 'wa_api_estado' } });
  assert.strictEqual(x.status, 401);
  const tk = (await llamar(panel, { method: 'POST', headers: {}, body: { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' } })).body.token;
  const H = { authorization: 'Bearer ' + tk };
  x = await llamar(panel, { method: 'POST', headers: H, body: { accion: 'wa_api_estado' } });
  assert.strictEqual(x.body.conectado, true); assert(!JSON.stringify(x.body).includes(TOKEN));
  x = await llamar(panel, { method: 'POST', headers: H, body: { accion: 'wa_api_desconectar' } });
  assert.strictEqual(x.body.conectado, false);
  respuesta = { status: 404, json: { error: { code: 100, message: 'Unsupported get request' } } };
  x = await llamar(panel, { method: 'POST', headers: H, body: { accion: 'wa_api_conectar', token: TOKEN, phone_id: '999999999999' } });
  assert.strictEqual(x.status, 400); assert(/no encuentra/.test(x.body.error), x.body.error);
  // token puesto en Vercel: manda ese y no se puede cambiar desde el panel
  process.env.WA_API_TOKEN = TOKEN;
  await assert.rejects(waapi.conectar({ token: TOKEN, phone_id: '109876543210' }), /Vercel/);
  delete process.env.WA_API_TOKEN;
  console.log('waapi OK');
})().catch((e) => { console.error(e); process.exit(1); });
