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
let cuerpoIA = '{"accion":"responder","mensaje":"ia"}';
global.fetch = async () => { usoIA++; return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: cuerpoIA } }], usage: {}, text: 'quiero un flujo de precio' }), text: async () => '' }; };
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
  // ---- formato viejo: se convierte solo
  await store.set('config:flujos', { flujos: [{ id: 'v1', nombre: 'Precio', palabras: ['precio'], canal: 'ambos', respuesta: 'Hola {nombre}\n---\nsegundo', privado: 'priv {nombre}', activo: true }] }, 0);
  const mig = await flujos.listar();
  assert.equal(mig.length, 2, 'un flujo viejo "ambos" se parte en Messenger y comentarios');
  assert(mig.every((f) => f.nodos.length >= 2));
  await store.borrar('config:flujos');

  // ---- validaciones
  const ini = (o) => ({ id: 'n1', tipo: 'inicio', x: 0, y: 0, modo: 'palabra', palabras: ['x'], canal: 'ambos', ...o });
  const msgN = (id, texto) => ({ id, tipo: 'mensaje', x: 0, y: 0, texto });
  assert.throws(() => flujos.limpiar({ flujos: [{ nombre: 'a', nodos: [ini({ palabras: [] })], enlaces: [] }] }), /palabra/);
  assert.throws(() => flujos.limpiar({ flujos: [{ nombre: 'a', nodos: [ini(), msgN('n2', '')], enlaces: [] }] }), /sin texto/);
  assert.throws(() => flujos.limpiar({ flujos: [{ nombre: 'a', nodos: [msgN('n2', 'x')], enlaces: [] }] }), /Inicio/);
  assert.throws(() => flujos.limpiar({ flujos: [{ nombre: 'a', nodos: [ini({ modo: 'tablero', tablero: '' })], enlaces: [] }] }), /tablero/);
  const raro = flujos.limpiar({ flujos: [{ nombre: 'a', nodos: [ini(), msgN('n2', 'x')], enlaces: [{ de: 'n1', a: 'n2' }, { de: 'n1', a: 'n2' }, { de: 'n2', a: 'n2' }, { de: 'n9', a: 'n1' }] }] });
  assert.equal(raro.flujos[0].enlaces.length, 1, 'se descartan enlaces repetidos, a si mismo o a pasos que no existen');

  // ---- panel: solo admin
  const adm = (await call('POST', { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  await call('POST', { accion: 'equipo_agregar', nombre: 'Ana', usuario: 'ana', password: 'secreta123', rol: 'agente' }, adm);
  const ag = (await call('POST', { accion: 'login', usuario: 'ana', password: 'secreta123' })).data.token;
  const L = (id, nombre, nodos, enlaces, extra) => ({ id, nombre, activo: true, carpeta: '', nodos, enlaces, ...extra });
  const F = {
    carpetas: [{ id: 'k1', nombre: 'Colombia' }],
    flujos: [
      L('precio', 'Precio', [ini({ palabras: ['precio', 'cuánto cuesta', 'valor'], canal: 'mensajes' }), msgN('n2', 'Hola {nombre} 😊 El precio te lo doy enseguida\n---\n¿Desde qué ciudad nos escribes?')], [{ de: 'n1', a: 'n2' }]),
      L('precioc', 'Precio comentarios', [ini({ palabras: ['precio'], canal: 'comentarios' }), { id: 'n2', tipo: 'comentario', x: 0, y: 0, texto: 'Hola {nombre} 😊 El precio te lo doy enseguida' }, msgN('n3', 'Hola {nombre}, te escribo por aquí 📩')], [{ de: 'n1', a: 'n2' }, { de: 'n2', a: 'n3' }]),
      L('garantia', 'Garantia', [ini({ palabras: ['garantia'], canal: 'mensajes' }), msgN('n2', 'Tienes garantía.')], [{ de: 'n1', a: 'n2' }]),
      L('apagado', 'Apagado', [ini({ palabras: ['envio'] }), msgN('n2', 'no debe salir')], [{ de: 'n1', a: 'n2' }], { activo: false }),
    ],
  };
  assert.equal((await call('POST', { accion: 'guardar_flujos', flujos: F }, ag)).status, 403);
  assert.equal((await call('POST', { accion: 'guardar_flujos', flujos: { flujos: [{ nombre: 'x', nodos: [], enlaces: [] }] } }, adm)).status, 400);
  assert.equal((await call('POST', { accion: 'guardar_flujos', flujos: F }, adm)).status, 200);
  const g = (await call('GET', undefined, adm)).data;
  assert.equal(g.flujos.flujos.length, 4); assert.equal(g.flujos.carpetas.length, 1);
  assert(g.paisesFlujo.some((p) => p.id === 'colombia'), 'la lista de tableros por pais viene del servidor');
  assert(!('flujos' in (await call('GET', undefined, ag)).data), 'el agente no ve los flujos');

  // ---- messenger: palabra clave -> 2 mensajes, con nombre, sin gastar IA
  await bot.procesar(msg('C1', 'c1', 'Cuánto cuesta?'));
  assert.deepEqual(enviados.map((e) => e[1]), ['Hola Ana 😊 El precio te lo doy enseguida', '¿Desde qué ciudad nos escribes?']);
  assert.equal(usoIA, 0, 'un flujo no usa IA');
  enviados.length = 0;
  await bot.procesar(msg('C1', 'c2', 'tienen GARANTIA?'));
  assert.deepEqual(enviados.map((e) => e[1]), ['Tienes garantía.']);
  enviados.length = 0;
  await bot.procesar(msg('C2', 'c3', 'envio gratis?'));
  assert(!enviados.some((e) => e[1] === 'no debe salir'), 'flujo apagado no responde');

  // ---- comentarios: respuesta publica + un solo mensaje privado; "garantia" es solo Messenger
  enviados.length = 0;
  await bot.procesar(com('k1', 'precio?'));
  assert.deepEqual(enviados, [['com', 'Hola Luis 😊 El precio te lo doy enseguida'], ['priv', 'Hola Luis, te escribo por aquí 📩']]);
  const lc = await store.lista('log:comentarios', 20);
  assert(lc.some((c) => c.comment_id === 'k1' && c.accion === 'privado'));
  enviados.length = 0;
  await bot.procesar(com('k2', 'garantia?'));
  assert(!enviados.some((e) => e[1] === 'Tienes garantía.'), 'flujo solo-Messenger no responde comentarios');

  // ---- pregunta -> respuesta del cliente -> condicion (si / no) -> tablero + humano
  const Q = {
    carpetas: [],
    flujos: [L('encuesta', 'Encuesta', [
      ini({ palabras: ['quiero'], canal: 'mensajes' }),
      { id: 'n2', tipo: 'pregunta', x: 0, y: 0, texto: '¿Cuántas unidades, {nombre}?', variable: 'cantidad' },
      { id: 'n3', tipo: 'condicion', x: 0, y: 0, palabras: ['dos', '2'] },
      msgN('n4', 'Perfecto, {cantidad} unidades 🎉'),
      { id: 'n5', tipo: 'tablero', x: 0, y: 0, destino: 'pais:peru' },
      msgN('n6', 'Entonces una sola 😊'),
    ], [{ de: 'n1', a: 'n2' }, { de: 'n2', a: 'n3' }, { de: 'n3', puerto: 'si', a: 'n4' }, { de: 'n4', a: 'n5' }, { de: 'n3', puerto: 'no', a: 'n6' }])],
  };
  assert.equal((await call('POST', { accion: 'guardar_flujos', flujos: Q }, adm)).status, 200);
  enviados.length = 0;
  await bot.procesar(msg('Q1', 'q1', 'quiero comprar'));
  assert.deepEqual(enviados.map((e) => e[1]), ['¿Cuántas unidades, Ana?'], 'la pregunta espera la respuesta');
  assert(await store.get('fs:Q1'), 'queda esperando');
  enviados.length = 0;
  await bot.procesar(msg('Q1', 'q2', 'dos por favor'));
  assert.deepEqual(enviados.map((e) => e[1]), ['Perfecto, dos por favor unidades 🎉']);
  assert(!(await store.get('fs:Q1')), 'ya no espera');
  assert.equal((await store.get('paisman:Q1')).pais, 'peru', 'el paso Mover a tablero funciona');
  enviados.length = 0;
  await bot.procesar(msg('Q2', 'q3', 'quiero uno'));
  await bot.procesar(msg('Q2', 'q4', 'solo una'));
  assert.deepEqual(enviados.map((e) => e[1]), ['¿Cuántas unidades, Ana?', 'Entonces una sola 😊']);

  // ---- tablero de pais: al decir su ciudad, el cliente pasa a ese tablero y arranca el flujo del pais
  const T = { carpetas: [], flujos: [L('col', 'Colombia', [ini({ modo: 'tablero', tablero: 'colombia', palabras: [] }), msgN('n2', '¡Qué bien, {nombre}! Atendemos {ciudad}, {pais} 🇨🇴'), { id: 'n3', tipo: 'ia', x: 0, y: 0, instrucciones: 'Precios de Colombia: pregunta qué producto quiere.' }], [{ de: 'n1', a: 'n2' }, { de: 'n2', a: 'n3' }])] };
  assert.equal((await call('POST', { accion: 'guardar_flujos', flujos: T }, adm)).status, 200);
  await store.set('bv:T1', 1, 3600);
  enviados.length = 0;
  await bot.procesar(msg('T1', 't1', 'Soy de Bogotá'));
  assert.deepEqual(enviados.map((e) => e[1]), ['¡Qué bien, Ana! Atendemos Bogotá, Colombia 🇨🇴']);
  assert.equal((await store.get('ubic:T1')).pais, 'colombia');
  assert.equal(await store.get('fia:T1'), 'Precios de Colombia: pregunta qué producto quiere.', 'el paso IA deja instrucciones para la conversacion');
  // ---- crear flujo con IA (escrito) y dictado por voz
  const FLUJO_IA = { nombre: 'Precio y cantidad', nota: 'Falta decidir el precio.', nodos: [
    { id: 'n1', tipo: 'inicio', modo: 'palabra', palabras: ['precio'], canal: 'mensajes' },
    { id: 'n2', tipo: 'mensaje', texto: 'Hola {nombre} 😊' },
    { id: 'n3', tipo: 'pregunta', texto: '¿Cuántas unidades quieres?', variable: 'cantidad' },
    { id: 'n4', tipo: 'condicion', palabras: ['dos', '2'] },
    { id: 'n5', tipo: 'tablero', destino: 'col:potencial' },
    { id: 'n6', tipo: 'ia', instrucciones: 'Usa solo los datos del negocio.' },
  ], enlaces: [{ de: 'n1', a: 'n2' }, { de: 'n2', a: 'n3' }, { de: 'n3', a: 'n4' }, { de: 'n4', puerto: 'si', a: 'n5' }, { de: 'n4', puerto: 'no', a: 'n6' }, { de: 'n5', a: 'n6' }] };
  cuerpoIA = JSON.stringify(FLUJO_IA);
  assert.equal((await call('POST', { accion: 'generar_flujo', descripcion: 'cuando pregunten el precio' }, ag)).status, 403, 'el agente no crea flujos');
  assert.equal((await call('POST', { accion: 'generar_flujo', descripcion: 'hola' }, adm)).status, 400, 'texto muy corto');
  const gen = await call('POST', { accion: 'generar_flujo', descripcion: 'cuando pregunten el precio, saluda y pregunta cuantas unidades' }, adm);
  assert.equal(gen.status, 200);
  assert.equal(gen.data.flujo.activo, false, 'el flujo de la IA nace apagado');
  assert.equal(gen.data.flujo.nodos.length, 6);
  const xs = Object.fromEntries(gen.data.flujo.nodos.map((n) => [n.id, n.x]));
  assert(xs.n1 < xs.n2 && xs.n2 < xs.n3 && xs.n3 < xs.n4 && xs.n4 < xs.n5, 'los pasos quedan acomodados de izquierda a derecha');
  assert(gen.data.flujo.enlaces.some((e) => e.de === 'n4' && e.puerto === 'si'));
  // se puede guardar tal cual (activo) una vez que el usuario lo enciende
  const F2 = { carpetas: [], flujos: [{ ...gen.data.flujo, id: 'ia1', activo: true }] };
  assert.equal((await call('POST', { accion: 'guardar_flujos', flujos: F2 }, adm)).status, 200);
  cuerpoIA = '{"nombre":"x","nodos":[]}';
  assert.equal((await call('POST', { accion: 'generar_flujo', descripcion: 'algo sin sentido para la IA' }, adm)).status, 400, 'respuesta invalida de la IA');
  cuerpoIA = '{"accion":"responder","mensaje":"ia"}';
  const voz = await call('POST', { accion: 'transcribir_audio', audio: Buffer.from('abc').toString('base64'), mime: 'audio/webm' }, adm);
  assert.equal(voz.status, 200); assert.equal(voz.data.texto, 'quiero un flujo de precio');
  assert.equal((await call('POST', { accion: 'transcribir_audio', audio: '', mime: 'audio/webm' }, adm)).status, 400);
  assert.equal((await call('POST', { accion: 'transcribir_audio', audio: 'YWJj', mime: 'audio/webm' }, ag)).status, 403);
  // ---- un flujo nuevo, encendido y sin completar, NO se pierde: se guarda apagado y se avisa
  const ini0 = { id: 'n1', tipo: 'inicio', x: 0, y: 0, modo: 'palabra', palabras: '', canal: 'ambos' };
  const R = { carpetas: [], flujos: [
    { id: 'nuevo1', nombre: 'Nuevo flujo', carpeta: '', activo: true, nodos: [ini0], enlaces: [] },
    { id: 'nuevo2', nombre: 'Sin texto', carpeta: '', activo: true, nodos: [{ ...ini0, palabras: ['hola'] }, { id: 'n2', tipo: 'mensaje', x: 300, y: 0, texto: '' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] },
    { id: 'listo1', nombre: 'Completo', carpeta: '', activo: true, nodos: [{ ...ini0, palabras: ['gracias'] }, { id: 'n2', tipo: 'mensaje', x: 300, y: 0, texto: 'De nada' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] },
  ] };
  const rs = await call('POST', { accion: 'guardar_flujos', flujos: R }, adm);
  assert.equal(rs.status, 200, 'guardar ya no rechaza un flujo incompleto');
  assert.deepEqual(rs.data.apagados.map((x) => x.id).sort(), ['nuevo1', 'nuevo2']);
  assert(rs.data.apagados.every((x) => x.motivo && !x.motivo.startsWith('"')), 'cada uno trae su motivo en claro');
  const guard = await flujos.listar();
  assert.equal(guard.length, 3, 'los tres quedaron guardados');
  assert.equal(guard.find((f) => f.id === 'nuevo1').activo, false); assert.equal(guard.find((f) => f.id === 'nuevo2').activo, false);
  assert.equal(guard.find((f) => f.id === 'listo1').activo, true, 'el completo sigue encendido');
  // lo estructural si se rechaza (sin Inicio)
  assert.equal((await call('POST', { accion: 'guardar_flujos', flujos: { flujos: [{ nombre: 'z', activo: true, nodos: [{ id: 'n2', tipo: 'mensaje', texto: 'x' }], enlaces: [] }] } }, adm)).status, 400);
  assert.equal((await flujos.listar()).length, 3, 'un rechazo no borra lo guardado');
  console.log('OK: flujos');
})().catch((e) => { console.error(e); process.exit(1); });
