const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
const store = require('../lib/store');
const meta = require('../lib/meta');
const flujos = require('../lib/flujos');
const comentarios = require('../lib/comentarios');
const panel = require('../api/panel');

const llamadas = [];
let fallaLike = false;
meta.darMeGusta = async (id) => { if (fallaLike) throw new Error('(#200) sin permiso'); llamadas.push(['like', id]); };
meta.responderComentario = async (id, t) => llamadas.push(['resp', id, t]);
meta.mensajePrivadoDesdeComentario = async (id, t) => llamadas.push(['priv', id, t]);
meta.enviarMensaje = async () => {};
meta.perfil = async () => ({ nombre: 'X', foto: '' });
global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{}' } }], usage: {} }), text: async () => '' });
const bot = require('../lib/bot');

async function call(method, body, token) {
  const req = { method, headers: token ? { authorization: 'Bearer ' + token } : {}, body };
  let status = 200, data;
  const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel(req, res); return { status, data };
}
const com = (cid, t, uid, n) => ({ object: 'page', entry: [{ changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: cid, post_id: 'P', message: t, from: { id: uid, name: n } } }] }] });
const fusion = (lista) => { const m = {}; for (const c of [...lista].reverse()) m[c.comment_id] = { ...(m[c.comment_id] || {}), ...c }; return m; };

(async () => {
  const adm = (await call('POST', { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  await call('POST', { accion: 'equipo_agregar', nombre: 'Ana', usuario: 'ana', password: 'secreta123', rol: 'agente' }, adm);
  const ag = (await call('POST', { accion: 'login', usuario: 'ana', password: 'secreta123' })).data.token;

  // 1) me gusta automatico: queda anotado en el comentario
  await comentarios.guardar({ publica: { me_gusta: true, automatica: true, ia: false, variantes: [], texto: 'Hola' } }, 'test').catch(() => {});
  const ini = { id: 'n1', tipo: 'inicio', x: 0, y: 0, modo: 'palabra', palabras: ['precio'], canal: 'comentarios' };
  await flujos.guardar({ carpetas: [], flujos: [{ id: 'f', nombre: 'P', activo: true, nodos: [ini, { id: 'n2', tipo: 'comentario', x: 0, y: 0, texto: 'Te escribimos' }], enlaces: [{ de: 'n1', a: 'n2' }] }] }, 'test');
  await bot.procesar(com('c1', 'precio?', 'U1', 'Luis Gomez'));
  const l1 = fusion(await store.lista('log:comentarios', 50));
  assert.equal(l1.c1.me_gusta, 'si', 'el me gusta automatico se anota');
  // si Facebook rechaza el me gusta, se anota el error y el bot sigue
  fallaLike = true;
  await bot.procesar(com('c2', 'precio otra vez', 'U2', 'Ana Perez'));
  fallaLike = false;
  const l2 = fusion(await store.lista('log:comentarios', 50));
  assert(/^error/.test(l2.c2.me_gusta), 'un me gusta que falla queda marcado');
  assert.equal(l2.c2.respuesta, 'Te escribimos', 'la respuesta sale igual');
  // comentario que llega y no se responde ni se le da me gusta
  await store.push('log:comentarios', { comment_id: 'c3', texto: 'hola', autor: 'Sin Respuesta', autor_id: 'U3', accion: 'ignorar', ts: new Date().toISOString() });

  // 2) masivo: permisos y validaciones
  assert.equal((await call('POST', { accion: 'masivo_comentarios', tipo: 'like', ids: ['c3'] }, ag)).status, 403, 'solo el admin');
  assert.equal((await call('POST', { accion: 'masivo_comentarios', tipo: 'otra', ids: ['c3'] }, adm)).status, 400);
  assert.equal((await call('POST', { accion: 'masivo_comentarios', tipo: 'like', ids: [] }, adm)).status, 400);
  assert.equal((await call('POST', { accion: 'masivo_comentarios', tipo: 'responder', ids: ['c3'], textos: [] }, adm)).status, 400, 'responder necesita texto');

  // 3) me gusta masivo (con un id que no existe)
  llamadas.length = 0;
  const r1 = (await call('POST', { accion: 'masivo_comentarios', tipo: 'like', ids: ['c3', 'zzz'] }, adm)).data;
  assert.equal(r1.resultados.find((x) => x.id === 'c3').ok, true);
  assert.equal(r1.resultados.find((x) => x.id === 'zzz').ok, false, 'no se actua sobre ids ajenos');
  assert.deepEqual(llamadas, [['like', 'c3']]);
  assert.equal(fusion(await store.lista('log:comentarios', 50)).c3.me_gusta, 'si');
  const r1b = (await call('POST', { accion: 'masivo_comentarios', tipo: 'like', ids: ['c3'] }, adm)).data;
  assert.equal(r1b.resultados[0].saltado, true, 'no repite el me gusta enseguida');

  // 4) responder en masivo con variantes y {nombre}; ademas me gusta
  llamadas.length = 0;
  const r2 = (await call('POST', { accion: 'masivo_comentarios', tipo: 'responder', ids: ['c1', 'c2'], textos: ['Hola {nombre}, te escribimos 😊', 'Gracias {nombre} 🙌'], conLike: true }, adm)).data;
  assert(r2.resultados.every((x) => x.ok));
  const resp = llamadas.filter((x) => x[0] === 'resp');
  assert.equal(resp.length, 2);
  assert(resp.find((x) => x[1] === 'c1')[2].includes('Luis'), 'usa el primer nombre');
  assert(resp.find((x) => x[1] === 'c2')[2].includes('Ana'));
  assert(llamadas.some((x) => x[0] === 'like' && x[1] === 'c1'));
  const l3 = fusion(await store.lista('log:comentarios', 80));
  assert.equal(l3.c1.accion, 'manual'); assert.equal(l3.c1.por, 'Administrador');

  // 5) mensaje privado en masivo: queda en el historial del cliente
  llamadas.length = 0;
  await call('POST', { accion: 'masivo_comentarios', tipo: 'privado', ids: ['c3'], textos: ['Hola {nombre}, te escribo por aquí 📩'] }, adm);
  assert.deepEqual(llamadas, [['priv', 'c3', 'Hola Sin, te escribo por aquí 📩']]);
  const hist = await store.get('hist:U3');
  assert(hist && hist.some((h) => h.role === 'assistant' && h.content.includes('te escribo por aquí')));
  console.log('OK: me gusta, estadisticas y acciones masivas de comentarios');
})().catch((e) => { console.error(e); process.exit(1); });
