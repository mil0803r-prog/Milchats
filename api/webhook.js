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
    if (mode === 'subscribe' && t && t === process.env.META_VERIFY_TOKEN) return res.status(200).send(ch);
    return res.status(403).send('Token invalido');
  }
  if (req.method !== 'POST') return res.status(405).end();

  const raw = await leerRaw(req);
  if (!firmaValida(raw, req.headers['x-hub-signature-256'])) return res.status(401).send('Firma invalida');

  try {
    await procesar(JSON.parse(raw.toString('utf8')));
  } catch (e) {
    console.error(e);
  }
  res.status(200).send('EVENT_RECEIVED');
};
module.exports.config = { api: { bodyParser: false } };
