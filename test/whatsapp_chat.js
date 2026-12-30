// Un cliente escribe por WhatsApp (API oficial): el asistente lo entiende igual que a uno de Messenger y le contesta por WhatsApp.
const assert = require('assert');
process.env.BOT_GUION = '0'; process.env.OPENAI_API_KEY = 'sk-test'; process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'tokpage';
process.env.DASHBOARD_PASSWORD = 'pw'; process.env.WA_API_TOKEN = 'T'.repeat(40);
const store = require('../lib/store');
const bot = require('../lib/bot');

const llamadas = []; let turno = 0; // la respuesta cambia en cada turno: el bot no repite el mismo texto seguido
const ok = (j) => ({ ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j) });
global.fetch = async (url, opt = {}) => {
  url = String(url); const cuerpo = opt.body && typeof opt.body === 'string' ? (() => { try { return JSON.parse(opt.body); } catch (e) { return null; } })() : null;
  llamadas.push({ url, opt, cuerpo });
  if (/\/PH1\/messages/.test(url)) return ok({ messages: [{ id: 'wamid.OUT' }] });
  if (/\/MEDIA1(\?|$)/.test(url)) return ok({ url: 'https://lookaside.test/m1', mime_type: 'audio/ogg; codecs=opus' });
  if (url === 'https://lookaside.test/m1') return { ok: true, status: 200, headers: { get: (k) => (k === 'content-type' ? 'audio/ogg' : null) }, body: (async function* () { yield Buffer.from('OggS'); })() };
  if (/transcriptions/.test(url)) return ok({ text: 'quiero comprar el producto' });
  if (/\/me\/messages/.test(url)) return ok({ message_id: 'm.1' });
  return ok({ choices: [{ message: { content: JSON.stringify({ accion: 'responder', mensaje: 'hola, claro que si ' + (++turno) }) } }], usage: {} });
};
const hook = (mensajes, extra = {}) => ({ object: 'whatsapp_business_account', entry: [{ id: 'W1', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: 'PH1', display_phone_number: '51900000000' }, contacts: [{ wa_id: '51999111222', profile: { name: 'Ana Perez' } }], ...(mensajes ? { messages: mensajes } : {}), ...extra } }] }] });
const salientes = () => llamadas.filter((c) => /\/PH1\/messages/.test(c.url) && c.cuerpo && c.cuerpo.type === 'text');

