// Paginas de Facebook conectadas al panel (puede haber varias, de uno o de varios Business Managers).
// La pagina principal es la de las variables de Vercel (PAGE_ID / PAGE_ACCESS_TOKEN) y no se toca.
// Las demas se conectan desde Ajustes con "Conectar con Facebook" y guardan su propio token aqui.
const store = require('./store');
const ctx = require('./ctx');
const espacios = require('./espacios');

const KEY = 'config:paginas';
const caches = new Map(); // una memoria por espacio de trabajo (nunca se mezclan)

// La pagina principal (Vercel) es solo del espacio del dueno; cualquier otro espacio empieza sin paginas
const principalId = () => (ctx.ws() ? '' : String(process.env.PAGE_ID || ''));
const tokenVercel = () => (ctx.ws() ? '' : process.env.PAGE_ACCESS_TOKEN || '');

async function datos() {
  const w = ctx.ws(), c = caches.get(w);
  if (c && Date.now() - c.ts < 10000) return c.v;
  const [v0, hay] = await Promise.all([store.get(KEY), espacios.hay()]); // juntas: una sola espera
  const v = v0 || {};
  const r = { paginas: Array.isArray(v.paginas) ? v.paginas : [], principal: w ? null : (v.principal || null) };
  caches.set(w, { v: r, ts: Date.now() });
  ctx.setMulti(r.paginas.length > 0 || hay); // con varios espacios o paginas, los registros se separan por pagina
  return r;
}
const invalidar = () => { caches.delete(ctx.ws()); };
async function guardar(d) { await store.set(KEY, d, 0); invalidar(); await datos(); }

const listar = async () => (await datos()).paginas;

// Ejecuta fn con el contexto de una pagina: sus claves, su token y su id.
// Si todavia no hay paginas extra, cualquier id cae en la principal (asi nada cambia para quien tiene una sola).
async function correr(id, fn) {
  const d = await datos();
  id = String(id || '');
  const pr = principalId();
  const w = ctx.ws();
  const principal = () => ctx.run({ ws: w, pagina: '', token: w ? '' : ((d.principal && d.principal.token) || tokenVercel()), pageId: pr }, fn);
  if (w && !id && d.paginas.length) id = d.paginas[0].id; // en un espacio propio, sin pagina elegida se usa la primera que conecto
  if (!id || id === pr) return principal();
  const p = d.paginas.find((x) => x.id === id);
  if (p) return ctx.run({ ws: w, pagina: id, token: p.token, pageId: id }, fn);
  if (!d.paginas.length) return principal();
  const e = new Error('Esa pagina no esta conectada'); e.codigo = 'pagina'; throw e;
}

// Lo que ve el panel (nunca el token)
async function resumen() {
  const d = await datos();
  return [
    ...(ctx.ws() ? [] : [{ id: principalId(), nombre: (d.principal && d.principal.nombre) || 'Página principal', foto: (d.principal && d.principal.foto) || '', principal: true, actualizada: (d.principal && d.principal.act) || '' }]),
    ...d.paginas.map((p) => ({ id: p.id, nombre: p.nombre, foto: p.foto || '', bm: p.bm || null, principal: false, desde: p.ts, actualizada: p.act || p.ts, por: p.por })),
  ];
}

async function guardarPrincipal(info) {
  const d = await datos();
  if (d.principal && d.principal.nombre === info.nombre && d.principal.foto === info.foto) return;
  await guardar({ ...d, principal: { ...(d.principal || {}), nombre: info.nombre, foto: info.foto || '' } });
}
// Al reconectar con Facebook, el acceso nuevo de la pagina principal reemplaza al de Vercel (que puede ser viejo)
async function guardarTokenPrincipal(token) {
  const d = await datos();
  await guardar({ ...d, principal: { ...(d.principal || {}), token: String(token), act: new Date().toISOString() } });
}
// El acceso que se usa de verdad para una pagina (la principal puede traer uno propio guardado)
async function tokenDe(id) {
  const d = await datos();
  if (principalId() && String(id) === principalId()) return (d.principal && d.principal.token) || tokenVercel();
  const p = d.paginas.find((x) => x.id === String(id));
  return p ? p.token : '';
}

async function agregar(p) {
  const d = await datos();
  const fila = { id: String(p.id), nombre: String(p.nombre || p.id).slice(0, 120), token: String(p.token), foto: String(p.foto || '').slice(0, 500), bm: p.bm ? { id: String(p.bm.id || ''), nombre: String(p.bm.nombre || '').slice(0, 120) } : null, por: p.por || '', ts: new Date().toISOString(), act: new Date().toISOString() };
  const i = d.paginas.findIndex((x) => x.id === fila.id);
  const paginas = d.paginas.slice();
  if (i >= 0) paginas[i] = { ...paginas[i], ...fila, ts: paginas[i].ts || fila.ts }; else paginas.push(fila); // la fecha de la primera conexion no se pierde al renovar
  await guardar({ ...d, paginas });
  await espacios.vincular('page', fila.id, ctx.ws()); // asi los avisos de Meta de esta pagina llegan a ESTE espacio
  return fila;
}
async function quitar(id) {
  const d = await datos();
  if (!d.paginas.some((x) => x.id === String(id))) throw new Error('Esa pagina no esta conectada');
  await guardar({ ...d, paginas: d.paginas.filter((x) => x.id !== String(id)) });
  await espacios.desvincular('page', id);
}
async function renombrar(id, nombre) {
  const d = await datos();
  const n = String(nombre || '').trim().slice(0, 120);
  if (!n) throw new Error('Escribe un nombre');
  if (principalId() && String(id) === principalId()) return guardar({ ...d, principal: { ...(d.principal || {}), nombre: n } });
  if (!d.paginas.some((x) => x.id === String(id))) throw new Error('Esa pagina no esta conectada');
  await guardar({ ...d, paginas: d.paginas.map((x) => (x.id === String(id) ? { ...x, nombre: n } : x)) });
}

module.exports = { correr, listar, resumen, agregar, quitar, renombrar, guardarPrincipal, guardarTokenPrincipal, tokenDe, principalId, datos, invalidar };
