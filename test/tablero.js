const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.PAGE_ACCESS_TOKEN = 'x';
global.fetch = async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'x' } }), text: async () => '' });
const store = require('../lib/store');
const tablero = require('../lib/tablero');
const panel = require('../api/panel');

async function call(method, body, token) {
  const req = { method, headers: token ? { authorization: 'Bearer ' + token } : {}, body };
  let status = 200, data;
  const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel(req, res); return { status, data };
}
const t = (min) => new Date(Date.now() - min * 60000).toISOString();

(async () => {
  // reglas automaticas
  assert.equal(tablero.etapaAuto({ mensajes: 0 }), 'comentario');
  assert.equal(tablero.etapaAuto({ mensajes: 1 }), 'ia');
  assert.equal(tablero.etapaAuto({ mensajes: 3 }), 'potencial');
  assert.equal(tablero.etapaAuto({ mensajes: 1, ubic: true }), 'potencial');
  assert.equal(tablero.etapaAuto({ mensajes: 5, pausa: true }), 'noauto');
  assert.equal(tablero.etapaAuto({ mensajes: 5, pausa: true, pedidos: true }), 'venta');

  const adm = (await call('POST', { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  await call('POST', { accion: 'equipo_agregar', nombre: 'Ana', usuario: 'ana', password: 'secreta123', rol: 'agente' }, adm);
  const ag = (await call('POST', { accion: 'login', usuario: 'ana', password: 'secreta123' })).data.token;

  // datos: C1 solo comento; C2 escribio 1 vez; C3 dijo su ciudad; C4 espera humano; C5 compro
  await store.push('log:comentarios', { comment_id: 'k1', autor_id: 'C1', autor: 'Carla', texto: 'precio', accion: 'privado', ts: t(50) });
  for (const [id, n] of [['C2', 1], ['C3', 1], ['C4', 2], ['C5', 2]]) for (let i = 0; i < n; i++) await store.push('log:mensajes', { psid: id, rol: 'cliente', texto: 'hola', ts: t(40 - i) });
  await store.set('ubic:C3', { pais: 'peru', nombre: 'Perú', bandera: '🇵🇪', ciudad: 'lima' }, 3600);
  await store.set('humano:C4', 1, 3600);
  await store.push('log:pedidos', { psid: 'C5', nombre: 'Eva', ts: t(10) });

  let g = (await call('GET', undefined, ag)).data.tablero;      // un agente tambien lo ve
  assert.equal(g.columnas.length, 6);
  assert.deepEqual([g.col.C1, g.col.C2, g.col.C3, g.col.C4, g.col.C5], ['comentario', 'ia', 'potencial', 'noauto', 'venta']);
  assert.equal(g.pais.C3.texto, 'Lima, Perú'); assert.equal(g.pais.C3.bandera, '🇵🇪');

  // tablero por pais: el pais sale de la ubicacion; Colombia no esta en ciudades.json y se reconoce por nombre
  await store.set('ubic:C2', { nombre: 'Colombia', ciudad: 'Medellín', departamento: 'Antioquia' }, 3600);
  g = (await call('GET', undefined, ag)).data.tablero;
  assert.equal(g.paisId.C3, 'peru'); assert.equal(g.paisId.C2, 'colombia'); assert.equal(g.paisId.C1, '', 'sin ubicacion no tiene pais');
  assert.deepEqual(g.paises.map((x) => x.id).slice(0, 6).sort(), ['colombia', 'ecuador', 'guatemala', 'mexico', 'panama', 'peru']);
  assert.equal(g.paises.find((x) => x.id === 'colombia').bandera, '🇨🇴');
  await store.borrar('ubic:C2');
  // cambiar el pais a mano (un agente puede) y volver al automatico
  assert.equal((await call('POST', { accion: 'mover_pais', id: 'C3', pais: 'colombia' }, ag)).status, 200);
  g = (await call('GET', undefined, ag)).data.tablero;
  assert.equal(g.paisId.C3, 'colombia'); assert(g.paisManual.C3);
  assert.equal((await call('POST', { accion: 'mover_pais', id: 'C3', pais: 'Pais Raro!' }, ag)).status, 400);
  assert.equal((await call('POST', { accion: 'mover_pais', id: '../x', pais: 'peru' }, ag)).status, 400);
  await call('POST', { accion: 'mover_pais', id: 'C3', pais: 'auto' }, ag);
  assert.equal((await call('GET', undefined, ag)).data.tablero.paisId.C3, 'peru');
  // un pais nuevo que dice la IA aparece como tablero
  await store.set('ubic:C1', { nombre: 'Chile', pais: 'chile', ciudad: 'Santiago' }, 3600);
  g = (await call('GET', undefined, ag)).data.tablero;
  assert(g.paises.some((x) => x.id === 'chile' && x.bandera === '🇨🇱'), 'aparece el tablero de un pais nuevo');
  await store.borrar('ubic:C1');

  // mover a mano (un agente puede)
  assert.equal((await call('POST', { accion: 'mover_cliente', id: 'C2', col: 'potencial' }, ag)).status, 200);
  g = (await call('GET', undefined, ag)).data.tablero;
  assert.equal(g.col.C2, 'potencial'); assert(g.manual.C2);
  assert.equal((await call('POST', { accion: 'mover_cliente', id: 'C2', col: 'nope' }, ag)).status, 400);
  assert.equal((await call('POST', { accion: 'mover_cliente', id: '../x', col: 'ia' }, ag)).status, 400);
  // volver a automatico
  await call('POST', { accion: 'mover_cliente', id: 'C2', col: 'auto' }, ag);
  assert.equal((await call('GET', undefined, ag)).data.tablero.col.C2, 'ia');

  // un pedido hecho despues de mover la tarjeta la lleva a Venta; en Eliminados no
  await call('POST', { accion: 'mover_cliente', id: 'C1', col: 'potencial' }, ag);
  await call('POST', { accion: 'mover_cliente', id: 'C2', col: 'eliminados' }, ag);
  await new Promise((r) => setTimeout(r, 15));
  await store.push('log:pedidos', { psid: 'C1', nombre: 'Carla', ts: new Date().toISOString() });
  await store.push('log:pedidos', { psid: 'C2', nombre: 'X', ts: new Date().toISOString() });
  g = (await call('GET', undefined, ag)).data.tablero;
  assert.equal(g.col.C1, 'venta'); assert.equal(g.col.C2, 'eliminados');

  // columnas: solo admin, con validacion
  const cols = [{ id: 'ia', nombre: 'Con IA' }, { id: 'venta', nombre: 'Ventas' }, { nombre: 'Seguimiento mañana' }];
  assert.equal((await call('POST', { accion: 'guardar_columnas', columnas: cols }, ag)).status, 403);
  assert.equal((await call('POST', { accion: 'guardar_columnas', columnas: [] }, adm)).status, 400);
  assert.equal((await call('POST', { accion: 'guardar_columnas', columnas: [{ nombre: '  ' }] }, adm)).status, 400);
  assert.equal((await call('POST', { accion: 'guardar_columnas', columnas: cols }, adm)).status, 200);
  g = (await call('GET', undefined, adm)).data.tablero;
  assert.deepEqual(g.columnas.map((c) => c.nombre), ['Con IA', 'Ventas', 'Seguimiento mañana']);
  assert(/^[a-z0-9_-]+$/.test(g.columnas[2].id), 'columna nueva con id propio');
  // columna borrada ("potencial"/"comentario"): la tarjeta cae en la primera columna
  assert.equal(g.col.C3, 'ia'); assert.equal(g.col.C1, 'venta');
  // y se puede mover a la columna nueva
  await call('POST', { accion: 'mover_cliente', id: 'C3', col: g.columnas[2].id }, ag);
  assert.equal((await call('GET', undefined, ag)).data.tablero.col.C3, g.columnas[2].id);
  console.log('OK: tablero');
})().catch((e) => { console.error(e); process.exit(1); });
