// Instagram (cuenta profesional ligada a la pagina de Facebook), por la API de Instagram con inicio de sesion de Facebook.
// Usa el mismo acceso de la pagina que ya esta conectada: no hay otro token que pegar.
//   instagram_basic            -> cuenta, publicaciones
//   instagram_manage_comments  -> leer, responder y ocultar comentarios
//   instagram_manage_messages  -> mensaje privado a quien comento y mensajes directos
const meta = require('./meta');
const errores = require('./errores');

const G = 'https://graph.facebook.com/v21.0';
const tok = () => meta.tokenActual();

async function get(path, params = {}) {
  const q = new URLSearchParams({ ...params, access_token: tok() });
  const r = await fetch(`${G}${path}?${q}`, { signal: AbortSignal.timeout(9000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) { const e = j.error || {}; throw new Error(`(#${e.code || r.status}) ${e.message || 'Meta no respondio'}`); }
  return j;
}
async function post(path, body) {
  const r = await fetch(`${G}${path}?access_token=${encodeURIComponent(tok())}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) { const e = j.error || {}; throw new Error(`(#${e.code || r.status}) ${e.message || 'Meta no respondio'}`); }
  return j;
}

// La cuenta de Instagram ligada a la pagina con la que se trabaja: { id, username, nombre } o null si no hay
async function cuenta() {
  const j = await get(`/${meta.pageIdActual()}`, { fields: 'instagram_business_account{id,username,name,profile_picture_url}' });
  const c = j.instagram_business_account;
  if (!(c && c.id)) return null;
  require('./store').set('ig:pag:' + c.id, meta.pageIdActual(), 0).catch(() => {}); // recuerda a que pagina pertenece esta cuenta
  require('./espacios').vincular('ig', c.id, require('./ctx').ws(), { pagina: meta.pageIdActual() }).catch(() => {}); // y de que espacio es (para llevar los avisos de Meta a donde corresponde)
  return { id: c.id, username: c.username || '', nombre: c.name || '', foto: c.profile_picture_url || '' };
}

// De que pagina es una cuenta de Instagram (los avisos de Meta traen solo el id de Instagram)
async function paginaDe(igId) {
  const store = require('./store'), paginas = require('./paginas');
  const guardada = await store.get('ig:pag:' + igId);
  if (guardada) return String(guardada);
  const ids = [paginas.principalId(), ...(await paginas.listar()).map((p) => p.id)].filter(Boolean);
  for (const id of ids) {
    try { const c = await paginas.correr(id, () => cuenta()); if (c && String(c.id) === String(igId)) return String(id); } catch { /* sigue con la siguiente */ }
  }
  return paginas.principalId();
}

// Las llamadas que Meta pide como prueba, una por permiso. Cada paso dice si funciono y, si no, por que.
async function probar() {
  const pasos = [];
  const paso = async (permiso, que, fn) => {
    try { const d = await fn(); pasos.push({ permiso, que, ok: true, detalle: d || '' }); return true; }
    catch (e) { const x = errores.explicar(e.message); pasos.push({ permiso, que, ok: false, error: e.message, titulo: x.titulo, solucion: x.solucion }); return false; }
  };
  let ig = null, media = [];
  const ok1 = await paso('instagram_basic', 'Leer la cuenta de Instagram ligada a la página', async () => {
    ig = await cuenta();
    if (!ig) throw new Error('(#100) Esta página no tiene una cuenta de Instagram profesional ligada. En Facebook: Configuración de la página → Cuentas vinculadas → Instagram.');
    return `@${ig.username || ig.id}`;
  });
  if (!ok1 || !ig) return { ok: false, pasos };
  await paso('instagram_basic', 'Leer las publicaciones de la cuenta', async () => {
    const j = await get(`/${ig.id}/media`, { fields: 'id,caption,permalink,timestamp,comments_count', limit: '5' });
    media = j.data || [];
    return `${media.length} publicación${media.length === 1 ? '' : 'es'} leída${media.length === 1 ? '' : 's'}`;
  });
  const conCom = media.find((m) => (m.comments_count || 0) > 0) || media[0];
  await paso('instagram_manage_comments', 'Leer los comentarios de una publicación', async () => {
    if (!conCom) throw new Error('(#100) No hay publicaciones en la cuenta para leer comentarios.');
    const j = await get(`/${conCom.id}/comments`, { fields: 'id,text,username,timestamp', limit: '5' });
    return `${(j.data || []).length} comentario${(j.data || []).length === 1 ? '' : 's'} leído${(j.data || []).length === 1 ? '' : 's'}`;
  });
  return { ok: pasos.every((p) => p.ok), cuenta: ig, pasos };
}

// ---- Acciones del bot (las usa el flujo de comentarios cuando el comentario es de Instagram) ----
const responderComentario = (commentId, texto) => post(`/${commentId}/replies`, { message: texto });
const ocultarComentario = (commentId) => post(`/${commentId}`, { hide: true });
// Mensaje privado a quien comento (uno por comentario, dentro de 7 dias)
const mensajePrivadoDesdeComentario = async (commentId, texto, igId) => post(`/${igId || (await cuenta()).id}/messages`, { recipient: { comment_id: commentId }, message: { text: texto } });
const enviarMensaje = async (igsid, texto, igId) => post(`/${igId || (await cuenta()).id}/messages`, { recipient: { id: igsid }, message: { text: texto } });

// Quienes escriben o comentan por Instagram (los registros de Supabase no guardan el canal, asi que se lleva aparte).
// Es un solo valor pequeno: { id: 1, ... } con tope, para que el panel ponga la etiqueta de Instagram.
const KEY_IDS = 'canales:ig';
async function marcar(id) {
  id = String(id || ''); if (!id) return;
  const store = require('./store');
  const v = (await store.get(KEY_IDS)) || {};
  const ids = v.ids || {};
  if (ids[id]) return;
  ids[id] = 1;
  const k = Object.keys(ids);
  if (k.length > 5000) for (const x of k.slice(0, k.length - 5000)) delete ids[x];
  await store.set(KEY_IDS, { ids }, 0);
}
async function ids() { const v = await require('./store').get(KEY_IDS); return Object.keys((v && v.ids) || {}); }

module.exports = { marcar, ids, paginaDe, cuenta, probar, responderComentario, ocultarComentario, mensajePrivadoDesdeComentario, enviarMensaje };
