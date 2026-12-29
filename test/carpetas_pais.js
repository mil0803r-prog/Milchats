// Una sola carpeta por pais, con su color e icono; "Ordenar" junta las carpetas viejas (WhatsApp, Libre) en la del pais.
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba-123456';
const assert = require('assert');
const fp = require('../lib/flujopais');
const flujos = require('../lib/flujos');
(async () => {
  // estado "viejo": carpetas sueltas por tipo, y la del pais escrita en mayusculas, sin color
  const nodos = [{ id: 'n1', tipo: 'inicio', x: 40, y: 40, modo: 'palabra', palabras: ['x'], canal: 'mensajes' }];
  await flujos.guardarSeguro({
    carpetas: [{ id: 'l4ofxtq', nombre: 'GUATEMALA' }, { id: 'libre-guatemala', nombre: '⚡ Libre · Guatemala' }, { id: 'libre-mexico', nombre: '⚡ Libre · México' }, { id: 'wa-colombia', nombre: '📲 WhatsApp · Colombia' }],
    flujos: [
      { id: 'completo', nombre: 'Completo', carpeta: 'l4ofxtq', activo: false, nodos, enlaces: [] },
      { id: 'libre-guatemala-a', nombre: 'Excepcion GT', carpeta: 'libre-guatemala', activo: true, nodos, enlaces: [] },
      { id: 'libre-mexico-a', nombre: 'Excepcion MX', carpeta: 'libre-mexico', activo: true, nodos, enlaces: [] },
      { id: 'wa-colombia', nombre: 'WA CO', carpeta: 'wa-colombia', activo: true, nodos, enlaces: [] }],
  }, 't');
  assert.strictEqual(fp.necesitaOrden(await flujos.leerTodo()), true, 'detecta las carpetas sueltas');
  const r = await fp.ordenarCarpetas('t');
  assert.strictEqual(r.unidas, 3, 'junta las 3 carpetas sueltas');
  const v = await flujos.leerTodo();
  assert.deepStrictEqual(v.carpetas.map((c) => c.id).sort(), ['l4ofxtq', 'pais-colombia', 'pais-mexico'].sort(), 'queda una carpeta por pais (reusa la de GUATEMALA)');
  const gt = v.carpetas.find((c) => c.id === 'l4ofxtq');
  assert.strictEqual(gt.nombre, 'Guatemala', 'la carpeta lleva solo el pais, sin mayusculas raras');
  for (const c of v.carpetas) assert(!/libre|whatsapp/i.test(c.nombre), 'ninguna carpeta dice Libre ni WhatsApp: ' + c.nombre);
  assert(gt.color && gt.icono, 'la carpeta de Guatemala recibe color e icono');
  assert.strictEqual(v.flujos.find((f) => f.id === 'libre-guatemala-a').carpeta, 'l4ofxtq', 'el flujo suelto pasa a la carpeta del pais');
  assert.strictEqual(v.flujos.find((f) => f.id === 'wa-colombia').carpeta, 'pais-colombia');
  assert.strictEqual(v.flujos.find((f) => f.id === 'completo').activo, false, 'no enciende lo que estaba apagado');
  const colores = v.carpetas.map((c) => c.color); assert.strictEqual(new Set(colores).size, colores.length, 'cada carpeta tiene un color distinto');
  assert.strictEqual(fp.necesitaOrden(v), false, 'ya ordenado: no hay que volver a tocar nada');
  const r2 = await fp.ordenarCarpetas('t'); assert.strictEqual(r2.unidas, 0); assert.strictEqual(r2.pintadas, 0, 'repetir no cambia nada');
  // un flujo nuevo del pais cae en la misma carpeta, no crea otra
  await fp.guardarWhatsapp({ pais: 'guatemala', activo: true, numero: '+502 5555 1234' }, 't');
  const v2 = await flujos.leerTodo();
  assert.strictEqual(v2.carpetas.filter((c) => /guatemala/i.test(c.nombre)).length, 1, 'sigue habiendo una sola carpeta de Guatemala');
  assert.strictEqual(v2.flujos.find((f) => f.id === 'wa-guatemala').carpeta, 'l4ofxtq');
  console.log('carpetas_pais OK');
})().catch((e) => { console.error(e); process.exit(1); });
