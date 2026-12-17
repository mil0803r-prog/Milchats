// Etiquetas que tiene cada contacto en Messenger (las de la bandeja de la pagina / Business Suite). Se copian al panel para
// mostrarlas y filtrar. Se actualizan solas cada 10 minutos o con el boton "Actualizar etiquetas".
const store = require('./store');
const meta = require('./meta');
const KEY = 'etiquetas:fb';
const MAX_PAG = 8, MAX_PERSONAS = 60;

const nombres = (x) => (Array.isArray(x) ? x : (x && x.data) || []).map((l) => String((l && l.name) || '').trim()).filter(Boolean);

async function leer() { return (await store.get(KEY).catch(() => null)) || { ts: 0, mapa: {}, error: '' }; }

async function sincronizar({ forzar } = {}) {
  const toca = await store.primeraVez('etq:corrida', 600);
  if (!forzar && !toca) return { omitido: true };
  const yo = String(meta.pageIdActual() || '');
  const mapa = {};
  let error = '', fuente = 'bandeja', after = '';
  for (let i = 0; i < MAX_PAG; i++) {
    const j = await meta.conversacionesEtiquetas(after);
    if (!j) { error = meta.ultimoError(); break; }
    for (const c of j.data || []) {
      const tags = nombres(c.labels);
      const part = ((c.participants && c.participants.data) || []).find((x) => String(x.id) !== yo);
      if (part && tags.length) mapa[part.id] = tags;
    }
    after = j.paging && j.paging.next && j.paging.cursors && j.paging.cursors.after;
    if (!after) break;
  }
  // Si Facebook no deja leer las de la bandeja, se prueban las etiquetas de la API (una consulta por persona, pocas)
  if (error && /\(#100\)|label/i.test(error)) {
    const vistos = [...new Set(((await store.lista('log:mensajes', 400).catch(() => [])) || []).map((m) => m.psid).filter(Boolean))].slice(0, MAX_PERSONAS);
    fuente = 'api'; error = '';
    for (const psid of vistos) {
      const t = await meta.etiquetasDe(psid);
      if (t === null) { error = meta.ultimoError(); break; }
      if (t.length) mapa[psid] = t;
    }
  }
  const v = { ts: Date.now(), mapa, error: error || '', fuente, total: Object.keys(mapa).length };
  await store.set(KEY, v, 0);
  return v;
}
module.exports = { leer, sincronizar, nombres };
