// Cuando el bot pasa un chat a una persona, el cliente solo lee el mensaje del PANEL, nunca lo que invente la IA.
const assert = require('assert');
process.env.OPENAI_API_KEY = 'sk-test'; process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x'; process.env.BOT_GUION = '1';
const meta = require('../lib/meta'), comentarios = require('../lib/comentarios');
const salio = [];
meta.enviarMensaje = async (id, t) => { salio.push(t); return {}; };
meta.perfil = async () => ({ nombre: 'Ana Perez', foto: '' });
let respuesta = '';
global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: respuesta } }], usage: {} }), text: async () => respuesta });
const bot = require('../lib/bot');
const msg = (id, mid, t) => ({ object: 'page', entry: [{ messaging: [{ sender: { id }, recipient: { id: 'PAGE' }, message: { mid, text: t } }] }] });
const INVENTO = 'No contamos con información de cobertura ni precio para Colombia. Te paso con una persona para que te ayude con tu consulta 😊';
(async () => {
  // configuracion: por defecto trae un mensaje; se puede cambiar; vacio = no manda nada
  let cfg = await comentarios.leer(); assert(/asesora/.test(cfg.venta.humano_mensaje), 'trae un mensaje por defecto');
  cfg.venta.humano_mensaje = 'Un asesor te escribe en unos minutos 🙌'; await comentarios.guardar(cfg, 't');
  assert.strictEqual((await comentarios.leer()).venta.humano_mensaje, 'Un asesor te escribe en unos minutos 🙌');
  // la IA decide pasar a una persona y escribe su propio texto: al cliente le llega el del panel
  respuesta = JSON.stringify({ accion: 'humano', mensaje: INVENTO, motivo: 'sin datos', ubicacion: null });
  await bot.procesar(msg('H1', 'h1', 'vivo en Cali, cuanto cuesta?'));
  assert.deepStrictEqual(salio, ['Un asesor te escribe en unos minutos 🙌'], 'sale el mensaje del panel, no el de la IA');
  assert(!salio.join('').includes('No contamos'), 'el texto inventado por la IA no sale');
  // vacio: no dice nada (pero igual se pausa para que lo atiendas)
  salio.length = 0; cfg = await comentarios.leer(); cfg.venta.humano_mensaje = ''; await comentarios.guardar(cfg, 't');
  assert.strictEqual((await comentarios.leer()).venta.humano_mensaje, '', 'vacio se respeta');
  await bot.procesar(msg('H2', 'h2', 'vivo en Cali, cuanto cuesta?'));
  assert.deepStrictEqual(salio, [], 'sin mensaje configurado, no dice nada'); assert(await require('../lib/pausa').pausada('H2'), 'queda pausado para que lo atiendas');
  // la zona: la IA entiende Colombia pero «no tiene datos» y pide pasar a una persona (con «Pasar a una persona si la IA no tiene datos» encendido)
  const store = require('../lib/store'), ai = require('../lib/ai'); let llamoZona = 0;
  ai.segunda = async () => { llamoZona++; return { ubicacion: { pais: 'Colombia', ciudad: 'Cali', departamento: 'Valle del Cauca' }, accion: 'humano', mensaje: INVENTO, motivo: 'sin cobertura' }; };
  salio.length = 0; cfg = await comentarios.leer(); cfg.venta.humano_falta = true; cfg.venta.segunda_ia = true; cfg.venta.humano_mensaje = 'Un asesor te escribe en unos minutos 🙌'; await comentarios.guardar(cfg, 't');
  await store.set('bv:H3', 1, 3600); // ya se le dio la bienvenida: ahora el agente de zona analiza lo que escribe
  await bot.procesar(msg('H3', 'h3', 'vivo por Zzzlandia'));
  assert.strictEqual(llamoZona, 1, 'la prueba pasa por el agente de zona');
  assert.deepStrictEqual(salio, ['Un asesor te escribe en unos minutos 🙌'], 'zona: solo sale el del panel, no el de la IA: ' + JSON.stringify(salio));
  console.log('humano_mensaje OK');
})().catch((e) => { console.error(e); process.exit(1); });
