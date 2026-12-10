const G = 'https://graph.facebook.com/v21.0';
const crypto = require('crypto');

function token() { return process.env.PAGE_ACCESS_TOKEN; }

async function graph(path, body) {
  const r = await fetch(`${G}${path}?access_token=${encodeURIComponent(token())}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) console.error('Graph error', path, JSON.stringify(j));
  return j;
}

const enviarMensaje = (psid, texto) =>
  graph('/me/messages', { recipient: { id: psid }, messaging_type: 'RESPONSE', message: { text: texto } });

const responderComentario = (commentId, texto) =>
  graph(`/${commentId}/comments`, { message: texto });

// Mensaje privado a quien comento (solo 1 por comentario, dentro de 7 dias)
const mensajePrivadoDesdeComentario = (commentId, texto) =>
  graph('/me/messages', { recipient: { comment_id: commentId }, message: { text: texto } });

const ocultarComentario = (commentId) => graph(`/${commentId}`, { is_hidden: true });

// Nombre y foto de quien escribe (User Profile API). Devuelve null si Meta no lo permite.
async function perfil(id) {
  try {
    const r = await fetch(`${G}/${encodeURIComponent(id)}?fields=first_name,last_name,name,profile_pic&access_token=${encodeURIComponent(token())}`);
    const j = await r.json();
    if (!r.ok) { console.error('Perfil no disponible', id, JSON.stringify(j.error || j).slice(0, 200)); return null; }
    const nombre = [j.first_name, j.last_name].filter(Boolean).join(' ') || j.name || '';
    return { nombre, foto: j.profile_pic || '' };
  } catch (e) { console.error('Perfil error', e.message); return null; }
}

function firmaValida(rawBody, header) {
  const secret = process.env.META_APP_SECRET;
  if (!secret) return false;
  if (!header) return false;
  const esperado = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(esperado), b = Buffer.from(header);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { enviarMensaje, responderComentario, mensajePrivadoDesdeComentario, ocultarComentario, firmaValida, perfil };
