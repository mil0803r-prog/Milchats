// Nombre y foto del cliente: se piden a Meta una vez y quedan guardados para el panel.
const assert = require('assert');
process.env.PAGE_ID = 'PAGE1';
process.env.PAGE_ACCESS_TOKEN = 'x';
delete process.env.BOT_GUION;
process.env.OPENAI_API_KEY = 'k-test';
process.env.AI_PROVIDERS = 'openai';
let pedidos = 0;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.includes('api.openai.com')) return { ok: true, json: async () => ({ choices: [{ message: { content: '{"accion":"responder","mensaje":"ok"}' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }) };
  if (u.includes('/U55?fields=')) { pedidos++; return { ok: true, json: async () => ({ first_name: 'Ana', last_name: 'Pérez', profile_pic: 'https://cdn.example/ana.jpg' }) }; }
  if (u.includes('/U66?fields=')) return { ok: false, json: async () => ({ error: { message: 'no permitido' } }) };
  return { ok: true, json: async () => ({ id: 'ok' }) };
};
const store = require('../lib/store');
const { procesar } = require('../lib/bot');
const msg = (id, mid) => ({ object: 'page', entry: [{ messaging: [{ sender: { id }, recipient: { id: 'PAGE1' }, message: { mid, text: 'hola' } }] }] });

(async () => {
  await procesar(msg('U55', 'm1'));
  let p = await store.get('perfil:U55');
  assert.equal(p.nombre, 'Ana Pérez'); assert.equal(p.foto, 'https://cdn.example/ana.jpg');
  await procesar(msg('U55', 'm2'));
  assert.equal(pedidos, 1, 'no vuelve a pedir el perfil en menos de 20 h');

  // comentario: si Meta no da el perfil, queda al menos el nombre del comentario
  await procesar({ object: 'page', entry: [{ changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'CC1', message: 'precio', from: { id: 'U66', name: 'Luis Gómez' } } }] }] });
  p = await store.get('perfil:U66');
  assert.equal(p.nombre, 'Luis Gómez'); assert.equal(p.foto, '');
  console.log('OK perfil');
})().catch((e) => { console.error(e); process.exit(1); });
