// Sirve un archivo que mando un cliente (enlace firmado, ver lib/foto.js). Soporta Range para que el audio funcione en Safari.
const foto = require('../lib/foto');
const media = require('../lib/media');
const paginas = require('../lib/paginas');
const ctx = require('../lib/ctx');

module.exports = async (req, res) => {
  try {
    const id = String((req.query && req.query.id) || ''), pg = String((req.query && req.query.p) || '').slice(0, 40);
    if (!/^[a-f0-9]{16}$/.test(id) || !foto.verificarMedia(id, req.query && req.query.s, pg)) return res.status(403).end();
    const lugar = foto.separar(pg);
    const m = await ctx.run({ ws: lugar.ws }, () => paginas.correr(lugar.pg, () => media.cargar(id)));
    if (!m) return res.status(404).end();
    const buf = Buffer.from(m.b64, 'base64');
    const seguro = /^(image\/(png|jpe?g|gif|webp)|audio\/|video\/|application\/pdf)/i.test(m.mime);
    res.setHeader('Content-Type', seguro ? m.mime : 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Accept-Ranges', 'bytes');
    if (!seguro || m.tipo === 'archivo') res.setHeader('Content-Disposition', `attachment; filename="${(m.nombre || 'archivo').replace(/[^\w.\- ]/g, '_')}"`);
    const rg = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers && req.headers.range || ''));
    if (rg && (rg[1] || rg[2])) {
      let ini = rg[1] ? Number(rg[1]) : Math.max(0, buf.length - Number(rg[2]));
      let fin = rg[1] && rg[2] ? Math.min(Number(rg[2]), buf.length - 1) : buf.length - 1;
      if (ini > fin || ini >= buf.length) { res.setHeader('Content-Range', `bytes */${buf.length}`); return res.status(416).end(); }
      res.setHeader('Content-Range', `bytes ${ini}-${fin}/${buf.length}`);
      res.setHeader('Content-Length', String(fin - ini + 1));
      return res.status(206).end(buf.subarray(ini, fin + 1));
    }
    res.setHeader('Content-Length', String(buf.length));
    return res.status(200).end(buf);
  } catch (e) { console.error('media', e.message); return res.status(500).end(); }
};
