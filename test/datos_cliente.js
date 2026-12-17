// El bot reconoce el celular y el nombre que dice el cliente (interruptores en Comentarios IA) y lo cuenta.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
const store = require('../lib/store');
const meta = require('../lib/meta');
const cfg = require('../lib/comentarios');
const dc = require('../lib/datoscliente');
meta.enviarMensaje = async () => ({});
meta.perfil = async () => ({ nombre: 'Nombre De Facebook', foto: '' });
global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"accion":"ignorar"}' } }], usage: {} }), text: async () => '' });
const bot = require('../lib/bot');
const m = (id, mid, t) => ({ object: 'page', entry: [{ messaging: [{ sender: { id }, recipient: { id: 'PAGE' }, message: { mid, text: t } }] }] });
const G = (v) => cfg.guardar({ venta: { bienvenida: 'Hola', ...v } }, 't');

(async () => {
  // nombres
  const n = dc.extraerNombre;
  assert.strictEqual(n('me llamo juan perez'), 'Juan Perez');
  assert.strictEqual(n('Soy María de los Ángeles Pérez'), 'María de los Ángeles Pérez');
  assert.strictEqual(n('Nombre: Luis Torres'), 'Luis Torres');
  assert.strictEqual(n('soy de Bogotá'), null); assert.strictEqual(n('soy colombiano'), null); assert.strictEqual(n('hola buenas'), null);

  // por defecto: celular encendido, nombre apagado
  const d = cfg.normalizar(null).venta; assert.strictEqual(d.recoger_telefono, true); assert.strictEqual(d.reconocer_nombre, false);
  await G({});
  await bot.procesar(m('Z1', 'a1', 'hola'));
  await bot.procesar(m('Z1', 'a2', 'me llamo juan perez, mi cel es Cra 12 34 3243906685'));
  let x = await store.get('dato:Z1');
  assert.strictEqual(x.tel, '324 390 6685'); assert(!x.nombre, 'el nombre no se toca si esta apagado');
  assert.deepStrictEqual(await dc.cuentas(), { tel: 1, nombre: 0, estado: 0, ts: (await dc.cuentas()).ts });

  // encender el nombre
  await G({ reconocer_nombre: true });
  await bot.procesar(m('Z2', 'b1', 'hola'));
  await bot.procesar(m('Z2', 'b2', 'Me llamo Rosa Quispe y mi numero es 987 654 321'));
  x = await store.get('dato:Z2');
  assert.strictEqual(x.nombre, 'Rosa Quispe'); assert.strictEqual(x.tel, '987 654 321');
  // el mismo cliente dice otro numero: se actualiza pero no se cuenta dos veces
  await bot.procesar(m('Z2', 'b3', 'mejor llamame al 0991234567'));
  assert.strictEqual((await store.get('dato:Z2')).tel, '099 123 4567');
  const c = await dc.cuentas(); assert.strictEqual(c.tel, 2); assert.strictEqual(c.nombre, 1);

  // el panel recibe los mapas
  const mp = await dc.mapas(['Z1', 'Z2'], [], []);
  assert.strictEqual(mp.telefonos.Z1, '324 390 6685'); assert.strictEqual(mp.nombres.Z2, 'Rosa Quispe'); assert(!mp.nombres.Z1);

  // un pedido manda sobre lo deducido del chat
  await dc.deLaOrden('Z2', { nombre: 'rosa maria quispe', telefono: '+51 987 654 321' });
  const y = await store.get('dato:Z2'); assert.strictEqual(y.nombre, 'Rosa Maria Quispe'); assert.strictEqual(y.tel, '+51 987 654 321');

  // chats anteriores
  await G({ reconocer_nombre: true });
  const r = await dc.recorrer([
    { psid: 'Z9', rol: 'cliente', texto: 'mi nombre es Pedro Ruiz', ts: '2026-01-01T10:00:00Z' },
    { psid: 'Z9', rol: 'cliente', texto: 'cel 3011112222', ts: '2026-01-01T10:01:00Z' },
    { psid: 'Z9', rol: 'bot', texto: '3009999999', ts: '2026-01-01T10:02:00Z' },
  ]);
  assert.strictEqual(r.revisados, 1); assert.strictEqual(r.tel, 1); assert.strictEqual(r.nombre, 1);

  // con el interruptor del celular apagado no se muestra ni se guarda
  await G({ recoger_telefono: false });
  await bot.procesar(m('Z3', 'c1', 'hola')); await bot.procesar(m('Z3', 'c2', 'mi cel 3015556666'));
  assert(!(await store.get('dato:Z3')));
  assert.deepStrictEqual((await dc.mapas(['Z1'], [], [])).telefonos, {});
  // pais del cliente: Guatemala escribe 8 cifras
  const g1 = await dc.capturar('Zg', 'mi numero es 5123 4567', { pais: 'guatemala', activos: { tel: true } });
  assert.strictEqual(g1.tel, '5123 4567'); assert.strictEqual((await store.get('dato:Zg')).telPais, 'guatemala');
  const g2 = await dc.capturar('Zp', 'mi numero es +507 6123 4567', { activos: { tel: true } });
  assert.strictEqual(g2.tel, '+507 6123 4567');

  console.log('datos_cliente OK');
})().catch((e) => { console.error(e); process.exit(1); });
