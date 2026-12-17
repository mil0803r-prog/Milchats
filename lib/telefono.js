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

// Cada pais escribe su celular distinto. Por pais: codigo, como empieza, cuantos digitos tiene y como se agrupa.
//   ini   = clases de las primeras cifras (el resto son cualquier cifra) | largo = cifras sin el codigo del pais
//   cortes= donde la gente suele poner espacio o guion | fmt = como se muestra | solo = se reconoce sin pistas
const PAISES = {
  colombia: { cod: '57', ini: ['3'], largo: 10, cortes: [3, 6], fmt: [3, 3, 4], solo: true },
  ecuador: { cod: '593', ini: ['0?', '9'], largo: 9, cortes: [2, 5], fmt: [2, 3, 4], solo: true, cero: true },
  peru: { cod: '51', ini: ['9'], largo: 9, cortes: [3, 6], fmt: [3, 3, 3], solo: true },
  guatemala: { cod: '502', ini: ['[3-5]'], largo: 8, cortes: [4], fmt: [4, 4] },
  mexico: { cod: '52', ini: ['[1-9]'], largo: 10, cortes: [2, 3, 6], fmt: [3, 3, 4], mx: true },
  panama: { cod: '507', ini: ['6'], largo: 8, cortes: [4], fmt: [4, 4] },
  cuba: { cod: '53', ini: ['5'], largo: 8, cortes: [1, 4], fmt: [4, 4] },
  nicaragua: { cod: '505', ini: ['[578]'], largo: 8, cortes: [4], fmt: [4, 4] },
  honduras: { cod: '504', ini: ['[3789]'], largo: 8, cortes: [4], fmt: [4, 4] },
  'el-salvador': { cod: '503', ini: ['[67]'], largo: 8, cortes: [4], fmt: [4, 4] },
  'costa-rica': { cod: '506', ini: ['[5-8]'], largo: 8, cortes: [4], fmt: [4, 4] },
  'republica-dominicana': { cod: '1', ini: ['8', '[024]', '9'], largo: 10, cortes: [3, 6], fmt: [3, 3, 4] },
  chile: { cod: '56', ini: ['9'], largo: 9, cortes: [1, 5], fmt: [1, 4, 4] },
};
const SEP = '[\\s.-]?';

// Expresion de un pais: [prefijo opcional][celular nacional]. Los (?<!\d) y (?!\d) evitan pegarse al numero de la calle o del apartamento.
function armar(id) {
  const c = PAISES[id];
  let cuerpo = '';
  const ini = c.ini.filter((x) => x !== '0?');
  const cero = c.ini.includes('0?');
  if (cero) cuerpo += '0?';
  for (let i = 0; i < c.largo; i++) {
    cuerpo += ini[i] ? '(?:' + ini[i] + ')' : '\\d';
    if (i + 1 < c.largo && c.cortes.includes(i + 1)) cuerpo += SEP;
  }
  // Ecuador: con el 0 delante son 10 cifras en total, el largo es el de la parte que sigue al 0.
  return new RegExp('(?<![\\d])((?:\\+|00)?' + c.cod + SEP + ')?(' + cuerpo + ')(?!\\d)', 'g');
}
const RES = {};
for (const id of Object.keys(PAISES)) RES[id] = armar(id);

// Todas las coincidencias de un pais en el texto: [{pos, pais, prefijo, mas, num}]
function buscar(s, id) {
  const re = RES[id], c = PAISES[id], out = [];
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(s))) {
    const pre = m[1] ? m[1].replace(/\D/g, '') : '';
    const mas = !!(m[1] && /^(\+|00)/.test(m[1].trim()));
    let cuerpo = m[2].replace(/\D/g, '');
    if (c.cero && pre) cuerpo = cuerpo.replace(/^0/, ''); // +593 0991234567 -> +593 991234567
    out.push({ pos: m.index, fin: m.index + m[0].length, pais: id, prefijo: !!pre, mas, num: (pre ? '+' + pre : '') + cuerpo });
    if (m[0].length === 0) re.lastIndex++;
  }
  return out;
}

// Elige el celular del texto. Sin pistas solo se reconocen los formatos que no se confunden con otros paises
// (Colombia, Ecuador, Peru) o los que traen +codigo. Si sabemos el pais del cliente, se prueba primero su formato.
function porFormato(s, pais) {
  const hint = pais && PAISES[pais] ? pais : null;
  let cand = [];
  for (const id of Object.keys(PAISES)) {
    const c = PAISES[id];
    for (const r of buscar(s, id)) {
      if (r.mas) cand.push(r);                        // +502 5123 4567: sin dudas
      else if (hint) { if (id === hint) cand.push(r); } // con pais conocido solo vale su formato
      else if (c.solo) cand.push(r);
    }
  }
  if (!cand.length) return null;
  // Un numero con +codigo manda sobre cualquier otro que se le cruce (el "987654321" de "+51 987654321" no es de Ecuador).
  const conMas = cand.filter((r) => r.mas);
  if (conMas.length) cand = cand.filter((r) => r.mas || !conMas.some((q) => r.pos < q.fin && q.pos < r.fin));
  // Si hay un pais conocido y su formato aparece, gana aunque haya otros con +; si no, el ultimo que escribio.
  const delHint = hint ? cand.filter((r) => r.pais === hint) : [];
  const lista = delHint.length ? delHint : cand;
  return lista.reduce((a, b) => (!a || b.pos > a.pos ? b : a), null);
}
function sinFechas(t) { return String(t || '').replace(/\b\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}\b/g, ' '); }

