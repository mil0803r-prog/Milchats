// Bienvenida manual + segunda respuesta automatica con un agente de IA que lee la zona del cliente.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
delete process.env.BOT_GUION;
const store = require('../lib/store');
const meta = require('../lib/meta');
const cfg = require('../lib/comentarios');
const enviados = [];
meta.enviarMensaje = async (id, t) => enviados.push(t);
meta.mensajePrivadoDesdeComentario = async (id, t) => enviados.push('PRIV:' + t);
const pubs = [];
meta.responderComentario = async (id, t) => { pubs.push(t); return {}; };
meta.darMeGusta = async () => ({});
const adjuntos = [];
meta.enviarAdjunto = async (id, tipo, url) => { if (url.includes('roto')) throw new Error('no abre'); adjuntos.push([id, tipo, url]); };
meta.perfil = async () => ({ nombre: 'Luis', foto: '' });
let respIA = '', systems = [];
global.fetch = async (u, o) => {
  const b = JSON.parse(o.body); systems.push(b.messages[0].content);
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: respIA } }], usage: {} }), text: async () => '' };
};
const G = (c) => cfg.guardar({ ...c, venta: { bienvenida: 'Bienvenida de prueba', espera_seg: 0, sin_flujo: 'ia', humano_falta: true, ...(c.venta || {}) } }, 't'); // toda prueba parte de una bienvenida configurada en el panel
const bot = require('../lib/bot');
const m = (id, mid, texto) => ({ object: 'page', entry: [{ messaging: [{ sender: { id }, recipient: { id: 'PAGE' }, message: { mid, text: texto } }] }] });
const com = (cid, uid, t) => ({ object: 'page', entry: [{ changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: cid, post_id: 'P', message: t, from: { id: uid, name: 'Luis Gomez' } } }] }] });

