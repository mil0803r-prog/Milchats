const assert = require('assert');
process.env.DEEPSEEK_API_KEY = 'dk-1234abcd';
process.env.ANTHROPIC_API_KEY = 'ak-9999wxyz';
process.env.OPENAI_API_KEY = 'ok-5555qqqq';
const llamadas = [];
let modo = 'deepseek_falla';
global.fetch = async (url, opts) => {
  const u = String(url); const body = JSON.parse(opts.body); llamadas.push({ u, body, h: opts.headers });
  const oa = (t) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: t } }] }) });
  if (u.includes('deepseek')) return modo === 'deepseek_falla' ? { ok: false, status: 500, json: async () => ({ error: { message: 'boom' } }) } : oa('{"accion":"responder","mensaje":"hola desde deepseek"}');
  if (u.includes('openai.com')) return oa('{"accion":"responder","mensaje":"hola desde openai"}');
  if (u.includes('anthropic')) return { ok: true, status: 200, json: async () => ({ content: [{ text: '{"accion":"responder","mensaje":"hola desde claude"}' }] }) };
  if (u.includes('chatea.example')) return oa('{"accion":"responder","mensaje":"hola desde custom"}');
  throw new Error('url inesperada ' + u);
};
const ai = require('../lib/ai');
(async () => {
  // estado: claves enmascaradas
  let e = await ai.estado();
  assert.equal(e.proveedores.deepseek.keyFin, '••••abcd');
  assert(!JSON.stringify(e).includes('dk-1234abcd'), 'no debe filtrar la clave');

  // orden guardado: deepseek -> anthropic ; deepseek falla -> usa claude
  await ai.guardar({ orden: ['deepseek', 'anthropic'] });
  let r = await ai.pensar({ canal: 'messenger', historial: [], texto: 'hola' });
  assert.equal(r._ia, 'anthropic'); assert.equal(r.mensaje, 'hola desde claude');
  const ds = llamadas.find((l) => l.u.includes('deepseek'));
  assert.equal(ds.u, 'https://api.deepseek.com/chat/completions');
  assert.equal(ds.body.model, 'deepseek-chat'); assert.equal(ds.h.Authorization, 'Bearer dk-1234abcd');
  assert.equal(ds.body.messages[0].role, 'system');

  // deepseek funciona
  modo = 'ok';
  r = await ai.pensar({ canal: 'messenger', historial: [], texto: 'hola' });
  assert.equal(r._ia, 'deepseek');

  // openai primero
  await ai.guardar({ orden: ['openai'] });
  r = await ai.pensar({ canal: 'messenger', historial: [], texto: 'hola' });
  assert.equal(r._ia, 'openai');

  // clave y modelo desde el panel + custom con URL https
  await ai.guardar({ orden: ['custom'], proveedores: { custom: { key: 'ck-777', model: 'mi-modelo', base: 'https://chatea.example/v1/' } } });
  r = await ai.pensar({ canal: 'messenger', historial: [], texto: 'hola' });
  assert.equal(r._ia, 'custom');
  assert.equal(llamadas.at(-1).u, 'https://chatea.example/v1/chat/completions');
  await assert.rejects(ai.guardar({ proveedores: { custom: { base: 'http://malo' } } }), /https/);

  // probar
  const t = await ai.probar('openai'); assert(t.ms >= 0);
  // todas fallan -> error claro
  await ai.guardar({ orden: ['deepseek'] }); modo = 'deepseek_falla';
  await assert.rejects(ai.pensar({ canal: 'messenger', historial: [], texto: 'x' }), /Todas las IA fallaron/);
  console.log('OK: proveedores');
})().catch((e) => { console.error(e); process.exit(1); });
