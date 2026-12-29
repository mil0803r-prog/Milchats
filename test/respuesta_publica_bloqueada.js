// Facebook a veces no deja responder EN PUBLICO a una persona (#10903/1893049). Si el privado salio, el cliente ya fue atendido: no es un error.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test'; process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x';
delete process.env.BOT_GUION;
const store = require('../lib/store');
const cfg = require('../lib/comentarios');
let falloPrivado = false;
const ERR = { error: { message: '(#10903/1893049) This user cant reply to this activity', code: 10903 } };
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.includes('openai.com')) return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"accion":"privado","mensaje":"Hola, te escribimos por privado","mensaje_privado":"Hola, el precio es 90.000"}' } }], usage: {} }), text: async () => '' };
  const esPublica = /\/[^/]+\/comments(\?|$)/.test(u) && opts.method === 'POST';
  const falla = esPublica || (falloPrivado && /private_replies|messages/.test(u));
  return { ok: !falla, status: falla ? 400 : 200, json: async () => (falla ? ERR : { id: 'ok', first_name: 'Luis', name: 'Luis Gomez' }), text: async () => '' };
};
const bot = require('../lib/bot');
const com = (cid, uid) => ({ object: 'page', entry: [{ changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: cid, post_id: 'P', message: 'precio', from: { id: uid, name: 'Luis Gomez' } } }] }] });
(async () => {
  await cfg.guardar({ publica: { automatica: true, ia: true } }, 't');
  const filas = async (id) => (await store.lista('log:comentarios', 100)).filter((c) => c.comment_id === id);
  await bot.procesar(com('ok1', 'U1'));
  assert((await filas('ok1')).some((c) => c.accion === 'privado'), 'el bot mando el privado');
  assert.strictEqual((await filas('ok1')).filter((c) => c.accion === 'error').length, 0, 'publico bloqueado + privado enviado = sin error');
  falloPrivado = true;
  await bot.procesar(com('mal1', 'U2'));
  assert((await filas('mal1')).some((c) => c.accion === 'error'), 'si el privado tambien falla, SI es error');
  console.log('respuesta_publica_bloqueada OK');
})().catch((e) => { console.error(e); process.exit(1); });
