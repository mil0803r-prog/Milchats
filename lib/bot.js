const store = require('./store');
const meta = require('./meta');
const limite = require('./limite');
const ai = require('./ai');
const { pensar } = ai;
const media = require('./media');
const productosLib = require('./productos');
const ubic = require('./ubicacion');
const datosCliente = require('./datoscliente');
const pedidoEstado = require('./pedidoestado');
const ctx = require('./ctx');
const paginas = require('./paginas');
const espacios = require('./espacios');
const flujos = require('./flujos');
const flujoexec = require('./flujoexec');
const tablero = require('./tablero');
const comentarios = require('./comentarios');

const crypto = require('crypto');
const push = require('./push');
const notiPaises = require('./notipaises');
const anuncios = require('./anuncios');
const anunciosIA = require('./anunciosia');
const ahora = () => new Date().toISOString();

// Envia un mensaje de Messenger y lo anota en el chat del panel. Si ese mismo texto ya salio hacia esa
// persona hace instantes (reintentos de Meta, dos avisos seguidos), no se vuelve a enviar.
async function enviar(psid, texto) {
  const t = String(texto || '').trim();
  if (!t) return false;
  if (await callado(psid)) return false; // bot apagado en este chat: ni una palabra
  if (require('./instruccion').parece(t)) { // instrucciones de IA escritas en un paso "Mensaje": el cliente nunca las lee
    console.error('Mensaje bloqueado: parece una instruccion para la IA:', t.slice(0, 60));
    if (await store.primeraVez('instr:' + crypto.createHash('sha1').update(t).digest('hex').slice(0, 12), 6 * 3600)) {
      await avisar('Se bloqueó un mensaje que parecía una instrucción para la IA («' + t.slice(0, 70) + '…»). Hay un paso «Mensaje» con instrucciones: en Flujos cámbialo por un paso «Agente de IA» o bórralo.', { tipo: 'config', psid, donde: 'flujo' }).catch(() => {});
    }
    return false;
  }
  const h = crypto.createHash('sha1').update(t).digest('hex').slice(0, 16);
  if (!(await store.primeraVez(`env:${psid}:${h}`, 25))) return false;
  const env = await meta.enviarMensaje(psid, t);
  if (env && env.error) { await require('./notas').falloEnvio(psid, 'Un mensaje del asistente no pudo ser enviado', env.error.message || env.error); return false; }
  await store.push('log:mensajes', { psid, rol: 'bot', texto: t, ts: ahora() });
  return true;
}

// Envia una respuesta partida en varios mensajes, uno detras de otro (pausa corta, como escribiria una persona)
async function enviarVarios(psid, lista, unico) {
  const l = (Array.isArray(lista) && lista.length ? lista : [unico]).map((x) => String(x || '').trim()).filter(Boolean);
  const enviados = [];
  for (let i = 0; i < l.length; i++) {
    if (i) await new Promise((r) => setTimeout(r, 700));
    if (await enviar(psid, l[i])) enviados.push(l[i]);
  }
  return enviados.length ? enviados.join('\n') : l.join('\n');
}

const MAX_HIST = 20;
const pausa = require('./pausa');
// El bot calla en un chat si lo apagaste con su interruptor, si una persona lo atiende, o si el bot general esta apagado.
// Se revisa justo antes de CADA envio: aunque la IA ya estuviera pensando la respuesta cuando lo apagaste, no sale nada.
async function callado(psid) { return !(await botActivo()) || (await pausa.pausada(psid)); }

// info = { tipo: 'humano'|'pedido'|'archivo'|'error'|'comentario', psid, comment_id }: el panel la usa para colorear el aviso
// y mostrar el pais, el estado del cliente y los botones "Ver chat" y "Business Suite". Va dentro del texto, asi no hace falta
// ninguna columna nueva en la base.
const DONDE = {
  faq: 'Agrega la respuesta en Producto → Preguntas y objeciones',
  zona: 'Agrega esa zona en Producto → Precios y envío',
  flujo: 'Revisa el flujo en Flujos',
  ia: 'Revisa la clave de IA en Ajustes IA',
};
// Nombre de la pagina de Facebook a la que pertenece el aviso (solo se muestra en la notificacion del celular).
async function nombrePagina() {
  try {
    const id = ctx.pageId() || paginas.principalId();
    const lista = await paginas.resumen();
    const p = lista.find((x) => x.id === id) || lista[0];
    return p && p.nombre && p.nombre !== 'Página principal' ? String(p.nombre).slice(0, 40) : '';
  } catch (_) { return ''; }
}
const FALTA_ZONA = /precio|cobertura|tarifa|costo|env[ií]o|entrega|zona|domicilio|despacho/i;
const dondeFalta = (motivo) => (FALTA_ZONA.test(String(motivo || '')) ? 'zona' : 'faq');
async function avisar(texto, info) {
  const sim = require('./simulacion').activo();
  if (sim) { sim.avisos.push(String(texto)); return; } // en la prueba solo se muestra, no llega al celular
  console.log('[AVISO]', texto);
  const meta_ = info && typeof info === 'object' ? JSON.stringify(Object.fromEntries(Object.entries(info).filter(([, v]) => v))) : '';
  await store.push('log:avisos', { texto: meta_ && meta_ !== '{}' ? `${texto}\u2063${meta_}` : texto, ts: ahora() });
  const u = process.env.NOTIFY_WEBHOOK_URL;
  if (u) await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texto }) }).catch(() => {});
  // Notificacion directa al celular (solo si algun dispositivo la activo en el panel). Con tope de espera: nunca demora al bot.
  const tp = info && info.tipo;
  const T = (info && info.titulo) || { humano: '🙋 Un cliente necesita a una persona', pedido: '🛍 Nuevo pedido', error: '⚠ No se pudo responder', archivo: '📎 El cliente envió un archivo' }[tp] || '🔔 MILCHATS';
  const pagNombre = await nombrePagina();
  await Promise.race([push.notificar({ titulo: pagNombre ? `${pagNombre} · ${T}` : T, cuerpo: String(texto).replace(/\s+/g, ' '), url: '/panel?tab=avisos', tag: 'aviso-' + (tp || 'x'), tipo: tp, ...(info && DONDE[info.donde] ? { cuerpo: String(texto).replace(/\s+/g, ' ').slice(0, 150) + ' · 💡 ' + DONDE[info.donde] } : {}) }), new Promise((r) => setTimeout(r, 6000))]).catch(() => {});
}

// Las pruebas automaticas no esperan (BOT_SIN_ESPERA=1): solo en produccion se muestra "escribiendo..." y se espera.
const sinEspera = () => process.env.BOT_SIN_ESPERA === '1';

// Cuantas veces ya se le pregunto de donde es (para no repetir la misma pregunta una y otra vez).
async function intentosZona(psid) {
  const n = ((await store.get(`segn:${psid}`)) || 0) + 1;
  await store.set(`segn:${psid}`, n, 30 * 86400);
  return n;
}

// Si el cliente cuenta como va su pedido ("ya me llego", "quiero cancelar"...), se actualiza el estado (interruptor del panel).
async function estadoDelPedido(psid, texto) {
  if (!(await datosCliente.activos()).estado) return;
  const r = await pedidoEstado.reconocer(psid, texto);
  if (!r) return;
  await datosCliente.sumar('estado');
  if (r.estado === 'cancelado' || r.estado === 'problema') await avisar(`Pedido ${pedidoEstado.ESTADOS[r.estado].nombre.toLowerCase()}: el cliente ${psid} escribio «${String(texto).slice(0, 120)}». Revisalo en Pedidos.`, { tipo: 'humano', psid, donde: 'pedido', pregunta: String(texto).slice(0, 200) });
}

async function enviarPedido(pedido, psid) {
  try { await datosCliente.deLaOrden(psid, pedido, await paisDeCliente(psid)); } catch (e) { console.error('datos del pedido', e.message); }
  console.log('[PEDIDO]', JSON.stringify(pedido));
  const tsPed = ahora();
  await store.push('log:pedidos', { ...pedido, psid, ts: tsPed });
  try { await pedidoEstado.nuevoPedido(psid, tsPed); } catch { /* el estado es opcional */ }
  const u = process.env.ORDER_WEBHOOK_URL;
  if (require('./simulacion').activo()) require('./simulacion').activo().avisos.push('Pedido de prueba (no se envio a tu sistema): ' + JSON.stringify(pedido));
  else if (u) await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...pedido, psid, fecha: new Date().toISOString() }) }).catch(() => {});
}

