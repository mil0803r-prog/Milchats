// Archivos que mandan los clientes por Messenger (audio, fotos, video, documentos).
// Se descargan al llegar (los enlaces de Facebook caducan) y se guardan en la base de datos unos dias.
const crypto = require('crypto');
const store = require('./store');
const foto = require('./foto');

const MAX = 2_500_000;                                   // bytes por archivo
const DIAS = Number(process.env.MEDIA_DIAS) || 14;
const TIPO_FB = { audio: 'audio', image: 'imagen', video: 'video', file: 'archivo' };
const OK_MIME = /^(image\/(png|jpe?g|gif|webp)|audio\/[\w.+-]+|video\/[\w.+-]+|application\/pdf)$/i;

const RE = /^\[\[m:(audio|imagen|video|archivo):([a-f0-9]{16})\]\][ \t]*([\s\S]*)$/;
// Imagenes/videos que ENVIA el bot por URL publica: se guardan en el chat como [[u:tipo:url]] para mostrarlos en el panel.
const RE_U = /^\[\[u:(imagen|video):(https:\/\/[^\s\]]{1,500})\]\][ \t]*([\s\S]*)$/;
const marcarUrl = (tipo, url) => `[[u:${tipo}:${url}]]`;
function leerUrl(texto) { const m = RE_U.exec(String(texto || '')); return m ? { tipo: m[1], url: m[2], texto: m[3].trim() } : null; }
const marcar = (tipo, id, texto) => `[[m:${tipo}:${id}]]${texto ? ' ' + texto : ''}`;
function leer(texto) { const m = RE.exec(String(texto || '')); return m ? { tipo: m[1], id: m[2], texto: m[3].trim() } : null; }
// Un cliente no puede escribir la marca a mano para colar un archivo.
const limpiarTexto = (t) => String(t || '').replace(/\[\[m:/g, '[ [m:').replace(/\[\[u:/g, '[ [u:');

async function descargar(url, headers) { // headers: solo para archivos de WhatsApp, que se bajan con el token (nunca se guarda ni se anota)
  const r = await fetch(url, { signal: AbortSignal.timeout(8000), ...(headers ? { headers } : {}) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const largo = Number(r.headers.get('content-length') || 0);
  if (largo > MAX) throw new Error('archivo muy pesado');
  const partes = []; let total = 0;
  for await (const c of r.body) { total += c.length; if (total > MAX) throw new Error('archivo muy pesado'); partes.push(c); }
  return { buf: Buffer.concat(partes), mime: (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() };
}

// Normaliza el tipo de contenido segun lo que dice Messenger que es.
function mimeFinal(tipo, mime, url) {
  if (OK_MIME.test(mime) && mime !== 'image/svg+xml') return mime;
  const ext = (String(url).split('?')[0].match(/\.(\w{2,4})$/) || [])[1];
  if (tipo === 'audio') return 'audio/mp4';
  if (tipo === 'imagen') return ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
  if (tipo === 'video') return 'video/mp4';
  return ext === 'pdf' ? 'application/pdf' : 'application/octet-stream';
}

// Descarga y guarda un adjunto de Messenger. Devuelve { tipo, id, mime, buf } o lanza error.
async function guardarAdjunto(adj) {
  const tipo = TIPO_FB[adj.type];
  const url = adj.payload && adj.payload.url;
  if (!tipo || !url) throw new Error('adjunto no compatible');
  const { buf, mime: m } = await descargar(url, adj.payload && adj.payload.headers);
  const mime = mimeFinal(tipo, m, url);
  const id = crypto.randomBytes(8).toString('hex');
  const nombre = String(adj.title || (adj.payload && adj.payload.title) || '').slice(0, 120);
  await store.set(`media:${id}`, { tipo, mime, nombre, b64: buf.toString('base64'), ts: new Date().toISOString() }, DIAS * 86400);
  if (Math.random() < 0.1) store.limpiarVencidos().catch(() => {});
  return { tipo, id, mime, buf };
}

const cargar = (id) => store.get(`media:${id}`);

module.exports = { marcarUrl, leerUrl, marcar, leer, limpiarTexto, guardarAdjunto, cargar, MAX };
