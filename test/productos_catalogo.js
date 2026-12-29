// Catalogo de productos: secciones, prompt de 12.000 caracteres, reconocer el producto y responder en varios mensajes.
const assert = require('assert');
process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x'; process.env.OPENAI_API_KEY = 'sk-test'; process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
delete process.env.SUPABASE_URL; delete process.env.UPSTASH_REDIS_REST_URL;
const meta = require('../lib/meta');
const enviados = [];
meta.enviarMensaje = async (psid, t) => { enviados.push([psid, t]); return {}; };
meta.perfil = async () => ({ nombre: 'Ana Gil', foto: '' });

let sistema = '', maxTok = 0, respuestaIA = '{"accion":"responder","mensaje":"ok"}';
global.fetch = async (u, o) => {
  const j = JSON.parse(o.body);
  if (j.messages) { sistema = j.messages[0].content; maxTok = j.max_tokens || j.max_completion_tokens || 0; }
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: respuestaIA } }], usage: {} }), text: async () => '' };
};
const store = require('../lib/store');
const productos = require('../lib/productos');
const ai = require('../lib/ai');
const bot = require('../lib/bot');
const panel = require('../api/panel');

async function call(method, body, token) {
  let status = 200, data;
  const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel({ method, body, headers: token ? { authorization: 'Bearer ' + token } : {} }, res);
  return { status, data };
}
const msg = (psid, texto, mid) => ({ object: 'page', entry: [{ id: 'PAGE', messaging: [{ sender: { id: psid }, recipient: { id: 'PAGE' }, message: { mid, text: texto } }] }] });

