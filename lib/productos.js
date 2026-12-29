// Catalogo de productos: cada producto tiene sus datos ordenados por secciones y un prompt completo (max 12.000 caracteres).
// La IA recibe un indice con todos los productos y el detalle completo SOLO del producto del que habla el cliente.
const crypto = require('crypto');
const store = require('./store');

const KEY = 'config:productos';
const PAISES = [['peru', 'Perú'], ['ecuador', 'Ecuador'], ['guatemala', 'Guatemala'], ['panama', 'Panamá'], ['mexico', 'México'], ['colombia', 'Colombia']];
const PAIS_ID = new Set(PAISES.map((p) => p[0]));
const PAIS_NOM = Object.fromEntries(PAISES);

// Topes (los usa tambien el panel para mostrar contadores)
const TOPES = {
  productos: 30, prompt: 12000, nombre: 80, alias: 20, alias_largo: 40, resumen: 500, beneficios: 1500, incluye: 800, uso: 800,
  precio: 200, envio: 200, pago: 300, garantia: 600, no_decir: 600, enlace: 300, faq: 15, faq_p: 200, faq_r: 500, objeciones: 10,
  mensajes: 5, max_chars_min: 80, max_chars_max: 800,
  asistente_rol: 2000, asistente_restricciones: 2000, asistente_analisis: 2000,
  entrada_bienvenida: 1000, entrada_pregunta: 500, entrada_prompt: 12000, entrada_medios: 10,
};
const RESPUESTA_DEF = { mensajes: 2, max_chars: 300, modo: 'hasta' };

const txt = (v, max) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, max);
const idNuevo = () => 'p_' + crypto.randomBytes(5).toString('hex');

function respuesta(r) {
  r = r || {};
  const n = Math.round(Number(r.mensajes));
  const m = Math.round(Number(r.max_chars));
  return {
    mensajes: Number.isFinite(n) ? Math.min(TOPES.mensajes, Math.max(1, n)) : RESPUESTA_DEF.mensajes,
    max_chars: Number.isFinite(m) ? Math.min(TOPES.max_chars_max, Math.max(TOPES.max_chars_min, m)) : RESPUESTA_DEF.max_chars,
    modo: r.modo === 'exacto' ? 'exacto' : 'hasta',
  };
}

