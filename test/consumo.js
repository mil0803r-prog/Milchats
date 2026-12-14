// Modelos GPT-6 en el desplegable, llamada correcta a OpenAI (max_completion_tokens, sin temperature) y limite mensual con aviso.
const assert = require('assert');
delete process.env.SUPABASE_URL; delete process.env.UPSTASH_REDIS_REST_URL;
process.env.OPENAI_API_KEY = 'sk-test-1234';
const store = require('../lib/store');
const ai = require('../lib/ai');

const cuerpos = [];
global.fetch = async (u, o) => {
  cuerpos.push({ url: String(u), body: JSON.parse(o.body) });
  const j = { choices: [{ message: { content: '{"accion":"ignorar"}' } }], usage: { prompt_tokens: 1000000, completion_tokens: 100000 } };
  return { ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j) };
};

(async () => {
  // desplegable de modelos con GPT-6 Luna y su precio oficial
  let st = await ai.estado();
  const luna = st.proveedores.openai.modelos.find((m) => m.id === 'gpt-6-luna');
  assert(luna && luna.nombre === 'GPT-6 Luna' && luna.precio[0] === 0.1 && luna.precio[1] === 0.5, 'GPT-6 Luna en el desplegable con su precio');
  assert.deepStrictEqual(st.proveedores.openai.modelos.slice(0, 4).map((m) => m.id), ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.2-sol', 'gpt-6.3-astra']);
  assert(st.proveedores.anthropic.modelos.length >= 4 && st.proveedores.deepseek.modelos.length >= 2);
  assert.strictEqual(st.proveedores.custom.modelos.length, 0, 'el proveedor "otro" sigue siendo texto libre');

  // elegir GPT-6 Luna y limite mensual de 0.10 USD con aviso al 80%
  await ai.guardar({ orden: ['openai'], proveedores: { openai: { model: 'gpt-6-luna', limite: { usd: 0.1, alerta: 80 } } } });
  assert.rejects(() => ai.guardar({ proveedores: { openai: { limite: { usd: -3 } } } }));
  assert.rejects(() => ai.guardar({ proveedores: { deepseek: { alerta: 90 } } }), /limite/i);

  // 1 respuesta: 1M tokens de entrada + 100k de salida = 0.10 + 0.05 = US$ 0.15
  await ai.consultar('sistema', [{ role: 'user', content: 'hola' }], 600);
  const c = cuerpos[0];
  assert.strictEqual(c.body.model, 'gpt-6-luna');
  assert(c.body.max_completion_tokens >= 1500, 'GPT-6 usa max_completion_tokens');
  assert(!('max_tokens' in c.body) && !('temperature' in c.body), 'GPT-6 no acepta max_tokens ni temperature');
  assert.strictEqual(c.body.reasoning_effort, 'none');

  st = await ai.estado();
  const k = st.proveedores.openai.consumo;
  assert(Math.abs(k.gastoMes - 0.15) < 1e-9, 'gasto calculado con el precio oficial: ' + k.gastoMes);
  assert.strictEqual(k.limite.usd, 0.1); assert(k.pct >= 100, 'pasa el limite: ' + k.pct);
  assert.strictEqual(k.dias.length, 14); assert(Math.abs(k.dias[13].g - 0.15) < 1e-9, 'el gasto cae en el dia de hoy');
  assert(k.desde && k.meses.length === 1);
  const avisos = await store.lista('log:avisos', 10);
  assert(avisos.some((a) => /límite/.test(a.texto)), 'deja un aviso en el panel');
  assert.strictEqual(avisos.filter((a) => /límite/.test(a.texto)).length, 1, 'avisa una sola vez por nivel (80 y 100 es el mismo salto)');
  await ai.consultar('sistema', [{ role: 'user', content: 'hola' }], 600);
  assert.strictEqual((await store.lista('log:avisos', 10)).filter((a) => /límite/.test(a.texto)).length, 1, 'no repite el aviso');

  // cambiar la alerta y quitar el limite
  await ai.guardar({ proveedores: { openai: { alerta: 90 } } });
  assert.strictEqual((await ai.estado()).proveedores.openai.consumo.limite.alerta, 90);
  await ai.guardar({ proveedores: { openai: { limite: null } } });
  assert.strictEqual((await ai.estado()).proveedores.openai.consumo.limite, null);

  // los modelos viejos siguen igual (max_tokens y temperature)
  await ai.guardar({ proveedores: { openai: { model: 'gpt-4o-mini' } } });
  await ai.consultar('sistema', [{ role: 'user', content: 'hola' }], 600);
  const v = cuerpos[cuerpos.length - 1].body;
  assert.strictEqual(v.model, 'gpt-4o-mini'); assert.strictEqual(v.max_tokens, 600); assert.strictEqual(v.temperature, 0.6); assert(!('reasoning_effort' in v));
  console.log('OK: modelos GPT-6 y consumo de la API');
})().catch((e) => { console.error(e); process.exit(1); });
