// Solo se envia lo que esta configurado y ACTIVO en el panel (Comentarios IA). Nada viene de textos viejos del codigo.
const assert = require('assert');
process.env.PAGE_ID = 'PAGE1';
process.env.PAGE_ACCESS_TOKEN = 'x';
delete process.env.BOT_GUION;

const llamadas = [];
let ia = 0;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.includes('api.anthropic.com') || u.includes('openai') || u.includes('deepseek')) ia++;
  llamadas.push({ url: u, body: opts.body ? JSON.parse(opts.body) : null });
  return { ok: true, json: async () => ({ id: 'ok' }) };
};
const cfg = require('../lib/comentarios');
const { procesar } = require('../lib/bot');
const com = (cid, uid, t = 'precio?') => ({ object: 'page', entry: [{ changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: cid, message: t, from: { id: uid, name: 'Ana' } } }] }] });
const msg = (uid, mid, t = 'hola') => ({ object: 'page', entry: [{ messaging: [{ sender: { id: uid }, recipient: { id: 'PAGE1' }, message: { mid, text: t } }] }] });
const salida = () => llamadas.filter((l) => l.body && (l.body.message || l.body.is_hidden !== undefined) && !String(l.url).includes('/likes'));
const reset = () => { llamadas.length = 0; ia = 0; };
const envios = (uid) => llamadas.filter((l) => l.body && l.body.recipient && l.body.recipient.id === uid && l.body.message && l.body.message.text).map((l) => l.body.message.text);
const privados = (cid) => llamadas.filter((l) => l.body && l.body.recipient && l.body.recipient.comment_id === cid).map((l) => l.body.message.text);
const publicas = (cid) => llamadas.filter((l) => l.url.includes('/' + cid + '/comments')).map((l) => l.body.message);

(async () => {
  // 1) Nada configurado en el panel: no se envia ningun texto (ni de config/guion.json ni de ciudades.json)
  await procesar(com('N1', 'U1'));
  await procesar(msg('U2', 'n1'));
  assert.equal(salida().length, 0, 'sin configuracion no sale nada: ' + JSON.stringify(salida().map((l) => l.body)));
  assert.equal(ia, 0);

  // 2) Configurado y activo: sale exactamente lo del panel, una sola vez
  await cfg.guardar({ publica: { automatica: true, ia: false, texto: 'Respuesta del panel 📩' }, venta: { activa: true, bienvenida_activa: true, bienvenida: 'Bienvenida del panel 👋', segunda_ia: false } }, 't');
  reset();
  const ev = com('G1', 'U9');
  await procesar(ev); await procesar(ev);            // Meta reenvia el mismo aviso
  assert.deepEqual(publicas('G1'), ['Respuesta del panel 📩'], 'una sola respuesta publica');
  assert.deepEqual(privados('G1'), ['Bienvenida del panel 👋'], 'un solo privado');
  assert(llamadas.filter((l) => l.url.includes('/G1/likes')).length === 1, 'un solo Me gusta');
  reset();
  const m1 = msg('U10', 'm1');
  await procesar(m1); await procesar(m1);            // mismo mensaje reenviado
  assert.deepEqual(envios('U10'), ['Bienvenida del panel 👋'], 'una sola bienvenida en Messenger');
  assert.equal(ia, 0, 'la bienvenida no llama a la IA');
  // alguien que ya recibio la bienvenida por comentario no la recibe otra vez al escribir
  await procesar(com('G2', 'U11'));
  reset();
  await procesar(msg('U11', 'm2', 'hola'));
  assert(!envios('U11').includes('Bienvenida del panel 👋'), 'no se repite la bienvenida');

  // 3) Apagado desde el panel = no se envia
  await cfg.guardar({ publica: { automatica: true, ia: false, texto: 'Respuesta del panel 📩' }, venta: { activa: true, bienvenida_activa: false, bienvenida: 'Bienvenida del panel 👋' } }, 't');
  reset();
  await procesar(com('G3', 'U12'));
  assert.deepEqual(publicas('G3'), ['Respuesta del panel 📩']); assert.deepEqual(privados('G3'), [], 'bienvenida apagada: no hay privado');
  await procesar(msg('U13', 'm3'));
  assert.deepEqual(envios('U13'), [], 'bienvenida apagada: no hay saludo');
  await cfg.guardar({ publica: { automatica: false, ia: false, texto: 'Respuesta del panel 📩' }, venta: { bienvenida_activa: true, bienvenida: 'x' } }, 't');
  reset();
  await procesar(com('G4', 'U14'));
  assert.deepEqual(publicas('G4'), []); assert.deepEqual(privados('G4'), [], 'respuesta automatica apagada: no sale nada');
  // solo bienvenida (sin respuesta publica): solo el privado
  await cfg.guardar({ publica: { automatica: true, ia: false, texto: '' }, venta: { activa: true, bienvenida_activa: true, bienvenida: 'Solo privado ✉️' } }, 't');
  reset();
  await procesar(com('G5', 'U15'));
  assert.deepEqual(publicas('G5'), []); assert.deepEqual(privados('G5'), ['Solo privado ✉️']);
  assert(llamadas.some((l) => l.url.includes('/G5/likes')), 'el Me gusta se da aunque solo salga el privado (si esta activado)');
  console.log('OK guion');
})().catch((e) => { console.error(e); process.exit(1); });
