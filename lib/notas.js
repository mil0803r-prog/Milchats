// Notas dentro del chat. Se guardan como una fila mas del historial (rol 'nota'), pero NO son un mensaje:
// nunca salen al cliente ni cuentan como "respuesta". Hay dos clases:
//   - del sistema (fondo amarillo): avisan que algo fallo para que la persona sepa que hacer ("No se pudo enviar", ...)
//   - del equipo: apuntes internos que escribe una persona en la pestaña «Nota» del chat
// El texto de las del sistema va como "titulo||explicacion||detalle" (mismo formato que usan los errores del panel).
const store = require('./store');
const ahora = () => new Date().toISOString();

async function poner(psid, { titulo, texto, motivo, por }) {
  if (!psid) return false;
  const cuerpo = [titulo, texto, motivo].filter(Boolean).map((x) => String(x).replace(/\|\|/g, '|')).join('||').slice(0, 1400);
  if (!cuerpo) return false;
  await store.push('log:mensajes', { psid: String(psid).slice(0, 60), rol: 'nota', texto: cuerpo, por: por || 'Sistema', ts: ahora() }).catch((e) => console.error('nota', e.message));
  return true;
}

// Un fallo de envio explicado en claro (reusa las reglas de lib/errores.js), una sola vez por tipo de fallo cada 10 minutos por chat
// Solo en el chat de WhatsApp (los de Messenger no llevan notas)
async function falloEnvio(psid, queIntento, mensajeError) {
  if (!String(psid).startsWith('wa:')) return false;
  const e = String(mensajeError || '').length ? { titulo: String(mensajeError).slice(0, 400), solucion: '', detalle: '' } : require('./errores').explicar(mensajeError);
  const clave = `nota:${psid}:${String(e.titulo).slice(0, 40)}`;
  if (!(await store.primeraVez(clave, 600).catch(() => true))) return false;
  return poner(psid, { titulo: `🔴 ${queIntento}`, texto: `Motivo: ${e.titulo}` });
}

// Aviso interno de la zona del cliente (se reconocio el pais / no se reconocio). Solo lo ve el equipo, nunca el cliente.
// Una sola vez por tipo de aviso cada 10 minutos por chat, y nunca durante la prueba del panel.
async function zona(psid, titulo, texto) {
  if (!psid || require('./simulacion').activo()) return false;
  if (!(await store.primeraVez(`notazona:${psid}:${String(titulo).slice(0, 30)}`, 600).catch(() => true))) return false;
  return poner(psid, { titulo, texto });
}

module.exports = { poner, falloEnvio, zona };
