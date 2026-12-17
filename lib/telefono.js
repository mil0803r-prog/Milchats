// Reconoce el numero de celular que el cliente escribe en el chat (sin gastar IA) y lo deja listo para mostrar.
// Acepta +57 300 123 4567, 300-123-4567, (51) 987654321, 3001234567, etc. Ignora fechas, precios y numeros cortos.
const RE = /(?:\+|00)?\d[\d\s().\-]{6,19}\d/g;

function limpiar(t) {
  const sol = String(t || '').replace(/[^\d+]/g, '');
  const digs = sol.replace(/\D/g, '').replace(/^00/, '');
  if (digs.length < 8 || digs.length > 15) return null;
  if (/^(\d)\1+$/.test(digs)) return null; // 0000000000
  return { digs, mas: sol.startsWith('+') || /^00/.test(sol) };
}

// Formatos de celular conocidos (los mas precisos primero). El (?<!\d)/(?!\d) evita pegarse a otros numeros,
// como el de la calle, el apartamento o el codigo postal que el cliente escribe junto al celular.
const PATRONES = [
  /(?<![\d])((?:\+|00)?57[\s.-]?)?(3\d{2})[\s.-]?(\d{3})[\s.-]?(\d{4})(?!\d)/g, // Colombia 3XX XXX XXXX
  /(?<![\d])((?:\+|00)?593[\s.-]?)?(0?9\d)[\s.-]?(\d{3})[\s.-]?(\d{4})(?!\d)/g, // Ecuador 09X XXX XXXX
  /(?<![\d])((?:\+|00)?51[\s.-]?)?(9\d{2})[\s.-]?(\d{3})[\s.-]?(\d{3})(?!\d)/g, // Peru 9XX XXX XXX
];

function porFormato(s) {
  let mejor = null;
  for (const re of PATRONES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(s))) {
      const pre = m[1] ? m[1].replace(/\D/g, '') : '';
      const cuerpo = m[2] + m[3] + m[4];
      const r = { pos: m.index, num: (pre ? '+' + pre : '') + cuerpo };
      if (!mejor || r.pos > mejor.pos) mejor = r; // si hay varios, el que escribio al final
    }
  }
  return mejor && mejor.num;
}

function extraer(texto) {
  const s = String(texto || '');
  // Una fecha (12/05/2024) no es un celular.
  const sinFechas = s.replace(/\b\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}\b/g, ' ');
  const fijo = porFormato(sinFechas);
  if (fijo) return fijo;
  let mejor = null;
  for (const m of sinFechas.match(RE) || []) {
    if (/^\d{1,3}(\.\d{3}){2,}$/.test(m.trim())) continue; // 1.250.000 (precio)
    let r = limpiar(m);
    // Pegado a numeros de la direccion ("Cra 12 34 56 3243906685"): se queda con los ultimos 10 digitos.
    if (!r && /\d/.test(m)) {
      const d = m.replace(/\D/g, '');
      if (d.length > 15 && !/^(\+|00)/.test(m.trim())) r = limpiar(d.slice(-10));
    }
    if (r && !r.mas && r.digs.length > 11) r = limpiar(r.digs.slice(-10)) || r;
    if (r) mejor = r;
  }
  if (!mejor) return null;
  return mejor.mas ? '+' + mejor.digs : mejor.digs;
}

// Formato legible: "+57 300 123 4567", "+51 987 654 321", "300 123 4567".
const CODIGOS = ['593', '502', '503', '504', '505', '506', '507', '591', '595', '598', '57', '56', '55', '54', '53', '52', '51', '58', '34', '1'];
function agrupar(d) {
  if (d.length === 10) return d.slice(0, 3) + ' ' + d.slice(3, 6) + ' ' + d.slice(6);
  if (d.length === 9) return d.slice(0, 3) + ' ' + d.slice(3, 6) + ' ' + d.slice(6);
  if (d.length === 8) return d.slice(0, 4) + ' ' + d.slice(4);
  return d;
}
function bonito(n) {
  const s = String(n || '');
  if (!s) return '';
  const mas = s.startsWith('+'), d = s.replace(/\D/g, '');
  if (mas) {
    const cod = CODIGOS.find((c) => d.startsWith(c) && d.length - c.length >= 7 && d.length - c.length <= 10);
    return cod ? '+' + cod + ' ' + agrupar(d.slice(cod.length)) : '+' + d;
  }
  return agrupar(d);
}

// { psid: telefono } a partir de lo que escribieron los clientes (gana el mas reciente) y de los pedidos (ganan siempre).
function mapa(mensajes, pedidos) {
  const out = {}, ts = {};
  for (const m of mensajes || []) {
    if (!m || m.rol !== 'cliente' || !m.psid) continue;
    const t = +new Date(m.ts) || 0;
    if (ts[m.psid] > t) continue;
    const n = extraer(m.texto);
    if (n) { out[m.psid] = n; ts[m.psid] = t; }
  }
  for (const p of pedidos || []) {
    const n = p && p.psid && p.telefono ? extraer(p.telefono) : null;
    if (n) out[p.psid] = n;
  }
  for (const k of Object.keys(out)) out[k] = bonito(out[k]);
  return out;
}

module.exports = { extraer, bonito, mapa };
