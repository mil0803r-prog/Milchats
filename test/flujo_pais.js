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
  console.log('flujo_pais OK');
})().catch((e) => { console.error(e); process.exit(1); });
