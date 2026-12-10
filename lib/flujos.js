// Flujos: "si el cliente menciona esta palabra, responde esto". Se editan en el panel (seccion Flujos).
const store = require('./store');

const CLAVE = 'config:flujos';
const MAX_FLUJOS = 60, MAX_PALABRAS = 30, MAX_TEXTO = 1900;

function norm(t) {
  return ' ' + String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ$]+/g, ' ').trim() + ' ';
}

async function listar() {
  const v = await store.get(CLAVE);
  return Array.isArray(v && v.flujos) ? v.flujos : [];
}

// Valida y limpia lo que llega del panel. Lanza Error con un mensaje claro.
function limpiar(arr) {
  if (!Array.isArray(arr)) throw new Error('Formato invalido');
  if (arr.length > MAX_FLUJOS) throw new Error(`Maximo ${MAX_FLUJOS} flujos`);
  return arr.map((f, i) => {
    const nombre = String(f.nombre || '').trim().slice(0, 80) || `Flujo ${i + 1}`;
    const palabras = [...new Set(String(Array.isArray(f.palabras) ? f.palabras.join(',') : f.palabras || '')
      .split(/[,\n]/).map((p) => p.trim()).filter(Boolean))].slice(0, MAX_PALABRAS);
    const canal = ['mensajes', 'comentarios', 'ambos'].includes(f.canal) ? f.canal : 'ambos';
    const respuesta = String(f.respuesta || '').replace(/\r\n/g, '\n').trim();
    const privado = String(f.privado || '').replace(/\r\n/g, '\n').trim();
    if (!palabras.length) throw new Error(`"${nombre}": escribe al menos una palabra clave`);
    if (!respuesta) throw new Error(`"${nombre}": escribe que debe responder el bot`);
    for (const parte of respuesta.split(/\n\s*---\s*\n/)) if (parte.length > MAX_TEXTO) throw new Error(`"${nombre}": un mensaje supera ${MAX_TEXTO} caracteres (separa con --- en lineas aparte)`);
    if (privado.length > MAX_TEXTO) throw new Error(`"${nombre}": el mensaje privado es muy largo`);
    return { id: String(f.id || '').slice(0, 40) || Math.random().toString(36).slice(2, 10), nombre, palabras, canal, respuesta, privado, activo: f.activo !== false };
  });
}

async function guardar(arr, por) {
  const flujos = limpiar(arr);
  await store.set(CLAVE, { flujos, por, ts: new Date().toISOString() }, 0);
  return flujos;
}

// Primer flujo activo (en el orden del panel) cuya palabra aparece en el texto.
async function buscar(texto, canal) {
  const t = norm(texto);
  for (const f of await listar()) {
    if (f.activo === false) continue;
    if (f.canal !== 'ambos' && f.canal !== canal) continue;
    if (f.palabras.some((p) => { const n = norm(p).trim(); return n && t.includes(' ' + n + ' '); })) return f;
  }
  return null;
}

// "---" en una linea sola separa mensajes distintos.
function partes(texto) { return String(texto || '').split(/\n\s*---\s*\n/).map((x) => x.trim()).filter(Boolean); }

function rellenar(texto, { nombre }) {
  const primero = String(nombre || '').trim().split(/\s+/)[0] || '';
  return String(texto).replace(/\{nombre\}/gi, primero).replace(/ +([,.!?¡¿])/g, '$1').replace(/ {2,}/g, ' ').replace(/¡\s*,/g, '¡').trim();
}

module.exports = { listar, guardar, limpiar, buscar, partes, rellenar };
