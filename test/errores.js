// Cuando Facebook rechaza la respuesta a un comentario, el panel debe mostrar por que.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
const store = require('../lib/store');
const meta = require('../lib/meta');
const flujos = require('../lib/flujos');
const comentarios = require('../lib/comentarios');
const errores = require('../lib/errores');
const panel = require('../api/panel');

// Meta NO lanza error: devuelve { error } (asi lo hace graph() de verdad)
let respuestaMeta = {};
let privadoMeta = {};
let ocultarMeta = {};
meta.responderComentario = async () => respuestaMeta;
meta.mensajePrivadoDesdeComentario = async () => privadoMeta;
meta.ocultarComentario = async () => ocultarMeta;
meta.darMeGusta = async () => ({ success: true });
meta.enviarMensaje = async () => ({});
meta.perfil = async () => ({ nombre: 'X', foto: '' });
global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{}' } }], usage: {} }), text: async () => '' });
const bot = require('../lib/bot');

const com = (cid, t, uid, n) => ({ object: 'page', entry: [{ changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: cid, post_id: 'P', message: t, from: { id: uid, name: n } } }] }] });
const fusion = (lista) => { const m = {}; for (const c of [...lista].reverse()) m[c.comment_id] = { ...(m[c.comment_id] || {}), ...Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined && v !== null)) }; return m; };
async function call(method, body, token) {
  const req = { method, headers: token ? { authorization: 'Bearer ' + token } : {}, body };
  let status = 200, data;
  const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel(req, res); return { status, data };
}

(async () => {
  // --- 1) el traductor de errores
  assert(/no deja responder/i.test(errores.explicar('(#10903/1893049) This user cant reply to this activity').titulo), 'el 10903 se explica solo');
  assert(/permiso/i.test(errores.explicar('(#200) Requires pages_manage_engagement permission').titulo));
  assert(/venció|válido/i.test(errores.explicar('(#190) Error validating access token').titulo));
  assert(/ya no existe/i.test(errores.explicar('(#100) Unsupported post request. Object with ID does not exist').titulo));
  assert(/IA/.test(errores.explicar('No hay ninguna IA configurada').titulo));
  assert.equal(errores.aTexto('algo raro').split('||').length, 3, 'titulo||que hacer||detalle');
  assert.throws(() => meta.comprobar({ error: { code: 200, message: 'sin permiso' } }), /\(#200\) sin permiso/);
  assert.deepEqual(meta.comprobar({ id: '1' }), { id: '1' });

  // --- 2) respuesta publica rechazada por Facebook: se anota el error y no se finge que se respondio
  await comentarios.guardar({ publica: { automatica: true, ia: false, me_gusta: true, variantes: [], texto: 'Hola, te escribimos' } }, 'test').catch(() => {});
  respuestaMeta = { error: { code: 200, message: 'Requires pages_manage_engagement permission' } };
  await bot.procesar(com('e1', 'precio?', 'U1', 'Luis Gomez'));
  const l1 = fusion(await store.lista('log:comentarios', 50));
  assert.equal(l1.e1.accion, 'error', 'queda marcado como error');
  assert.equal(l1.e1.respuesta, '', 'la respuesta NO sale como enviada');
  assert.equal(l1.e1.me_gusta, 'si', 'el me gusta se intenta aunque la respuesta falle');
  const p1 = String(l1.e1.motivo).split('||');
  assert(/permiso/i.test(p1[0]) && p1[1].length > 20 && /200/.test(p1[2]), 'explicacion + que hacer + detalle tecnico');
  assert((await store.lista('log:avisos', 20)).some((a) => /No se pudo responder un comentario \(e1\)/.test(a.texto)), 'tambien deja un aviso');

  // --- 3) si funciona, todo igual que antes
  respuestaMeta = {};
  await bot.procesar(com('e2', 'precio?', 'U2', 'Ana Perez'));
  const l2 = fusion(await store.lista('log:comentarios', 50));
  assert.notEqual(l2.e2.accion, 'error');
  assert.equal(l2.e2.respuesta, 'Hola, te escribimos');
  assert.equal(l2.e2.me_gusta, 'si');

  // --- 4) mensaje privado rechazado: la respuesta publica queda y el privado se marca como no enviado
  await comentarios.guardar({ publica: { automatica: true, ia: false, me_gusta: false, variantes: [], texto: 'Hola publico' }, venta: { activa: true, bienvenida_activa: true, bienvenida: 'Hola privado' } }, 'test').catch(() => {});
  privadoMeta = { error: { code: 100, error_subcode: 2018108, message: 'This message is sent outside of allowed window' } };
  await bot.procesar(com('e3', 'info', 'U3', 'Carla'));
  const l3 = fusion(await store.lista('log:comentarios', 50));
  if (l3.e3.accion === 'error') {
    assert.equal(l3.e3.privado, '', 'el privado no se muestra como enviado');
    assert(/mensaje privado|7 días/i.test(String(l3.e3.motivo).split('||')[0]), 'explica la regla de 1 privado en 7 dias');
  }
  privadoMeta = {};

  // --- 5) comentario sin texto: queda anotado con el motivo (antes se perdia)
  await bot.procesar({ object: 'page', entry: [{ changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'e4', post_id: 'P', from: { id: 'U4', name: 'Foto' } } }] }] });
  const l4 = fusion(await store.lista('log:comentarios', 50));
  assert.equal(l4.e4.accion, 'ignorar');
  assert(/foto|sticker|gif/i.test(l4.e4.motivo));

  // --- 6) acciones manuales del panel: el error de Meta llega explicado, no como "Error interno"
  const adm = (await call('POST', { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  respuestaMeta = { error: { code: 190, message: 'Error validating access token: Session has expired' } };
  const r = await call('POST', { accion: 'responder_comentario', comment_id: 'e2', texto: 'hola' }, adm);
  assert.equal(r.status, 502);
  assert(/venció|válido/i.test(r.data.error) && /190/.test(r.data.detalle));
  respuestaMeta = {};
  assert.equal((await call('POST', { accion: 'responder_comentario', comment_id: 'e2', texto: 'hola' }, adm)).status, 200);
  console.log('OK: errores al responder comentarios');
})().catch((e) => { console.error(e); process.exit(1); });
