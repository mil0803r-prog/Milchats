// Configuracion del asistente de comentarios (misma estructura que Chatea Pro):
// informacion del negocio, comentarios negativos, respuesta publica y venta conversacional.
const store = require('./store');
const ctx = require('./ctx');

const CLAVE = 'config:comentarios';
const PAISES = ['Perú', 'Ecuador', 'Guatemala', 'Panamá', 'México', 'Colombia', 'Chile', 'Paraguay'];
const TOPES = { pais_mensaje: 800, pais_prompt: 3000, pais_pregunta: 300, paises: 12, contacto: 200, t_envio: 200, info_extra: 500, prompt_neg: 10000, ej_eliminar: 1000, ej_no_eliminar: 1000, prompt_pub: 3000, prompt_venta: 8000, datos_req: 200, bienvenida: 500, prompt_segunda: 3000, agente_nombre: 60, agente_instr: 1500, agentes: 12, medios: 5, medio_url: 500, medio_texto: 300, variantes: 8, publica_texto: 300, pais_ok: 400, espera_max: 15, intentos_max: 5 };
const DONDE = ['bienvenida', 'segunda', 'conversacion', 'cierre'];

const RECOMENDADO = {
  prompt_neg: `Decide si un comentario de Facebook se debe OCULTAR (eliminar=true) o dejar visible (eliminar=false).

OCULTA cuando el comentario:
- insulta, ofende o usa groserías contra la marca, el equipo u otras personas;
- es spam, trae enlaces ajenos, ofertas de otros negocios o publicidad de la competencia;
- acusa de estafa o fraude a la tienda sin ser un cliente que pide ayuda con su pedido;
- tiene contenido sexual, violento o discriminatorio.

NO OCULTES nunca cuando el comentario:
- pregunta algo (precio, envío, cómo se usa, si sirve para un problema o dolencia): es un cliente interesado, aunque nombre su problema;
- muestra interés de compra, pide información o escribe solo un saludo o emojis;
- es una duda o un reclamo de un cliente real que pide ayuda: eso se atiende, no se esconde.

Ante la duda, NO ocultes.`,
  prompt_pub: `Eres la community manager de la marca. Responde el comentario en público en máximo 40 palabras, con tono cercano y amable, y 1 o 2 emojis.
- Responde lo que preguntó el cliente usando solo la información del negocio; si no la tienes, no inventes.
- Cambia la estructura y las palabras en cada respuesta: nunca repitas la misma frase de un comentario a otro.
- Cierra invitando a continuar por mensaje privado.
- No pongas teléfonos, direcciones ni datos personales en público.`,
  prompt_venta: `Eres la asesora de ventas de la marca y atiendes por mensaje privado a quien comentó o escribió.
- No saludes de nuevo si ya hubo saludo. Responde primero lo que preguntó el cliente y después avanza la venta.
- Usa solo la información del negocio: nunca inventes precios, promociones, tiempos ni beneficios.
- Habla en la moneda del país del cliente y recuerda que el pago es contra entrega.
- Mensajes de 1 a 3 líneas, naturales, con pocos emojis.
- Resuelve objeciones (seguridad, pago al recibir, garantía) con calma y sin presionar.
- Cuando quiera comprar, pide los datos de envío de a uno o dos por mensaje y confirma el pedido al final con un resumen.
- Si hay un reclamo, un tema médico o no tienes el dato, pasa la conversación a una persona.`,
  datos_req: 'Nombre completo, teléfono, ciudad, dirección con referencia y cantidad',
  prompt_segunda: `Eres la asesora de ventas. El cliente acaba de contestar el mensaje de bienvenida diciendo de dónde es (ciudad, departamento, provincia, estado o dirección).
- Lee su ubicación y ubícalo en su país. Si escribió una dirección, toma de ahí la ciudad o el departamento.
- Escribe la segunda respuesta pensada para esa zona: confirma que atiendes ahí con pago contra entrega, dile el tiempo de entrega y el precio en la moneda de su país, usando solo la información del negocio.
- Si la información del negocio no tiene el dato de esa zona, no lo inventes: dile que lo confirmas con el equipo.
- Máximo 3 líneas, tono cercano, 1 o 2 emojis.
- Cierra con UNA pregunta que avance la venta (por ejemplo, cuántas unidades quiere).`,
};