// Devuelve { num, pais } o null. pais es el id del pais si se supo (por el +codigo o por el pais del cliente).
function detectar(texto, pais) {
  const s = sinFechas(texto);
  const fijo = porFormato(s, pais);
  if (fijo) {
    // Solo se dice de que pais es cuando hay seguridad: +codigo, el pais del cliente, o un formato que no se confunde (Colombia, 0 de Ecuador).
    const seguro = fijo.mas || fijo.pais === pais || fijo.pais === 'colombia' || (fijo.pais === 'ecuador' && /^0/.test(fijo.num));
    return { num: fijo.num, pais: seguro ? fijo.pais : null };
  }
  let mejor = null;
  for (const m of s.match(RE) || []) {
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
  const num = mejor.mas ? '+' + mejor.digs : mejor.digs;
  return { num, pais: mejor.mas ? paisDeCodigo(mejor.digs) : null };
}
function extraer(texto, pais) { const r = detectar(texto, pais); return r ? r.num : null; }

// Codigos de pais conocidos (los de 3 cifras antes que los de 2 y 1, para no confundir +502 con +50).
const CODIGOS = [...new Set([...Object.values(PAISES).map((c) => c.cod), '591', '595', '598', '55', '54', '58', '34'])].sort((a, b) => b.length - a.length);
function paisDeCodigo(digs) {
  const cod = CODIGOS.find((c) => digs.startsWith(c) && digs.length - c.length >= 7 && digs.length - c.length <= 10);
  const id = cod && Object.keys(PAISES).find((k) => PAISES[k].cod === cod);
  return id || null;
}
function porGrupos(d, fmt) {
  const out = []; let i = 0;
  for (const n of fmt) { out.push(d.slice(i, i + n)); i += n; }
  return out.filter(Boolean).join(' ');
}
// Formato legible por pais: "+57 300 123 4567", "+502 5123 4567", "+52 55 1234 5678", "+51 987 654 321".
function agrupar(d, id) {
  const c = id && PAISES[id];
  if (c && d.length === c.largo) {
    if (c.mx) return porGrupos(d, /^(55|33|81)/.test(d) ? [2, 4, 4] : [3, 3, 4]);
    return porGrupos(d, c.fmt);
  }
  if (d.length === 10) return d.slice(0, 3) + ' ' + d.slice(3, 6) + ' ' + d.slice(6);
  if (d.length === 9) return d.slice(0, 3) + ' ' + d.slice(3, 6) + ' ' + d.slice(6);
  if (d.length === 8) return d.slice(0, 4) + ' ' + d.slice(4);
  return d;
}
function bonito(n, pais) {
  const s = String(n || '');
  if (!s) return '';
  const mas = s.startsWith('+'), d = s.replace(/\D/g, '');
  if (mas) {
    const cod = CODIGOS.find((c) => d.startsWith(c) && d.length - c.length >= 7 && d.length - c.length <= 10);
    if (!cod) return '+' + d;
    const id = Object.keys(PAISES).find((k) => PAISES[k].cod === cod);
    return '+' + cod + ' ' + agrupar(d.slice(cod.length), id);
  }
  return agrupar(d, pais && PAISES[pais] ? pais : null);
}
function conocidos() { return Object.keys(PAISES).map((id) => ({ id, cod: '+' + PAISES[id].cod })); }

// { psid: telefono } a partir de lo que escribieron los clientes (gana el mas reciente) y de los pedidos (ganan siempre).
function mapa(mensajes, pedidos, paises) {
  const out = {}, ts = {}, pa = {};
  for (const m of mensajes || []) {
    if (!m || m.rol !== 'cliente' || !m.psid) continue;
    const t = +new Date(m.ts) || 0;
    if (ts[m.psid] > t) continue;
    const d = detectar(m.texto, paises && paises[m.psid]);
    if (d) { out[m.psid] = d.num; ts[m.psid] = t; pa[m.psid] = d.pais; }
  }
  for (const p of pedidos || []) {
    const d = p && p.psid && p.telefono ? detectar(p.telefono, paises && paises[p.psid]) : null;
    if (d) { out[p.psid] = d.num; pa[p.psid] = d.pais; }
  }
  for (const k of Object.keys(out)) out[k] = bonito(out[k], pa[k] || (paises && paises[k]));
  return out;
}

module.exports = { extraer, detectar, bonito, mapa, PAISES, conocidos };
