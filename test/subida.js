const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.PAGE_ACCESS_TOKEN = 'x';
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY;
delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN;
const storage = require('../lib/storage');
const panel = require('../api/panel');
const comentarios = require('../lib/comentarios');

const llamadas = [];
global.fetch = async (u, o = {}) => {
  llamadas.push({ u: String(u), m: o.method });
  if (String(u).endsWith('/storage/v1/bucket')) return { ok: true, status: 200, text: async () => '{"name":"milchats"}' };
  if (String(u).includes('/object/upload/sign/')) return { ok: true, status: 200, text: async () => JSON.stringify({ url: '/object/upload/sign/milchats/m/x.jpg?token=abc' }) };
  return { ok: false, status: 404, text: async () => 'no' };
};
const MB = 1024 * 1024;
const falla = async (f, re) => { try { await f(); } catch (e) { assert(re.test(e.message), e.message); return; } assert.fail('debia fallar: ' + re); };

(async () => {
  // la accion del panel: solo administrador
  async function call(body, token) {
    let status = 200, data;
    const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
    await panel({ method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body }, res);
    return { status, data };
  }
  const adm = (await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  assert((await call({ accion: 'equipo_agregar', nombre: 'Ana', usuario: 'ana', password: 'secreta123', rol: 'agente' }, adm)).status === 200);
  const ag = (await call({ accion: 'login', usuario: 'ana', password: 'secreta123' })).data.token;
  let o = await call({ accion: 'subir_medio_url', nombre: 'a.png', mime: 'image/png', size: 1000 }, adm);
  assert.strictEqual(o.status, 400); assert(/Supabase conectado/.test(o.data.error), 'el admin llega a la accion');
  o = await call({ accion: 'subir_medio_url', mime: 'image/png', size: 1000 }, ag);
  assert.strictEqual(o.status, 403, 'un agente no puede subir archivos');
  o = await call({ accion: 'subir_medio_url', mime: 'application/zip', size: 1000 }, adm);
  assert.strictEqual(o.status, 400);

  // sin Supabase
  await falla(() => storage.firmarSubida({ mime: 'image/png', size: 100 }), /Supabase conectado/);

  process.env.SUPABASE_URL = 'https://proyecto.supabase.co/';
  process.env.SUPABASE_SERVICE_KEY = 'sb_secret_x';
  storage._reset();

  // validaciones
  await falla(() => storage.firmarSubida({ mime: 'application/pdf', size: 100 }), /Formato no permitido/);
  await falla(() => storage.firmarSubida({ mime: 'image/heic', size: 100 }), /Formato no permitido/);
  await falla(() => storage.firmarSubida({ mime: 'image/png', size: 0 }), /vacio/);
  await falla(() => storage.firmarSubida({ mime: 'image/png', size: 9 * MB }), /8 MB/);
  await falla(() => storage.firmarSubida({ mime: 'video/mp4', size: 26 * MB }), /25 MB/);
  assert.strictEqual(llamadas.length, 0, 'no debe llamar a Supabase si el archivo no es valido');

  // imagen valida
  const r = await storage.firmarSubida({ nombre: 'foto.png', mime: 'image/png', size: 2 * MB });
  assert.strictEqual(r.tipo, 'imagen');
  assert(/^https:\/\/proyecto\.supabase\.co\/storage\/v1\/object\/upload\/sign\/milchats\/m\/.+token=abc/.test(r.uploadUrl), r.uploadUrl);
  assert(/^https:\/\/proyecto\.supabase\.co\/storage\/v1\/object\/public\/milchats\/m\/[a-z0-9-]+\.png$/.test(r.publicUrl), r.publicUrl);
  // video valido (iPhone .mov)
  const v = await storage.firmarSubida({ mime: 'video/quicktime', size: 20 * MB });
  assert.strictEqual(v.tipo, 'video'); assert(v.publicUrl.endsWith('.mov'));
  // el bucket se crea una sola vez
  assert.strictEqual(llamadas.filter((l) => l.u.endsWith('/storage/v1/bucket')).length, 1);

  // la URL publica sirve como medio de la segunda respuesta
  const cfg = comentarios.normalizar({ venta: { medios: [{ id: 'a1', tipo: v.tipo, url: v.publicUrl, texto: '', activo: true }] } });
  assert.strictEqual(cfg.venta.medios[0].url, v.publicUrl);

  console.log('OK: subida de imagenes y videos (PC y celular)');
})().catch((e) => { console.error(e); process.exit(1); });
