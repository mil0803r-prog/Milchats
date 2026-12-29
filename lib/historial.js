// Trae a la app el historial de Messenger de la pagina (con los permisos aprobados por Meta): quien escribio, su nombre,
// su foto y TODOS los mensajes. Se hace por tandas (cada tanda cabe en el tiempo de Vercel) y se puede repetir sin duplicar:
// solo se guardan los mensajes MAS VIEJOS que el primero que la app ya tenia de esa persona.
const store = require('./store');
const meta = require('./meta');
const limite = require('./limite');

const ESTADO = 'historial:estado', CONTACTOS = 'historial:contactos';
const CONV_TANDA = 8, MAX_PAGS_MSG = 6, PRESUPUESTO_MS = 17000, FOTOS_TANDA = 16, MAX_CONTACTOS = 4000;

const etiquetaAdjunto = (mime) => (/^image/.test(mime || '') ? '📷 Foto' : /^video/.test(mime || '') ? '🎥 Video' : /^audio/.test(mime || '') ? '🎤 Audio' : '📎 Archivo');
const iso = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.toISOString(); };

async function leer() { return (await store.get(ESTADO).catch(() => null)) || { after: '', fin: false, conversaciones: 0, mensajes: 0, contactos: 0, ts: 0, error: '' }; }
async function contactos() { return (await store.get(CONTACTOS).catch(() => null)) || {}; }

// Convierte un mensaje de Meta en una fila del registro (null si no trae nada que mostrar)
function aFila(m, psid, paginaId) {
  const ts = iso(m.created_time);
  if (!ts) return null;
  const adj = ((m.attachments && m.attachments.data) || []).map((a) => etiquetaAdjunto(a.mime_type));
  const texto = [m.message, ...adj].filter(Boolean).join(' ').trim();
  if (!texto) return null;
  const mia = m.from && String(m.from.id) === String(paginaId);
  return mia ? { psid, rol: 'humano', texto, por: 'Facebook', ts } : { psid, rol: 'cliente', texto, ts };
}

// Pide fotos/nombres de varias personas a la vez (de 8 en 8) para que no se tarde pidiendolas una por una
async function traerFotos(psids, inicio) {
  const bot = require('./bot');
  for (let i = 0; i < psids.length; i += 8) {
    if (Date.now() - inicio > PRESUPUESTO_MS + 6000) break;
    await Promise.allSettled(psids.slice(i, i + 8).map((p) => bot.asegurarPerfil(p, '', true)));
  }
}
// Cuando ya se trajo todo el historial: sigue completando las fotos que faltaron. Devuelve cuantas faltan todavia.
async function completarFotos(inicio) {
  try {
    const idx = await contactos();
    const faltan = Object.keys(idx).filter((p) => !idx[p].f && (idx[p].i || 0) < 2);
    if (!faltan.length) return 0;
    const lote = faltan.slice(0, FOTOS_TANDA);
    await traerFotos(lote, inicio);
    const pfs = await store.getMany(lote.map((p) => `perfil:${p}`));
    lote.forEach((p, k) => { const v = pfs[k]; if (v && v.foto && !v.fotoMala) { idx[p].f = 1; if (v.nombre) idx[p].nm = v.nombre; } else idx[p].i = (idx[p].i || 0) + 1; });
    await store.set(CONTACTOS, idx, 0);
    return Object.keys(idx).filter((p) => !idx[p].f && (idx[p].i || 0) < 2).length;
  } catch { return 0; }
}
async function estadoCompleto() {
  const est = await leer();
  if (est.fin && est.ver !== VER) est.fin = false; // hay una version nueva del importador: el panel lo repasa solo
  const idx = await contactos();
  return { ...est, fotosFaltan: Object.keys(idx).filter((p) => !idx[p].f && (idx[p].i || 0) < 2).length };
}

