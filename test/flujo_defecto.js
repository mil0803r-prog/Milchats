// Flujo por defecto de cada pais: se crea en su carpeta, unido al tablero, y NUNCA pisa lo que ya existe.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
const flujos = require('../lib/flujos');
const panel = require('../api/panel');
async function call(body, token) {
  let data, status = 200; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel({ method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body }, res); return { status, data };
}
(async () => {
  const adm = (await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  assert.strictEqual((await call({ accion: 'crear_flujo_defecto', pais: 'colombia' })).status, 401, 'sin sesion no entra');
  // un pais que ya tiene su flujo en el tablero: no se toca
  await flujos.guardarSeguro({ carpetas: [{ id: 'c1', nombre: 'Peru' }], flujos: [{ id: 'mio-peru', nombre: 'Mi flujo Peru', carpeta: 'c1', activo: true, nodos: [{ id: 'n1', tipo: 'inicio', modo: 'tablero', tablero: 'peru', canal: 'mensajes' }, { id: 'n2', tipo: 'mensaje', texto: 'Hola Peru' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] }] }, 't');
  // 1) un pais sin flujo: se crea en su carpeta, encendido y unido al tablero
  let r = await call({ accion: 'crear_flujo_defecto', pais: 'colombia' }, adm);
  assert.strictEqual(r.status, 200, JSON.stringify(r.data));
  assert.strictEqual(r.data.hechos[0].creado, true);
  let v = await flujos.leerTodo();
  const f = v.flujos.find((x) => x.id === 'defecto-colombia');
  assert(f && f.activo === true, 'queda encendido');
  const ini = f.nodos.find((n) => n.tipo === 'inicio');
  assert(ini.modo === 'tablero' && ini.tablero === 'colombia', 'Inicio unido al tablero de Colombia');
  assert(f.nodos.some((n) => n.tipo === 'ia' && n.instrucciones.includes('Colombia')), 'trae un Agente con instrucciones');
  assert.strictEqual((v.carpetas.find((c) => c.id === f.carpeta) || {}).nombre, 'Colombia', 'vive en la carpeta del pais');
  // 2) repetir no lo duplica ni borra los cambios del dueno
  f.nodos.find((n) => n.tipo === 'ia').instrucciones = 'MIS INSTRUCCIONES';
  await flujos.guardarSeguro(v, 't');
  r = await call({ accion: 'crear_flujo_defecto', pais: 'colombia' }, adm);
  assert.strictEqual(r.data.hechos[0].creado, false); assert.strictEqual(r.data.hechos[0].motivo, 'ya_existe');
  v = await flujos.leerTodo();
  assert.strictEqual(v.flujos.filter((x) => x.id === 'defecto-colombia').length, 1);
  assert.strictEqual(v.flujos.find((x) => x.id === 'defecto-colombia').nodos.find((n) => n.tipo === 'ia').instrucciones, 'MIS INSTRUCCIONES', 'no pisa lo editado');
  // 3) un pais que ya tiene flujo propio en su tablero: no se crea otro
  r = await call({ accion: 'crear_flujo_defecto', pais: 'peru' }, adm);
  assert.strictEqual(r.data.hechos[0].creado, false); assert.strictEqual(r.data.hechos[0].motivo, 'ya_tiene_flujo');
  assert(!(await flujos.leerTodo()).flujos.some((x) => x.id === 'defecto-peru'), 'no duplica el tablero de Peru');
  // 5) el panel manda solo los paises que muestra: no se crean los demas
  r = await call({ accion: 'crear_flujo_defecto', paises: ['chile'] }, adm);
  assert.strictEqual(r.data.hechos.length, 1);
  v = await flujos.leerTodo();
  assert(v.flujos.some((x) => x.id === 'defecto-chile') && !v.flujos.some((x) => x.id === 'defecto-cuba'), 'solo los pedidos');
  // 4) todos los paises de una vez
  r = await call({ accion: 'crear_flujo_defecto', todos: true }, adm);
  assert.strictEqual(r.status, 200, JSON.stringify(r.data));
  v = await flujos.leerTodo();
  for (const p of ['ecuador', 'guatemala', 'panama', 'mexico']) assert(v.flujos.some((x) => x.id === 'defecto-' + p), 'creo el de ' + p);
  assert.strictEqual(v.flujos.filter((x) => (flujos.inicioDe(x) || {}).modo === 'tablero' && flujos.inicioDe(x).tablero === 'peru').length, 1, 'Peru sigue con un solo flujo de tablero');
  assert.strictEqual((await call({ accion: 'crear_flujo_defecto', pais: 'no-existe-xyz' }, adm)).status, 400);
  console.log('flujo_defecto OK');
})().catch((e) => { console.error(e); process.exit(1); });
