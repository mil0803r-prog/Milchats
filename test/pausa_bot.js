// Bot apagado en un chat = silencio total. Dura hasta que lo enciendas, y ningun envio en curso se escapa.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x'; process.env.BOT_GUION = '1';
const store = require('../lib/store'), meta = require('../lib/meta');
const salio = [];
meta.enviarMensaje = async (id, t) => { salio.push(['t', id, t]); return {}; };
meta.enviarAdjunto = async (id, tipo, url) => { salio.push(['m', id, url]); return {}; };
meta.enviarBoton = async (id, t) => { salio.push(['b', id, t]); return {}; };
meta.perfil = async () => ({ nombre: 'Ana Perez', foto: '' });
let ia = 0;
global.fetch = async () => { ia++; const c = '{"listo":false,"accion":"responder","mensaje":"Hola, ¿en qué te ayudo?"}'; return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: c } }], usage: {} }), text: async () => c }; };
const bot = require('../lib/bot'), pausa = require('../lib/pausa'), panel = require('../api/panel');
const msg = (id, mid, t) => ({ object: 'page', entry: [{ messaging: [{ sender: { id }, recipient: { id: 'PAGE' }, message: { mid, text: t } }] }] });
async function call(body, token) {
  let data, status = 200; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; }, send(o) { data = o; return res; } };
  await panel({ method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body, query: {} }, res); return { status, data };
}
(async () => {
  const adm = (await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  // 0) sin pausa responde (para saber que la prueba mide algo)
  await bot.procesar(msg('P0', 'a0', 'hola')); assert(salio.length > 0, 'sin pausa el bot responde');
  // 1) apagado con el interruptor del chat: silencio total
  salio.length = 0; const ia0 = ia;
  await call({ accion: 'pausar', psid: 'P1' }, adm);
  assert(await pausa.pausada('P1'));
  await bot.procesar(msg('P1', 'a1', 'hola, quiero el set')); await bot.procesar(msg('P1', 'a2', 'precio?'));
  assert.deepStrictEqual(salio, [], 'apagado: ni una palabra'); assert.strictEqual(ia, ia0, 'ni siquiera gasta IA');
  // 2) no se vence solo (antes duraba 24 h)
  assert.strictEqual(await store.get('humano:P1'), 'manual', 'sin plazo: se guarda sin vencimiento');
  // 3) escribirle tu desde el panel NO lo reactiva ni lo vuelve temporal
  await call({ accion: 'enviar_mensaje', psid: 'P1', texto: 'Hola, te escribo yo' }, adm);
  assert(await pausa.pausada('P1'), 'escribir desde el panel no lo enciende');
  // 4) apagado a mitad de camino: la IA ya estaba pensando cuando lo apagaste
  salio.length = 0;
  const f = global.fetch; let apagado = false;
  global.fetch = async (...a) => { if (!apagado) { apagado = true; await pausa.pausarManual('P2'); } return f(...a); }; // lo apagas mientras la IA piensa
  await bot.procesar(msg('P2', 'b1', 'hola'));
  global.fetch = f;
  assert.deepStrictEqual(salio, [], 'si lo apagas mientras piensa, no sale nada');
  // 5) medios y botones de un flujo tambien callan
  await bot.ioMensajesParaPrueba('P1').medio('imagen', 'https://x/y.jpg', 'foto'); await bot.ioMensajesParaPrueba('P1').boton('Escribenos', 'WhatsApp', 'https://wa.me/1');
  assert.deepStrictEqual(salio, [], 'ni fotos ni botones');
  // 6) cuando tu le escribes al cliente o el bot lo pasa a una persona: tambien queda apagado, sin plazo
  await pausa.pausar('P3'); assert.strictEqual(await store.get('humano:P3'), 'manual');
  // 6b) un chat apagado con la version vieja (plazo de 24 h) pasa a ser permanente al revisarlo
  await store.set('humano:P5', 1, 3600); assert(await pausa.pausada('P5')); assert.strictEqual(await store.get('humano:P5'), 'manual');
  salio.length = 0; await bot.procesar(msg('P5', 'd1', 'hola')); assert.deepStrictEqual(salio, [], 'el chat viejo tambien calla');
  // 7) reanudar: vuelve a responder
  await call({ accion: 'reanudar', psid: 'P1' }, adm); assert(!(await pausa.pausada('P1')));
  await bot.procesar(msg('P1', 'a9', 'hola otra vez')); assert(salio.length > 0, 'encendido: responde');
  // 8) bot general apagado: nadie responde
  salio.length = 0; await store.set('bot:apagado', 1, 0); await bot.procesar(msg('P4', 'c1', 'hola')); assert.deepStrictEqual(salio, []); await store.borrar('bot:apagado');
  console.log('pausa_bot OK');
})().catch((e) => { console.error(e); process.exit(1); });
