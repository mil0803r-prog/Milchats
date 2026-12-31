// Comentarios de ANUNCIOS (publicaciones de publicidad, incluidas las "publicaciones ocultas" de Ads Manager) y de videos organicos.
// Facebook no siempre avisa de los comentarios de anuncios por el webhook normal, asi que aqui se LEEN directamente:
// 1) se listan las publicaciones de anuncios de la pagina, 2) se leen sus comentarios, 3) los nuevos pasan por el mismo bot de siempre.
// Ademas cada publicacion se clasifica (organica o de publicidad, video o no) para poder filtrar en el panel.
const store = require('./store');
const ctx = require('./ctx');
const limite = require('./limite');

const G = 'https://graph.facebook.com/v21.0';
const K_ESTADO = 'ads:estado', K_DESDE = 'ads:desde', K_POSTS = 'ads:posts';
const MAX_POSTS = 20, MAX_COMENTARIOS_POR_PASADA = 30, DIAS_HISTORIAL = 7;
const tok = () => ctx.token() || (ctx.ws() ? '' : process.env.PAGE_ACCESS_TOKEN);
const pid = () => ctx.pageId() || (ctx.ws() ? '' : process.env.PAGE_ID);

async function gget(path, params) {
  const q = new URLSearchParams({ ...params, access_token: tok() });
  const r = await fetch(`${G}${path}?${q}`, { signal: AbortSignal.timeout(9000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || (j && j.error)) {
    const er = (j && j.error) || {};
    if (er.code && limite.esLimite(er.code)) await limite.marcar(er.code, er.message);
    const e = new Error(er.message ? `(#${er.code}) ${er.message}` : 'HTTP ' + r.status);
    e.codigo = er.code; throw e;
  }
  return j;
}

const CAMPOS_POST = 'id,message,created_time,is_published,status_type,promotion_status,permalink_url,attachments{media_type,type}';
function analizar(p, esDeAnuncios) {
  const media = ((p.attachments && p.attachments.data) || []).map((a) => `${a.media_type || ''} ${a.type || ''}`).join(' ');
  const video = /video|reel/i.test(media) || /video/i.test(p.status_type || '');
  const foto = /photo|image/i.test(media) || /photo/i.test(p.status_type || '');
  const anuncio = !!esDeAnuncios || p.is_published === false || p.promotion_status === 'active';
  return { origen: anuncio ? 'anuncio' : 'organico', medio: video ? 'video' : foto ? 'foto' : 'otro', url: p.permalink_url || '', texto: String(p.message || '').slice(0, 80), ts: Date.now() };
}

// Clasifica una publicacion (se guarda para no volver a preguntar a Facebook). Nunca lanza error.
async function clasificar(postId) {
  if (!postId) return null;
  const k = 'post:' + postId;
  const c = await store.get(k);
  if (c) return c;
  try {
    const mapa = (await store.get(K_POSTS)) || {};
    if (mapa[postId]) { await store.set(k, mapa[postId], 90 * 86400); return mapa[postId]; }
    const p = await gget('/' + postId, { fields: CAMPOS_POST });
    const r = analizar(p, false);
    await store.set(k, r, 90 * 86400);
    return r;
  } catch (e) {
    // No se pudo averiguar (ej. publicacion oculta sin permiso): se anota como organica y se reintenta en 15 min
    const r = { origen: 'organico', medio: 'otro', url: '', texto: '', ts: Date.now(), dudoso: true };
    await store.set(k, r, 15 * 60);
    return r;
  }
}

// Agrega origen / medio / enlace a cada fila de comentarios (para el panel)
async function aplicarPosts(filas) {
  // las filas sueltas del "me gusta" no traen la publicacion: se toma de la fila principal del mismo comentario
  const deCom = {};
  for (const f of filas || []) if (f.comment_id && f.post_id) deCom[f.comment_id] = f.post_id;
  filas = (filas || []).map((f) => (f.post_id || !deCom[f.comment_id] ? f : { ...f, post_id: deCom[f.comment_id] }));
  const ids = [...new Set((filas || []).map((f) => f.post_id).filter(Boolean))].slice(0, 300);
  if (!ids.length) return filas;
  let vals = [];
  try { vals = await store.getMany(ids.map((i) => 'post:' + i)); } catch (e) { console.error('posts', e.message); return filas; }
  const m = {};
  ids.forEach((i, k) => { if (vals[k]) m[i] = vals[k]; });
  return filas.map((f) => {
    const x = f.post_id && m[f.post_id];
    return x ? { ...f, origen: x.origen, medio: x.medio, post_url: x.url || undefined, post_txt: x.texto || undefined } : f;
  });
}

async function estado() { return (await store.get(K_ESTADO)) || null; }

// Lee los anuncios de la pagina actual y manda cada comentario NUEVO al bot (procesar). Maximo una vez por minuto.
async function sincronizar(procesar, opciones = {}) {
  if (!opciones.forzar && !(await store.primeraVez('ads:sync', 55))) return { saltado: true };
  if (await limite.estado()) return { saltado: true, motivo: 'limite' };
  const ahora = Date.now();
  let desde = await store.get(K_DESDE);
  if (!desde) { desde = ahora; await store.set(K_DESDE, desde, 0); }
  const res = { ok: true, ts: new Date().toISOString(), publicaciones: 0, leidos: 0, nuevos: 0, antiguos: 0 };
  try {
    const lista = await gget(`/${pid()}/ads_posts`, { fields: CAMPOS_POST, include_inline_create: 'true', limit: String(MAX_POSTS) });
    const posts = (lista.data || []).slice(0, MAX_POSTS);
    res.publicaciones = posts.length;
    const mapa = {};
    for (const p of posts) { const r = analizar(p, true); mapa[p.id] = r; await store.set('post:' + p.id, r, 90 * 86400); }
    await store.set(K_POSTS, mapa, 30 * 86400);
    const comentarios = [];
    const cola = posts.slice();
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (cola.length) {
        const p = cola.shift();
        try {
          const c = await gget(`/${p.id}/comments`, { fields: 'id,message,from{id,name},created_time', order: 'reverse_chronological', filter: 'toplevel', limit: '25' });
          for (const x of c.data || []) comentarios.push({ ...x, post_id: p.id });
        } catch (e) { res.avisos = (res.avisos || []).concat(e.message).slice(0, 3); }
      }
    }));
    res.leidos = comentarios.length;
    comentarios.sort((a, b) => String(a.created_time).localeCompare(String(b.created_time)));
    let procesados = 0;
    for (const x of comentarios) {
      if (!x.id || procesados >= MAX_COMENTARIOS_POR_PASADA) break;
      if (await store.get('cmt:' + x.id)) continue; // ya lo vio el bot (por el aviso normal o en una pasada anterior)
      const t = new Date(x.created_time).getTime() || ahora;
      const v = { item: 'comment', verb: 'add', comment_id: x.id, post_id: x.post_id, message: x.message || '', from: x.from, created_time: Math.floor(t / 1000), _anuncio: true };
      if (t < desde - 5 * 60 * 1000) {
        // Comentario de ANTES de activar esto: se muestra en el panel, pero el bot NO le responde
        if (ahora - t > DIAS_HISTORIAL * 86400000) { await store.set('cmt:' + x.id, 1, 30 * 86400); continue; }
        if (await store.primeraVez('cmt:' + x.id, 30 * 86400)) {
          await store.push('log:comentarios', { comment_id: x.id, post_id: x.post_id, autor: x.from && x.from.name, autor_id: x.from && x.from.id, texto: x.message || '(sin texto)', accion: 'ignorar', motivo: 'Comentario anterior a la conexión de anuncios: se muestra aquí pero el bot no le responde.', ts: new Date(t).toISOString() });
          res.antiguos++;
        }
        continue;
      }
      await procesar(v);
      procesados++; res.nuevos++;
    }
  } catch (e) {
    res.ok = false; res.error = e.message; res.codigo = e.codigo || null;
  }
  await store.set(K_ESTADO, res, 0);
  return res;
}

module.exports = { sincronizar, clasificar, aplicarPosts, estado, analizar };
