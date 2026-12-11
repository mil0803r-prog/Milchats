// Enlaces firmados para las fotos de clientes: el panel las pide a nuestro servidor (las URL de Facebook caducan).
const crypto = require('crypto');
const ctx = require('./ctx');

function secreto() { return process.env.META_APP_SECRET || process.env.DASHBOARD_PASSWORD || 'milchats'; }
function firmar(id, p = ctx.pagina()) { return crypto.createHmac('sha256', secreto()).update('foto:' + (p ? p + '|' : '') + String(id)).digest('hex').slice(0, 32); }
function verificar(id, sig, p = '') {
  const a = Buffer.from(firmar(id, p)), b = Buffer.from(String(sig || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function firmarMedia(id, p = ctx.pagina()) { return crypto.createHmac('sha256', secreto()).update('media:' + (p ? p + '|' : '') + String(id)).digest('hex').slice(0, 32); }
function verificarMedia(id, sig, p = '') {
  const a = Buffer.from(firmarMedia(id, p)), b = Buffer.from(String(sig || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const sufijo = () => (ctx.pagina() ? `&p=${encodeURIComponent(ctx.pagina())}` : '');
const urlMedia = (id) => `/api/media?id=${encodeURIComponent(id)}&s=${firmarMedia(id)}${sufijo()}`;
const url = (id) => `/api/foto?id=${encodeURIComponent(id)}&s=${firmar(id)}${sufijo()}`;

module.exports = { firmar, verificar, url, firmarMedia, verificarMedia, urlMedia };
