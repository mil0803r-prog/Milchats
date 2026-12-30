// Notas internas (amarillas, solo las ve el equipo) cuando el agente reconoce o NO reconoce el pais del cliente.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
const store = require('../lib/store');
const meta = require('../lib/meta');
const cfg = require('../lib/comentarios');
const enviados = [];
meta.enviarMensaje = async (id, t) => enviados.push(t);
meta.enviarAdjunto = async () => ({});
meta.perfil = async () => ({ nombre: 'Luis', foto: '' });
meta.escribiendo = () => Promise.resolve();
let respIA = '{"ubicacion":null,"accion":"humano","mensaje":"","motivo":"no se entiende el lugar"}';
global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: respIA } }], usage: {} }), text: async () => '' });
const bot = require('../lib/bot');
const m = (id, mid, texto) => ({ object: 'page', entry: [{ messaging: [{ sender: { id }, recipient: { id: 'PAGE' }, message: { mid, text: texto } }] }] });
const notas = async (psid) => (await store.lista('log:mensajes')).filter((x) => x.psid === psid && x.rol === 'nota');

(async () => {
  await cfg.guardar({ venta: { bienvenida: 'Hola 👋 ¿Desde dónde nos escribes?', segunda_ia: true } }, 't');
  // 1) lugar que no se reconoce: nota amarilla para el equipo y nada raro para el cliente
  await bot.procesar(m('Z1', 'a1', 'hola'));
  await bot.procesar(m('Z1', 'a2', 'xkqzwv'));
  const n1 = await notas('Z1');
  assert(n1.some((x) => x.texto.includes('no reconoció')), 'nota de no reconocido: ' + JSON.stringify(n1));
  assert(n1.every((x) => x.por === 'Sistema'));
  assert(!enviados.some((t) => String(t).includes('no reconoció')), 'la nota jamas sale al cliente');
  // 2) lugar reconocido: nota de confirmacion
  await bot.procesar(m('Z2', 'b1', 'hola'));
  await bot.procesar(m('Z2', 'b2', 'Chinandega'));
  const n2 = await notas('Z2');
  assert(n2.some((x) => x.texto.includes('reconoció el país')), 'nota de reconocido: ' + JSON.stringify(n2));
  assert(!n2.some((x) => x.texto.includes('no reconoció')));
  console.log('notas_zona OK');
})().catch((e) => { console.error(e); process.exit(1); });