// Comportamiento general de la IA (vale para todos los productos): rol, restricciones y analisis de palabra clave
function asistente(a) {
  a = a || {};
  return { rol: txt(a.rol, TOPES.asistente_rol), restricciones: txt(a.restricciones, TOPES.asistente_restricciones), analisis: !!a.analisis, analisis_prompt: txt(a.analisis_prompt, TOPES.asistente_analisis) };
}
// Lo que se le dice a la IA: quien es, que NO debe hacer y, si el cliente no dijo de que producto habla, como averiguarlo
// Configuracion del asistente POR PAIS: lo que escribas para un pais manda; lo que dejes vacio usa lo General.
function asistentePaises(obj) {
  const out = {};
  for (const [pais] of PAISES) {
    const x = obj && obj[pais];
    if (!x) continue;
    const r = x.respuesta || {};
    const n = r.mensajes == null || r.mensajes === '' ? null : Math.round(Number(r.mensajes));
    const m = r.max_chars == null || r.max_chars === '' ? null : Math.round(Number(r.max_chars));
    const o = {
      rol: txt(x.rol, TOPES.asistente_rol), restricciones: txt(x.restricciones, TOPES.asistente_restricciones),
      analisis: x.analisis === true || x.analisis === false ? x.analisis : null, analisis_prompt: txt(x.analisis_prompt, TOPES.asistente_analisis),
      respuesta: {
        mensajes: Number.isFinite(n) && n != null ? Math.min(TOPES.mensajes, Math.max(1, n)) : null,
        modo: r.modo === 'exacto' || r.modo === 'hasta' ? r.modo : null,
        max_chars: Number.isFinite(m) && m != null ? Math.min(TOPES.max_chars_max, Math.max(TOPES.max_chars_min, m)) : null,
      },
    };
    const vacio = !o.rol && !o.restricciones && o.analisis === null && !o.analisis_prompt && o.respuesta.mensajes == null && !o.respuesta.modo && o.respuesta.max_chars == null;
    if (!vacio) out[pais] = o;
  }
  return out;
}
// Lo que vale para un cliente de ese pais: { rol, restricciones, analisis, analisis_prompt, respuesta }
function efectivo(cfg, pais) {
  const g = asistente(cfg && cfg.asistente), p = (cfg && cfg.asistentePais && cfg.asistentePais[pais]) || {};
  const r = respuesta(cfg && cfg.respuesta), pr = p.respuesta || {};
  return {
    rol: p.rol || g.rol, restricciones: p.restricciones || g.restricciones,
    analisis: p.analisis === true || p.analisis === false ? p.analisis : g.analisis, analisis_prompt: p.analisis_prompt || g.analisis_prompt,
    respuesta: { mensajes: pr.mensajes != null ? pr.mensajes : r.mensajes, modo: pr.modo || r.modo, max_chars: pr.max_chars != null ? pr.max_chars : r.max_chars },
  };
}
function bloqueAsistente(a, items, actualIt) {
  a = asistente(a);
  const s = [];
  if (a.rol) s.push(`=== ROL GENERAL DEL AGENTE (vale para todos los productos) ===\n${a.rol}`);
  if (a.restricciones) s.push(`=== RESTRICCIONES GENERALES (nunca las rompas) ===\n${a.restricciones}`);
  const activos = (items || []).filter((i) => i.activo);
  if (a.analisis && !actualIt && activos.length > 1) {
    s.push(`=== ANÁLISIS DE PALABRA CLAVE: el cliente todavía no dijo qué producto busca ===\nProductos disponibles: ${activos.map((i) => i.nombre).join(' · ')}\n${a.analisis_prompt || 'Pregúntale cuál producto le interesa, mostrando los nombres disponibles.'}\nCuando identifiques el producto, devuelve su id en "producto_id".`);
  }
  return s.join('\n\n');
}

function lista(arr, max, fn) { return (Array.isArray(arr) ? arr : []).slice(0, max).map(fn).filter(Boolean); }
function porPais(arr, max) {
  const vistos = new Set();
  return lista(arr, PAISES.length, (x) => {
    const pais = String((x && x.pais) || '');
    const t = txt(x && x.texto, max);
    if (!PAIS_ID.has(pais) || !t || vistos.has(pais)) return null;
    vistos.add(pais); return { pais, texto: t };
  });
}
const pares = (arr, max, mp, mr) => lista(arr, max, (x) => { const p = txt(x && x.p, mp), r = txt(x && x.r, mr); return p && r ? { p, r } : null; });

// Valida y limpia un producto. Los errores salen en espanol para mostrarlos tal cual en el panel.
// "Entrada por pais": lo que pasa cuando el cliente ya es de un pais y esta en su tablero:
// mensaje de bienvenida, fotos o videos, pregunta de entrada y las instrucciones (prompt) de la IA para ese pais.
function entradaPais(e, nombre) {
  const out = {};
  for (const [pais] of PAISES) {
    const x = e && e[pais];
    if (!x) continue;
    const prompt = String(x.prompt || '').replace(/\r\n/g, '\n').trim();
    if (prompt.length > TOPES.entrada_prompt) throw new Error(`Las instrucciones de «${nombre}» para ${PAIS_NOM[pais]} tienen ${prompt.length.toLocaleString('es')} caracteres y el máximo es ${TOPES.entrada_prompt.toLocaleString('es')}.`);
    const medios = lista(x.medios, TOPES.entrada_medios, (m) => {
      const url = txt(m && m.url, 600);
      if (!url) return null;
      if (!/^https:\/\/\S+$/i.test(url)) throw new Error(`Una imagen o video de ${PAIS_NOM[pais]} no tiene un enlace https válido`);
      return { medio: m.medio === 'video' ? 'video' : 'imagen', url };
    });
    const recordatorios = require('./recordatorios').limpiarItems(x.recordatorios, `«${nombre}» en ${PAIS_NOM[pais]}`);
    const o = { bienvenida: txt(x.bienvenida, TOPES.entrada_bienvenida), medios, pregunta: txt(x.pregunta, TOPES.entrada_pregunta), prompt, recordatorios };
    if (o.bienvenida || o.medios.length || o.pregunta || o.prompt || recordatorios.some((r) => r.activo)) out[pais] = o;
  }
  return out;
}