(async () => {
  // validacion
  assert.throws(() => cfg.normalizar({ venta: { bienvenida: 'x'.repeat(501) } }), /bienvenida/i);
  assert.throws(() => cfg.normalizar({ venta: { segunda_prompt: 'x'.repeat(3001) } }), /segunda/i);
  assert.equal(cfg.normalizar(null).venta.segunda_ia, true);

  // bienvenida manual propia (Messenger)
  await G({ venta: { bienvenida: '¡Hola! 😊 Bienvenido a MilStore. ¿De qué ciudad o departamento nos escribes?' } });
  await bot.procesar(m('U1', 'm1', 'hola'));
  assert.equal(enviados[0], '¡Hola! 😊 Bienvenido a MilStore. ¿De qué ciudad o departamento nos escribes?');

  // el cliente contesta: el agente lee la zona y responde para esa zona
  respIA = JSON.stringify({ ubicacion: { pais: 'Perú', ciudad: 'Arequipa', departamento: 'Arequipa' }, accion: 'responder', mensaje: 'Perfecto, Arequipa 🇵🇪 Entregamos en 3 a 5 días y pagas al recibir. ¿Cuántas unidades quieres?' });
  await bot.procesar(m('U1', 'm2', 'Soy de Arequipa'));
  assert(enviados[1].includes('Arequipa') && enviados[1].includes('pagas al recibir'), 'segunda respuesta por zona');
  assert(systems[0].includes('SEGUNDA RESPUESTA') || systems[0].includes('DE DONDE ES'), 'usa el agente de la segunda respuesta');
  const u = await store.get('ubic:U1');
  assert.equal(u.ciudad, 'Arequipa'); assert.equal(u.pais, 'peru'); assert(await store.get('seg:U1'));

  // despues sigue la IA normal (no repite la segunda respuesta)
  systems = []; respIA = '{"accion":"responder","mensaje":"normal"}';
  await bot.procesar(m('U1', 'm3', 'cuanto cuesta?'));
  assert(systems[0].includes('UBICACION DEL CLIENTE') && !systems[0].includes('DE DONDE ES'), 'despues vuelve a la IA normal');

  // no dice de donde es: el agente vuelve a preguntar y no marca la segunda respuesta como hecha
  await bot.procesar(m('U2', 'n1', 'hola'));
  respIA = JSON.stringify({ ubicacion: null, accion: 'responder', mensaje: '¿Me dices tu ciudad o departamento? 😊' });
  await bot.procesar(m('U2', 'n2', 'cuanto cuesta'));
  assert(enviados[enviados.length - 1].includes('ciudad o departamento'));
  assert(!(await store.get('seg:U2')), 'sigue esperando la zona');
  respIA = JSON.stringify({ ubicacion: { pais: 'Ecuador', ciudad: 'Cuenca', departamento: 'Azuay' }, accion: 'responder', mensaje: 'Cuenca 🇪🇨 llegamos en 2 a 4 días.' });
  await bot.procesar(m('U2', 'n3', 'de cuenca'));
  assert(enviados[enviados.length - 1].includes('Cuenca') && await store.get('seg:U2'));

  // zona sin dato: pasa a una persona
  await bot.procesar(m('U3', 'p1', 'hola'));
  respIA = JSON.stringify({ ubicacion: { pais: 'Guatemala', ciudad: 'Flores', departamento: 'Petén' }, accion: 'humano', mensaje: 'Lo confirmo con el equipo y te escribimos enseguida 🙌', motivo: 'sin dato de Petén' });
  await bot.procesar(m('U3', 'p2', 'Flores, Petén'));
  assert(await store.get('humano:U3'), 'se pausa para que lo atienda una persona');

  // la bienvenida tambien se usa como mensaje privado a quien comenta, y luego responde el agente
  enviados.length = 0;
  await bot.procesar(com('C1', 'U4', 'precio?'));
  assert(enviados.some((t) => t === 'PRIV:' + '¡Hola! 😊 Bienvenido a MilStore. ¿De qué ciudad o departamento nos escribes?'), 'bienvenida por privado');
  respIA = JSON.stringify({ ubicacion: { pais: 'México', ciudad: 'Guadalajara', departamento: 'Jalisco' }, accion: 'responder', mensaje: 'Guadalajara 🇲🇽 envío en 2 a 4 días.' });
  await bot.procesar(m('U4', 'q1', 'Guadalajara, Jalisco'));
  assert(enviados[enviados.length - 1].includes('Guadalajara'));

  // segunda con IA apagada: no hay agente de la segunda respuesta ni texto fijo por pais; sigue la IA normal
  await G({ venta: { segunda_ia: false, bienvenida: 'Bienvenida X' } });
  await bot.procesar(m('U5', 'r1', 'hola'));
  systems = []; respIA = '{"accion":"responder","mensaje":"normal"}'; enviados.length = 0;
  await bot.procesar(m('U5', 'r2', 'Desde Lima'));
  assert(systems.length === 1 && !systems[0].includes('DE DONDE ES'), 'sin agente: responde la IA normal');
  assert.deepEqual(enviados, ['normal'], 'no se envia ningun texto por pais');
  assert.equal((await store.get('ubic:U5')).pais, 'peru', 'el pais se guarda igual');
  // agentes especialistas por paso: se validan y llegan a la IA segun donde estan
  assert.throws(() => cfg.normalizar({ venta: { agentes: [{ nombre: 'x', instrucciones: '' }] } }), /necesita nombre e instrucciones/);
  assert.throws(() => cfg.normalizar({ venta: { agentes: Array.from({ length: 13 }, (_, i) => ({ nombre: 'a' + i, instrucciones: 'x' })) } }), /hasta 12/);
  assert.throws(() => cfg.normalizar({ venta: { agentes: [{ nombre: 'x', instrucciones: 'y'.repeat(1501) }] } }), /Instrucciones/);
  const dos = cfg.normalizar({ venta: { agentes: [{ id: 'dup', nombre: 'A', donde: 'cierre', instrucciones: 'i' }, { id: 'dup', nombre: 'B', donde: 'zzz', instrucciones: 'j', activo: false }] } }).venta.agentes;
  assert.equal(new Set(dos.map((a) => a.id)).size, 2, 'ids unicos'); assert.equal(dos[1].donde, 'cierre'); assert.equal(dos[1].activo, false);
  await G({ venta: { segunda_ia: true, agentes: [
    { id: 'v1', nombre: 'Validar dirección', donde: 'cierre', instrucciones: 'REVISA-QUE-LA-DIRECCION-TENGA-REFERENCIA' },
    { id: 'v2', nombre: 'Pedir barrio', donde: 'segunda', instrucciones: 'PIDE-EL-BARRIO' },
    { id: 'v3', nombre: 'Apagado', donde: 'cierre', instrucciones: 'NO-DEBE-SALIR', activo: false },
  ] } });
  await bot.procesar(m('W1', 'w1', 'hola'));
  systems = []; respIA = JSON.stringify({ ubicacion: { pais: 'Perú', ciudad: 'Lima', departamento: 'Lima' }, accion: 'responder', mensaje: 'Lima 🇵🇪 llegamos.' });
  await bot.procesar(m('W1', 'w2', 'Lima'));
  assert(systems[0].includes('PIDE-EL-BARRIO') && systems[0].includes('Pedir barrio'), 'el agente de la segunda respuesta llega a la IA');
  assert(!systems[0].includes('REVISA-QUE-LA-DIRECCION'), 'el de cierre no va en la segunda respuesta');
  systems = []; respIA = '{"accion":"responder","mensaje":"ok"}';
  await bot.procesar(m('W1', 'w3', 'quiero comprar 2'));
  assert(systems[0].includes('REVISA-QUE-LA-DIRECCION-TENGA-REFERENCIA') && systems[0].includes('Validar dirección'), 'el agente de cierre llega a la IA de venta');
  assert(!systems[0].includes('NO-DEBE-SALIR') && !systems[0].includes('PIDE-EL-BARRIO'), 'agentes apagados o de otro paso no se mezclan');
  assert(cfg.AGENTES_PLANTILLA.direccion.instrucciones.length > 50 && Object.keys(cfg.AGENTES_PLANTILLA).length >= 5, 'hay plantillas');
  // imagenes o videos con la segunda respuesta
  assert.throws(() => cfg.normalizar({ venta: { medios: [{ tipo: 'imagen', url: 'http://sinhttps.com/a.jpg' }] } }), /https/);
  assert.throws(() => cfg.normalizar({ venta: { medios: [{ tipo: 'imagen', url: 'javascript:alert(1)' }] } }), /https/);
  assert.throws(() => cfg.normalizar({ venta: { medios: Array.from({ length: 6 }, () => ({ url: 'https://a.com/x.jpg' })) } }), /hasta 5/);
  const MEDIOS_PE = [
    { id: 'i1', tipo: 'imagen', url: 'https://cdn.ejemplo.com/producto.jpg', texto: 'Así luce 😍' },
    { id: 'i2', tipo: 'video', url: 'https://cdn.ejemplo.com/roto.mp4' },
    { id: 'i3', tipo: 'video', url: 'https://cdn.ejemplo.com/uso.mp4', activo: false },
    { id: 'i4', tipo: 'video', url: 'https://cdn.ejemplo.com/demo.mp4' },
  ];
  // Los archivos de la etapa "reconocer el pais" ya no son generales: cada pais lleva los suyos.
  await G({ venta: { segunda_ia: true, agentes: [], medios: MEDIOS_PE } });
  await bot.procesar(m('M0', 'y1', 'hola'));
  adjuntos.length = 0;
  respIA = JSON.stringify({ ubicacion: { pais: 'Perú', ciudad: 'Lima', departamento: 'Lima' }, accion: 'responder', mensaje: 'Lima 🇵🇪 llegamos en 3 días.' });
  await bot.procesar(m('M0', 'y2', 'Lima'));
  assert.equal(adjuntos.length, 0, 'los archivos generales ya no se envian: cada pais lleva los suyos');
  await G({ venta: { segunda_ia: true, agentes: [], medios: [], paises: { peru: { activo: true, mensaje: '', medios: MEDIOS_PE } } } });
  await bot.procesar(m('M1', 'x1', 'hola'));
  adjuntos.length = 0; enviados.length = 0;
  respIA = JSON.stringify({ ubicacion: null, accion: 'responder', mensaje: '¿De qué ciudad?' });
  await bot.procesar(m('M1', 'x2', 'precio?'));
  assert.equal(adjuntos.length, 0, 'sin entender la zona no se envian archivos');
  respIA = JSON.stringify({ ubicacion: { pais: 'Perú', ciudad: 'Lima', departamento: 'Lima' }, accion: 'responder', mensaje: 'Lima 🇵🇪 llegamos en 3 días.' });
  await bot.procesar(m('M1', 'x3', 'Lima'));
  assert.deepEqual(adjuntos.map((a) => a[2]), ['https://cdn.ejemplo.com/producto.jpg', 'https://cdn.ejemplo.com/demo.mp4'], 'envia los activos y salta el que falla y el apagado');
  assert(enviados.includes('Así luce 😍'), 'texto que acompaña');
  const log = (await store.lista('log:mensajes')).filter((x) => x.psid === 'M1' && x.rol === 'bot').map((x) => x.texto);
  assert(log.some((t) => t.startsWith('[[u:imagen:https://cdn.ejemplo.com/producto.jpg]]')), 'queda en el chat del panel');
  // el panel lo entrega como media
  const panel = require('../api/panel');
  const call = async (method, body, token) => { let data; const res = { setHeader() {}, status() { return res; }, json(o) { data = o; return res; }, end() { return res; } }; await panel({ method, headers: token ? { authorization: 'Bearer ' + token } : {}, body }, res); return data; };
  const tk = (await call('POST', { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).token;
  const ms = (await call('GET', undefined, tk)).mensajes.filter((x) => x.psid === 'M1' && x.media);
  assert(ms.length >= 1 && ms[0].media.tipo && ms[0].media.url.startsWith('https://cdn.ejemplo.com/'), 'el panel muestra la imagen enviada');
  // variaciones de la bienvenida con IA
  {
    const ai = require('../lib/ai');
    respIA = JSON.stringify({ variaciones: ['Hola! 😊 ¿De qué ciudad eres?', 'Hola! 😊 ¿De qué ciudad eres?', 'x'.repeat(600), '', 'Buenas 👋 cuéntame, ¿desde qué ciudad nos escribes?', 'Original'] });
    const v = await ai.variaciones('Original', 4, 500);
    assert.deepEqual(v, ['Hola! 😊 ¿De qué ciudad eres?', 'Buenas 👋 cuéntame, ¿desde qué ciudad nos escribes?'], 'sin repetidas, vacias, muy largas ni iguales al original');
    respIA = '{"variaciones":[]}';
    await assert.rejects(() => ai.variaciones('Original', 4, 500), /no devolvio/);
    await assert.rejects(() => ai.variaciones('  ', 4, 500), /Escribe primero/);
    // panel: solo admin
    const llamar = async (body, token) => { let status = 200, data; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } }; await require('../api/panel')({ method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body }, res); return { status, data }; };
    const adm = (await llamar({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
    await llamar({ accion: 'equipo_agregar', nombre: 'Zoe', usuario: 'zoe', password: 'secreta123', rol: 'agente' }, adm);
    const ag = (await llamar({ accion: 'login', usuario: 'zoe', password: 'secreta123' })).data.token;
    respIA = JSON.stringify({ variaciones: ['Una ✨', 'Otra 🌎'] });
    assert.equal((await llamar({ accion: 'generar_variaciones', texto: 'Hola' }, ag)).status, 403);
    assert.equal((await llamar({ accion: 'generar_variaciones', texto: '' }, adm)).status, 400);
    assert.deepEqual((await llamar({ accion: 'generar_variaciones', texto: 'Hola' }, adm)).data.variaciones, ['Una ✨', 'Otra 🌎']);
    // guardar y rotar
    assert.throws(() => cfg.normalizar({ venta: { bienvenida_variantes: Array.from({ length: 9 }, (_, i) => 'v' + i) } }), /hasta 8/);
    assert.throws(() => cfg.normalizar({ venta: { bienvenida_variantes: ['x'.repeat(501)] } }), /Variacion 1/);
    await G({ venta: { bienvenida: 'Principal', bienvenida_variantes: ['Var A', 'Var B'], segunda_ia: false, medios: [], agentes: [] } });
    const c = await cfg.leer(); const real = Math.random;
    const vistos = new Set();
    for (const r of [0, 0.4, 0.7, 0.99]) { Math.random = () => r; vistos.add(cfg.elegirBienvenida(c, 'defecto')); }
    Math.random = real;
    assert.deepEqual([...vistos].sort(), ['Principal', 'Var A', 'Var B'], 'rota entre la principal y las variaciones');
    assert.equal(cfg.elegirBienvenida({ venta: { bienvenida: '', bienvenida_variantes: [] } }, 'defecto'), 'defecto');
    Math.random = () => 0.99; enviados.length = 0;
    await bot.procesar(m('R1', 'rr1', 'hola'));
    Math.random = real;
    assert.equal(enviados[0], 'Var B', 'el bot envia la variacion elegida');
  }
  // respuesta publica fija editable, con variaciones
  assert.throws(() => cfg.normalizar({ publica: { texto: 'x'.repeat(301) } }), /pública|publica/i);
  assert.throws(() => cfg.normalizar({ publica: { texto_variantes: ['x'.repeat(301)] } }), /Variacion 1/);
  assert.throws(() => cfg.normalizar({ publica: { texto_variantes: Array.from({ length: 9 }, (_, i) => 'v' + i) } }), /hasta 8/);
  await G({ publica: { automatica: true, ia: false, texto: 'Principal pública ✨', texto_variantes: ['Variación P1 😊', 'Variación P2 📩'] }, venta: { activa: false } });
  const c2 = await cfg.leer(); const real2 = Math.random; const vp = new Set();
  for (const r of [0, 0.5, 0.99]) { Math.random = () => r; vp.add(cfg.elegirPublica(c2, 'defecto')); }
  Math.random = real2;
  assert.deepEqual([...vp].sort(), ['Principal pública ✨', 'Variación P1 😊', 'Variación P2 📩'].sort());
  assert.equal(cfg.elegirPublica({ publica: { texto: '', texto_variantes: [] } }, 'defecto'), 'defecto');
  pubs.length = 0; Math.random = () => 0.99;
  await bot.procesar(com('PB1', 'UP1', 'precio?'));
  Math.random = real2;
  assert.deepEqual(pubs, ['Variación P2 📩'], 'el comentario se responde con la variacion elegida');
  // el panel la entrega al administrador y respeta el maximo al generar
  {
    const llamar = async (body, token) => { let status = 200, data; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } }; await require('../api/panel')({ method: 'POST', headers: { authorization: 'Bearer ' + token }, body }, res); return { status, data }; };
    const adm2 = (await llamar({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' }, 'x')).data.token;
    assert.equal((await llamar({ accion: 'generar_variaciones', texto: 'y'.repeat(120), max: 100 }, adm2)).status, 400, 'respeta el maximo del campo');
  }
  // pais validado por el agente: Colombia no esta en ciudades.json, queda con pais normalizado para el tablero por pais
  {
    await G({ venta: { segunda_ia: true, agentes: [{ id: 'p1', nombre: 'Validar ciudad, departamento y país', donde: 'segunda', instrucciones: 'VALIDA-CIUDAD-DEPARTAMENTO-Y-PAIS' }], medios: [] } });
    await bot.procesar(m('K1', 'k1', 'hola'));
    systems = [];
    respIA = JSON.stringify({ ubicacion: { pais: 'Colombia', ciudad: 'Medellín', departamento: 'Antioquia' }, accion: 'responder', mensaje: 'Medellín 🇨🇴 te cuento.' });
    await bot.procesar(m('K1', 'k2', 'Medellín'));
    const u = await store.get('ubic:K1');
    assert.equal(u.pais, 'colombia'); assert.equal(u.bandera, '🇨🇴'); assert.equal(u.nombre, 'Colombia'); assert.equal(u.departamento, 'Antioquia');
    assert(systems[0].includes('VALIDA-CIUDAD-DEPARTAMENTO-Y-PAIS'), 'la instruccion del agente llega a la IA');
    assert(systems[0].includes('mas de un pais') && systems[0].includes('De que pais eres'), 'regla de ciudades en varios paises');
    // ciudad ambigua: el agente pregunta el pais y no se da por hecha la segunda respuesta
    await bot.procesar(m('K2', 'k3', 'hola'));
    respIA = JSON.stringify({ ubicacion: null, accion: 'responder', mensaje: 'Cuenca existe en varios países 😊 ¿De qué país eres?' });
    await bot.procesar(m('K2', 'k4', 'Cuenca'));
    assert(enviados[enviados.length - 1].includes('¿De qué país eres?'));
    assert(!(await store.get('seg:K2')) && !(await store.get('ubic:K2')), 'sin pais no hay ubicacion ni tablero');
    respIA = JSON.stringify({ ubicacion: { pais: 'Ecuador', ciudad: 'Cuenca', departamento: 'Azuay' }, accion: 'responder', mensaje: 'Cuenca 🇪🇨 llegamos en 2 a 4 días.' });
    await bot.procesar(m('K2', 'k5', 'de Ecuador'));
    assert.equal((await store.get('ubic:K2')).pais, 'ecuador');
    assert(cfg.AGENTES_PLANTILLA.pais && cfg.AGENTES_PLANTILLA.pais.instrucciones.includes('¿De qué país eres?'), 'plantilla de validar pais');
  }
  // Mejorar con IA las instrucciones de un agente
  {
    const ai = require('../lib/ai');
    respIA = JSON.stringify({ texto: 'Objetivo: validar ubicación.\n1. Pregunta el país si hay varias ciudades iguales.' });
    assert.equal(await ai.mejorar('valida la ciudad', { nombre: 'Validar', donde: 'segunda' }), 'Objetivo: validar ubicación.\n1. Pregunta el país si hay varias ciudades iguales.');
    assert(systems[systems.length - 1].includes('tablero de un pais'), 'el prompt conserva lo del tablero por pais');
    respIA = JSON.stringify({ texto: 'a\n' + 'b'.repeat(900) + '\n' + 'c'.repeat(900) });
    assert((await ai.mejorar('x', { max: 1500 })).length <= 1500, 'respeta el maximo');
    respIA = '{"texto":""}';
    await assert.rejects(() => ai.mejorar('x'), /no devolvio/);
    await assert.rejects(() => ai.mejorar('  '), /Escribe primero/);
    const llamar = async (body, token) => { let status = 200, data; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } }; await require('../api/panel')({ method: 'POST', headers: { authorization: 'Bearer ' + token }, body }, res); return { status, data }; };
    const adm3 = (await llamar({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' }, 'x')).data.token;
    const ag3 = (await llamar({ accion: 'login', usuario: 'zoe', password: 'secreta123' }, 'x')).data.token;
    respIA = JSON.stringify({ texto: 'Mejorado' });
    assert.equal((await llamar({ accion: 'mejorar_instrucciones', texto: 'hola' }, ag3)).status, 403);
    assert.equal((await llamar({ accion: 'mejorar_instrucciones', texto: '' }, adm3)).status, 400);
    assert.equal((await llamar({ accion: 'mejorar_instrucciones', texto: 'valida' , nombre: 'A', donde: 'segunda' }, adm3)).data.texto, 'Mejorado');
  }
  console.log('OK: bienvenida y segunda respuesta');
})().catch((e) => { console.error(e); process.exit(1); });
