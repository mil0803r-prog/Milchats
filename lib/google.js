// Inicio de sesion con Google para el panel. Solo entran los correos que el administrador ya autorizo
// (ADMIN_EMAILS o el correo de un miembro del equipo). Nadie se registra solo.
const crypto = require('crypto');
const store = require('./store');

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const configurado = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const redirectUri = (origin) => `${origin}/api/google/callback`;
const hex = (n) => crypto.randomBytes(n).toString('hex');
const huella = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

// Paso 1: devuelve la direccion de Google a la que se manda a la persona, y el valor para la cookie anti-falsificacion
async function iniciar(origin) {
  if (!configurado()) throw new Error('Google no está configurado todavía');
  const state = hex(18), nonce = hex(16), navegador = hex(16);
  await store.set(`g:state:${state}`, { origin, nonce, navegador: huella(navegador) }, 600);
  const p = new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(origin), response_type: 'code', scope: 'openid email', state, nonce, prompt: 'select_account' });
  return { url: `${AUTH}?${p}`, state, navegador };
}

// Paso 2: cambia el codigo por la identidad y comprueba TODO antes de confiar en el correo
async function terminar({ code, state, navegador }) {
  const s = /^[a-f0-9]{36}$/.test(String(state || '')) ? await store.get(`g:state:${state}`) : null;
  if (!s) throw new Error('La sesión caducó. Vuelve a pulsar «Continuar con Google».');
  await store.borrar(`g:state:${state}`); // un solo uso
  if (!navegador || huella(navegador) !== s.navegador) throw new Error('No se pudo comprobar que el inicio de sesión salió de este navegador. Inténtalo otra vez.');
  if (!code) throw new Error('Cancelaste el inicio de sesión con Google.');
  const r = await fetch(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(12000),
    body: new URLSearchParams({ code: String(code), client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri(s.origin), grant_type: 'authorization_code' }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id_token) throw new Error('Google no aceptó el inicio de sesión. Inténtalo otra vez.');
  // El token llega directo de Google por conexion segura, asi que no hace falta verificar la firma; si hay que verificar a quien va dirigido
  let p; try { p = JSON.parse(Buffer.from(String(j.id_token).split('.')[1], 'base64url').toString()); } catch { throw new Error('Respuesta de Google no válida'); }
  if (p.aud !== process.env.GOOGLE_CLIENT_ID) throw new Error('Respuesta de Google no válida (destinatario)');
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(p.iss)) throw new Error('Respuesta de Google no válida (emisor)');
  if (!(p.exp * 1000 > Date.now())) throw new Error('La respuesta de Google ya venció');
  if (p.nonce !== s.nonce) throw new Error('Respuesta de Google no válida (nonce)');
  if (p.email_verified !== true) throw new Error('Google no tiene verificado ese correo');
  return String(p.email || '').trim().toLowerCase();
}

// Codigo de un solo uso (2 minutos) que el panel cambia por la sesion: el token nunca viaja en la direccion
async function guardarCodigo(sesion) { const c = hex(16); await store.set(`g:cod:${c}`, sesion, 120); return c; }
async function canjearCodigo(c) {
  if (!/^[a-f0-9]{32}$/.test(String(c || ''))) return null;
  const s = await store.get(`g:cod:${c}`);
  if (s) await store.borrar(`g:cod:${c}`);
  return s || null;
}
module.exports = { configurado, iniciar, terminar, guardarCodigo, canjearCodigo };
