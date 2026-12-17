// Probar asistente: si el agente de un flujo dice "no tengo el precio" y pasa a una persona, se explica por que y que cambiar.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
process.env.BOT_SIN_ESPERA = '1';
let ultimo = '';
global.fetch = async (u, o) => { ultimo = String(o && o.body); return ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"accion":"humano","listo":false,"mensaje":"No tengo el precio del producto.","motivo":"El precio no aparece en el catalogo"}' } }], usage: {} }), text: async () => '{}' }); };
const comentarios = require('../lib/comentarios'), flujos = require('../lib/flujos'), productos = require('../lib/productos'), sim = require('../lib/simulacion');
(async () => {
  await flujos.guardarSeguro({ carpetas: [], flujos: [{ id: 'col', nombre: 'Colombia', activo: true, nodos: [
    { id: 'n1', tipo: 'inicio', modo: 'tablero', tablero: 'colombia' }, { id: 'n2', tipo: 'ia', instrucciones: 'Da el precio' }, { id: 'n3', tipo: 'mensaje', texto: 'FIN' }],
    enlaces: [{ de: 'n1', puerto: '', a: 'n2' }, { de: 'n2', puerto: '', a: 'n3' }] }] }, 't');
  await comentarios.guardar({ venta: { activa: true, bienvenida: 'Hola ¿de dónde eres?', bienvenida_activa: true, espera_seg: 0, segunda_ia: false } }, 't');
  // dos productos activos y ninguno con precio de Colombia
  await productos.guardar({ items: [{ nombre: 'Set Llave', activo: true }, { nombre: 'Reloj', activo: true }] }, 't');
  await sim.correr({ usuario: 'ag', texto: 'precio', reiniciar: true });
  const r = await sim.correr({ usuario: 'ag', texto: 'de bogota' });
  assert(r.silencios.length, 'explica que paso: ' + JSON.stringify(r));
  const x = r.silencios[0];
  assert(/pasó el chat a una persona/.test(x.motivo) && /precio no aparece/.test(x.motivo), x.motivo);
  assert(/2 productos activos/.test(x.arreglo), 'dice que hay varios productos activos: ' + x.arreglo);
  // un solo producto sin precio de Colombia: dice donde ponerlo
  await productos.guardar({ items: [{ nombre: 'Set Llave', activo: true }] }, 't');
  await sim.correr({ usuario: 'ag2', texto: 'precio', reiniciar: true });
  const r2 = await sim.correr({ usuario: 'ag2', texto: 'de bogota' });
  assert(/Set Llave/.test(r2.silencios[0].arreglo) && /Producto → Colombia → Precio/.test(r2.silencios[0].arreglo), r2.silencios[0].arreglo);
  // Modo "un solo producto": la IA no ve el catalogo y el diagnostico manda a poner el precio en las instrucciones del agente
  await productos.guardar({ items: [{ nombre: 'CATALOGO-UNO', activo: true, resumen: 'RESUMEN-CATALOGO' }, { nombre: 'CATALOGO-DOS', activo: true }] }, 't');
  await sim.correr({ usuario: 'ag3', texto: 'precio', reiniciar: true });
  await sim.correr({ usuario: 'ag3', texto: 'de bogota' });
  assert(/CATALOGO-UNO/.test(ultimo), 'sin el modo, la IA ve el catalogo');
  await comentarios.guardar({ venta: { activa: true, bienvenida: 'Hola ¿de dónde eres?', bienvenida_activa: true, espera_seg: 0, segunda_ia: false, un_producto: true } }, 't');
  await sim.correr({ usuario: 'ag4', texto: 'precio', reiniciar: true });
  const r4 = await sim.correr({ usuario: 'ag4', texto: 'de bogota' });
  assert(!/CATALOGO-UNO|CATALOGO-DOS/.test(ultimo) && /UN solo producto/.test(ultimo), 'con el modo, la IA no ve el catalogo');
  assert(/un solo producto/i.test(r4.silencios[0].arreglo), r4.silencios[0].arreglo);
  console.log('OK simulacion agente: explica por que no hay precio');
})().catch((e) => { console.error(e); process.exit(1); });
