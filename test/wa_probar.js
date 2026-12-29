// WhatsApp: "Probar la conexion" hace las llamadas de prueba de Meta (leer numero/cuenta/plantillas y enviar hello_world) y dice cual falla.
const assert = require('assert');
process.env.SESSION_SECRET = 'secreto-de-prueba-123456';
const store = require('../lib/store');
const dropi = require('../lib/dropi');
const llamadas = [];
let falla = '';
global.fetch = async (url, opts = {}) => {
  const u = String(url); llamadas.push({ u, m: opts.method || 'GET', b: opts.body ? JSON.parse(opts.body) : null });
  const j = (o, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => o, text: async () => '' });
  if (falla && u.includes(falla)) return j({ error: { code: 10, message: '(#10) Application does not have permission for this action' } }, false);
  if (u.includes('/messages')) return j({ messages: [{ id: 'wamid.ABCDEFGHIJKLMNOPQRS' }] });
  if (u.includes('message_templates')) return j({ data: [{ name: 'hello_world', status: 'APPROVED' }] });
  if (u.includes('phone_numbers')) return j({ data: [{ display_phone_number: '+51 987' }] });
  return j({ display_phone_number: '+51 987 654 321', verified_name: 'Mil Store', quality_rating: 'GREEN' });
};
const waapi = require('../lib/waapi');
(async () => {
  await store.set('config:wa_api', { token: dropi.cifrar('T'.repeat(40)), phone_id: '123456789012', waba_id: '998877665544' }, 0);
  let r = await waapi.probar({ telefono: '+51 987 654 321' });
  assert(r.ok, 'todas las llamadas pasan');
  assert.deepStrictEqual(r.pasos.map((p) => p.permiso), ['whatsapp_business_management', 'whatsapp_business_management', 'whatsapp_business_management', 'whatsapp_business_messaging']);
  const envio = llamadas.find((l) => l.m === 'POST' && l.u.includes('/123456789012/messages'));
  assert(envio && envio.b.to === '51987654321' && envio.b.template.name === 'hello_world', 'envia hello_world al celular limpio');
  falla = 'message_templates'; r = await waapi.probar({ telefono: '51987654321' });
  assert(!r.ok && r.pasos.find((p) => !p.ok).que.includes('plantillas'), 'dice que paso fallo');
  falla = ''; r = await waapi.probar({});
  assert(!r.ok && /Falta el número/.test(r.pasos.find((p) => !p.ok).titulo), 'sin celular lo pide, no envia nada');
  console.log('wa_probar OK');
})().catch((e) => { console.error(e); process.exit(1); });
