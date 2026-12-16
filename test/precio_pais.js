// Aviso "falta el precio de esa zona": mejorar con IA y guardar el precio/envio del pais directo en Producto.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123'; process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x'; process.env.OPENAI_API_KEY = 'sk-test';
let cuerpoIA = '';
global.fetch = async (u, o) => {
  cuerpoIA = String(o && o.body || '');
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ precio: '1 unidad: $99.900 COP · pagas al recibir', envio: 'Cundinamarca 2-3 días hábiles' }) } }] }), text: async () => '' };
};
const panel = require('../api/panel');
const productos = require('../lib/productos');
async function api(method, body, token) {
  const req = { method, headers: token ? { authorization: 'Bearer ' + token } : {}, body };
  let status = 200, data; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel(req, res); return { status, data };
}
(async () => {
  const login = await api('POST', { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' });
  const tk = login.data.token;
  // sin producto: pide crearlo
  let r = await api('POST', { accion: 'guardar_precio_pais', pais: 'colombia', precio: '$99.900' }, tk);
  assert.equal(r.status, 400); assert(/crea un producto/i.test(r.data.error));
  await productos.guardar({ items: [{ nombre: 'Set A', precios: [{ pais: 'peru', texto: 'S/ 89' }] }, { nombre: 'Set B' }] }, 'test');
  const items = (await productos.leer()).items;
  // mejorar con IA: usa los datos escritos y el pais
  r = await api('POST', { accion: 'mejorar_precio', pais: 'colombia', producto: 'Set A', precio: '99900 una', envio: 'cundinamarca 2 o 3 dias', lugar: 'Cundinamarca' }, tk);
  assert.equal(r.status, 200); assert(/COP/.test(r.data.precio) && /Cundinamarca/.test(r.data.envio));
  assert(/pesos colombianos/.test(cuerpoIA) && /No inventes|NO inventes/i.test(cuerpoIA), 'le pide a la IA no inventar y usar la moneda del pais');
  r = await api('POST', { accion: 'mejorar_precio', pais: 'zzz', precio: 'x' }, tk);
  assert.equal(r.status, 400, 'pais no valido');
  // guardar: reemplaza el pais, conserva los demas, y va al producto elegido
  r = await api('POST', { accion: 'guardar_precio_pais', producto_id: items[0].id, pais: 'colombia', precio: '1 unidad: $99.900 COP', envio: 'Cundinamarca 2-3 días' }, tk);
  assert.equal(r.status, 200); assert.equal(r.data.producto, 'Set A');
  let A = (await productos.leer()).items[0];
  assert.deepEqual(A.precios.map((x) => x.pais).sort(), ['colombia', 'peru']);
  assert.equal(A.envio.find((x) => x.pais === 'colombia').texto, 'Cundinamarca 2-3 días');
  r = await api('POST', { accion: 'guardar_precio_pais', producto_id: items[0].id, pais: 'colombia', precio: '1 unidad: $89.900 COP' }, tk);
  A = (await productos.leer()).items[0];
  assert.equal(A.precios.filter((x) => x.pais === 'colombia').length, 1, 'no se duplica el pais');
  assert.equal(A.precios.find((x) => x.pais === 'colombia').texto, '1 unidad: $89.900 COP');
  assert.equal(A.envio.find((x) => x.pais === 'colombia').texto, 'Cundinamarca 2-3 días', 'si no escribes envio, se conserva el que habia');
  // el producto B no se toco
  assert.equal((await productos.leer()).items[1].precios.length, 0);
  // la IA ve el precio nuevo
  assert(/Colombia: 1 unidad: \$89\.900 COP/.test(productos.detalle(A)), 'la IA usa el precio guardado');
  // validaciones
  r = await api('POST', { accion: 'guardar_precio_pais', pais: 'colombia', precio: '' }, tk); assert.equal(r.status, 400);
  r = await api('POST', { accion: 'guardar_precio_pais', pais: 'colombia', precio: 'x'.repeat(201) }, tk); assert.equal(r.status, 400);
  console.log('OK: precio por pais desde el aviso');
})().catch((e) => { console.error(e); process.exit(1); });
