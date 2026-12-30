// Acceso al panel con correo/contrasena y con Google. Lo importante: solo entra quien YA esta autorizado.
const assert = require('assert');
process.env.SESSION_SECRET = 'secreto-de-prueba-123456';
process.env.DASHBOARD_PASSWORD = 'clave-del-dueno-123';
process.env.ADMIN_EMAILS = 'Dueno@Gmail.com';
process.env.GOOGLE_CLIENT_ID = 'cid-123'; process.env.GOOGLE_CLIENT_SECRET = 'csec-456';
const auth = require('../lib/auth'), google = require('../lib/google');

let idToken = null, tokenOk = true;
global.fetch = async (url, o = {}) => ({ ok: tokenOk, status: tokenOk ? 200 : 400, json: async () => (tokenOk ? { id_token: idToken } : { error: 'x' }) });
const jwt = (p) => 'h.' + Buffer.from(JSON.stringify(p)).toString('base64url') + '.s';
const claims = (o = {}) => ({ iss: 'https://accounts.google.com', aud: 'cid-123', exp: Math.floor(Date.now() / 1000) + 600, email: 'ana@gmail.com', email_verified: true, ...o });
async function flujo(c, cookieMal) {
  const ini = await google.iniciar('https://milchatspro.com');
  const state = new URL(ini.url).searchParams.get('state'), nonce = new URL(ini.url).searchParams.get('nonce');
  idToken = jwt({ ...claims(), nonce, ...c.extra });
  if (c.nonce) idToken = jwt({ ...claims(), nonce: c.nonce, ...c.extra });
  return google.terminar({ code: 'c', state, navegador: cookieMal ? 'otra-cosa' : ini.navegador });
}
(async () => {
  // --- correo y contrasena ---
  await auth.agregar({ nombre: 'Ana', usuario: 'ana', password: 'clave-segura-1', rol: 'agente', email: 'Ana@Gmail.com' });
  let r = await auth.login('ana@gmail.com', 'clave-segura-1');
  assert(r.token && r.usuario === 'ana', 'el miembro entra con su correo y contrasena');
  assert((await auth.login('ana', 'clave-segura-1')).token, 'y sigue entrando con su usuario');
  assert((await auth.login('ana@gmail.com', 'mala')).status === 401, 'contrasena mala no entra');
  r = await auth.login('dueno@gmail.com', 'clave-del-dueno-123');
  assert(r.token && r.rol === 'admin' && r.usuario === 'admin', 'el dueno entra con su correo y la contrasena del panel');
  assert((await auth.login('admin', 'clave-del-dueno-123')).token, 'el dueno sigue entrando como admin');
  assert((await auth.login('otro@gmail.com', 'clave-del-dueno-123')).status === 401, 'un correo desconocido no entra aunque sepa la clave del dueno');
  await assert.rejects(() => auth.agregar({ nombre: 'B', usuario: 'beto', password: 'clave-segura-2', rol: 'agente', email: 'ana@gmail.com' }), /ya está en uso/, 'no repite correos');
  await assert.rejects(() => auth.agregar({ nombre: 'B', usuario: 'beto', password: 'clave-segura-2', rol: 'agente', email: 'no-es-correo' }), /correo no es válido/, 'valida el formato');
  for (let i = 0; i < 5; i++) await auth.login('ana@gmail.com', 'mala');
  assert((await auth.login('ana@gmail.com', 'clave-segura-1')).status === 429, 'tras 5 fallos se bloquea');

  // --- Google ---
  assert(google.configurado(), 'Google se detecta configurado');
  assert((await flujo({})) === 'ana@gmail.com', 'identidad de Google valida');
  r = await auth.loginGoogle('ana@gmail.com'); assert(r.token && r.usuario === 'ana' && r.rol === 'agente', 'un miembro autorizado entra con Google');
  r = await auth.loginGoogle('dueno@gmail.com'); assert(r.token && r.rol === 'admin', 'el correo del dueno entra como admin');
  r = await auth.loginGoogle('intruso@gmail.com'); assert(r.status === 403 && !r.token, 'un correo NO autorizado no entra');
  const l = await auth.listar(); l.find((m) => m.usuario === 'ana').activo = false; await require('../lib/store').set('equipo', l, 0);
  assert((await auth.loginGoogle('ana@gmail.com')).status === 403, 'un miembro desactivado no entra');

  await assert.rejects(() => flujo({ extra: { email_verified: false } }), /no tiene verificado/, 'rechaza correo sin verificar');
  await assert.rejects(() => flujo({ extra: { aud: 'otra-app' } }), /destinatario/, 'rechaza token de otra aplicacion');
  await assert.rejects(() => flujo({ extra: { iss: 'https://malo.com' } }), /emisor/, 'rechaza emisor falso');
  await assert.rejects(() => flujo({ extra: { exp: 1 } }), /venció/, 'rechaza token vencido');
  await assert.rejects(() => flujo({ nonce: 'otro' }), /nonce/, 'rechaza nonce distinto');
  await assert.rejects(() => flujo({}, true), /este navegador/, 'rechaza si la cookie del navegador no coincide');
  await assert.rejects(() => google.terminar({ code: 'c', state: 'a'.repeat(36), navegador: 'x' }), /caducó/, 'rechaza state inventado');
  const ini = await google.iniciar('https://milchatspro.com'); const st = new URL(ini.url).searchParams.get('state');
  idToken = jwt({ ...claims(), nonce: new URL(ini.url).searchParams.get('nonce') });
  await google.terminar({ code: 'c', state: st, navegador: ini.navegador });
  await assert.rejects(() => google.terminar({ code: 'c', state: st, navegador: ini.navegador }), /caducó/, 'el state sirve una sola vez');
  tokenOk = false; await assert.rejects(() => flujo({}), /no aceptó/, 'si Google rechaza el codigo, no entra'); tokenOk = true;

  const c1 = await google.guardarCodigo({ token: 'T' });
  assert((await google.canjearCodigo(c1)).token === 'T' && (await google.canjearCodigo(c1)) === null, 'el codigo de entrada sirve una sola vez');
  assert((await google.canjearCodigo('no-valido')) === null, 'codigo con forma invalida no sirve');
  delete process.env.GOOGLE_CLIENT_SECRET; assert(!google.configurado(), 'sin credenciales no se ofrece Google');
  console.log('login_google OK');
})().catch((e) => { console.error(e); process.exit(1); });