// Agentes especialistas que se pueden agregar a cada paso del flujo de venta (el panel los ofrece como plantillas).
// Son instrucciones, no datos: no traen precios, promociones ni cifras de ninguna tienda.
const AGENTES_PLANTILLA = {
  direccion: { nombre: 'Validar dirección', donde: 'cierre', instrucciones: `Cuando el cliente te dé su dirección, revísala antes de seguir:
- Debe tener ciudad o departamento, calle o barrio y una referencia para ubicar la casa.
- Si falta algo, pídelo con amabilidad, de a una sola cosa por mensaje.
- Si la ciudad no coincide con el país que dijo, confírmalo antes de continuar.
- Cuando esté completa, repítela en una línea y pregunta si es correcta.` },
  telefono: { nombre: 'Validar teléfono', donde: 'cierre', instrucciones: `Revisa que el teléfono del cliente tenga el formato normal de celular de su país (Perú 9 dígitos, México 10, Ecuador 10 empezando en 09, Guatemala 8, Panamá 8). Si se ve incompleto o con letras, pídelo de nuevo con amabilidad. No pidas el teléfono si ya lo dio.` },
  confirmar: { nombre: 'Confirmar pedido', donde: 'cierre', instrucciones: `Antes de cerrar, resume en pocas líneas: producto, cantidad, total en la moneda de su país, dirección y teléfono, y pregunta "¿Todo correcto?". Toma el pedido solo cuando el cliente confirme. Si cambia algo, corrige y vuelve a resumir.` },
  objeciones: { nombre: 'Resolver objeciones', donde: 'conversacion', instrucciones: `Si el cliente duda (seguridad, pago al recibir, garantía, tiempo de entrega o precio), responde con calma y sin presionar, usando solo la información del negocio. Reconoce la duda primero, responde en 2 líneas y vuelve a preguntar qué necesita. Si el dato no está, no lo inventes.` },
  combo: { nombre: 'Ofrecer más unidades', donde: 'conversacion', instrucciones: `Si en la información del negocio existe una promoción o combo para llevar más unidades, menciónala una sola vez y sin insistir. Si no existe ninguna, no ofrezcas nada ni inventes descuentos.` },
  pais: { nombre: 'Validar ciudad, departamento y país', donde: 'segunda', instrucciones: `Cuando el cliente diga de dónde es, valida su ciudad, su departamento (o provincia o estado) y a qué país pertenecen.
- Si la ciudad o el departamento existe en más de un país y el cliente no dijo el país, pregúntale "¿De qué país eres?" y espera su respuesta. No asumas el país.
- Si no reconoces esa ciudad, pídele que la escriba de nuevo o que te diga su país.
- Un departamento, provincia o estado también vale: "Cundinamarca" es de Colombia, "Jalisco" de México, "Pichincha" de Ecuador, "Petén" de Guatemala, "Chiriquí" de Panamá y "Arequipa" de Perú.
- Si la ubicación es válida, envíale la siguiente respuesta pensada para su zona.
- Con el país entendido, el cliente queda ubicado solo en el tablero de su país (por ejemplo, Tablero Colombia) y sigue el flujo configurado para ese país.` },
  referencia: { nombre: 'Pedir referencia de ubicación', donde: 'segunda', instrucciones: `Si el cliente solo dijo el país o una ciudad muy grande, pídele además su barrio o zona para confirmar que llegamos ahí. Hazlo en una sola pregunta corta.` },
  personalizado: { nombre: 'Agente personalizado', donde: 'conversacion', instrucciones: '' },
};
const NOMBRE_DONDE = { bienvenida: 'después de la bienvenida', segunda: 'en la segunda respuesta', conversacion: 'en la conversación de venta', cierre: 'al cerrar el pedido' };
function agentesTexto(c, donde) {
  const l = (c.venta.agentes || []).filter((a) => a.activo && donde.includes(a.donde));
  if (!l.length) return '';
  return 'AGENTES ESPECIALISTAS (sigue ademas estas instrucciones cuando corresponda):\n' + l.map((a) => `- ${a.nombre} (${NOMBRE_DONDE[a.donde]}):\n${a.instrucciones}`).join('\n');
}

