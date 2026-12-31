// Espacios de trabajo: cada cuenta que se registra tiene el suyo, EMPIEZA VACIO y conecta lo suyo (paginas, WhatsApp, Instagram, flujos...).
// El espacio del dueno es el de siempre (identificador vacio) y no se toca.
// Aqui viven el registro de espacios y el "indice" que dice de que espacio es cada pagina / cuenta de Instagram / numero de WhatsApp,
// para que los avisos de Meta (que traen solo el id) lleguen al espacio correcto. Todo en claves globales (ver store.js).
const crypto = require('crypto');
const store = require('./store');

const KEY = 'espacios';
let cache = null, cacheTs = 0;

async function todos() {
  if (cache && Date.now() - cacheTs < 10000) return cache;
  const v = await store.get(KEY).catch(() => null);
  cache = v && typeof v === 'object' ? v : {};
  cacheTs = Date.now();
  return cache;
}
const hay = async () => Object.keys(await todos()).length > 0;

async function crear(dueno) {
  const id = crypto.randomBytes(5).toString('hex');
  const t = { ...(await todos()), [id]: { id, dueno: String(dueno || ''), creado: new Date().toISOString() } };
  await store.set(KEY, t, 0);
  cache = t; cacheTs = Date.now();
  return id;
}
const ok = (ws) => /^[a-f0-9]{10}$/.test(String(ws || ''));

// Indice: tipo = 'page' | 'ig' | 'wa'. Se guarda el espacio (y la pagina, si aplica) al que pertenece el id.
const clave = (tipo, id) => `idx:${tipo}:${String(id)}`;
async function vincular(tipo, id, ws, extra) {
  if (!id) return;
  const w = String(ws || '');
  if (!w && !(await hay())) { await store.borrar(clave(tipo, id)).catch(() => {}); return; } // sin otros espacios no hace falta indice
  await store.set(clave(tipo, id), { ws: w, ...(extra || {}) }, 0).catch(() => {});
}
async function desvincular(tipo, id) { if (id) await store.borrar(clave(tipo, id)).catch(() => {}); }
async function buscar(tipo, id) {
  if (!id) return null;
  const v = await store.get(clave(tipo, id)).catch(() => null);
  return v && typeof v === 'object' ? { ws: ok(v.ws) ? v.ws : '', ...v } : null;
}
module.exports = { todos, hay, crear, ok, vincular, desvincular, buscar };
