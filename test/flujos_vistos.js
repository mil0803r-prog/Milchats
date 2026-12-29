// El editor de Flujos guarda una copia: no puede borrar un flujo creado en otro lugar (WhatsApp de un pais) que no conocia.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
const flujos = require('../lib/flujos');
const flujopais = require('../lib/flujopais');
const panel = require('../api/panel');
async function call(body, token) {
  let data, status = 200; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel({ method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body }, res); return { status, data };
}
(async () => {
  const adm = (await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  // el editor se abre con un flujo propio
  await flujos.guardarSeguro({ carpetas: [], flujos: [{ id: 'mio', nombre: 'Mio', activo: true, nodos: [{ id: 'n1', tipo: 'inicio', modo: 'palabra', canal: 'mensajes', palabras: ['hola'] }, { id: 'n2', tipo: 'mensaje', texto: 'x' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] }] }, 't');
  const copia = await flujos.leerTodo(), vistos = [...copia.flujos.map((f) => 'f:' + f.id), ...copia.carpetas.map((c) => 'c:' + c.id)];
  // mientras tanto se guarda el WhatsApp de Colombia desde Comentarios IA
  await flujopais.guardarWhatsapp({ pais: 'colombia', activo: true, numero: '573001234567', boton: 'Hablar por WhatsApp', texto: 'Hola', texto_wa: '' }, 't');
  assert((await flujos.leerTodo()).flujos.some((f) => f.id === 'wa-colombia'));
  // el editor (con su copia vieja) guarda: el WhatsApp NO se borra
  copia.flujos[0].nombre = 'Mio editado';
  let r = await call({ accion: 'guardar_flujos', flujos: copia, vistos }, adm);
  assert.strictEqual(r.status, 200);
  let v = await flujos.leerTodo();
  assert(v.flujos.some((f) => f.id === 'wa-colombia'), 'el flujo de WhatsApp sigue');
  assert(v.carpetas.some((c) => c.id === v.flujos.find((f) => f.id === 'wa-colombia').carpeta), 'y su carpeta');
  assert.strictEqual(v.flujos.find((f) => f.id === 'mio').nombre, 'Mio editado', 'lo editado si se guarda');
  assert(r.data.flujos.flujos.some((f) => f.id === 'wa-colombia'), 'la respuesta trae lo que se conservo');
  // borrar a proposito un flujo que el editor ya conocia SI se borra
  const ahora = await flujos.leerTodo(), vistos2 = [...ahora.flujos.map((f) => 'f:' + f.id), ...ahora.carpetas.map((c) => 'c:' + c.id)];
  ahora.flujos = ahora.flujos.filter((f) => f.id !== 'wa-colombia'); ahora.carpetas = ahora.carpetas.filter((c) => c.id !== 'wa-colombia');
  await call({ accion: 'guardar_flujos', flujos: ahora, vistos: vistos2 }, adm);
  v = await flujos.leerTodo();
  assert(!v.flujos.some((f) => f.id === 'wa-colombia'), 'borrado a proposito: se borra');
  console.log('flujos_vistos OK');
})().catch((e) => { console.error(e); process.exit(1); });
