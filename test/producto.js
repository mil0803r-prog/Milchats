const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ACCESS_TOKEN = 'x';
let ultimoSistema = '';
global.fetch = async (u, o) => {
  try { const j = JSON.parse(o.body); if (j.messages) ultimoSistema = j.messages[0].content; } catch {}
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"accion":"responder","mensaje":"ok"}' } }], usage: {} }), text: async () => '' };
};
const panel = require('../api/panel');
const ai = require('../lib/ai');

async function call(method, body, token) {
  const req = { method, headers: token ? { authorization: 'Bearer ' + token } : {}, body };
  let status = 200, data;
  const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel(req, res); return { status, data };
}
(async () => {
  const adm = (await call('POST', { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;

  // sin prompt guardado: usa la plantilla
  await ai.pensar({ canal: 'messenger', historial: [], texto: 'hola' });
  assert(ultimoSistema.includes('[COMPLETAR]'), 'sin prompt usa config/negocio.md');

  // validaciones
  assert.equal((await call('POST', { accion: 'guardar_producto', texto: '   ' }, adm)).status, 400);
  assert.equal((await call('POST', { accion: 'guardar_producto', texto: 'x'.repeat(60001) }, adm)).status, 400);

  // un agente no puede guardarlo
  await call('POST', { accion: 'equipo_agregar', nombre: 'Ana', usuario: 'ana', password: 'secreta123', rol: 'agente' }, adm);
  const ag = (await call('POST', { accion: 'login', usuario: 'ana', password: 'secreta123' })).data.token;
  assert.equal((await call('POST', { accion: 'guardar_producto', texto: 'hack' }, ag)).status, 403);
  assert(!('producto' in (await call('GET', undefined, ag)).data), 'el agente no ve el prompt');

  // guardar y usar
  const T = 'PRODUCTO: Set Llave y Corazon. Precio Peru: 99 PEN. Entrega 3 dias.';
  assert.equal((await call('POST', { accion: 'guardar_producto', texto: T }, adm)).status, 200);
  assert.equal((await call('GET', undefined, adm)).data.producto.texto, T);
  await ai.pensar({ canal: 'messenger', historial: [], texto: 'precio?' });
  assert(ultimoSistema.includes(T) && !ultimoSistema.includes('[COMPLETAR]'), 'la IA usa el prompt del panel');

  // quitar -> vuelve a la plantilla
  assert.equal((await call('POST', { accion: 'borrar_producto' }, adm)).status, 200);
  await ai.pensar({ canal: 'messenger', historial: [], texto: 'hola' });
  assert(ultimoSistema.includes('[COMPLETAR]'));
  console.log('OK: prompt del producto');
})().catch((e) => { console.error(e); process.exit(1); });
