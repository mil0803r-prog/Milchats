// Interruptor de emergencia: cuando Facebook dice "Application request limit reached" (#4 y parecidos),
// la app deja de pedir cosas NO urgentes (fotos y nombres) para no seguir gastando el cupo por hora.
// Las respuestas del bot a los clientes no se bloquean.
const store = require('./store');

const CODIGOS = new Set([4, 17, 32, 613, 80000, 80001, 80002, 80003, 80004, 80005, 80006, 80008, 80009, 80014]);
const esLimite = (c) => CODIGOS.has(Number(c));
const KEY = 'meta:limite';
let mem = { hasta: 0, revisado: 0 };

// ¿Hay que frenar las consultas no urgentes? (sin tocar la base mas de una vez cada 20 s)
async function activo() {
  if (Date.now() < mem.hasta) return true;
  if (Date.now() - mem.revisado < 20000) return false;
  mem.revisado = Date.now();
  try { const v = await store.get(KEY); if (v && v.hasta > Date.now()) { mem.hasta = v.hasta; return true; } } catch { /* sin base: se sigue */ }
  return false;
}
async function marcar(codigo, msg, minutos = 20) {
  const hasta = Date.now() + minutos * 60000;
  mem.hasta = hasta;
  try { await store.set(KEY, { hasta, codigo: Number(codigo) || 0, msg: String(msg || '').slice(0, 200), ts: new Date().toISOString() }, minutos * 60 + 60); } catch { /* no pasa nada */ }
}
async function estado() { const v = await store.get(KEY); return v && v.hasta > Date.now() ? v : null; }
const reiniciar = () => { mem = { hasta: 0, revisado: 0 }; };
// Quita la pausa por limite (la de memoria y la guardada) para volver a intentar ahora
async function liberar() { reiniciar(); try { await store.borrar(KEY); } catch { /* sin base: nada que borrar */ } }

module.exports = { esLimite, activo, marcar, estado, reiniciar, liberar };