(async () => {
  const adm = (await call('POST', { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;

  // ---- sin nada configurado todo sigue como antes: sin bloque de formato y un solo mensaje
  await ai.pensar({ canal: 'messenger', historial: [], texto: 'hola', psid: 'U0' });
  assert(!sistema.includes('FORMATO DE LA RESPUESTA'), 'sin configurar no cambia nada');

  // ---- validaciones
  const base = { nombre: 'Set Llave Corazón', alias: 'cajita, set llave, regalo', resumen: 'Pulsera con dije', precios: [{ pais: 'peru', texto: 'S/ 89' }, { pais: 'ecuador', texto: '$19' }, { pais: 'marte', texto: 'x' }, { pais: 'peru', texto: 'repetido' }], prompt: 'PROMPT-A: vende la cajita con cariño.' };
  let r = await call('POST', { accion: 'guardar_productos', items: [{ ...base, prompt: 'x'.repeat(12001) }] }, adm);
  assert.strictEqual(r.status, 400); assert(/12\.000|12,000/.test(r.data.error), r.data.error);
  r = await call('POST', { accion: 'guardar_productos', items: [{ ...base, nombre: '  ' }] }, adm);
  assert.strictEqual(r.status, 400, 'sin nombre');
  r = await call('POST', { accion: 'guardar_productos', items: [base, { ...base, nombre: 'set llave corazón' }] }, adm);
  assert.strictEqual(r.status, 400, 'nombres repetidos'); assert(/dos productos/.test(r.data.error));
  assert.strictEqual((await call('POST', { accion: 'guardar_productos', items: [base] }, undefined)).status, 401);
  // exactamente 12.000 si entra
  r = await call('POST', { accion: 'guardar_productos', items: [{ ...base, prompt: 'x'.repeat(12000) }] }, adm);
  assert.strictEqual(r.status, 200, JSON.stringify(r.data));

  // ---- guardar dos productos
  const B = { nombre: 'Reloj Lunar', alias: ['reloj'], resumen: 'Reloj elegante', prompt: 'PROMPT-B: reloj.', precios: [{ pais: 'mexico', texto: '$699 MXN' }], mensajes: 1 };
  r = await call('POST', { accion: 'guardar_productos', items: [base, B], respuesta: { mensajes: 3, max_chars: 200, modo: 'exacto' } }, adm);
  assert.strictEqual(r.status, 200);
  const cat = await productos.leer();
  assert.strictEqual(cat.items.length, 2); const [pa, pb] = cat.items;
  assert(/^p_[a-z0-9]+$/.test(pa.id) && pa.id !== pb.id, 'ids generados');
  assert.deepStrictEqual(pa.alias, ['cajita', 'set llave', 'regalo']);
  assert.deepStrictEqual(pa.precios.map((x) => x.pais), ['peru', 'ecuador'], 'paises validos y sin repetir');
  assert.deepStrictEqual(cat.respuesta, { mensajes: 3, max_chars: 200, modo: 'exacto' });
  const g = (await call('GET', undefined, adm)).data;
  assert(g.productos && g.productos.items.length === 2 && g.productos.topes.prompt === 12000);

  // ---- reconocer el producto del que habla el cliente
  await ai.pensar({ canal: 'messenger', historial: [], texto: 'me interesa la cajita', psid: 'U1' });
  assert(sistema.includes('PROMPT-A') && !sistema.includes('PROMPT-B'), 'solo el detalle del producto del cliente');
  assert(sistema.includes('CATÁLOGO: 2 PRODUCTOS') && sistema.includes('Reloj Lunar'), 'pero el indice trae los dos');
  assert(sistema.includes('EXACTAMENTE 3 mensajes') && sistema.includes('200 caracteres'), 'formato de mensajes');
  assert(maxTok >= 450, 'deja espacio para varios mensajes: ' + maxTok);
  await ai.pensar({ canal: 'messenger', historial: [], texto: '¿cuánto cuesta?', psid: 'U1' });
  assert(sistema.includes('PROMPT-A'), 'recuerda el producto en los mensajes siguientes');
  await ai.pensar({ canal: 'messenger', historial: [], texto: 'busco un reloj', psid: 'U1' });
  assert(sistema.includes('PROMPT-B') && !sistema.includes('PROMPT-A'), 'cambia de producto si lo nombra');
  assert(sistema.includes('UN solo mensaje'), 'el producto puede cambiar cuantos mensajes manda');
  await ai.pensar({ canal: 'messenger', historial: [], texto: 'hola', psid: 'U2' });
  assert(!sistema.includes('PROMPT-A') && !sistema.includes('PROMPT-B') && /pregúntaselo|Todavía no se sabe/.test(sistema), 'sin saber cual: pregunta');
  respuestaIA = JSON.stringify({ accion: 'responder', mensaje: 'Claro', producto_id: pa.id });
  await ai.pensar({ canal: 'messenger', historial: [], texto: 'quiero info', psid: 'U2' });
  respuestaIA = '{"accion":"responder","mensaje":"ok"}';
  await ai.pensar({ canal: 'messenger', historial: [], texto: 'y el precio?', psid: 'U2' });
  assert(sistema.includes('PROMPT-A'), 'acepta el producto_id que dice la IA');
  respuestaIA = JSON.stringify({ accion: 'responder', mensaje: 'x', producto_id: 'p_inventado1' });
  await ai.pensar({ canal: 'messenger', historial: [], texto: 'hola', psid: 'U3' });
  await ai.pensar({ canal: 'messenger', historial: [], texto: 'y?', psid: 'U3' });
  assert(!sistema.includes('PROMPT-A'), 'ignora un id que no existe');

  // un producto apagado no se menciona
  await call('POST', { accion: 'guardar_productos', items: [base, { ...B, activo: false }], respuesta: { mensajes: 2 } }, adm);
  await ai.pensar({ canal: 'messenger', historial: [], texto: 'quiero el reloj', psid: 'U4' });
  assert(!sistema.includes('Reloj Lunar') && sistema.includes('PROMPT-A'), 'con un solo producto activo es ese');

  // ---- partir en mensajes
  const f = { mensajes: 3, max_chars: 300, modo: 'hasta' };
  assert.deepStrictEqual(productos.partir({ mensajes: ['a', 'b', 'c', 'd'] }, f), ['a', 'b', 'c\n\nd'], 'lo que sobra se une al ultimo');
  assert.deepStrictEqual(productos.partir({ mensaje: 'uno\n\ndos' }, f), ['uno', 'dos']);
  assert.deepStrictEqual(productos.partir({ mensajes: [' ', 'x'] }, { ...f, mensajes: 1 }), ['x']);

  // ---- el bot manda cada mensaje por separado y en orden
  await call('POST', { accion: 'guardar_productos', items: [base, B], respuesta: { mensajes: 3, max_chars: 300, modo: 'hasta' } }, adm);
  respuestaIA = JSON.stringify({ accion: 'responder', mensaje: 'Hola Ana 😊', mensajes: ['Hola Ana 😊', 'Este es el set: pulsera con dije.', '¿Desde qué ciudad nos escribes?'] });
  enviados.length = 0;
  await bot.procesar(msg('U9', 'quiero la cajita', 'm1'));
  assert.deepStrictEqual(enviados, [['U9', 'Hola Ana 😊'], ['U9', 'Este es el set: pulsera con dije.'], ['U9', '¿Desde qué ciudad nos escribes?']], 'tres mensajes en orden');
  const chat = (await store.lista('log:mensajes', 50)).filter((m) => m.psid === 'U9' && m.rol === 'bot');
  assert.strictEqual(chat.length, 3, 'los tres quedan en el chat del panel');
  const hist = await store.get('hist:U9');
  assert(hist[hist.length - 1].content.includes('Este es el set'), 'el historial guarda todo lo que dijo');

  // con 1 mensaje por respuesta solo sale uno aunque la IA mande varios
  await call('POST', { accion: 'guardar_productos', items: [base, B], respuesta: { mensajes: 1 } }, adm);
  enviados.length = 0;
  await bot.procesar(msg('U10', 'quiero la cajita', 'm2'));
  assert.strictEqual(enviados.length, 1, 'un solo mensaje');
  // ---- el panel guarda y devuelve lo que se pega en el Asistente de cada pais (antes se perdia al guardar)
  const gp = await call('POST', { accion: 'guardar_productos', items: [base, B], respuesta: { mensajes: 1 }, asistente: { rol: 'Rol general' }, asistentePais: { guatemala: { rol: 'Rol Guatemala', restricciones: 'No regalar envio' } } }, adm);
  assert.strictEqual(gp.status, 200);
  const leido = await productos.leer();
  assert.strictEqual(leido.asistentePais.guatemala.rol, 'Rol Guatemala', 'el rol del pais se guarda desde el panel');
  assert.strictEqual(leido.asistentePais.guatemala.restricciones, 'No regalar envio');
  // foto del producto: solo enlaces https; se guarda y se lee igual
  const okImg = await productos.guardar({ items: [{ nombre: 'Con foto', imagen: 'https://ejemplo.com/a.webp' }] }, 'test');
  assert.strictEqual((await productos.leer()).items[0].imagen, 'https://ejemplo.com/a.webp', 'la foto se guarda');
  await assert.rejects(() => productos.guardar({ items: [{ nombre: 'Mala foto', imagen: 'http://x.com/a.png' }] }, 'test'), /https/, 'una foto sin https se rechaza');
  void okImg;
  // cada producto es de UN pais: se infiere en los viejos, se filtra por pais y el mismo nombre puede existir en dos paises
  assert.strictEqual(productos.inferirPais({ entrada: { guatemala: { prompt: 'x' } } }), 'guatemala', 'se infiere el pais donde ya tiene prompt');
  assert.strictEqual(productos.inferirPais({ precios: [{ pais: 'peru', texto: 'S/ 89' }] }), 'peru', 'o el del precio');
  assert.strictEqual(productos.inferirPais({}), '', 'sin pistas queda sin pais');
  await productos.guardar({ items: [{ nombre: 'Set', pais: 'guatemala' }, { nombre: 'Set', pais: 'peru' }, { nombre: 'Viejo' }] }, 'test');
  const catP = await productos.leer();
  assert.deepStrictEqual(catP.items.map((i) => i.pais), ['guatemala', 'peru', ''], 'el mismo nombre vale en dos paises');
  assert.deepStrictEqual(productos.paraPais(catP.items, 'peru').map((i) => i.pais), ['peru', ''], 'un cliente de Peru no ve el producto de Guatemala');
  assert.deepStrictEqual(productos.paraPais(catP.items, 'ecuador').map((i) => i.nombre), ['Viejo'], 'en un pais sin productos solo valen los que no tienen pais');
  assert.strictEqual(productos.paraPais(catP.items, '').length, 3, 'sin pais conocido no se filtra');
  await assert.rejects(() => productos.guardar({ items: [{ nombre: 'Igual', pais: 'peru' }, { nombre: 'igual', pais: 'peru' }] }, 'test'), /mismo país/, 'dos iguales en el mismo pais se rechazan');
  console.log('OK: catalogo de productos');
})().catch((e) => { console.error(e); process.exit(1); });
