// Reconoce el pais/ciudad que escribe el cliente y devuelve la respuesta configurada en config/ciudades.json
const fs = require('fs');
const path = require('path');

function cargar() {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'ciudades.json'), 'utf8')); }
  catch { return null; }
}

function norm(t) {
  return ' ' + String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ]+/g, ' ').trim() + ' ';
}

// Devuelve { pais, nombre, bandera, moneda, ciudad } o null.
// El pais escrito tiene prioridad; si no, se busca una ciudad conocida.
function detectar(texto) {
  const cfg = cargar();
  if (!cfg || cfg.activo === false) return null;
  const t = norm(texto);
  const tiene = (w) => t.includes(' ' + norm(w).trim() + ' ');
  let porCiudad = null;
  for (const [id, p] of Object.entries(cfg.paises || {})) {
    const info = { pais: id, nombre: p.nombre, bandera: p.bandera || '', moneda: p.moneda || '' };
    const ciudades = (p.ciudades || []).slice().sort((a, b) => b.length - a.length);
    const ciudad = ciudades.find(tiene);
    if (!porCiudad && ciudad) porCiudad = { ...info, ciudad };
    if ((p.alias || []).some(tiene)) return { ...info, ciudad: ciudad || '' };
  }
  return porCiudad;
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
const EXTRA = { colombia: ['Colombia', '🇨🇴'], chile: ['Chile', '🇨🇱'], argentina: ['Argentina', '🇦🇷'], bolivia: ['Bolivia', '🇧🇴'], venezuela: ['Venezuela', '🇻🇪'], brasil: ['Brasil', '🇧🇷'], paraguay: ['Paraguay', '🇵🇾'], uruguay: ['Uruguay', '🇺🇾'], 'costa-rica': ['Costa Rica', '🇨🇷'], honduras: ['Honduras', '🇭🇳'], 'el-salvador': ['El Salvador', '🇸🇻'], nicaragua: ['Nicaragua', '🇳🇮'], 'republica-dominicana': ['República Dominicana', '🇩🇴'], espana: ['España', '🇪🇸'], 'estados-unidos': ['Estados Unidos', '🇺🇸'] };
// 'República Dominicana' -> 'republica-dominicana'
function slug(t) { return norm(t).trim().replace(/\s+/g, '-').slice(0, 30); }
function infoPais(id) {
  const cfg = cargar(), p = cfg && cfg.paises && cfg.paises[id];
  if (p) return { id, nombre: p.nombre, bandera: p.bandera || '' };
  if (EXTRA[id]) return { id, nombre: EXTRA[id][0], bandera: EXTRA[id][1] };
  return { id, nombre: cap(String(id).replace(/-/g, ' ')), bandera: '' };
}
// Paises que siempre tienen tablero (los de la tienda + Colombia)
function paisesBase() {
  const cfg = cargar();
  return [...Object.keys((cfg && cfg.paises) || {}), 'colombia'].map(infoPais);
}

module.exports = { detectar, respuesta, slug, infoPais, paisesBase };
