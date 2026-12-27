// Pausa del bot en UN chat. Dos tipos, y la diferencia importa:
//  - «manual»: la apagaste tu con el interruptor del chat. NO se vence nunca: sigue apagado hasta que lo enciendas.
//  - «auto»: se puso sola (una persona escribio, o el bot paso el chat a una persona). Se reactiva sola a las 24 h.
// Una pausa automatica jamas pisa una manual (antes, escribirle al cliente desde el panel convertia el «apagado»
// en una pausa de 24 h y el bot volvia a responder solo).
const store = require('./store');

const AUTO_SEG = 24 * 3600;
const clave = (psid) => `humano:${psid}`;

async function estado(psid) { const v = await store.get(clave(psid)); return v ? (v === 'manual' ? 'manual' : 'auto') : ''; }
async function pausada(psid) { return !!(await store.get(clave(psid))); }
async function pausarAuto(psid) { if ((await store.get(clave(psid))) === 'manual') return; await store.set(clave(psid), 1, AUTO_SEG); }
async function pausarManual(psid) { await store.set(clave(psid), 'manual', 0); }
async function reanudar(psid) { await store.borrar(clave(psid)); }

module.exports = { estado, pausada, pausarAuto, pausarManual, reanudar, AUTO_SEG };
