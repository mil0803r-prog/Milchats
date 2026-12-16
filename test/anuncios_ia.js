// Comentarios de anuncios con configuracion propia (producto, respuesta publica y mensaje privado). Viene apagada.
const assert = require('assert');
process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x'; process.env.OPENAI_API_KEY = 'sk-test';
delete process.env.SUPABASE_URL; delete process.env.UPSTASH_REDIS_REST_URL;
const meta = require('../lib/meta');
const publicas = [], privados = [], likes = [];
meta.responderComentario = async (id, t) => { publicas.push([id, t]); return {}; };
meta.mensajePrivadoDesdeComentario = async (id, t) => { privados.push([id, t]); return {}; };
meta.darMeGusta = async (id) => { likes.push(id); return {}; }; meta.ocultarComentario = async () => ({}); meta.perfil = async () => ({ nombre: 'X', foto: '' });
let sistema = '', accionIA = 'responder', privadoIA = 'Hola desde la IA';
global.fetch = async (u, o) => {
  const body = o && o.body ? JSON.parse(o.body) : null;
  if (body && body.messages) sistema = body.messages[0].content;
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ accion: accionIA, mensaje: 'Respuesta publica del anuncio', mensaje_privado: privadoIA, motivo: '' }) } }], usage: {} }), text: async () => '' };
};
const store = require('../lib/store');
const comentarios = require('../lib/comentarios');
const productos = require('../lib/productos');
const an = require('../lib/anunciosia');
const bot = require('../lib/bot');
const ev = (id, post, texto, from, extra) => ({ item: 'comment', verb: 'add', comment_id: id, post_id: post, message: texto, from: { id: from, name: 'Ana Gil' }, ...extra });
const manda = (v) => bot.procesar({ object: 'page', entry: [{ id: 'PAGE', changes: [{ field: 'feed', value: v }] }] });
(async () => {
  await comentarios.guardar({ publica: { automatica: true, ia: false, texto: 'Texto fijo normal', me_gusta: true }, venta: { activa: false } });
  await productos.guardar({ items: [{ nombre: 'Set Llave', activo: true, prompt: 'PROMPT-DEL-SET-LLAVE' }, { nombre: 'Reloj', activo: true }] }, 't');
  const cat = await productos.leer(); const set = cat.items.find((i) => i.nombre === 'Set Llave');
  await store.set('post:PAGE_AD1', { origen: 'anuncio', medio: 'video' }, 3600);
  await store.set('post:PAGE_ORG', { origen: 'organico', medio: 'video' }, 3600);

  // 1) apagado por defecto: un comentario de anuncio se atiende como cualquier otro (texto fijo normal)
  assert.strictEqual((await an.leer()).activo, false, 'viene apagado');
  await manda(ev('c1', 'PAGE_AD1', 'precio', 'U1'));
  assert.strictEqual(publicas[0][1], 'Texto fijo normal', 'apagado: usa lo de siempre');
  assert(!/RESPUESTA PUBLICA DE ESTE ANUNCIO/.test(sistema));

  // 2) encendido con un anuncio del Set Llave: respuesta de la IA, privado fijo, me gusta y producto recordado
  await an.guardar({ activo: true, reglas: [{ nombre: 'Video Set', producto_id: set.id, publicaciones: 'AD1', publica: { prompt: 'Habla del set con cariño', max_palabras: 30, me_gusta: true }, privado: { activo: true, mensaje: 'Hola {nombre} 😊 ¿De qué ciudad nos escribes?' } }] }, 't');
  publicas.length = 0; privados.length = 0; likes.length = 0;
  await manda(ev('c2', 'PAGE_AD1', 'precio', 'U2'));
  assert.strictEqual(publicas[0][1], 'Respuesta publica del anuncio');
  assert.strictEqual(privados[0][1], 'Hola Ana 😊 ¿De qué ciudad nos escribes?', 'privado fijo con el nombre');
  assert.deepStrictEqual(likes, ['c2']);
  assert(/RESPUESTA PUBLICA DE ESTE ANUNCIO \(maximo 30 palabras\)[^]*Habla del set/.test(sistema) && /PROMPT-DEL-SET-LLAVE/.test(sistema), 'la IA recibe el prompt del anuncio y del producto');
  assert.strictEqual(await store.get('prod:U2'), set.id, 'el chat sigue con el producto del anuncio');

  // 3) publicaciones normales (organicas) y otros anuncios que no estan en la lista: no usan esta configuracion
  publicas.length = 0;
  await manda(ev('c3', 'PAGE_ORG', 'precio', 'U3'));
  assert.strictEqual(publicas[0][1], 'Texto fijo normal', 'organica: igual que siempre');
  await store.set('post:PAGE_AD9', { origen: 'anuncio' }, 3600);
  publicas.length = 0;
  await manda(ev('c4', 'PAGE_AD9', 'precio', 'U4'));
  assert.strictEqual(publicas[0][1], 'Texto fijo normal', 'anuncio fuera de la lista: igual que siempre');

  // 4) sin me gusta ni respuesta publica, y mensaje privado escrito por la IA
  await an.guardar({ activo: true, reglas: [{ nombre: 'Todos', publica: { responder: false, me_gusta: false }, privado: { activo: true, mensaje: '' } }] }, 't');
  publicas.length = 0; privados.length = 0; likes.length = 0;
  await manda(ev('c5', 'PAGE_AD1', 'info', 'U5'));
  assert.strictEqual(publicas.length, 0); assert.strictEqual(likes.length, 0);
  assert.strictEqual(privados[0][1], 'Hola desde la IA');

  // 5) limites
  const l = an.limpiar({ activo: 1, reglas: Array.from({ length: 15 }, (_, i) => ({ nombre: 'n' + i, publica: { max_palabras: 999 } })) });
  assert.strictEqual(l.reglas.length, an.TOPES.reglas); assert.strictEqual(l.reglas[0].publica.max_palabras, 40);
  console.log('anuncios_ia OK');
})().catch((e) => { console.error(e); process.exit(1); });
