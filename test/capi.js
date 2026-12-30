// API de Conversiones por WhatsApp: conecta el Pixel con su token cifrado y envia un evento de compra de prueba (whatsapp_business_manage_events).
const assert = require('assert');
process.env.SESSION_SECRET = 'secreto-de-prueba-123456';
const store = require('../lib/store');
const dropi = require('../lib/dropi');
const llamadas = [];
let falla = false;
global.fetch = async (url, opts = {}) => {
  const u = String(url); llamadas.push({ u, m: opts.method || 'GET', b: opts.body ? JSON.parse(opts.body) : null });
  const j = (o, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => o, text: async () => '' });
  if (u.includes('/events')) return falla ? j({ error: { code: 190, message: 'Invalid OAuth access token' } }, false) : j({ events_received: 1, fbtrace_id: 'TR1' });
  return j({ name: 'Pixel Mil Store' });
};
const capi = require('../lib/capi');
(async () => {
  await store.set('config:wa_api', { token: dropi.cifrar('T'.repeat(40)), phone_id: '123456789012', waba_id: '998877665544' }, 0);
  let r = await capi.probar();
  assert(!r.ok && /Primero conecta/.test(r.pasos[0].error), 'sin Pixel conectado lo pide');
  r = await capi.conectar({ token: 'E'.repeat(60), pixel_id: '1112223334445', test_code: 'TEST123' });
  assert(r.conectado && r.pixel_id === '1112223334445' && r.nombre === 'Pixel Mil Store' && !JSON.stringify(r).includes('EEEEEEEEEE'), 'conecta y no devuelve el token');
  assert(!JSON.stringify(await store.get('config:capi')).includes('EEEEEEEEEE'), 'el token se guarda cifrado');
  r = await capi.probar();
  assert(r.ok && r.pasos[0].permiso === 'whatsapp_business_manage_events', 'el evento de prueba pasa');
  const ev = llamadas.find((l) => l.u.includes('/1112223334445/events'));
  const d = ev.b.data[0];
  assert(ev.m === 'POST' && d.action_source === 'business_messaging' && d.messaging_channel === 'whatsapp' && d.user_data.whatsapp_business_account_id === '998877665544' && d.event_name === 'Purchase', 'manda el evento por el canal de WhatsApp con la cuenta de WhatsApp Business');
  assert(ev.b.test_event_code === 'TEST123' && d.custom_data.value === 1, 'usa el codigo de prueba y trae valor');
  falla = true; r = await capi.probar();
  assert(!r.ok && r.pasos[0].titulo, 'si Meta rechaza, dice cual fue el problema');
  console.log('capi OK');
})().catch((e) => { console.error(e); process.exit(1); });