(async () => {
  await store.set('config:wa_api', { numeros: [{ phone_id: 'PH1', numero: '+51 900 000 000' }], waba_id: 'W1' }, 0);

  // 1) texto
  await bot.procesar(hook([{ from: '51999111222', id: 'wamid.A1', timestamp: '1700000000', type: 'text', text: { body: 'hola, precio?' } }]));
  const lm = await store.lista('log:mensajes', 50);
  assert(lm.some((m) => m.psid === 'wa:51999111222' && m.rol === 'cliente' && m.texto === 'hola, precio?'), 'el mensaje del cliente queda en el chat con su numero');
  assert((await store.get('perfil:wa:51999111222')).nombre === 'Ana Perez', 'guarda el nombre que trae WhatsApp');
  assert(/51 ?999/.test((await store.get('dato:wa:51999111222')).tel || ''), 'el celular se reconoce solo');
  const sal = salientes();
  assert(sal.length >= 1 && sal[0].cuerpo.to === '51999111222' && /hola/.test(sal[0].cuerpo.text.body), 'el asistente contesta por WhatsApp al mismo numero');
  assert(sal[0].opt.headers.Authorization === 'Bearer ' + 'T'.repeat(40), 'usa el token de WhatsApp');
  assert(!llamadas.some((c) => /\/me\/messages/.test(c.url)), 'no se manda nada por Messenger');
  assert(llamadas.some((c) => c.cuerpo && c.cuerpo.status === 'read' && c.cuerpo.message_id === 'wamid.A1'), 'marca el mensaje como leido');
  assert((await store.get('wa:num:51999111222')) === 'PH1', 'recuerda por que numero nuestro escribio');

  // 2) el mismo aviso otra vez (Meta reintenta): no se contesta dos veces
  const antes = salientes().length;
  await bot.procesar(hook([{ from: '51999111222', id: 'wamid.A1', timestamp: '1700000000', type: 'text', text: { body: 'hola, precio?' } }]));
  assert.strictEqual(salientes().length, antes, 'un reintento de Meta no duplica la respuesta');

  // 3) nota de voz: se baja con el token, se transcribe y se contesta
  await bot.procesar(hook([{ from: '51999111222', id: 'wamid.A2', timestamp: '1700000100', type: 'audio', audio: { id: 'MEDIA1', mime_type: 'audio/ogg' } }]));
  const bajada = llamadas.find((c) => c.url === 'https://lookaside.test/m1');
  assert(bajada && bajada.opt.headers && /^Bearer /.test(bajada.opt.headers.Authorization), 'el archivo se baja con el token de WhatsApp');
  const lm2 = await store.lista('log:mensajes', 80);
  assert(lm2.some((m) => m.psid === 'wa:51999111222' && /^\[\[m:audio:/.test(m.texto) && /quiero comprar/.test(m.texto)), 'el audio queda con su transcripcion');
  assert(salientes().length > antes, 'contesta al audio');

  // 4) ubicacion
  await bot.procesar(hook([{ from: '51999111222', id: 'wamid.A3', timestamp: '1700000200', type: 'location', location: { latitude: -12.04, longitude: -77.03 } }]));
  assert((await store.lista('log:mensajes', 100)).some((m) => m.psid === 'wa:51999111222' && /maps\.google\.com\/\?q=-12\.04,-77\.03/.test(m.texto)), 'la ubicacion llega como enlace de mapa');

  // 5) el cliente leyo lo que le enviamos: aparece "Visto"
  await bot.procesar(hook(null, { statuses: [{ id: 'wamid.OUT', status: 'read', timestamp: '1700000300', recipient_id: '51999111222' }] }));
  assert(Number(await store.get('visto:wa:51999111222')) === 1700000300000, 'guarda cuando el cliente leyo');

  // 6) reacciones y otras cosas sin texto: no se contesta
  const n = salientes().length;
  await bot.procesar(hook([{ from: '51999111222', id: 'wamid.A4', timestamp: '1700000400', type: 'reaction', reaction: { emoji: '👍', message_id: 'wamid.OUT' } }]));
  assert.strictEqual(salientes().length, n, 'una reaccion no recibe respuesta');

  // 7) Messenger sigue saliendo por Messenger
  await bot.procesar({ object: 'page', entry: [{ messaging: [{ sender: { id: 'U1' }, recipient: { id: 'PAGE' }, message: { mid: 'mm1', text: 'hola' } }] }] });
  assert(llamadas.some((c) => /\/me\/messages/.test(c.url) && c.cuerpo && c.cuerpo.recipient && c.cuerpo.recipient.id === 'U1'), 'Messenger sigue igual');
  // 7b) fuera de las 24 horas: el error sale en claro y no se pierde el codigo de Meta
  const fx = global.fetch; global.fetch = async () => ({ ok: false, status: 400, json: async () => ({ error: { code: 131047, message: 'Re-engagement message' } }), text: async () => '' });
  const r47 = await require('../lib/meta').enviarMensaje('wa:51999111222', 'hola de nuevo');
  assert(r47.error && /24 horas/.test(r47.error.message) && /131047/.test(r47.error.message), 'explica el limite de 24 horas');
  assert.throws(() => require('../lib/meta').comprobar(r47), /24 horas/, 'el panel muestra ese mensaje al fallar el envio');
  global.fetch = fx;
  // 8) activar la recepcion: la cuenta de WhatsApp Business se suscribe a esta app
  llamadas.length = 0;
  const f0 = global.fetch; global.fetch = async (u, o) => { llamadas.push({ url: String(u), opt: o }); return ok({ success: true, data: [{ id: 'app' }] }); };
  assert.strictEqual((await require('../lib/waapi').suscribir()).ok, true);
  assert(llamadas.some((c) => /\/W1\/subscribed_apps/.test(c.url) && c.opt.method === 'POST'), 'suscribe la cuenta de WhatsApp Business a la app');
  assert.strictEqual(await require('../lib/waapi').estaSuscrita(), true, 'sabe si ya esta activa');
  global.fetch = f0;
  console.log('OK: WhatsApp conversa con el cliente');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
