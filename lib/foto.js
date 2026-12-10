// Enlaces firmados para las fotos de clientes: el panel las pide a nuestro servidor (las URL de Facebook caducan).
const crypto = require('crypto');

function secreto() { return process.env.META_APP_SECRET || process.env.DASHBOARD_PASSWORD || 'milchats'; }
function firmar(id) { return crypto.createHmac('sha256', secreto()).update('foto:' + String(id)).digest('hex').slice(0, 32); }
function verificar(id, sig) {
  const a = Buffer.from(firmar(id)), b = Buffer.from(String(sig || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function firmarMedia(id) { return crypto.createHmac('sha256', secreto()).update('media:' + String(id)).digest('hex').slice(0, 32); }
function verificarMedia(id, sig) {
  const a = Buffer.from(firmarMedia(id)), b = Buffer.from(String(sig || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const urlMedia = (id) => `/api/media?id=${encodeURIComponent(id)}&s=${firmarMedia(id)}`;
const url = (id) => `/api/foto?id=${encodeURIComponent(id)}&s=${firmar(id)}`;

module.exports = { firmar, verificar, url, firmarMedia, verificarMedia, urlMedia };
