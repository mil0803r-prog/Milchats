// Plantillas aprobadas de WhatsApp: se leen, se completan sus datos y se envian al cliente (la unica forma de escribirle pasadas las 24 horas).
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123'; process.env.WA_API_TOKEN = 'T'.repeat(40); process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'tokpage';
const store = require('../lib/store');
const panel = require('../api/panel');
const llamadas = [];
const ok = (j) => ({ ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j) });
global.fetch = async (url, opt = {}) => {
  url = String(url); const cuerpo = opt.body && typeof opt.body === 'string' ? JSON.parse(opt.body) : null; llamadas.push({ url, opt, cuerpo });
  if (/\/W1\/message_templates/.test(url)) return ok({ data: [
    { name: 'seguimiento', status: 'APPROVED', language: 'es', category: 'UTILITY', components: [{ type: 'BODY', text: 'Hola {{1}}, tu pedido {{2}} sigue en camino.' }] },
    { name: 'saludo', status: 'APPROVED', language: 'es', components: [{ type: 'BODY', text: 'Hola, gracias por escribirnos.' }] },
    { name: 'promo_foto', status: 'APPROVED', language: 'es', components: [{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'Mira esto' }] },
    { name: 'pendiente', status: 'PENDING', language: 'es', components: [{ type: 'BODY', text: 'x' }] }] });
  if (/\/PH1\/messages/.test(url)) return ok({ messages: [{ id: 'wamid.T' }] });
  return ok({});
};
async function call(body, token) {
  const req = { method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body };
  let status = 200, data; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel(req, res); return { status, data };
}
(async () => {
  await store.set('config:wa_api', { numeros: [{ phone_id: 'PH1', numero: '+51 900 000 000' }], waba_id: 'W1' }, 0);
  const tk = (await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  const l = (await call({ accion: 'wa_plantillas' }, tk)).data.plantillas;
  assert.deepStrictEqual(l.map((x) => x.name), ['seguimiento', 'saludo', 'promo_foto'], 'solo las aprobadas');
  assert.strictEqual(l[0].vars, 2); assert.strictEqual(l[1].vars, 0);
  assert.strictEqual(l[2].soportada, false, 'la de foto aun no se puede enviar');
  assert.strictEqual((await call({ accion: 'wa_enviar_plantilla', psid: 'wa:51999111222', name: 'seguimiento', language: 'es', vars: ['Ana'] }, tk)).status, 400, 'faltan datos');
  assert.strictEqual((await call({ accion: 'wa_enviar_plantilla', psid: 'wa:51999111222', name: 'promo_foto', language: 'es', vars: [] }, tk)).status, 400, 'no soportada');
  assert.strictEqual((await call({ accion: 'wa_enviar_plantilla', psid: '12345', name: 'saludo', language: 'es', vars: [] }, tk)).status, 400, 'solo para WhatsApp');
  llamadas.length = 0;
  const r = await call({ accion: 'wa_enviar_plantilla', psid: 'wa:51999111222', name: 'seguimiento', language: 'es', vars: ['Ana', '#1234'] }, tk);
  assert.strictEqual(r.status, 200, JSON.stringify(r.data));
  const env = llamadas.find((c) => /\/PH1\/messages/.test(c.url)).cuerpo;
  assert.strictEqual(env.to, '51999111222'); assert.strictEqual(env.type, 'template'); assert.strictEqual(env.template.name, 'seguimiento'); assert.strictEqual(env.template.language.code, 'es');
  assert.deepStrictEqual(env.template.components[0].parameters.map((p) => p.text), ['Ana', '#1234']);
  const m = (await store.listaPor('log:mensajes', 'psid', 'wa:51999111222', 20)).find((x) => x.rol === 'humano');
  assert(m && /Hola Ana, tu pedido #1234 sigue en camino/.test(m.texto), 'queda en el chat con los datos ya puestos');
  assert(await require('../lib/pausa').pausada('wa:51999111222'), 'escribirle tu apaga el asistente en ese chat');
  console.log('OK: plantillas de WhatsApp');
})().catch((e) => { console.error(e); process.exit(1); });
