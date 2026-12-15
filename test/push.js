// Notificaciones push: claves, suscripcion, envio y limpieza de suscripciones caidas.
const assert = require('assert');
const push = require('../lib/push');
const store = require('../lib/store');
const wp = require('web-push');
const enviados = [];
let falla = null;
wp.sendNotification = async (sub, datos, op) => { if (falla && sub.endpoint === falla.endpoint) { const e = new Error('gone'); e.statusCode = 410; throw e; } enviados.push([sub.endpoint, JSON.parse(datos), op]); return { statusCode: 201 }; };
const sub = (n) => ({ endpoint: 'https://push.example.com/' + n, keys: { p256dh: 'BPk' + n, auth: 'au' + n } });
(async () => {
  const k1 = await push.clavePublica(), k2 = await push.clavePublica();
  assert(k1 && k1.length > 60 && k1 === k2, 'la clave VAPID se crea una vez y se conserva');
  assert.equal((await push.notificar({ titulo: 'x' })).total, 0, 'sin dispositivos no envia nada');
  assert.equal(await push.suscribir(sub('a'), 'Ana', 'Android'), 1);
  assert.equal(await push.suscribir(sub('b'), 'Beto', 'iPhone'), 2);
  assert.equal(await push.suscribir(sub('a'), 'Ana', 'Android'), 2, 'el mismo dispositivo no se duplica');
  await assert.rejects(() => push.suscribir({ endpoint: 'http://inseguro', keys: {} }), /no valida/);
  assert.deepEqual(await push.estado(sub('a').endpoint), { total: 2, esteAparato: true });
  const r = await push.notificar({ titulo: '🛍 Nuevo pedido', cuerpo: 'Set x2', tag: 't', tipo: 'pedido' });
  assert.equal(r.enviados, 2); assert.equal(enviados[0][1].titulo, '🛍 Nuevo pedido'); assert.equal(enviados[0][2].urgency, 'high');
  falla = sub('b'); enviados.length = 0;
  const r2 = await push.notificar({ titulo: 'y' });
  assert.equal(r2.enviados, 1); assert.equal(r2.caidas, 1);
  assert.equal((await push.estado('')).total, 1, 'la suscripcion dada de baja por el navegador se borra sola');
  assert.equal(await push.quitar(sub('a').endpoint), 0);
  // el bot manda la notificacion cuando hay un aviso
  process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x';
  await push.suscribir(sub('c'), 'Caro', 'Android'); falla = null; enviados.length = 0;
  const bot = require('../lib/bot');
  await bot.avisar('Cliente necesita humano. PSID 555.', { tipo: 'humano', psid: '555' });
  assert.equal(enviados.length, 1, 'un aviso del bot llega al celular');
  assert(/persona/.test(enviados[0][1].titulo));
  // el nombre de la pagina aparece en la notificacion del celular
  const pag = require('../lib/paginas');
  await pag.guardarPrincipal({ nombre: 'MilStore', foto: '' });
  enviados.length = 0;
  await bot.avisar('Nuevo pedido: x', { tipo: 'pedido', psid: '1' });
  assert(/^MilStore · /.test(enviados[0][1].titulo), 'la pagina va en el titulo: ' + enviados[0][1].titulo);
  // cliente de un pais que sigues (Peru por defecto): aviso con bandera, UNA sola vez por cliente
  const meta = require('../lib/meta'); meta.enviarMensaje = async () => ({}); meta.perfil = async () => ({ nombre: 'Rosa Quispe', foto: '' });
  global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"accion":"responder","mensaje":"Hola"}' } }] }), text: async () => '' });
  enviados.length = 0;
  const msg = (mid, t) => ({ object: 'page', entry: [{ id: 'PAGE', messaging: [{ sender: { id: 'CP1' }, message: { mid, text: t } }] }] });
  await bot.procesar(msg('m1', 'soy de Lima, Peru'));
  const pe = enviados.filter((x) => x[1].tipo === 'pais');
  assert.equal(pe.length, 1, 'aviso de pais enviado');
  assert(/🇵🇪/.test(pe[0][1].titulo) && /Perú/.test(pe[0][1].titulo), 'titulo con bandera y pais: ' + pe[0][1].titulo);
  enviados.length = 0;
  await bot.procesar(msg('m2', 'vivo en Lima'));
  assert.equal(enviados.filter((x) => x[1].tipo === 'pais').length, 0, 'no repite el aviso del mismo cliente y pais');
  // pais que no sigues: sin aviso
  const np = require('../lib/notipaises');
  await np.guardar(['colombia']); enviados.length = 0;
  await bot.procesar({ object: 'page', entry: [{ id: 'PAGE', messaging: [{ sender: { id: 'CP2' }, message: { mid: 'm3', text: 'soy de Lima, Peru' } }] }] });
  assert.equal(enviados.filter((x) => x[1].tipo === 'pais').length, 0, 'pais apagado: sin aviso');
  assert.deepEqual((await np.leer()).activos, ['colombia']);
  console.log('OK: notificaciones push');
})().catch((e) => { console.error(e); process.exit(1); });
