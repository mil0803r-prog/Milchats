const crypto = require('crypto');
const store = require('../lib/store');
const meta = require('../lib/meta');
const ai = require('../lib/ai');

function autorizado(req) {
  const pass = process.env.DASHBOARD_PASSWORD;
  const dado = req.headers['x-panel-key'] || '';
  if (!pass || !dado) return false;
  const a = crypto.createHash('sha256').update(pass).digest();
  const b = crypto.createHash('sha256').update(String(dado)).digest();
  return crypto.timingSafeEqual(a, b);
}

const ahora = () => new Date().toISOString();

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!autorizado(req)) return res.status(401).json({ error: 'No autorizado' });

  try {
    if (req.method === 'GET') {
      const [comentarios, mensajes, pedidos, avisos] = await Promise.all([
        store.lista('log:comentarios', 500), store.lista('log:mensajes', 1000),
        store.lista('log:pedidos', 200), store.lista('log:avisos', 100),
      ]);
      // estado de pausa por cliente
      const psids = [...new Set(mensajes.map((m) => m.psid))].slice(0, 200);
      const pausas = {};
      await Promise.all(psids.map(async (p) => { pausas[p] = !!(await store.get(`humano:${p}`)); }));
      const ia = await ai.estado();
      return res.status(200).json({ comentarios, mensajes, pedidos, avisos, pausas, ia, almacen: store.modo(), ahora: ahora() });
    }

    if (req.method === 'POST') {
      const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
      const texto = String(b.texto || '').slice(0, 2000);

      if (b.accion === 'responder_comentario' && b.comment_id && texto) {
        await meta.responderComentario(b.comment_id, texto);
        await store.push('log:comentarios', { comment_id: b.comment_id, accion: 'manual', respuesta: texto, manual: true, ts: ahora() });
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'ocultar_comentario' && b.comment_id) {
        await meta.ocultarComentario(b.comment_id);
        await store.push('log:comentarios', { comment_id: b.comment_id, accion: 'ocultar', oculto: true, manual: true, ts: ahora() });
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'enviar_mensaje' && b.psid && texto) {
        await meta.enviarMensaje(b.psid, texto);
        await store.set(`humano:${b.psid}`, 1, 24 * 3600); // si escribes tu, el bot se pausa
        await store.push('log:mensajes', { psid: b.psid, rol: 'humano', texto, ts: ahora() });
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'pausar' && b.psid) { await store.set(`humano:${b.psid}`, 1, 24 * 3600); return res.status(200).json({ ok: true }); }
      if (b.accion === 'reanudar' && b.psid) { await store.borrar(`humano:${b.psid}`); return res.status(200).json({ ok: true }); }
      if (b.accion === 'guardar_ia') {
        try { await ai.guardar({ orden: b.orden, proveedores: b.proveedores }); } catch (e) { return res.status(400).json({ error: e.message }); }
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'probar_ia') {
        try { return res.status(200).json({ ok: true, ...(await ai.probar(b.proveedor)) }); }
        catch (e) { return res.status(200).json({ ok: false, error: String(e.message).slice(0, 250) }); }
      }
      return res.status(400).json({ error: 'Accion invalida' });
    }
    return res.status(405).end();
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Error interno' });
  }
};