// Un producto pertenece a UN pais. Los viejos (sin pais) se asignan al primer pais donde ya tienen contenido.
function inferirPais(x) {
  const e = (x && x.entrada) || {};
  for (const [p] of PAISES) { const v = e[p]; if (v && (v.prompt || v.bienvenida || v.pregunta || (v.medios || []).length)) return p; }
  for (const [p] of PAISES) { if (((x && x.precios) || []).some((y) => y && y.pais === p && y.texto)) return p; }
  return '';
}
// Productos que valen para el pais del cliente (los que no tienen pais valen para todos). Sin pais conocido: todos.
function paraPais(items, pais) {
  const p = String(pais || '');
  return p ? (items || []).filter((i) => !i.pais || i.pais === p) : (items || []);
}

function producto(x, n) {
  const nombre = txt(x && x.nombre, TOPES.nombre);
  if (!nombre) throw new Error(`El producto ${n} no tiene nombre`);
  const prompt = String((x && x.prompt) || '').replace(/\r\n/g, '\n').trim();
  if (prompt.length > TOPES.prompt) throw new Error(`El prompt completo de «${nombre}» tiene ${prompt.length.toLocaleString('es')} caracteres y el máximo es ${TOPES.prompt.toLocaleString('es')}. Quita ${(prompt.length - TOPES.prompt).toLocaleString('es')}.`);
  let pais = x && typeof x.pais === 'string' ? x.pais : inferirPais(x);
  if (!PAIS_ID.has(pais)) pais = '';
  const imagen = txt(x && x.imagen, 600);
  if (imagen && !/^https:\/\/\S+$/i.test(imagen)) throw new Error(`La foto de «${nombre}» debe ser un enlace https válido`);
  let id = String((x && x.id) || '');
  if (!/^p_[a-z0-9]{6,16}$/.test(id)) id = idNuevo();
  const mj = x && x.mensajes != null && x.mensajes !== '' ? Math.round(Number(x.mensajes)) : null;
  return {
    id, nombre, pais, imagen, activo: !x || x.activo !== false,
    alias: [...new Set(lista(String((x && x.alias) || '').split(',').concat(Array.isArray(x && x.alias) ? x.alias : []), 80, (a) => txt(a, TOPES.alias_largo)))].slice(0, TOPES.alias),
    resumen: txt(x && x.resumen, TOPES.resumen), beneficios: txt(x && x.beneficios, TOPES.beneficios),
    incluye: txt(x && x.incluye, TOPES.incluye), uso: txt(x && x.uso, TOPES.uso),
    precios: porPais(x && x.precios, TOPES.precio), envio: porPais(x && x.envio, TOPES.envio),
    pago: txt(x && x.pago, TOPES.pago), garantia: txt(x && x.garantia, TOPES.garantia),
    faq: pares(x && x.faq, TOPES.faq, TOPES.faq_p, TOPES.faq_r), objeciones: pares(x && x.objeciones, TOPES.objeciones, TOPES.faq_p, TOPES.faq_r),
    no_decir: txt(x && x.no_decir, TOPES.no_decir), enlace: txt(x && x.enlace, TOPES.enlace), prompt,
    mensajes: mj && mj >= 1 && mj <= TOPES.mensajes ? mj : null,
    entrada: entradaPais(x && x.entrada, nombre),
  };
}

async function leer() {
  const v = (await store.get(KEY).catch(() => null)) || {};
  return { items: (Array.isArray(v.items) ? v.items : []).map((i) => (i && i.pais === undefined ? { ...i, pais: inferirPais(i) } : i)), respuesta: respuesta(v.respuesta), asistente: asistente(v.asistente), asistentePais: asistentePaises(v.asistentePais), por: v.por || null, ts: v.ts || null };
}

