// Si el comentario se borra en Facebook (pagina o Business Suite), tambien desaparece del panel.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x';
const store = require('../lib/store');
const meta = require('../lib/meta');
meta.perfil = async () => ({ nombre: 'X', foto: '' }); meta.darMeGusta = async () => ({}); meta.responderComentario = async () => ({}); meta.mensajePrivadoDesdeComentario = async () => ({}); meta.ocultarComentario = async () => ({});
global.fetch = async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => '' });
const bot = require('../lib/bot');
const panel = require('../api/panel');
const ev = (verb, id, extra = {}) => ({ object: 'page', entry: [{ id: 'PAGE', changes: [{ field: 'feed', value: { item: 'comment', verb, comment_id: id, post_id: 'P', message: 'precio', from: { id: 'U1', name: 'Luis' }, ...extra } }] }] });
async function call(body, token) {
  const req = { method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body };
  let status = 200, data; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel(req, res); return { status, data };
}
(async () => {
  const ids = async () => [...new Set((await store.lista('log:comentarios', 100)).map((c) => c.comment_id))].sort();
  await bot.procesar(ev('add', 'k1')); await bot.procesar(ev('add', 'k2'));
  assert.deepEqual(await ids(), ['k1', 'k2']);
  assert((await store.lista('log:comentarios', 100)).filter((c) => c.comment_id === 'k1').length >= 1);
  // se borra en Facebook -> desaparece (todas sus filas) y el otro queda
  await bot.procesar(ev('remove', 'k1'));
  assert.deepEqual(await ids(), ['k2'], 'el comentario borrado en Facebook ya no esta en el panel');
  // borrar uno que no existe no rompe nada
  await bot.procesar(ev('remove', 'no-existe'));
  assert.deepEqual(await ids(), ['k2']);
  // otros eventos del feed (like, edicion) no borran
  await bot.procesar(ev('edited', 'k2')); assert.deepEqual(await ids(), ['k2']);
  // quitar a mano: solo admin
  const adm = (await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  await call({ accion: 'equipo_agregar', nombre: 'Ana', usuario: 'ana', password: 'secreta123', rol: 'agente' }, adm);
  const ag = (await call({ accion: 'login', usuario: 'ana', password: 'secreta123' })).data.token;
  assert.equal((await call({ accion: 'quitar_comentarios', ids: ['k2'] }, ag)).status, 403, 'un agente no puede');
  assert.equal((await call({ accion: 'quitar_comentarios', ids: [] }, adm)).status, 400);
  const r = await call({ accion: 'quitar_comentarios', ids: ['k2'] }, adm);
  assert.equal(r.status, 200); assert(r.data.quitados >= 1);
  assert.deepEqual(await ids(), []);
  console.log('OK: comentarios borrados en Facebook se quitan del panel');
})().catch((e) => { console.error(e); process.exit(1); });
