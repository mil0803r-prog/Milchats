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

// Palabras de todos los dias que NUNCA se toman por un lugar aunque se parezcan a uno ("hola" ~ "Loja", "cuna" ~ "Cuba").
const COMUNES = new Set(('hola holaa buenas buenos buena bueno tardes noches dias gracias quiero comprar compro pedido pedir precio precios cuanto cuesta costo valor envio envios envian enviar entrega entregan donde desde estoy soy eres como para pero porque tengo tiene tienen hacen hacemos favor informacion info detalles set llave collar anillo pulsera mas menos todo toda todos nada algo ahora luego mañana manana tambien mismo misma cuenta cuentas numero celular telefono whatsapp mensaje mensajes foto fotos video videos disponible disponibles stock color colores talla tallas modelo modelos oferta ofertas promo contra pago pagar efectivo calle casa cuna cuando cual cuales quien este esta esto estos estas ese esa eso unos unas senor señor sra dime dame deme digame ayuda ayudame vendes venden venta ventas').split(' '));
const VETO = new Set(['gracias']); // un cliente que agradece no es del pueblo "Gracias" (aunque exista)
const MUNDO_NO = new Set('gracias nueva nuevo buenos amable favor interesa interesado interesada quiero hacer saber puedo puede podria podrian'.split(' '));

let cache = null;
function indice() {
  if (cache) return cache;
  const ciu = leerJson('ciudades.json'), geo = leerJson('geografia.json') || {};
  const paises = {}, entradas = [];
  const fragiles = new Set((geo.fragiles || []).map((x) => norm(x).trim()));
  const vistos = new Set();
  const poner = (pais, nombre, tipo, mundo, grande) => {
    const k = norm(nombre).trim();
    if (!k || vistos.has(pais + '|' + k)) return; // el primero gana (los de geografia.json traen tildes)
    if (VETO.has(k) || (mundo && (k.length < 4 || COMUNES.has(k) || MUNDO_NO.has(k)))) return;
    vistos.add(pais + '|' + k);
    // las del catalogo grande solo cuentan en mensajes cortos (un "gracias" o "paz" dentro de una frase no es un lugar)
    entradas.push({ k: ' ' + k + ' ', pais, tipo, nombre, fragil: mundo ? true : fragiles.has(k), mundo: !!mundo, grande: !!grande });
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
  // catalogo grande (GeoNames): se agrega al final para que nunca pise a las listas de arriba
  const mundoJson = leerJson('ciudades_mundo.json');
  for (const [id, m] of Object.entries((mundoJson && mundoJson.paises) || {})) {
    if (!paises[id]) { // pais nuevo (Argentina, Chile, Brasil...): se reconoce por nombre, gentilicio, departamentos y ciudades
      if (!m.nombre) continue;
      paises[id] = { id, nombre: m.nombre, bandera: m.bandera || '', moneda: m.moneda || '', departamentos: (m.departamentos || []).length };
      for (const x of m.alias || []) poner(id, x, 'alias');
    }
    for (const x of m.departamentos || []) poner(id, x, 'departamento', true);
    const gr = new Set((m.principales || []).map((x) => norm(x).trim()));
    for (const x of m.ciudades || []) poner(id, x, 'ciudad', true, gr.has(norm(x).trim()));
  }
  // los nombres mas largos primero: "Valle del Cauca" gana sobre "Cauca"
  entradas.sort((x, y) => y.k.length - x.k.length);
  cache = { paises, entradas };
  return cache;
}

// Distancia de edicion (insertar, borrar, cambiar o intercambiar dos letras seguidas), con corte temprano.
function distancia(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let min = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v; if (v < min) min = v;
    }
    if (min > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return prev[b.length];
}
function aproximar(t) {
  const { entradas } = indice();
  const pal = t.trim().split(/\s+/);
  if (!pal.length || pal.length > 6) return [];
  const ventanas = new Set();
  for (let n = 1; n <= 3; n++) for (let i = 0; i + n <= pal.length; i++) {
    const w = pal.slice(i, i + n).join(' ');
    if (w.length >= 4 && !(n === 1 && COMUNES.has(w))) ventanas.add(w);
  }
  let mejor = 99, lista = [];
  for (const e of entradas) {
    if (e.fragil || e.mundo) continue;
    const k = e.k.trim(), tope = k.length <= 3 ? -1 : k.length <= 7 ? 1 : 2;
    if (tope < 0) continue;
    for (const w of ventanas) {
      if (w[0] !== k[0]) continue; // un error de tecleo casi nunca cambia la primera letra
      const d = distancia(w, k, tope);
      if (d === 0 || d > tope) continue; // d=0 ya lo habria encontrado la busqueda exacta
      if (d < mejor) { mejor = d; lista = [e]; } else if (d === mejor) lista.push(e);
    }
  }
  return lista;
}

// Devuelve null | { pais, nombre, bandera, moneda, ciudad, departamento } | { ambiguo: [ids], lugar }
function buscar(texto) {
  const { paises, entradas } = indice();
  let t = norm(texto);
  const palabras = t.trim() ? t.trim().split(/\s+/).length : 0;
  if (!palabras) return null;
  let halladas = [], hechos = new Set();
  for (const e of entradas) {
    if (e.fragil && palabras > (e.mundo ? e.k.trim().split(' ').length + 3 : 4)) continue; // el catalogo grande: solo mensajes cortos
    if (!t.includes(e.k)) {
      // mismo nombre en otro pais: se cuenta aunque el texto ya se consumio con la primera coincidencia
      if (hechos.has(e.k)) halladas.push(e);
      continue;
    }
    hechos.add(e.k);
    halladas.push(e);
    t = t.split(e.k).join(' '); // no volver a contar el mismo pedazo (Valle del Cauca no cuenta Cauca)
  }
  let aprox = false;
  if (!halladas.length) { halladas.push(...aproximar(t)); aprox = halladas.length > 0; }
  if (!halladas.length) return null;
  // "Medellin" de Colombia gana sobre un pueblo homonimo de Mexico; pero si el otro es una capital o ciudad grande (Sucre, La Paz, Santiago), se pregunta el pais
  if (halladas.some((h) => !h.mundo)) halladas = halladas.filter((h) => !h.mundo || h.grande || h.tipo === 'departamento');
  else if (halladas.some((h) => h.tipo === 'departamento')) halladas = halladas.filter((h) => h.tipo === 'departamento'); // "Buenos Aires": la provincia gana sobre un pueblo homonimo
  const conAlias = [...new Set(halladas.filter((h) => h.tipo === 'alias').map((h) => h.pais))];
  let ids = conAlias.length ? conAlias : [...new Set(halladas.map((h) => h.pais))];
  if (ids.length > 1) return { ambiguo: ids, lugar: halladas[0].nombre };
  const pais = ids[0], p = paises[pais];
  const de = (tipo) => { const h = halladas.find((x) => x.pais === pais && x.tipo === tipo); return h ? h.nombre : ''; };
  return { pais, nombre: p.nombre, bandera: p.bandera, moneda: p.moneda, ciudad: de('ciudad'), departamento: de('departamento'), ...(aprox ? { aproximado: true } : {}) };
}

// Paises que el bot reconoce, con cuantos departamentos conoce de cada uno
function catalogo() {
  return Object.values(indice().paises).map((p) => ({ id: p.id, nombre: p.nombre, bandera: p.bandera, departamentos: p.departamentos }));
}

module.exports = { buscar, catalogo, norm, _reset: () => { cache = null; } };
