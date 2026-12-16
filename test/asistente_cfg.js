// Configuracion del asistente: rol, restricciones y analisis de palabra clave llegan al prompt de la IA.
const assert = require('assert');
const productos = require('../lib/productos');
(async () => {
  const v = await productos.guardar({ items: [{ nombre: 'HydroJet' }, { nombre: 'Reloj Lunar' }], asistente: { rol: 'Eres Daniela, asesora cercana.', restricciones: 'No negociar precios.', analisis: true, analisis_prompt: 'Pregunta cuál le interesa.' } }, 't');
  assert.strictEqual(v.asistente.rol, 'Eres Daniela, asesora cercana.');
  const l = await productos.leer();
  assert(l.asistente.analisis && /cuál/.test(l.asistente.analisis_prompt));
  let b = productos.bloqueAsistente(l.asistente, l.items, null);
  assert(/ROL GENERAL[^]*Daniela/.test(b) && /RESTRICCIONES GENERALES[^]*No negociar/.test(b), 'rol y restricciones');
  assert(/ANÁLISIS DE PALABRA CLAVE[^]*HydroJet · Reloj Lunar/.test(b), 'sin producto: pregunta cual, con los nombres');
  b = productos.bloqueAsistente(l.asistente, l.items, l.items[0]);
  assert(!/ANÁLISIS/.test(b) && /ROL GENERAL/.test(b), 'con producto ya no analiza');
  b = productos.bloqueAsistente({ ...l.asistente, analisis: false }, l.items, null);
  assert(!/ANÁLISIS/.test(b), 'apagado');
  assert.strictEqual(productos.asistente({ rol: 'x'.repeat(2500) }).rol.length, 2000, 'tope 2000');
  // guardar de nuevo desde otra pantalla no borra el asistente
  await productos.guardar({ items: l.items, respuesta: l.respuesta, asistente: l.asistente }, 't');
  assert.strictEqual((await productos.leer()).asistente.rol, 'Eres Daniela, asesora cercana.');
  // por pais: lo que escribes para un pais manda; lo vacio usa lo General
  await productos.guardar({ items: l.items, respuesta: { mensajes: 3, modo: 'hasta', max_chars: 300 }, asistente: l.asistente, asistentePais: {
    peru: { rol: 'Eres Lucía, asesora peruana.', analisis: false, respuesta: { mensajes: 1, max_chars: 200 } },
    guatemala: { restricciones: 'No ofrecer envío gratis.' }, mexico: {} } }, 't');
  const c = await productos.leer();
  assert(c.asistentePais.peru && c.asistentePais.guatemala && !c.asistentePais.mexico, 'se guardan solo los paises con algo');
  const pe = productos.efectivo(c, 'peru'), gt = productos.efectivo(c, 'guatemala'), co = productos.efectivo(c, 'colombia');
  assert.strictEqual(pe.rol, 'Eres Lucía, asesora peruana.');
  assert.strictEqual(pe.restricciones, 'No negociar precios.', 'hereda lo General');
  assert.strictEqual(pe.analisis, false, 'Peru apaga el analisis');
  assert.strictEqual(pe.respuesta.mensajes, 1); assert.strictEqual(pe.respuesta.max_chars, 200); assert.strictEqual(pe.respuesta.modo, 'hasta');
  assert.strictEqual(gt.rol, 'Eres Daniela, asesora cercana.'); assert.strictEqual(gt.restricciones, 'No ofrecer envío gratis.'); assert.strictEqual(gt.analisis, true);
  assert.strictEqual(co.rol, 'Eres Daniela, asesora cercana.'); assert.strictEqual(co.respuesta.mensajes, 3);
  assert(/Lucía/.test(productos.bloqueAsistente(pe, c.items, null)) && !/ANÁLISIS/.test(productos.bloqueAsistente(pe, c.items, null)));
  // guardar sin mandar la config del asistente no la borra
  await productos.guardar({ items: c.items }, 't');
  assert((await productos.leer()).asistentePais.peru.rol === 'Eres Lucía, asesora peruana.', 'se conserva');
  console.log('asistente_cfg OK');
})().catch((e) => { console.error(e); process.exit(1); });
