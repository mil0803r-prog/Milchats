// Casilla "No soy un robot" de Cloudflare: sin la clave en Vercel el login sigue igual; con la clave, sin casilla no se entra.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x';
delete process.env.TURNSTILE_SECRET; delete process.env.TURNSTILE_SITEKEY;
const cap = require('../lib/captcha'), panel = require('../api/panel');
async function call(body) {
  let data, status = 200; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; }, send(o) { data = o; return res; } };
  await panel({ method: 'POST', headers: {}, body, query: {} }, res); return { status, data };
}
(async () => {
  // 1) apagada (no hay clave): no pide nada ni verifica nada, y el login funciona
  assert.strictEqual(cap.activo(), false); assert.strictEqual(cap.sitekey(), '');
  assert.strictEqual((await cap.verificar('', '')).ok, true);
  assert.strictEqual((await call({ accion: 'login_opciones' })).data.captcha, '', 'sin clave no se muestra la casilla');
  const ok = await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' });
  assert.strictEqual(ok.status, 200, 'sin clave el login entra como siempre'); assert(ok.data.token);

  // 2) encendida
  process.env.TURNSTILE_SECRET = 'secreto-de-prueba';
  const real = global.fetch; let llamadas = [], respuesta = { success: true };
  global.fetch = async (url, op) => { llamadas.push({ url: String(url), cuerpo: String(op && op.body) }); if (respuesta instanceof Error) throw respuesta; return { json: async () => respuesta }; };
  assert.strictEqual(cap.activo(), true); assert.strictEqual(cap.sitekey(), '0x4AAAAAAHKZNqrI-SjhRcMl');
  assert.strictEqual((await call({ accion: 'login_opciones' })).data.captcha, '0x4AAAAAAHKZNqrI-SjhRcMl', 'con clave el panel recibe la clave publica');
  // sin marcar la casilla: no entra y ni siquiera llama a Cloudflare
  llamadas = [];
  let r = await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' });
  assert.strictEqual(r.status, 400); assert(/verificaci/i.test(r.data.error)); assert.strictEqual(llamadas.length, 0);
  // casilla marcada y Cloudflare la acepta: entra
  respuesta = { success: true };
  r = await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123', captcha: 'token-bueno' });
  assert.strictEqual(r.status, 200); assert(r.data.token);
  assert(llamadas[0].url.includes('challenges.cloudflare.com/turnstile/v0/siteverify')); assert(llamadas[0].cuerpo.includes('response=token-bueno') && llamadas[0].cuerpo.includes('secret=secreto-de-prueba'));
  // Cloudflare la rechaza: no entra, aunque la clave sea correcta
  respuesta = { success: false, 'error-codes': ['invalid-input-response'] };
  r = await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123', captcha: 'token-falso' });
  assert.strictEqual(r.status, 400, 'un token falso no entra'); assert(!r.data.token);
  assert(r.data.error.includes('invalid-input-response'), 'el aviso dice el motivo real que da Cloudflare');
  // clave secreta mal puesta en Vercel: NO te deja fuera del panel (se avisa en el registro del servidor)
  respuesta = { success: false, 'error-codes': ['invalid-input-secret'] }; const antes0 = console.error; console.error = () => {};
  r = await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123', captcha: 'token-x' });
  console.error = antes0; assert.strictEqual(r.status, 200, 'una clave secreta mala no bloquea el login'); assert(r.data.token);
  // crear cuenta tambien la pide
  r = await call({ accion: 'registro', nombre: 'X', email: 'x@example.com', password: 'abc12345' });
  assert.strictEqual(r.status, 400); assert(/verificaci/i.test(r.data.error));
  // Cloudflare caido: no te deja fuera
  respuesta = new Error('sin red'); const antes = console.error; console.error = () => {};
  r = await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123', captcha: 'token-x' });
  console.error = antes; assert.strictEqual(r.status, 200, 'si Cloudflare no responde, el login sigue');
  global.fetch = real; delete process.env.TURNSTILE_SECRET;
  console.log('captcha OK');
})().catch((e) => { console.error(e); process.exit(1); });
