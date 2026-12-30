// Vuelta de Google: comprueba la identidad y, si el correo esta autorizado, deja un codigo de un solo uso para el panel
const google = require('../../lib/google');
const auth = require('../../lib/auth');
const origenDe = (req) => `https://${(req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || 'localhost'}`;
const cookie = (req, n) => ((req.headers && req.headers.cookie) || '').split(';').map((x) => x.trim()).find((x) => x.startsWith(n + '='))?.slice(n.length + 1) || '';
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Set-Cookie', 'gnav=; Max-Age=0; Path=/api/google; HttpOnly; Secure; SameSite=Lax');
  const origin = origenDe(req), q = req.query || {};
  const volver = (p) => { res.setHeader('Location', `${origin}/panel?${new URLSearchParams(p)}`); return res.status(302).end(); };
  try {
    if (q.error) return volver({ g: 'error', m: 'Cancelaste el inicio de sesión con Google.' });
    const email = await google.terminar({ code: q.code, state: q.state, navegador: cookie(req, 'gnav') });
    const r = await auth.loginGoogle(email);
    if (r.error) return volver({ g: 'error', m: r.error });
    return volver({ gl: await google.guardarCodigo(r) });
  } catch (e) { return volver({ g: 'error', m: e.message }); }
};
