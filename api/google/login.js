// Empieza el inicio de sesion con Google
const google = require('../../lib/google');
const origenDe = (req) => `https://${(req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || 'localhost'}`;
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const origin = origenDe(req);
  try {
    const { url, navegador } = await google.iniciar(origin);
    res.setHeader('Set-Cookie', `gnav=${navegador}; Max-Age=600; Path=/api/google; HttpOnly; Secure; SameSite=Lax`);
    res.setHeader('Location', url);
    return res.status(302).end();
  } catch (e) {
    res.setHeader('Location', `${origin}/panel?${new URLSearchParams({ g: 'error', m: e.message })}`);
    return res.status(302).end();
  }
};
