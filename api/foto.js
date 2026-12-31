// Sirve la foto de perfil de un cliente (enlace firmado, ver lib/foto.js).
const store = require('../lib/store');
const meta = require('../lib/meta');
const foto = require('../lib/foto');
const paginas = require('../lib/paginas');
const ctx = require('../lib/ctx');
const limite = require('../lib/limite');

module.exports = async (req, res) => {
  try {
    const id = String((req.query && req.query.id) || ''), pg = String((req.query && req.query.p) || '').slice(0, 40);
    if (!id || id.length > 64 || !foto.verificar(id, req.query && req.query.s, pg)) return res.status(403).end();
    const lugar = foto.separar(pg);
    return await ctx.run({ ws: lugar.ws }, () => paginas.correr(lugar.pg, () => servir(id, res)));
  } catch (e) { console.error('foto', e.message); return res.status(500).end(); }
};

async function servir(id, res) {
  try {
    const p = await store.get(`perfil:${id}`);
    const img = await meta.fotoBytes(id, p && p.foto);
    if (!img) {
      if (await limite.activo()) { res.setHeader('Cache-Control', 'private, max-age=300'); return res.status(404).end(); } // limite de Facebook: no se marca la foto como mala
      // Facebook no entrego la imagen (permiso o enlace vencido): se marca para que el panel no la siga pidiendo en cada refresco.
      if (p && !p.fotoMala) await store.set(`perfil:${id}`, { ...p, fotoMala: true }, 30 * 86400).catch(() => {});
      res.setHeader('Cache-Control', 'private, max-age=900');
      return res.status(404).end();
    }
    if (p && img.url && img.url !== p.foto) await store.set(`perfil:${id}`, { ...p, foto: img.url }, 30 * 86400);
    res.setHeader('Content-Type', img.tipo);
    res.setHeader('Cache-Control', 'private, max-age=43200');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).end(img.buf);
  } catch (e) { console.error('foto', e.message); return res.status(500).end(); }
};
