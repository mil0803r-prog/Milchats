// Configuracion del asistente de comentarios: validacion, permisos y efecto en el bot.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
delete process.env.BOT_GUION;
const store = require('../lib/store');
const cfg = require('../lib/comentarios');
const panel = require('../api/panel');

let respIA = '{"accion":"responder","mensaje":"respuesta ia","mensaje_privado":""}';
let usoIA = 0, ultimoSystem = '';
const llamadas = [];
global.fetch = async (url, opts = {}) => {
  const u = String(url), body = opts.body ? JSON.parse(opts.body) : null;
  if (u.includes('openai.com') || u.includes('deepseek') || u.includes('anthropic.com')) {
    usoIA++; ultimoSystem = JSON.stringify(body.messages || '');
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: respIA } }], usage: {} }), text: async () => '' };
  }
  llamadas.push({ url: u, body });
  return { ok: true, status: 200, json: async () => ({ id: 'ok', first_name: 'Luis', name: 'Luis Gomez' }), text: async () => '' };
};
const bot = require('../lib/bot');
async function call(method, body, token) {
  const req = { method, headers: token ? { authorization: 'Bearer ' + token } : {}, body };
  let status = 200, data;
  const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel(req, res); return { status, data };
}
const com = (cid, t) => ({ object: 'page', entry: [{ changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: cid, post_id: 'P', message: t, from: { id: 'U9', name: 'Luis Gomez' } } }] }] });
const reset = () => { llamadas.length = 0; usoIA = 0; };
const publico = (cid) => llamadas.find((l) => l.url.includes('/' + cid + '/comments') && l.body && l.body.message);
const oculto = (cid) => llamadas.some((l) => l.url.includes('/' + cid + '?') && l.body && l.body.is_hidden);

(async () => {
  // validacion de topes
  assert.throws(() => cfg.normalizar({ negocio: { contacto: 'x'.repeat(201) } }), /contacto/i);
  assert.throws(() => cfg.normalizar({ venta: { datos_req: 'x'.repeat(201) } }), /Datos|datos/);
  assert.equal(cfg.normalizar(null).publica.max_palabras, 40);
  assert.equal(cfg.normalizar({ publica: { max_palabras: 500 } }).publica.max_palabras, 40, 'max fuera de rango vuelve al defecto');

  // solo admin guarda
  const adm = (await call('POST', { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  await call('POST', { accion: 'equipo_agregar', nombre: 'Ana', usuario: 'ana', password: 'secreta123', rol: 'agente' }, adm);
  const ag = (await call('POST', { accion: 'login', usuario: 'ana', password: 'secreta123' })).data.token;
  assert.equal((await call('POST', { accion: 'guardar_cfg_comentarios', cfg: {} }, ag)).status, 403);
  assert.equal((await call('POST', { accion: 'guardar_cfg_comentarios', cfg: { negocio: { contacto: 'x'.repeat(300) } } }, adm)).status, 400);
  assert(!('cfgComentarios' in (await call('GET', undefined, ag)).data), 'el agente no ve la configuracion');
  assert((await call('GET', undefined, adm)).data.cfgComentarios.recomendado.prompt_pub);

  // sin configurar nada en el panel: no se envia ningun texto
  await bot.procesar(com('S0', 'precio?'));
  assert(!publico('S0'), 'sin texto configurado no responde nada en publico');
  assert(llamadas.some((l) => l.url.includes('/S0/likes')), 'pero el Me gusta (activado por defecto) si se da');
  assert.equal(usoIA, 0);
  // con el texto fijo del panel: responde y da Me gusta (activo por defecto)
  await call('POST', { accion: 'guardar_cfg_comentarios', cfg: { publica: { automatica: true, texto: 'Hola, escríbenos al interno 📩' } } }, adm);
  reset();
  await bot.procesar(com('S1', 'precio?'));
  assert(publico('S1') && publico('S1').body.message.includes('escríbenos al interno'));
  assert(llamadas.some((l) => l.url.includes('/S1/likes')), 'pone Me gusta al comentario');
  assert.equal(usoIA, 0);

  // moderacion en modo guion: oculta y no responde
  reset();
  await call('POST', { accion: 'guardar_cfg_comentarios', cfg: { negativos: { moderar: true }, publica: { automatica: true, texto: 'Hola, escríbenos al interno 📩' } } }, adm);
  respIA = '{"eliminar":true,"motivo":"insulto"}';
  await bot.procesar(com('N1', 'estafadores de mierda'));
  assert(oculto('N1'), 'oculta el comentario negativo');
  assert(!publico('N1'), 'no responde un comentario que oculto');
  reset();
  respIA = '{"eliminar":false,"motivo":"cliente"}';
  await bot.procesar(com('N2', 'sirve para la rodilla?'));
  assert(!oculto('N2'));
  assert(publico('N2'), 'si no es negativo, responde con el guion');

  // Me gusta apagado
  reset();
  await call('POST', { accion: 'guardar_cfg_comentarios', cfg: { publica: { automatica: true, me_gusta: false, texto: 'Hola, escríbenos al interno 📩' } } }, adm);
  await bot.procesar(com('L1', 'precio?'));
  assert(publico('L1') && !llamadas.some((l) => l.url.includes('/L1/likes')), 'con Me gusta apagado no lo pone');

  // respuesta automatica apagada: solo modera
  reset();
  await call('POST', { accion: 'guardar_cfg_comentarios', cfg: { negativos: { moderar: false }, publica: { automatica: false, texto: 'Hola, escríbenos al interno 📩' } } }, adm);
  await bot.procesar(com('A1', 'precio?'));
  assert(!publico('A1'), 'con la respuesta automatica apagada no contesta');
  assert.equal(usoIA, 0);

  // modo IA: usa la IA y le pasa la configuracion
  reset();
  respIA = '{"accion":"responder","mensaje":"Claro, te escribimos por privado","mensaje_privado":""}';
  await call('POST', { accion: 'guardar_cfg_comentarios', cfg: { negocio: { pais: 'Ecuador', t_envio: 'Quito 2-3 dias' }, publica: { automatica: true, ia: true, max_palabras: 25 } } }, adm);
  await bot.procesar(com('I1', 'precio?'));
  assert(usoIA >= 1, 'responde con IA');
  assert(ultimoSystem.includes('Quito 2-3 dias') && ultimoSystem.includes('Ecuador'), 'la IA recibe los datos del negocio');
  assert(ultimoSystem.includes('25 palabras'), 'la IA recibe el maximo de palabras');
  assert(publico('I1') && publico('I1').body.message.includes('privado'));

  // moderacion apagada: la IA no puede ocultar
  reset();
  await call('POST', { accion: 'guardar_cfg_comentarios', cfg: { negativos: { moderar: false }, publica: { automatica: true, ia: true } } }, adm);
  respIA = '{"accion":"ocultar","mensaje":"","motivo":"spam"}';
  await bot.procesar(com('I2', 'compra en mi tienda'));
  assert(!oculto('I2'), 'con la moderacion apagada no oculta');

  // venta apagada: la IA no abre privado
  reset();
  await call('POST', { accion: 'guardar_cfg_comentarios', cfg: { venta: { activa: false }, publica: { automatica: true, ia: true } } }, adm);
  respIA = '{"accion":"privado","mensaje":"hola","mensaje_privado":"te escribo"}';
  await bot.procesar(com('V1', 'precio?'));
  assert(!llamadas.some((l) => l.body && l.body.recipient && l.body.recipient.comment_id === 'V1'), 'sin venta activa no manda privado');
  console.log('OK: configuracion de comentarios');
})().catch((e) => { console.error(e); process.exit(1); });
