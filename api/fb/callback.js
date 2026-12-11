// Vuelta de Facebook tras "Conectar con Facebook": cambia el codigo por un token, busca las paginas de la
// persona (y de sus Business Managers) y vuelve al panel para que elija cuales conectar.
const store = require('../../lib/store');
const fb = require('../../lib/fblogin');

const volver = (res, origin, params) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Location', `${origin}/panel?${new URLSearchParams(params)}`);
  return res.status(302).end();
};
const origenDe = (req) => `https://${(req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || 'localhost'}`;

module.exports = async function handler(req, res) {
  const q = req.query || {};
  const state = String(q.state || '');
  const st = /^[a-f0-9]{36}$/.test(state) ? await store.get(`fb:state:${state}`) : null;
  if (!st) return volver(res, origenDe(req), { fb: 'error', m: 'La sesion caduco. Vuelve a pulsar Conectar con Facebook.' });
  await store.borrar(`fb:state:${state}`); // un solo uso
  try {
    if (q.error || !q.code) return volver(res, st.origin, { fb: 'error', m: q.error_description || 'Cancelaste el inicio de sesion en Facebook.' });
    const token = await fb.tokenDeUsuario({ code: String(q.code), origin: st.origin });
    const lista = await fb.paginasDe(token);
    if (!lista.length) return volver(res, st.origin, { fb: 'error', m: 'Facebook no devolvio ninguna pagina. En la ventana de Facebook elige tu Business Manager y marca las paginas, y revisa que esa cuenta tenga acceso total a la pagina.' });
    const nonce = fb.nonce();
    await store.set(`fb:cand:${nonce}`, { usuario: st.usuario, persona: await fb.persona(token), paginas: lista, ts: Date.now() }, 900);
    return volver(res, st.origin, { fb: nonce });
  } catch (e) {
    console.error('[fb] callback', e.message);
    return volver(res, st.origin, { fb: 'error', m: e.message });
  }
};