const DEFECTO = {
  negocio: { pais: 'Perú', contacto: '', t_envio: '', info_extra: '' },
  negativos: { moderar: false, prompt: '', ej_eliminar: '', ej_no_eliminar: '' },
  publica: { automatica: true, me_gusta: true, ia: false, texto: '', texto_variantes: [], prompt: '', max_palabras: 40, aut_link: false, aut_precio: true },
  venta: { seguir_tableros: true, tableros_off: [], responder_dudas: true, dudas_off: [], activa: true, prompt: '', datos_req: '', bienvenida: '', bienvenida_activa: true, bienvenida_variantes: [], segunda_ia: true, segunda_prompt: '', agentes: [], medios: [], pais_pregunta: '', paises: {}, espera_seg: 4, pais_ok_activo: true, pais_ok_mensaje: '¡Perfecto! 🙌 Sí hacemos envíos a {pais} {bandera} con pago contra entrega. Cuéntame, ¿qué te gustaría saber?', sin_flujo: 'perfecto', humano_falta: false, pais_intentos: 2, recoger_telefono: true, reconocer_nombre: false, reconocer_estado: false },
};

const txt = (v, max, nombre) => {
  const s = String(v == null ? '' : v).replace(/\r\n/g, '\n').trim();
  if (s.length > max) throw new Error(`"${nombre}" supera el tope de ${max} caracteres`);
  return s;
};
const entero = (v, d, min, max, nombre) => { if (v === undefined || v === null || v === '') return d; const n = Math.round(Number(v)); if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${nombre}: elige un numero entre ${min} y ${max}`); return n; };
const bool = (v, d) => (typeof v === 'boolean' ? v : d);

// Imagenes o videos que se envian junto con la segunda respuesta (URL publica https).
// Variaciones de la bienvenida: se usa una al azar cada vez (el mensaje no sale siempre igual).
function variantes(l, max, nom) {
  max = max || TOPES.bienvenida; nom = nom || 'de la bienvenida';
  if (l == null) return [];
  if (!Array.isArray(l)) throw new Error('Las variaciones tienen un formato no valido');
  if (l.length > TOPES.variantes) throw new Error(`Puedes guardar hasta ${TOPES.variantes} variaciones`);
  return l.map((t, i) => txt(t, max, `Variacion ${i + 1} ${nom}`)).filter(Boolean);
}
// Respuesta publica fija: la principal o una de sus variaciones, al azar.
function elegirPublica(c, porDefecto) {
  const pool = [c.publica.texto || porDefecto || '', ...(c.publica.texto_variantes || [])].filter(Boolean);
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : '';
}
// Texto de bienvenida a enviar: el principal o una de sus variaciones, al azar.
function elegirBienvenida(c, porDefecto) {
  const base = c.venta.bienvenida || porDefecto || '';
  const pool = [base, ...(c.venta.bienvenida_variantes || [])].filter(Boolean);
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : '';
}
function medios(l) {
  if (l == null) return [];
  if (!Array.isArray(l)) throw new Error('Las imagenes y videos tienen un formato no valido');
  if (l.length > TOPES.medios) throw new Error(`Puedes enviar hasta ${TOPES.medios} imagenes o videos`);
  return l.map((m, i) => {
    m = m || {};
    const url = txt(m.url, TOPES.medio_url, `Enlace de la imagen o video ${i + 1}`);
    let ok = false; try { const u = new URL(url); ok = u.protocol === 'https:' && !!u.hostname.includes('.'); } catch { /* invalida */ }
    if (!ok) throw new Error(`El enlace de la imagen o video ${i + 1} debe empezar con https:// y ser publico`);
    return {
      id: String(m.id || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) || 'm' + (i + 1),
      tipo: m.tipo === 'video' ? 'video' : 'imagen', url,
      texto: txt(m.texto, TOPES.medio_texto, `Texto de la imagen o video ${i + 1}`),
      activo: bool(m.activo, true),
    };
  });
}
// Flujo por pais: cuando el cliente queda en el tablero de ese pais se envia este mensaje (y sus imagenes o videos)
// y la IA sigue la conversacion con las instrucciones de ese pais.
function paises(o) {
  if (o == null) return {};
  if (typeof o !== 'object' || Array.isArray(o)) throw new Error('Los flujos por pais tienen un formato no valido');
  const ids = Object.keys(o);
  if (ids.length > TOPES.paises) throw new Error(`Puedes configurar hasta ${TOPES.paises} paises`);
  const out = {};
  for (const id of ids) {
    if (!/^[a-z0-9-]{2,30}$/.test(id)) throw new Error('Pais no valido');
    const f = o[id] || {};
    const mensaje = txt(f.mensaje, TOPES.pais_mensaje, `Mensaje de ${id}`);
    const prompt = txt(f.prompt, TOPES.pais_prompt, `Instrucciones de ${id}`);
    const ms = medios(f.medios);
    if (!mensaje && !prompt && !ms.length) continue; // sin nada configurado no se guarda
    out[id] = { activo: bool(f.activo, true), mensaje, prompt, medios: ms };
  }
  return out;
}
// Flujo activo de un pais (o null)
// Despues de reconocer el pais, el bot sigue el flujo del tablero de ese pais (Comentarios IA > Venta conversacional > Al reconocer el pais).
// Se puede apagar todo, o solo algunos paises.
function tableroEncendido(c, pais) {
  const v = (c && c.venta) || {};
  return v.seguir_tableros !== false && !(Array.isArray(v.tableros_off) && v.tableros_off.includes(pais));
}

