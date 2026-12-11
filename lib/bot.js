const store = require('./store');
const meta = require('./meta');
const ai = require('./ai');
const { pensar } = ai;
const media = require('./media');
const ubic = require('./ubicacion');
const flujos = require('./flujos');
const comentarios = require('./comentarios');

const ahora = () => new Date().toISOString();

// Guion fijo (config/guion.json): saludo inicial en Messenger y respuesta fija a comentarios.
// Se apaga con "activo": false en el archivo o con la variable BOT_GUION=0.
function guion() {
  if (process.env.BOT_GUION === '0') return null;
  try {
    const g = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'config', 'guion.json'), 'utf8'));
    return g && g.activo ? g : null;
  } catch { return null; }
}
const MAX_HIST = 20;
const PAUSA_HUMANO_SEG = 24 * 3600;

async function avisar(texto) {
  console.log('[AVISO]', texto);
  await store.push('log:avisos', { texto, ts: ahora() });
  const u = process.env.NOTIFY_WEBHOOK_URL;
  if (u) await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texto }) }).catch(() => {});
}

async function enviarPedido(pedido, psid) {
  console.log('[PEDIDO]', JSON.stringify(pedido));
  await store.push('log:pedidos', { ...pedido, psid, ts: ahora() });
  const u = process.env.ORDER_WEBHOOK_URL;
  if (u) await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...pedido, psid, fecha: new Date().toISOString() }) }).catch(() => {});
}

// Guarda nombre y foto del cliente. Se renueva cada 20 h (la foto de Facebook caduca);
// si Meta no entrega nada, se vuelve a intentar a los 10 min y se guarda el motivo del error.
async function asegurarPerfil(id, nombreComentario, forzar) {
  if (!id) return null;
  try {
    const k = `perfil:${id}`;
    const actual = await store.get(k);
    const edad = actual ? Date.now() - new Date(actual.ts).getTime() : Infinity;
    if (!forzar && actual) {
      if (actual.fallo && edad < 10 * 60 * 1000) return actual;
      if (!actual.fallo && actual.foto && actual.nombre && edad < 20 * 3600 * 1000) return actual;
      if (!actual.fallo && (!actual.foto || !actual.nombre) && edad < 3600 * 1000) return actual;
    }
    const p = await meta.perfil(id);
    const nombre = (p && p.nombre) || nombreComentario || (actual && actual.nombre) || '';
    const foto = (p && p.foto) || (actual && actual.foto) || '';
    const nuevo = { nombre, foto, ts: ahora(), fallo: !p };
    await store.set(k, nuevo, 30 * 86400);
    const err = meta.ultimoError && meta.ultimoError();
    if (!p && err) await store.set('perfil:error', { msg: err, ts: ahora() }, 86400);
    return nuevo;
  } catch (e) { console.error('perfil', e.message); return null; }
}

// Interruptor general: lo apaga/enciende el panel (clave bot:apagado).
async function botActivo() { return !(await store.get('bot:apagado')); }

function agregar(hist, role, content) {
  const last = hist[hist.length - 1];
  if (last && last.role === role) last.content += '\n' + content;
  else hist.push({ role, content });
  while (hist.length > MAX_HIST) hist.shift();
  while (hist.length && hist[0].role !== 'user') hist.shift();
  return hist;
}

// ---------- Adjuntos (audio, fotos, video, archivos, ubicacion) ----------
const NOMBRE_TIPO = { audio: 'un audio', imagen: 'una foto', video: 'un video', archivo: 'un archivo' };
const TIPO_DE = { audio: 'audio', image: 'imagen', video: 'video', file: 'archivo' };
const ACK_DEF = {
  audio: 'Recibí tu audio 🎧 pero no pude escucharlo bien. ¿Me cuentas por escrito en qué te ayudo? 😊',
  imagen: '¡Recibí tu foto! 📸 La reviso y te cuento. Mientras tanto, ¿en qué más te ayudo? 😊',
  otro: 'Recibí tu archivo 📎 Lo reviso y te cuento. ¿En qué más te ayudo? 😊',
};

