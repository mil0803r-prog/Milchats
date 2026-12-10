const { procesar } = require('../lib/bot');
const { firmaValida } = require('../lib/meta');

module.exports.config = { api: { bodyParser: false } };

function leerRaw(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

module.exports = async function handler(req, res) {
  // Verificacion inicial de Meta
  if (req.method === 'GET') {
    const { 'hub.mode': mode, 'hub.verify_token': t, 'hub.challenge': ch } = req.query;
    if (mode === 'subscribe' && t && t === process.env.META_VERIFY_TOKEN) { console.log('[webhook] verificacion de Meta OK'); return res.status(200).send(ch); }
    console.warn('[webhook] verificacion RECHAZADA: el token no coincide con META_VERIFY_TOKEN (definido: ' + (process.env.META_VERIFY_TOKEN ? 'si' : 'NO') + ')');
    return res.status(403).send('Token invalido');
  }
  if (req.method !== 'POST') return res.status(405).end();

  const raw = await leerRaw(req);
  console.log('[webhook] POST recibido de Meta (' + raw.length + ' bytes)');
  if (!firmaValida(raw, req.headers['x-hub-signature-256'])) {
    console.warn('[webhook] FIRMA INVALIDA -> revisa META_APP_SECRET (definido: ' + (process.env.META_APP_SECRET ? 'si' : 'NO') + ', firma enviada: ' + (req.headers['x-hub-signature-256'] ? 'si' : 'NO') + ')');
    return res.status(401).send('Firma invalida');
  }

  try {
    const body = JSON.parse(raw.toString('utf8'));
    const ent = body.entry || [];
    console.log('[webhook] firma OK; objeto=' + body.object + ' mensajes=' + ent.reduce((n, e) => n + (e.messaging || []).length, 0) + ' cambios=' + ent.reduce((n, e) => n + (e.changes || []).map((c) => c.field).length, 0) + ' campos=' + ent.flatMap((e) => (e.changes || []).map((c) => c.field)).join(','));
    await procesar(body);
    console.log('[webhook] procesado');
  } catch (e) {
    console.error('[webhook] ERROR al procesar:', e && e.message ? e.message : e);
  }
  res.status(200).send('EVENT_RECEIVED');
};
module.exports.config = { api: { bodyParser: false } };
