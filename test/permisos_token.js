// El acceso guardado de la pagina puede ser VIEJO (sin los permisos que Meta ya aprobo): la app debe decir cuales faltan.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123'; process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'tokviejo';
process.env.META_APP_ID = 'APP'; process.env.META_APP_SECRET = 'SEC';
let scopes = ['pages_messaging', 'pages_show_list', 'pages_read_engagement'], valido = true, pedidos = [];
global.fetch = async (u) => {
  u = decodeURIComponent(String(u)); pedidos.push(u);
  const j = (o, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => o, text: async () => JSON.stringify(o) });
  if (/debug_token/.test(u)) return j({ data: { is_valid: valido, scopes, type: 'PAGE', expires_at: 0 } });
  if (/\/PAGE\?/.test(u)) return j({ id: 'PAGE', name: 'MilStore', picture: { data: { url: 'https://x/y.jpg' } } });
  return j({ data: [] });
};
const pt = require('../lib/permisostoken'); const panel = require('../api/panel');
async function call(body, token) {
  const req = { method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body };
  let status = 200, data; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel(req, res); return { status, data };
}
(async () => {
  let r = await pt.revisar('tokviejo');
  assert.deepStrictEqual(r.faltan.sort(), ['pages_manage_engagement', 'pages_manage_metadata', 'pages_read_user_content'], 'dice EXACTAMENTE cuales faltan');
  assert(pedidos.some((u) => /input_token=tokviejo/.test(u) && /access_token=APP\|SEC/.test(u)), 'pregunta a Facebook con la llave de la app');
  scopes = pt.NECESARIOS.slice(); r = await pt.revisar('tokviejo');
  assert.deepStrictEqual(r.faltan, [], 'con todo aprobado no falta nada');
  valido = false; r = await pt.revisar('tokviejo'); assert.strictEqual(r.valido, false); assert(r.faltan.length > 0, 'un acceso vencido cuenta como incompleto');
  valido = true; delete process.env.META_APP_SECRET; r = await pt.revisar('tokviejo'); assert.strictEqual(r.ok, false); assert.strictEqual(r.motivo, 'sin_app', 'sin la llave de la app no inventa nada');
  process.env.META_APP_SECRET = 'SEC'; scopes = ['pages_messaging'];
  const tk = (await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  const rep = await call({ accion: 'pagina_revisar', id: 'PAGE' }, tk);
  assert(rep.data.permisos && rep.data.permisos.faltan.includes('pages_manage_engagement'), 'Revisar conexion trae los permisos que faltan');
  const rr = await call({ accion: 'reparar_errores' }, tk);
  assert(rr.data.permisos && rr.data.permisos.faltan.length > 0, 'el boton Error tambien dice la causa real');
  console.log('OK: permisos del acceso de la pagina');
})().catch((e) => { console.error(e); process.exit(1); });
