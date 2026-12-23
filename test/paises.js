// Flujos por pais: el cliente responde un departamento o ciudad, el bot lo ubica en el tablero de su pais
// y envia el mensaje, las imagenes y las instrucciones configuradas para ese pais.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.PAGE_ACCESS_TOKEN = 'x';
process.env.OPENAI_API_KEY = 'sk-test-0000';
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY;
delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN;

const store = require('../lib/store');
const meta = require('../lib/meta');
const ai = require('../lib/ai');
const comentarios = require('../lib/comentarios');
const tablero = require('../lib/tablero');
const panel = require('../api/panel');

const enviados = [], adjuntos = [];
meta.enviarMensaje = async (id, t) => { enviados.push(t); };
meta.enviarAdjunto = async (id, tipo, url) => { adjuntos.push(url); };
meta.perfil = async () => ({ nombre: 'Ana Gómez' });
let respIA = '{"accion":"responder","mensaje":"ok ia"}', systems = [], llamadasIA = 0;
global.fetch = async (u, o) => {
  llamadasIA++;
  const b = JSON.parse(o.body); systems.push(b.messages[0].content);
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: respIA } }], usage: {} }), text: async () => '' };
};
const bot = require('../lib/bot');
const m = (id, mid, texto) => ({ object: 'page', entry: [{ messaging: [{ sender: { id }, recipient: { id: 'PAGE' }, message: { mid, text: texto } }] }] });
const G = (v) => comentarios.guardar({ venta: { bienvenida: 'Hola 👋 ¿Desde dónde nos escribes?', ...v } }, 'test');
const limpiar = () => { enviados.length = 0; adjuntos.length = 0; systems = []; llamadasIA = 0; };

const COL = { activo: true, mensaje: '¡Perfecto, {nombre}! 🇨🇴 Te atendemos en {pais} ({ciudad}), pago contra entrega.', prompt: 'PRECIOS-DE-COLOMBIA-EN-COP', medios: [{ id: 'c1', tipo: 'imagen', url: 'https://cdn.ejemplo.com/col.jpg', texto: 'Así luce', activo: true }] };

