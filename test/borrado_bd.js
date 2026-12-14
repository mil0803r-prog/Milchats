// Con Supabase: el borrado usa DELETE por comment_id y respeta la pagina.
const assert = require('assert');
process.env.SUPABASE_URL = 'https://x.supabase.co';
process.env.SUPABASE_SERVICE_KEY = 'sb_secret_test';
const llamadas = [];
global.fetch = async (u, o) => { llamadas.push({ u: decodeURIComponent(String(u)), m: o && o.method }); return { ok: true, status: 200, text: async () => JSON.stringify([{ comment_id: 'a' }, { comment_id: 'a' }]) }; };
const store = require('../lib/store');
const ctx = require('../lib/ctx');
(async () => {
  const n = await store.quitarLog('log:comentarios', 'comment_id', 'abc_123');
  assert.equal(n, 2, 'cuenta las filas quitadas');
  const d = llamadas.pop();
  assert.equal(d.m, 'DELETE'); assert(/rest\/v1\/comentarios\?comment_id=eq\.abc_123/.test(d.u), d.u);
  await assert.rejects(() => store.quitarLog('log:comentarios', 'texto; drop', 'x'), /Campo no valido/);
  console.log('OK: borrado de comentarios en Supabase');
})().catch((e) => { console.error(e); process.exit(1); });
