// Genera config/ciudades_mundo.json (ciudades de los 12 paises) desde GeoNames, via el paquete npm "all-the-cities".
// Uso: cd <carpeta vacia> && npm i all-the-cities@3.1.0 && node <repo>/scripts/generar-ciudades-mundo.js
// Datos: GeoNames, licencia CC BY 4.0 (https://www.geonames.org). Se guardan solo los nombres, agrupados por pais.
const fs = require('fs');
const path = require('path');
const ciudades = require(path.join(process.cwd(), 'node_modules', 'all-the-cities'));
const PAISES = { PE: 'peru', EC: 'ecuador', GT: 'guatemala', PA: 'panama', MX: 'mexico', CO: 'colombia', NI: 'nicaragua', HN: 'honduras', SV: 'el-salvador', CR: 'costa-rica', CU: 'cuba', DO: 'republica-dominicana' };
const CAPITALES = new Set(['PPLC', 'PPLA', 'PPLA2', 'PPLA3']);
const out = {};
for (const c of ciudades) {
  const id = PAISES[c.country];
  if (!id || (c.population < 3000 && !CAPITALES.has(c.featureCode))) continue;
  const n = String(c.name || '').trim();
  if (n.length < 4 || /[0-9()]/.test(n)) continue;
  (out[id] = out[id] || new Set()).add(n);
}
const paises = {};
for (const id of Object.keys(out).sort()) paises[id] = [...out[id]].sort((a, b) => a.localeCompare(b, 'es'));
const destino = path.join(__dirname, '..', 'config', 'ciudades_mundo.json');
fs.writeFileSync(destino, JSON.stringify({ _ayuda: 'Ciudades de GeoNames (CC BY 4.0, geonames.org). Generado por scripts/generar-ciudades-mundo.js. Solo se usan para reconocer el pais; las de config/ciudades.json y geografia.json mandan.', paises }));
console.log(Object.entries(paises).map(([k, v]) => k + ':' + v.length).join(' '), '->', destino);
