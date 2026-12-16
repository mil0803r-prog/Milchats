// Comentarios de ANUNCIOS (videos de publicidad): cada anuncio puede ser de otro producto, asi que tienen su propia
// configuracion: respuesta publica, mensaje privado y producto. Viene APAGADA: mientras este apagada, los comentarios
// de anuncios se atienden igual que los demas (Comentarios IA).
const store = require('./store');
const anuncios = require('./anuncios');

const KEY = 'config:anuncios_ia';
const TOPES = { reglas: 10, nombre: 80, publicaciones: 600, prompt_pub: 3000, prompt_priv: 3000, mensaje: 800, max_palabras: 120, min_palabras: 10 };

const str = (v, n) => String(v == null ? '' : v).replace(/\r\n/g, '\n').slice(0, n);
function regla(x, i) {
  x = x || {};
  const pu = x.publica || {}, pr = x.privado || {};
  const mp = Math.round(Number(pu.max_palabras));
  return {
    id: str(x.id, 40) || ('an' + (i + 1) + Math.random().toString(36).slice(2, 6)),
    nombre: str(x.nombre, TOPES.nombre).trim() || ('Anuncio ' + (i + 1)),
    activo: x.activo !== false,
    producto_id: str(x.producto_id, 60),
    publicaciones: str(x.publicaciones, TOPES.publicaciones),
    publica: { prompt: str(pu.prompt, TOPES.prompt_pub), max_palabras: mp >= TOPES.min_palabras && mp <= TOPES.max_palabras ? mp : 40, me_gusta: pu.me_gusta !== false, responder: pu.responder !== false },
    privado: { activo: pr.activo !== false, mensaje: str(pr.mensaje, TOPES.mensaje), prompt: str(pr.prompt, TOPES.prompt_priv) },
  };
}
function limpiar(c) {
  c = c || {};
  const lista = (Array.isArray(c.reglas) ? c.reglas : []).slice(0, TOPES.reglas).map(regla);
  const vistos = new Set();
  lista.forEach((r) => { while (vistos.has(r.id)) r.id += 'x'; vistos.add(r.id); });
  return { activo: c.activo === true, reglas: lista };
}
async function leer() {
  const v = await store.get(KEY).catch(() => null);
  return { ...limpiar(v), por: (v && v.por) || null, ts: (v && v.ts) || null };
}
async function guardar(c, quien) {
  const v = { ...limpiar(c), por: quien || null, ts: new Date().toISOString() };
  await store.set(KEY, v, 0);
  return v;
}
// Un anuncio coincide si la regla no limita publicaciones (todos los anuncios) o si el id/enlace esta en su lista.
function coincide(r, postId) {
  const toks = String(r.publicaciones || '').split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean);
  if (!toks.length) return true;
  const id = String(postId || '');
  const corto = id.split('_').pop();
  return toks.some((t) => id.includes(t) || (corto && t.includes(corto)));
}
// Devuelve la regla que atiende este comentario, o null (apagado, no es anuncio o ninguna regla coincide).
async function elegir(postId, esAnuncio) {
  const c = await leer();
  if (!c.activo || !c.reglas.length) return null;
  let anun = esAnuncio === true;
  if (!anun) { const cl = await anuncios.clasificar(postId).catch(() => null); anun = !!(cl && cl.origen === 'anuncio'); }
  if (!anun) return null;
  const esp = c.reglas.find((r) => r.activo && String(r.publicaciones || '').trim() && coincide(r, postId));
  return esp || c.reglas.find((r) => r.activo && !String(r.publicaciones || '').trim()) || null;
}
module.exports = { leer, guardar, limpiar, elegir, coincide, TOPES };
