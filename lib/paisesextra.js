// Paises que el dueno agrega desde el panel (ademas de los de la tienda y los conocidos): cada uno tiene su tablero y sus flujos.
const store = require('./store');
const ctx = require('./ctx');
const ubic = require('./ubicacion');
const KEY = 'config:paises_extra';
const MAX = 30;

const memos = new Map(); // por espacio de trabajo; se lee a la base como mucho cada 3 s (el panel lo pide varias veces al abrir)
async function cargar() {
  const memo = memos.get(ctx.ws());
  if (memo && Date.now() - memo.t < 3000) { ubic.setCustom(memo.lista); return memo.lista; }
  const v = (await store.get(KEY).catch(() => null)) || [];
  const lista = Array.isArray(v) ? v : [];
  memos.set(ctx.ws(), { t: Date.now(), lista });
  ubic.setCustom(lista);
  return lista;
}
// bandera: emoji opcional (si no, la del pais conocido o ninguna)
async function agregar({ nombre, bandera }, quien) {
  nombre = String(nombre || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (nombre.length < 2) throw new Error('Escribe el nombre del país');
  const id = ubic.slug(nombre);
  if (!id) throw new Error('Nombre no válido');
  const lista = await cargar();
  if (lista.some((x) => x.id === id)) throw new Error('Ese país ya está agregado');
  if (lista.length >= MAX) throw new Error(`Máximo ${MAX} países agregados`);
  const conocido = ubic.infoPais(id);
  const flag = String(bandera || '').trim().slice(0, 8) || conocido.bandera || '';
  lista.push({ id, nombre: conocido.bandera ? conocido.nombre : nombre, bandera: flag, por: quien || null });
  await store.set(KEY, lista, 0);
  memos.set(ctx.ws(), { t: Date.now(), lista });
  ubic.setCustom(lista);
  return { id, lista };
}
module.exports = { cargar, agregar, MAX };
