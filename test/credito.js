const assert = require('assert');
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY;
delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN;
process.env.OPENAI_API_KEY = 'sk-test-0000';
delete process.env.OPENAI_MODEL; delete process.env.ANTHROPIC_API_KEY; delete process.env.DEEPSEEK_API_KEY;
const ai = require('../lib/ai');

global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 1000000, completion_tokens: 1000000 } }) });
const cred = async () => (await ai.estado()).proveedores.openai.credito;
const cerca = (a, b) => assert(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

(async () => {
  let c = await cred();
  assert.strictEqual(c.tieneSaldo, false); cerca(c.gastoTotal, 0);
  assert.deepStrictEqual([c.precio.in, c.precio.out, c.precio.fuente], [0.15, 0.6, 'estimado']);

  await ai.probar('openai');                       // 1M entrada + 1M salida con gpt-4o-mini = 0.15 + 0.60
  c = await cred(); cerca(c.gastoTotal, 0.75); cerca(c.gastoMes, 0.75);

  await ai.guardar({ proveedores: { openai: { saldo: 10 } } });   // el saldo cuenta desde ahora
  c = await cred();
  assert.strictEqual(c.tieneSaldo, true); cerca(c.saldoInicial, 10); cerca(c.restante, 10); assert.strictEqual(c.pct, 0);

  await ai.probar('openai');
  c = await cred(); cerca(c.gastadoDesde, 0.75); cerca(c.restante, 9.25); assert.strictEqual(c.pct, 8); cerca(c.gastoTotal, 1.5);

  // precio propio
  await ai.guardar({ proveedores: { openai: { precio: { in: 2, out: 8 } } } });
  c = await cred(); assert.strictEqual(c.precio.fuente, 'panel');
  await ai.probar('openai');
  c = await cred(); cerca(c.gastadoDesde, 0.75 + 10); assert.strictEqual(c.restante, 0); assert.strictEqual(c.pct, 100);   // nunca negativo
  await ai.guardar({ proveedores: { openai: { precio: null } } });
  assert.strictEqual((await cred()).precio.fuente, 'estimado');

  // validaciones
  await assert.rejects(() => ai.guardar({ proveedores: { openai: { saldo: 'abc' } } }), /dolares/);
  await assert.rejects(() => ai.guardar({ proveedores: { openai: { saldo: -3 } } }), /dolares/);
  await assert.rejects(() => ai.guardar({ proveedores: { openai: { precio: { in: 'x', out: 1 } } } }), /precios/);
  await ai.guardar({ proveedores: { openai: { saldo: null } } });
  assert.strictEqual((await cred()).tieneSaldo, false);

  // modelo sin precio conocido: no inventa el gasto y avisa
  await ai.guardar({ proveedores: { openai: { model: 'modelo-raro-x' } } });
  const antes = (await cred()).gastoTotal;
  await ai.probar('openai');
  c = await cred(); assert.strictEqual(c.sinPrecio, true); cerca(c.gastoTotal, antes); assert(c.tokensSinPrecio > 0);

  console.log('OK: creditos y gasto');
})().catch((e) => { console.error(e); process.exit(1); });
