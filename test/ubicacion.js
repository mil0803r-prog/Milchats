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
assert.strictEqual(ubic.detectar('Soy de Guayaquil').ciudad, 'Guayaquil');
assert.strictEqual(ubic.detectar('desde panamá').pais, 'panama');
assert.strictEqual(ubic.detectar('CDMX').pais, 'mexico');
assert.strictEqual(ubic.detectar('Xela, Guatemala').pais, 'guatemala');
assert.strictEqual(ubic.detectar('desde Colombia').pais, 'colombia');
assert.strictEqual(ubic.detectar('Chile').pais, 'chile');                // Sudamerica completa: se reconoce sin IA
assert.strictEqual(ubic.detectar('Soy de Rosario Argentina').pais, 'argentina');
assert.strictEqual(ubic.detectar('Montevideo').pais, 'uruguay');
assert.strictEqual(ubic.detectar('de Curitiba').pais, 'brasil');
assert.strictEqual(ubic.detectar('Caracas').pais, 'venezuela');
assert.strictEqual(ubic.detectar('soy boliviano').pais, 'bolivia');
assert.strictEqual(ubic.detectar('Santa Cruz de la Sierra').pais, 'bolivia');
assert.strictEqual(ubic.detectar('de Tuluá').pais, 'colombia');           // municipios pequeños
assert.strictEqual(ubic.detectar('de Calil').ciudad, 'Cali');             // error de tecleo
assert.strictEqual(ubic.detectar('Sucre'), null);                        // existe en Colombia y Bolivia: hay que preguntar el pais
assert(ubic.geo('Sucre').ambiguo.includes('bolivia') && ubic.geo('Sucre').ambiguo.includes('colombia'));
assert.strictEqual(ubic.detectar('hola buenas tardes quiero informacion del set'), null);
assert.strictEqual(ubic.detectar('Cundinamarca').pais, 'colombia');      // departamento -> pais
assert.strictEqual(ubic.detectar('Cundinamarca').departamento, 'Cundinamarca');
assert.strictEqual(ubic.detectar('Soy de Bogotá').ciudad, 'Bogotá');
assert.strictEqual(ubic.detectar('Valle del Cauca').departamento, 'Valle del Cauca');
assert.strictEqual(ubic.detectar('Soy de Cusco').pais, 'peru');
assert.strictEqual(ubic.detectar('Chiriquí').pais, 'panama');
assert.strictEqual(ubic.detectar('Jalisco').pais, 'mexico');
assert.strictEqual(ubic.detectar('Pichincha').pais, 'ecuador');
assert.strictEqual(ubic.detectar('Petén').pais, 'guatemala');
// el mismo nombre en dos paises: no se adivina, se pregunta
assert.strictEqual(ubic.detectar('Amazonas'), null);
assert.deepStrictEqual(ubic.geo('Amazonas').ambiguo.slice().sort(), ['brasil', 'colombia', 'peru', 'venezuela']);
assert.deepStrictEqual(ubic.geo('Córdoba').ambiguo.slice().sort(), ['argentina', 'colombia', 'mexico']);
assert.strictEqual(ubic.detectar('Córdoba, Colombia').pais, 'colombia');  // con el pais dicho ya no es ambiguo
assert.strictEqual(ubic.detectar('Córdoba México').pais, 'mexico');
// palabras comunes que tambien son un departamento solo cuentan en mensajes cortos
assert.strictEqual(ubic.detectar('mi meta es vender mas productos esta semana'), null);
assert.strictEqual(ubic.detectar('Meta').pais, 'colombia');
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
  // La bienvenida sale del panel; el pais se guarda en silencio (no hay texto fijo por pais)
  await require('../lib/comentarios').guardar({ venta: { segunda_ia: false, bienvenida: '¡Hola! 👋 ¿Desde dónde nos escribes? 🌎' } }, 'test');
  await bot.procesar(m('A1', 'a1', 'hola'));
  assert(enviados[0].includes('Desde dónde'), 'bienvenida del panel');
  assert.strictEqual(pedidoIA, null, 'la bienvenida no gasta IA');
  await bot.procesar(m('A1', 'a2', 'Desde Lima'));      // se guarda el pais y sigue la IA (sin texto fijo por pais)
  assert.strictEqual((await store.get('ubic:A1')).pais, 'peru');
  assert(pedidoIA && pedidoIA.messages[0].content.includes('UBICACION DEL CLIENTE') && pedidoIA.messages[0].content.includes('Perú'), 'la IA recibe el pais');
  assert.deepStrictEqual(enviados, ['¡Hola! 👋 ¿Desde dónde nos escribes? 🌎', 'ok ia'], 'solo sale lo del panel y la respuesta de la IA');

  await bot.procesar(m('B2', 'b1', 'hola'));
  pedidoIA = null;
  await bot.procesar(m('B2', 'b2', 'Estoy en Quito y quiero saber el precio de la llave por favor'));  // mensaje largo -> IA
  assert(pedidoIA && pedidoIA.messages[0].content.includes('Ecuador'), 'mensaje largo va a la IA con el pais');
  assert.strictEqual((await store.get('ubic:B2')).pais, 'ecuador');
  console.log('OK: respuesta por ciudad');
})().catch((e) => { console.error(e); process.exit(1); });
