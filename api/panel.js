const store = require('../lib/store');
const meta = require('../lib/meta');
const ai = require('../lib/ai');
const comentariosCfg = require('../lib/comentarios');
const flujos = require('../lib/flujos');
const fotoLib = require('../lib/foto');
const mediaLib = require('../lib/media');
const tablero = require('../lib/tablero');
const bot = require('../lib/bot');
const auth = require('../lib/auth');
const storage = require('../lib/storage');
const ubicacion = require('../lib/ubicacion');

const ahora = () => new Date().toISOString();

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const b = req.method === 'POST' ? (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}) : {};

    // Login (unica accion sin sesion)
    if (req.method === 'POST' && b.accion === 'login') {
      const r = await auth.login(b.usuario, b.password);
      if (r.error) return res.status(r.status).json({ error: r.error });
      return res.status(200).json(r);
    }

    const yo = await auth.sesion(req);
    if (!yo) return res.status(401).json({ error: 'No autorizado' });
    const admin = yo.rol === 'admin';

    if (req.method === 'GET') {
      const [comentarios, mensajesRaw, pedidos, avisos] = await Promise.all([
        store.lista('log:comentarios', 500), store.lista('log:mensajes', 1000),
        store.lista('log:pedidos', 200), store.lista('log:avisos', 100),
      ]);
      // Audios, fotos y archivos del cliente: se entregan con enlace firmado y la transcripcion como texto.
      const mensajes = mensajesRaw.map((m) => {
        if (m.rol === 'bot') { const u = mediaLib.leerUrl(m.texto); return u ? { ...m, texto: u.texto, media: { tipo: u.tipo, url: u.url } } : m; }
        if (m.rol !== 'cliente') return m;
        const x = mediaLib.leer(m.texto);
        return x ? { ...m, texto: x.texto, media: { tipo: x.tipo, url: fotoLib.urlMedia(x.id) } } : m;
      });
      const psids = [...new Set(mensajes.map((m) => m.psid))].slice(0, 200);
      const pausas = {};
      await Promise.all(psids.map(async (p) => { pausas[p] = !!(await store.get(`humano:${p}`)); }));
      const ids = [...new Set([...psids, ...comentarios.map((c) => c.autor_id).filter(Boolean)])].slice(0, 300);
      // Completa el perfil (nombre y foto) de los clientes que aun no lo tienen, hasta 6 por visita (con pausa entre reintentos).
      const previos = await Promise.all(ids.map((p) => store.get(`perfil:${p}`)));
      const faltan = [
        ...ids.filter((p, i) => !previos[i]),                                   // sin ningun intento
        ...ids.filter((p, i) => previos[i] && (!previos[i].nombre || !previos[i].foto)), // incompletos (se reintenta cada 10-60 min)
      ];
      if (faltan.length) {
        const nombres = {}; for (const c of comentarios) if (c.autor_id && c.autor) nombres[c.autor_id] = c.autor;
        await Promise.race([
          Promise.all(faltan.slice(0, 6).map((p) => bot.asegurarPerfil(p, nombres[p]))),
          new Promise((r) => setTimeout(r, 6000)),
        ]);
      }
      const perfiles = {};
      await Promise.all(ids.map(async (p) => { const v = await store.get(`perfil:${p}`); if (v && (v.nombre || v.foto)) perfiles[p] = { nombre: v.nombre || '', foto: v.foto ? fotoLib.url(p) : '' }; }));
      const sinDatos = ids.filter((p) => !perfiles[p] || !perfiles[p].nombre || !perfiles[p].foto).length;
      const perr = sinDatos ? await store.get('perfil:error') : null;
      const tb = await tablero.calcular({ ids, mensajes, comentarios, pedidos, pausas });
      const out = { tablero: tb, comentarios, mensajes, pedidos, avisos, pausas, perfiles, perfilError: admin && perr ? perr : null, sinPerfil: sinDatos, botActivo: !(await store.get('bot:apagado')), yo, almacen: store.modo(), ahora: ahora() };
      if (admin) { out.flujos = await flujos.listar(); out.producto = await ai.producto(); out.ia = await ai.estado(); out.cfgComentarios = { cfg: await comentariosCfg.leer(), meta: await comentariosCfg.meta(), recomendado: comentariosCfg.RECOMENDADO, plantillas: comentariosCfg.AGENTES_PLANTILLA, topes: comentariosCfg.TOPES, paises: comentariosCfg.PAISES, catalogo: ubicacion.catalogo(), extras: ubicacion.extras() }; out.equipo = (await auth.listar()).map(auth.publico); }
      return res.status(200).json(out);
    }

    if (req.method === 'POST') {
      const texto = String(b.texto || '').slice(0, 2000);

      if (b.accion === 'responder_comentario' && b.comment_id && texto) {
        await meta.responderComentario(b.comment_id, texto);
        await store.push('log:comentarios', { comment_id: b.comment_id, accion: 'manual', respuesta: texto, manual: true, por: yo.nombre, ts: ahora() });
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'ocultar_comentario' && b.comment_id) {
        await meta.ocultarComentario(b.comment_id);
        await store.push('log:comentarios', { comment_id: b.comment_id, accion: 'ocultar', oculto: true, manual: true, por: yo.nombre, ts: ahora() });
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'enviar_mensaje' && b.psid && texto) {
        await meta.enviarMensaje(b.psid, texto);
        await store.set(`humano:${b.psid}`, 1, 24 * 3600);
        await store.push('log:mensajes', { psid: b.psid, rol: 'humano', texto, por: yo.nombre, ts: ahora() });
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'bot_estado') {
        if (b.activo) await store.borrar('bot:apagado'); else await store.set('bot:apagado', { por: yo.nombre, ts: ahora() }, 0);
        return res.status(200).json({ ok: true, botActivo: !!b.activo });
      }
      if (b.accion === 'pausar' && b.psid) { await store.set(`humano:${b.psid}`, 1, 24 * 3600); return res.status(200).json({ ok: true }); }
      if (b.accion === 'reanudar' && b.psid) { await store.borrar(`humano:${b.psid}`); return res.status(200).json({ ok: true }); }

      // ---- solo administradores ----
      const soloAdmin = ['guardar_columnas', 'refrescar_perfiles', 'guardar_flujos', 'guardar_producto', 'borrar_producto', 'guardar_cfg_comentarios', 'generar_variaciones', 'subir_medio_url', 'probar_ubicacion', 'mejorar_instrucciones', 'guardar_ia', 'probar_ia', 'equipo_agregar', 'equipo_editar', 'equipo_eliminar'];
      if (soloAdmin.includes(b.accion) && !admin) return res.status(403).json({ error: 'Solo el administrador puede hacer esto' });

      if (b.accion === 'mover_pais') {
        try { await tablero.moverPais(b.id, b.pais); return res.status(200).json({ ok: true }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'mover_cliente') {
        try { await tablero.mover(b.id, b.col); return res.status(200).json({ ok: true }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'guardar_columnas') {
        try { await tablero.guardarColumnas(b.columnas); return res.status(200).json({ ok: true }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'refrescar_perfiles') {
        const ids = [...new Set((await store.lista('log:mensajes', 300)).map((m) => m.psid))].slice(0, 12);
        const coms = await store.lista('log:comentarios', 200);
        const extra = [...new Set(coms.map((c) => c.autor_id).filter(Boolean))].slice(0, 8);
        const nombres = {}; for (const c of coms) if (c.autor_id && c.autor) nombres[c.autor_id] = c.autor;
        await Promise.race([Promise.all([...ids, ...extra].map((p) => bot.asegurarPerfil(p, nombres[p], true))), new Promise((r) => setTimeout(r, 8000))]);
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'guardar_flujos') {
        try { const f = await flujos.guardar(b.flujos, yo.nombre); return res.status(200).json({ ok: true, flujos: f }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'guardar_producto') {
        const t = String(b.texto || '').replace(/\r\n/g, '\n').trim();
        if (!t) return res.status(400).json({ error: 'El texto esta vacio' });
        if (t.length > 60000) return res.status(400).json({ error: 'Es demasiado largo (maximo 60.000 caracteres)' });
        await store.set('config:producto', { texto: t, por: yo.nombre, ts: ahora() }, 0);
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'probar_ubicacion') {
        const g = ubicacion.geo(String(b.texto || '').slice(0, 200));
        const cc = await comentariosCfg.leer();
        if (!g) return res.status(200).json({ ok: true, encontrado: false });
        if (g.ambiguo) return res.status(200).json({ ok: true, encontrado: true, ambiguo: g.ambiguo.map((id) => ubicacion.infoPais(id)), lugar: g.lugar });
        const f = comentariosCfg.flujoPais(cc, g.pais);
        return res.status(200).json({ ok: true, encontrado: true, pais: ubicacion.infoPais(g.pais), ciudad: g.ciudad, departamento: g.departamento, flujo: !!(f && (f.mensaje || f.prompt || (f.medios || []).some((m) => m.activo))) });
      }
      if (b.accion === 'subir_medio_url') {
        try { return res.status(200).json({ ok: true, ...(await storage.firmarSubida({ nombre: b.nombre, mime: b.mime, size: b.size })) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'generar_variaciones') {
        const t = String(b.texto || '').trim();
        if (!t) return res.status(400).json({ error: 'Escribe primero el mensaje' });
        const max = Math.min(500, Math.max(50, Math.round(Number(b.max)) || 500));
        if (t.length > max) return res.status(400).json({ error: `El mensaje es muy largo (maximo ${max} caracteres)` });
        try { return res.status(200).json({ ok: true, variaciones: await ai.variaciones(t, b.cantidad, max) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'mejorar_instrucciones') {
        const t = String(b.texto || '').trim();
        if (!t) return res.status(400).json({ error: 'Escribe primero lo que quieres que haga el agente' });
        if (t.length > 3000) return res.status(400).json({ error: 'El texto es muy largo' });
        try { return res.status(200).json({ ok: true, texto: await ai.mejorar(t, { nombre: String(b.nombre || '').slice(0, 80), donde: String(b.donde || ''), max: 1500 }) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'guardar_cfg_comentarios') {
        try { const c = await comentariosCfg.guardar(b.cfg, yo.nombre); return res.status(200).json({ ok: true, cfg: c }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'borrar_producto') { await store.borrar('config:producto'); return res.status(200).json({ ok: true }); }
      if (b.accion === 'guardar_ia') {
        try { await ai.guardar({ orden: b.orden, proveedores: b.proveedores }); } catch (e) { return res.status(400).json({ error: e.message }); }
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'probar_ia') {
        try { return res.status(200).json({ ok: true, ...(await ai.probar(b.proveedor)) }); }
        catch (e) { return res.status(200).json({ ok: false, error: String(e.message).slice(0, 250) }); }
      }
      if (['equipo_agregar', 'equipo_editar', 'equipo_eliminar'].includes(b.accion)) {
        try {
          if (b.accion === 'equipo_agregar') await auth.agregar(b);
          if (b.accion === 'equipo_editar') await auth.editar(b);
          if (b.accion === 'equipo_eliminar') await auth.eliminar(b.id);
        } catch (e) { return res.status(400).json({ error: e.message }); }
        return res.status(200).json({ ok: true });
      }
      return res.status(400).json({ error: 'Accion invalida' });
    }
    return res.status(405).end();
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Error interno' });
  }
};
