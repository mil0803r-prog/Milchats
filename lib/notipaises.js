// De que paises quieres recibir un aviso cuando un cliente nuevo entra a su tablero. Por defecto: Peru, Colombia y Guatemala.
const store = require('./store');
const KEY = 'config:notipaises';
const DEFECTO = ['peru', 'colombia', 'guatemala'];

async function leer() {
  const v = await store.get(KEY);
  const a = v && Array.isArray(v.activos) ? v.activos : DEFECTO;
  return { activos: a.filter((x) => /^[a-z0-9-]{2,30}$/.test(String(x))).slice(0, 30) };
}
async function guardar(ids) {
  const activos = [...new Set((Array.isArray(ids) ? ids : []).map(String).filter((x) => /^[a-z0-9-]{2,30}$/.test(x)))].slice(0, 30);
  await store.set(KEY, { activos, ts: new Date().toISOString() }, 0);
  return { activos };
}
module.exports = { leer, guardar, DEFECTO };
