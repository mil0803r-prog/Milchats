// "Mejorar con IA" en las plantillas de pedidos: reescribe, pero NUNCA quita ni inventa datos del pedido ({nombre}, {guia}...).
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x';
process.env.OPENAI_API_KEY = 'sk-test';
let respuesta = '', prompts = [];
global.fetch = async (u, o) => {
  u = String(u);
  if (/api\.openai\.com/.test(u)) { const b = JSON.parse(o.body); prompts.push(b.messages.map((m) => m.content).join('\n')); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ texto: respuesta }) } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), text: async () => '' }; }
  return { ok: true, status: 200, json: async () => ({}), text: async () => '' };
};
const ai = require('../lib/ai'), panel = require('../api/panel');
async function call(body, token) {
  let data, status = 200; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; }, send(o) { data = o; return res; } };
  await panel({ method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body, query: {} }, res); return { status, data };
}
(async () => {
  const orig = 'Hola {nombre} 🚚 Tu pedido #{pedido} va en camino ({estado}).\nTransportadora: {transportadora}\nGuía: {guia}\nEstá en tránsito hacia tu ciudad.';
  // 1) mejora valida: conserva todas las variables
  respuesta = '¡Hola {nombre}! 🚚 Tu pedido #{pedido} ya va en camino ({estado}).\nTransportadora: {transportadora}\nGuía: {guia}\nVa en tránsito hacia tu ciudad y te avisamos cuando salga a reparto 🙌';
  const t = await ai.mejorarPlantillaPedido(orig, { estado: 'transito', nombreEstado: 'En camino' });
  assert(t.includes('{guia}') && t.includes('{transportadora}')); assert(/NO le pidas estar atento al celular/.test(prompts[0]), 'el prompt explica que en camino no pide celular');
  // 2) si la IA quita una variable, se rechaza (no se entrega una plantilla rota)
  respuesta = 'Hola, tu pedido va en camino con {transportadora}.';
  await assert.rejects(ai.mejorarPlantillaPedido(orig, { estado: 'transito' }), /falta \{nombre\}/);
  // 3) si la IA inventa una variable, tambien
  respuesta = '{nombre}, tu pedido #{pedido} ({estado}) {transportadora} {guia} sale el {fecha_entrega}.';
  await assert.rejects(ai.mejorarPlantillaPedido(orig, { estado: 'transito' }), /sobra \{fecha_entrega\}/);
  // 4) el recordatorio pide mas urgencia amable; el estado de reparto si pide celular
  respuesta = '¡Hola {nombre}! 🛵 Hoy sale tu pedido #{pedido} a {ciudad}. Ten listo {total} y tu celular a la mano.';
  prompts = []; await ai.mejorarPlantillaPedido('Hola {nombre}, pedido #{pedido} en {ciudad}, paga {total}', { estado: 'reparto', nombreEstado: 'En reparto' });
  assert(/EN REPARTO = ya salio/.test(prompts[0]) && /SI pide tener el celular/.test(prompts[0]));
  prompts = []; await ai.mejorarPlantillaPedido('Hola {nombre}, pedido #{pedido} en {ciudad}, paga {total}', { estado: 'oficina', nombreEstado: 'Reclama en oficina · Recordatorio 1', recordatorio: true });
  assert(/RECORDATORIO/.test(prompts[0]));
  // 5) API: solo admin, clave valida, texto obligatorio
  const adm = (await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  respuesta = '¡Hola {nombre}! Tu pedido #{pedido} sigue esperando en la oficina de {transportadora} ({ciudad}). Valor: {total}. Guía: {guia}.';
  assert.strictEqual((await call({ accion: 'dropi_mejorar_plantilla', clave: 'oficina_r1', texto: 'Hola {nombre} pedido #{pedido} {transportadora} {ciudad} {total} {guia}' })).status, 401, 'sin sesion no entra');
  let r = await call({ accion: 'dropi_mejorar_plantilla', clave: 'oficina_r1', texto: 'Hola {nombre} pedido #{pedido} {transportadora} {ciudad} {total} {guia}' }, adm);
  assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert(r.data.texto.includes('{guia}'));
  assert.strictEqual((await call({ accion: 'dropi_mejorar_plantilla', clave: 'inventada', texto: 'x {nombre}' }, adm)).status, 400);
  assert.strictEqual((await call({ accion: 'dropi_mejorar_plantilla', clave: 'transito', texto: '   ' }, adm)).status, 400);
  console.log('plantilla_ia OK');
})().catch((e) => { console.error(e); process.exit(1); });
