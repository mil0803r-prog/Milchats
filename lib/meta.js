const G = 'https://graph.facebook.com/v21.0';
const crypto = require('crypto');
const ctx = require('./ctx');
const limite = require('./limite');

// Token de la pagina con la que se esta trabajando (varias paginas); si no hay contexto, el de Vercel
// Las claves de Vercel son solo del espacio del dueno; cualquier otro espacio usa unicamente lo que conecto el
function token() { return ctx.token() || (ctx.ws() ? '' : process.env.PAGE_ACCESS_TOKEN); }
const pageId = () => ctx.pageId() || (ctx.ws() ? '' : process.env.PAGE_ID);

async function graph(path, body) {
  const r = await fetch(`${G}${path}?access_token=${encodeURIComponent(token())}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) console.error('Graph error', path, JSON.stringify(j));
  if (j && j.error && limite.esLimite(j.error.code)) await limite.marcar(j.error.code, j.error.message);
  return j;
}

// Los clientes de WhatsApp ("wa:numero") salen por la API de WhatsApp; el resto, por Messenger/Instagram
const wa = () => require('./waapi');
const esWA = (id) => typeof id === 'string' && id.startsWith('wa:');
const enviarMensaje = (psid, texto) =>
  esWA(psid) ? wa().enviarTexto(psid, texto) : graph('/me/messages', { recipient: { id: psid }, messaging_type: 'RESPONSE', message: { text: texto } });

// Mensaje con un boton de enlace (plantilla "button" de Messenger): el texto y un boton que abre la direccion.
const enviarBoton = (psid, texto, titulo, url) =>
  esWA(psid) ? wa().enviarTexto(psid, `${texto}\n\n${titulo}: ${url}`) : graph('/me/messages', { recipient: { id: psid }, messaging_type: 'RESPONSE', message: { attachment: { type: 'template', payload: { template_type: 'button', text: String(texto).slice(0, 640), buttons: [{ type: 'web_url', url, title: String(titulo).slice(0, 20) }] } } } });

// Respaldo si Meta no acepta la plantilla "button": una tarjeta con titulo y el mismo boton de enlace.
const enviarTarjeta = (psid, titulo, boton, url) =>
  esWA(psid) ? wa().enviarTexto(psid, `${titulo}\n${boton}: ${url}`) : graph('/me/messages', { recipient: { id: psid }, messaging_type: 'RESPONSE', message: { attachment: { type: 'template', payload: { template_type: 'generic', elements: [{ title: String(titulo).slice(0, 80), buttons: [{ type: 'web_url', url, title: String(boton).slice(0, 20) }] }] } } } });

// "Escribiendo..." (los tres puntitos). No cuenta como mensaje; si falla no pasa nada.
const escribiendo = (psid) =>
  esWA(psid) ? Promise.resolve(null) : graph('/me/messages', { recipient: { id: psid }, sender_action: 'typing_on' }).catch(() => null);

// Imagen o video por URL publica (https). Messenger lo descarga desde esa direccion.
const enviarAdjunto = (psid, tipo, url) =>
  esWA(psid) ? wa().enviarMedia(psid, tipo, url) : graph('/me/messages', { recipient: { id: psid }, messaging_type: 'RESPONSE', message: { attachment: { type: tipo === 'video' ? 'video' : 'image', payload: { url, is_reusable: true } } } });

// Si el comentario es de Instagram (ctx.canal), se usan los endpoints de Instagram; el resto es igual que Facebook
const esIG = () => ctx.canal() === 'instagram';
const responderComentario = (commentId, texto) =>
  esIG() ? require('./instagram').responderComentario(commentId, texto) : graph(`/${commentId}/comments`, { message: texto });

// Mensaje privado a quien comento (solo 1 por comentario, dentro de 7 dias)
const mensajePrivadoDesdeComentario = (commentId, texto) =>
  esIG() ? require('./instagram').mensajePrivadoDesdeComentario(commentId, texto, ctx.igId()) : graph('/me/messages', { recipient: { comment_id: commentId }, message: { text: texto } });

// Me gusta de la pagina en el comentario del cliente
const darMeGusta = (commentId) => (esIG() ? Promise.resolve({}) : graph(`/${commentId}/likes`, {})); // Instagram no deja dar me gusta por API
const ocultarComentario = (commentId) => (esIG() ? require('./instagram').ocultarComentario(commentId) : graph(`/${commentId}`, { is_hidden: true }));

// ---------- Nombre y foto del cliente ----------
// Meta no siempre entrega estos datos (depende de permisos), asi que se prueban varios metodos.
let _ultimoError = '';
const ultimoError = () => _ultimoError;
const _t = (ms) => ({ signal: AbortSignal.timeout(ms || 5000) });

async function _get(path, params, ms) {
  const q = new URLSearchParams({ ...params, access_token: token() });
  try {
    const r = await fetch(`${G}${path}?${q}`, _t(ms));
    const j = await r.json();
    if (!r.ok || j.error) {
      const e = j.error || {};
      _ultimoError = `(#${e.code || r.status}) ${e.message || 'error desconocido'}`.slice(0, 300);
      if (limite.esLimite(e.code)) await limite.marcar(e.code, e.message);
      return null;
    }
    return j;
  } catch (e) { _ultimoError = `Sin respuesta de Meta: ${e.message}`; return null; }
}

