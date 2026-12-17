// La IA a veces mete un pedazo de JSON dentro del mensaje: eso JAMAS le llega al cliente. Y al ubicar al cliente solo se pide el pais.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
let cuerpo = '', respuesta = '';
global.fetch = async (u, o) => { cuerpo = String(o && o.body); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: respuesta } }], usage: {} }), text: async () => '{}' }; };
const ai = require('../lib/ai');
(async () => {
  assert.strictEqual(ai.limpiarMensaje('motivo":"No tengo información del precio del producto para compartir."'), '');
  assert.strictEqual(ai.limpiarMensaje('{"listo":false,"mensaje":"Hola 😊 ¿de qué país eres?"}'), 'Hola 😊 ¿de qué país eres?');
  assert.strictEqual(ai.limpiarMensaje('¡Perfecto! Sí enviamos a Colombia 🇨🇴'), '¡Perfecto! Sí enviamos a Colombia 🇨🇴');
  assert.strictEqual(ai.limpiarMensaje('El motivo es que enviamos hoy: mismo día'), 'El motivo es que enviamos hoy: mismo día', 'texto normal intacto');
  // el agente de un flujo no manda el pedazo de JSON
  respuesta = '{"listo":false,"accion":"humano","mensaje":"motivo\\":\\"No tengo precio\\"","motivo":"sin precio"}';
  const r = await ai.agente({ historial: [], texto: 'de cali', instrucciones: 'Da el precio', psid: 'X1' });
  assert.strictEqual(r.mensaje, '', 'no sale basura al cliente: ' + JSON.stringify(r));
  assert(/SOLO el PAIS|SOLO de que PAIS/i.test(cuerpo) && /NO le pidas ciudad ni departamento/.test(cuerpo), 'el agente solo pide el pais');
  // el agente que reconoce el pais tampoco pide ciudad
  respuesta = '{"ubicacion":null,"accion":"responder","mensaje":"¿De qué país eres?"}';
  await ai.segunda({ historial: [], texto: 'hola', psid: 'X2' });
  assert(/SOLO de que PAIS es \(no pidas ciudad ni departamento\)/.test(cuerpo), 'la segunda respuesta pide solo el pais');
  console.log('ia_limpia OK');
})().catch((e) => { console.error(e); process.exit(1); });