// Guarda el adjunto en el chat del panel. Devuelve { tipo, textoIA?, sinTexto?, error? } o null si no hay que hacer nada.
async function procesarAdjunto(psid, adj) {
  const p = adj.payload || {};
  const log = (texto) => store.push('log:mensajes', { psid, rol: 'cliente', texto, ts: ahora() });
  if (adj.type === 'location' && p.coordinates) {
    const link = `https://maps.google.com/?q=${p.coordinates.lat},${p.coordinates.long}`;
    await log(`📍 Ubicación: ${link}`);
    return { tipo: 'ubicacion', textoIA: `[El cliente compartió su ubicación: ${link}]` };
  }
  if (adj.type === 'fallback') {
    const t = [adj.title, adj.url || p.url].filter(Boolean).join(' ').slice(0, 300);
    if (!t) return null;
    await log(`🔗 ${t}`);
    return { tipo: 'enlace', textoIA: `[El cliente compartió un enlace: ${t}]` };
  }
  const tipo = TIPO_DE[adj.type];
  if (!tipo || p.sticker_id) return null; // "me gusta", stickers y cosas que no son archivos
  let m = null, error = '';
  try { m = await media.guardarAdjunto(adj); } catch (e) { error = e.message; }
  if (!m) { await log(`📎 El cliente envió ${NOMBRE_TIPO[tipo]} pero no se pudo guardar (${error})`); return { tipo, sinTexto: true, error }; }
  if (tipo === 'audio') {
    const t = await ai.transcribir(m.buf, m.mime);
    const texto = (t.texto || '').trim();
    if (texto.length >= 2) { await log(media.marcar('audio', m.id, texto)); return { tipo, textoIA: texto }; }
    await log(media.marcar('audio', m.id, ''));
    return { tipo, sinTexto: true, error: t.error || 'no se entendió' };
  }
  await log(media.marcar(tipo, m.id, tipo === 'archivo' ? String(adj.title || p.title || '').slice(0, 120) : ''));
  return { tipo, sinTexto: true };
}

