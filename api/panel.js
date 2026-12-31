const store = require('../lib/store');
const meta = require('../lib/meta');
const ai = require('../lib/ai');
const comentariosCfg = require('../lib/comentarios');
const push = require('../lib/push');
const anuncios = require('../lib/anuncios');
const notiPaises = require('../lib/notipaises');
const flujos = require('../lib/flujos');
const fotoLib = require('../lib/foto');
const mediaLib = require('../lib/media');
const tablero = require('../lib/tablero');
const bot = require('../lib/bot');
const auth = require('../lib/auth');
const storage = require('../lib/storage');
const paginas = require('../lib/paginas');
const waapi = require('../lib/waapi');
const productosLib = require('../lib/productos');
const limiteMeta = require('../lib/limite');
const ctx = require('../lib/ctx');
const fb = require('../lib/fblogin');
const ubicacion = require('../lib/ubicacion');
const apikeys = require('../lib/apikeys');

const ahora = () => new Date().toISOString();
const origenDe = (req) => `https://${(req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || 'localhost'}`;

async function inner(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const b = req.method === 'POST' ? (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}) : {};

    // Login (unica accion sin sesion)
    const cap = require('../lib/captcha');
    const ipCli = String((req.headers && (req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'])) || '').split(',')[0].trim();
    if (req.method === 'POST' && b.accion === 'login') {
      const v = await cap.verificar(b.captcha, ipCli); if (!v.ok) return res.status(400).json({ error: cap.mensaje(v.codigo) });
      const r = await auth.login(b.usuario, b.password);
      if (r.error) return res.status(r.status).json({ error: r.error });
      return res.status(200).json(r);
    }

    if (req.method === 'POST' && b.accion === 'registro') {
      const v = await cap.verificar(b.captcha, ipCli); if (!v.ok) return res.status(400).json({ error: cap.mensaje(v.codigo) });
      try { return res.status(200).json(await auth.registrar({ nombre: b.nombre, email: b.email, password: b.password })); }
      catch (e) { return res.status(400).json({ error: e.message }); }
    }
    // Antes de entrar: que opciones de acceso hay, y el cambio del codigo de Google por la sesion (un solo uso)
    if (req.method === 'POST' && b.accion === 'login_opciones') return res.status(200).json({ google: require('../lib/google').configurado(), captcha: cap.sitekey() });
    if (req.method === 'POST' && b.accion === 'login_google') {
      const r = await require('../lib/google').canjearCodigo(b.codigo);
      return r ? res.status(200).json(r) : res.status(401).json({ error: 'El acceso con Google caducó. Vuelve a intentarlo.' });
    }

    const yo = req._yo !== undefined ? req._yo : await auth.sesion(req);
    if (!yo) return res.status(401).json({ error: 'No autorizado' });
    const admin = yo.rol === 'admin';
    // Lo que es de TODA la plataforma (llaves de la IA y de acceso externo) solo lo maneja el dueno; cada espacio usa la IA compartida
    if (yo.ws && /^(mcp_|guardar_ia$)/.test(String(b.accion || ''))) return res.status(403).json({ error: 'Esto lo administra el dueño de la plataforma' });

    if (req.method === 'GET') {
      const T = { s: Date.now() }; // tiempos por etapa: salen en la cabecera Server-Timing (el panel los muestra en Ajustes > Velocidad)
      // Lecturas que no dependen de nada: se lanzan juntas al empezar (antes eran una espera detras de otra, y cada una cruza hasta la base de datos).
      const pf = (p) => { p.catch(() => {}); return p; }; // evita avisos si una falla antes de usarse; el error igual llega al await
      const dc = require('../lib/datoscliente');
      const pre = {
        ig: pf(require('../lib/instagram').ids().catch(() => [])), rec: pf(require('../lib/recordatorios').leer()),
        imgs: pf(require('../lib/flujopais').leerImagenes().catch(() => ({}))), ad: pf(anuncios.estado().catch(() => null)),
        etq: pf(require('../lib/etiquetasfb').leer()), cuentas: pf(dc.cuentas()),
        ...(admin ? { aia: pf(require('../lib/anunciosia').leer()), fx: pf(require('../lib/flujoexec').cuentas()), px: pf(require('../lib/paisesextra').cargar().catch(() => [])), prods: pf(productosLib.leer()) } : {}),
      };
      const [comentarios, mensajesRaw, pedidos, avisos] = await Promise.all([
        store.lista('log:comentarios', 500).then((c) => comentariosCfg.aplicarLikes(c)).then((c) => anuncios.aplicarPosts(c)), store.lista('log:mensajes', 1000),
        store.lista('log:pedidos', 200), store.lista('log:avisos', 100),
      ]);
      T.listas = Date.now() - T.s;
      // Audios, fotos y archivos del cliente: se entregan con enlace firmado y la transcripcion como texto.
      const mensajes = mensajesRaw.map((m) => {
        if (m.rol === 'bot' || m.rol === 'humano') { const u = mediaLib.leerUrl(m.texto); return u ? { ...m, texto: u.texto, media: { tipo: u.tipo, url: u.url } } : m; }
        if (m.rol !== 'cliente') return m;
        const x = mediaLib.leer(m.texto);
        return x ? { ...m, texto: x.texto, media: { tipo: x.tipo, url: fotoLib.urlMedia(x.id) } } : m;
      });
      // Contactos cuyo chat es viejo (traidos del historial de Messenger): salen en la lista con su ultimo mensaje
      const viejos = await require('../lib/historial').sinMensajesRecientes([...new Set(mensajes.map((m) => m.psid))]).catch(() => []);
      mensajes.push(...viejos.sort((a, b) => (a.ts < b.ts ? 1 : -1)).slice(0, 1500));
      const psids = [...new Set(mensajes.map((m) => m.psid))].slice(0, 200);
      const pausas = {};
      // "Visto" solo importa donde el ultimo mensaje del chat es nuestro (lo mas nuevo va primero): asi no se pide de mas
      const ultimo = {}; for (const m of mensajes) if (!(m.psid in ultimo)) ultimo[m.psid] = m.rol;
      const conVisto = psids.filter((p) => ultimo[p] && ultimo[p] !== 'cliente');
      const ids = [...new Set([...psids, ...comentarios.map((c) => c.autor_id).filter(Boolean)])].slice(0, 300);
      // Pausas, "visto", perfiles y datos reconocidos no dependen entre si: se piden a la vez
      const [humVis, previos, dm] = await Promise.all([
        store.getMany([...psids.map((p) => `humano:${p}`), ...conVisto.map((p) => `visto:${p}`)]),
        store.getMany(ids.map((p) => `perfil:${p}`)),
        dc.mapas(ids, mensajes, pedidos),
      ]);
      const hum = humVis.slice(0, psids.length), visto = humVis.slice(psids.length);
      psids.forEach((p, i) => { pausas[p] = !!hum[i]; });
      const vistos = {}; conVisto.forEach((p, i) => { const v = Number(visto[i]); if (v > 0) vistos[p] = v; }); // hasta que hora vio el cliente tus mensajes
      T.perfiles = Date.now() - T.s - T.listas;
      // Perfiles (nombre y foto): solo se LEEN aqui. Buscarlos en Facebook se hace aparte (POST refrescar_perfiles),
      // porque esperar a Meta aqui hacia que el panel tardara o ni abriera.
      const perfiles = {};
      ids.forEach((p, i) => { const v = previos[i]; if (v && (v.nombre || v.foto)) perfiles[p] = { nombre: v.nombre || '', foto: v.foto && !v.fotoMala ? fotoLib.url(p) : '' }; });
      // Contactos del historial: nombre y foto salen del indice (sin una consulta por persona)
      for (const v of viejos) if (!perfiles[v.psid] && (v._nm || v._f)) perfiles[v.psid] = { nombre: v._nm || '', foto: v._f ? fotoLib.url(v.psid) : '' };
      // Celular y nombre que el bot reconocio en el chat (si los interruptores estan encendidos). El nombre reconocido reemplaza al de Facebook solo aqui en el panel.
      Object.keys(dm.nombres).forEach((p) => { perfiles[p] = { foto: '', ...(perfiles[p] || {}), nombre: dm.nombres[p], reconocido: true }; });
      const sinDatos = ids.filter((p) => !perfiles[p] || !perfiles[p].nombre || !perfiles[p].foto).length;
      // Todo lo que no depende de lo demas se lee a la vez (antes eran ~15 consultas una detras de otra).
      const [tb, perr, apagado, adminDatos, resumenPag, bd, lim, notiP] = await Promise.all([
        tablero.calcular({ ids, mensajes: mensajes.filter((m) => !m._hist), comentarios, pedidos, pausas }),
        sinDatos ? store.get('perfil:error') : null,
        store.get('bot:apagado'),
        admin ? Promise.all([flujos.leerTodo(), tablero.columnas(), ai.producto(), yo.ws ? { orden: [], proveedores: {}, compartida: true } : ai.estado(), comentariosCfg.leer(), comentariosCfg.meta(), auth.visibles(yo), yo.ws ? [] : apikeys.listar(), yo.ws ? [] : apikeys.registro(60)]) : null,
        paginas.resumen(),
        admin ? store.soportaPaginas() : null,
        admin ? limiteMeta.estado().catch(() => null) : null,
        notiPaises.leer().catch(() => ({ activos: notiPaises.DEFECTO })),
      ]);
      T.tablero = Date.now() - T.s - T.listas - T.perfiles;
      const adEst = await pre.ad;
      const etqFb = await pre.etq;
      // Los clientes que una persona movio a la columna de ventas tambien salen en Pedidos.
      const pedidosTodos = [...pedidos, ...tablero.pedidosDelTablero(tb, pedidos, perfiles, dm.telefonos)];
      const out = { igIds: await pre.ig, vistos, recordatorios: { ...(await pre.rec), zonas: require('../lib/recordatorios').ZONAS, topeHoras: 23, topeMedios: require('../lib/recordatorios').MAX_MEDIOS, topeTexto: require('../lib/recordatorios').MAX_TEXTO }, imgPais: await pre.imgs, anuncios: adEst && adEst.error ? { ...adEst, explicacion: require('../lib/errores').explicar(adEst.error) } : adEst, notiPaises: notiP.activos, limiteMeta: lim ? { hasta: lim.hasta, codigo: lim.codigo } : null, version: String(process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7), tablero: tb, comentarios, mensajes, pedidos: pedidosTodos, avisos, pausas, perfiles, telefonos: dm.telefonos, estadosPedido: await require('../lib/pedidoestado').mapa(pedidosTodos), estadosDef: require('../lib/pedidoestado').ESTADOS, datosCuentas: { ...(await pre.cuentas), activos: dm.activos, conTel: Object.keys(dm.telefonos).length, conNombre: Object.keys(dm.nombres).length }, perfilError: admin && perr ? perr : null, sinPerfil: sinDatos, botActivo: !apagado, yo, almacen: store.modo(), ahora: ahora() };
      out.etiquetasFb = { ts: etqFb.ts || 0, mapa: etqFb.mapa || {}, error: etqFb.error || '', fuente: etqFb.fuente || '' };
      if (admin) {
        let [fl, colsF, prod, iaEst, cfgC, cfgMeta, eq, llavesMcp, regMcp] = adminDatos; let ordenado = false;
        // Una sola carpeta por pais: si quedan carpetas sueltas (Libre, WhatsApp...) se juntan solas, sin tocar lo que esta apagado
        try {
          const fpO = require('../lib/flujopais');
          if (fl && fpO.necesitaOrden(fl)) { await pre.px; ordenado = true; await fpO.ordenarCarpetas('orden automatico'); fl = await require('../lib/flujos').leerTodo(); }
        } catch (e) { console.error('[carpetas] no se pudo ordenar:', e.message); }
        out.anunciosIA = { ...(await pre.aia), topes: require('../lib/anunciosia').TOPES };
        out.flujos = fl; out.waPais = require('../lib/flujopais').whatsappDe(fl && fl.flujos); out.flujoCuentas = await pre.fx; await (ordenado ? require('../lib/paisesextra').cargar().catch(() => []) : pre.px); out.paisesFlujo = [...ubicacion.paisesBase(), ...ubicacion.personalizados(), ...ubicacion.extras().filter((x) => !ubicacion.personalizados().some((c) => c.id === x.id))]; out.paisesOtros = [...ubicacion.extras(), ...ubicacion.personalizados()].filter((x, i, a2) => a2.findIndex((y) => y.id === x.id) === i && !productosLib.PAISES.some((q) => q[0] === x.id)); out.columnasFlujo = colsF; out.producto = prod; out.ia = iaEst; out.productos = { ...(await pre.prods), topes: productosLib.TOPES, paises: productosLib.PAISES };
        out.cfgComentarios = { cfg: cfgC, meta: cfgMeta, recomendado: comentariosCfg.RECOMENDADO, plantillas: comentariosCfg.AGENTES_PLANTILLA, topes: comentariosCfg.TOPES, paises: comentariosCfg.PAISES, catalogo: ubicacion.catalogo(), extras: ubicacion.extras() };
        out.equipo = eq.map(auth.publico);
        out.mcp = { url: `${origenDe(req)}/api/mcp`, llaves: llavesMcp, registro: regMcp, permisos: apikeys.PERMISOS, presets: apikeys.PRESETS, orden: apikeys.ORDEN, max: apikeys.MAX_LLAVES };
      }
      out.espacio = { propio: !!yo.ws, id: yo.ws || '' };
      if (!yo.ws && admin) out.correosAdmin = auth.correosAdmin(); // correos que entran como dueño (variable ADMIN_EMAILS): el dueño debe poder verlos
      out.paginas = resumenPag;
      out.paginaActual = ctx.pagina() || paginas.principalId();
      if (admin) {
        out.fb = { appId: process.env.META_APP_ID || '', listo: fb.listo(), faltan: [!process.env.META_APP_ID && 'META_APP_ID', !process.env.META_APP_SECRET && 'META_APP_SECRET'].filter(Boolean), redirect: `${origenDe(req)}/api/fb/callback`, bd: bd.ok, sql: bd.ok ? '' : store.SQL_PAGINAS, permisos: fb.PERMISOS, loginEmpresas: !!process.env.META_LOGIN_CONFIG_ID };
      }
      T.total = Date.now() - T.s;
      res.setHeader('Server-Timing', Object.entries(T).filter(([k]) => k !== 's').map(([k, v]) => `${k};dur=${v}`).join(', '));
      return res.status(200).json(out);
    }

    if (req.method === 'POST') {
      const texto = String(b.texto || '').slice(0, 2000);

      if (b.accion === 'responder_comentario' && b.comment_id && texto) {
        meta.comprobar(await meta.responderComentario(b.comment_id, texto));
        await store.push('log:comentarios', { comment_id: b.comment_id, accion: 'manual', respuesta: texto, manual: true, por: yo.nombre, ts: ahora() });
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'ocultar_comentario' && b.comment_id) {
        meta.comprobar(await meta.ocultarComentario(b.comment_id));
        await store.push('log:comentarios', { comment_id: b.comment_id, accion: 'ocultar', oculto: true, manual: true, por: yo.nombre, ts: ahora() });
        return res.status(200).json({ ok: true });
      }
      // Plantillas aprobadas de WhatsApp (para escribirle a un cliente despues de las 24 horas)
      if (b.accion === 'wa_plantillas') {
        try { return res.status(200).json({ ok: true, plantillas: await waapi.plantillas() }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'wa_enviar_plantilla') {
        const psid = String(b.psid || '').slice(0, 60);
        if (!waapi.esWA(psid)) return res.status(400).json({ error: 'Las plantillas son solo para chats de WhatsApp' });
        const lista = await waapi.plantillas().catch((e) => { throw e; });
        const t = lista.find((x) => x.name === String(b.name || '') && x.language === String(b.language || x.language));
        if (!t) return res.status(400).json({ error: 'Esa plantilla ya no está aprobada' });
        if (!t.soportada) return res.status(400).json({ error: 'Esta plantilla lleva foto, video o un enlace con variable; todavía no se puede enviar desde el panel' });
        const vars = (Array.isArray(b.vars) ? b.vars : []).map((x) => String(x == null ? '' : x).trim());
        if (vars.length !== t.vars || vars.some((x) => !x)) return res.status(400).json({ error: `Completa los ${t.vars} dato${t.vars === 1 ? '' : 's'} de la plantilla` });
        meta.comprobar(await waapi.enviarPlantilla(psid, { name: t.name, language: t.language, vars }));
        const texto = t.cuerpo.replace(/\{\{(\d+)\}\}/g, (m, n) => vars[Number(n) - 1] || m);
        await store.push('log:mensajes', { psid, rol: 'humano', texto: `📋 ${texto}`.slice(0, 1900), por: yo.nombre, ts: ahora() });
        await require('../lib/pausa').pausar(psid);
        return res.status(200).json({ ok: true });
      }
      // Nota interna del chat: la ve el equipo (fondo amarillo), no sale al cliente y no apaga el bot
      if (b.accion === 'nota_chat') {
        const t = String(b.texto || '').trim().slice(0, 1500), psid = String(b.psid || '').slice(0, 60);
        if (!psid || !t) return res.status(400).json({ error: 'Escribe la nota' });
        await require('../lib/notas').poner(psid, { titulo: '📝 Nota del equipo', texto: t, por: yo.nombre });
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'enviar_mensaje' && b.psid && (texto || (Array.isArray(b.imagenes) && b.imagenes.length))) {
        // Fotos: solo las que el panel subio a nuestro almacenamiento (maximo 5 por envio), antes del texto
        const fotos = (Array.isArray(b.imagenes) ? b.imagenes : []).map(String).filter((u) => storage.esPropia(u)).slice(0, 5);
        if (!texto && !fotos.length) return res.status(400).json({ error: 'No se pudo usar esa foto. Súbela otra vez.' });
        for (const url of fotos) {
          meta.comprobar(await meta.enviarAdjunto(b.psid, 'imagen', url));
          await store.push('log:mensajes', { psid: b.psid, rol: 'humano', texto: mediaLib.marcarUrl('imagen', url), por: yo.nombre, ts: ahora() });
        }
        if (texto) {
          meta.comprobar(await meta.enviarMensaje(b.psid, texto));
          await store.push('log:mensajes', { psid: b.psid, rol: 'humano', texto, por: yo.nombre, ts: ahora() });
        }
        await require('../lib/pausa').pausar(b.psid); // escribirle tu al cliente apaga el bot en ese chat hasta que lo enciendas
        return res.status(200).json({ ok: true, fotos: fotos.length });
      }
      if (b.accion === 'procesar_recordatorios') {
        const r = await require('../lib/bot').procesarRecordatorios().catch((e) => ({ error: e.message }));
        if (admin) require('../lib/etiquetasfb').sincronizar().catch(() => {});
        return res.status(200).json({ ok: true, ...r });
      }
      if (b.accion === 'historial_paso') {
        const h = require('../lib/historial');
        const r = await h.paso({ reiniciar: !!b.reiniciar }).catch((e) => ({ error: e.message }));
        return res.status(200).json({ ok: true, estado: r, error: r.error ? require('../lib/errores').explicar(r.error) : undefined, detalle: r.error });
      }
      if (b.accion === 'historial_estado') {
        const h = require('../lib/historial');
        return res.status(200).json({ ok: true, estado: await h.estadoCompleto() });
      }
      if (b.accion === 'chat_historial') {
        // Todo el historial de UNA persona (el panel solo trae lo mas reciente de todos los chats)
        const psid = String(b.psid || '').slice(0, 60);
        if (!psid) return res.status(400).json({ error: 'Falta la persona' });
        const raw = (await store.listaPor('log:mensajes', 'psid', psid, 2000)).filter((m) => m && m.ts);
        const mensajes = raw.map((m) => {
          if (m.rol === 'bot' || m.rol === 'humano') { const u = mediaLib.leerUrl(m.texto); return u ? { ...m, texto: u.texto, media: { tipo: u.tipo, url: u.url } } : m; }
          if (m.rol !== 'cliente') return m;
          const x = mediaLib.leer(m.texto);
          return x ? { ...m, texto: x.texto, media: { tipo: x.tipo, url: fotoLib.urlMedia(x.id) } } : m;
        });
        return res.status(200).json({ ok: true, mensajes });
      }
      if (b.accion === 'sync_etiquetas') {
        const r = await require('../lib/etiquetasfb').sincronizar({ forzar: true }).catch((e) => ({ error: e.message, mapa: {} }));
        return res.status(200).json({ ok: true, ts: r.ts, total: r.total, fuente: r.fuente, error: r.error ? require('../lib/errores').explicar(r.error) : undefined, detalle: r.error });
      }
      if (b.accion === 'sync_anuncios') {
        const r = await require('../lib/bot').sincronizarAnuncios({ forzar: !!b.forzar && admin });
        return res.status(200).json({ ok: true, ...r, error: r.error ? require('../lib/errores').explicar(r.error) : undefined, detalle: r.error });
      }
      if (b.accion === 'push_info') {
        const ep = String(b.endpoint || '');
        return res.status(200).json({ ok: true, clave: await push.clavePublica(), ...(await push.estado(ep)) });
      }
      if (b.accion === 'push_suscribir') {
        try { const n = await push.suscribir(b.sub, yo.nombre, b.aparato); return res.status(200).json({ ok: true, total: n }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'push_quitar') { const n = await push.quitar(String(b.endpoint || '')); return res.status(200).json({ ok: true, total: n }); }
      if (b.accion === 'push_probar') {
        const r = await push.notificar({ titulo: '🔔 Notificaciones activas', cuerpo: 'Así te llegarán los avisos de MILCHATS al celular.', url: '/panel?tab=avisos', tag: 'prueba' });
        return res.status(200).json({ ok: true, ...r });
      }
      if (b.accion === 'bot_estado') {
        if (b.activo) await store.borrar('bot:apagado'); else await store.set('bot:apagado', { por: yo.nombre, ts: ahora() }, 0);
        return res.status(200).json({ ok: true, botActivo: !!b.activo });
      }
      if (b.accion === 'pausar' && b.psid) { await require('../lib/pausa').pausar(b.psid); return res.status(200).json({ ok: true }); }
      if (b.accion === 'reanudar' && b.psid) { await require('../lib/pausa').reanudar(b.psid); return res.status(200).json({ ok: true }); }

      // ---- solo administradores ----
      const soloAdmin = ['velocidad', 'capi_estado', 'capi_conectar', 'capi_desconectar', 'capi_probar', 'instagram_estado', 'instagram_probar', 'wa_api_estado', 'wa_api_conectar', 'wa_api_probar', 'wa_api_quitar', 'wa_api_desconectar', 'dropi_vincular', 'reparar_errores', 'historial_paso', 'guardar_respuestas', 'dropi_estado', 'dropi_conectar', 'dropi_desconectar', 'dropi_listar', 'dropi_detalle', 'dropi_plantillas', 'dropi_mejorar_plantilla', 'dropi_enviar_messenger', 'recoger_datos', 'arreglar_config', 'crear_flujo_defecto', 'agregar_pais', 'guardar_excepcion', 'guardar_whatsapp_pais', 'guardar_anuncios_ia', 'guardar_recordatorios', 'producto_a_flujo', 'mejorar_prompt_pais', 'guardar_imagenes_pais', 'llevar_a_flujo', 'mejorar_respuesta', 'guardar_faq', 'guardar_precio_pais', 'mejorar_precio', 'guardar_noti_paises', 'guardar_columnas', 'refrescar_perfiles', 'quitar_comentarios', 'guardar_flujos', 'guardar_producto', 'guardar_productos', 'borrar_producto', 'guardar_cfg_comentarios', 'generar_variaciones', 'subir_medio_url', 'probar_ubicacion', 'fb_login_url', 'fb_token', 'fb_candidatas', 'fb_conectar', 'pagina_quitar', 'pagina_renombrar', 'pagina_revisar', 'mejorar_instrucciones', 'masivo_comentarios', 'generar_flujo', 'transcribir_audio', 'guardar_ia', 'probar_ia', 'equipo_agregar', 'equipo_editar', 'equipo_eliminar', 'mcp_crear', 'mcp_permisos', 'mcp_revocar'];
      if (soloAdmin.includes(b.accion) && !admin) return res.status(403).json({ error: 'Solo el administrador puede hacer esto' });

      if (b.accion === 'mover_pais') {
        try { await tablero.moverPais(b.id, b.pais); return res.status(200).json({ ok: true }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'mover_cliente') {
        try { await tablero.mover(b.id, b.col); return res.status(200).json({ ok: true }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'guardar_noti_paises') {
        return res.status(200).json({ ok: true, ...(await notiPaises.guardar(b.activos)) });
      }
      if (b.accion === 'guardar_columnas') {
        try { await tablero.guardarColumnas(b.columnas); return res.status(200).json({ ok: true }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'reparar_errores') {
        // Con los permisos ya aprobados: olvida los fallos viejos, vuelve a pedir nombres y fotos y dice la causa REAL si sigue fallando
        await require('../lib/limite').liberar();
        await store.borrar('perfil:error').catch(() => {});
        const ids = [...new Set((await store.lista('log:mensajes', 400)).map((m) => m.psid))].slice(0, 40);
        const previos = await store.getMany(ids.map((p) => `perfil:${p}`));
        const reintentar = ids.filter((p, i) => { const v = previos[i]; return !v || v.fallo || !v.nombre || !v.foto; });
        for (const p of reintentar) { const v = previos[ids.indexOf(p)]; if (v && v.fallo) await store.borrar(`perfil:${p}`).catch(() => {}); }
        const coms = await store.lista('log:comentarios', 200);
        const nombres = {}; for (const c of coms) if (c.autor_id && c.autor) nombres[c.autor_id] = c.autor;
        const ok = [];
        await Promise.race([Promise.all(reintentar.slice(0, 14).map(async (p) => { const r = await bot.asegurarPerfil(p, nombres[p], true); if (r && !r.fallo && (r.nombre || r.foto)) ok.push(p); })), new Promise((r) => setTimeout(r, 9000))]);
        const err = await store.get('perfil:error');
        const permisos = await require('../lib/permisostoken').revisar(meta.tokenActual ? meta.tokenActual() : (ctx.token() || (ctx.ws() ? '' : process.env.PAGE_ACCESS_TOKEN)));
        return res.status(200).json({ ok: true, permisos, revisados: Math.min(reintentar.length, 14), arreglados: ok.length, quedan: Math.max(0, reintentar.length - ok.length), error: err ? require('../lib/errores').explicar(err.msg) : undefined, detalle: err && err.msg });
      }
      if (b.accion === 'refrescar_perfiles') {
        const ids = [...new Set((await store.lista('log:mensajes', 300)).map((m) => m.psid))].slice(0, 12);
        const coms = await store.lista('log:comentarios', 200);
        const extra = [...new Set(coms.map((c) => c.autor_id).filter(Boolean))].slice(0, 8);
        const nombres = {}; for (const c of coms) if (c.autor_id && c.autor) nombres[c.autor_id] = c.autor;
        await Promise.race([Promise.all([...ids, ...extra].map((p) => bot.asegurarPerfil(p, nombres[p], true))), new Promise((r) => setTimeout(r, 8000))]);
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'estado_pedido') {
        const pe = require('../lib/pedidoestado');
        if (!b.psid || !b.ts) return res.status(400).json({ error: 'Falta el pedido' });
        try { await pe.poner(String(b.psid), String(b.ts), String(b.estado), yo.nombre || 'manual'); } catch (e) { return res.status(400).json({ error: e.message }); }
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'recoger_datos') {
        // Boton "Buscar en chats anteriores": lee los chats guardados y reconoce celulares y/o nombres.
        const dc = require('../lib/datoscliente'), ac = await dc.activos();
        if (b.que === 'estado') {
          if (!ac.estado) return res.status(400).json({ error: 'Primero enciende «Reconocer el estado de los pedidos».' });
          const r = await require('../lib/pedidoestado').recorrer(await store.lista('log:mensajes', 1000), await store.lista('log:pedidos', 200));
          for (let i = 0; i < r.cambios; i++) await dc.sumar('estado');
          return res.status(200).json({ ok: true, ...r, cuentas: await dc.cuentas() });
        }
        const cual = b.que === 'nombre' ? 'nombre' : b.que === 'tel' ? 'tel' : '';
        if (cual === 'tel' && !ac.tel) return res.status(400).json({ error: 'Primero enciende «Recoger el número de celular».' });
        if (cual === 'nombre' && !ac.nombre) return res.status(400).json({ error: 'Primero enciende «Reconocer el nombre».' });
        const msgs = await store.lista('log:mensajes', 1000);
        const r = await dc.recorrer(msgs, cual, await dc.paisesDe(msgs.map((m) => m && m.psid)));
        return res.status(200).json({ ok: true, ...r, cuentas: await dc.cuentas() });
      }
      if (b.accion === 'guardar_flujos') {
        try {
          // El editor trabaja con una copia: si otro lugar creo un flujo despues (el WhatsApp de un pais, uno del producto...), esa copia vieja
          // NO debe borrarlo. Solo se borra lo que el editor ya conocia ("vistos") y quito a proposito.
          const ent = b.flujos;
          if (Array.isArray(b.vistos) && ent && Array.isArray(ent.flujos)) {
            const vistos = new Set(b.vistos.map(String)), actual = await flujos.leerTodo();
            const idsF = new Set(ent.flujos.map((f) => f && f.id)), idsC = new Set((ent.carpetas || []).map((c) => c && c.id));
            for (const f of actual.flujos) if (!idsF.has(f.id) && !vistos.has('f:' + f.id)) ent.flujos.push(f);
            for (const c of actual.carpetas) if (!idsC.has(c.id) && !vistos.has('c:' + c.id)) (ent.carpetas = ent.carpetas || []).push(c);
          }
          const r = await flujos.guardarSeguro(ent, yo.nombre); return res.status(200).json({ ok: true, flujos: r.flujos, apagados: r.apagados });
        }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'guardar_productos') {
        try { await productosLib.guardar({ items: b.items, respuesta: b.respuesta, asistente: b.asistente, asistentePais: b.asistentePais }, yo.nombre); } catch (e) { return res.status(400).json({ error: e.message }); }
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'guardar_producto') {
        const t = String(b.texto || '').replace(/\r\n/g, '\n').trim();
        if (!t) return res.status(400).json({ error: 'El texto esta vacio' });
        if (t.length > 60000) return res.status(400).json({ error: 'Es demasiado largo (maximo 60.000 caracteres)' });
        await store.set('config:producto', { texto: t, por: yo.nombre, ts: ahora() }, 0);
        return res.status(200).json({ ok: true });
      }
      // ---- Paginas y Business Managers ----
      if (b.accion === 'fb_login_url') {
        if (!fb.listo()) return res.status(400).json({ error: 'Faltan META_APP_ID y META_APP_SECRET en Vercel' });
        const state = fb.nonce(), origin = origenDe(req);
        await store.set(`fb:state:${state}`, { usuario: yo.usuario, origin }, 600);
        return res.status(200).json({ ok: true, url: fb.urlLogin({ origin, state }) });
      }
      if (b.accion === 'fb_token') {
        // Otra forma de conectar: se pega un token de usuario (del Explorador de la API). No se guarda: solo se usa
        // para traer las paginas de esa persona; despues se elige igual que con "Continuar con Facebook".
        if (!fb.listo()) return res.status(400).json({ error: 'Faltan META_APP_ID y META_APP_SECRET en Vercel' });
        const tk = String(b.token || '').trim();
        if (tk.length < 30 || tk.length > 1500 || /\s/.test(tk)) return res.status(400).json({ error: 'Ese no parece un token. Copia el texto largo que empieza con EAA… completo, sin espacios.' });
        try {
          const largo = await fb.tokenLargo(tk);
          const lista = await fb.paginasDe(largo);
          if (!lista.length) return res.status(400).json({ error: 'Facebook no devolvio ninguna pagina con ese token. Al generarlo, marca los permisos, y en la ventana de Facebook elige tu Business Manager y marca la pagina. Revisa tambien que esa cuenta tenga un rol en la app.' });
          const nonce = fb.nonce();
          await store.set(`fb:cand:${nonce}`, { usuario: yo.usuario, persona: await fb.persona(largo), paginas: lista, ts: Date.now() }, 900);
          return res.status(200).json({ ok: true, nonce });
        } catch (e) {
          const msg = String(e.message || e);
          if (/\(#(4|17|32|613)\)|request limit/i.test(msg)) return res.status(429).json({ error: 'Facebook limitó tu app por exceso de consultas por hora (#4). No es culpa del token. Espera unos 30 a 60 minutos y vuelve a pulsar Buscar mis páginas.' });
          return res.status(400).json({ error: 'Facebook no acepto ese token: ' + msg.slice(0, 200) });
        }
      }
      if (b.accion === 'fb_candidatas') {
        const c = await store.get(`fb:cand:${String(b.nonce || '')}`);
        if (!c || c.usuario !== yo.usuario) return res.status(400).json({ error: 'La sesion de Facebook caduco. Pulsa Conectar con Facebook otra vez.' });
        const ya = new Set([paginas.principalId(), ...(await paginas.listar()).map((x) => x.id)]);
        return res.status(200).json({ ok: true, persona: c.persona, paginas: c.paginas.map(({ token, ...x }) => ({ ...x, ya: ya.has(x.id) })) });
      }
      if (b.accion === 'fb_conectar') {
        const c = await store.get(`fb:cand:${String(b.nonce || '')}`);
        if (!c || c.usuario !== yo.usuario) return res.status(400).json({ error: 'La sesion de Facebook caduco. Pulsa Conectar con Facebook otra vez.' });
        const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(String))].slice(0, 20);
        if (!ids.length) return res.status(400).json({ error: 'Marca al menos una pagina' });
        const bd = await store.soportaPaginas();
        if (!bd.ok) return res.status(400).json({ error: 'Antes de conectar otra pagina, corre este SQL en Supabase (SQL Editor):\n' + store.SQL_PAGINAS, sql: store.SQL_PAGINAS });
        const resultados = [];
        for (const id of ids) {
          const cand = c.paginas.find((x) => x.id === id);
          if (!cand) { resultados.push({ id, ok: false, error: 'No esta en la lista' }); continue; }
          if (id === paginas.principalId()) {
            // La pagina principal: el acceso nuevo de Facebook reemplaza al de Vercel (que puede ser viejo y sin los permisos nuevos)
            try { const v = await fb.verificar(id, cand.token); const sus = await fb.suscribir(id, cand.token); await paginas.guardarTokenPrincipal(cand.token); resultados.push({ id, nombre: v.nombre || cand.nombre, ok: true, principal: true, suscrita: sus.suscrita, campos: sus.campos }); }
            catch (e) { resultados.push({ id, nombre: cand.nombre, ok: false, error: e.message }); }
            continue;
          }
          try {
            const v = await fb.verificar(id, cand.token);
            const sus = await fb.suscribir(id, cand.token);
            await paginas.agregar({ id, nombre: v.nombre || cand.nombre, token: cand.token, foto: v.foto || cand.foto, bm: cand.bm, por: yo.nombre });
            resultados.push({ id, nombre: v.nombre || cand.nombre, ok: true, suscrita: sus.suscrita, campos: sus.campos });
          } catch (e) { resultados.push({ id, nombre: cand.nombre, ok: false, error: e.message }); }
        }
        if (resultados.every((r) => r.ok || /principal/.test(r.error || ''))) await store.borrar(`fb:cand:${String(b.nonce)}`);
        return res.status(200).json({ ok: true, resultados });
      }
      if (b.accion === 'pagina_quitar') {
        if (String(b.id) === paginas.principalId()) return res.status(400).json({ error: 'La pagina principal se quita cambiando las variables de Vercel' });
        try { await paginas.quitar(b.id); } catch (e) { return res.status(400).json({ error: e.message }); }
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'pagina_renombrar') {
        try { await paginas.renombrar(b.id, b.nombre); } catch (e) { return res.status(400).json({ error: e.message }); }
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'pagina_revisar') {
        const lista = await paginas.listar(), p = lista.find((x) => x.id === String(b.id));
        const token = p ? p.token : (String(b.id) === paginas.principalId() ? await paginas.tokenDe(b.id) : '');
        if (!token) return res.status(400).json({ error: 'Esa pagina no esta conectada' });
        try {
          const v = await fb.verificar(String(b.id), token);
          let sus = { suscrita: false, campos: [] };
          try { sus = b.reparar ? await fb.suscribir(String(b.id), token) : await fb.revisarSuscripcion(String(b.id), token); } catch (e) { sus.error = e.message; }
          if (String(b.id) === paginas.principalId()) await paginas.guardarPrincipal({ nombre: v.nombre, foto: v.foto });
          const permisos = await require('../lib/permisostoken').revisar(token);
          return res.status(200).json({ ok: true, tokenOk: true, nombre: v.nombre, suscrita: sus.suscrita, lecturas: sus.lecturas, campos: sus.campos, error: sus.error || '', permisos });
        } catch (e) { return res.status(200).json({ ok: true, tokenOk: false, error: e.message }); }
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
      if (b.accion === 'masivo_comentarios') {
        // Me gusta o respuesta (publica o privada) a varios comentarios. El panel manda de a pocos para no pasar el tiempo limite.
        const tipo = ['like', 'responder', 'privado'].includes(b.tipo) ? b.tipo : '';
        if (!tipo) return res.status(400).json({ error: 'Acción no válida' });
        const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(String))].slice(0, 6);
        if (!ids.length) return res.status(400).json({ error: 'No hay comentarios seleccionados' });
        const textos = (Array.isArray(b.textos) ? b.textos : []).map((t) => String(t || '').replace(/\r\n/g, '\n').trim()).filter(Boolean).slice(0, 8);
        if (tipo !== 'like' && !textos.length) return res.status(400).json({ error: 'Escribe el mensaje que se enviará' });
        if (textos.some((t) => t.length > 1900)) return res.status(400).json({ error: 'Un mensaje supera 1900 caracteres' });
        // solo comentarios que de verdad llegaron a esta pagina
        const conocidos = {};
        for (const c of (await store.lista('log:comentarios', 500)).reverse()) conocidos[c.comment_id] = { ...(conocidos[c.comment_id] || {}), ...Object.fromEntries(Object.entries(c).filter(([k, v]) => v != null && (k !== 'ts' || !conocidos[c.comment_id]))) };
        const out = [];
        for (let i = 0; i < ids.length; i++) {
          const id = ids[i], c = conocidos[id];
          if (!c) { out.push({ id, ok: false, error: 'No es un comentario de esta página' }); continue; }
          if (!(await store.primeraVez(`mas:${tipo}:${id}`, 600))) { out.push({ id, ok: false, saltado: true, error: 'Ya se hizo hace un momento' }); continue; }
          try {
            if (tipo === 'like') {
              meta.comprobar(await meta.darMeGusta(id));
              await comentariosCfg.anotarLike(id, 'si');
              await store.push('log:comentarios', { comment_id: id, me_gusta: 'si', por: yo.nombre }).catch(() => {});
            } else {
              const t = flujos.rellenar(textos[Math.floor(Math.random() * textos.length)], { nombre: c.autor });
              if (!t) throw new Error('El mensaje quedó vacío');
              if (tipo === 'responder') {
                meta.comprobar(await meta.responderComentario(id, t));
                await store.push('log:comentarios', { comment_id: id, accion: 'manual', respuesta: t, manual: true, por: yo.nombre });
                if (b.conLike) { try { meta.comprobar(await meta.darMeGusta(id)); await comentariosCfg.anotarLike(id, 'si'); await store.push('log:comentarios', { comment_id: id, me_gusta: 'si', por: yo.nombre }).catch(() => {}); } catch (e) { await store.push('log:comentarios', { comment_id: id, me_gusta: 'error: ' + String(e.message).slice(0, 120) }); } }
              } else {
                meta.comprobar(await meta.mensajePrivadoDesdeComentario(id, t));
                if (c.autor_id) await store.push('log:mensajes', { psid: c.autor_id, rol: 'bot', texto: t, ts: ahora() }).catch(() => {});
                await store.push('log:comentarios', { comment_id: id, accion: 'privado', privado: t, manual: true, por: yo.nombre });
                if (c.autor_id) {
                  const hist = (await store.get(`hist:${c.autor_id}`)) || [];
                  bot.agregar(hist, 'user', `[Comento en la publicacion]: ${c.texto || ''}`); bot.agregar(hist, 'assistant', t);
                  await store.set(`hist:${c.autor_id}`, hist, 30 * 86400);
                }
              }
            }
            out.push({ id, ok: true });
          } catch (e) {
            if (tipo === 'like') { const mg = 'error: ' + String(e.message).slice(0, 120); await comentariosCfg.anotarLike(id, mg); await store.push('log:comentarios', { comment_id: id, me_gusta: mg }).catch(() => {}); }
            const ex = e && e.meta ? require('../lib/errores').explicar(e.message) : null;
            out.push({ id, ok: false, error: ex ? ex.titulo : String(e.message).slice(0, 160), detalle: ex ? ex.detalle : undefined });
          }
          if (i < ids.length - 1) await new Promise((r) => setTimeout(r, 450)); // sin prisa: Facebook no quiere rafagas
        }
        return res.status(200).json({ ok: true, resultados: out });
      }
      if (b.accion === 'quitar_comentarios') {
        const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(String))].filter((x) => x && x.length <= 80).slice(0, 100);
        if (!ids.length) return res.status(400).json({ error: 'Elige al menos un comentario' });
        let n = 0;
        for (const id of ids) n += await store.quitarLog('log:comentarios', 'comment_id', id);
        return res.status(200).json({ ok: true, quitados: n });
      }
      if (b.accion === 'generar_flujo') {
        try { const r = await require('../lib/flujoia').generar(b.descripcion); return res.status(200).json({ ok: true, ...r }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'transcribir_audio') {
        const b64 = String(b.audio || '');
        if (!b64 || b64.length > 3500000) return res.status(400).json({ error: 'El audio está vacío o es muy largo (máximo 1 minuto)' });
        const t = await ai.transcribir(Buffer.from(b64, 'base64'), String(b.mime || 'audio/webm').slice(0, 60), 'Un dueño de tienda online dicta en español cómo quiere que sea una conversación automática de ventas por Messenger: palabras clave, mensajes, preguntas, países, ciudades, tableros.');
        if (!t.texto) return res.status(400).json({ error: t.error || 'No se entendió el audio. Habla más cerca del micrófono o escríbelo.' });
        return res.status(200).json({ ok: true, texto: t.texto });
      }
      if (b.accion === 'generar_variaciones') {
        const t = String(b.texto || '').trim();
        if (!t) return res.status(400).json({ error: 'Escribe primero el mensaje' });
        const max = Math.min(500, Math.max(50, Math.round(Number(b.max)) || 500));
        if (t.length > max) return res.status(400).json({ error: `El mensaje es muy largo (maximo ${max} caracteres)` });
        try { return res.status(200).json({ ok: true, variaciones: await ai.variaciones(t, b.cantidad, max) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'mejorar_precio') {
        const pais = String(b.pais || '');
        if (!productosLib.PAISES.some((x) => x[0] === pais)) return res.status(400).json({ error: 'Elige el país' });
        try { return res.status(200).json({ ok: true, ...(await ai.mejorarPrecio({ producto: String(b.producto || '').slice(0, 80), pais, precio: String(b.precio || '').slice(0, 400), envio: String(b.envio || '').slice(0, 400), lugar: String(b.lugar || '').slice(0, 80) })) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      // Guarda el precio y el envio de UN pais en un producto, sin abrir la pantalla de Producto (se usa desde los avisos)
      if (b.accion === 'guardar_precio_pais') {
        const pais = String(b.pais || ''), precio = String(b.precio || '').trim(), envio = String(b.envio || '').trim();
        if (!productosLib.PAISES.some((x) => x[0] === pais)) return res.status(400).json({ error: 'Elige el país' });
        if (!precio) return res.status(400).json({ error: 'Escribe el precio' });
        if (precio.length > productosLib.TOPES.precio || envio.length > productosLib.TOPES.envio) return res.status(400).json({ error: `Máximo ${productosLib.TOPES.precio} caracteres en cada campo` });
        try {
          const cfg = await productosLib.leer();
          const it = cfg.items.find((x) => x.id === b.producto_id) || cfg.items.find((x) => x.activo) || cfg.items[0];
          if (!it) return res.status(400).json({ error: 'Primero crea un producto en la sección Producto' });
          const poner = (lista, texto) => [...(lista || []).filter((x) => x.pais !== pais), ...(texto ? [{ pais, texto }] : [])];
          it.precios = poner(it.precios, precio);
          if (envio) it.envio = poner(it.envio, envio);
          await productosLib.guardar({ items: cfg.items, respuesta: cfg.respuesta, asistente: cfg.asistente }, yo.nombre);
          return res.status(200).json({ ok: true, producto: it.nombre, producto_id: it.id });
        } catch (e) { return res.status(400).json({ error: e.message }); }
      }
      // "Llevar a flujo": crea o actualiza el flujo de ese pais con la respuesta (carpeta del pais, Inicio solo para sus clientes)
      if (b.accion === 'llevar_a_flujo') {
        try {
          const r = await require('../lib/flujopais').agregarRespuesta({ pais: b.pais, pregunta: b.pregunta, palabras: b.palabras, respuesta: b.respuesta }, yo.nombre);
          return res.status(200).json({ ok: true, ...r });
        } catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'agregar_pais') {
        try { const r = await require('../lib/paisesextra').agregar({ nombre: b.nombre, bandera: b.bandera }, yo.nombre); return res.status(200).json({ ok: true, id: r.id, pais: ubicacion.infoPais(r.id) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'guardar_whatsapp_pais') {
        try { return res.status(200).json({ ok: true, ...(await require('../lib/flujopais').guardarWhatsapp({ pais: b.pais, activo: !!b.activo, numero: b.numero, boton: b.boton, texto: b.texto, texto_wa: b.texto_wa }, yo.nombre)) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'guardar_excepcion') {
        try { return res.status(200).json({ ok: true, ...(await require('../lib/flujopais').agregarExcepcion({ pais: b.pais, palabras: b.palabras, respuesta: b.respuesta }, yo.nombre)) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'guardar_anuncios_ia') {
        try { const an = require('../lib/anunciosia'); return res.status(200).json({ ok: true, anunciosIA: { ...(await an.guardar(b.config, yo.nombre)), topes: an.TOPES } }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      // Almacenamiento de mensajes (respuestas rapidas con fotos): todos los que atienden el chat las leen; solo el administrador las edita
      if (b.accion === 'respuestas_listar') {
        try { return res.status(200).json({ ok: true, ...(await require('../lib/respuestas').leer()) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'guardar_respuestas') {
        try { return res.status(200).json({ ok: true, ...(await require('../lib/respuestas').guardar(b.items, yo.nombre)) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'guardar_recordatorios') {
        try { return res.status(200).json({ ok: true, recordatorios: await require('../lib/recordatorios').guardar(b.config, yo.nombre) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      // Deja UNA carpeta por pais (con su color e icono): junta las de WhatsApp y Libre en la del pais
      if (b.accion === 'ordenar_carpetas') {
        try { await require('../lib/paisesextra').cargar().catch(() => []); return res.status(200).json({ ok: true, ...(await require('../lib/flujopais').ordenarCarpetas(yo.nombre)) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      // Crea el flujo por defecto (Inicio del tablero -> Agente) en la carpeta de un pais, o de todos los que aun no tienen flujo
      if (b.accion === 'crear_flujo_defecto') {
        try {
          const fp = require('../lib/flujopais');
          let paises = Array.isArray(b.paises) ? b.paises.slice(0, 30).map(String) : [b.pais]; // el panel manda solo los paises que muestra
          if (b.todos && !Array.isArray(b.paises)) { await require('../lib/paisesextra').cargar().catch(() => []); paises = [...ubicacion.paisesBase(), ...ubicacion.personalizados(), ...ubicacion.extras()].map((p) => p.id).filter((x, i, a2) => a2.indexOf(x) === i); }
          const hechos = [];
          for (const pais of paises) hechos.push(await fp.flujoDefecto({ pais }, yo.nombre));
          return res.status(200).json({ ok: true, hechos });
        } catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'producto_a_flujo') {
        try { return res.status(200).json({ ok: true, ...(await require('../lib/flujopais').productoAFlujo({ producto: b.producto_id, pais: b.pais }, yo.nombre)) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'mejorar_prompt_pais') {
        const t = String(b.texto || '').trim();
        if (!t) return res.status(400).json({ error: 'Escribe primero las instrucciones' });
        if (t.length > productosLib.TOPES.entrada_prompt) return res.status(400).json({ error: 'El texto es muy largo' });
        try { return res.status(200).json({ ok: true, texto: await ai.mejorar(t, { nombre: String(b.nombre || '').slice(0, 80), donde: 'instrucciones de venta para clientes de ' + String(b.pais || '').slice(0, 30), max: productosLib.TOPES.entrada_prompt }) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'guardar_imagenes_pais') {
        try { return res.status(200).json({ ok: true, ...(await require('../lib/flujopais').guardarImagenes(b.pais, b.items, yo.nombre)) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      // ---- Instagram (solo administrador): usa el acceso de la pagina conectada ----
      if (b.accion === 'instagram_estado' || b.accion === 'instagram_probar') {
        try {
          const ig = require('../lib/instagram');
          if (b.accion === 'instagram_estado') { const c = await ig.cuenta(); return res.status(200).json({ ok: true, conectado: !!c, cuenta: c }); }
          return res.status(200).json({ ok: true, ...(await ig.probar()) });
        } catch (e) { return res.status(200).json({ ok: false, conectado: false, error: e.message, explicacion: require('../lib/errores').explicar(e.message) }); }
      }
      // ---- API de Conversiones (eventos al Pixel, solo administrador): el token nunca vuelve al navegador ----
      if (typeof b.accion === 'string' && b.accion.startsWith('capi_')) {
        const capi = require('../lib/capi');
        try {
          if (b.accion === 'capi_estado') return res.status(200).json({ ok: true, ...(await capi.leer()) });
          if (b.accion === 'capi_conectar') return res.status(200).json({ ok: true, ...(await capi.conectar({ token: b.token, pixel_id: b.pixel_id, test_code: b.test_code })) });
          if (b.accion === 'capi_desconectar') return res.status(200).json({ ok: true, ...(await capi.desconectar()) });
          if (b.accion === 'capi_probar') return res.status(200).json({ ok: true, ...(await capi.probar({ ctwa_clid: b.ctwa_clid })) });
        } catch (e) { return res.status(400).json({ error: e.message }); }
      }
        if (b.accion === 'velocidad') {
        // Cuanto tarda UNA consulta a la base de datos desde la funcion (la distancia entre las dos). La primera se aparta: trae la conexion fria.
        const t = [];
        for (let i = 0; i < 7; i++) { const a = Date.now(); await store.get('bot:apagado'); t.push(Date.now() - a); }
        const pocas = t.slice(1), p0 = Date.now();
        await Promise.all(Array.from({ length: 10 }, () => store.get('bot:apagado')));
        return res.status(200).json({ ok: true, region: process.env.VERCEL_REGION || '', almacen: store.modo(), primera: t[0], ms: Math.round(pocas.reduce((x, y) => x + y, 0) / pocas.length), min: Math.min(...pocas), max: Math.max(...pocas), diez_juntas: Date.now() - p0 });
      }
      // ---- WhatsApp API oficial de Meta (solo administrador): el token nunca vuelve al navegador ----
      if (typeof b.accion === 'string' && b.accion.startsWith('wa_api_')) {
      if (b.accion === 'wa_api_estado') { const razon = {}; const suscrita = await waapi.estaSuscrita(razon).catch(() => null); return res.status(200).json({ ok: true, ...(await waapi.leer()), suscrita, suscrita_error: suscrita === null ? razon.texto || '' : '' }); }
      if (b.accion === 'wa_api_suscribir') { try { await waapi.suscribir(); return res.status(200).json({ ok: true, ...(await waapi.leer()), suscrita: true }); } catch (e) { return res.status(400).json({ error: e.message }); } }
        if (b.accion === 'wa_api_conectar') { try { return res.status(200).json({ ok: true, ...(await waapi.conectar({ token: b.token, phone_id: b.phone_id, waba_id: b.waba_id })) }); } catch (e) { return res.status(400).json({ error: e.message }); } }
        if (b.accion === 'wa_api_probar') { try { return res.status(200).json({ ok: true, ...(await waapi.probar({ telefono: b.telefono, phone_id: b.phone_id })) }); } catch (e) { return res.status(200).json({ ok: false, error: e.message }); } }
        if (b.accion === 'wa_api_quitar') { try { return res.status(200).json({ ok: true, ...(await waapi.quitarNumero(b.phone_id)) }); } catch (e) { return res.status(400).json({ error: e.message }); } }
        if (b.accion === 'wa_api_desconectar') { try { return res.status(200).json({ ok: true, ...(await waapi.desconectar()) }); } catch (e) { return res.status(400).json({ error: e.message }); } }
        return res.status(400).json({ error: 'Accion invalida' });
      }
      // ---- Dropi en vivo (solo administrador): la llave nunca vuelve al navegador ----
      if (typeof b.accion === 'string' && b.accion.startsWith('dropi_')) {
        const dropi = require('../lib/dropi');
        try {
          if (b.accion === 'dropi_estado') return res.status(200).json({ ok: true, ...(await dropi.leer()) });
          if (b.accion === 'dropi_conectar') {
            const r = await dropi.conectar({ token: b.token, base: b.base, prefijo: b.prefijo });
            return res.status(200).json({ ok: true, total: r.total, ...(await dropi.leer()) });
          }
          if (b.accion === 'dropi_desconectar') { await dropi.desconectar(); return res.status(200).json({ ok: true, ...(await dropi.leer()) }); }
          if (b.accion === 'dropi_plantillas') return res.status(200).json({ ok: true, ...(await dropi.guardarPlantillas(b.plantillas, b.wa_tienda)) });
          if (b.accion === 'dropi_mejorar_plantilla') {
            const k = String(b.clave || '');
            const cat = dropi.CATEGORIAS[k];
            if (!cat) return res.status(400).json({ error: 'Plantilla no válida' });
            try { return res.status(200).json({ ok: true, texto: await ai.mejorarPlantillaPedido(String(b.texto || ''), { estado: cat.plantilla_de || k, nombreEstado: cat.nombre, recordatorio: /_r\d$/.test(k) }) }); }
            catch (e) { return res.status(400).json({ error: e.message }); }
          }
          if (b.accion === 'dropi_detalle') return res.status(200).json({ ok: true, pedido: await dropi.detalle(b.id) });
          if (b.accion === 'dropi_listar') {
            const cfg = await dropi.leer();
            const r = await dropi.listar({ pagina: b.pagina, estado: String(b.estado || '').slice(0, 80), forzar: !!b.forzar });
            const items = await dropi.enlazar(r.items, cfg.prefijo);
            // Con varias paginas: se busca el chat de cada cliente en TODAS y cada pedido dice por cual pagina se le escribe
            const lista = await paginas.resumen();
            const actual = ctx.pagina() || paginas.principalId();
            const nom = Object.fromEntries(lista.map((x) => [x.id, x.nombre]));
            items.forEach((o) => { if (o.psid) o.pagina = { id: actual, nombre: nom[actual] || '' }; });
            if (lista.length > 1) {
              for (const pg of lista) {
                if (pg.id === actual) continue;
                let otros = []; try { otros = await paginas.correr(pg.id, () => dropi.enlazar(r.items, cfg.prefijo)); } catch { continue; }
                otros.forEach((x, i) => { if (!items[i].psid && x.psid) Object.assign(items[i], { psid: x.psid, via: x.via, puedeMessenger: x.puedeMessenger, minutosMessenger: x.minutosMessenger, pagina: { id: pg.id, nombre: nom[pg.id] || '' } }); });
              }
            }
            return res.status(200).json({ ok: true, items, resumen: dropi.resumen(items), total: r.total, pagina: r.pagina, hayMas: r.hayMas, actualizado: r.actualizado });
          }
          if (b.accion === 'dropi_vincular') { await dropi.vincular(b.telefono, b.psid); return res.status(200).json({ ok: true }); }
          if (b.accion === 'dropi_enviar_messenger') {
            const t = String(b.texto || '').trim();
            if (!b.psid || !t) return res.status(400).json({ error: 'Falta el mensaje' });
            if (t.length > dropi.MAX_TEXTO) return res.status(400).json({ error: 'El mensaje es muy largo' });
            // Se envia desde la pagina donde esta el chat de ese cliente (puede ser distinta a la que miras arriba)
            const enPagina = (fn) => (b.pagina ? paginas.correr(String(b.pagina), fn) : fn());
            await enPagina(async () => {
              if (!(await dropi.puedeMessenger(String(b.psid)))) throw new Error('Pasaron más de 24 horas desde el último mensaje de este cliente (regla de Meta). Envíalo por WhatsApp.');
              meta.comprobar(await meta.enviarMensaje(String(b.psid), t));
              await store.push('log:mensajes', { psid: String(b.psid), rol: 'humano', texto: t, por: yo.nombre, dropi: String(b.pedido || '').slice(0, 30), ts: ahora() });
            });
            return res.status(200).json({ ok: true });
          }
        } catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'mejorar_mensaje') {
        const t = String(b.texto || '').trim();
        if (!t) return res.status(400).json({ error: 'Escribe primero el mensaje' });
        if (t.length > 1900) return res.status(400).json({ error: 'El mensaje es muy largo' });
        try { return res.status(200).json({ ok: true, texto: await ai.mejorarMensaje(t, { pais: String(b.pais || '').slice(0, 30), pregunta: b.pregunta, max: Math.min(1500, Math.max(100, Number(b.max) || 1500)), publico: !!b.publico }) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'mejorar_respuesta') {
        const t = String(b.respuesta || '').trim();
        if (!t) return res.status(400).json({ error: 'Escribe primero la respuesta' });
        if (t.length > 1500) return res.status(400).json({ error: 'La respuesta es muy larga' });
        try { return res.status(200).json({ ok: true, respuesta: await ai.mejorar(t, { nombre: 'Respuesta a un cliente', donde: (b.modo === 'agente' ? 'instrucciones para un agente de IA que responde por Messenger a un cliente de ' : 'mensaje de Messenger para un cliente de ') + String(b.pais || '').slice(0, 30) + ' que pregunto: ' + String(b.pregunta || '').slice(0, 200), max: 800 }) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      // Guarda una pregunta frecuente (pregunta + respuesta) en el producto elegido
      if (b.accion === 'guardar_faq') {
        const p = String(b.pregunta || '').trim(), r = String(b.respuesta || '').trim();
        if (!p || !r) return res.status(400).json({ error: 'Escribe la pregunta y la respuesta' });
        if (p.length > productosLib.TOPES.faq_p || r.length > productosLib.TOPES.faq_r) return res.status(400).json({ error: `Pregunta máx ${productosLib.TOPES.faq_p} y respuesta máx ${productosLib.TOPES.faq_r} caracteres` });
        try {
          const cfg = await productosLib.leer();
          const it = cfg.items.find((x) => x.id === b.producto_id) || cfg.items.find((x) => x.activo) || cfg.items[0];
          if (!it) return res.status(400).json({ error: 'Primero crea un producto en la sección Producto' });
          it.faq = it.faq || [];
          const ya = it.faq.find((x) => (x.p || '').toLowerCase() === p.toLowerCase());
          if (ya) ya.r = r; else if (it.faq.length >= productosLib.TOPES.faq) return res.status(400).json({ error: `Ya hay ${productosLib.TOPES.faq} preguntas frecuentes en ese producto` }); else it.faq.push({ p, r });
          await productosLib.guardar({ items: cfg.items, respuesta: cfg.respuesta, asistente: cfg.asistente }, yo.nombre);
          return res.status(200).json({ ok: true, producto: it.nombre });
        } catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'probar_asistente') {
        const sim = require('../lib/simulacion');
        const r = await sim.correr({ usuario: yo.usuario, texto: b.texto, reiniciar: !!b.reiniciar });
        return res.status(200).json(r);
      }
      if (b.accion === 'probar_mejoras') {
        return res.status(200).json(await require('../lib/simulacion').mejoras(yo.usuario));
      }
      if (b.accion === 'mejorar_instrucciones') {
        const t = String(b.texto || '').trim();
        if (!t) return res.status(400).json({ error: 'Escribe primero lo que quieres que haga el agente' });
        if (t.length > 3000) return res.status(400).json({ error: 'El texto es muy largo' });
        try { return res.status(200).json({ ok: true, texto: await ai.mejorar(t, { nombre: String(b.nombre || '').slice(0, 80), donde: String(b.donde || ''), max: 1500 }) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      // Boton de "Probar asistente": corrige con un clic el ajuste que apagaba al bot (solo ajustes conocidos y seguros)
      if (b.accion === 'arreglar_config') {
        try {
          const id = String(b.id || ''), cc = await comentariosCfg.leer(), v = {};
          if (id === 'seguir_tableros') v.seguir_tableros = true;
          else if (id === 'pais_ok') v.pais_ok_activo = true;
          else if (id.startsWith('wa_encender:')) {
            const pais = id.slice(12), w = (await require('../lib/flujopais').leerWhatsapp())[pais];
            if (!w) throw new Error('Ese país no tiene WhatsApp configurado');
            await require('../lib/flujopais').guardarWhatsapp({ pais, activo: true, numero: w.numero, boton: w.boton, texto: w.texto, texto_wa: w.texto_wa }, yo.nombre);
            return res.status(200).json({ ok: true });
          }
          else if (id.startsWith('tablero_pais:')) v.tableros_off = (cc.venta.tableros_off || []).filter((x) => x !== id.slice(13)); // solo ese pais; el interruptor general no se toca
          else return res.status(400).json({ error: 'No sé corregir eso' });
          // OJO: guardar() reemplaza TODA la configuracion (lo que falte vuelve a su valor por defecto). Se parte de lo guardado y solo se cambia lo pedido.
          await comentariosCfg.guardar({ ...cc, venta: { ...cc.venta, ...v } }, yo.nombre);
          return res.status(200).json({ ok: true });
        } catch (e) { return res.status(400).json({ error: e.message }); }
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
          if (b.accion === 'equipo_agregar') await auth.agregar(b, yo);
          if (b.accion === 'equipo_editar') await auth.editar(b, yo);
          if (b.accion === 'equipo_eliminar') await auth.eliminar(b.id, yo);
        } catch (e) { return res.status(400).json({ error: e.message }); }
        return res.status(200).json({ ok: true });
      }
      if (b.accion === 'equipo_espacio_propio') {
        try { await auth.darEspacioPropio(String(b.id || ''), yo); return res.status(200).json({ ok: true }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'mcp_crear') {
        try { return res.status(200).json({ ok: true, llave: await apikeys.crear({ nombre: b.nombre, permisos: b.permisos, dias: b.dias }, yo.nombre) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'mcp_permisos') {
        try { return res.status(200).json({ ok: true, llave: await apikeys.actualizar(String(b.id || ''), b.permisos) }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      if (b.accion === 'mcp_revocar') {
        try { await apikeys.revocar(String(b.id || '')); return res.status(200).json({ ok: true }); }
        catch (e) { return res.status(400).json({ error: e.message }); }
      }
      return res.status(400).json({ error: 'Accion invalida' });
    }
    return res.status(405).end();
  } catch (e) {
    console.error(e);
    if (e && e.meta) { const x = require('../lib/errores').explicar(e.message); return res.status(502).json({ error: `${x.titulo}. ${x.solucion}`, detalle: x.detalle }); }
    return res.status(500).json({ error: 'Error interno' });
  }
}

// Cada peticion trabaja con la pagina elegida arriba (cabecera x-pagina); sin ella, la pagina principal.
module.exports = async function handler(req, res) {
  let pg = String((req.headers && req.headers['x-pagina']) || '').slice(0, 40);
  try {
    const b0 = req.body && typeof req.body === 'object' ? req.body : (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : {});
    if (req.method === 'POST' && ['login', 'login_opciones', 'login_google', 'registro'].includes(b0.accion)) pg = '';
  } catch { /* cuerpo no valido: lo resuelve el manejador */ }
  let yo0 = null;
  try { yo0 = await auth.sesion(req); } catch { /* sin sesion: lo resuelve el manejador */ }
  req._yo = yo0;
  try { return await ctx.run({ ws: yo0 && yo0.ws ? yo0.ws : '' }, () => paginas.correr(pg, () => inner(req, res))); }
  catch (e) {
    if (e && e.codigo === 'pagina') { res.setHeader('Cache-Control', 'no-store'); return res.status(400).json({ error: 'Esa pagina ya no esta conectada', paginaInvalida: true }); }
    console.error(e); return res.status(500).json({ error: 'Error interno' });
  }
};
