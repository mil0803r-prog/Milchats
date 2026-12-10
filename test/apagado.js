const assert = require('assert');
process.env.BOT_GUION = '0';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ID = 'PAGE';
process.env.DASHBOARD_PASSWORD = 'pw';
const store = require('../lib/store');
const meta = require('../lib/meta');
const bot = require('../lib/bot');

const enviados = [];
meta.enviarMensaje = async (id, t) => enviados.push(['msg', id, t]);
meta.responderComentario = async (id, t) => enviados.push(['com', id, t]);
meta.mensajePrivadoDesdeComentario = async (id, t) => enviados.push(['priv', id, t]);
meta.perfil = async () => null;
global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"accion":"responder","mensaje":"hola"}' } }], usage: {} }), text: async () => '' });

const msg = (mid, texto) => ({ object: 'page', entry: [{ messaging: [{ sender: { id: 'U1' }, recipient: { id: 'PAGE' }, message: { mid, text: texto } }] }] });
const com = (cid, texto) => ({ object: 'page', entry: [{ changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: cid, post_id: 'P', message: texto, from: { id: 'U2', name: 'Ana' } } }] }] });

(async () => {
  assert.strictEqual(await bot.botActivo(), true, 'por defecto encendido');

  await store.set('bot:apagado', { por: 'x' }, 0);
  assert.strictEqual(await bot.botActivo(), false);
  await bot.procesar(msg('m1', 'hola precio'));
  await bot.procesar(com('c1', 'precio'));
  assert.strictEqual(enviados.length, 0, 'apagado: no debe enviar nada');
  const lm = await store.lista('log:mensajes', 50);
  assert(lm.some((m) => m.rol === 'cliente' && m.texto === 'hola precio'), 'el mensaje se guarda aunque este apagado');
  const lc = await store.lista('log:comentarios', 50);
  assert(lc.some((c) => c.comment_id === 'c1' && c.accion === 'apagado'), 'el comentario se guarda como apagado');

  await store.borrar('bot:apagado');
  await bot.procesar(msg('m2', 'otra vez'));
  assert(enviados.length > 0, 'encendido: vuelve a responder');
  console.log('OK: boton apagar bot');
})().catch((e) => { console.error(e); process.exit(1); });
