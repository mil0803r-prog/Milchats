// Genera config/ciudades_mundo.json: departamentos/provincias/estados, municipios y ciudades de Sudamerica, Centroamerica,
// Mexico y el Caribe hispano. Fuentes: GeoNames (paquete npm all-the-cities, CC BY 4.0) y country-state-city (MIT).
// Uso: cd <carpeta vacia> && npm i all-the-cities@3.1.0 country-state-city && node <repo>/scripts/generar-ciudades-mundo.js
const fs = require('fs');
const path = require('path');
const req = (m) => require(path.join(process.cwd(), 'node_modules', m));
const atc = req('all-the-cities');
const { State, City } = req('country-state-city');

// id del bot -> codigo ISO. Los de "meta" son paises nuevos para el reconocimiento (los demas ya estan en config/*.json).
const PAISES = {
  peru: 'PE', ecuador: 'EC', guatemala: 'GT', panama: 'PA', mexico: 'MX', colombia: 'CO', nicaragua: 'NI', honduras: 'HN', 'el-salvador': 'SV',
  'costa-rica': 'CR', cuba: 'CU', 'republica-dominicana': 'DO',
  argentina: 'AR', bolivia: 'BO', brasil: 'BR', chile: 'CL', guyana: 'GY', paraguay: 'PY', surinam: 'SR', uruguay: 'UY', venezuela: 'VE', belice: 'BZ', 'puerto-rico': 'PR',
};
const META = {
  argentina: { nombre: 'Argentina', bandera: '🇦🇷', moneda: 'ARS', alias: ['argentina', 'argentino', 'argentina'] },
  bolivia: { nombre: 'Bolivia', bandera: '🇧🇴', moneda: 'BOB', alias: ['bolivia', 'boliviano', 'boliviana'] },
  brasil: { nombre: 'Brasil', bandera: '🇧🇷', moneda: 'BRL', alias: ['brasil', 'brazil', 'brasileno', 'brasilena'] },
  chile: { nombre: 'Chile', bandera: '🇨🇱', moneda: 'CLP', alias: ['chile', 'chileno', 'chilena'] },
  guyana: { nombre: 'Guyana', bandera: '🇬🇾', moneda: 'GYD', alias: ['guyana', 'guyanes', 'guyanesa'] },
  paraguay: { nombre: 'Paraguay', bandera: '🇵🇾', moneda: 'PYG', alias: ['paraguay', 'paraguayo', 'paraguaya'] },
  surinam: { nombre: 'Surinam', bandera: '🇸🇷', moneda: 'SRD', alias: ['surinam', 'suriname', 'surinames', 'surinamesa'] },
  uruguay: { nombre: 'Uruguay', bandera: '🇺🇾', moneda: 'UYU', alias: ['uruguay', 'uruguayo', 'uruguaya'] },
  venezuela: { nombre: 'Venezuela', bandera: '🇻🇪', moneda: 'VES', alias: ['venezuela', 'venezolano', 'venezolana'] },
  belice: { nombre: 'Belice', bandera: '🇧🇿', moneda: 'BZD', alias: ['belice', 'belize', 'beliceno', 'belicena'] },
  'puerto-rico': { nombre: 'Puerto Rico', bandera: '🇵🇷', moneda: 'USD', alias: ['puerto rico', 'puertorriqueno', 'puertorriquena', 'boricua'] },
};
const CAPITALES = new Set(['PPLC', 'PPLA', 'PPLA2', 'PPLA3']);
const PRINCIPALES = new Set(['PPLC', 'PPLA']); // capital del pais o de departamento/provincia
const limpio = (n) => { n = String(n || '').trim().replace(/\s+(Department|Province|District)$/i, '').replace(/^(Provincia|Departamento|Estado|Distrito) de /i, '').trim(); return n.length >= 4 && !/[0-9()]/.test(n) ? n : ''; };

const paises = {};
for (const [id, iso] of Object.entries(PAISES)) {
  const dep = new Set(), ciu = new Set(), gr = new Set();
  for (const s of State.getStatesOfCountry(iso)) { const n = limpio(s.name); if (n) dep.add(n); }
  for (const c of City.getCitiesOfCountry(iso)) { const n = limpio(c.name); if (n) ciu.add(n); }
  for (const c of atc) if (c.country === iso && (c.population >= 3000 || CAPITALES.has(c.featureCode))) { const n = limpio(c.name); if (n) { ciu.add(n); if (c.population >= 100000 || PRINCIPALES.has(c.featureCode)) gr.add(n); } }
  for (const d of dep) ciu.delete(d); // lo que ya es departamento no se repite como ciudad
  const ord = (s) => [...s].sort((a, b) => a.localeCompare(b, 'es'));
  paises[id] = { ...(META[id] || {}), departamentos: ord(dep), ciudades: ord(ciu), principales: ord([...gr].filter((n) => ciu.has(n))) };
}
const destino = path.join(__dirname, '..', 'config', 'ciudades_mundo.json');
fs.writeFileSync(destino, JSON.stringify({ _ayuda: 'Departamentos, municipios y ciudades (GeoNames CC BY 4.0 + country-state-city MIT). Generado por scripts/generar-ciudades-mundo.js. Solo reconocen el pais; las listas de config/ciudades.json y geografia.json mandan.', paises }));
console.log(Object.entries(paises).map(([k, v]) => `${k}:${v.departamentos.length}/${v.ciudades.length}`).join(' '));