// ---------- Messenger ----------
async function manejarMensaje(ev) {
  const psid = ev.sender.id;
  const msg = ev.message;
  if (!msg) return;

  // Mensaje enviado desde la pagina (eco). Si lo escribio una persona -> pausar el bot.
  if (msg.is_echo) {
    const mio = process.env.META_APP_ID && String(msg.app_id) === String(process.env.META_APP_ID);
    if (!mio && ev.recipient) await store.set(`humano:${ev.recipient.id}`, 1, PAUSA_HUMANO_SEG);
    return;
  }
  const adjuntos = Array.isArray(msg.attachments) ? msg.attachments.filter(Boolean) : [];
  if (!msg.text && !adjuntos.length) {
    return meta.enviarMensaje(psid, 'Recibi tu mensaje 😊 ¿Me cuentas por escrito en que te ayudo?');
  }
  if (msg.mid && !(await store.primeraVez(`mid:${msg.mid}`))) return;

  const hist = (await store.get(`hist:${psid}`)) || [];
  await asegurarPerfil(psid);

  // Texto + adjuntos. Lo que dice un audio se trata como si el cliente lo hubiera escrito.
  let texto = msg.text ? media.limpiarTexto(msg.text) : '';
  if (texto) await store.push('log:mensajes', { psid, rol: 'cliente', texto, ts: ahora() });
  const lineasIA = [], sinTexto = [];
  for (const adj of adjuntos.slice(0, 3)) {
    const r = await procesarAdjunto(psid, adj);
    if (!r) continue;
    if (r.textoIA) lineasIA.push(r.textoIA);
    if (r.sinTexto) sinTexto.push(r);
  }
  texto = [texto, ...lineasIA].filter(Boolean).join('\n');
  if (!texto && !sinTexto.length) return; // solo un "me gusta" o sticker

  // Bot apagado desde el panel, o una persona atendiendo: se guarda todo pero no se responde.
  if (!(await botActivo()) || (await store.get(`humano:${psid}`))) {
    agregar(hist, 'user', texto || `[El cliente envió ${NOMBRE_TIPO[sinTexto[0].tipo]}]`);
    await store.set(`hist:${psid}`, hist, 30 * 86400);
    return;
  }

  // Solo archivos que no se pueden leer (foto, video, documento, o audio que no se entendio).
  if (!texto) {
    const g0 = guion() || {};
    const prim = sinTexto[0].tipo;
    const ack = (prim === 'audio' && g0.audio_fallo) || (prim === 'imagen' && g0.foto_recibida) || (!['audio', 'imagen'].includes(prim) && g0.archivo_recibido) || (prim === 'audio' ? ACK_DEF.audio : prim === 'imagen' ? ACK_DEF.imagen : ACK_DEF.otro);
    await meta.enviarMensaje(psid, ack);
    await store.push('log:mensajes', { psid, rol: 'bot', texto: ack, ts: ahora() });
    agregar(hist, 'user', `[El cliente envió ${NOMBRE_TIPO[prim]}]`);
    agregar(hist, 'assistant', ack);
    await store.set(`hist:${psid}`, hist, 30 * 86400);
    const err = sinTexto.find((x) => x.error);
    await avisar(`El cliente ${psid} envió ${sinTexto.map((x) => NOMBRE_TIPO[x.tipo]).join(', ')}. Revísalo en el panel (Messenger).${err ? ' Motivo: ' + err.error : ''}`);
    return;
  }

  // Flujos del panel: si el cliente menciona una palabra clave, se envia lo configurado.
  const fl = await flujos.buscar(texto, 'mensajes');
  if (fl) {
    const perfil = await store.get(`perfil:${psid}`);
    const envios = flujos.partes(fl.respuesta).map((t) => flujos.rellenar(t, { nombre: perfil && perfil.nombre }));
    agregar(hist, 'user', texto);
    for (const t of envios) {
      await meta.enviarMensaje(psid, t);
      await store.push('log:mensajes', { psid, rol: 'bot', texto: t, ts: ahora() });
    }
    agregar(hist, 'assistant', envios.join('\n'));
    await store.set(`hist:${psid}`, hist, 30 * 86400);
    return;
  }

  // Primer mensaje de una conversacion nueva: saludo fijo del guion, luego sigue la IA.
  const g = guion();
  const cc = await comentarios.leer();
  const saludo = comentarios.elegirBienvenida(cc, g && g.saludo_messenger);
  if (saludo && hist.length === 0) {
    agregar(hist, 'user', texto);
    await meta.enviarMensaje(psid, saludo);
    await store.push('log:mensajes', { psid, rol: 'bot', texto: saludo, ts: ahora() });
    agregar(hist, 'assistant', saludo);
    await store.set(`hist:${psid}`, hist, 30 * 86400);
    return;
  }
  // Segunda respuesta: el cliente contesta el mensaje de bienvenida. Un agente de IA lee de donde es
  // (ciudad, departamento o direccion) y escribe la respuesta para esa zona. Si la IA falla, sigue el flujo normal.
  const ultimo = hist[hist.length - 1];
  if (cc.venta.activa && cc.venta.segunda_ia && ultimo && ultimo.role === 'assistant' && hist.length <= 4 && !(await store.get(`seg:${psid}`))) {
    let r2 = null;
    try { r2 = await ai.segunda({ historial: hist, texto, detectada: ubic.detectar(texto) || undefined }); } catch (e) { console.error('segunda respuesta', e.message); }
    if (r2 && r2.mensaje) {
      agregar(hist, 'user', texto);
      if (r2.ubicacion) {
        const d = ubic.detectar([r2.ubicacion.pais, r2.ubicacion.ciudad, r2.ubicacion.departamento].join(' ')) || {};
        // pais normalizado (para el tablero por pais): el de la lista de la tienda o el que dijo la IA (ej. Colombia)
        const pid = d.pais || (r2.ubicacion.pais ? ubic.slug(r2.ubicacion.pais) : '');
        const ip = pid ? ubic.infoPais(pid) : null;
        await store.set(`ubic:${psid}`, { ...d, pais: pid || undefined, bandera: d.bandera || (ip && ip.bandera) || '', nombre: d.nombre || (ip && ip.nombre) || r2.ubicacion.ciudad, ciudad: r2.ubicacion.ciudad || r2.ubicacion.departamento || d.ciudad || '', departamento: r2.ubicacion.departamento || '' }, 30 * 86400);
        await store.set(`seg:${psid}`, 1, 30 * 86400);
      }
      await meta.enviarMensaje(psid, r2.mensaje);
      await store.push('log:mensajes', { psid, rol: 'bot', texto: r2.mensaje, ts: ahora() });
      agregar(hist, 'assistant', r2.mensaje);
      // Imagenes o videos configurados para la segunda respuesta (solo cuando ya se entendio la zona del cliente)
      if (r2.ubicacion && r2.accion !== 'humano') {
        for (const x of (cc.venta.medios || []).filter((y) => y.activo)) {
          try {
            await meta.enviarAdjunto(psid, x.tipo, x.url);
            await store.push('log:mensajes', { psid, rol: 'bot', texto: media.marcarUrl(x.tipo, x.url), ts: ahora() });
            if (x.texto) { await meta.enviarMensaje(psid, x.texto); await store.push('log:mensajes', { psid, rol: 'bot', texto: x.texto, ts: ahora() }); }
            agregar(hist, 'assistant', x.texto ? `[Envie ${x.tipo === 'video' ? 'un video' : 'una imagen'}] ${x.texto}` : `[Envie ${x.tipo === 'video' ? 'un video' : 'una imagen'}]`);
          } catch (e) { console.error('medio segunda respuesta', e.message); }
        }
      }
      if (r2.accion === 'humano') {
        await store.set(`humano:${psid}`, 1, PAUSA_HUMANO_SEG);
        await store.set(`seg:${psid}`, 1, 30 * 86400);
        await avisar(`Cliente necesita humano. PSID ${psid}. Motivo: ${r2.motivo || 'falta dato de su zona'}. Ultimo mensaje: ${texto}`);
      }
      await store.set(`hist:${psid}`, hist, 30 * 86400);
      return;
    }
  }
  // Ubicacion: si el cliente dice su pais/ciudad, se guarda. Si es una respuesta corta al
  // "¿desde donde nos escribes?", se contesta con el texto de ese pais (config/ciudades.json).
  let u = await store.get(`ubic:${psid}`);
  if (!u) {
    const d = ubic.detectar(texto);
    if (d) {
      u = d;
      await store.set(`ubic:${psid}`, d, 30 * 86400);
      const corta = texto.trim().split(/\s+/).length <= 6;
      const t = corta && hist.length <= 2 ? ubic.respuesta(d) : '';
      if (t) {
        agregar(hist, 'user', texto);
        await meta.enviarMensaje(psid, t);
        await store.push('log:mensajes', { psid, rol: 'bot', texto: t, ts: ahora() });
        agregar(hist, 'assistant', t);
        await store.set(`hist:${psid}`, hist, 30 * 86400);
        return;
      }
    }
  }
  const r = await pensar({ canal: 'messenger', historial: hist, texto: texto, ubicacion: u || undefined });
  const logBot = (t) => store.push('log:mensajes', { psid, rol: 'bot', texto: t, ts: ahora() });

  agregar(hist, 'user', texto);

  if (r.accion === 'humano') {
    await store.set(`humano:${psid}`, 1, PAUSA_HUMANO_SEG);
    const t = r.mensaje || 'Dame un momento, una asesora te escribira enseguida 🙌';
    await meta.enviarMensaje(psid, t); await logBot(t);
    await avisar(`Cliente necesita humano. PSID ${psid}. Motivo: ${r.motivo || '-'}. Ultimo mensaje: ${texto}`);
    agregar(hist, 'assistant', r.mensaje || '(derivado a humano)');
  } else if (r.accion === 'pedido' && r.pedido) {
    await meta.enviarMensaje(psid, r.mensaje); await logBot(r.mensaje);
    await enviarPedido(r.pedido, psid);
    await avisar(`Nuevo pedido: ${JSON.stringify(r.pedido)}`);
    agregar(hist, 'assistant', r.mensaje);
  } else if (r.mensaje) {
    await meta.enviarMensaje(psid, r.mensaje); await logBot(r.mensaje);
    agregar(hist, 'assistant', r.mensaje);
  }
  await store.set(`hist:${psid}`, hist, 30 * 86400);
}