const VER = 2; // v2: tambien se anotan los celulares que el cliente escribio en chats viejos (para enlazar pedidos)
const celularesDe = (msgs, yo) => {
  const out = [];
  for (const m of msgs) {
    if (m.from && String(m.from.id) === String(yo)) continue; // lo que escribio la pagina no cuenta
    for (const x of String(m.message || '').match(/\+?\d[\d\s().-]{6,}\d/g) || []) { const d = x.replace(/\D/g, ''); if (d.length >= 8 && d.length <= 15) { const k = d.slice(-9); if (!out.includes(k)) out.push(k); } }
  }
  return out.slice(0, 6);
};
// Una tanda. Devuelve el estado actualizado. { reiniciar: true } empieza desde la conversacion mas nueva.
async function paso({ reiniciar } = {}) {
  const inicio = Date.now();
  const yo = String(meta.pageIdActual() || '');
  let est = reiniciar ? { after: '', fin: false, conversaciones: 0, mensajes: 0, contactos: 0, ts: 0, error: '', ver: VER } : await leer();
  if (est.fin && !reiniciar && est.ver !== VER) est = { after: '', fin: false, conversaciones: 0, mensajes: 0, contactos: 0, ts: 0, error: '', ver: VER }; // version nueva: se repasa una vez mas (no duplica mensajes)
  if (est.fin && !reiniciar) { const fotosFaltan = await completarFotos(inicio); return { ...est, fotosFaltan }; }
  if (await limite.activo()) return { ...est, error: 'Facebook limitó las consultas de la app: se continúa solo en unos minutos' };
  const j = await meta.conversacionesHistorial(est.after, CONV_TANDA, 60);
  if (!j) {
    const e = meta.ultimoError();
    est = { ...est, error: e || 'Facebook no entregó las conversaciones', ts: Date.now() };
    await store.set(ESTADO, est, 0);
    return est;
  }
  const idx = await contactos();
  const nuevosPerfiles = [];
  for (const c of j.data || []) {
    if (Date.now() - inicio > PRESUPUESTO_MS) { // sin tiempo: se deja esta conversacion para la tanda siguiente
      est.pendiente = true; break;
    }
    const part = ((c.participants && c.participants.data) || []).find((x) => String(x.id) !== yo);
    if (!part) continue;
    const psid = String(part.id);
    // 1) nombre (la foto se pide aparte, con los permisos de perfil)
    const kp = `perfil:${psid}`, pf = await store.get(kp).catch(() => null);
    if (!pf || !pf.nombre) { await store.set(kp, { nombre: part.name || '', foto: (pf && pf.foto) || '', ts: new Date().toISOString(), fallo: false }, 30 * 86400); }
    if (!pf || !pf.foto) nuevosPerfiles.push(psid);
    // 2) mensajes de Meta (los mas nuevos primero); se sigue hacia atras mientras haya mas
    let msgs = (c.messages && c.messages.data) || [];
    let pag = c.messages && c.messages.paging;
    for (let i = 0; i < MAX_PAGS_MSG && pag && pag.next && pag.cursors && pag.cursors.after && Date.now() - inicio < PRESUPUESTO_MS; i++) {
      const mas = await meta.mensajesDeConversacion(c.id, pag.cursors.after, 100);
      if (!mas) break;
      msgs = msgs.concat(mas.data || []); pag = mas.paging;
    }
    // 3) solo lo MAS VIEJO que lo que la app ya guardo de esta persona (asi nunca se duplica)
    const ya = await store.listaPor('log:mensajes', 'psid', psid, 1000).catch(() => []);
    const primero = ya.length ? ya.map((x) => x.ts).sort()[0] : '';
    const filas = msgs.map((m) => aFila(m, psid, yo)).filter(Boolean).filter((f) => !primero || f.ts < primero).sort((a, b) => (a.ts < b.ts ? -1 : 1));
    for (const f of filas) await store.push('log:mensajes', f);
    est.mensajes += filas.length;
    // 4) indice de contactos (para que salgan en la lista aunque su chat sea viejo)
    const ult = msgs.map((m) => ({ ts: iso(m.created_time), m })).filter((x) => x.ts).sort((a, b) => (a.ts < b.ts ? 1 : -1))[0];
    const fu = ult ? aFila(ult.m, psid, yo) : null;
    const prev = idx[psid] || {};
    const tl = [...new Set([...(prev.tl || []), ...celularesDe(msgs, yo)])].slice(0, 6);
    idx[psid] = { tl, nm: part.name || (pf && pf.nombre) || prev.nm || '', f: prev.f || (pf && pf.foto ? 1 : 0), t: String((fu && fu.texto) || prev.t || '').slice(0, 90), r: (fu && fu.rol) || prev.r || 'cliente', ts: (ult && ult.ts) || iso(c.updated_time) || prev.ts || '', n: (prev.n || 0) + filas.length };
    est.conversaciones += 1;
  }
  // Se guardan los contactos mas recientes (tope para no hacer pesada la lista)
  const orden = Object.entries(idx).sort((a, b) => (a[1].ts < b[1].ts ? 1 : -1)).slice(0, MAX_CONTACTOS);
  await store.set(CONTACTOS, Object.fromEntries(orden), 0);
  est.contactos = orden.length;
  const sig = j.paging && j.paging.next && j.paging.cursors && j.paging.cursors.after;
  if (!est.pendiente) { est.after = sig || ''; est.fin = !sig; }
  delete est.pendiente;
  est.error = ''; est.ts = Date.now(); est.ver = VER;
  await store.set(ESTADO, est, 0);
  // 5) fotos de perfil de los que faltan (pocas por tanda: cada una es una consulta a Facebook)
  try {
    await traerFotos(nuevosPerfiles.slice(0, FOTOS_TANDA), inicio);
  } catch { /* la foto se reintenta en la siguiente tanda o al abrir el chat */ }
  // Se anota en el indice quien ya tiene foto y nombre (la lista del panel los usa sin consultar uno por uno)
  try {
    const idx2 = await contactos(); let cambio = false;
    for (const psid of nuevosPerfiles) { const pf2 = await store.get(`perfil:${psid}`).catch(() => null); if (pf2 && idx2[psid]) { if (pf2.foto && !pf2.fotoMala && !idx2[psid].f) { idx2[psid].f = 1; cambio = true; } if (pf2.nombre && idx2[psid].nm !== pf2.nombre) { idx2[psid].nm = pf2.nombre; cambio = true; } } }
    if (cambio) await store.set(CONTACTOS, idx2, 0);
  } catch { /* no es grave */ }
  return est;
}

// Para la lista del panel: contactos que NO aparecen entre los mensajes recientes (su chat es viejo)
async function sinMensajesRecientes(psidsConMensaje) {
  const idx = await contactos();
  const vistos = new Set(psidsConMensaje);
  return Object.entries(idx).filter(([p]) => !vistos.has(p)).map(([psid, c]) => ({ psid, rol: c.r || 'cliente', texto: c.t || '', ts: c.ts, _hist: 1, _nm: c.nm || '', _f: c.f ? 1 : 0 }));
}

module.exports = { paso, estadoCompleto, leer, contactos, sinMensajesRecientes, aFila };
