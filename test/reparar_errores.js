// Con los permisos ya aprobados, los errores viejos (fotos/nombres, limite) se reintentan y desaparecen solos.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x';
delete process.env.SUPABASE_URL; delete process.env.UPSTASH_REDIS_REST_URL;
let aprobado = false;
global.fetch = async (u) => {
  u = decodeURIComponent(String(u));
  const j = (o, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => o, text: async () => JSON.stringify(o) });
  if (!u.includes('graph.facebook.com')) return j({});
  if (!aprobado) return j({ error: { code: 10, message: '(#10) This endpoint requires the pages_messaging permission' } }, false);
  if (/\/(U1|U2)\?/.test(u)) return j({ first_name: 'Cliente', last_name: u.includes('/U1?') ? 'Uno' : 'Dos', profile_pic: 'https://foto/' + (u.includes('/U1?') ? 'u1' : 'u2') + '.jpg' });
  return j({});
};
const store = require('../lib/store');
const limite = require('../lib/limite');
const panel = require('../api/panel');
async function api(method, body, token) {
  const req = { method, headers: token ? { authorization: 'Bearer ' + token } : {}, body };
  let status = 200, data; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel(req, res); return { status, data };
}
(async () => {
  const login = await api('POST', { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' });
  const tk = login.data.token;
  await store.push('log:mensajes', { psid: 'U1', rol: 'cliente', texto: 'hola', ts: new Date().toISOString() });
  await store.push('log:mensajes', { psid: 'U2', rol: 'cliente', texto: 'hola', ts: new Date().toISOString() });
  await limite.marcar(4, 'limite viejo');
  // 1) Antes de la aprobacion: falla y deja el error guardado con su causa
  let r = await api('POST', { accion: 'reparar_errores' }, tk);
  assert.strictEqual(r.status, 200); assert.strictEqual(r.data.arreglados, 0);
  assert(r.data.error && r.data.detalle, 'dice la causa real si sigue fallando'); assert(/aprob|Conectar con Facebook/i.test(r.data.error.solucion), 'explica que hay que reconectar');
  assert.strictEqual(await limite.activo(), false, 'la pausa por limite se libero para reintentar');
  assert((await store.get('perfil:error')), 'el error queda anotado');
  // 2) Ya aprobado: se arregla y el aviso viejo desaparece
  aprobado = true;
  r = await api('POST', { accion: 'reparar_errores' }, tk);
  assert.strictEqual(r.data.arreglados, 2, 'trajo los 2 perfiles'); assert(!r.data.error, 'sin error');
  assert.strictEqual(await store.get('perfil:error'), null, 'el aviso viejo se borro');
  const p1 = await store.get('perfil:U1'); assert.strictEqual(p1.nombre, 'Cliente Uno'); assert(p1.foto && !p1.fallo);
  // 3) Solo el administrador puede repararlo
  const eq = await api('POST', { accion: 'reparar_errores' }, 'token-malo');
  assert.notStrictEqual(eq.status, 200);
  console.log('OK: reparar errores con permisos aprobados');
})().catch((e) => { console.error(e); process.exit(1); });