async function guardar(body, quien) {
  const items = Array.isArray(body && body.items) ? body.items : [];
  if (items.length > TOPES.productos) throw new Error(`Puedes tener hasta ${TOPES.productos} productos`);
  const limpios = items.map((x, i) => producto(x, i + 1));
  // mismo nombre: solo vale en paises distintos; si alguno no tiene pais aun, cuenta como repetido
  const rep = limpios.map((x) => x.nombre.toLowerCase()).find((n, i, arr) => {
    const mismos = limpios.filter((y, j) => arr[j] === n);
    return mismos.length > 1 && (mismos.some((y) => !y.pais) || new Set(mismos.map((y) => y.pais)).size < mismos.length) ? true : false;
  });
  if (rep) throw new Error(`Hay dos productos llamados «${rep}» en el mismo país. Ponles nombres distintos para que la IA no los confunda.`);
  const previo = (body && (body.asistente === undefined || body.asistentePais === undefined)) ? await leer() : null;
  const v = { items: limpios, respuesta: respuesta(body && body.respuesta), asistente: body && body.asistente !== undefined ? asistente(body.asistente) : previo.asistente, asistentePais: body && body.asistentePais !== undefined ? asistentePaises(body.asistentePais) : previo.asistentePais, por: quien || null, ts: new Date().toISOString() };
  await store.set(KEY, v, 0);
  return v;
}

// ---------- Reconocer de que producto habla el cliente ----------
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();

function coincidencias(texto, items) {
  const t = ' ' + norm(texto) + ' ';
  if (t.trim() === '') return [];
  const out = [];
  for (const it of items) {
    let mejor = 0;
    for (const nombre of [it.nombre, ...(it.alias || [])]) {
      const n = norm(nombre);
      if (n.length >= 3 && t.includes(' ' + n + ' ')) mejor = Math.max(mejor, n.length);
    }
    if (mejor) out.push({ it, largo: mejor });
  }
  return out.sort((a, b) => b.largo - a.largo);
}
// Si el texto nombra claramente UN producto, ese es. Con empate, ninguno (la IA pregunta).
function detectar(texto, items) {
  const c = coincidencias(texto, items);
  if (!c.length) return null;
  if (c.length > 1 && c[0].largo === c[1].largo) return null;
  return c[0].it;
}

async function actual({ psid, texto, items }) {
  const activos = items.filter((i) => i.activo);
  if (!activos.length) return null;
  const nuevo = detectar(texto, activos);
  if (nuevo) { if (psid) await store.set(`prod:${psid}`, nuevo.id, 30 * 86400).catch(() => {}); return nuevo; }
  if (psid) {
    const guardado = await store.get(`prod:${psid}`).catch(() => null);
    const it = guardado && activos.find((i) => i.id === guardado);
    if (it) return it;
  }
  return activos.length === 1 ? activos[0] : null;
}
// La IA tambien puede decir cual es (producto_id); solo se acepta un id que exista y este activo
async function recordar(psid, id, items) {
  if (!psid || !id) return;
  const it = items.find((i) => i.id === String(id) && i.activo);
  if (it) await store.set(`prod:${psid}`, it.id, 30 * 86400).catch(() => {});
}

// ---------- Texto para la IA ----------
const lineaPaises = (arr) => (arr || []).map((x) => `${PAIS_NOM[x.pais]}: ${x.texto}`).join(' · ');

function detalle(it) {
  const s = [];
  const add = (t, v) => { if (v) s.push(`${t}: ${v}`); };
  add('Qué es', it.resumen); add('Beneficios', it.beneficios); add('Qué incluye', it.incluye); add('Cómo se usa', it.uso);
  if ((it.precios || []).length) s.push('PRECIOS POR PAÍS (usa solo el del país del cliente):\n' + it.precios.map((x) => `- ${PAIS_NOM[x.pais]}: ${x.texto}`).join('\n'));
  if ((it.envio || []).length) s.push('ENVÍO Y COBERTURA POR PAÍS:\n' + it.envio.map((x) => `- ${PAIS_NOM[x.pais]}: ${x.texto}`).join('\n'));
  add('Forma de pago', it.pago); add('Garantía y devoluciones', it.garantia);
  if ((it.faq || []).length) s.push('PREGUNTAS FRECUENTES:\n' + it.faq.map((x) => `P: ${x.p}\nR: ${x.r}`).join('\n'));
  if ((it.objeciones || []).length) s.push('OBJECIONES Y CÓMO RESPONDERLAS:\n' + it.objeciones.map((x) => `Si dicen: ${x.p}\nResponde: ${x.r}`).join('\n'));
  add('NUNCA digas ni prometas', it.no_decir); add('Enlace del producto (solo si el cliente lo pide)', it.enlace);
  if (it.prompt) s.push('INSTRUCCIONES COMPLETAS DE ESTE PRODUCTO:\n' + it.prompt);
  return s.join('\n\n');
}

