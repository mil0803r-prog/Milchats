// Almacenamiento de mensajes: respuestas rapidas con fotos, como las de WhatsApp Business.
// En el chat de Messenger se llaman escribiendo "/" (lista), "/3" (por numero) o "/precio" (por atajo).
const store = require('./store');
const storage = require('./storage');

const CLAVE = 'config:respuestas';
const MAX_ITEMS = 60, MAX_FOTOS = 5, MAX_TEXTO = 1900, MAX_TITULO = 60, MAX_ATAJO = 20;

const sinTilde = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '');
const idNuevo = () => Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 7);

function limpiar(items) {
  const lista = Array.isArray(items) ? items : [];
  if (lista.length > MAX_ITEMS) throw new Error(`Máximo ${MAX_ITEMS} mensajes guardados`);
  const usados = new Set(), ids = new Set(), out = [];
  lista.forEach((x, i) => {
    x = x && typeof x === 'object' ? x : {};
    const texto = String(x.texto == null ? '' : x.texto).replace(/\r\n/g, '\n').trim();
    if (texto.length > MAX_TEXTO) throw new Error(`El mensaje ${i + 1} supera ${MAX_TEXTO} caracteres`);
    const fotos = (Array.isArray(x.fotos) ? x.fotos : []).map(String).filter((u) => storage.esPropia(u)).slice(0, MAX_FOTOS);
    if (!texto && !fotos.length) return; // un mensaje vacio no se guarda
    const atajo = sinTilde(x.atajo).toLowerCase().replace(/^[\/#]+/, '').replace(/[^a-z0-9_-]/g, '').slice(0, MAX_ATAJO);
    if (/^\d+$/.test(atajo)) throw new Error(`El atajo «${atajo}» no puede ser solo un número: los números ya se usan según el orden`);
    if (atajo && usados.has(atajo)) throw new Error(`El atajo «${atajo}» está repetido`);
    if (atajo) usados.add(atajo);
    let id = /^[a-z0-9]{4,20}$/.test(String(x.id || '')) && !ids.has(x.id) ? String(x.id) : idNuevo();
    ids.add(id);
    const titulo = String(x.titulo || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TITULO) || (texto ? texto.slice(0, 40) : 'Fotos');
    out.push({ id, titulo, atajo, texto, fotos });
  });
  return out;
}

async function leer() {
  const c = (await store.get(CLAVE)) || {};
  return { items: Array.isArray(c.items) ? c.items : [], actualizado: c.actualizado || '', por: c.por || '' };
}
async function guardar(items, quien) {
  const limpio = limpiar(items);
  const c = { items: limpio, actualizado: new Date().toISOString(), por: String(quien || '').slice(0, 60) };
  await store.set(CLAVE, c, 0);
  return c;
}

module.exports = { leer, guardar, limpiar, MAX_ITEMS, MAX_FOTOS, MAX_TEXTO };
