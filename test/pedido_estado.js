// El bot reconoce el estado del pedido que cuenta el cliente (interruptor en Comentarios IA) y se puede cambiar a mano.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
const store = require('../lib/store');
const meta = require('../lib/meta');
const cfg = require('../lib/comentarios');
const pe = require('../lib/pedidoestado');
const dc = require('../lib/datoscliente');
meta.enviarMensaje = async () => ({});
meta.perfil = async () => ({ nombre: 'Luis', foto: '' });
global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"accion":"ignorar"}' } }], usage: {} }), text: async () => '' });
const bot = require('../lib/bot');
const m = (id, mid, t) => ({ object: 'page', entry: [{ messaging: [{ sender: { id }, recipient: { id: 'PAGE' }, message: { mid, text: t } }] }] });
const G = (v) => cfg.guardar({ venta: { bienvenida: 'Hola', ...v } }, 't');
const r = pe.reconocerTexto;

(async () => {
  assert.strictEqual(r('ya me llegó mi pedido'), 'entregado'); assert.strictEqual(r('no me ha llegado nada'), 'problema');
  assert.strictEqual(r('me llegó dañado'), 'problema'); assert.strictEqual(r('quiero cancelar mi pedido'), 'cancelado');
  assert.strictEqual(r('confirmo mi pedido'), 'confirmado'); assert.strictEqual(r('me dieron la guía de rastreo'), 'en_camino');
  assert.strictEqual(r('hola buenas'), null); assert.strictEqual(r('cuándo llega mi pedido?'), null);
  assert.strictEqual(cfg.normalizar(null).venta.reconocer_estado, false, 'apagado por defecto');

  // el pedido nace como "nuevo"
  await G({});
  await bot.enviarPedido({ nombre: 'Luis', telefono: '3001112222', producto: 'Set' }, 'Y1');
  const pedidos = await store.lista('log:pedidos', 10);
  assert.strictEqual((await pe.mapa(pedidos))[`Y1|${pedidos[0].ts}`].estado, 'nuevo');

  // apagado: lo que diga el cliente no cambia nada
  await bot.procesar(m('Y1', 'a1', 'hola')); await bot.procesar(m('Y1', 'a2', 'ya me llegó mi pedido'));
  assert.strictEqual((await pe.mapa(pedidos))[`Y1|${pedidos[0].ts}`].estado, 'nuevo');

  // encendido: se reconoce, se cuenta y avisa si hay problema
  await G({ reconocer_estado: true });
  await bot.procesar(m('Y1', 'a3', 'ya me llegó mi pedido'));
  let mp = await pe.mapa(pedidos); assert.strictEqual(mp[`Y1|${pedidos[0].ts}`].estado, 'entregado'); assert.strictEqual(mp[`Y1|${pedidos[0].ts}`].por, 'chat');
  await bot.procesar(m('Y1', 'a4', 'pero me llegó dañado'));
  assert.strictEqual((await pe.mapa(pedidos))[`Y1|${pedidos[0].ts}`].estado, 'problema');
  assert.strictEqual((await dc.cuentas()).estado, 2);
  const av = await store.lista('log:avisos', 10); assert(av.some((a) => /problema/i.test(a.texto || a.mensaje || JSON.stringify(a))), 'avisa del problema');

  // un cliente sin pedido no cambia nada
  await bot.procesar(m('Y2', 'b1', 'hola')); await bot.procesar(m('Y2', 'b2', 'quiero cancelar'));
  assert.strictEqual((await dc.cuentas()).estado, 2);

  // cambio a mano
  await pe.poner('Y1', pedidos[0].ts, 'entregado', 'Ana');
  mp = await pe.mapa(pedidos); assert.strictEqual(mp[`Y1|${pedidos[0].ts}`].estado, 'entregado'); assert.strictEqual(mp[`Y1|${pedidos[0].ts}`].por, 'Ana');
  await assert.rejects(() => pe.poner('Y1', pedidos[0].ts, 'inventado'), /Estado/);

  // chats anteriores
  await bot.enviarPedido({ nombre: 'Rosa', telefono: '3003334444', producto: 'Set' }, 'Y3');
  const ps = await store.lista('log:pedidos', 10), p3 = ps.find((x) => x.psid === 'Y3');
  const futuro = new Date(Date.now() + 60000).toISOString(), futuro2 = new Date(Date.now() + 120000).toISOString();
  const rec = await pe.recorrer([{ psid: 'Y3', rol: 'cliente', texto: 'confirmo mi pedido', ts: futuro }, { psid: 'Y3', rol: 'cliente', texto: 'quiero cancelar', ts: futuro2 }], ps);
  assert.strictEqual(rec.cambios, 1);
  assert.strictEqual((await pe.mapa(ps))[`Y3|${p3.ts}`].estado, 'cancelado', 'gana lo ultimo que dijo');
  console.log('pedido_estado OK');
})().catch((e) => { console.error(e); process.exit(1); });
