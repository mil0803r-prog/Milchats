// Paso "Imagen o video" con varios archivos: se guardan en orden, se limpian y se envian uno tras otro.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
process.env.BOT_GUION = '1';
const store = require('../lib/store');
const flujos = require('../lib/flujos');
const exec = require('../lib/flujoexec');

(async () => {
  const ini = { id: 'n1', tipo: 'inicio', x: 0, y: 0, modo: 'palabra', palabras: ['fotos'], canal: 'mensajes' };
  const med = (o) => ({ id: 'n2', tipo: 'media', x: 0, y: 0, ...o });
  const lim = (nodo) => flujos.limpiar({ flujos: [{ id: 'f1', nombre: 'Fotos', activo: true, carpeta: '', nodos: [ini, nodo], enlaces: [{ de: 'n1', a: 'n2' }] }] }).flujos[0].nodos[1];

  // 3 archivos: se conserva el orden y el primero queda espejado en medio/url
  const n3 = lim(med({ items: [
    { medio: 'imagen', url: 'https://x.com/a.jpg' }, { medio: 'video', url: 'https://x.com/b.mp4' }, { medio: 'imagen', url: 'https://x.com/c.png' }], texto: 'Asi luce' }));
  assert.deepEqual(n3.items.map((x) => x.url), ['https://x.com/a.jpg', 'https://x.com/b.mp4', 'https://x.com/c.png']);
  assert.equal(n3.items[1].medio, 'video');
  assert.equal(n3.url, 'https://x.com/a.jpg'); assert.equal(n3.medio, 'imagen'); assert.equal(n3.texto, 'Asi luce');

  // formato viejo (un solo medio/url) se convierte a items
  const viejo = lim(med({ medio: 'video', url: 'https://x.com/v.mp4' }));
  assert.deepEqual(viejo.items, [{ medio: 'video', url: 'https://x.com/v.mp4' }]);

  // mas de 10 se recortan a 10
  const muchos = lim(med({ items: Array.from({ length: 15 }, (_, i) => ({ medio: 'imagen', url: `https://x.com/${i}.jpg` })) }));
  assert.equal(muchos.items.length, flujos.MAX_MEDIOS); assert.equal(flujos.MAX_MEDIOS, 10);

  // un flujo ACTIVO no se guarda con un archivo sin enlace https
  assert.throws(() => flujos.limpiar({ flujos: [{ id: 'f2', nombre: 'Malo', activo: true, carpeta: '', nodos: [ini, med({ items: [{ medio: 'imagen', url: 'https://x.com/a.jpg' }, { medio: 'imagen', url: '' }] })], enlaces: [{ de: 'n1', a: 'n2' }] }] }), /sin enlace/);
  assert.throws(() => flujos.limpiar({ flujos: [{ id: 'f3', nombre: 'Malo2', activo: true, carpeta: '', nodos: [ini, med({ items: [{ medio: 'imagen', url: 'http://x.com/a.jpg' }] })], enlaces: [{ de: 'n1', a: 'n2' }] }] }), /sin enlace/);

  // ejecucion: se envian en orden; el texto solo acompana al ultimo
  const flujo = flujos.limpiar({ flujos: [{ id: 'f1', nombre: 'Fotos', activo: true, carpeta: '', nodos: [ini, med({ items: n3.items, texto: 'Asi luce' })], enlaces: [{ de: 'n1', a: 'n2' }] }] }).flujos[0];
  const salio = [];
  const io = { enviar: async () => {}, medio: async (t, u, x) => salio.push([t, u, x]), publico: async () => {}, tablero: async () => {}, humano: async () => {}, aviso: async () => {}, ia: async () => ({}) };
  await exec.correr(flujo, io, 'U1', { texto: 'fotos', nombre: 'Ana' });
  assert.deepEqual(salio.map((s) => s[1]), ['https://x.com/a.jpg', 'https://x.com/b.mp4', 'https://x.com/c.png']);
  assert.deepEqual(salio.map((s) => s[0]), ['imagen', 'video', 'imagen']);
  assert.deepEqual(salio.map((s) => s[2]), ['', '', 'Asi luce'], 'el texto solo va con el ultimo');

  await store.borrar('fv:U1');
  console.log('OK: flujo con varias imagenes o videos');
})().catch((e) => { console.error(e); process.exit(1); });
