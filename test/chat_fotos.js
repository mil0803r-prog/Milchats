// Chat de Messenger: se pueden enviar fotos (subidas a NUESTRO almacenamiento) antes del texto, y quedan en el historial.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
const llamadas = [];
global.fetch = async (u, o) => { if (/graph\.facebook/.test(String(u))) llamadas.push(JSON.parse((o && o.body) || '{}')); return { ok: true, status: 200, json: async () => ({ recipient_id: '1', message_id: 'm1' }), text: async () => '' }; };
const storage = require('../lib/storage');
const PROPIA = 'https://demo.supabase.co/storage/v1/object/public/milchats/m/';
storage.esPropia = (u) => String(u).startsWith(PROPIA);
const store = require('../lib/store'), media = require('../lib/media'), panel = require('../api/panel');
async function call(body, token) {
  let data, status = 200; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel({ method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body }, res); return { status, data };
}
(async () => {
  const adm = (await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  const f1 = PROPIA + 'a1.jpg', f2 = PROPIA + 'a2.jpg';
  // 1) dos fotos + texto: salen las fotos primero y luego el texto
  let r = await call({ accion: 'enviar_mensaje', psid: 'U1', texto: 'Mira el producto', imagenes: [f1, f2] }, adm);
  assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert.strictEqual(r.data.fotos, 2);
  assert.strictEqual(llamadas.length, 3, 'dos fotos y un texto: ' + JSON.stringify(llamadas));
  assert.strictEqual(llamadas[0].message.attachment.type, 'image'); assert.strictEqual(llamadas[0].message.attachment.payload.url, f1);
  assert.strictEqual(llamadas[1].message.attachment.payload.url, f2);
  assert.strictEqual(llamadas[2].message.text, 'Mira el producto');
  const log = (await store.lista('log:mensajes', 50)).filter((m) => m.psid === 'U1' && m.rol === 'humano').reverse(); // lista() trae lo mas nuevo primero
  assert.strictEqual(log.length, 3);
  assert.deepStrictEqual(media.leerUrl(log[0].texto), { tipo: 'imagen', url: f1, texto: '' }, 'la foto queda en el historial para verse en el chat');
  assert((await store.get('humano:U1')), 'pausa el bot en ese chat');
  // 2) solo una foto, sin texto
  llamadas.length = 0;
  r = await call({ accion: 'enviar_mensaje', psid: 'U2', texto: '', imagenes: [f1] }, adm);
  assert.strictEqual(r.status, 200); assert.strictEqual(llamadas.length, 1);
  // 3) una direccion que NO es de nuestro almacenamiento se rechaza (no se manda nada)
  llamadas.length = 0;
  r = await call({ accion: 'enviar_mensaje', psid: 'U3', texto: '', imagenes: ['https://malo.example.com/x.jpg'] }, adm);
  assert.strictEqual(r.status, 400); assert.strictEqual(llamadas.length, 0, 'no envia fotos ajenas');
  // 4) solo texto sigue funcionando; maximo 5 fotos; sin sesion no entra
  llamadas.length = 0;
  r = await call({ accion: 'enviar_mensaje', psid: 'U4', texto: 'Hola' }, adm);
  assert.strictEqual(r.status, 200); assert.strictEqual(llamadas.length, 1);
  llamadas.length = 0;
  await call({ accion: 'enviar_mensaje', psid: 'U5', texto: '', imagenes: Array.from({ length: 8 }, (_, i) => PROPIA + i + '.jpg') }, adm);
  assert.strictEqual(llamadas.length, 5, 'maximo 5 fotos por envio');
  assert.strictEqual((await call({ accion: 'enviar_mensaje', psid: 'U6', texto: '', imagenes: [f1] })).status, 401);
  console.log('chat_fotos OK');
})().catch((e) => { console.error(e); process.exit(1); });
