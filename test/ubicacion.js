const assert = require('assert');
process.env.BOT_GUION = '1';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ID = 'PAGE';
const store = require('../lib/store');
const meta = require('../lib/meta');
const ubic = require('../lib/ubicacion');

// --- deteccion
assert.strictEqual(ubic.detectar('Desde Perú').pais, 'peru');
assert.strictEqual(ubic.detectar('desde LIMA').pais, 'peru');
assert.strictEqual(ubic.detectar('Soy de Guayaquil').ciudad, 'guayaquil');
assert.strictEqual(ubic.detectar('desde panamá').pais, 'panama');
assert.strictEqual(ubic.detectar('CDMX').pais, 'mexico');
assert.strictEqual(ubic.detectar('Xela, Guatemala').pais, 'guatemala');
assert.strictEqual(ubic.detectar('desde Colombia'), null);
assert.strictEqual(ubic.detectar('hola cuanto cuesta'), null);
assert(ubic.respuesta(ubic.detectar('Lima')).includes('Lima'));

// --- flujo
const enviados = []; let pedidoIA = null;
meta.enviarMensaje = async (id, t) => enviados.push(t);
meta.perfil = async () => null;
global.fetch = async (u, o) => {
  pedidoIA = JSON.parse(o.body);
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"accion":"responder","mensaje":"ok ia"}' } }], usage: {} }), text: async () => '' };
};
const bot = require('../lib/bot');
const m = (id, mid, texto) => ({ object: 'page', entry: [{ messaging: [{ sender: { id }, recipient: { id: 'PAGE' }, message: { mid, text: texto } }] }] });

(async () => {
  await require('../lib/comentarios').guardar({ venta: { segunda_ia: false } }, 'test'); // aqui se prueba el texto por pais, sin el agente de IA
  await bot.procesar(m('A1', 'a1', 'hola'));            // saludo del guion
  assert(enviados[0].includes('Desde dónde'), 'saludo');
  await bot.procesar(m('A1', 'a2', 'Desde Lima'));      // respuesta corta -> texto de Peru
  assert(enviados[1].includes('Lima') && enviados[1].includes('Perú'), 'respuesta por pais: ' + enviados[1]);
  assert.strictEqual((await store.get('ubic:A1')).pais, 'peru');
  assert.strictEqual(pedidoIA, null, 'no debe gastar IA en la respuesta por ciudad');

  await bot.procesar(m('A1', 'a3', 'cuanto cuesta?'));  // ya sigue la IA con la ubicacion
  const sys = pedidoIA.messages[0].content;
  assert(sys.includes('UBICACION DEL CLIENTE') && sys.includes('Perú'), 'la IA recibe el pais');

  await bot.procesar(m('B2', 'b1', 'hola'));
  pedidoIA = null;
  await bot.procesar(m('B2', 'b2', 'Estoy en Quito y quiero saber el precio de la llave por favor'));  // mensaje largo -> IA
  assert(pedidoIA && pedidoIA.messages[0].content.includes('Ecuador'), 'mensaje largo va a la IA con el pais');
  assert.strictEqual((await store.get('ubic:B2')).pais, 'ecuador');
  console.log('OK: respuesta por ciudad');
})().catch((e) => { console.error(e); process.exit(1); });
