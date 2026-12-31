// Notificaciones push al celular (Web Push). Las claves VAPID se crean solas la primera vez y quedan guardadas;
// no hay nada que configurar en Vercel. Cada dispositivo se suscribe desde el panel (Ajustes).
const store = require('./store');
const ctx = require('./ctx');

const K_CLAVES = 'config:vapid';
// Los dispositivos suscritos son de cada espacio: el dueno conserva su clave de siempre; los demas tienen la suya (nunca reciben avisos ajenos)
const subsKey = () => (ctx.ws() ? 'push:subs:' + ctx.ws() : 'push:subs');
const MAX_SUBS = 30;
let _wp = null;
const wp = () => _wp || (_wp = require('web-push'));
const hoy = () => new Date().toISOString();

async function claves() {
  let k = await store.get(K_CLAVES);
  if (!k || !k.publicKey || !k.privateKey) {
    k = wp().generateVAPIDKeys();
    // primeraVez evita que dos peticiones simultaneas creen claves distintas
    if (await store.primeraVez('push:init', 30)) await store.set(K_CLAVES, k, 0);
    else k = (await store.get(K_CLAVES)) || k;
  }
  return k;
}

async function clavePublica() { return (await claves()).publicKey; }

async function lista() { return (await store.get(subsKey())) || []; }

const valida = (s) => s && typeof s.endpoint === 'string' && /^https:\/\//.test(s.endpoint) && s.endpoint.length < 600
  && s.keys && typeof s.keys.p256dh === 'string' && typeof s.keys.auth === 'string';

async function suscribir(sub, quien, aparato) {
  if (!valida(sub)) throw new Error('Suscripcion no valida');
  const l = (await lista()).filter((x) => x.endpoint !== sub.endpoint);
  l.unshift({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, quien: String(quien || '').slice(0, 60), aparato: String(aparato || '').slice(0, 80), ts: hoy() });
  await store.set(subsKey(), l.slice(0, MAX_SUBS), 0);
  return l.length;
}

async function quitar(endpoint) {
  const l = await lista();
  const n = l.filter((x) => x.endpoint !== endpoint);
  if (n.length !== l.length) await store.set(subsKey(), n, 0);
  return n.length;
}

async function estado(endpoint) {
  const l = await lista();
  return { total: l.length, esteAparato: !!(endpoint && l.some((x) => x.endpoint === endpoint)) };
}

// Envia una notificacion a todos los dispositivos suscritos. Nunca lanza error: una falla de push no debe romper al bot.
// Las suscripciones que el navegador ya dio de baja (404/410) se borran solas.
async function notificar({ titulo, cuerpo, url, tag, tipo }) {
  try {
    const subs = await lista();
    if (!subs.length) return { enviados: 0, total: 0 };
    const k = await claves();
    const w = wp();
    w.setVapidDetails(process.env.VAPID_CONTACTO || 'mailto:soporte@milchats.vercel.app', k.publicKey, k.privateKey);
    const datos = JSON.stringify({ titulo: String(titulo || 'MILCHATS').slice(0, 80), cuerpo: String(cuerpo || '').slice(0, 220), url: url || '/panel?tab=avisos', tag: tag || '', tipo: tipo || '' });
    const caidas = [];
    let ok = 0;
    await Promise.all(subs.map(async (s) => {
      try { await w.sendNotification({ endpoint: s.endpoint, keys: s.keys }, datos, { TTL: 3600, urgency: 'high', timeout: 5000 }); ok++; }
      catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) caidas.push(s.endpoint); else console.error('push', e && (e.statusCode || e.message)); }
    }));
    if (caidas.length) await store.set(subsKey(), (await lista()).filter((x) => !caidas.includes(x.endpoint)), 0);
    return { enviados: ok, total: subs.length, caidas: caidas.length };
  } catch (e) { console.error('push', e.message); return { enviados: 0, total: 0, error: e.message }; }
}

module.exports = { clavePublica, suscribir, quitar, estado, notificar, lista, valida };