// Cliente que ya esta en el tablero de un pais (ya dio su zona o ya pidio): ¿el bot le responde sus dudas?
function respondeDudas(c, pais) {
  const v = (c && c.venta) || {};
  return v.responder_dudas !== false && !(Array.isArray(v.dudas_off) && v.dudas_off.includes(pais));
}

function flujoPais(c, id) {
  const f = id && c && c.venta && c.venta.paises && c.venta.paises[id];
  return f && f.activo ? f : null;
}
// {nombre} {ciudad} {departamento} {pais} {bandera}
function rellenarPais(t, d) {
  d = d || {};
  return String(t || '').replace(/\{(nombre|ciudad|departamento|pais|bandera)\}/g, (_, k) => d[k] || '').replace(/\(\s*\)/g, '').replace(/[ \t]{2,}/g, ' ').replace(/ +([,.!?¡¿])/g, '$1').trim();
}
function agentes(l) {
  if (l == null) return [];
  if (!Array.isArray(l)) throw new Error('Los agentes tienen un formato no valido');
  if (l.length > TOPES.agentes) throw new Error(`Puedes tener hasta ${TOPES.agentes} agentes`);
  const ids = new Set();
  return l.map((a, i) => {
    a = a || {};
    const nombre = txt(a.nombre, TOPES.agente_nombre, `Nombre del agente ${i + 1}`);
    const instrucciones = txt(a.instrucciones, TOPES.agente_instr, `Instrucciones de "${nombre || 'agente ' + (i + 1)}"`);
    if (!nombre || !instrucciones) throw new Error(`El agente ${i + 1} necesita nombre e instrucciones`);
    let id = String(a.id || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) || 'a' + (i + 1);
    while (ids.has(id)) id += 'x';
    ids.add(id);
    return { id, nombre, donde: DONDE.includes(a.donde) ? a.donde : 'cierre', instrucciones, activo: bool(a.activo, true) };
  });
}

