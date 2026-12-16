// "Llevar a flujo": crea/actualiza el flujo de un pais y solo atiende a clientes de ese pais.
const assert = require('assert');
const flujos = require('../lib/flujos');
const fp = require('../lib/flujopais');
(async () => {
  let r = await fp.agregarRespuesta({ pais: 'colombia', pregunta: 'precio', palabras: 'precio, cuesta', respuesta: '$99.900 contra entrega' }, 'test');
  assert(r.nuevo && r.flujo === 'resp-colombia', 'crea el flujo');
  r = await fp.agregarRespuesta({ pais: 'colombia', pregunta: 'cuanto demora el envio', respuesta: 'Llega en 2 a 4 dias' }, 'test');
  assert(!r.nuevo && !r.actualizado, 'agrega una segunda respuesta');
  const todo = await flujos.leerTodo();
  const f = todo.flujos.find((x) => x.id === 'resp-colombia');
  assert(f && f.activo, 'flujo activo');
  assert(todo.carpetas.some((c) => c.id === f.carpeta && /colombia/i.test(c.nombre)), 'carpeta del pais');
  const ini = flujos.inicioDe(f);
  assert.strictEqual(ini.pais, 'colombia');
  assert(ini.palabras.includes('precio') && ini.palabras.some((p) => /demora|envio/.test(p)), 'inicio con todas las palabras');
  assert.strictEqual(f.nodos.filter((n) => n.tipo === 'condicion').length, 2);
  // solo clientes de ese pais
  assert(await flujos.buscar('cual es el precio', 'mensajes', 'colombia'), 'cliente de Colombia');
  assert(!(await flujos.buscar('cual es el precio', 'mensajes', 'peru')), 'cliente de Peru no entra');
  assert(!(await flujos.buscar('cual es el precio', 'mensajes', '')), 'sin pais no entra');
  // misma pregunta: se actualiza, no se duplica
  r = await fp.agregarRespuesta({ pais: 'colombia', pregunta: 'precio', palabras: 'cuesta, precio', respuesta: '$89.900 nuevo' }, 'test');
  assert(r.actualizado, 'actualiza la existente');
  const f2 = (await flujos.leerTodo()).flujos.find((x) => x.id === 'resp-colombia');
  assert.strictEqual(f2.nodos.filter((n) => n.tipo === 'condicion').length, 2);
  assert(f2.nodos.some((n) => n.tipo === 'mensaje' && n.texto === '$89.900 nuevo'));
  await assert.rejects(() => fp.agregarRespuesta({ pais: '', pregunta: 'x', respuesta: 'y' }, 't'), /país/);
  await assert.rejects(() => fp.agregarRespuesta({ pais: 'peru', pregunta: 'x', respuesta: '' }, 't'), /respuesta/);
  // imagen ANTES del precio, segun el tablero
  const g = await fp.guardarImagenes('colombia', [{ medio: 'imagen', url: 'https://x.test/a.jpg' }, { medio: 'video', url: 'https://x.test/b.mp4' }], 't');
  assert(g.aplicado, 'se aplica al flujo existente');
  let f3 = (await flujos.leerTodo()).flujos.find((x) => x.id === 'resp-colombia');
  const condP = f3.nodos.find((n) => n.tipo === 'condicion' && n.palabras.includes('precio'));
  const e1 = f3.enlaces.find((e) => e.de === condP.id && e.puerto === 'si');
  const med = f3.nodos.find((n) => n.id === e1.a);
  assert.strictEqual(med.tipo, 'media'); assert.strictEqual(med.items.length, 2);
  const e2 = f3.enlaces.find((e) => e.de === med.id);
  assert.strictEqual(f3.nodos.find((n) => n.id === e2.a).tipo, 'mensaje', 'la imagen sale antes del texto del precio');
  // la condicion de envio NO lleva imagen
  const condE = f3.nodos.find((n) => n.tipo === 'condicion' && n !== condP);
  assert.strictEqual(f3.nodos.find((n) => n.id === f3.enlaces.find((e) => e.de === condE.id && e.puerto === 'si').a).tipo, 'mensaje');
  // un pais nuevo: la imagen guardada se pone sola al crear su flujo
  await fp.guardarImagenes('peru', [{ medio: 'imagen', url: 'https://x.test/p.jpg' }], 't');
  await fp.agregarRespuesta({ pais: 'peru', pregunta: 'precio', palabras: 'precio', respuesta: 'S/ 99' }, 't');
  const fp2 = (await flujos.leerTodo()).flujos.find((x) => x.id === 'resp-peru');
  assert(fp2.nodos.some((n) => n.tipo === 'media'), 'peru con imagen antes del precio');
  // quitar la imagen
  await fp.guardarImagenes('colombia', [], 't');
  f3 = (await flujos.leerTodo()).flujos.find((x) => x.id === 'resp-colombia');
  assert(!f3.nodos.some((n) => n.tipo === 'media'), 'sin imagen');
  await assert.rejects(() => fp.guardarImagenes('colombia', [{ url: 'http://malo' }], 't'), /https/);
  console.log('flujo_pais OK');
})().catch((e) => { console.error(e); process.exit(1); });
