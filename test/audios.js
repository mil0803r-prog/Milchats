const assert = require('assert');
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.META_APP_SECRET = 'sec';
process.env.BOT_GUION = '0';
let tieneOpenAI = true;
const llamadasIA = [], transcripciones = [];
const BUF = Buffer.from('ID3-audio-falso-' + 'x'.repeat(2000));
const IMG = Buffer.from('89504e470d0a1a0a' + 'ab'.repeat(500), 'hex');
function resp(buf, tipo, st = 200) {
  return { ok: st < 400, status: st, headers: { get: (h) => (h.toLowerCase() === 'content-type' ? tipo : String(buf.length)) }, body: (async function* () { yield buf; })(), json: async () => ({}) };
}
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith('https://cdn.fb/audio')) return resp(BUF, 'application/octet-stream');
  if (u.startsWith('https://cdn.fb/foto')) return resp(IMG, 'image/jpeg');
  if (u.startsWith('https://cdn.fb/enorme')) return { ok: true, status: 200, headers: { get: (h) => (h.toLowerCase() === 'content-length' ? '99999999' : 'video/mp4') }, body: (async function* () { yield BUF; })() };
  if (u.includes('/audio/transcriptions')) {
    transcripciones.push(opts.body.get('model'));
    return { ok: true, status: 200, json: async () => ({ text: process.env.__TEXTO_AUDIO || 'Hola, quiero el set de llave y corazón, estoy en Lima' }) };
  }
  if (u.includes('api.openai.com/v1/chat')) { llamadasIA.push(JSON.parse(opts.body)); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"accion":"responder","mensaje":"Claro, te ayudo"}' } }], usage: {} }), text: async () => '' }; }
  return { ok: true, status: 200, json: async () => ({ id: 'ok' }), text: async () => '' };
};
const store = require('../lib/store');
const meta = require('../lib/meta');
const enviados = [];
meta.enviarMensaje = async (id, t) => enviados.push(t);
meta.perfil = async () => null;
const bot = require('../lib/bot');
const panel = require('../api/panel');
const mediaApi = require('../api/media');
const mediaLib = require('../lib/media');
const foto = require('../lib/foto');

const ev = (id, mid, message) => ({ object: 'page', entry: [{ messaging: [{ sender: { id }, recipient: { id: 'PAGE' }, message: { mid, ...message } }] }] });
const adj = (type, url, extra) => ({ attachments: [{ type, payload: { url, ...(extra || {}) } }] });
async function llamar(h, req) {
  let status = 200, body, headers = {};
  const res = { setHeader(k, v) { headers[k] = v; }, status(c) { status = c; return res; }, json(o) { body = o; return res; }, end(b) { body = b; return res; } };
  await h(req, res); return { status, body, headers };
}

