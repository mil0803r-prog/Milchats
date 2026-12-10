const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
process.env.BOT_GUION = '1';
const store = require('../lib/store');
const meta = require('../lib/meta');
const flujos = require('../lib/flujos');
const panel = require('../api/panel');

const enviados = [];
meta.enviarMensaje = async (id, t) => enviados.push(['msg', t]);
meta.responderComentario = async (id, t) => enviados.push(['com', t]);
meta.mensajePrivadoDesdeComentario = async (id, t) => enviados.push(['priv', t]);
meta.perfil = async () => ({ nombre: 'Ana Perez', foto: '' });
let usoIA = 0;
global.fetch = async () => { usoIA++; return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"accion":"responder","mensaje":"ia"}' } }], usage: {} }), text: async () => '' }; };
const bot = require('../lib/bot');

async function call(method, body, token) {
  const req = { method, headers: token ? { authorization: 'Bearer ' + token } : {}, body };
  let status = 200, data;
  const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel(req, res); return { status, data };
}
const msg = (id, mid, t) => ({ object: 'page', entry: [{ messaging: [{ sender: { id }, recipient: { id: 'PAGE' }, message: { mid, text: t } }] }] });
const com = (cid, t) => ({ object: 'page', entry: [{ changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: cid, post_id: 'P', message: t, from: { id: 'U9', name: 'Luis Gomez' } } }] }] });

(async () => {
  // validaciones
  assert.throws(() => flujos.limpiar([{ nombre: 'a', palabras: '', respuesta: 'x' }]), /palabra/);
  assert.throws(() => flujos.limpiar([{ nombre: 'a', palabras: 'x', respuesta: '' }]), /responder/);
  assert.throws(() => flujos.limpiar([{ nombre: 'a', palabras: 'x', respuesta: 'y'.repeat(2000) }]), /supera/);

  // panel: solo admin
  const adm = (await call('POST', { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  await call('POST', { accion: 'equipo_agregar', nombre: 'Ana', usuario: 'ana', password: 'secreta123', rol: 'agente' }, adm);
  const ag = (await call('POST', { accion: 'login', usuario: 'ana', password: 'secreta123' })).data.token;
  const F = [
    { nombre: 'Precio', palabras: 'precio, cuánto cuesta, valor', canal: 'ambos', respuesta: 'Hola {nombre} 😊 El precio te lo doy enseguida\n---\n¿Desde qué ciudad nos escribes?', privado: 'Hola {nombre}, te escribo por aquí 📩', activo: true },
    { nombre: 'Garantia', palabras: 'garantia', canal: 'mensajes', respuesta: 'Tienes garantía.', activo: true },
    { nombre: 'Apagado', palabras: 'envio', canal: 'ambos', respuesta: 'no debe salir', activo: false },
  ];
  assert.equal((await call('POST', { accion: 'guardar_flujos', flujos: F }, ag)).status, 403);
  assert.equal((await call('POST', { accion: 'guardar_flujos', flujos: [{ nombre: 'x', palabras: '', respuesta: 'y' }] }, adm)).status, 400);
  assert.equal((await call('POST', { accion: 'guardar_flujos', flujos: F }, adm)).status, 200);
  assert.equal((await call('GET', undefined, adm)).data.flujos.length, 3);
  assert(!('flujos' in (await call('GET', undefined, ag)).data), 'el agente no ve los flujos');

  // messenger: palabra clave -> 2 mensajes, con nombre, sin gastar IA
  await bot.procesar(msg('C1', 'c1', 'Cuánto cuesta?'));
  assert.deepEqual(enviados.map((e) => e[1]), ['Hola Ana 😊 El precio te lo doy enseguida', '¿Desde qué ciudad nos escribes?']);
  assert.equal(usoIA, 0, 'un flujo no usa IA');
  // solo-mensajes y apagado
  enviados.length = 0;
  await bot.procesar(msg('C1', 'c2', 'tienen GARANTIA?'));
  assert.deepEqual(enviados.map((e) => e[1]), ['Tienes garantía.']);
  enviados.length = 0;
  await bot.procesar(msg('C2', 'c3', 'envio gratis?'));
  assert(!enviados.some((e) => e[1] === 'no debe salir'), 'flujo apagado no responde');

  // comentarios: respuesta publica (1er mensaje) + privado; "garantia" es solo mensajes -> no aplica
  enviados.length = 0;
  await bot.procesar(com('k1', 'precio?'));
  assert.deepEqual(enviados, [['com', 'Hola Luis 😊 El precio te lo doy enseguida'], ['priv', 'Hola Luis, te escribo por aquí 📩']]);
  const lc = await store.lista('log:comentarios', 20);
  assert(lc.some((c) => c.comment_id === 'k1' && c.accion === 'privado'));
  enviados.length = 0;
  await bot.procesar(com('k2', 'garantia?'));
  assert(!enviados.some((e) => e[1] === 'Tienes garantía.'), 'flujo solo-mensajes no responde comentarios');
  console.log('OK: flujos');
})().catch((e) => { console.error(e); process.exit(1); });
