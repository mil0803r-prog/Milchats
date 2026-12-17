// Estado de cada pedido (nuevo, confirmado, en camino, entregado, cancelado, con problema).
// El bot lo reconoce solo cuando el cliente lo cuenta en el chat ("ya me llego", "quiero cancelar", "llego danado"...)
// si el interruptor esta encendido en Comentarios IA; tambien se puede cambiar a mano en la pestana Pedidos.
const store = require('./store');

const ESTADOS = {
  nuevo: { nombre: 'Nuevo', color: '#2563eb' },
  confirmado: { nombre: 'Confirmado', color: '#7c3aed' },
  en_camino: { nombre: 'En camino', color: '#d97706' },
  entregado: { nombre: 'Entregado', color: '#16a34a' },
  cancelado: { nombre: 'Cancelado', color: '#6b7280' },
  problema: { nombre: 'Con problema', color: '#dc2626' },
};
const sin = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Lo que dice el cliente -> estado. El orden importa: primero lo negativo ("no me ha llegado" no es "entregado").
const REGLAS = [
  ['problema', /\b(no (me )?(ha )?llega(do|ron)?|no (me )?(ha )?llego|aun no (me )?(ha )?llega|sigue sin llegar|nunca (me )?llego|(me )?llego (danad|roto|rota|incompleto|incompleta|equivocad|malo|mala|abierto|abierta|vencid)|danad[oa]|roto|rota|incompleto|incompleta|no era lo que (pedi|compre)|me enviaron (otro|otra|mal|equivocad)|quiero (devolver|una devolucion|que me devuelvan)|devolucion|reclamo|estafa|no funciona|defectuos[oa])\b/],
  ['cancelado', /\b(cancel(ar|e|a|en|ame|alo|ala|ado|acion)|anul(ar|e|a|alo|ala)|ya no (lo|la) quiero|ya no quiero (el|la|mi) (pedido|compra|producto|set)|no (lo|la) quiero (ya|mas)|me arrepenti|desisto)\b/],
  ['entregado', /\b((ya )?(me )?llego( mi| el| la)?( pedido| paquete| producto| set| encomienda)?|ya (lo|la|los) (recibi|tengo|tenemos)|(lo|la) recibi|recibi (mi|el|la) (pedido|paquete|producto|set|encomienda)|ya (me )?(lo |la )?entregaron|ya esta conmigo|me lo entregaron|llegaron? (bien|perfecto|todo bien))\b/],
  ['en_camino', /\b(ya (lo|la) (enviaron|despacharon|mandaron)|ya salio (mi|el|la)|me (dieron|enviaron|pasaron) (la|el) (guia|numero de guia|rastreo|tracking)|(mi|el) (pedido|paquete) (va|esta) en camino|ya va en camino|en camino)\b/],
  ['confirmado', /\b(confirmo (mi |el )?(pedido|compra|orden)?|pedido confirmado|si confirmo|confirmado|todo correcto|esta correcto|esta bien (asi|los datos)|los datos (estan|son) correctos)\b/],
];

function reconocerTexto(texto) {
  const t = sin(texto).replace(/[¿?¡!.,;:]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 400) return null;
  for (const [estado, re] of REGLAS) {
    if (estado === 'entregado') { // "no me llego" ya lo atrapo problema; aqui por si acaso
      const m = re.exec(t); if (!m) continue;
      const antes = t.slice(Math.max(0, m.index - 12), m.index);
      if (/\b(no|aun no|todavia no|nunca)\s*(me\s*)?(ha\s*)?$/.test(antes)) continue;
      return estado;
    }
    if (re.test(t)) return estado;
  }
  return null;
}

const clave = (psid, ts) => `pest:${psid}:${ts}`;
const claveUlt = (psid) => `ped:ult:${psid}`;

async function nuevoPedido(psid, ts) { if (psid && ts) await store.set(claveUlt(psid), ts, 365 * 86400); }

async function poner(psid, ts, estado, por, frase) {
  if (!ESTADOS[estado]) throw new Error('Estado no valido');
  await store.set(clave(psid, ts), { estado, por: por || 'manual', frase: String(frase || '').slice(0, 120), ts: new Date().toISOString() }, 365 * 86400);
}

// Mira lo que dijo el cliente y, si tiene un pedido, actualiza su estado. Devuelve { estado, antes } o null.
async function reconocer(psid, texto) {
  const est = reconocerTexto(texto);
  if (!est || !psid) return null;
  const ult = await store.get(claveUlt(psid));
  if (!ult) return null; // sin pedido no hay nada que actualizar
  const actual = await store.get(clave(psid, ult));
  const antes = (actual && actual.estado) || 'nuevo';
  if (antes === est) return null;
  await poner(psid, ult, est, 'chat', texto);
  return { estado: est, antes, ts: ult };
}

// { 'psid|ts': { estado, por } } para la lista de pedidos del panel.
async function mapa(pedidos) {
  const l = (pedidos || []).filter((p) => p && p.psid && p.ts);
  const v = await store.getMany(l.map((p) => clave(p.psid, p.ts)));
  const out = {};
  l.forEach((p, i) => { out[`${p.psid}|${p.ts}`] = v[i] && v[i].estado ? { estado: v[i].estado, por: v[i].por || 'manual' } : { estado: 'nuevo', por: '' }; });
  return out;
}

// Chats anteriores: por cada cliente con pedido, lee lo que escribio DESPUES del pedido (en orden) y deja el ultimo estado reconocido.
async function recorrer(mensajes, pedidos) {
  const ult = {};
  for (const p of pedidos || []) if (p && p.psid && p.ts && (!ult[p.psid] || +new Date(p.ts) > +new Date(ult[p.psid].ts))) ult[p.psid] = p;
  let cambios = 0;
  for (const psid of Object.keys(ult)) {
    const p = ult[psid];
    await nuevoPedido(psid, p.ts);
    const l = (mensajes || []).filter((m) => m && m.psid === psid && m.rol === 'cliente' && +new Date(m.ts) > +new Date(p.ts)).sort((a, b) => +new Date(a.ts) - +new Date(b.ts));
    let final = null, frase = '';
    for (const m of l) { const e = reconocerTexto(m.texto); if (e) { final = e; frase = m.texto; } }
    if (!final) continue;
    const actual = await store.get(clave(psid, p.ts));
    if ((actual && actual.estado) === final || (!actual && final === 'nuevo')) continue;
    await poner(psid, p.ts, final, 'chat', frase); cambios++;
  }
  return { revisados: Object.keys(ult).length, cambios };
}

module.exports = { recorrer, ESTADOS, reconocerTexto, nuevoPedido, poner, reconocer, mapa };
