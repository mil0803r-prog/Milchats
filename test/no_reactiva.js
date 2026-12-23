// Regla del dueno: cuando algo se apaga, SE QUEDA apagado. Ningun cambio posterior lo vuelve a encender solo.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
const flujos = require('../lib/flujos');
const fp = require('../lib/flujopais');
const cfg = require('../lib/comentarios');
const estado = async (id) => ((await flujos.leerTodo()).flujos.find((f) => f.id === id) || {}).activo;
async function apagar(id) { const v = await flujos.leerTodo(); v.flujos.find((f) => f.id === id).activo = false; await flujos.guardarSeguro(v, 't'); }
(async () => {
  // excepcion libre: se crea encendida; si la apagas y agregas otra vez la misma, sigue apagada
  const r = await fp.agregarExcepcion({ pais: 'colombia', palabras: 'garantia', respuesta: 'Tiene garantia de 30 dias' }, 't');
  assert.strictEqual(await estado(r.flujo), true, 'nueva = encendida');
  await apagar(r.flujo);
  await fp.agregarExcepcion({ pais: 'colombia', palabras: 'garantia', respuesta: 'Tiene garantia de 60 dias' }, 't');
  assert.strictEqual(await estado(r.flujo), false, 'excepcion apagada NO se vuelve a encender');
  // respuestas por pais ("llevar a flujo")
  await fp.agregarRespuesta({ pais: 'peru', pregunta: 'cuanto cuesta', palabras: 'precio', respuesta: 'S/ 99' }, 't');
  await apagar('resp-peru');
  await fp.agregarRespuesta({ pais: 'peru', pregunta: 'hacen envios', palabras: 'envio', respuesta: 'Si, a todo el pais' }, 't');
  assert.strictEqual(await estado('resp-peru'), false, 'respuestas apagadas NO se vuelven a encender');
  // WhatsApp apagado y flujo por defecto: no se tocan al crear otros
  await fp.guardarWhatsapp({ pais: 'colombia', activo: false, numero: '573332669073', boton: 'Hablar', texto: 'x', texto_wa: '' }, 't');
  await fp.flujoDefecto({ pais: 'ecuador' }, 't');
  await fp.flujoDefecto({ pais: 'colombia' }, 't');
  assert.strictEqual(await estado('wa-colombia'), false, 'WhatsApp apagado sigue apagado');
  // guardar la config no cambia interruptores que no tocaste
  await cfg.guardar({ venta: { activa: true, callar_tras_pedido: false, bienvenida_siempre: false } }, 't');
  const c = await cfg.leer();
  assert.strictEqual(c.venta.callar_tras_pedido, false); assert.strictEqual(c.venta.bienvenida_siempre, false);
  console.log('no_reactiva OK');
})().catch((e) => { console.error(e); process.exit(1); });
