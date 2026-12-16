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
  console.log('asistente_cfg OK');
})().catch((e) => { console.error(e); process.exit(1); });