function normalizar(c) {
  c = c || {}; const n = c.negocio || {}, g = c.negativos || {}, p = c.publica || {}, v = c.venta || {};
  const d = DEFECTO;
  const mp = Math.round(Number(p.max_palabras));
  return {
    negocio: {
      pais: PAISES.includes(n.pais) ? n.pais : d.negocio.pais,
      contacto: txt(n.contacto, TOPES.contacto, 'Página o número de contacto'),
      t_envio: txt(n.t_envio, TOPES.t_envio, 'Tiempo de envío'),
      info_extra: txt(n.info_extra, TOPES.info_extra, 'Información adicional del negocio'),
    },
    negativos: {
      moderar: bool(g.moderar, d.negativos.moderar),
      prompt: txt(g.prompt, TOPES.prompt_neg, 'Criterio de comentarios negativos'),
      ej_eliminar: txt(g.ej_eliminar, TOPES.ej_eliminar, 'Ejemplos a ocultar'),
      ej_no_eliminar: txt(g.ej_no_eliminar, TOPES.ej_no_eliminar, 'Ejemplos a NO ocultar'),
    },
    publica: {
      automatica: bool(p.automatica, d.publica.automatica),
      me_gusta: bool(p.me_gusta, d.publica.me_gusta),
      texto: txt(p.texto, TOPES.publica_texto, 'Respuesta pública (texto fijo)'),
      texto_variantes: variantes(p.texto_variantes, TOPES.publica_texto, 'de la respuesta pública'),
      ia: bool(p.ia, d.publica.ia),
      prompt: txt(p.prompt, TOPES.prompt_pub, 'Respuesta pública'),
      max_palabras: mp >= 10 && mp <= 120 ? mp : d.publica.max_palabras,
      aut_link: bool(p.aut_link, d.publica.aut_link),
      aut_precio: bool(p.aut_precio, d.publica.aut_precio),
    },
    venta: {
      activa: bool(v.activa, d.venta.activa),
      prompt: txt(v.prompt, TOPES.prompt_venta, 'Venta conversacional'),
      datos_req: txt(v.datos_req, TOPES.datos_req, 'Datos que pide la IA'),
      bienvenida: txt(v.bienvenida, TOPES.bienvenida, 'Mensaje de bienvenida'),
      bienvenida_activa: bool(v.bienvenida_activa, d.venta.bienvenida_activa),
      bienvenida_variantes: variantes(v.bienvenida_variantes),
      segunda_ia: bool(v.segunda_ia, d.venta.segunda_ia),
      segunda_prompt: txt(v.segunda_prompt, TOPES.prompt_segunda, 'Segunda respuesta con IA'),
      agentes: agentes(v.agentes),
      medios: medios(v.medios),
      pais_pregunta: txt(v.pais_pregunta, TOPES.pais_pregunta, 'Pregunta del pais'),
      paises: paises(v.paises),
      espera_seg: entero(v.espera_seg, d.venta.espera_seg, 0, TOPES.espera_max, 'Segundos de espera'),
      pais_ok_activo: bool(v.pais_ok_activo, d.venta.pais_ok_activo),
      pais_ok_mensaje: v.pais_ok_mensaje === undefined ? d.venta.pais_ok_mensaje : txt(v.pais_ok_mensaje, TOPES.pais_ok, 'Mensaje al reconocer el pais'),
      responder_dudas: bool(v.responder_dudas, d.venta.responder_dudas),
      dudas_off: [...new Set((Array.isArray(v.dudas_off) ? v.dudas_off : d.venta.dudas_off || []).map((x) => String(x || '').toLowerCase()).filter((x) => /^[a-z0-9-]{2,30}$/.test(x)))].slice(0, 60),
      seguir_tableros: bool(v.seguir_tableros, d.venta.seguir_tableros),
      tableros_off: [...new Set((Array.isArray(v.tableros_off) ? v.tableros_off : d.venta.tableros_off || []).map((x) => String(x || '').toLowerCase()).filter((x) => /^[a-z0-9-]{2,30}$/.test(x)))].slice(0, 60),
      sin_flujo: ['perfecto', 'ia', 'silencio'].includes(v.sin_flujo) ? v.sin_flujo : d.venta.sin_flujo,
      humano_falta: bool(v.humano_falta, d.venta.humano_falta),
      recoger_telefono: bool(v.recoger_telefono, d.venta.recoger_telefono),
      reconocer_nombre: bool(v.reconocer_nombre, d.venta.reconocer_nombre),
      reconocer_estado: bool(v.reconocer_estado, d.venta.reconocer_estado),
      pais_intentos: entero(v.pais_intentos, d.venta.pais_intentos, 1, TOPES.intentos_max, 'Veces que pregunta el pais'),
    },
  };
}

// Cada pagina conectada tiene su propia configuracion: la memoria rapida es por pagina.
const caches = new Map();
async function leer() {
  const pg = ctx.pagina(), c = caches.get(pg);
  if (c && Date.now() - c.ts < 15000) return c.cfg;
  let v = null; try { v = await store.get(CLAVE); } catch { /* sin base: valores por defecto */ }
  let cfg; try { cfg = normalizar(v && v.cfg); } catch { cfg = normalizar(null); }
  Object.defineProperty(cfg, 'guardada', { value: !!(v && v.cfg), enumerable: false }); // sin guardar = comportamiento anterior
  caches.set(pg, { cfg, ts: Date.now() });
  return cfg;
}
async function guardar(cfg, por) {
  const limpia = normalizar(cfg);
  await store.set(CLAVE, { cfg: limpia, por, ts: new Date().toISOString() }, 0);
  caches.delete(ctx.pagina());
  return limpia;
}
async function meta() { const v = await store.get(CLAVE); return v ? { por: v.por, ts: v.ts } : null; }

