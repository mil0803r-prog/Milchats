// El mensaje privado de bienvenida SIEMPRE sale al comentar, aunque la IA decida solo responder en publico.
const assert = require('assert');
process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x'; process.env.OPENAI_API_KEY = 'sk-test';
const meta = require('../lib/meta');
const privados = [], publicas = [];
meta.responderComentario = async (id, t) => { publicas.push([id, t]); return {}; };
meta.mensajePrivadoDesdeComentario = async (id, t) => { privados.push([id, t]); return {}; };
meta.darMeGusta = async () => ({}); meta.ocultarComentario = async () => ({}); meta.perfil = async () => ({ nombre: 'X', foto: '' });
// la IA decide SOLO responder en publico (sin privado)
global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"accion":"responder","mensaje":"Hola, mira tu privado"}' } }], usage: {} }), text: async () => '' });
const comentarios = require('../lib/comentarios');
const bot = require('../lib/bot');
const com = (id, n) => ({ object: 'page', entry: [{ id: 'PAGE', changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: id, post_id: 'P', message: 'precio', from: { id: 'U' + id, name: n } } }] }] });
(async () => {
  // con IA + bienvenida activa: el privado sale con el nombre
  await comentarios.guardar({ publica: { automatica: true, ia: true, me_gusta: true }, venta: { activa: true, bienvenida_activa: true, bienvenida: 'Hola {nombre}, ¿desde qué país nos escribes?' } }, 't');
  await bot.procesar(com('p1', 'Milner Rojas'));
  assert.equal(publicas.length, 1, 'respuesta publica de la IA');
  assert.deepEqual(privados, [['p1', 'Hola Milner, ¿desde qué país nos escribes?']], 'el privado sale aunque la IA no lo pidio');
  // con texto fijo igual
  privados.length = 0; publicas.length = 0;
  await comentarios.guardar({ publica: { automatica: true, ia: false, texto: 'Te escribimos 📩', me_gusta: true }, venta: { activa: true, bienvenida_activa: true, bienvenida: 'Hola {nombre}, ¿de dónde nos escribes?' } }, 't');
  await bot.procesar(com('p2', 'Ana Perez'));
  assert.deepEqual(publicas, [['p2', 'Te escribimos 📩']]);
  assert.deepEqual(privados, [['p2', 'Hola Ana, ¿de dónde nos escribes?']]);
  // el privado enviado tambien queda en el chat de Messenger del panel (para poder abrirlo con "Ir al chat")
  const store = require('../lib/store');
  const chat = (await store.lista('log:mensajes', 50)).filter((m) => m.psid === 'Up2');
  assert(chat.length === 1 && chat[0].rol === 'bot' && chat[0].texto === 'Hola Ana, ¿de dónde nos escribes?', 'el privado queda en el chat del panel');
  // el Me gusta queda anotado aparte (no depende de ninguna columna) y si Facebook lo rechaza se ve el motivo
  let r = await comentarios.aplicarLikes([{ comment_id: 'p1' }, { comment_id: 'nada' }]);
  assert.equal(r[0].me_gusta, 'si', 'el me gusta dado se cuenta');
  assert.equal(r[1].me_gusta, undefined, 'sin registro: queda sin me gusta');
  const dar = meta.darMeGusta; meta.darMeGusta = async () => { throw new Error('(#200) falta permiso'); };
  await bot.procesar(com('lk9', 'Eva Lopez'));
  meta.darMeGusta = dar;
  r = await comentarios.aplicarLikes([{ comment_id: 'lk9' }]);
  assert(/^error/.test(r[0].me_gusta), 'si falla, se anota el error: ' + r[0].me_gusta);

  // la misma persona comenta dos veces seguidas: la bienvenida privada sale UNA sola vez
  privados.length = 0;
  await bot.procesar({ object: 'page', entry: [{ id: 'PAGE', changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'dup1', post_id: 'P_1', message: 'precio', from: { id: 'U9', name: 'Ana Perez' } } }] }] });
  await bot.procesar({ object: 'page', entry: [{ id: 'PAGE', changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'dup2', post_id: 'P_1', message: 'precio', from: { id: 'U9', name: 'Ana Perez' } } }] }] });
  assert.equal(privados.length, 1, 'dos comentarios seguidos de la misma persona: un solo privado (' + privados.length + ')');

  // bienvenida apagada: no se manda ningun privado
  privados.length = 0;
  await comentarios.guardar({ venta: { activa: true, bienvenida_activa: false } }, 't');
  await bot.procesar(com('p3', 'Luis'));
  assert.equal(privados.length, 0, 'con la bienvenida apagada no sale privado');
  console.log('OK: el mensaje privado de bienvenida siempre sale al comentar');
})().catch((e) => { console.error(e); process.exit(1); });
