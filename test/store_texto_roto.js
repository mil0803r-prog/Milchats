// Un emoji cortado a la mitad hacia que Supabase respondiera 400 PGRST102 (kv) al traer el historial. Ahora el texto se limpia al enviar.
const assert = require('assert');
process.env.SUPABASE_URL = 'https://x.supabase.co'; process.env.SUPABASE_SERVICE_KEY = 'k';
let enviado = '';
global.fetch = async (url, opts = {}) => { enviado = String(opts.body || ''); return { ok: true, status: 201, text: async () => '' }; };
const store = require('../lib/store');
(async () => {
  const roto = 'Hola 😀'.slice(0, 6); // corta el emoji en dos
  assert(!roto.isWellFormed(), 'el texto de prueba SI esta roto');
  await store.set('chat:1', { texto: roto, otro: 'ok 😀', nulo: 'a\u0000b' }, 0);
  const v = JSON.parse(enviado).value;
  assert(v.texto.isWellFormed() && v.texto.startsWith('Hola'), 'el caracter roto se reemplaza');
  assert.strictEqual(v.otro, 'ok 😀', 'un emoji completo no se toca');
  assert.strictEqual(v.nulo, 'ab', 'el caracter nulo se quita');
  console.log('store_texto_roto OK');
})().catch((e) => { console.error(e); process.exit(1); });
