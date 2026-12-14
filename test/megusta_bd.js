// Si en Supabase todavia no existe la columna me_gusta, el bot NO debe perder comentarios por eso.
const assert = require('assert');
process.env.SUPABASE_URL = 'https://x.supabase.co';
process.env.SUPABASE_SERVICE_KEY = 'sb_secret_test';
const llamadas = [];
global.fetch = async (u, o) => {
  const body = o && o.body ? JSON.parse(o.body) : null;
  llamadas.push({ u: String(u), body });
  if (/\/comentarios/.test(String(u)) && body && body.me_gusta !== undefined) return { ok: false, status: 400, text: async () => '{"message":"Could not find the \'me_gusta\' column of \'comentarios\' in the schema cache"}' };
  return { ok: true, status: 201, text: async () => '' };
};
const store = require('../lib/store');
(async () => {
  // comentario completo que trae me_gusta: se guarda igual, sin esa columna
  await store.push('log:comentarios', { comment_id: 'a', texto: 'hola', accion: 'responder', me_gusta: 'si' });
  const ultimo = llamadas.filter((l) => /\/comentarios/.test(l.u)).pop();
  assert.equal(ultimo.body.comment_id, 'a'); assert.equal(ultimo.body.texto, 'hola'); assert.equal(ultimo.body.me_gusta, undefined);
  // anotacion suelta del me gusta: no se inventa una fila vacia
  llamadas.length = 0;
  await store.push('log:comentarios', { comment_id: 'b', me_gusta: 'si' });
  assert.equal(llamadas.length, 1, 'un solo intento, sin reintento');
  // otro error de Supabase sigue siendo error
  global.fetch = async () => ({ ok: false, status: 500, text: async () => 'caido' });
  await assert.rejects(() => store.push('log:comentarios', { comment_id: 'c', texto: 'x', accion: 'responder' }), /Supabase 500/);
  console.log('OK: me gusta sin columna en Supabase');
})().catch((e) => { console.error(e); process.exit(1); });
