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

function cap(s) { return String(s || '').replace(/\b\p{L}/gu, (c) => c.toUpperCase()); }

// Texto de respuesta para un pais, con {pais}, {ciudad}, {bandera}
function respuesta(u) {
  const cfg = cargar();
  const p = cfg && cfg.paises && cfg.paises[u.pais];
  if (!p || !p.respuesta) return '';
  const ciudad = u.ciudad ? cap(u.ciudad) : p.nombre;
  return p.respuesta.replace(/\{pais\}/g, p.nombre).replace(/\{ciudad\}/g, ciudad).replace(/\{bandera\}/g, p.bandera || '');
}

module.exports = { detectar, respuesta };