// ---- Lo que se le agrega a la IA ----
function datosNegocio(c) {
  const n = c.negocio, l = [`Pais de operacion: ${n.pais}.`];
  if (n.contacto) l.push(`Contacto: ${n.contacto}`);
  if (n.t_envio) l.push(`Tiempo de envio: ${n.t_envio}`);
  if (n.info_extra) l.push(`Informacion adicional del negocio: ${n.info_extra}`);
  return l.join('\n');
}
// canal: 'comentario' | 'messenger'
function bloque(c, canal) {
  const partes = [`=== CONFIGURACION DEL ASISTENTE ===\n${datosNegocio(c)}`];
  if (canal === 'comentario') {
    const p = c.publica;
    partes.push(`RESPUESTA PUBLICA (maximo ${p.max_palabras} palabras):\n${p.prompt || RECOMENDADO.prompt_pub}\n` +
      `${p.aut_link ? 'Puedes incluir enlaces del negocio en la respuesta publica.' : 'No pongas enlaces en la respuesta publica: invita al mensaje privado.'}\n` +
      `${p.aut_precio ? 'Puedes decir el precio en la respuesta publica.' : 'No digas el precio en publico: invita al mensaje privado.'}`);
    if (c.negativos.moderar) {
      partes.push(`COMENTARIOS NEGATIVOS (usa accion "ocultar" solo si aplica):\n${c.negativos.prompt || RECOMENDADO.prompt_neg}` +
        (c.negativos.ej_eliminar ? `\nEjemplos que SI se ocultan:\n${c.negativos.ej_eliminar}` : '') +
        (c.negativos.ej_no_eliminar ? `\nEjemplos que NO se ocultan:\n${c.negativos.ej_no_eliminar}` : ''));
    } else partes.push('No uses la accion "ocultar": la moderacion automatica esta apagada.');
  } else if (c.venta.activa) {
    partes.push(`VENTA CONVERSACIONAL:\n${c.venta.prompt || RECOMENDADO.prompt_venta}\nDatos que debes pedir para completar la compra: ${c.venta.datos_req || RECOMENDADO.datos_req}.`);
    const ag = agentesTexto(c, ['conversacion', 'cierre']);
    if (ag) partes.push(ag);
  }
  return partes.join('\n\n');
}
function promptModeracion(c) {
  const g = c.negativos;
  return `Eres el moderador de comentarios de una pagina de Facebook que vende por contra entrega.\n${g.prompt || RECOMENDADO.prompt_neg}` +
    (g.ej_eliminar ? `\n\nEjemplos que SI se ocultan:\n${g.ej_eliminar}` : '') +
    (g.ej_no_eliminar ? `\n\nEjemplos que NO se ocultan:\n${g.ej_no_eliminar}` : '') +
    `\n\nRESPONDE UNICAMENTE con un objeto JSON (json): {"eliminar": true|false, "motivo": "frase corta"}`;
}

// Estado del Me gusta de cada comentario. Se guarda aparte (clave propia) para que NO dependa de que exista
// la columna me_gusta en la tabla de comentarios: asi siempre se cuenta, y si falla se ve el motivo.
async function anotarLike(id, valor) {
  if (!id) return;
  try { await store.set('mg:' + id, String(valor).slice(0, 160), 60 * 86400); } catch (e) { console.error('anotarLike', e.message); }
}
async function aplicarLikes(filas) {
  const ids = [...new Set((filas || []).map((f) => f.comment_id).filter(Boolean))].slice(0, 600);
  if (!ids.length) return filas;
  let vals = [];
  try { vals = await store.getMany(ids.map((i) => 'mg:' + i)); } catch (e) { console.error('likes', e.message); return filas; }
  const m = {};
  ids.forEach((i, k) => { if (vals[k]) m[i] = vals[k]; });
  return filas.map((f) => (m[f.comment_id] ? { ...f, me_gusta: m[f.comment_id] } : f));
}

module.exports = { respondeDudas, tableroEncendido, anotarLike, aplicarLikes, flujoPais, rellenarPais, elegirPublica, elegirBienvenida, agentesTexto, AGENTES_PLANTILLA, DONDE, datosNegocio, leer, guardar, normalizar, meta, bloque, promptModeracion, DEFECTO, RECOMENDADO, TOPES, PAISES };
