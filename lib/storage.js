// Subida de imagenes y videos desde la PC o el celular, directo a Supabase Storage.
// El archivo NO pasa por Vercel (limite ~4.5 MB): el servidor solo firma una URL de subida
// y el navegador sube el archivo a Supabase. Bucket publico "milchats" (Messenger necesita una URL publica).
const crypto = require('crypto');

const BUCKET = 'milchats';
const TIPOS = {
  'image/jpeg': { ext: 'jpg', tipo: 'imagen', max: 8 }, 'image/png': { ext: 'png', tipo: 'imagen', max: 8 },
  'image/gif': { ext: 'gif', tipo: 'imagen', max: 8 }, 'image/webp': { ext: 'webp', tipo: 'imagen', max: 8 },
  'video/mp4': { ext: 'mp4', tipo: 'video', max: 25 }, 'video/quicktime': { ext: 'mov', tipo: 'video', max: 25 },
  'video/webm': { ext: 'webm', tipo: 'video', max: 25 },
};
let bucketListo = false;

const disponible = () => !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY);
const base = () => process.env.SUPABASE_URL.replace(/\/+$/, '');
function cab() {
  const key = process.env.SUPABASE_SERVICE_KEY;
  const h = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) h.Authorization = `Bearer ${key}`;
  return h;
}

async function asegurarBucket() {
  if (bucketListo) return;
  const r = await fetch(`${base()}/storage/v1/bucket`, {
    method: 'POST', headers: cab(),
    body: JSON.stringify({ id: BUCKET, name: BUCKET, public: true, file_size_limit: 26214400 }),
  });
  if (!r.ok) {
    const t = await r.text();
    if (!/already exists|duplicate|exists/i.test(t)) throw new Error(`No se pudo preparar el almacenamiento (${r.status}): ${t.slice(0, 160)}`);
  }
  bucketListo = true;
}

// Valida el archivo y devuelve { uploadUrl, publicUrl, tipo }.
async function firmarSubida({ nombre, mime, size }) {
  if (!disponible()) throw new Error('Para subir archivos necesitas Supabase conectado. Mientras tanto, pega un enlace.');
  mime = String(mime || '').toLowerCase();
  const t = TIPOS[mime];
  if (!t) throw new Error('Formato no permitido. Usa JPG, PNG, GIF, WEBP, MP4, MOV o WEBM.');
  size = Number(size) || 0;
  if (size <= 0) throw new Error('El archivo esta vacio');
  if (size > t.max * 1024 * 1024) throw new Error(`El archivo pesa demasiado. El maximo para ${t.tipo === 'video' ? 'videos' : 'imagenes'} es ${t.max} MB.`);
  await asegurarBucket();
  const ruta = `m/${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}.${t.ext}`;
  const r = await fetch(`${base()}/storage/v1/object/upload/sign/${BUCKET}/${ruta}`, { method: 'POST', headers: cab(), body: '{}' });
  const txt = await r.text();
  if (!r.ok) throw new Error(`No se pudo preparar la subida (${r.status}): ${txt.slice(0, 160)}`);
  let j; try { j = JSON.parse(txt); } catch { j = {}; }
  const rel = String(j.url || '');
  if (!rel) throw new Error('Supabase no devolvio la direccion de subida');
  const uploadUrl = /^https?:/.test(rel) ? rel : `${base()}/storage/v1${rel.startsWith('/') ? '' : '/'}${rel}`;
  return { uploadUrl, publicUrl: `${base()}/storage/v1/object/public/${BUCKET}/${ruta}`, tipo: t.tipo, mime };
}

// Solo se aceptan para enviar las fotos que se subieron a NUESTRO almacenamiento (no una direccion cualquiera)
const esPropia = (url) => disponible() && String(url || '').startsWith(`${base()}/storage/v1/object/public/${BUCKET}/`);

module.exports = { firmarSubida, esPropia, disponible, TIPOS, _reset: () => { bucketListo = false; } };
