// Enlaces firmados para las fotos de clientes: el panel las pide a nuestro servidor (las URL de Facebook caducan).
const crypto = require('crypto');
const ctx = require('./ctx');

// Etiqueta del lugar de donde sale el archivo: pagina, y espacio de trabajo si no es el del dueno (va dentro de la firma)
const etiqueta = () => (ctx.ws() ? `${ctx.ws()}~${ctx.pagina()}` : ctx.pagina());
function secreto() { return process.env.META_APP_SECRET || process.env.DASHBOARD_PASSWORD || 'milchats'; }
function firmar(id, p = etiqueta()) { return crypto.createHmac('sha256', secreto()).update('foto:' + (p ? p + '|' : '') + String(id)).digest('hex').slice(0, 32); }
function verificar(id, sig, p = '') {
  const a = Buffer.from(firmar(id, p)), b = Buffer.from(String(sig || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function firmarMedia(id, p = etiqueta()) { return crypto.createHmac('sha256', secreto()).update('media:' + (p ? p + '|' : '') + String(id)).digest('hex').slice(0, 32); }
function verificarMedia(id, sig, p = '') {
  const a = Buffer.from(firmarMedia(id, p)), b = Buffer.from(String(sig || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const sufijo = () => (etiqueta() ? `&p=${encodeURIComponent(etiqueta())}` : '');
// Lo contrario: de la etiqueta que llega en el enlace se saca el espacio y la pagina
const separar = (p) => { const m = /^([a-f0-9]{10})~(.*)$/.exec(String(p || '')); return m ? { ws: m[1], pg: m[2] } : { ws: '', pg: String(p || '') }; };
const urlMedia = (id) => `/api/media?id=${encodeURIComponent(id)}&s=${firmarMedia(id)}${sufijo()}`;
const url = (id) => `/api/foto?id=${encodeURIComponent(id)}&s=${firmar(id)}${sufijo()}`;

module.exports = { separar, firmar, verificar, url, firmarMedia, verificarMedia, urlMedia };