// Etiquetas de Messenger. 1) Las de la bandeja de la pagina, por conversacion; 2) las "custom labels" de la API (por persona).
async function conversacionesEtiquetas(after) {
  _ultimoError = '';
  const p = { fields: 'participants{id},labels{name}', limit: '50', platform: 'messenger' };
  if (after) p.after = after;
  return _get(`/${encodeURIComponent(pageId())}/conversations`, p);
}
async function etiquetasDe(psid) {
  _ultimoError = '';
  const j = await _get(`/${encodeURIComponent(psid)}/custom_labels`, { fields: 'name', limit: '25' });
  return j && Array.isArray(j.data) ? j.data.map((x) => String(x.name || '').trim()).filter(Boolean) : null;
}

// Historial: conversaciones de la pagina con sus mensajes (nombre de cada persona, quien escribio, cuando y que adjuntos).
const CAMPOS_MSG = 'message,from,created_time,attachments{mime_type,name}';
async function conversacionesHistorial(after, n = 8, msgs = 60) {
  _ultimoError = '';
  const p = { fields: `participants,updated_time,messages.limit(${msgs}){${CAMPOS_MSG}}`, limit: String(n), platform: 'messenger' };
  if (after) p.after = after;
  return _get(`/${encodeURIComponent(pageId())}/conversations`, p, 12000);
}
// Mensajes mas viejos de UNA conversacion (cuando tiene mas de los que caben en la primera consulta)
async function mensajesDeConversacion(convId, after, msgs = 100) {
  _ultimoError = '';
  const p = { fields: CAMPOS_MSG, limit: String(msgs) };
  if (after) p.after = after;
  return _get(`/${encodeURIComponent(convId)}/messages`, p, 12000);
}

// Devuelve { nombre, foto } (puede venir incompleto) o null si Meta no entrega nada.
async function perfil(id) {
  _ultimoError = '';
  if (await limite.activo()) { _ultimoError = '(#4) Facebook limitó las consultas de la app: se vuelve a intentar solo en unos minutos'; return null; }
  let nombre = '', foto = '';
  // 1) User Profile API (el metodo normal de Messenger)
  let j = await _get(`/${encodeURIComponent(id)}`, { fields: 'first_name,last_name,profile_pic' });
  if (!j && /\(#100\)/.test(_ultimoError)) j = await _get(`/${encodeURIComponent(id)}`, { fields: 'name,profile_pic' });
  if (j) { nombre = [j.first_name, j.last_name].filter(Boolean).join(' ') || j.name || ''; foto = j.profile_pic || ''; }
  // 2) Si falto el nombre: buscarlo en las conversaciones de la pagina
  if (!nombre && pageId() && !(await limite.activo())) {
    const c = await _get(`/${encodeURIComponent(pageId())}/conversations`, { user_id: id, fields: 'participants{name,id}', limit: '1' });
    const part = c && c.data && c.data[0] && c.data[0].participants && c.data[0].participants.data;
    const yo = part && part.find((x) => String(x.id) === String(id));
    if (yo && yo.name) nombre = yo.name;
  }
  // 3) Si falto la foto: foto publica del perfil
  if (!foto && !(await limite.activo())) {
    const f = await _get(`/${encodeURIComponent(id)}/picture`, { redirect: 'false', type: 'large', height: '200', width: '200' });
    if (f && f.data && f.data.url && !f.data.is_silhouette) foto = f.data.url;
  }
  if (nombre || foto) { if (nombre) _ultimoError = ''; return { nombre, foto }; }
  console.error('Perfil no disponible', id, _ultimoError);
  return null;
}

// Descarga la foto (la URL de Facebook caduca, por eso se pide fresca). Devuelve { buf, tipo } o null.
async function fotoBytes(id, urlGuardada) {
  const bajar = async (u) => {
    try {
      const r = await fetch(u, _t());
      if (!r.ok) return null;
      const tipo = r.headers.get('content-type') || 'image/jpeg';
      if (!tipo.startsWith('image/')) return null;
      const buf = Buffer.from(await r.arrayBuffer());
      return buf.length && buf.length < 2_000_000 ? { buf, tipo, url: u } : null;
    } catch { return null; }
  };
  if (urlGuardada) { const x = await bajar(urlGuardada); if (x) return x; }
  const p = await perfil(id);
  return p && p.foto ? bajar(p.foto) : null;
}

function firmaValida(rawBody, header) {
  const secret = process.env.META_APP_SECRET;
  if (!secret) return false;
  if (!header) return false;
  const esperado = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(esperado), b = Buffer.from(header);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Meta no lanza error cuando rechaza una llamada: devuelve { error }. Esto lo convierte en un error real.
function comprobar(r) {
  if (r && r.error) {
    const e = r.error;
    const err = new Error(`(#${e.code || '?'}${e.error_subcode ? '/' + e.error_subcode : ''}) ${e.message || 'Meta rechazó la acción'}`.slice(0, 300));
    err.meta = true;
    throw err;
  }
  return r;
}

module.exports = {
  tokenActual: token, conversacionesHistorial, mensajesDeConversacion, escribiendo, conversacionesEtiquetas, etiquetasDe, pageIdActual: () => pageId(), comprobar, enviarAdjunto, enviarBoton, enviarTarjeta, enviarMensaje, responderComentario, darMeGusta, mensajePrivadoDesdeComentario, ocultarComentario, firmaValida, perfil, fotoBytes, ultimoError };