// ---------- Comentarios ----------
// "Me gusta" de la pagina al comentario (si esta activado en Comentarios IA). Nunca debe romper la respuesta.
async function darLike(id) {
  try { if ((await comentarios.leer()).publica.me_gusta) await meta.darMeGusta(id); }
  catch (e) { console.error('me gusta', e.message); }
}

async function manejarComentario(v) {
  if (v.item !== 'comment' || v.verb !== 'add') return;
  if (v.from && String(v.from.id) === String(process.env.PAGE_ID)) return; // comentario de la propia pagina
  if (!v.message) return;
  if (!(await store.primeraVez(`cmt:${v.comment_id}`))) return;

  await asegurarPerfil(v.from && v.from.id, v.from && v.from.name);
  if (!(await botActivo())) {
    return void (await store.push('log:comentarios', { comment_id: v.comment_id, post_id: v.post_id, autor: v.from && v.from.name, autor_id: v.from && v.from.id, texto: v.message, ts: ahora(), accion: 'apagado' }));
  }
  const fc = await flujos.buscar(v.message, 'comentarios');
  if (fc) {
    const nombreC = v.from && v.from.name;
    const pub = flujos.rellenar(flujos.partes(fc.respuesta)[0], { nombre: nombreC });
    const priv = fc.privado ? flujos.rellenar(fc.privado, { nombre: nombreC }) : '';
    await store.push('log:comentarios', { comment_id: v.comment_id, post_id: v.post_id, autor: nombreC, autor_id: v.from && v.from.id, texto: v.message, ts: ahora(), accion: priv ? 'privado' : 'responder', respuesta: pub, privado: priv || undefined });
    await meta.responderComentario(v.comment_id, pub);
    await darLike(v.comment_id);
    if (priv) {
      await meta.mensajePrivadoDesdeComentario(v.comment_id, priv);
      const psid = v.from && v.from.id;
      if (psid) {
        const hist = (await store.get(`hist:${psid}`)) || [];
        agregar(hist, 'user', `[Comento en la publicacion]: ${v.message}`);
        agregar(hist, 'assistant', priv);
        await store.set(`hist:${psid}`, hist, 30 * 86400);
      }
    }
    return;
  }
  // Configuracion del asistente de comentarios (panel -> Comentarios IA)
  const cc = await comentarios.leer();
  const g = guion();
  const hayFijo = !!(cc.publica.texto || (g && g.comentario_publico));
  const usarIA = cc.publica.ia || !hayFijo;
  const baseC = { comment_id: v.comment_id, post_id: v.post_id, autor: v.from && v.from.name, autor_id: v.from && v.from.id, texto: v.message, ts: ahora() };
  // Moderacion previa de comentarios negativos (si la respuesta con IA va a decidirlo ella misma, no se repite)
  if (cc.negativos.moderar && (!usarIA || !cc.publica.automatica)) {
    let m = null;
    try { m = await ai.moderar(v.message); } catch (e) { console.error('moderar', e.message); }
    if (m && m.eliminar) {
      await meta.ocultarComentario(v.comment_id);
      return void (await store.push('log:comentarios', { ...baseC, accion: 'ocultar', oculto: true, motivo: m.motivo }));
    }
  }
  // "Respuesta publica automatica" apagada: el asistente solo modera y no responde
  if (!cc.publica.automatica) return void (await store.push('log:comentarios', { ...baseC, accion: 'ignorar', motivo: 'Respuesta automatica apagada' }));
  if (!cc.publica.ia && hayFijo) {
    const pubG = comentarios.elegirPublica(cc, g && g.comentario_publico);
    const baseG = { comment_id: v.comment_id, post_id: v.post_id, autor: v.from && v.from.name, autor_id: v.from && v.from.id, texto: v.message, ts: ahora() };
    const privG = cc.venta.activa ? comentarios.elegirBienvenida(cc, g && g.comentario_privado) : '';
    await store.push('log:comentarios', { ...baseG, accion: privG ? 'privado' : 'responder', respuesta: pubG, privado: privG || undefined });
    await meta.responderComentario(v.comment_id, pubG);
    await darLike(v.comment_id);
    if (privG) {
      await meta.mensajePrivadoDesdeComentario(v.comment_id, privG);
      const psid = v.from && v.from.id;
      if (psid) {
        const hist = (await store.get(`hist:${psid}`)) || [];
        agregar(hist, 'user', `[Comento en la publicacion]: ${v.message}`);
        agregar(hist, 'assistant', privG);
        await store.set(`hist:${psid}`, hist, 30 * 86400);
      }
    }
    return;
  }

  const r = await pensar({ canal: 'comentario', historial: [], texto: v.message, autor: v.from && v.from.name });
  const base = { comment_id: v.comment_id, post_id: v.post_id, autor: v.from && v.from.name, autor_id: v.from && v.from.id, texto: v.message, ts: ahora() };
  const reg = (extra) => store.push('log:comentarios', { ...base, ...extra });

  if (r.accion === 'ocultar' && cc.guardada && !cc.negativos.moderar) r.accion = 'ignorar'; // moderacion apagada en el panel
  if (r.accion === 'ocultar') { await meta.ocultarComentario(v.comment_id); return void (await reg({ accion: 'ocultar', oculto: true })); }
  if (r.accion === 'ignorar') return void (await reg({ accion: 'ignorar' }));
  if (r.accion === 'humano') { await reg({ accion: 'humano', motivo: r.motivo }); return void (await avisar(`Comentario que requiere humano (${v.comment_id}): ${v.message} | ${r.motivo || ''}`)); }

  if (r.accion === 'privado' && cc.guardada && !cc.venta.activa) r.accion = 'responder'; // venta por privado apagada
  await reg({ accion: r.accion, respuesta: r.mensaje, privado: r.accion === 'privado' ? r.mensaje_privado : undefined });
  if (r.mensaje) { await meta.responderComentario(v.comment_id, r.mensaje); await darLike(v.comment_id); }
  if (r.accion === 'privado' && r.mensaje_privado) {
    await meta.mensajePrivadoDesdeComentario(v.comment_id, r.mensaje_privado);
    // guardar contexto para que la conversacion siga con coherencia
    const psid = v.from && v.from.id;
    if (psid) {
      const hist = (await store.get(`hist:${psid}`)) || [];
      agregar(hist, 'user', `[Comento en la publicacion]: ${v.message}`);
      agregar(hist, 'assistant', r.mensaje_privado);
      await store.set(`hist:${psid}`, hist, 30 * 86400);
    }
  }
}

async function procesar(body) {
  if (body.object !== 'page') return;
  for (const entry of body.entry || []) {
    for (const ev of entry.messaging || []) {
      try { await manejarMensaje(ev); } catch (e) { console.error('msg', e); }
    }
    for (const ch of entry.changes || []) {
      if (ch.field !== 'feed') continue;
      try { await manejarComentario(ch.value); } catch (e) { console.error('cmt', e); }
    }
  }
}

module.exports = { botActivo, procesar, asegurarPerfil };
