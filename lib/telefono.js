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

function extraer(texto) {
  const s = String(texto || '');
  // Una fecha (12/05/2024) o un precio con puntos (1.250.000) no es un celular.
  const sinFechas = s.replace(/\b\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}\b/g, ' ');
  let mejor = null;
  for (const m of sinFechas.match(RE) || []) {
    if (/^\d{1,3}(\.\d{3}){2,}$/.test(m.trim())) continue; // 1.250.000
    const r = limpiar(m);
    if (r) mejor = r;
  }
  if (!mejor) return null;
  return mejor.mas ? '+' + mejor.digs : mejor.digs;
}

// Formato legible simple: "+57 300 123 4567" / "300 123 4567".
function bonito(n) {
  const s = String(n || '');
  if (!s) return '';
  const mas = s.startsWith('+'), d = s.replace(/\D/g, '');
  if (mas && d.length > 10) return '+' + d.slice(0, d.length - 10) + ' ' + d.slice(-10, -7) + ' ' + d.slice(-7, -4) + ' ' + d.slice(-4);
  if (d.length === 10) return d.slice(0, 3) + ' ' + d.slice(3, 6) + ' ' + d.slice(6);
  return (mas ? '+' : '') + d;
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
