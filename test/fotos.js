const assert = require('assert');
process.env.PAGE_ID = 'PAGE1';
process.env.PAGE_ACCESS_TOKEN = 'tok';
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.META_APP_SECRET = 'secreto-app';

const llamadas = [];
let modo = 'normal';
const IMG = Buffer.from('89504e470d0a1a0a', 'hex');
global.fetch = async (url) => {
  const u = String(url); llamadas.push(u);
  const ok = (o) => ({ ok: true, status: 200, json: async () => o, headers: { get: () => 'image/png' }, arrayBuffer: async () => IMG });
  const err = (m, c) => ({ ok: false, status: 400, json: async () => ({ error: { message: m, code: c } }), headers: { get: () => 'text/plain' }, arrayBuffer: async () => Buffer.alloc(0) });
  if (u.startsWith('https://cdn.example/')) return u.includes('vieja') ? err('expirada', 403) : ok({});
  // U1: el primer metodo falla, el segundo (name) funciona
  if (u.includes('/U1?') && u.includes('first_name')) return err('(#100) Tried accessing nonexisting field', 100);
  if (u.includes('/U1?') && u.includes('fields=name')) return ok({ name: 'Ana Perez', profile_pic: 'https://cdn.example/ana.png' });
  // U2: sin nombre por perfil -> conversaciones; foto por /picture
  if (u.includes('/U2?')) return err('(#10) No tiene permiso', 10);
  if (u.includes('/PAGE1/conversations')) return ok({ data: [{ participants: { data: [{ id: 'PAGE1', name: 'MilStore' }, { id: 'U2', name: 'Luis Gomez' }] } }] });
  if (u.includes('/U2/picture')) return ok({ data: { url: 'https://cdn.example/luis.png', is_silhouette: false } });
  // U3: Meta no da nada
  if (u.includes('/U3')) return err('(#10) Application does not have permission for this action', 10);
  // U4: foto guardada ya caduco; el perfil da una nueva
  if (u.includes('/U4?')) return ok({ first_name: 'Eva', last_name: 'Rios', profile_pic: 'https://cdn.example/eva-nueva.png' });
  return ok({});
};
const store = require('../lib/store');
const meta = require('../lib/meta');
const bot = require('../lib/bot');
const foto = require('../lib/foto');
const fotoApi = require('../api/foto');
const panel = require('../api/panel');

async function api(handler, req) {
  let status = 200, body, headers = {};
  const res = { setHeader(k, v) { headers[k] = v; }, status(c) { status = c; return res; }, json(o) { body = o; return res; }, end(b) { body = b; return res; } };
  await handler(req, res); return { status, body, headers };
}

(async () => {
  // 1) metodo de respaldo "name"
  let p = await bot.asegurarPerfil('U1');
  assert.equal(p.nombre, 'Ana Perez'); assert.equal(p.foto, 'https://cdn.example/ana.png');
  // 2) nombre por conversaciones + foto por /picture
  p = await bot.asegurarPerfil('U2');
  assert.equal(p.nombre, 'Luis Gomez'); assert.equal(p.foto, 'https://cdn.example/luis.png');
  // 3) Meta no entrega nada: se guarda el error y no se reintenta de inmediato
  p = await bot.asegurarPerfil('U3', 'Maria (del comentario)');
  assert.equal(p.nombre, 'Maria (del comentario)'); assert.equal(p.fallo, true);
  const err = await store.get('perfil:error');
  assert(err && err.msg.includes('permission'), 'guarda el error de Meta: ' + JSON.stringify(err));
  let n = llamadas.length;
  await bot.asegurarPerfil('U3', 'Maria (del comentario)');
  assert.equal(llamadas.length, n, 'no reintenta antes de 10 minutos');
  await bot.asegurarPerfil('U3', 'Maria (del comentario)', true);
  assert(llamadas.length > n, 'forzar si reintenta');

  // 4) enlaces firmados
  assert(foto.verificar('U1', foto.firmar('U1')));
  assert(!foto.verificar('U1', 'x'.repeat(32)) && !foto.verificar('U2', foto.firmar('U1')));
  const q = (id, s) => ({ method: 'GET', query: { id, s } });
  assert.equal((await api(fotoApi, q('U1', 'mala'))).status, 403);
  let r = await api(fotoApi, q('U1', foto.firmar('U1')));
  assert.equal(r.status, 200); assert.equal(r.headers['Content-Type'], 'image/png'); assert(Buffer.isBuffer(r.body) && r.body.length === IMG.length);
  assert(/private/.test(r.headers['Cache-Control']));
  // 5) foto caducada -> pide una fresca y la guarda
  await store.set('perfil:U4', { nombre: 'Eva Rios', foto: 'https://cdn.example/vieja.png', ts: new Date().toISOString() }, 3600);
  r = await api(fotoApi, q('U4', foto.firmar('U4')));
  assert.equal(r.status, 200);
  assert.equal((await store.get('perfil:U4')).foto, 'https://cdn.example/eva-nueva.png');
  // sin foto posible -> 404 (el panel muestra la inicial)
  assert.equal((await api(fotoApi, q('U3', foto.firmar('U3')))).status, 404);

  // 6) el panel rellena chats antiguos y entrega fotos por nuestro servidor
  await store.push('log:mensajes', { psid: 'U5', rol: 'cliente', texto: 'hola', ts: new Date().toISOString() });
  await store.push('log:mensajes', { psid: 'U3', rol: 'cliente', texto: 'hola', ts: new Date().toISOString() });
  global.fetch = ((orig) => async (url) => String(url).includes('/U5?') ? { ok: true, status: 200, json: async () => ({ first_name: 'Rosa', last_name: 'Diaz', profile_pic: 'https://cdn.example/rosa.png' }) } : orig(url))(global.fetch);
  const login = await api(panel, { method: 'POST', headers: {}, body: { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' } });
  const auth = { authorization: 'Bearer ' + login.body.token };
  // abrir el panel NO espera a Facebook: solo lee lo ya guardado (antes esto lo hacia tardar o fallar)
  const antes = llamadas.length;
  let get = await api(panel, { method: 'GET', headers: auth });
  assert.equal(llamadas.length, antes, 'abrir el panel no llama a Facebook');
  assert(!get.body.perfiles.U5, 'todavia no se buscó el perfil de U5');
  // la busqueda se hace aparte
  await api(panel, { method: 'POST', headers: auth, body: { accion: 'refrescar_perfiles' } });
  get = await api(panel, { method: 'GET', headers: auth });
  const pr = get.body.perfiles.U5;
  assert.equal(pr.nombre, 'Rosa Diaz');
  assert(pr.foto.startsWith('/api/foto?id=U5&s='), 'la foto sale por nuestro servidor: ' + pr.foto);
  assert(!JSON.stringify(get.body).includes('cdn.example'), 'el panel no recibe URLs de Facebook');
  assert(get.body.perfilError && get.body.sinPerfil >= 1, 'el admin ve el error de Meta');
  console.log('OK: fotos y nombres');
})().catch((e) => { console.error(e); process.exit(1); });
