// Guion fijo: comentario -> respuesta publica + privado; primer mensaje de Messenger -> saludo.
const assert = require('assert');
process.env.PAGE_ID = 'PAGE1';
process.env.PAGE_ACCESS_TOKEN = 'x';
delete process.env.BOT_GUION;

const llamadas = [];
let ia = 0;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.includes('api.anthropic.com') || u.includes('openai') || u.includes('deepseek')) ia++;
  llamadas.push({ url: u, body: opts.body ? JSON.parse(opts.body) : null });
  return { ok: true, json: async () => ({ id: 'ok' }) };
};
const { procesar } = require('../lib/bot');

(async () => {
  await procesar({ object: 'page', entry: [{ changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'G1', message: 'precio?', from: { id: 'U9', name: 'Ana' } } }] }] });
  const pub = llamadas.find((l) => l.url.includes('/G1/comments'));
  assert(pub && pub.body.message.includes('escríbenos al interno'), 'respuesta publica del guion');
  assert(llamadas.some((l) => l.body && l.body.recipient && l.body.recipient.comment_id === 'G1' && l.body.message.text.includes('Desde dónde')), 'privado del guion');
  assert.equal(ia, 0, 'el guion no llama a la IA');

  await procesar({ object: 'page', entry: [{ messaging: [{ sender: { id: 'U10' }, recipient: { id: 'PAGE1' }, message: { mid: 'm1', text: 'hola' } }] }] });
  const sal = llamadas.filter((l) => l.body && l.body.recipient && l.body.recipient.id === 'U10' && l.body.message);
  assert(sal.length && sal[sal.length - 1].body.message.text.includes('Desde dónde'), 'saludo de Messenger');
  console.log('OK guion');
})().catch((e) => { console.error(e); process.exit(1); });
