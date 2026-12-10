const store = require('./store');
const meta = require('./meta');
const { pensar } = require('./ai');
const ubic = require('./ubicacion');
const flujos = require('./flujos');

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
  if (!msg.text) {
    return meta.enviarMensaje(psid, 'Recibi tu mensaje 😊 Por ahora solo puedo leer texto, ¿me cuentas por escrito en que te ayudo?');
  }
  if (msg.mid && !(await store.primeraVez(`mid:${msg.mid}`))) return;

  const hist = (await store.get(`hist:${psid}`)) || [];
  await asegurarPerfil(psid);
  await store.push('log:mensajes', { psid, rol: 'cliente', texto: msg.text, ts: ahora() });

  // Bot apagado desde el panel, o una persona atendiendo: se guarda el mensaje pero no se responde.
  if (!(await botActivo()) || (await store.get(`humano:${psid}`))) {
    agregar(hist, 'user', msg.text);
    await store.set(`hist:${psid}`, hist, 30 * 86400);
    return;
  }

  // Flujos del panel: si el cliente menciona una palabra clave, se envia lo configurado.
  const fl = await flujos.buscar(msg.text, 'mensajes');
  if (fl) {
    const perfil = await store.get(`perfil:${psid}`);
    const envios = flujos.partes(fl.respuesta).map((t) => flujos.rellenar(t, { nombre: perfil && perfil.nombre }));
    agregar(hist, 'user', msg.text);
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
  if (g && g.saludo_messenger && hist.length === 0) {
    agregar(hist, 'user', msg.text);
    await meta.enviarMensaje(psid, g.saludo_messenger);
    await store.push('log:mensajes', { psid, rol: 'bot', texto: g.saludo_messenger, ts: ahora() });
    agregar(hist, 'assistant', g.saludo_messenger);
    await store.set(`hist:${psid}`, hist, 30 * 86400);
    return;
  }
  // Ubicacion: si el cliente dice su pais/ciudad, se guarda. Si es una respuesta corta al
  // "¿desde donde nos escribes?", se contesta con el texto de ese pais (config/ciudades.json).
  let u = await store.get(`ubic:${psid}`);
  if (!u) {
    const d = ubic.detectar(msg.text);
    if (d) {
      u = d;
      await store.set(`ubic:${psid}`, d, 30 * 86400);
      const corta = msg.text.trim().split(/\s+/).length <= 6;
      const t = corta && hist.length <= 2 ? ubic.respuesta(d) : '';
      if (t) {
        agregar(hist, 'user', msg.text);
        await meta.enviarMensaje(psid, t);
        await store.push('log:mensajes', { psid, rol: 'bot', texto: t, ts: ahora() });
        agregar(hist, 'assistant', t);
        await store.set(`hist:${psid}`, hist, 30 * 86400);
        return;
      }
    }
  }
  const r = await pensar({ canal: 'messenger', historial: hist, texto: msg.text, ubicacion: u || undefined });
  const logBot = (t) => store.push('log:mensajes', { psid, rol: 'bot', texto: t, ts: ahora() });

  agregar(hist, 'user', msg.text);

  if (r.accion === 'humano') {
    await store.set(`humano:${psid}`, 1, PAUSA_HUMANO_SEG);
    const t = r.mensaje || 'Dame un momento, una asesora te escribira enseguida 🙌';
    await meta.enviarMensaje(psid, t); await logBot(t);
    await avisar(`Cliente necesita humano. PSID ${psid}. Motivo: ${r.motivo || '-'}. Ultimo mensaje: ${msg.text}`);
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
  const g = guion();
  if (g && g.comentario_publico) {
    const baseG = { comment_id: v.comment_id, post_id: v.post_id, autor: v.from && v.from.name, autor_id: v.from && v.from.id, texto: v.message, ts: ahora() };
    await store.push('log:comentarios', { ...baseG, accion: 'privado', respuesta: g.comentario_publico, privado: g.comentario_privado });
    await meta.responderComentario(v.comment_id, g.comentario_publico);
    if (g.comentario_privado) {
      await meta.mensajePrivadoDesdeComentario(v.comment_id, g.comentario_privado);
      const psid = v.from && v.from.id;
      if (psid) {
        const hist = (await store.get(`hist:${psid}`)) || [];
        agregar(hist, 'user', `[Comento en la publicacion]: ${v.message}`);
        agregar(hist, 'assistant', g.comentario_privado);
        await store.set(`hist:${psid}`, hist, 30 * 86400);
      }
    }
    return;
  }

  const r = await pensar({ canal: 'comentario', historial: [], texto: v.message, autor: v.from && v.from.name });
  const base = { comment_id: v.comment_id, post_id: v.post_id, autor: v.from && v.from.name, autor_id: v.from && v.from.id, texto: v.message, ts: ahora() };
  const reg = (extra) => store.push('log:comentarios', { ...base, ...extra });

  if (r.accion === 'ocultar') { await meta.ocultarComentario(v.comment_id); return void (await reg({ accion: 'ocultar', oculto: true })); }
  if (r.accion === 'ignorar') return void (await reg({ accion: 'ignorar' }));
  if (r.accion === 'humano') { await reg({ accion: 'humano', motivo: r.motivo }); return void (await avisar(`Comentario que requiere humano (${v.comment_id}): ${v.message} | ${r.motivo || ''}`)); }

  await reg({ accion: r.accion, respuesta: r.mensaje, privado: r.accion === 'privado' ? r.mensaje_privado : undefined });
  if (r.mensaje) await meta.responderComentario(v.comment_id, r.mensaje);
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