function indice(items) {
  return items.map((it) => `- [${it.id}] ${it.nombre}${it.resumen ? ' — ' + it.resumen.slice(0, 160) : ''}${(it.precios || []).length ? ' | Precios: ' + lineaPaises(it.precios) : ''}${(it.alias || []).length ? ' | También lo llaman: ' + it.alias.join(', ') : ''}`).join('\n');
}

// Bloque del prompt: indice de todos los productos + detalle del producto actual
function bloque(items, actualIt) {
  const activos = items.filter((i) => i.activo);
  if (!activos.length) return '';
  let t = `=== CATÁLOGO: ${activos.length} ${activos.length === 1 ? 'PRODUCTO' : 'PRODUCTOS'} ===\n${indice(activos)}`;
  if (activos.length > 1) t += `\nSi el cliente no dice qué producto le interesa y hay más de uno, pregúntaselo con naturalidad (sin listar todo de golpe). Cuando sepas de cuál habla, devuelve su id en "producto_id".`;
  if (actualIt) t += `\n\n=== PRODUCTO DE LA CONVERSACIÓN: ${actualIt.nombre} [${actualIt.id}] ===\n${detalle(actualIt)}`;
  else if (activos.length > 1) t += `\n\nTodavía no se sabe de cuál producto habla el cliente: identifícalo o pregúntaselo, y no des datos de un producto que no sea el suyo.`;
  return t;
}

// Cuantos mensajes y de que largo (el producto puede cambiar el numero de mensajes)
function formato(cfg, actualIt) {
  const r = respuesta(cfg);
  if (actualIt && actualIt.mensajes) r.mensajes = actualIt.mensajes;
  return r;
}
function instruccionMensajes(f) {
  if (f.mensajes <= 1) return `=== FORMATO DE LA RESPUESTA EN MESSENGER ===\nResponde en UN solo mensaje de máximo ${f.max_chars} caracteres.`;
  return `=== FORMATO DE LA RESPUESTA EN MESSENGER ===\nResponde ${f.modo === 'exacto' ? `en EXACTAMENTE ${f.mensajes} mensajes` : `en hasta ${f.mensajes} mensajes (usa menos si la respuesta es corta)`}, cada uno de máximo ${f.max_chars} caracteres y con UNA idea. Se envían uno detrás de otro, en orden, como los escribiría una persona. Devuélvelos en el arreglo "mensajes" (y pon el primero también en "mensaje"). No repitas el saludo en cada mensaje. La pregunta o el siguiente paso va en el último.`;
}

// Parte la respuesta de la IA en la lista de mensajes que se envian
function partir(r, f) {
  let l = Array.isArray(r && r.mensajes) ? r.mensajes.map((x) => String(x || '')) : [];
  if (!l.length && r && r.mensaje) l = String(r.mensaje).split(/\n{2,}|\n-{3,}\n/);
  l = l.map((x) => x.trim()).filter(Boolean);
  if (l.length > f.mensajes) l = [...l.slice(0, f.mensajes - 1), l.slice(f.mensajes - 1).join('\n\n')];
  return l.map((x) => x.slice(0, 1800));
}

module.exports = { paraPais, inferirPais, asistentePaises, efectivo, asistente, bloqueAsistente, TOPES, PAISES, RESPUESTA_DEF, leer, guardar, detectar, coincidencias, actual, recordar, bloque, detalle, formato, instruccionMensajes, partir, respuesta, norm };
