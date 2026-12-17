// "Mejorar con IA" en un paso Mensaje: reescribe el texto que lee el cliente (no instrucciones) y conserva datos y {variables}.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
let enviado = '', respuesta = '{"texto":"¡Hola {nombre}! 😊 Sí enviamos a Colombia con pago contra entrega."}';
global.fetch = async (u, o) => { enviado = String(o && o.body); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: respuesta } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), text: async () => '{}' }; };
const ai = require('../lib/ai');
(async () => {
  const t = await ai.mejorarMensaje('hola {nombre} si enviamos colombia contraentrega', { pais: 'Colombia', max: 800 });
  assert(/Colombia/.test(t) && /\{nombre\}/.test(t), 'devuelve el mensaje mejorado');
  assert(/NO escribas instrucciones/.test(enviado) && /TAL CUAL/.test(enviado) && /Colombia/.test(enviado), 'se le pide un mensaje para el cliente, no instrucciones');
  await assert.rejects(ai.mejorarMensaje('   '), /Escribe primero/);
  respuesta = '{"texto":"' + 'x'.repeat(2000) + '"}';
  assert((await ai.mejorarMensaje('hola', { max: 800 })).length <= 800, 'respeta el maximo');
  console.log('mejorar_mensaje OK');
})().catch((e) => { console.error(e); process.exit(1); });
