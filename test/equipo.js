const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.PAGE_ACCESS_TOKEN = 'x';
global.fetch = async () => ({ ok: true, json: async () => ({ id: 'ok' }) });
const panel = require('../api/panel');

async function call(method, body, token) {
  const req = { method, headers: token ? { authorization: 'Bearer ' + token } : {}, body };
  let status = 200, data;
  const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel(req, res); return { status, data };
}
(async () => {
  // sin sesion / login incorrecto
  assert.equal((await call('GET')).status, 401);
  assert.equal((await call('POST', { accion: 'login', usuario: 'admin', password: 'mala' })).status, 401);
  // login del dueno
  let r = await call('POST', { accion: 'login', usuario: 'ADMIN', password: 'clave-dueno-123' });
  assert.equal(r.status, 200); assert.equal(r.data.rol, 'admin');
  const adm = r.data.token;
  r = await call('GET', undefined, adm);
  assert.equal(r.status, 200); assert(r.data.ia && Array.isArray(r.data.equipo)); assert.equal(r.data.yo.rol, 'admin');

  // agregar miembro (validaciones)
  const nuevo = (o) => call('POST', { accion: 'equipo_agregar', nombre: 'Ana', usuario: 'ana', password: 'secreta123', rol: 'agente', ...o }, adm);
  assert.equal((await nuevo({ password: 'corta' })).status, 400);
  assert.equal((await nuevo({ usuario: 'A b' })).status, 400);
  assert.equal((await nuevo({ usuario: 'admin' })).status, 400);
  assert.equal((await nuevo({ rol: 'dios' })).status, 400);
  assert.equal((await nuevo()).status, 200);
  assert.equal((await nuevo()).status, 400, 'usuario duplicado');

  // la lista no filtra hashes
  r = await call('GET', undefined, adm);
  assert.equal(r.data.equipo.length, 1); assert(!JSON.stringify(r.data.equipo).match(/hash|salt|secreta123/));

  // login del agente
  r = await call('POST', { accion: 'login', usuario: 'ana', password: 'secreta123' });
  assert.equal(r.status, 200); assert.equal(r.data.rol, 'agente');
  const ag = r.data.token;
  r = await call('GET', undefined, ag);
  assert.equal(r.status, 200); assert(!r.data.ia && !r.data.equipo, 'el agente no ve IA ni equipo');
  // el agente puede atender, no administrar
  assert.equal((await call('POST', { accion: 'enviar_mensaje', psid: 'u1', texto: 'hola' }, ag)).status, 200);
  r = await call('GET', undefined, ag);
  const msg = r.data.mensajes.find((m) => m.rol === 'humano'); assert.equal(msg.por, 'Ana');
  for (const a of ['guardar_ia', 'probar_ia', 'equipo_agregar', 'equipo_editar', 'equipo_eliminar'])
    assert.equal((await call('POST', { accion: a }, ag)).status, 403, a);

  // token manipulado / caducado
  assert.equal((await call('GET', undefined, ag.slice(0, -2) + 'xx')).status, 401);
  const auth = require('../lib/auth');
  assert.equal((await call('GET', undefined, auth.firmar({ u: 'ana', exp: Date.now() - 1000 }))).status, 401);

  // desactivar -> pierde acceso al instante; reactivar; cambiar contraseña; eliminar
  const id = (await call('GET', undefined, adm)).data.equipo[0].id;
  await call('POST', { accion: 'equipo_editar', id, activo: false }, adm);
  assert.equal((await call('GET', undefined, ag)).status, 401);
  assert.equal((await call('POST', { accion: 'login', usuario: 'ana', password: 'secreta123' })).status, 401);
  await call('POST', { accion: 'equipo_editar', id, activo: true, password: 'nueva-clave-9' }, adm);
  assert.equal((await call('POST', { accion: 'login', usuario: 'ana', password: 'secreta123' })).status, 401);
  assert.equal((await call('POST', { accion: 'login', usuario: 'ana', password: 'nueva-clave-9' })).status, 200);
  await call('POST', { accion: 'equipo_eliminar', id }, adm);
  assert.equal((await call('GET', undefined, ag)).status, 401);

  // bloqueo tras 5 intentos fallidos
  for (let i = 0; i < 5; i++) await call('POST', { accion: 'login', usuario: 'luis', password: 'x' });
  assert.equal((await call('POST', { accion: 'login', usuario: 'luis', password: 'x' })).status, 429);
  console.log('OK: equipo');
})().catch((e) => { console.error(e); process.exit(1); });