(async () => {
  // --- normalizacion
  const n = comentarios.normalizar({ venta: { paises: { colombia: COL, peru: { mensaje: '', prompt: '', medios: [] } }, pais_pregunta: '¿De qué país eres?' } });
  assert.deepStrictEqual(Object.keys(n.venta.paises), ['colombia'], 'un pais sin nada configurado no se guarda');
  assert.throws(() => comentarios.normalizar({ venta: { paises: { 'Mal Pais!': COL } } }), /Pais no valido/);
  assert.throws(() => comentarios.normalizar({ venta: { paises: { colombia: { mensaje: 'x'.repeat(900) } } } }), /tope/);
  assert.strictEqual(comentarios.flujoPais(n, 'colombia').prompt, 'PRECIOS-DE-COLOMBIA-EN-COP');
  assert.strictEqual(comentarios.flujoPais(n, 'peru'), null);

  // --- Cundinamarca sin IA: se ubica en Colombia y se envia el flujo de Colombia
  await G({ segunda_ia: false, pais_pregunta: '¿De qué país eres? 🌎', paises: { colombia: COL } });
  await bot.procesar(m('K1', 'k1', 'hola'));
  assert.strictEqual(enviados[0], 'Hola 👋 ¿Desde dónde nos escribes?');
  limpiar();
  await bot.procesar(m('K1', 'k2', 'Cundinamarca'));
  assert.deepStrictEqual(enviados, ['¡Perfecto, Ana Gómez! 🇨🇴 Te atendemos en Colombia (Cundinamarca), pago contra entrega.', 'Así luce']);
  assert.deepStrictEqual(adjuntos, ['https://cdn.ejemplo.com/col.jpg']);
  assert.strictEqual(llamadasIA, 0, 'el reconocimiento por departamento no gasta IA');
  const u = await store.get('ubic:K1');
  assert.strictEqual(u.pais, 'colombia'); assert.strictEqual(u.departamento, 'Cundinamarca'); assert(await store.get('seg:K1'));

  // el tablero lo pone en Colombia
  const t = await tablero.calcular({ ids: ['K1'], mensajes: [{ psid: 'K1', rol: 'cliente' }], comentarios: [], pedidos: [], pausas: {} });
  assert.strictEqual(t.paisId.K1, 'colombia'); assert.strictEqual(t.col.K1, 'potencial');

  // despues, la IA conversa con las instrucciones de Colombia
  limpiar();
  await bot.procesar(m('K1', 'k3', '¿cuánto cuesta?'));
  assert.strictEqual(llamadasIA, 1);
  assert(systems[0].includes('INSTRUCCIONES PARA CLIENTES DE COLOMBIA') && systems[0].includes('PRECIOS-DE-COLOMBIA-EN-COP'), 'la IA recibe el prompt del pais');
  assert.deepStrictEqual(enviados, ['ok ia']);

  // un cliente de otro pais (sin flujo propio) no recibe las instrucciones de Colombia
  await bot.procesar(m('K2', 'q1', 'hola'));
  limpiar();
  await bot.procesar(m('K2', 'q2', 'Soy de Lima'));
  assert((await store.get('ubic:K2')).pais === 'peru');
  limpiar();
  await bot.procesar(m('K2', 'q3', 'precio?'));
  assert(!systems[0].includes('PRECIOS-DE-COLOMBIA-EN-COP'), 'solo el flujo de su pais');

  // --- nombre repetido en varios paises: pregunta de que pais y espera
  await bot.procesar(m('K3', 'a1', 'hola'));
  limpiar();
  await bot.procesar(m('K3', 'a2', 'Amazonas'));
  assert.deepStrictEqual(enviados, ['¿De qué país eres? 🌎']);
  assert(!(await store.get('seg:K3')), 'sigue esperando el pais');
  assert(!(await store.get('ubic:K3')));
  limpiar();
  await bot.procesar(m('K3', 'a3', 'Colombia'));
  assert.strictEqual(enviados[0], '¡Perfecto, Ana Gómez! 🇨🇴 Te atendemos en Colombia, pago contra entrega.');
  assert.strictEqual((await store.get('ubic:K3')).pais, 'colombia');

  // --- flujo apagado: no envia nada de Colombia
  await G({ segunda_ia: false, paises: { colombia: { ...COL, activo: false } } });
  await bot.procesar(m('K4', 'b1', 'hola'));
  limpiar();
  await bot.procesar(m('K4', 'b2', 'Antioquia'));
  assert(!enviados.some((x) => x.includes('Te atendemos en Colombia')), 'flujo apagado = no se envia');
  assert.strictEqual((await store.get('ubic:K4')).pais, 'colombia', 'igual queda en el tablero de Colombia');

  // --- con IA: el mensaje del pais reemplaza el de la IA y el pais sale aunque la IA lo escriba distinto
  await G({ segunda_ia: true, paises: { colombia: COL } });
  respIA = JSON.stringify({ ubicacion: { pais: 'Colombia', ciudad: 'Bogotá', departamento: 'Cundinamarca' }, accion: 'responder', mensaje: 'MENSAJE-DE-LA-IA', motivo: '' });
  await bot.procesar(m('K5', 'c1', 'hola'));
  limpiar();
  await bot.procesar(m('K5', 'c2', 'vivo en la calle 80 con carrera 15 barrio Chapinero'));  // sin lugar conocido: decide la IA
  assert.strictEqual(llamadasIA, 1, 'aqui si se uso la IA');
  assert(enviados[0].includes('Te atendemos en Colombia (Bogotá)') && !enviados.includes('MENSAJE-DE-LA-IA'), enviados.join('|'));
  // si la IA pide un humano no se manda el flujo del pais
  await G({ segunda_ia: true, humano_falta: true, paises: { colombia: COL } }); // con 'pasar a una persona' activo en el panel
  await bot.procesar(m('K6', 'd1', 'hola'));
  limpiar();
  respIA = JSON.stringify({ ubicacion: { pais: 'Colombia', ciudad: 'Bogotá', departamento: 'Cundinamarca' }, accion: 'humano', mensaje: 'Lo confirmo con el equipo', motivo: 'sin datos' });
  await bot.procesar(m('K6', 'd2', 'vivo por una vereda lejos de todo'));
  assert(!enviados.some((x) => x.includes('Te atendemos en')) && adjuntos.length === 0);

  // --- API del panel: probar un lugar
  async function call(body, token) {
    let status = 200, data;
    const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
    await panel({ method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body }, res);
    return { status, data };
  }
  const adm = (await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  let r = await call({ accion: 'probar_ubicacion', texto: 'Cundinamarca' }, adm);
  assert.strictEqual(r.data.pais.id, 'colombia'); assert.strictEqual(r.data.flujo, true); assert.strictEqual(r.data.departamento, 'Cundinamarca');
  r = await call({ accion: 'probar_ubicacion', texto: 'Amazonas' }, adm);
  assert.deepStrictEqual(r.data.ambiguo.map((x) => x.id).sort(), ['brasil', 'colombia', 'peru', 'venezuela']);
  r = await call({ accion: 'probar_ubicacion', texto: 'hola' }, adm);
  assert.strictEqual(r.data.encontrado, false);
  r = await call({ accion: 'probar_ubicacion', texto: 'Quito' }, adm);
  assert.strictEqual(r.data.flujo, false, 'Ecuador no tiene flujo configurado');
  r = await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' });
  const g = await new Promise((ok) => { const res = { setHeader() {}, status() { return res; }, json: ok, end() {} }; panel({ method: 'GET', headers: { authorization: 'Bearer ' + adm } }, res); });
  assert(g.cfgComentarios.catalogo.some((p) => p.id === 'colombia' && p.departamentos === 36), 'el panel recibe el catalogo');
  assert(g.cfgComentarios.extras.some((p) => p.id === 'chile'));

  console.log('OK: flujos por pais');
})().catch((e) => { console.error(e); process.exit(1); });
