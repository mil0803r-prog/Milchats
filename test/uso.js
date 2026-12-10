// Consumo por proveedor: llamadas, tokens y errores.
const assert = require('assert');
process.env.OPENAI_API_KEY = 'ok-test-1234';
process.env.AI_PROVIDERS = 'openai';
let falla = false;
global.fetch = async () => falla
  ? { ok: false, status: 429, json: async () => ({ error: { message: 'sin saldo' } }) }
  : { ok: true, json: async () => ({ choices: [{ message: { content: '{"accion":"responder","mensaje":"hola"}' } }], usage: { prompt_tokens: 120, completion_tokens: 30 } }) };
const ai = require('../lib/ai');

(async () => {
  await ai.pensar({ canal: 'messenger', historial: [], texto: 'hola' });
  await ai.pensar({ canal: 'messenger', historial: [], texto: 'precio' });
  let e = await ai.estado();
  let u = e.proveedores.openai.uso;
  assert.equal(u.llamadas, 2); assert.equal(u.entrada, 240); assert.equal(u.salida, 60);
  assert.equal(u.mes.llamadas, 2); assert.equal(u.errores, 0);
  assert(e.proveedores.openai.saldoUrl.includes('platform.openai.com'));
  falla = true;
  await assert.rejects(ai.pensar({ canal: 'messenger', historial: [], texto: 'x' }));
  u = (await ai.estado()).proveedores.openai.uso;
  assert.equal(u.errores, 1); assert(u.ultimoError.msg.includes('sin saldo')); assert.equal(u.llamadas, 2);
  console.log('OK uso');
})().catch((e) => { console.error(e); process.exit(1); });
