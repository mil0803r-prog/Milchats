// Instagram: encuentra la cuenta ligada a la pagina y hace las llamadas de prueba que pide Meta (leer cuenta, publicaciones y comentarios).
const assert = require('assert');
process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'tok';
const llamadas = [];
let modo = 'ok';
global.fetch = async (url, opts = {}) => {
  const u = String(url); llamadas.push(u);
  const j = (o, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => o, text: async () => '' });
  if (u.includes('/PAGE?')) return modo === 'sinig' ? j({ id: 'PAGE' }) : j({ id: 'PAGE', instagram_business_account: { id: 'IG1', username: 'milstore', name: 'Mil Store' } });
  if (u.includes('/IG1/media')) return j({ data: [{ id: 'M1', comments_count: 2 }] });
  if (u.includes('/M1/comments')) return modo === 'sinperm' ? j({ error: { code: 10, message: '(#10) Application does not have permission for this action' } }, false) : j({ data: [{ id: 'C1', text: 'precio', username: 'ana' }] });
  return j({ id: 'x' });
};
const ig = require('../lib/instagram');
(async () => {
  let r = await ig.probar();
  assert(r.ok && r.cuenta.username === 'milstore', 'encuentra la cuenta');
  assert.deepStrictEqual(r.pasos.map((p) => p.permiso), ['instagram_basic', 'instagram_basic', 'instagram_manage_comments'], 'una llamada por permiso');
  assert(llamadas.some((u) => u.includes('instagram_business_account')) && llamadas.every((u) => u.includes('access_token=tok')), 'usa el acceso de la pagina');
  modo = 'sinig'; r = await ig.probar();
  assert(!r.ok && /Instagram profesional/.test(r.pasos[0].error), 'sin Instagram ligado lo dice claro');
  modo = 'sinperm'; r = await ig.probar();
  assert(!r.ok && r.pasos.find((p) => !p.ok).permiso === 'instagram_manage_comments' && r.pasos.find((p) => !p.ok).titulo, 'si falta un permiso, dice cual y por que');
  console.log('instagram OK');
})().catch((e) => { console.error(e); process.exit(1); });
