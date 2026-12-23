// Reconoce el pais/ciudad que escribe el cliente y devuelve la respuesta configurada en config/ciudades.json
const fs = require('fs');
const path = require('path');
const geoLib = require('./geo');

function cargar() {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'ciudades.json'), 'utf8')); }
  catch { return null; }
}

function norm(t) {
  return ' ' + String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ]+/g, ' ').trim() + ' ';
}

// Reconoce el pais, la ciudad o el departamento (provincia o estado) que escribe el cliente.
// Devuelve { pais, nombre, bandera, moneda, ciudad, departamento } o null. Si el nombre existe en dos paises
// y el cliente no dijo cual, devuelve null aqui (usa geo() para saber que hay que preguntarle el pais).
function detectar(texto) {
  const cfg = cargar();
  if (cfg && cfg.activo === false) return null;
  const g = geoLib.buscar(texto);
  // 'ciudad' siempre trae algo para mostrar: la ciudad o, si solo dijo el departamento, el departamento
  return g && g.pais ? { ...g, ciudad: g.ciudad || g.departamento || '' } : null;
}
// Igual que detectar pero tambien avisa si el lugar es ambiguo: { ambiguo: ['peru','ecuador'], lugar }
function geo(texto) {
  const cfg = cargar();
  if (cfg && cfg.activo === false) return null;
  return geoLib.buscar(texto);
}

function cap(s) { return String(s || '').replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()); }

// Texto de respuesta para un pais, con {pais}, {ciudad}, {bandera}
function respuesta(u) {
  const cfg = cargar();
  const p = cfg && cfg.paises && cfg.paises[u.pais];
  if (!p || !p.respuesta) return '';
  const ciudad = u.ciudad ? cap(u.ciudad) : p.nombre;
  return p.respuesta.replace(/\{pais\}/g, p.nombre).replace(/\{ciudad\}/g, ciudad).replace(/\{bandera\}/g, p.bandera || '');
}

// Paises que no estan en config/ciudades.json pero pueden aparecer (el agente de IA los reconoce). Solo nombre y bandera.
const EXTRA = { colombia: ['Colombia', '🇨🇴'], chile: ['Chile', '🇨🇱'], argentina: ['Argentina', '🇦🇷'], bolivia: ['Bolivia', '🇧🇴'], venezuela: ['Venezuela', '🇻🇪'], brasil: ['Brasil', '🇧🇷'], paraguay: ['Paraguay', '🇵🇾'], uruguay: ['Uruguay', '🇺🇾'], 'costa-rica': ['Costa Rica', '🇨🇷'], honduras: ['Honduras', '🇭🇳'], 'el-salvador': ['El Salvador', '🇸🇻'], nicaragua: ['Nicaragua', '🇳🇮'], 'republica-dominicana': ['República Dominicana', '🇩🇴'], espana: ['España', '🇪🇸'], 'estados-unidos': ['Estados Unidos', '🇺🇸'], cuba: ['Cuba', '🇨🇺'], 'puerto-rico': ['Puerto Rico', '🇵🇷'], guyana: ['Guyana', '🇬🇾'], surinam: ['Surinam', '🇸🇷'], haiti: ['Haití', '🇭🇹'], belice: ['Belice', '🇧🇿'] };
// Paises que agrega el dueno desde el panel (se cargan con lib/paisesextra.js): { id: [nombre, bandera] }
let CUSTOM = {};
function setCustom(lista) { CUSTOM = {}; for (const x of lista || []) if (x && x.id) CUSTOM[x.id] = [x.nombre, x.bandera || '']; }
// 'República Dominicana' -> 'republica-dominicana'
function slug(t) { return norm(t).trim().replace(/\s+/g, '-').slice(0, 30); }
function infoPais(id) {
  const cfg = cargar(), p = cfg && cfg.paises && cfg.paises[id];
  if (p) return { id, nombre: p.nombre, bandera: p.bandera || '' };
  if (CUSTOM[id]) return { id, nombre: CUSTOM[id][0], bandera: CUSTOM[id][1] };
  if (EXTRA[id]) return { id, nombre: EXTRA[id][0], bandera: EXTRA[id][1] };
  return { id, nombre: cap(String(id).replace(/-/g, ' ')), bandera: '' };
}
// Paises que siempre tienen tablero (los de la tienda + Colombia)
function paisesBase() {
  const cfg = cargar();
  return [...Object.keys((cfg && cfg.paises) || {}), 'colombia'].map(infoPais);
}

// Otros paises que se pueden agregar al panel como flujo (el bot los reconoce por nombre; el agente de IA los ubica)
function extras() {
  const base = new Set(paisesBase().map((p) => p.id));
  return [...new Set([...Object.keys(EXTRA), ...Object.keys(CUSTOM)])].filter((id) => !base.has(id)).map(infoPais);
}
const personalizados = () => Object.keys(CUSTOM).map(infoPais);

module.exports = { setCustom, personalizados, extras, detectar, geo, respuesta, slug, infoPais, paisesBase, catalogo: geoLib.catalogo };
