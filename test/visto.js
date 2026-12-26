// "Visto": cuando el cliente abre la conversacion Facebook avisa hasta que hora leyo; el panel lo recibe para mostrar "✓✓ Visto".
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
const llamadas = [];
global.fetch = async (u, o) => { if (/graph\.facebook/.test(String(u))) llamadas.push(String(u)); return { ok: true, status: 200, json: async () => ({}), text: async () => '' }; };
const store = require('../lib/store'), bot = require('../lib/bot'), panel = require('../api/panel'), fb = require('../lib/fblogin');
async function call(method, body, token) {
  let data, status = 200; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; }, send(o) { data = o; return res; } };
  await panel({ method, headers: token ? { authorization: 'Bearer ' + token } : {}, body, query: {} }, res); return { status, data };
}
(async () => {
  const adm = (await call('POST', { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  await store.push('log:mensajes', { psid: 'U9', rol: 'humano', texto: 'Hola', por: 'Admin', ts: new Date(Date.now() - 60000).toISOString() });
  // 1) un aviso de lectura NO es un mensaje: no responde el bot ni escribe nada, solo guarda la hora
  const marca = Date.now() - 30000;
  await bot.procesar({ object: 'page', entry: [{ id: 'PAGE', messaging: [{ sender: { id: 'U9' }, recipient: { id: 'PAGE' }, read: { watermark: marca } }] }] });
  assert.strictEqual(llamadas.length, 0, 'leer no dispara respuestas');
  assert.strictEqual(Number(await store.get('visto:U9')), marca);
  assert.strictEqual((await store.lista('log:mensajes', 50)).filter((m) => m.psid === 'U9' && m.rol === 'cliente').length, 0, 'no se guarda como mensaje del cliente');
  // 2) el panel recibe la hora; el que no ha leido no aparece
  await store.push('log:mensajes', { psid: 'U8', rol: 'bot', texto: 'Hola', ts: new Date().toISOString() });
  const r = await call('GET', undefined, adm);
  assert.strictEqual(r.status, 200); assert.strictEqual(r.data.vistos.U9, marca); assert(!('U8' in r.data.vistos));
  // 3) la pagina se suscribe tambien a las lecturas
  let enviado = '';
  global.fetch = async (u, o) => { if (o && o.method === 'POST') enviado = String(o.body || u); return { ok: true, status: 200, json: async () => ({ data: [{ id: process.env.META_APP_ID || 'APP', subscribed_fields: ['messages', 'messaging_postbacks', 'message_echoes', 'feed', 'message_reads'] }] }), text: async () => '' }; };
  process.env.META_APP_ID = 'APP';
  const sus = await fb.suscribir('PAGE', 'tok');
  assert(/message_reads/.test(enviado), 'pide message_reads: ' + enviado); assert(sus.suscrita && sus.lecturas, JSON.stringify(sus));
  // una pagina ya conectada sin "Visto" sigue contando como conectada, solo avisa que faltan las lecturas
  global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ data: [{ id: 'APP', subscribed_fields: ['messages', 'messaging_postbacks', 'message_echoes', 'feed'] }] }), text: async () => '' });
  const viejo = await fb.revisarSuscripcion('PAGE', 'tok');
  assert(viejo.suscrita === true && viejo.lecturas === false, JSON.stringify(viejo));
  console.log('visto OK');
})().catch((e) => { console.error(e); process.exit(1); });