// Guarda nombre y foto del cliente. Se renueva cada 20 h (la foto de Facebook caduca);
// si Meta no entrega nada, se vuelve a intentar a los 10 min y se guarda el motivo del error.
async function asegurarPerfil(id, nombreComentario, forzar) {
  if (!id) return null;
  if (String(id).startsWith('wa:')) return (await store.get(`perfil:${id}`).catch(() => null)) || null; // WhatsApp: el nombre llega con el mensaje, no hay nada que pedirle a Facebook
  try {
    if (!forzar && await limite.activo()) return (await store.get(`perfil:${id}`)) || null; // Facebook limito la app: no se gasta mas cupo
    const k = `perfil:${id}`;
    const actual = await store.get(k);
    const edad = actual ? Date.now() - new Date(actual.ts).getTime() : Infinity;
    if (!forzar && actual) {
      if (actual.fallo && edad < 3 * 3600 * 1000) return actual; // si Facebook lo nego, repetirlo cada rato solo gasta cupo
      if (!actual.fallo && actual.foto && actual.nombre && edad < 20 * 3600 * 1000) return actual;
      if (!actual.fallo && (!actual.foto || !actual.nombre) && edad < 3600 * 1000) return actual;
    }
    const p = await meta.perfil(id);
    if (!p && await limite.activo()) return actual || null; // fallo por el limite, no por la persona: no se anota
    const nombre = (p && p.nombre) || nombreComentario || (actual && actual.nombre) || '';
    const foto = (p && p.foto) || (actual && actual.foto) || '';
    const nuevo = { nombre, foto, ts: ahora(), fallo: !p };
    if (actual && actual.fotoMala && foto === actual.foto) nuevo.fotoMala = true; // la misma foto que Facebook ya nego: no se vuelve a pedir
    await store.set(k, nuevo, 30 * 86400);
    const err = meta.ultimoError && meta.ultimoError();
    if (!p && err) await store.set('perfil:error', { msg: err, ts: ahora() }, 86400);
    if (p && (p.nombre || p.foto)) await store.borrar('perfil:error').catch(() => {}); // si ya funciona, el aviso viejo desaparece solo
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

// Lo que un flujo de la pizarra puede hacer hacia afuera (Messenger). Lo que dice el bot se junta en "salida".
// Despues de reconocer el pais y mandarlo a su tablero: el mensaje con el boton de WhatsApp de ese pais (carpeta "📲 WhatsApp").
// Una sola vez por cliente; si el pais no tiene numero o esta apagado, no se envia nada.
// Devuelve { ok } y, si no salio, { motivo, arreglo, accion } para explicarlo en "Probar asistente" (solo si el pais tiene WhatsApp configurado).
// El mensaje del agente le pide al cliente su ciudad, departamento o municipio
const pideLugar = (t) => /(qu[eé]|cu[aá]l|de\s+qu[eé]|en\s+qu[eé]|desde\s+qu[eé])[^?¿.!]{0,40}(ciudad|departamento|municipio|provincia|estado|distrito)/i.test(String(t || ''));
async function whatsappPais(psid, pid, texto) {
  try {
    if (!pid) return { ok: false };
    const nom = (ubic.infoPais(pid) || {}).nombre || pid;
    const f = await flujos.porId('wa-' + pid);
    if (!f) {
      const lista = await flujos.listar(), off = lista.find((x) => x.id === 'wa-' + pid);
      if (!off) return { ok: false }; // este pais no usa WhatsApp: nada que explicar
      return { ok: false, motivo: `Reconoció ${nom}, pero el mensaje de WhatsApp de ese país está apagado.`, arreglo: 'Enciéndelo en Comentarios IA → Venta conversacional → «Mensaje para WhatsApp».', accion: { id: 'wa_encender:' + pid, boton: 'Encender el WhatsApp de ' + nom } };
    }
    const w = f.nodos.find((x) => x.tipo === 'whatsapp');
    if (!w || String(w.numero || '').replace(/\D/g, '').length < 8) return { ok: false, motivo: `Reconoció ${nom}, pero su WhatsApp no tiene un número válido.`, arreglo: 'Escribe el número con código de país (ej. 573001234567) en Comentarios IA → Venta conversacional y pulsa Guardar.' };
    if (!(await store.primeraVez(`wa:${pid}:${psid}`, 90 * 86400))) return { ok: false, motivo: `Ya se le envió el WhatsApp de ${nom} a este cliente (se manda una sola vez por cliente).`, arreglo: 'Para probarlo otra vez pulsa «Empezar de nuevo».' };
    const salida = [];
    await flujoexec.correr(f, ioMensajes(psid, salida), psid, await datosFlujo(psid, texto));
    if (salida.length) await store.set(`waok:${pid}:${psid}`, 1, 90 * 86400); // marca "enviado correctamente" (se ve en Probar asistente)
    return { ok: salida.length > 0 };
  } catch (e) { console.error('whatsapp del pais', e.message); return { ok: false }; }
}
function ioMensajes(psid, salida) {
  const dice = async (t) => { if (await enviar(psid, t)) salida.push(t); };
  return {
    enviar: dice,
    medio: async (tipo, url, texto) => {
      try {
        if (await callado(psid)) return;
        await meta.enviarAdjunto(psid, tipo, url);
        await store.push('log:mensajes', { psid, rol: 'bot', texto: media.marcarUrl(tipo, url), ts: ahora() });
        if (texto) await enviar(psid, texto);
        salida.push(texto ? `[Envie ${tipo === 'video' ? 'un video' : 'una imagen'}] ${texto}` : `[Envie ${tipo === 'video' ? 'un video' : 'una imagen'}]`);
      } catch (e) { console.error('medio del flujo', e.message); }
    },
    boton: async (texto, titulo, url) => {
      // 1) plantilla "button"; 2) si Meta la rechaza, una tarjeta con el mismo boton; 3) solo si ambas fallan, el enlace en texto
      if (await callado(psid)) return;
      let motivo = '';
      for (const [nombre, enviarX] of [['boton', () => meta.enviarBoton(psid, texto, titulo, url)], ['tarjeta', () => meta.enviarTarjeta(psid, texto, titulo, url)]]) {
        try {
          const r = await enviarX();
          if (r && r.error) throw new Error(`${r.error.message || 'Meta no envio el boton'} (#${r.error.code || '?'})`);
          await store.push('log:mensajes', { psid, rol: 'bot', texto: `${texto} [${titulo}: ${url}]`, ts: ahora() });
          salida.push(`${texto} [Boton: ${titulo}]`);
          return;
        } catch (e) { motivo = motivo || `${nombre}: ${e.message}`; console.error('boton del flujo', nombre, e.message); }
      }
      if (await store.primeraVez('wa:err', 3600)) await avisar('El botón de WhatsApp no se pudo enviar como botón; se mandó el enlace en texto. Meta respondió → ' + motivo, { tipo: 'config', psid, donde: 'flujo' }).catch(() => {});
      await dice(`${texto}\n${url}`);
    },
    tablero: async (destino) => {
      const [k, id] = String(destino).split(':');
      try { if (k === 'pais') await tablero.moverPais(psid, id); else if (k === 'col') await tablero.mover(psid, id); }
      catch (e) { console.error('tablero del flujo', e.message); }
    },
    humano: async (texto) => {
      if (texto) await dice(texto);
      await pausa.pausar(psid);
      await avisar(`Un flujo paso el chat a una persona. PSID ${psid}.`, { tipo: 'humano', psid, donde: 'flujo' });
    },
    ia: async (instr) => { if (instr) await store.set(`fia:${psid}`, instr, 7 * 86400); },
    // Agente con salida: conversa hasta cumplir la tarea; devuelve { listo } o { humano }
    agente: async (instr, datos, vueltas) => {
      const hist = (await store.get(`hist:${psid}`)) || [];
      const u = await store.get(`ubic:${psid}`);
      const pasaAPersona = async (motivo) => {
        await pausa.pausar(psid);
        if (require('./simulacion').activo()) {
          // En "Probar asistente" se explica con datos reales por que el agente dijo que no tenia la informacion
          const pi = await ai.revisarProducto({ psid, texto: datos.texto, pais: u && u.pais }).catch(() => null);
          const nomPais = (u && u.pais && (ubic.infoPais(u.pais) || {}).nombre) || (u && u.pais) || 'ese país';
          let arreglo = 'Revisa las instrucciones del agente: dile que, si falta un dato, siga conversando en vez de pasar a una persona.';
          if (pi && pi.unProducto) arreglo = 'Estás en «Trabajo con un solo producto»: el agente solo conoce lo que escribas en SUS instrucciones. Pon ahí el precio, la moneda y el envío (paso Agente de IA del flujo).';
          else if (pi && pi.sinProducto) arreglo = 'No tienes ningún producto activo. Créalo en Producto y pon su precio por país.';
          else if (pi && !pi.producto && pi.activos > 1) arreglo = `Tienes ${pi.activos} productos activos y el cliente no dijo cuál quiere, así que el agente no sabe de cuál dar el precio. Deja uno solo activo, o haz que el flujo pregunte cuál producto es.`;
          else if (pi && !pi.precio) arreglo = `El producto «${pi.producto}» no tiene precio para ${nomPais}. Agrégalo en Producto → ${nomPais} → Precio.`;
          silencio(`El agente del flujo pasó el chat a una persona: ${motivo}.`, arreglo);
        }
        await avisar(`El agente de un flujo pasó el chat a una persona. PSID ${psid}. Motivo: ${motivo}. Último mensaje: ${datos.texto}`, { tipo: 'humano', psid, donde: dondeFalta(motivo), pregunta: String(datos.texto || '').slice(0, 200) });
        return { humano: true };
      };
      let r;
      try { r = await ai.agente({ psid, historial: hist, texto: datos.texto, instrucciones: instr, ubicacion: u || undefined }); }
      catch (e) { console.error('agente del flujo', e.message); return pasaAPersona('la IA falló (' + e.message + ')'); }
      if (r.ubicacion) await guardarUbicacionAgente(psid, r.ubicacion);
      // Con el PAIS ya claro el flujo sigue: el agente no debe pedir ciudad/departamento aunque sus instrucciones viejas lo digan
      // (solo se permite si las instrucciones piden expresamente la direccion o los datos de envio de un pedido).
      if (!r.listo && r.accion !== 'humano' && pideLugar(r.mensaje) && !/direcci|pedido|datos de env|entrega|barrio|calle|nombre completo|tel[eé]fono/i.test(String(instr || ''))) {
        const ub = await store.get(`ubic:${psid}`);
        if (ub && ub.pais) r = { ...r, listo: true, mensaje: '' };
      }
      if (r.mensaje) await dice(r.mensaje);
      if (r.accion === 'humano') return pasaAPersona(r.motivo || 'el cliente pidió una persona');
      if (!r.listo && vueltas >= flujoexec.MAX_VUELTAS_AGENTE) return pasaAPersona('no logró completar la tarea en ' + vueltas + ' mensajes');
      return { listo: !!r.listo };
    },
  };
}
// Guarda la ubicacion del cliente y, si es de un pais que quieres seguir (Panel > Avisos > Avisos por pais), avisa UNA vez por cliente y pais.
async function guardarUbic(psid, obj, ttl) {
  await store.set(`ubic:${psid}`, obj, ttl);
  try { await avisarPais(psid, obj); } catch (e) { console.error('aviso pais', e.message); }
}
async function avisarPais(psid, u) {
  const pid = u && u.pais;
  if (!pid) return;
  if (!(await notiPaises.leer()).activos.includes(pid)) return;
  if (!(await store.primeraVez(`npais:${psid}:${pid}`, 30 * 86400))) return;
  const ip = ubic.infoPais(pid), perfil = await store.get(`perfil:${psid}`);
  const nombre = (perfil && perfil.nombre) || 'Un cliente';
  const lugar = [u.ciudad, u.departamento].filter(Boolean).join(', ');
  await avisar(`${ip.bandera || ''} ${nombre} entró al tablero de ${ip.nombre}${lugar ? ' (' + lugar + ')' : ''}.`.trim(), { tipo: 'pais', psid, pais: pid, titulo: `${ip.bandera || '🌎'} Nuevo cliente de ${ip.nombre}` });
}
// El agente entendio de donde es el cliente: se guarda igual que en la segunda respuesta (asi el tablero por pais lo ubica solo).
async function guardarUbicacionAgente(psid, uu) {
  const d = ubic.detectar([uu.pais, uu.ciudad, uu.departamento].join(' ')) || {};
  const pid = d.pais || (uu.pais ? ubic.slug(uu.pais) : '');
  const ip = pid ? ubic.infoPais(pid) : null;
  await guardarUbic(psid, { ...d, pais: pid || undefined, bandera: d.bandera || (ip && ip.bandera) || '', nombre: d.nombre || (ip && ip.nombre) || uu.ciudad || uu.pais, ciudad: uu.ciudad || uu.departamento || d.ciudad || '', departamento: uu.departamento || d.departamento || '' }, 30 * 86400);
  return pid;
}
// ¿El cliente ya tiene un pedido, o lo pusiste en una columna de ventas del Tablero?
async function yaHizoPedido(psid) {
  if (await store.get(`ped:ult:${psid}`)) return true;
  const e = await store.get(`etapa:${psid}`);
  if (!e || !e.col) return false;
  const tab = require('./tablero');
  return tab.columnasVenta(await tab.columnas()).includes(e.col);
}
// Pais del cliente: el que movieron a mano en el tablero, o el que se detecto en la conversacion.
async function paisDeCliente(psid) {
  const [pm, u] = await Promise.all([store.get(`paisman:${psid}`), store.get(`ubic:${psid}`)]);
  return (pm && pm.pais) || (u && (u.pais || (u.nombre ? require('./ubicacion').slug(u.nombre) : ''))) || '';
}
async function datosFlujo(psid, texto) {
  const [perfil, u] = await Promise.all([store.get(`perfil:${psid}`), store.get(`ubic:${psid}`)]);
  return { texto, nombre: perfil && perfil.nombre, ciudad: u && u.ciudad, departamento: u && u.departamento, pais: u && u.nombre };
}

// ---------- Messenger ----------
// En "Probar asistente": cuando el bot no contesta, se anota POR QUE (y que cambiar) para mostrarlo en pantalla.
// accion: { id, boton } = un boton en "Probar asistente" que corrige el problema con un clic (ver 'arreglar_config' en api/panel.js)
function silencio(motivo, arreglo, accion) {
  const sim = require('./simulacion').activo();
  if (sim) (sim.silencios || (sim.silencios = [])).push({ motivo, arreglo: arreglo || '', ...(accion ? { accion } : {}) });
}
async function manejarMensaje(ev) {
  const psid = ev.sender.id;
  const msg = ev.message;
  // El cliente abrio la conversacion: Facebook manda la hora hasta la que leyo. Sirve para mostrar "Visto" en el panel.
  if (ev.read && ev.read.watermark) { await store.set(`visto:${psid}`, Number(ev.read.watermark) || Date.now(), 30 * 86400).catch(() => {}); return; }
  if (!msg) return;

  // Mensaje enviado desde la pagina (eco). Si lo escribio una persona -> pausar el bot.
  if (msg.is_echo) {
    const mio = process.env.META_APP_ID && String(msg.app_id) === String(process.env.META_APP_ID);
    if (!mio && ev.recipient) await pausa.pausar(ev.recipient.id);
    return;
  }
  const adjuntos = Array.isArray(msg.attachments) ? msg.attachments.filter(Boolean) : [];
  if (!msg.text && !adjuntos.length) return;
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
  if (texto) { try { await datosCliente.capturar(psid, texto, { pais: await paisDeCliente(psid) }); await estadoDelPedido(psid, texto); } catch (e) { console.error('datos del cliente', e.message); } } // celular, nombre y estado del pedido que dice en el chat
  if (!texto && !sinTexto.length) return; // solo un "me gusta" o sticker

  // Bot apagado desde el panel, o una persona atendiendo: se guarda todo pero no se responde.
  if (await callado(psid)) {
    agregar(hist, 'user', texto || `[El cliente envió ${NOMBRE_TIPO[sinTexto[0].tipo]}]`);
    await store.set(`hist:${psid}`, hist, 30 * 86400);
    if (!(await botActivo())) silencio('El bot está apagado.', 'Enciéndelo en Ajustes → Bot activo.');
    else silencio('El bot está apagado en este chat.', 'Enciéndelo con el interruptor del chat en Messenger. No se enciende solo.');
    return;
  }

  // Solo archivos que no se pueden leer (foto, video, documento, o audio que no se entendio):
  // no se envia ningun texto automatico (solo lo que esta configurado en el panel); se avisa al equipo.
  if (!texto) {
    const prim = sinTexto[0].tipo;
    agregar(hist, 'user', `[El cliente envió ${NOMBRE_TIPO[prim]}]`);
    await store.set(`hist:${psid}`, hist, 30 * 86400);
    const err = sinTexto.find((x) => x.error);
    await avisar(`El cliente ${psid} envió ${sinTexto.map((x) => NOMBRE_TIPO[x.tipo]).join(', ')}. Revísalo en el panel (Messenger).${err ? ' Motivo: ' + err.error : ''}`, { tipo: 'archivo', psid });
    return;
  }

  const cc = await comentarios.leer();
  const hayFlujosPais = Object.values(cc.venta.paises || {}).some((f) => f.activo) || (await flujos.listar()).some((f) => { const ini = flujos.inicioDe(f) || {}; return f.activo !== false && ini.modo === 'tablero' && comentarios.tableroEncendido(cc, ini.tablero); });
  // Tableros apagados en Comentarios IA: sus flujos (palabra clave o "cualquier mensaje") tampoco corren.
  const tableroApagado = (p) => !comentarios.tableroEncendido(cc, p);
  // Flujos de la pizarra: 1) si estaba esperando la respuesta a una pregunta, sigue; 2) si menciona una palabra clave, arranca.
  // Pero si todavia no se sabe de que pais es el cliente y hay flujos por pais, primero se le pregunta de donde es:
  // un "precio" suelto no arranca un flujo general que no sabe nada de su pais.
  const paisAun = await paisDeCliente(psid);
  // Pais apagado (o interruptor general apagado): despues de la bienvenida el bot no contesta nada mas (ni flujos, ni excepcion, ni confirmacion, ni IA).
  const mudo = !!cc.venta.activa && (cc.venta.seguir_tableros === false || (!!paisAun && !comentarios.tableroEncendido(cc, paisAun)));
  const esperaPais = cc.venta.activa && hayFlujosPais && !paisAun && !(await store.get(`seg:${psid}`)) && hist.length <= 6;
  // "Siempre responder primero con la bienvenida": lo que escriba el cliente al empezar no arranca ningun flujo de palabras; primero va la bienvenida.
  const saludoPrimero = cc.venta.bienvenida_siempre !== false && hist.length === 0 && !(await store.get(`bv:${psid}`)) && cc.venta.bienvenida_activa && !!bienvenidaPara(cc, null);
  {
    const salida = [], io = ioMensajes(psid, salida);
    const datos = await datosFlujo(psid, texto);
    let corrio = mudo ? false : await flujoexec.continuar(io, psid, datos);
    if (!corrio && !esperaPais && !saludoPrimero && !mudo) {
      const fl = await flujos.buscar(texto, 'mensajes', paisAun, psid, tableroApagado);
      if (fl) corrio = await flujoexec.correr(fl, io, psid, datos);
    }
    // Si el flujo no dijo nada y solo le dejo instrucciones a la IA (ej. el cliente acaba de contestar la pregunta de entrada), la IA contesta este mismo mensaje
    if (corrio && !(corrio.ia && !salida.length)) {
      agregar(hist, 'user', texto);
      if (salida.length) agregar(hist, 'assistant', salida.join('\n'));
      await store.set(`hist:${psid}`, hist, 30 * 86400);
      if (!salida.length) silencio('El flujo se ejecutó pero no envió ningún mensaje.', 'Abre el flujo en la pizarra y revisa que tenga un paso «Mensaje» conectado después del Inicio.');
      return;
    }
  }

  // Primer mensaje de una conversacion nueva: la bienvenida configurada en el panel (solo si esta activa).
  const yaBienvenido = !!(await store.get(`bv:${psid}`));
  if (hist.length === 0 && !yaBienvenido && cc.venta.bienvenida_activa) {
    const saludo = bienvenidaPara(cc, null);
    if (saludo) {
      agregar(hist, 'user', texto);
      await store.set(`bv:${psid}`, 1, 30 * 86400);
      await enviar(psid, saludo);
      agregar(hist, 'assistant', saludo);
      await store.set(`hist:${psid}`, hist, 30 * 86400);
      return;
    }
  }
  // Segunda respuesta: el cliente contesta el mensaje de bienvenida. Un agente de IA lee de donde es
  // (ciudad, departamento o direccion) y escribe la respuesta para esa zona. Si la IA falla, sigue el flujo normal.
  const bienvenido = !!(await store.get(`bv:${psid}`));
  // Cliente que ya hizo su pedido (o lo moviste a Venta en el Tablero): si dejaste encendido "Después del pedido, el bot no responde", se calla y te llega un aviso (1 por hora y cliente).
  if (cc.venta.callar_tras_pedido !== false && (await yaHizoPedido(psid))) {
    agregar(hist, 'user', texto);
    await store.set(`hist:${psid}`, hist, 30 * 86400);
    silencio('Este cliente ya tiene un pedido y está encendido «Después del pedido, el bot no responde».', 'Apágalo en Comentarios IA → Venta → «Después del pedido…» si quieres que siga contestando.');
    if (await store.primeraVez(`pedcalla:${psid}`, 3600)) await avisar(`Un cliente con pedido te escribió y el bot no responde. PSID ${psid}. Último mensaje: ${texto}`, { tipo: 'humano', psid, pais: await paisDeCliente(psid) });
    return;
  }
  // Cliente que escribe sin que el bot sepa de que pais es (nunca le llego la bienvenida): antes de contestar nada se le pregunta de donde escribe,
  // para que le responda el flujo de SU pais (precio, envio...) y no la IA sin datos. Su siguiente mensaje se lee como la zona.
  if (cc.venta.activa && hayFlujosPais && !bienvenido && hist.length <= 2 && !(await paisDeCliente(psid)) && !(await store.get(`seg:${psid}`)) && (await store.primeraVez(`preguntapais:${psid}`, 6 * 3600))) {
    // Es la pregunta de la bienvenida configurada en el panel (si no hay, la "pregunta del pais" o una por defecto).
    const preg = bienvenidaPara(cc, null) || cc.venta.pais_pregunta || '¿Desde qué ciudad o departamento nos escribes? Así te doy el precio y la información de tu país 😊';
    agregar(hist, 'user', texto);
    await store.set(`bv:${psid}`, 1, 30 * 86400);
    await enviar(psid, preg);
    agregar(hist, 'assistant', preg);
    await store.set(`hist:${psid}`, hist, 30 * 86400);
    return;
  }
  if (cc.venta.activa && (cc.venta.segunda_ia || hayFlujosPais) && bienvenido && hist.length <= 6 && !(await store.get(`seg:${psid}`))) {
    const t0 = Date.now();
    if (!sinEspera()) meta.escribiendo(psid); // el cliente ve "escribiendo..." mientras el agente analiza su zona
    // 1) Reconocimiento fijo (sin IA): "Cundinamarca" -> Colombia, "Jalisco" -> Mexico, etc.
    const g = ubic.geo(texto);
    const det = g && g.pais ? g : null;
    let r2 = null;
    const fpDet = det ? comentarios.flujoPais(cc, det.pais) : null;
    const flDet = det && comentarios.tableroEncendido(cc, det.pais) ? await flujos.buscarTablero(det.pais) : null;
    if (flDet || (fpDet && fpDet.mensaje)) {
      r2 = { ubicacion: { pais: det.nombre, ciudad: det.ciudad, departamento: det.departamento }, accion: 'responder', mensaje: '', motivo: '' };
    } else if (det && (cc.venta.sin_flujo !== 'ia' || !comentarios.tableroEncendido(cc, det.pais))) {
      // El pais se reconoce sin IA y no tiene flujo propio: solo se confirma (nada de textos inventados por la IA).
      r2 = { ubicacion: { pais: det.nombre, ciudad: det.ciudad, departamento: det.departamento }, accion: 'responder', mensaje: '', motivo: '' };
    } else if (cc.venta.segunda_ia && (await intentosZona(psid)) <= (cc.venta.pais_intentos || 2)) {
      // 2) Agente de IA: entiende direcciones y escribe la respuesta para esa zona
      try { r2 = await ai.segunda({ psid, historial: hist, texto, detectada: det || undefined }); } catch (e) { console.error('segunda respuesta', e.message); }
    }
    // 3) Nombre repetido en varios paises y sin IA: se le pregunta de que pais es (texto del panel)
    if (!r2 && g && g.ambiguo && cc.venta.pais_pregunta) r2 = { ubicacion: null, accion: 'responder', mensaje: cc.venta.pais_pregunta, motivo: '' };
    // Nota interna (solo la ve el equipo): el agente no pudo ubicar el pais o la zona del cliente
    if (!det && !(r2 && r2.ubicacion)) {
      const lug = String(texto || '').replace(/\s+/g, ' ').slice(0, 120);
      await require('./notas').zona(psid, '⚠️ El asistente no reconoció el país o la zona', `El cliente escribió «${lug}» y no se pudo ubicar en ningún país.${r2 && r2.accion === 'humano' ? ' El chat pasó a una persona.' : ' Escríbele para confirmar de dónde es.'}`);
    }
    // Si la IA entendio la zona pero no tiene datos, no se pasa a una persona (salvo que lo pidas en el panel).
    if (r2 && r2.accion === 'humano' && r2.ubicacion && !cc.venta.humano_falta) { r2.accion = 'responder'; r2.mensaje = ''; r2.motivo = ''; r2._sinDatos = true; }
    if (r2 && (r2.mensaje || r2.ubicacion)) {
      // Espera unos segundos (la zona ya se analizo) para que se vea natural y el tablero quede listo antes de contestar.
      const faltan = (cc.venta.espera_seg || 0) * 1000 - (Date.now() - t0);
      if (faltan > 0 && !sinEspera()) { meta.escribiendo(psid); await new Promise((ok) => setTimeout(ok, Math.min(faltan, 15000))); }
      agregar(hist, 'user', texto);
      let pid = '', d = {};
      if (r2.ubicacion) {
        d = ubic.detectar([r2.ubicacion.pais, r2.ubicacion.ciudad, r2.ubicacion.departamento].join(' ')) || {};
        // pais normalizado (para el tablero por pais): el de la lista de la tienda o el que dijo la IA (ej. Colombia)
        pid = d.pais || (r2.ubicacion.pais ? ubic.slug(r2.ubicacion.pais) : '');
        const ip = pid ? ubic.infoPais(pid) : null;
        await guardarUbic(psid, { ...d, pais: pid || undefined, bandera: d.bandera || (ip && ip.bandera) || '', nombre: d.nombre || (ip && ip.nombre) || r2.ubicacion.ciudad, ciudad: r2.ubicacion.ciudad || r2.ubicacion.departamento || d.ciudad || '', departamento: r2.ubicacion.departamento || d.departamento || '' }, 30 * 86400);
        await store.set(`seg:${psid}`, 1, 30 * 86400);
        if (r2.accion !== 'humano') {
          const nomP = (pid && (ubic.infoPais(pid) || {}).nombre) || r2.ubicacion.pais || pid || '';
          const lugP = [r2.ubicacion.ciudad, r2.ubicacion.departamento].filter(Boolean).join(', ');
          await require('./notas').zona(psid, `✅ El asistente reconoció el país: ${nomP}`, lugP ? `Zona detectada: ${lugP}.` : 'Se configuró el tablero de ese país para este cliente.');
        }
      }
      // Tablero del pais: si hay un flujo de la pizarra que empieza ahi, ese flujo conversa (y no se envia nada mas).
      const paisApagado = !!pid && !comentarios.tableroEncendido(cc, pid);
      if (paisApagado && r2.accion === 'humano') r2.accion = 'responder';
      const flTab = pid && r2.accion !== 'humano' && !paisApagado ? await flujos.buscarTablero(pid) : null;
      if (flTab) {
        const salida = [], io = ioMensajes(psid, salida);
        await flujoexec.correr(flTab, io, psid, await datosFlujo(psid, texto));
        if (salida.length) agregar(hist, 'assistant', salida.join('\n'));
        const waTab = flTab.nodos.some((x) => x.tipo === 'whatsapp') ? { ok: true } : await whatsappPais(psid, pid, texto); // si el flujo ya trae su boton de WhatsApp, no se manda otro aparte
        if (!salida.length && !waTab.ok && waTab.motivo) silencio(waTab.motivo, waTab.arreglo, waTab.accion);
        else if (!salida.length && !waTab.ok) silencio(`Reconoció el país (${pid}) y arrancó el flujo del tablero, pero ese flujo no envió ningún mensaje.`, `Abre el flujo del tablero de ${(ubic.infoPais(pid) || {}).nombre || pid} en Flujos y conecta después del Inicio un paso «Mensaje» (o «Agente IA»).`);
        await store.set(`hist:${psid}`, hist, 30 * 86400);
        return;
      }
      // Sin flujo de la pizarra: se usa el mensaje antiguo del pais (si lo hay)
      const fp = pid && r2.accion !== 'humano' && !paisApagado ? comentarios.flujoPais(cc, pid) : null;
      let mensaje = paisApagado ? '' : r2.mensaje;
      // Si pasa a una persona, NUNCA sale lo que escribio la IA (decia cosas como «no tenemos cobertura»): sale el mensaje del panel.
      if (r2.accion === 'humano') mensaje = (cc.venta.humano_mensaje || '').trim();
      if (fp && fp.mensaje) {
        const perfil = await store.get(`perfil:${psid}`);
        const ip = ubic.infoPais(pid);
        mensaje = comentarios.rellenarPais(fp.mensaje, { nombre: perfil && perfil.nombre, ciudad: r2.ubicacion.ciudad || r2.ubicacion.departamento || d.ciudad, departamento: r2.ubicacion.departamento || d.departamento, pais: ip.nombre, bandera: ip.bandera });
      }
      // Sin flujo ni mensaje propio del pais: se confirma el pais con el texto del panel ("¡Perfecto! Si hacemos envios a ...").
      if (!(fp && fp.mensaje) && r2.ubicacion && pid && r2.accion !== 'humano' && !paisApagado) {
        const modo = cc.venta.sin_flujo || 'perfecto';
        if (modo === 'silencio') mensaje = '';
        else if (modo === 'perfecto' || r2._sinDatos || !mensaje) {
          const ip2 = ubic.infoPais(pid), perfil2 = await store.get(`perfil:${psid}`);
          mensaje = cc.venta.pais_ok_activo === false ? '' : comentarios.rellenarPais(cc.venta.pais_ok_mensaje, { nombre: perfil2 && perfil2.nombre, ciudad: r2.ubicacion.ciudad || r2.ubicacion.departamento || d.ciudad, departamento: r2.ubicacion.departamento || d.departamento, pais: ip2.nombre, bandera: ip2.bandera });
        }
      }
      if (mensaje) { await enviar(psid, mensaje); agregar(hist, 'assistant', mensaje); }
      // El WhatsApp del pais sale al reconocerlo, haya o no tablero con flujo y este o no encendido el mensaje «Perfecto».
      const waRes = pid && !paisApagado && r2.ubicacion && r2.accion !== 'humano' ? await whatsappPais(psid, pid, texto) : { ok: false };
      const waEnviado = waRes.ok;
      // Imagenes o videos: los del pais si tiene; si no, los de la segunda respuesta (solo cuando ya se entendio la zona)
      if (r2.ubicacion && r2.accion !== 'humano') {
        const propios = fp ? (fp.medios || []).filter((y) => y.activo) : [];
        const lista = propios; // los archivos de esta etapa ahora viven en el flujo del tablero de cada pais
        for (const x of lista) {
          try {
            if (await callado(psid)) break;
            if (!(await store.primeraVez(`adj:${psid}:${x.id}`, 25))) continue;
            await meta.enviarAdjunto(psid, x.tipo, x.url);
            await store.push('log:mensajes', { psid, rol: 'bot', texto: media.marcarUrl(x.tipo, x.url), ts: ahora() });
            if (x.texto) await enviar(psid, x.texto);
            agregar(hist, 'assistant', x.texto ? `[Envie ${x.tipo === 'video' ? 'un video' : 'una imagen'}] ${x.texto}` : `[Envie ${x.tipo === 'video' ? 'un video' : 'una imagen'}]`);
          } catch (e) { console.error('medio segunda respuesta', e.message); }
        }
      }
      if (!mensaje && !waEnviado && !(r2.ubicacion && r2.accion !== 'humano' && (fp ? (fp.medios || []).filter((y) => y.activo) : []).length)) {
        const nom = (pid && (ubic.infoPais(pid) || {}).nombre) || pid || 'ese lugar';
        if (pid && !comentarios.tableroEncendido(cc, pid)) silencio(`Reconoció ${nom}, pero el tablero de ese país está apagado en «Seguir el flujo del tablero por país».`, 'Enciéndelo en Comentarios IA → Venta → Tableros por país.', cc.venta.seguir_tableros === false ? { id: 'seguir_tableros', boton: 'Encender «Seguir el flujo del tablero»' } : { id: 'tablero_pais:' + pid, boton: 'Encender el tablero de ' + nom });
        else if (r2.accion === 'humano') silencio(`No encontró datos de «${r2.ubicacion && (r2.ubicacion.ciudad || r2.ubicacion.departamento) || texto}» y lo pasó a una persona.`, 'Agrega el lugar a la IA o apaga «pasar a persona» en Venta.');
        else if ((cc.venta.sin_flujo || 'perfecto') === 'silencio') silencio(`Reconoció ${nom}, pero ese país no tiene flujo y «Si el país no tiene flujo» está en Silencio.`, `Crea un flujo con Inicio «Tablero ${nom}» en Flujos, o cambia esa opción a «¡Perfecto!» en Comentarios IA → Venta.`);
        else if (cc.venta.pais_ok_activo === false) silencio(`Reconoció ${nom}, pero ese país no tiene flujo y el mensaje «¡Perfecto! Si hacemos envíos…» está apagado.`, `Crea un flujo con Inicio «Tablero ${nom}» en Flujos, o enciende el mensaje «Al reconocer el país».`, { id: 'pais_ok', boton: 'Encender el mensaje «Al reconocer el país»' });
        else silencio(`Reconoció ${nom}, pero no hay flujo del tablero ni mensaje configurado para responder.`, `Crea un flujo con Inicio «Tablero ${nom}» en Flujos, o escribe el mensaje «Al reconocer el país» en Comentarios IA → Venta.`);
      }
      if (r2.accion === 'humano') {
        await require('./notas').zona(psid, '⚠️ El asistente pasó el chat a una persona', `No encontró datos de la zona del cliente. Motivo: ${r2.motivo || 'falta dato de su zona'}.`);
        await pausa.pausar(psid);
        await store.set(`seg:${psid}`, 1, 30 * 86400);
        await avisar(`Cliente necesita humano. PSID ${psid}. Motivo: ${r2.motivo || 'falta dato de su zona'}. Ultimo mensaje: ${texto}`, { tipo: 'humano', psid, donde: 'zona', pais: pid || '', lugar: [r2.ubicacion && r2.ubicacion.ciudad, r2.ubicacion && r2.ubicacion.departamento].filter(Boolean).join(', '), pregunta: String(texto || '').slice(0, 200) });
      }
      await store.set(`hist:${psid}`, hist, 30 * 86400);
      return;
    }
  }
  if (mudo) {
    agregar(hist, 'user', texto);
    await store.set(`hist:${psid}`, hist, 30 * 86400);
    if (cc.venta.seguir_tableros === false) silencio('El interruptor «Seguir el flujo del tablero del país» está apagado: el bot solo envía la bienvenida y no contesta nada más.', 'Enciéndelo en Comentarios IA → Venta → «Después de reconocer el país».', { id: 'seguir_tableros', boton: 'Encenderlo ahora' });
    else silencio(`El tablero de ${(ubic.infoPais(paisAun) || {}).nombre || paisAun} está apagado: después de la bienvenida el bot no contesta nada más a ese país.`, 'Enciéndelo en Comentarios IA → Venta → «Después de reconocer el país».', { id: 'tablero_pais:' + paisAun, boton: 'Encender el tablero de ' + ((ubic.infoPais(paisAun) || {}).nombre || paisAun) });
    return;
  }
  // Ubicacion: si el cliente dice su pais/ciudad se guarda (para el tablero por pais y para la IA).
  // No se envia ningun texto fijo: solo se envia lo que esta configurado en el panel.
  let u = await store.get(`ubic:${psid}`);
  if (!u) {
    const d = ubic.detectar(texto);
    if (d) { u = d; await guardarUbic(psid, d, 30 * 86400); }
  }
  const r = await pensar({ canal: 'messenger', psid, historial: hist, texto: texto, ubicacion: u || undefined, pais: await paisDeCliente(psid), instrucciones: (await store.get(`fia:${psid}`)) || undefined });
  agregar(hist, 'user', texto);

  if (r.accion === 'humano') {
    const t = ((await comentarios.leer()).venta.humano_mensaje || '').trim(); // el del panel, no el que invente la IA
    if (t) await enviar(psid, t); // primero el aviso al cliente y despues la pausa (si no, la pausa bloquearia ese mensaje)
    await require('./notas').zona(psid, '⚠️ El asistente pasó el chat a una persona', `Motivo: ${r.motivo || 'no pudo continuar la conversación'}.`);
    await pausa.pausar(psid);
    await avisar(`Cliente necesita humano. PSID ${psid}. Motivo: ${r.motivo || '-'}. Ultimo mensaje: ${texto}`, { tipo: 'humano', psid, donde: dondeFalta(r.motivo), pais: (u && u.pais) || '', lugar: u ? [u.ciudad, u.departamento].filter(Boolean).join(', ') : '', pregunta: String(texto || '').slice(0, 200) });
    agregar(hist, 'assistant', t || '(derivado a humano)');
  } else if (r.accion === 'pedido' && r.pedido) {
    const dicho = await enviarVarios(psid, r._lista, r.mensaje);
    await enviarPedido(r.pedido, psid);
    await avisar(`Nuevo pedido: ${JSON.stringify(r.pedido)}`, { tipo: 'pedido', psid });
    agregar(hist, 'assistant', dicho || r.mensaje);
  } else if (r.mensaje || (r._lista && r._lista.length)) {
    const dicho = await enviarVarios(psid, r._lista, r.mensaje);
    agregar(hist, 'assistant', dicho || r.mensaje);
  }
  await store.set(`hist:${psid}`, hist, 30 * 86400);
}

// Bienvenida elegida del panel, con {nombre} reemplazado por el primer nombre del cliente.
function bienvenidaPara(cc, nombre) {
  const t = comentarios.elegirBienvenida(cc, '');
  const primero = String(nombre || '').trim().split(/\s+/)[0] || '';
  return t.replace(/\{nombre\}/gi, primero).replace(/ {2,}/g, ' ').replace(/\s+,/g, ',').trim();
}

// Mensaje privado a quien comento. Si Facebook lo acepta, tambien queda en el chat del panel (pestana Messenger).
async function enviarPrivado(C, v, texto) {
  // La misma persona puede comentar dos veces seguidas (o Facebook avisa dos veces): el mismo privado no sale dos veces en 10 minutos.
  const quien = v.from && v.from.id;
  if (quien && !(await store.primeraVez(`priv:${quien}:${crypto.createHash('sha1').update(String(texto)).digest('hex').slice(0, 16)}`, 600))) { if (C.hechos) C.hechos.push('privado'); return true; } // ya se le mando hace un momento
  const psid = v.from && v.from.id;
  let ok = false;
  try { meta.comprobar(await meta.mensajePrivadoDesdeComentario(v.comment_id, texto)); if (C.hechos) C.hechos.push('privado'); ok = true; }
  catch (e) {
    // Facebook solo deja UN privado por comentario y no siempre lo permite (#10903): si la persona ya conversa con la pagina, se le escribe por su chat directo (vale dentro de las 24 h de su ultimo mensaje)
    const noPermitido = /10903|1893049|cant reply to this activity|can't reply to this activity/i.test(String(e.message));
    if (noPermitido && psid && ctx.canal() !== 'instagram' && !(await callado(psid))) {
      try { meta.comprobar(await meta.enviarMensaje(psid, texto)); if (C.hechos) C.hechos.push('privado'); ok = true; console.log('[comentario] el privado por comentario no se pudo; salio por el chat directo', v.comment_id); }
      catch (e2) { console.error('[comentario] tampoco por el chat directo', v.comment_id, e2.message); }
    }
    if (!ok) { console.error('[comentario] no se pudo privado', v.comment_id, e.message); if (C.fallos) C.fallos.push({ campo: 'privado', msg: e.message }); }
  }
  if (ok && psid) await store.push('log:mensajes', { psid, rol: 'bot', texto, ts: ahora() }).catch((e) => console.error('chat', e.message));
  return ok;
}

// ---------- Comentarios ----------
// "Me gusta" de la pagina al comentario (si esta activado en Comentarios IA). Nunca debe romper la respuesta.
async function darLike(id, modo) {
  try {
    if (modo === false || ctx.canal() === 'instagram') return; // Instagram no tiene me gusta por API
    if (modo !== true && !(await comentarios.leer()).publica.me_gusta) return;
    try { meta.comprobar(await meta.darMeGusta(id)); await comentarios.anotarLike(id, 'si'); await store.push('log:comentarios', { comment_id: id, me_gusta: 'si' }).catch(() => {}); }
    catch (e) { console.error('me gusta', e.message); const m = 'error: ' + String(errores.aTexto(e.message) || e.message).slice(0, 120); await comentarios.anotarLike(id, m); await store.push('log:comentarios', { comment_id: id, me_gusta: m }).catch(() => {}); }
  } catch (e) { console.error('me gusta', e.message); }
}

// Cada llamada a Meta se hace con paso(): si Meta la rechaza se anota el motivo y el bot sigue con lo demas.
const errores = require('./errores');
async function manejarComentario(v) {
  if (v.item !== 'comment' || v.verb !== 'add') return;
  // Organica o de publicidad, video o no (se guarda; solo pregunta a Facebook la primera vez de cada publicacion)
  if (v.canal !== 'instagram') { try { await anuncios.clasificar(v.post_id); } catch (e) { console.error('clasificar', e.message); } }
  const fallos = [], hechos = [];
  const C = {
    fallos, hechos,
    paso: async (campo, fn) => {
      try { meta.comprobar(await fn()); hechos.push(campo); return true; }
      catch (e) { console.error('[comentario] no se pudo', campo, v.comment_id, e.message); fallos.push({ campo, msg: e.message }); return false; }
    },
  };
  try { await _manejarComentario(v, C); }
  catch (e) { console.error('[comentario] ERROR', v.comment_id, e.message); fallos.push({ campo: 'proceso', msg: e.message }); }
  if (!fallos.length) return;
  // Facebook no deja responder EN PUBLICO a esa persona (#10903) pero el privado SI salio: el cliente ya fue atendido, no es un error que haya que atender
  if (hechos.includes('privado') && fallos.every((x) => x.campo === 'respuesta' && /10903|1893049|cant reply to this activity|can't reply to this activity/i.test(x.msg))) {
    console.log('[comentario] respuesta publica no permitida por Facebook; el privado salio bien', v.comment_id);
    return;
  }
  const f = fallos[0];
  const motivo = errores.aTexto(f.msg);
  const e = { comment_id: v.comment_id, post_id: v.post_id, autor: v.from && v.from.name, autor_id: v.from && v.from.id, accion: 'error', motivo };
  if (fallos.some((x) => x.campo === 'respuesta')) e.respuesta = '';
  if (fallos.some((x) => x.campo === 'privado')) e.privado = '';
  if (fallos.some((x) => x.campo === 'ocultar')) e.oculto = false;
  await store.push('log:comentarios', e).catch((x) => console.error('no se pudo guardar el error', x.message));
  await avisar(`No se pudo responder un comentario (${v.comment_id}): ${errores.explicar(f.msg).titulo}`, { tipo: 'error', comment_id: v.comment_id, psid: v.from && v.from.id, ...(/clave|saldo|api key|quota|IA /i.test(f.msg) ? { donde: 'ia' } : {}) }).catch(() => {});
}

async function _manejarComentario(v, C) {
  if (v.item !== 'comment' || v.verb !== 'add') return;
  if (v.from && String(v.from.id) === String(ctx.pageId() || (ctx.ws() ? '' : process.env.PAGE_ID))) return; // comentario de la propia pagina
  if (!(await store.primeraVez(`cmt:${v.comment_id}`))) return;
  if (!v.message) return void (await store.push('log:comentarios', { comment_id: v.comment_id, post_id: v.post_id, autor: v.from && v.from.name, autor_id: v.from && v.from.id, texto: '(comentario sin texto: foto, sticker o gif)', ts: ahora(), accion: 'ignorar', motivo: 'El comentario no trae texto (foto, sticker o gif), así que el bot no lo contesta.' }));

  await asegurarPerfil(v.from && v.from.id, v.from && v.from.name);
  if (!(await botActivo())) {
    return void (await store.push('log:comentarios', { comment_id: v.comment_id, post_id: v.post_id, autor: v.from && v.from.name, autor_id: v.from && v.from.id, texto: v.message, ts: ahora(), accion: 'apagado', motivo: 'El bot está apagado desde el botón de arriba del panel.' }));
  }
  const fc = await flujos.buscar(v.message, 'comentarios');
  if (fc) {
    const psid = v.from && v.from.id, nombreC = v.from && v.from.name;
    const reg = { comment_id: v.comment_id, post_id: v.post_id, autor: nombreC, autor_id: psid, texto: v.message, ts: ahora(), accion: 'responder', ...(v.canal === 'instagram' ? { canal: 'instagram' } : {}) };
    const privados = [];
    const io = {
      enviar: async (t) => { privados.push(t); },
      medio: async () => {}, // un mensaje privado desde un comentario solo lleva texto
      publico: async (t) => { if (!t) return; reg.respuesta = t; await C.paso('respuesta', () => meta.responderComentario(v.comment_id, t)); await darLike(v.comment_id); },
      tablero: async () => {}, humano: async () => {}, ia: async () => {}, agente: async () => ({ listo: true }),
    };
    const hayId = !!psid;
    const corrio = await flujoexec.correr(fc, io, hayId ? psid : 'c' + v.comment_id, { texto: v.message, nombre: nombreC });
    if (privados.length) {
      const priv = privados.join('\n\n');
      reg.accion = 'privado'; reg.privado = priv;
      await enviarPrivado(C, v, priv);
      if (psid) {
        const hist = (await store.get(`hist:${psid}`)) || [];
        agregar(hist, 'user', `[Comento en la publicacion]: ${v.message}`);
        agregar(hist, 'assistant', priv);
        await store.set(`hist:${psid}`, hist, 30 * 86400);
      }
    }
    await store.push('log:comentarios', reg);
    return;
  }
  // Configuracion del asistente de comentarios (panel -> Comentarios IA)
  const cc = await comentarios.leer();
  const usarIA = cc.publica.ia;
  const baseC = { comment_id: v.comment_id, post_id: v.post_id, autor: v.from && v.from.name, autor_id: v.from && v.from.id, texto: v.message, ts: ahora(), ...(v.canal === 'instagram' ? { canal: 'instagram' } : {}) };
  // Moderacion previa de comentarios negativos (si la respuesta con IA va a decidirlo ella misma, no se repite)
  if (cc.negativos.moderar && (!usarIA || !cc.publica.automatica)) {
    let m = null;
    try { m = await ai.moderar(v.message); } catch (e) { console.error('moderar', e.message); }
    if (m && m.eliminar) {
      const okO = await C.paso('ocultar', () => meta.ocultarComentario(v.comment_id));
      return void (await store.push('log:comentarios', { ...baseC, accion: 'ocultar', oculto: okO, motivo: m.motivo }));
    }
  }
  // "Respuesta publica automatica" apagada: el asistente solo modera y no responde
  if (!cc.publica.automatica) return void (await store.push('log:comentarios', { ...baseC, accion: 'ignorar', motivo: 'Respuesta automatica apagada' }));
  // Comentario en un ANUNCIO con su propia configuracion (Comentarios IA -> Anuncios; viene apagada)
  const regAn = await anunciosIA.elegir(v.post_id, v._anuncio === true);
  if (regAn) return void (await responderAnuncio(v, C, cc, regAn, baseC));
  if (!cc.publica.ia) {
    // Texto fijo: solo se envia lo que esta escrito y activo en el panel (Comentarios IA).
    const pubG = comentarios.elegirPublica(cc, '');
    const privG = cc.venta.activa && cc.venta.bienvenida_activa ? bienvenidaPara(cc, v.from && v.from.name) : '';
    if (!pubG && !privG) {
      await store.push('log:comentarios', { ...baseC, accion: 'ignorar', motivo: 'El bot no respondió porque no hay ningún texto activo: escribe la respuesta pública en Comentarios IA → Respuesta pública, activa Responder con IA, o crea un flujo. (El me gusta sí se da si está activado.)' });
      return void (await darLike(v.comment_id));
    }
    await store.push('log:comentarios', { ...baseC, accion: privG ? 'privado' : 'responder', respuesta: pubG || undefined, privado: privG || undefined });
    if (pubG) await C.paso('respuesta', () => meta.responderComentario(v.comment_id, pubG));
    await darLike(v.comment_id);
    if (privG) {
      await enviarPrivado(C, v, privG);
      const psid = v.from && v.from.id;
      if (psid) {
        await store.set(`bv:${psid}`, 1, 30 * 86400);
        const hist = (await store.get(`hist:${psid}`)) || [];
        agregar(hist, 'user', `[Comento en la publicacion]: ${v.message}`);
        agregar(hist, 'assistant', privG);
        await store.set(`hist:${psid}`, hist, 30 * 86400);
      }
    }
    return;
  }

  const r = await pensar({ canal: 'comentario', psid: v.from && v.from.id, historial: [], texto: v.message, autor: v.from && v.from.name });
  const base = { comment_id: v.comment_id, post_id: v.post_id, autor: v.from && v.from.name, autor_id: v.from && v.from.id, texto: v.message, ts: ahora(), ...(v.canal === 'instagram' ? { canal: 'instagram' } : {}) };
  const reg = (extra) => store.push('log:comentarios', { ...base, ...extra });

  if (r.accion === 'ocultar' && cc.guardada && !cc.negativos.moderar) r.accion = 'ignorar'; // moderacion apagada en el panel
  if (r.accion === 'ocultar') { const okO = await C.paso('ocultar', () => meta.ocultarComentario(v.comment_id)); return void (await reg({ accion: 'ocultar', oculto: okO })); }
  if (r.accion === 'ignorar') return void (await reg({ accion: 'ignorar' }));
  if (r.accion === 'humano') { await reg({ accion: 'humano', motivo: r.motivo }); return void (await avisar(`Comentario que requiere humano (${v.comment_id}): ${v.message} | ${r.motivo || ''}`, { tipo: 'humano', comment_id: v.comment_id, psid: v.from && v.from.id, donde: 'faq', pregunta: String(v.message || '').slice(0, 200) })); }

  if (r.accion === 'privado' && cc.guardada && !cc.venta.activa) r.accion = 'responder'; // venta por privado apagada
  // Si hay bienvenida escrita en el panel y esta activa, ESA es el mensaje privado, siempre: no depende de lo que decida la IA.
  if ((r.accion === 'responder' || r.accion === 'privado') && cc.venta.activa && cc.venta.bienvenida_activa) {
    const bien = bienvenidaPara(cc, v.from && v.from.name);
    if (bien) { r.accion = 'privado'; r.mensaje_privado = bien; if (v.from && v.from.id) await store.set(`bv:${v.from.id}`, 1, 30 * 86400); }
  }
  await reg({ accion: r.accion, respuesta: r.mensaje, privado: r.accion === 'privado' ? r.mensaje_privado : undefined });
  if (r.mensaje) await C.paso('respuesta', () => meta.responderComentario(v.comment_id, r.mensaje));
  await darLike(v.comment_id);
  if (r.accion === 'privado' && r.mensaje_privado) {
    await enviarPrivado(C, v, r.mensaje_privado);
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

// Comentario de un anuncio: respuesta publica + mensaje privado + producto segun la configuracion de ese anuncio.
async function responderAnuncio(v, C, cc, rg, baseC) {
  const cat = await productosLib.leer();
  const prod = cat.items.find((i) => i.id === rg.producto_id && i.activo) || null;
  const psid = v.from && v.from.id;
  const r = await ai.anuncio({ texto: v.message, autor: v.from && v.from.name, regla: rg, producto: prod, psid });
  const reg = (extra) => store.push('log:comentarios', { ...baseC, anuncio: rg.nombre, ...extra });
  if (r.accion === 'ocultar' && cc.negativos.moderar) {
    const okO = await C.paso('ocultar', () => meta.ocultarComentario(v.comment_id));
    return void (await reg({ accion: 'ocultar', oculto: okO, motivo: r.motivo }));
  }
  if (r.accion === 'ocultar' || r.accion === 'ignorar') return void (await reg({ accion: 'ignorar', motivo: r.motivo || 'Sin respuesta' }));
  if (r.accion === 'humano') {
    await reg({ accion: 'humano', motivo: r.motivo });
    return void (await avisar(`Comentario de anuncio que requiere humano (${v.comment_id}): ${v.message} | ${r.motivo || ''}`, { tipo: 'humano', comment_id: v.comment_id, psid }));
  }
  const primero = String((v.from && v.from.name) || '').trim().split(/\s+/)[0] || '';
  const fijo = String((rg.privado && rg.privado.mensaje) || '').replace(/\{nombre\}/gi, primero).replace(/ {2,}/g, ' ').replace(/\s+,/g, ',').trim();
  const priv = rg.privado && rg.privado.activo === false ? '' : (fijo || r.mensaje_privado);
  const pub = rg.publica && rg.publica.responder === false ? '' : r.mensaje;
  await reg({ accion: priv ? 'privado' : 'responder', respuesta: pub || undefined, privado: priv || undefined });
  if (pub) await C.paso('respuesta', () => meta.responderComentario(v.comment_id, pub));
  await darLike(v.comment_id, !(rg.publica && rg.publica.me_gusta === false));
  if (priv) {
    await enviarPrivado(C, v, priv);
    if (psid) {
      await store.set(`bv:${psid}`, 1, 30 * 86400);
      if (prod) await productosLib.recordar(psid, prod.id, cat.items);
      const hist = (await store.get(`hist:${psid}`)) || [];
      agregar(hist, 'user', `[Comento en el anuncio${prod ? ' de ' + prod.nombre : ''}]: ${v.message}`);
      agregar(hist, 'assistant', priv);
      await store.set(`hist:${psid}`, hist, 30 * 86400);
    }
  }
}

async function procesarEntrada(entry) {
  for (const ev of entry.messaging || []) {
    try { await manejarMensaje(ev); } catch (e) { console.error('msg', e); }
  }
  for (const ch of entry.changes || []) {
    if (ch.field !== 'feed') continue;
    const v = ch.value || {};
    // Comentario borrado en Facebook (desde la pagina o desde Business Suite): tambien se borra del panel
    if (v.item === 'comment' && (v.verb === 'remove' || v.verb === 'delete') && v.comment_id) {
      try {
        const n = await store.quitarLog('log:comentarios', 'comment_id', v.comment_id);
        console.log('[comentario] borrado en Facebook, se quito del panel', v.comment_id, n);
      } catch (e) { console.error('no se pudo quitar el comentario borrado', v.comment_id, e.message); }
      continue;
    }
    try { await manejarComentario(v); } catch (e) { console.error('cmt', e); }
  }
}

// Cada pagina conectada tiene sus propios datos y su propio token: se trabaja dentro de su contexto.
async function procesar(body) {
  if (body.object === 'instagram') return procesarInstagram(body);
  if (body.object === 'whatsapp_business_account') return procesarWhatsApp(body);
  if (body.object !== 'page') return;
  for (const entry of body.entry || []) {
    try {
      const loc = await espacios.buscar('page', entry.id); // de que espacio es esta pagina (si no esta en el indice, es del dueno)
      await ctx.run({ ws: loc ? loc.ws : '' }, () => paginas.correr(entry.id, () => procesarEntrada(entry)));
    }
    catch (e) {
      if (e.codigo === 'pagina') console.warn('[webhook] evento de una pagina que no esta conectada (' + entry.id + '): se ignora');
      else console.error('entrada', e);
    }
  }
}

// Instagram: Meta avisa con el id de la CUENTA de Instagram; se busca a que pagina pertenece y se trabaja con su acceso.
// Los comentarios entran al mismo flujo que los de Facebook (mismas reglas y textos); los mensajes directos, igual que Messenger.
async function procesarInstagram(body) {
  const ig = require('./instagram');
  for (const entry of body.entry || []) {
    try {
      const loc = await espacios.buscar('ig', entry.id); // de que espacio es esta cuenta de Instagram
      await ctx.run({ ws: loc ? loc.ws : '' }, async () => {
      const pagina = (loc && loc.pagina) || await ig.paginaDe(entry.id);
      await paginas.correr(pagina, () => ctx.con({ canal: 'instagram', igId: String(entry.id) }, async () => {
        for (const ev of entry.messaging || []) {
          if (ev.sender && String(ev.sender.id) !== String(entry.id)) await ig.marcar(ev.sender.id).catch(() => {});
          try { await manejarMensaje(ev); } catch (e) { console.error('ig msg', e); }
        }
        for (const ch of entry.changes || []) {
          if (ch.field === 'messages' && ch.value && ch.value.sender && ch.value.message) { // Meta tambien manda los mensajes asi (en la prueba del panel de Meta)
            if (String(ch.value.sender.id) !== String(entry.id)) await ig.marcar(ch.value.sender.id).catch(() => {});
            try { await manejarMensaje(ch.value); } catch (e) { console.error('ig msg', e); }
            continue;
          }
          if (ch.field !== 'comments') continue;
          const c = ch.value || {};
          if (!c.id || !c.text || (c.from && String(c.from.id) === String(entry.id))) continue; // sin texto o es la propia cuenta
          const v = { item: 'comment', verb: 'add', comment_id: c.id, post_id: (c.media && c.media.id) || '', message: c.text, from: { id: c.from && c.from.id, name: (c.from && c.from.username) || '' }, canal: 'instagram' };
          await ig.marcar(c.from && c.from.id).catch(() => {});
          try { await manejarComentario(v); } catch (e) { console.error('ig cmt', e); }
        }
      }));
      });
    } catch (e) { console.error('[instagram] entrada', e.message); }
  }
}

// ---------- WhatsApp (API oficial de Meta) ----------
// Cada mensaje del cliente se convierte a la misma forma que uno de Messenger y entra por el MISMO asistente:
// mismas reglas, mismos flujos, mismos pedidos. El cliente se identifica como "wa:<numero>".
async function procesarWhatsApp(body) {
  for (const entry of body.entry || []) {
    for (const ch of entry.changes || []) {
      if (ch.field !== 'messages') continue;
      const v = ch.value || {};
      const phoneId = v.metadata && v.metadata.phone_number_id;
      const loc = await espacios.buscar('wa', phoneId); // de que espacio es este numero (sin indice: el del dueno, como siempre)
      const enEspacio = (fn) => (loc ? ctx.run({ ws: loc.ws }, () => paginas.correr(loc.pagina || '', fn)) : fn());
      const nombres = {};
      for (const c of v.contacts || []) if (c && c.wa_id) nombres[c.wa_id] = (c.profile && c.profile.name) || '';
      // El cliente leyo nuestro mensaje: sale "Visto" (palomitas azules) en el panel
      try {
        await enEspacio(async () => {
          for (const st of v.statuses || []) {
            if (st && st.status === 'read' && st.recipient_id) await store.set(`visto:wa:${st.recipient_id}`, (Number(st.timestamp) * 1000) || Date.now(), 30 * 86400).catch(() => {});
          }
          for (const m of v.messages || []) {
            try { await manejarWhatsApp(m, phoneId, nombres[m.from] || ''); } catch (e) { console.error('[whatsapp] mensaje', e && e.message); }
          }
        });
      } catch (e) { console.error('[whatsapp] espacio', e && e.message); }
    }
  }
}

async function manejarWhatsApp(m, phoneId, nombre) {
  if (!m || !m.from || !m.id) return;
  const waapi = require('./waapi');
  const psid = 'wa:' + String(m.from).replace(/\D/g, '');
  await store.set('wa:num:' + String(m.from).replace(/\D/g, ''), phoneId || '', 90 * 86400).catch(() => {}); // por que numero nuestro nos escribio (para contestarle por el mismo)
  const ya = (await store.get(`perfil:${psid}`).catch(() => null)) || {};
  if (nombre && ya.nombre !== nombre) await store.set(`perfil:${psid}`, { nombre, foto: '', ts: ahora() }, 30 * 86400);
  try { // su celular ya se sabe: es el numero desde el que escribe
    const prev = (await store.get(`dato:${psid}`)) || {};
    if (!prev.tel) await store.set(`dato:${psid}`, { ...prev, tel: require('./telefono').bonito('+' + String(m.from).replace(/\D/g, '')) }, 365 * 86400);
  } catch (e) { /* el celular tambien se reconoce del texto */ }

  const ev = { sender: { id: psid }, recipient: { id: phoneId || '' }, timestamp: (Number(m.timestamp) * 1000) || Date.now(), message: { mid: 'wa.' + m.id } };
  const tipo = m.type;
  if (tipo === 'text') ev.message.text = (m.text && m.text.body) || '';
  else if (tipo === 'button') ev.message.text = (m.button && (m.button.text || m.button.payload)) || '';
  else if (tipo === 'interactive') { const i = m.interactive || {}; ev.message.text = (i.button_reply && i.button_reply.title) || (i.list_reply && i.list_reply.title) || ''; }
  else if (tipo === 'location' && m.location) ev.message.attachments = [{ type: 'location', payload: { coordinates: { lat: m.location.latitude, long: m.location.longitude } } }];
  else if (['image', 'audio', 'video', 'document'].includes(tipo) && m[tipo]) {
    if (m[tipo].caption) ev.message.text = m[tipo].caption;
    try {
      const d = await waapi.datosMedia(m[tipo].id);
      ev.message.attachments = [{ type: tipo === 'document' ? 'file' : tipo, title: m.document && m.document.filename, payload: { url: d.url, headers: d.headers } }];
    } catch (e) { ev.message.attachments = [{ type: tipo === 'document' ? 'file' : tipo, payload: {} }]; console.error('[whatsapp] archivo', e.message); }
  } else return; // reacciones, stickers y otros: nada que contestar
  if (!ev.message.text && !(ev.message.attachments || []).length) return;
  if (await store.primeraVez(`wamsg:${m.id}`, 3600) === false) return;

  await ctx.con({ canal: 'whatsapp' }, async () => {
    if (!(await callado(psid))) waapi.marcarLeido(phoneId, m.id).catch(() => {}); // solo se marca leido si el asistente lo va a atender
    await manejarMensaje(ev);
  });
}

const sincronizarAnuncios = (op) => anuncios.sincronizar(manejarComentario, op);
// Recordatorios a clientes que se quedaron en silencio (config en el panel > Recordatorios). Se llama cada minuto desde el panel y desde /api/cron.
async function procesarRecordatorios() {
  if (!(await botActivo())) return { enviados: 0, apagado: true };
  if (!(await store.primeraVez('rec:corrida', 45))) return { enviados: 0, saltado: true };
  const recordatorios = require('./recordatorios');
  return recordatorios.procesar({
    enviar: (psid, t) => enviar(psid, t),
    medio: async (psid, tipo, url) => { if (await callado(psid)) return; await meta.enviarAdjunto(psid, tipo, url); await store.push('log:mensajes', { psid, rol: 'bot', texto: media.marcarUrl(tipo, url), ts: ahora() }); },
    nombre: async (psid) => { const p = await store.get(`perfil:${psid}`); return (p && p.nombre) || ''; },
    pausado: async (psid) => await callado(psid),
    // Recordatorios del producto del cliente en su pais (si no tiene, se usan los generales)
    propios: async (psid) => {
      const pais = await paisDeCliente(psid);
      if (!pais) return null;
      const cat = await productosLib.leer();
      const activos = productosLib.paraPais(cat.items, pais).filter((i) => i.activo);
      const id = await store.get(`prod:${psid}`).catch(() => null);
      const it = activos.find((i) => i.id === id) || (activos.length === 1 ? activos[0] : null);
      const rs = it && it.entrada && it.entrada[pais] && it.entrada[pais].recordatorios;
      if (!rs || !rs.some((r) => r.activo)) return null;
      return { fuente: `${it.id}:${pais}`, items: rs };
    },
  });
}

// Un mensaje de prueba (Probar asistente): mismo camino que un mensaje real de Messenger.
async function mensajeDePrueba(psid, texto) {
  await manejarMensaje({ sender: { id: psid }, recipient: { id: 'PAGE' }, timestamp: Date.now(), message: { mid: 'prueba.' + Date.now() + Math.random().toString(36).slice(2, 8), text: texto } });
}

module.exports = { mensajeDePrueba, enviarPedido, procesarRecordatorios, sincronizarAnuncios, botActivo, procesar, asegurarPerfil, agregar, avisar, ioMensajesParaPrueba: (psid) => ioMensajes(psid, []) };
