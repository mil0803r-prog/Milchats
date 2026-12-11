// Prueba local sin Meta ni Claude reales: simula respuestas de IA y registra lo que se enviaria.
const assert = require('assert');
process.env.BOT_GUION = '0';
process.env.PAGE_ID = 'PAGE1';
process.env.PAGE_ACCESS_TOKEN = 'x';
process.env.ANTHROPIC_API_KEY = 'x';
process.env.META_APP_SECRET = 'secreto';
process.env.META_VERIFY_TOKEN = 'tok';

const llamadas = [];
const respuestasIA = [];
global.fetch = async (url, opts = {}) => {
  llamadas.push({ url: String(url), body: opts.body ? JSON.parse(opts.body) : null });
  if (String(url).includes('api.anthropic.com')) {
    return { ok: true, json: async () => ({ content: [{ text: JSON.stringify(respuestasIA.shift()) }] }) };
  }
  return { ok: true, json: async () => ({ id: 'ok' }) };
};

const crypto = require('crypto');
const { firmaValida } = require('../lib/meta');
const { procesar } = require('../lib/bot');
const { parse } = require('../lib/ai');

(async () => {
  await require('../lib/comentarios').guardar({ publica: { ia: true }, negativos: { moderar: true } }, 'test'); // aqui se prueba el camino con IA
  // firma
  const raw = Buffer.from('{"a":1}');
  const sig = 'sha256=' + crypto.createHmac('sha256', 'secreto').update(raw).digest('hex');
  assert(firmaValida(raw, sig)); assert(!firmaValida(raw, 'sha256=mal'));

  // parse robusto
  assert.equal(parse('texto {"accion":"responder","mensaje":"hola"} fin').accion, 'responder');
  assert.equal(parse('basura').accion, 'humano');

  // comentario -> publico + privado
  respuestasIA.push({ accion: 'privado', mensaje: 'Te escribimos por privado 😊', mensaje_privado: 'Hola! Soy la asesora...' });
  await procesar({ object: 'page', entry: [{ changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'C1', message: 'precio?', from: { id: 'U1', name: 'Ana' } } }] }] });
  assert(llamadas.some((l) => l.url.includes('/C1/comments')));
  assert(llamadas.some((l) => l.body && l.body.recipient && l.body.recipient.comment_id === 'C1'));

  // duplicado ignorado
  const n = llamadas.length;
  await procesar({ object: 'page', entry: [{ changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'C1', message: 'precio?', from: { id: 'U1' } } }] }] });
  assert.equal(llamadas.length, n);

  // comentario de la propia pagina ignorado
  await procesar({ object: 'page', entry: [{ changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'C2', message: 'hola', from: { id: 'PAGE1' } } }] }] });
  assert.equal(llamadas.length, n);

  // spam -> ocultar
  respuestasIA.push({ accion: 'ocultar' });
  await procesar({ object: 'page', entry: [{ changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'C3', message: 'gana dinero http://x', from: { id: 'U2' } } }] }] });
  assert(llamadas.some((l) => l.url.includes('/C3?') && l.body.is_hidden));

  // messenger -> respuesta
  respuestasIA.push({ accion: 'responder', mensaje: 'Hola! ¿De que pais nos escribes?' });
  await procesar({ object: 'page', entry: [{ messaging: [{ sender: { id: 'U3' }, recipient: { id: 'PAGE1' }, message: { mid: 'm1', text: 'hola' } }] }] });
  assert(llamadas.some((l) => l.body && l.body.recipient && l.body.recipient.id === 'U3' && l.body.message.text.includes('pais')));

  // messenger -> humano pausa el bot
  respuestasIA.push({ accion: 'humano', mensaje: 'Una asesora te escribe ya', motivo: 'reclamo' });
  await procesar({ object: 'page', entry: [{ messaging: [{ sender: { id: 'U4' }, recipient: { id: 'PAGE1' }, message: { mid: 'm2', text: 'quiero devolucion' } }] }] });
  const enviosA = () => llamadas.filter((l) => l.body && l.body.message).length;
  const n2 = enviosA();
  await procesar({ object: 'page', entry: [{ messaging: [{ sender: { id: 'U4' }, recipient: { id: 'PAGE1' }, message: { mid: 'm3', text: 'hola??' } }] }] });
  assert.equal(enviosA(), n2, 'el bot debe callar tras derivar a humano');

  // pedido
  respuestasIA.push({ accion: 'pedido', mensaje: 'Listo, pedido confirmado 🎉', pedido: { nombre: 'Ana', telefono: '999', pais: 'Peru', ciudad: 'Lima', direccion: 'Av 1', producto: 'X', cantidad: 1, total: '99' } });
  await procesar({ object: 'page', entry: [{ messaging: [{ sender: { id: 'U5' }, recipient: { id: 'PAGE1' }, message: { mid: 'm4', text: 'confirmo' } }] }] });
  assert(llamadas.some((l) => l.body && l.body.message && (l.body.message.text || '').includes('confirmado')));

  console.log('OK: todas las pruebas pasaron');
})().catch((e) => { console.error(e); process.exit(1); });
