// Un comentario de Instagram entra al mismo flujo que los de Facebook, pero responde por los endpoints de Instagram.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test'; process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'tok';
delete process.env.BOT_GUION;
const store = require('../lib/store');
const cfg = require('../lib/comentarios');
const llamadas = [];
global.fetch = async (url, opts = {}) => {
  const u = String(url), body = opts.body ? JSON.parse(opts.body) : null;
  if (u.includes('openai.com')) return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"accion":"privado","mensaje":"Hola, te escribimos por privado","mensaje_privado":"El precio es 90.000"}' } }], usage: {} }), text: async () => '' };
  llamadas.push({ url: u, body, metodo: opts.method || 'GET' });
  if (u.includes('/PAGE?')) return { ok: true, status: 200, json: async () => ({ id: 'PAGE', instagram_business_account: { id: 'IG1', username: 'milstore08' } }), text: async () => '' };
  return { ok: true, status: 200, json: async () => ({ id: 'ok', name: 'Ana' }), text: async () => '' };
};
const bot = require('../lib/bot');
const evIG = (cid, desde = 'U1') => ({ object: 'instagram', entry: [{ id: 'IG1', changes: [{ field: 'comments', value: { id: cid, text: 'precio?', from: { id: desde, username: 'ana' }, media: { id: 'M1' } } }] }] });
(async () => {
  await cfg.guardar({ publica: { automatica: true, ia: true } }, 't');
  await bot.procesar(evIG('IC1'));
  const pub = llamadas.find((l) => l.url.includes('/IC1/replies'));
  assert(pub && pub.metodo === 'POST' && pub.body.message.includes('privado'), 'responde en publico por el endpoint de Instagram (/replies)');
  const priv = llamadas.find((l) => l.url.includes('/IG1/messages') && l.body && l.body.recipient && l.body.recipient.comment_id === 'IC1');
  assert(priv && priv.body.message.text.includes('90.000'), 'el privado sale por /IG1/messages con el comment_id');
  assert(!llamadas.some((l) => l.url.includes('/IC1/likes') || l.url.includes('/IC1/comments')), 'no usa los endpoints de Facebook ni da me gusta');
  const filas = (await store.lista('log:comentarios', 50)).filter((c) => c.comment_id === 'IC1');
  assert(filas.some((c) => c.accion === 'privado'), 'queda en el panel como cualquier comentario');
  assert(filas.every((c) => c.canal === 'instagram'), 'cada fila queda marcada como de Instagram');
  assert((await require('../lib/instagram').ids()).includes('U1'), 'quien comenta por Instagram queda marcado para la insignia del panel');
  // los mensajes de Instagram llegan en `messaging` (reales) o en `changes` con field "messages" (prueba de Meta): los dos se guardan
  for (const [i, forma] of ['messaging', 'changes'].entries()) {
    const ev = { sender: { id: 'IGS' + i }, recipient: { id: 'IG1' }, timestamp: Date.now(), message: { mid: 'mid-ig-' + i, text: 'hola ig ' + i } };
    await bot.procesar({ object: 'instagram', entry: [forma === 'messaging' ? { id: 'IG1', messaging: [ev] } : { id: 'IG1', changes: [{ field: 'messages', value: ev }] }] });
    const ms = await store.lista('log:mensajes', 100);
    assert(ms.some((m) => m.psid === 'IGS' + i && m.texto === 'hola ig ' + i), 'guarda el mensaje de Instagram que llega en ' + forma);
  }
  // un comentario de la propia cuenta no se responde (evita bucles)
  llamadas.length = 0;
  await bot.procesar(evIG('IC2', 'IG1'));
  assert(!llamadas.some((l) => l.url.includes('/IC2/')), 'ignora los comentarios de la propia cuenta');
  console.log('instagram_comentarios OK');
})().catch((e) => { console.error(e); process.exit(1); });
