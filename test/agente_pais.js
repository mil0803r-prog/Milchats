// El agente que reconoce el pais NO debe pedir ciudad/departamento cuando el pais ya quedo claro: el flujo sigue (WhatsApp).
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
process.env.BOT_SIN_ESPERA = '1';
// La IA (mal configurada) contesta pidiendo la ciudad del departamento
global.fetch = async (u, o) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"listo":false,"accion":"responder","mensaje":"¡Gracias! ¿Qué ciudad del Cauca?","ubicacion":{"pais":"colombia","ciudad":"","departamento":"Cauca"}}' } }], usage: {} }), text: async () => '' });
const comentarios = require('../lib/comentarios'), flujos = require('../lib/flujos'), sim = require('../lib/simulacion');
const wa = { id: 'n3', tipo: 'whatsapp', texto: 'Escribenos', boton: 'Hablar por WhatsApp', numero: '573332669073', texto_wa: 'Hola' };
async function montar(instr) {
  await flujos.guardarSeguro({ carpetas: [], flujos: [{ id: 'col', nombre: 'Colombia', activo: true, nodos: [
    { id: 'n1', tipo: 'inicio', modo: 'tablero', tablero: 'colombia', canal: 'mensajes' }, { id: 'n2', tipo: 'ia', instrucciones: instr }, wa],
    enlaces: [{ de: 'n1', puerto: '', a: 'n2' }, { de: 'n2', puerto: '', a: 'n3' }] }] }, 't');
}
(async () => {
  await comentarios.guardar({ venta: { activa: true, bienvenida: 'Hola ¿de dónde eres?', bienvenida_activa: true, espera_seg: 0, segunda_ia: false, seguir_tableros: true, tableros_off: [] } }, 't');
  // 1) instrucciones viejas: "validar ciudad, departamento y pais" -> con el pais claro NO pregunta la ciudad y sigue al WhatsApp
  await montar('Objetivo: validar la ciudad, el departamento y el país del cliente.');
  await sim.correr({ usuario: 'ap1', texto: 'precio', reiniciar: true });
  let r = await sim.correr({ usuario: 'ap1', texto: 'de cauca' });
  assert(!r.salida.some((x) => /Qué ciudad/i.test(x.texto || '')), 'no pide la ciudad: ' + JSON.stringify(r.salida));
  assert(r.salida.some((x) => x.tipo === 'boton'), 'sigue al WhatsApp: ' + JSON.stringify(r.salida));
  // 2) si las instrucciones piden expresamente la DIRECCION del pedido, si puede pedir la ciudad
  await montar('Pide la direccion completa de entrega del pedido: ciudad, barrio y calle.');
  await sim.correr({ usuario: 'ap2', texto: 'precio', reiniciar: true });
  r = await sim.correr({ usuario: 'ap2', texto: 'de cauca' });
  assert(r.salida.some((x) => /Qué ciudad/i.test(x.texto || '')), 'con instrucciones de direccion si pregunta: ' + JSON.stringify(r.salida));
  console.log('agente_pais OK');
})().catch((e) => { console.error(e); process.exit(1); });