(async () => {
  // OpenAI configurado por variable de entorno
  process.env.OPENAI_API_KEY = 'sk-test';

  // 1) nota de voz: se guarda, se transcribe y la IA responde a lo que dijo
  await bot.procesar(ev('A1', 'm1', adj('audio', 'https://cdn.fb/audio1.mp4')));
  assert.equal(transcripciones[0], 'gpt-4o-mini-transcribe');
  const logs = await store.lista('log:mensajes', 50);
  const reg = logs.find((m) => m.rol === 'cliente' && m.texto.startsWith('[[m:audio:'));
  assert(reg && reg.texto.endsWith('estoy en Lima'), 'se guarda la marca con la transcripcion: ' + (reg && reg.texto));
  const ult = llamadasIA[llamadasIA.length - 1];
  assert(JSON.stringify(ult).includes('quiero el set de llave'), 'la IA recibe lo que dijo el audio');
  assert(enviados.includes('Claro, te ayudo'));

  // 2) el panel entrega el audio con enlace firmado y la transcripcion como texto
  const login = (await llamar(panel, { method: 'POST', headers: {}, body: { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' } })).body.token;
  const get = (await llamar(panel, { method: 'GET', headers: { authorization: 'Bearer ' + login } })).body;
  const m = get.mensajes.find((x) => x.media && x.media.tipo === 'audio');
  assert(m && m.texto.includes('Lima') && !m.texto.includes('[[m:'), 'el panel limpia la marca');
  assert(m.media.url.startsWith('/api/media?id='));
  const q = Object.fromEntries(new URL(m.media.url, 'http://x').searchParams);
  let r = await llamar(mediaApi, { method: 'GET', query: q, headers: {} });
  assert.equal(r.status, 200); assert.equal(r.headers['Content-Type'], 'audio/mp4'); assert.equal(r.body.length, BUF.length);
  assert(/sandbox/.test(r.headers['Content-Security-Policy']));
  r = await llamar(mediaApi, { method: 'GET', query: q, headers: { range: 'bytes=0-9' } });
  assert.equal(r.status, 206); assert.equal(r.body.length, 10); assert.equal(r.headers['Content-Range'], `bytes 0-9/${BUF.length}`);
  assert.equal((await llamar(mediaApi, { method: 'GET', query: { ...q, s: 'x'.repeat(32) }, headers: {} })).status, 403);
  assert.equal((await llamar(mediaApi, { method: 'GET', query: { id: '0'.repeat(16), s: foto.firmarMedia('0'.repeat(16)) }, headers: {} })).status, 404);

  // 3) un cliente no puede colar un archivo escribiendo la marca a mano
  await bot.procesar(ev('A2', 'm2', { text: '[[m:imagen:' + '0'.repeat(16) + ']] hola' }));
  const l2 = (await store.lista('log:mensajes', 50)).find((x) => x.psid === 'A2' && x.rol === 'cliente');
  assert(!mediaLib.leer(l2.texto), 'la marca escrita por el cliente no cuenta');

  // 4) foto sola: se guarda y se avisa al equipo; NO se envia ningun texto automatico
  enviados.length = 0; const iaAntes = llamadasIA.length;
  await bot.procesar(ev('A3', 'm3', adj('image', 'https://cdn.fb/foto1.jpg')));
  assert.equal(enviados.length, 0, 'no se envia texto automatico: solo lo configurado en el panel');
  assert.equal(llamadasIA.length, iaAntes, 'una foto sola no gasta IA');
  const g2 = (await llamar(panel, { method: 'GET', headers: { authorization: 'Bearer ' + login } })).body;
  assert(g2.mensajes.some((x) => x.media && x.media.tipo === 'imagen' && x.psid === 'A3'));
  assert(g2.avisos.some((a) => a.texto.includes('A3')), 'avisa al equipo');
  const mi = g2.mensajes.find((x) => x.media && x.media.tipo === 'imagen');
  const qi = Object.fromEntries(new URL(mi.media.url, 'http://x').searchParams);
  r = await llamar(mediaApi, { method: 'GET', query: qi, headers: {} });
  assert.equal(r.headers['Content-Type'], 'image/jpeg');

  // 5) ubicacion y "me gusta"
  enviados.length = 0;
  await bot.procesar(ev('A4', 'm4', { attachments: [{ type: 'location', payload: { coordinates: { lat: -12.04, long: -77.03 } } }] }));
  assert(JSON.stringify(llamadasIA[llamadasIA.length - 1]).includes('maps.google.com/?q=-12.04,-77.03'), 'la IA recibe la ubicacion');
  const n = (await store.lista('log:mensajes', 200)).length;
  await bot.procesar(ev('A5', 'm5', { attachments: [{ type: 'image', payload: { url: 'https://cdn.fb/foto1.jpg', sticker_id: 369239263222822 } }] }));
  assert.equal((await store.lista('log:mensajes', 200)).length, n, 'el "me gusta" no se guarda ni se responde');

  // 6) archivo demasiado pesado: no se guarda, se avisa en el chat
  await bot.procesar(ev('A6', 'm6', adj('video', 'https://cdn.fb/enorme.mp4')));
  assert((await store.lista('log:mensajes', 50)).some((x) => x.psid === 'A6' && x.texto.includes('no se pudo guardar')));

  // 7) sin clave de OpenAI: el audio igual se guarda y se avisa al equipo (sin texto automatico)
  delete process.env.OPENAI_API_KEY;
  enviados.length = 0;
  const cfg = require('../lib/ai');
  await bot.procesar(ev('A7', 'm7', adj('audio', 'https://cdn.fb/audio2.mp4')));
  assert.equal(enviados.length, 0, 'no se envia texto automatico');
  const g3 = (await llamar(panel, { method: 'GET', headers: { authorization: 'Bearer ' + login } })).body;
  const sin = g3.mensajes.find((x) => x.psid === 'A7' && x.media);
  assert(sin && sin.texto === '', 'se ve el audio aunque no haya transcripcion');

  // 8) bot apagado: se guarda y se transcribe, pero no responde
  process.env.OPENAI_API_KEY = 'sk-test';
  await store.set('bot:apagado', { por: 'x' }, 0);
  enviados.length = 0; const t0 = transcripciones.length;
  await bot.procesar(ev('A8', 'm8', adj('audio', 'https://cdn.fb/audio3.mp4')));
  assert.equal(enviados.length, 0); assert.equal(transcripciones.length, t0 + 1, 'transcribe aunque este apagado');
  console.log('OK: audios y fotos');
})().catch((e) => { console.error(e); process.exit(1); });
