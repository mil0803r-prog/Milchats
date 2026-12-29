// "Conectar con Facebook": inicio de sesion de Facebook para traer las paginas (y sus Business Managers)
// de la persona que inicia sesion, y conectarlas a MILCHATS con su propio token.
const crypto = require('crypto');

const G = 'https://graph.facebook.com/v21.0';
const PERMISOS = ['pages_show_list', 'pages_messaging', 'pages_manage_metadata', 'pages_read_engagement', 'pages_manage_engagement', 'pages_read_user_content', 'business_management', 'instagram_basic', 'instagram_manage_comments', 'instagram_manage_messages'];
const CAMPOS_BASE = ['messages', 'messaging_postbacks', 'message_echoes', 'feed'];
const CAMPOS = [...CAMPOS_BASE, 'message_reads']; // message_reads = Facebook avisa cuando el cliente ya vio el mensaje ("Visto")

const listo = () => !!(process.env.META_APP_ID && process.env.META_APP_SECRET);
const redirectUri = (origin) => `${origin}/api/fb/callback`;
const nonce = () => crypto.randomBytes(18).toString('hex');

async function gj(path, params = {}, metodo = 'GET') {
  const q = new URLSearchParams(params).toString();
  const r = await fetch(`${G}${path}${metodo === 'GET' && q ? '?' + q : ''}`, metodo === 'GET' ? undefined : { method: metodo, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: q });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error((j.error && j.error.message) || `Facebook respondio ${r.status}`);
  return j;
}

// Direccion de la ventana de inicio de sesion de Facebook
function urlLogin({ origin, state }) {
  const p = new URLSearchParams({ client_id: process.env.META_APP_ID, redirect_uri: redirectUri(origin), state, response_type: 'code' });
  // "Facebook Login for Business" usa una configuracion (config_id); el inicio de sesion clasico usa scope
  if (process.env.META_LOGIN_CONFIG_ID) { p.set('config_id', process.env.META_LOGIN_CONFIG_ID); p.set('override_default_response_type', 'true'); }
  else p.set('scope', PERMISOS.join(','));
  return `https://www.facebook.com/v21.0/dialog/oauth?${p}`;
}

// code -> token de usuario de larga duracion (con el, los tokens de pagina no caducan)
async function tokenDeUsuario({ code, origin }) {
  const corto = await gj('/oauth/access_token', { client_id: process.env.META_APP_ID, client_secret: process.env.META_APP_SECRET, redirect_uri: redirectUri(origin), code });
  try {
    const largo = await gj('/oauth/access_token', { grant_type: 'fb_exchange_token', client_id: process.env.META_APP_ID, client_secret: process.env.META_APP_SECRET, fb_exchange_token: corto.access_token });
    return largo.access_token || corto.access_token;
  } catch { return corto.access_token; }
}

// Token de usuario pegado a mano (p. ej. del Explorador de la API): se cambia por uno de larga duracion.
// Si Facebook no deja cambiarlo (ya era largo, o el cambio falla), se usa tal cual.
async function tokenLargo(token) {
  try {
    const j = await gj('/oauth/access_token', { grant_type: 'fb_exchange_token', client_id: process.env.META_APP_ID, client_secret: process.env.META_APP_SECRET, fb_exchange_token: token });
    return j.access_token || token;
  } catch { return token; }
}

async function todas(path, params, token, max = 5) {
  let out = [], url = null, n = 0;
  let j = await gj(path, { ...params, access_token: token, limit: '100' });
  for (;;) {
    out = out.concat(j.data || []);
    url = j.paging && j.paging.next;
    if (!url || ++n >= max) break;
    const r = await fetch(url); j = await r.json().catch(() => ({}));
    if (j.error) break;
  }
  return out;
}

// Paginas a las que la persona tiene acceso: directas (me/accounts) y las de sus Business Managers
async function paginasDe(tokenUsuario) {
  const mapa = new Map();
  const poner = (x, bm) => {
    if (!x || !x.id) return;
    const prev = mapa.get(x.id) || {};
    mapa.set(x.id, { id: String(x.id), nombre: x.name || prev.nombre || x.id, token: x.access_token || prev.token || '', foto: (x.picture && x.picture.data && x.picture.data.url) || prev.foto || '', bm: bm || (x.business ? { id: x.business.id, nombre: x.business.name } : prev.bm) || null });
  };
  for (const x of await todas('/me/accounts', { fields: 'id,name,access_token,picture{url},business{id,name}' }, tokenUsuario)) poner(x);
  let bms = [];
  try { bms = await todas('/me/businesses', { fields: 'id,name' }, tokenUsuario, 2); } catch { /* sin permiso de business_management */ }
  for (const b of bms) {
    for (const borde of ['owned_pages', 'client_pages']) {
      try { for (const x of await todas(`/${b.id}/${borde}`, { fields: 'id,name,access_token,picture{url}' }, tokenUsuario, 2)) poner(x, { id: b.id, nombre: b.name }); } catch { /* ese BM no deja ver sus paginas */ }
    }
  }
  const lista = [...mapa.values()];
  // algunas paginas del BM no traen token en la lista: se pide aparte
  for (const p of lista) {
    if (p.token) continue;
    try { const j = await gj(`/${p.id}`, { fields: 'access_token', access_token: tokenUsuario }); p.token = j.access_token || ''; } catch { /* sin acceso */ }
  }
  return lista.filter((p) => p.token).sort((a, b) => a.nombre.localeCompare(b.nombre));
}

async function persona(tokenUsuario) {
  try { const j = await gj('/me', { fields: 'name', access_token: tokenUsuario }); return j.name || ''; } catch { return ''; }
}

// Comprueba que el token de la pagina sirve y de quien es
async function verificar(pageId, tokenPagina) {
  const j = await gj(`/${pageId}`, { fields: 'id,name,picture{url}', access_token: tokenPagina });
  return { id: String(j.id), nombre: j.name, foto: (j.picture && j.picture.data && j.picture.data.url) || '' };
}
// La pagina empieza a mandar sus mensajes y comentarios al webhook de la app
async function suscribir(pageId, tokenPagina) {
  try { await gj(`/${pageId}/subscribed_apps`, { subscribed_fields: CAMPOS.join(','), access_token: tokenPagina }, 'POST'); }
  catch (e) { await gj(`/${pageId}/subscribed_apps`, { subscribed_fields: CAMPOS_BASE.join(','), access_token: tokenPagina }, 'POST'); } // si Meta no acepta "Visto", al menos lo de siempre
  return revisarSuscripcion(pageId, tokenPagina);
}
async function revisarSuscripcion(pageId, tokenPagina) {
  const j = await gj(`/${pageId}/subscribed_apps`, { access_token: tokenPagina });
  const app = (j.data || []).find((a) => String(a.id) === String(process.env.META_APP_ID)) || (j.data || [])[0];
  const campos = (app && (app.subscribed_fields || [])) || [];
  return { suscrita: !!app && CAMPOS_BASE.every((c) => campos.includes(c)), lecturas: campos.includes('message_reads'), campos };
}

module.exports = { tokenLargo, persona, listo, urlLogin, redirectUri, nonce, tokenDeUsuario, paginasDe, verificar, suscribir, revisarSuscripcion, PERMISOS, CAMPOS };
