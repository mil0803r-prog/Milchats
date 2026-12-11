// Reconoce de que pais es un lugar (ciudad, departamento, provincia, estado o pais) sin usar IA.
// Datos: config/ciudades.json (5 paises de la tienda) + config/geografia.json (departamentos, mas ciudades y Colombia).
// Si el nombre existe en dos paises y el cliente no dijo el pais, devuelve { ambiguo: [...] } para preguntarle.
const fs = require('fs');
const path = require('path');

function leerJson(nombre) {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', nombre), 'utf8')); } catch { return null; }
}
function norm(t) {
  return ' ' + String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ]+/g, ' ').trim() + ' ';
}
const cap = (s) => String(s || '').replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase());

let cache = null;
function indice() {
  if (cache) return cache;
  const ciu = leerJson('ciudades.json'), geo = leerJson('geografia.json') || {};
  const paises = {}, entradas = [];
  const fragiles = new Set((geo.fragiles || []).map((x) => norm(x).trim()));
  const vistos = new Set();
  const poner = (pais, nombre, tipo) => {
    const k = norm(nombre).trim();
    if (!k || vistos.has(pais + '|' + k)) return; // el primero gana (los de geografia.json traen tildes)
    vistos.add(pais + '|' + k);
    entradas.push({ k: ' ' + k + ' ', pais, tipo, nombre, fragil: fragiles.has(k) });
  };
  const ids = new Set([...Object.keys((ciu && ciu.paises) || {}), ...Object.keys(geo.paises || {})]);
  for (const id of ids) {
    const a = (ciu && ciu.paises && ciu.paises[id]) || {}, b = (geo.paises && geo.paises[id]) || {};
    paises[id] = { id, nombre: a.nombre || b.nombre || cap(id), bandera: a.bandera || b.bandera || '', moneda: a.moneda || b.moneda || '', departamentos: (b.departamentos || []).length };
    for (const x of [...(a.alias || []), ...(b.alias || [])]) poner(id, x, 'alias');
    for (const x of (b.departamentos || [])) poner(id, x, 'departamento');
    for (const x of (b.ciudades || [])) poner(id, x, 'ciudad');
    for (const x of (a.ciudades || [])) poner(id, cap(x), 'ciudad');
  }
  // los nombres mas largos primero: "Valle del Cauca" gana sobre "Cauca"
  entradas.sort((x, y) => y.k.length - x.k.length);
  cache = { paises, entradas };
  return cache;
}

// Devuelve null | { pais, nombre, bandera, moneda, ciudad, departamento } | { ambiguo: [ids], lugar }
function buscar(texto) {
  const { paises, entradas } = indice();
  let t = norm(texto);
  const palabras = t.trim() ? t.trim().split(/\s+/).length : 0;
  if (!palabras) return null;
  const halladas = [], hechos = new Set();
  for (const e of entradas) {
    if (e.fragil && palabras > 4) continue;
    if (!t.includes(e.k)) {
      // mismo nombre en otro pais: se cuenta aunque el texto ya se consumio con la primera coincidencia
      if (hechos.has(e.k)) halladas.push(e);
      continue;
    }
    hechos.add(e.k);
    halladas.push(e);
    t = t.split(e.k).join(' '); // no volver a contar el mismo pedazo (Valle del Cauca no cuenta Cauca)
  }
  if (!halladas.length) return null;
  const conAlias = [...new Set(halladas.filter((h) => h.tipo === 'alias').map((h) => h.pais))];
  let ids = conAlias.length ? conAlias : [...new Set(halladas.map((h) => h.pais))];
  if (ids.length > 1) return { ambiguo: ids, lugar: halladas[0].nombre };
  const pais = ids[0], p = paises[pais];
  const de = (tipo) => { const h = halladas.find((x) => x.pais === pais && x.tipo === tipo); return h ? h.nombre : ''; };
  return { pais, nombre: p.nombre, bandera: p.bandera, moneda: p.moneda, ciudad: de('ciudad'), departamento: de('departamento') };
}

// Paises que el bot reconoce, con cuantos departamentos conoce de cada uno
function catalogo() {
  return Object.values(indice().paises).map((p) => ({ id: p.id, nombre: p.nombre, bandera: p.bandera, departamentos: p.departamentos }));
}

module.exports = { buscar, catalogo, norm, _reset: () => { cache = null; } };
