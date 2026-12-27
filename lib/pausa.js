// Interruptor del bot en UN chat: encendido = el bot responde; apagado = silencio total hasta que TU lo enciendas.
// No hay plazos: ninguna pausa se vence sola. Se apaga cuando tu lo apagas, cuando tu le escribes al cliente
// (desde el panel o desde Facebook) o cuando el bot pasa el chat a una persona; y se enciende solo con el interruptor.
const store = require('./store');

const clave = (psid) => `humano:${psid}`;

// Los chats apagados antes de esta version traian un plazo de 24 h: al leerlos se vuelven permanentes.
async function pausada(psid) {
  const v = await store.get(clave(psid));
  if (!v) return false;
  if (v !== 'manual') await store.set(clave(psid), 'manual', 0);
  return true;
}
async function pausar(psid) { await store.set(clave(psid), 'manual', 0); }
async function reanudar(psid) { await store.borrar(clave(psid)); }

module.exports = { pausada, pausar, reanudar };
