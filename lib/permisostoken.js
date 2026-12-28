// Dice QUE permisos tiene de verdad el acceso guardado de una pagina (Facebook lo sabe; la app antes no lo miraba).
// Un acceso creado antes de la aprobacion de Meta sigue sin los permisos nuevos aunque la app ya los tenga.
const G = 'https://graph.facebook.com/v21.0';
const NECESARIOS = ['pages_messaging', 'pages_manage_engagement', 'pages_read_user_content', 'pages_read_engagement', 'pages_manage_metadata', 'pages_show_list'];
async function revisar(token) {
  const id = process.env.META_APP_ID, secreto = process.env.META_APP_SECRET;
  if (!token) return { ok: false, motivo: 'sin_token' };
  if (!id || !secreto) return { ok: false, motivo: 'sin_app' }; // no se puede preguntar sin la llave de la app
  try {
    const q = new URLSearchParams({ input_token: token, access_token: `${id}|${secreto}` });
    const r = await fetch(`${G}/debug_token?${q}`, { signal: AbortSignal.timeout(8000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || (j && j.error)) return { ok: false, motivo: 'error', detalle: (j.error && j.error.message) || 'HTTP ' + r.status };
    const d = j.data || {};
    if (d.is_valid === false) return { ok: true, valido: false, tienen: [], faltan: NECESARIOS.slice(), detalle: (d.error && d.error.message) || 'El acceso ya no es válido' };
    const tienen = (d.scopes || []).slice();
    const faltan = NECESARIOS.filter((p) => !tienen.includes(p));
    return { ok: true, valido: true, tienen, faltan, tipo: d.type || '', vence: d.expires_at || 0 };
  } catch (e) { return { ok: false, motivo: 'error', detalle: e.message }; }
}
module.exports = { revisar, NECESARIOS };
