const crypto = require('crypto');
const ctx = require('./ctx');
// La clave de Vercel es solo del espacio del dueno: un espacio nuevo conecta la suya
const envDropi = () => (ctx.ws() ? '' : process.env.DROPI_TOKEN);
// Dropi en vivo: lee los pedidos y su estado con la API de integraciones de Dropi (llave en el encabezado "dropi-integration-key"),
// los enlaza con los chats de Messenger por el celular y trae plantillas listas para enviar (Messenger o WhatsApp).
// La llave se guarda solo en el servidor: el panel nunca la recibe de vuelta.
const store = require('./store');
const tel = require('./telefono');

const CLAVE = 'config:dropi';
const BASE_DEFECTO = 'https://api.dropi.co';
const RUTA = '/integrations/orders/myorders';
const VENTANA_MS = 23.5 * 3600 * 1000; // regla de Meta: Messenger solo dentro de las 24 h del ultimo mensaje del cliente
const MAX_TEXTO = 1500;
// WhatsApp de la tienda desde el que se escribe a los clientes de cada pais (se cambia en Plantillas). Colombia: WhatsApp de Millora.
const WA_TIENDA_DEFECTO = { colombia: '573184326530' };
const limpiarWa = (m) => { const o = {}; for (const [k, v] of Object.entries(m && typeof m === 'object' ? m : {})) { if (!/^[a-z_]{2,20}$/.test(k)) continue; const d = String(v == null ? '' : v).replace(/\D/g, ''); if (d === '' || (d.length >= 8 && d.length <= 15)) o[k] = d; } return o; };

// Prefijo de WhatsApp segun el dominio de Dropi (cada pais tiene el suyo).
const PREFIJOS = { co: '57', pe: '51', mx: '52', ec: '593', cl: '56', ar: '54', pa: '507', py: '595', ve: '58', gt: '502', cr: '506', hn: '504' };

const CATEGORIAS = {
  pendiente: { nombre: 'Pendiente de confirmar', color: '#b45309', icono: '⏳' },
  guia: { nombre: 'Guía generada', color: '#2563eb', icono: '📄' },
  transito: { nombre: 'En camino', color: '#0891b2', icono: '🚚' },
  reparto: { nombre: 'En reparto', color: '#7c3aed', icono: '🛵' },
  novedad: { nombre: 'Novedad', color: '#dc2626', icono: '⚠️' },
  oficina: { nombre: 'Reclama en oficina', color: '#0d9488', icono: '🏢' },
  // Solo son plantillas (no estados de Dropi): variantes del mensaje y los dos recordatorios del estado "Reclama en oficina"
  oficina_v2: { nombre: 'Reclama en oficina · Variante 2', color: '#0d9488', icono: '🏢', plantilla_de: 'oficina' },
  oficina_v3: { nombre: 'Reclama en oficina · Variante 3', color: '#0d9488', icono: '🏢', plantilla_de: 'oficina' },
  oficina_v4: { nombre: 'Reclama en oficina · Variante 4', color: '#0d9488', icono: '🏢', plantilla_de: 'oficina' },
  oficina_r1: { nombre: 'Reclama en oficina · Recordatorio 1', color: '#0f766e', icono: '⏰', plantilla_de: 'oficina' },
  oficina_r2: { nombre: 'Reclama en oficina · Recordatorio 2 (último aviso)', color: '#115e59', icono: '⏰', plantilla_de: 'oficina' },
  entregado: { nombre: 'Entregado', color: '#16a34a', icono: '✅' },
  devolucion: { nombre: 'Devolución', color: '#9a3412', icono: '↩️' },
  cancelado: { nombre: 'Cancelado', color: '#64748b', icono: '✖️' },
  otro: { nombre: 'Otro', color: '#475569', icono: '📦' },
};

const PLANTILLAS_BASE = {
  pendiente: 'Hola {nombre} 👋 Vi tu pedido #{pedido} por {total}. ¿Me confirmas que tus datos de envío están correctos (dirección y ciudad: {ciudad}) para despacharlo? 🙌',
  guia: 'Hola {nombre} 😊 ¡Tu pedido #{pedido} ya tiene guía y está listo para salir! 📦\nTransportadora: {transportadora}\nGuía: {guia}\nTe avisamos cuando esté en camino.',
  transito: 'Hola {nombre} 🚚 Tu pedido #{pedido} va en camino ({estado}).\nTransportadora: {transportadora}\nGuía: {guia}\nEstá en tránsito hacia tu ciudad; te avisamos cuando salga a reparto 🙌',
  reparto: '¡Hola {nombre}! 🛵 Tu pedido #{pedido} sale hoy a entrega en {ciudad}. Ten listo el valor a pagar contra entrega: {total}.\nMantén tu celular a la mano y estate atento al repartidor, porque puede llamarte para entregarlo 📞',
  novedad: 'Hola {nombre} 👋 Tu pedido #{pedido} tuvo una novedad con la transportadora ({estado}). Para que llegue rápido, ¿me confirmas tu dirección completa y un teléfono de contacto? 🙏',
  oficina: 'Hola {nombre} 😊 Tu pedido #{pedido} ya llegó a la oficina de {transportadora} en {ciudad} y está listo para que lo reclames 📦\nLlévate tu documento de identidad y ten listo el valor a pagar: {total}.\nGuía: {guia}\n¿Cuándo pasas por él? 🙌',
  oficina_v2: '¡Hola {nombre}! 🏢 Buenas noticias: tu pedido #{pedido} está esperándote en la oficina de {transportadora} ({ciudad}).\nPuedes reclamarlo con tu cédula y pagando {total} contra entrega.\nGuía: {guia}\nCuéntame si necesitas la dirección de la oficina 😉',
  oficina_v3: 'Hola {nombre} 👋 Te escribo porque tu pedido #{pedido} no pudimos entregarlo en tu casa y quedó disponible para reclamar en la oficina de {transportadora} en {ciudad}.\nSolo necesitas tu documento y {total}.\nGuía: {guia}\n¿Te queda fácil pasar esta semana? 🙏',
  oficina_v4: '¡Hola {nombre}! 📦 Tu pedido #{pedido} ya está en la oficina de {transportadora} en {ciudad}, a tu nombre.\nPasa a recogerlo con tu cédula y el pago de {total}.\nGuía: {guia}\nSi tienes alguna duda, respóndeme por aquí y te ayudo 😊',
  oficina_r1: 'Hola {nombre} 😊 Te recuerdo que tu pedido #{pedido} sigue esperándote en la oficina de {transportadora} en {ciudad}.\nRecuerda llevar tu cédula y {total}.\nGuía: {guia}\n¿Pasas hoy o mañana por él? ⏰',
  oficina_r2: '⚠️ {nombre}, último aviso: tu pedido #{pedido} está por vencer el plazo de reclamo en la oficina de {transportadora} ({ciudad}). Si no lo reclamas pronto, la transportadora lo devolverá y, al haber una devolución, perderías el beneficio de pago contra entrega y además se nos descuenta un porcentaje de nuestro pago por esa devolución 😢\nPor favor recógelo para evitar la devolución 🙏\nSi necesitas ayuda, respóndeme y te ayudo 🙏',
  entregado: '¡Hola {nombre}! 🎉 Según la transportadora tu pedido #{pedido} fue entregado. ¿Todo llegó bien? Cuéntanos tu experiencia 💬 ¡Gracias por tu compra!',
  devolucion: 'Hola {nombre}, tu pedido #{pedido} está en proceso de devolución ({estado}). ¿Quieres que lo intentemos enviar de nuevo? Respóndeme y lo coordinamos 🙏',
  cancelado: 'Hola {nombre}, tu pedido #{pedido} aparece como cancelado. Si aún lo quieres, escríbeme y lo reactivamos 😊',
  otro: 'Hola {nombre} 👋 Te escribo por tu pedido #{pedido}. Estado actual: {estado}. ¿En qué te puedo ayudar?',
};

// Textos de fabrica que ya se cambiaron: si lo guardado es identico a uno de estos, es que nunca lo editaste a mano y se usa el nuevo
const OBSOLETAS = {
  transito: ['Hola {nombre} 🚚 Tu pedido #{pedido} va en camino ({estado}).\nTransportadora: {transportadora}\nGuía: {guia}\nMantén tu celular a la mano para recibirlo 🙌'],
  reparto: ['¡Hola {nombre}! 🛵 Tu pedido #{pedido} sale hoy a entrega en {ciudad}. Ten listo el valor a pagar contra entrega: {total}. ¡Estate atento al repartidor!'],
};
const sinObsoletas = (p) => { const o = {}; for (const [k, v] of Object.entries(p || {})) if (!(OBSOLETAS[k] || []).includes(v)) o[k] = v; return o; };
const sinTilde = (t) => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
const txt = (x) => (x && typeof x === 'object' ? String(x.name || x.nombre || x.label || '') : x == null ? '' : String(x)).trim();

// Estado de Dropi o de la transportadora (hay mas de 200) -> categoria simple.
function categoria(estado) {
  const e = sinTilde(estado);
  if (!e) return 'otro';
  if (/CANCEL|RECHAZ|ANULAD|ANULADA/.test(e)) return 'cancelado';
  if (/DEVOLU|DEVUEL|REMITENTE|REZAGO|INCAUT|SINIESTRO|INDEMNIZ|DISPOSICION FINAL|DEV OTROS|DEV CERRADO/.test(e)) return 'devolucion';
  if (/OFICINA|RECLAMA EN|RECLAME EN|RECLAMAR EN|DISPONIBLE PARA RECLAM|PARA RECLAMAR/.test(e) && !/NO ENTREGADO|ENTREGADO|ENTREGA EXITOSA/.test(e)) return 'oficina'; // lo que espera al cliente en la oficina de la transportadora
  if (/NOVEDAD SOLUCIONADA|SOLUCIONADA EN MALLA/.test(e)) return 'transito';
  if (/A TRANSPORTADORA/.test(e)) return 'guia';
  if (/ENTREGAD|ENTREGA EXITOSA|ENTREGA VERIFICADA|ENTREGA DIGITALIZADA|DESPACHO EFECTIVO|PROCESO FINALIZADO|CASO CERRADO|FINALIZADO POR RETENCION/.test(e) && !/NO ENTREGADO/.test(e)) return 'entregado';
  if (/NOVEDAD|INTENTO|NO LLEGO|NO HAY QUIEN|NO ENTREGADO|REAGENDADO|RECLAM|CITA|SIN MOVIMIENTOS|ERROR GENERANDO|REEXPEDICION|FISICO NO RECIBIDO|NO SE CUBRE|MAL ZONIFICADO|ORDEN PUBLICO|CIERRE DE VIAS|CLIMATOLOG|TELEMERCADEO|CONFIRMACION TELEFONICA|STAND BY|INVESTIGACION/.test(e)) return 'novedad';
  if (/REPARTO|DISTRIBUCION|EN CAMINO|ASIGNADO A (COURIER|ZONA)|AGENDADO|EN PUNTO DROOP/.test(e)) return 'reparto';
  if (/PENDIENTE|CONFIRMACION/.test(e)) return 'pendiente';
  if (/GENERANDO GUIA|GUIA GENERADA|^GENERADA$|^DIGITADA$|PREPARADO PARA|ADMITID/.test(e)) return 'guia';
  if (/TRANSIT|TRANSPORTE|RUTA|BODEGA|CENTRO|DESPACHAD|VIAJANDO|TRASLADO|TERMINAL|SALIO|CARGAD|RECOGID|RECIBID|ALISTAMIENTO|LLEGO|RECEPCION|ACOPIO|ASIGNADO|PRODUCIDA|INGRES|DROPI/.test(e)) return 'transito';
  return 'otro';
}

function basePermitida(b) {
  let u; try { u = new URL(String(b || '').trim()); } catch (e) { return null; }
  if (u.protocol !== 'https:' || !/(^|\.)dropi\.[a-z.]{2,10}$/.test(u.hostname)) return null; // solo dominios de Dropi: la llave no se manda a otro lado
  return u.origin;
}
function prefijoDeBase(b) { try { const h = new URL(b).hostname.split('.'); return PREFIJOS[h[h.length - 1]] || PREFIJOS[h[h.length - 2]] || '57'; } catch (e) { return '57'; } }

// ---- la llave se guarda CIFRADA (AES-256-GCM): en la base de datos solo se ve texto ilegible ----
// La clave de cifrado NO esta en el codigo ni en la base: sale de DROPI_CLAVE (recomendado) o, si no existe, de SESSION_SECRET / DASHBOARD_PASSWORD del servidor.
function claveCifrado() {
  const m = process.env.DROPI_CLAVE || process.env.SESSION_SECRET || process.env.DASHBOARD_PASSWORD || '';
  if (!m) return null;
  return crypto.createHash('sha256').update('dropi-token-v1|' + m).digest();
}
function cifrar(txt) {
  const k = claveCifrado();
  if (!k) throw new Error('El servidor no tiene una clave secreta configurada (SESSION_SECRET o DROPI_CLAVE) para guardar la llave cifrada.');
  const iv = crypto.randomBytes(12);
  const ci = crypto.createCipheriv('aes-256-gcm', k, iv);
  const ct = Buffer.concat([ci.update(String(txt), 'utf8'), ci.final()]);
  return 'enc1:' + [iv, ci.getAuthTag(), ct].map((b) => b.toString('base64')).join(':');
}
function descifrar(v) {
  v = String(v || '');
  if (!v.startsWith('enc1:')) return v; // llave vieja guardada sin cifrar: se acepta y se re-guarda cifrada al leerla
  const k = claveCifrado();
  if (!k) return '';
  try {
    const [iv, tag, ct] = v.slice(5).split(':').map((x) => Buffer.from(x, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', k, iv); d.setAuthTag(tag);
    return Buffer.concat([d.update(ct), d.final()]).toString('utf8');
  } catch (e) { return ''; } // cambio la clave secreta del servidor: hay que pegar la llave otra vez
}

async function crudo() {
  const c = (await store.get(CLAVE)) || {};
  if (c.token && !String(c.token).startsWith('enc1:') && claveCifrado()) { try { await store.set(CLAVE, { ...c, token: cifrar(c.token) }, 0); } catch (e) {} } // migra la llave vieja
  c.token = envDropi() ? limpiarLlave(envDropi()) : descifrar(c.token); // si la llave esta en Vercel, manda esa
  const base = basePermitida(c.base) || BASE_DEFECTO;
  return { token: String(c.token || ''), base, prefijo: String(c.prefijo || prefijoDeBase(base)).replace(/\D/g, '').slice(0, 4) || '57', plantillas: c.plantillas || {}, wa_tienda: c.wa_tienda || {} };
}
// Lo que ve el panel: nunca la llave completa.
async function leer() {
  const c = await crudo();
  return { desde_vercel: !!envDropi(), conectado: !!c.token, token_fin: c.token ? '…' + c.token.slice(-4) : '', base: c.base, prefijo: c.prefijo, plantillas: { ...PLANTILLAS_BASE, ...sinObsoletas(limpiarPlantillas(c.plantillas)) }, base_plantillas: PLANTILLAS_BASE, categorias: CATEGORIAS, wa_tienda: { ...WA_TIENDA_DEFECTO, ...limpiarWa(c.wa_tienda) } };
}
function limpiarPlantillas(p) {
  const o = {};
  for (const k of Object.keys(PLANTILLAS_BASE)) { const v = p && typeof p[k] === 'string' ? p[k].trim().slice(0, MAX_TEXTO) : ''; if (v) o[k] = v; }
  return o;
}
async function guardarPlantillas(p, waTienda) {
  const c = (await store.get(CLAVE)) || {};
  await store.set(CLAVE, { ...c, plantillas: limpiarPlantillas(p), ...(waTienda && typeof waTienda === 'object' ? { wa_tienda: limpiarWa(waTienda) } : {}) }, 0);
  return leer();
}

async function pedir(c, params, ruta) {
  if (!c.token) throw new Error('Conecta primero tu llave de Dropi');
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  const url = c.base + (ruta || RUTA) + (q.toString() ? '?' + q.toString() : '');
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
  let r;
  try { r = await fetch(url, { headers: { 'dropi-integration-key': c.token, Accept: 'application/json' }, signal: ctl.signal }); }
  catch (e) { throw new Error(e && e.name === 'AbortError' ? 'Dropi tardó demasiado en responder. Intenta de nuevo.' : 'No se pudo conectar con Dropi: ' + (e && e.message)); }
  finally { clearTimeout(t); }
  const falla = (msg) => Object.assign(new Error(msg), { status: r.status });
  // Lo que Dropi diga (sin la llave) para saber exactamente por que falla
  const detalleDe = async () => { try { return String((await r.text()) || '').replace(/dropi-integration-key[^,}]*/gi, '').replace(/\s+/g, ' ').slice(0, 160); } catch (e) { return ''; } };
  if (r.status === 401 || r.status === 403) throw falla('Dropi no aceptó la llave (' + r.status + '). Revisa que sea la llave de integración completa, sin comillas ni espacios, y que sea de la misma cuenta/país: Dropi → Configuración → Integraciones.');
  if (r.status === 429) throw falla('Dropi pide esperar un momento (muchas consultas). Intenta en un minuto.');
  if (r.status === 404) throw falla('Dropi no encontró esa ruta o pedido (404) en ' + c.base + '. Si tu cuenta es de otro país, la dirección cambia (por ejemplo https://api.dropi.pe).');
  if (!r.ok) { const d = await detalleDe(); throw falla('Dropi respondió con error ' + r.status + (d ? ': ' + d : '')); }
  try { return await r.json(); } catch (e) { throw falla('Dropi respondió algo que no se pudo leer'); }
}

function normalizar(o) {
  o = o || {};
  const nombre = txt(o.client_name || o.customer_name || [txt(o.name), txt(o.surname)].filter(Boolean).join(' ') || o.nombre);
  const telefono = txt(o.phone || o.client_phone || o.customer_phone || o.telefono);
  const total = Number(o.total != null ? o.total : o.total_order != null ? o.total_order : o.amount != null ? o.amount : NaN);
  const estado = txt(o.status != null ? o.status : o.state != null ? o.state : o.estado);
  return {
    id: txt(o.id != null ? o.id : o.order_id),
    estado, categoria: categoria(estado),
    nombre, telefono,
    ciudad: txt(o.city || o.ciudad || o.city_name),
    direccion: txt(o.dir || o.address || o.direccion),
    transportadora: txt(o.shipping_company || o.distribution_company || o.carrier || o.transportadora),
    guia: txt(o.guide_number || o.shipping_guide || o.guia || o.tracking_code),
    total: Number.isFinite(total) ? total : null,
    moneda: txt(o.currency),
    pago: txt(o.payment_method),
    tarifa: txt(o.rate_type),
    fecha: txt(o.created_at || o.createdAt || o.date),
  };
}

const memo = new Map(); // consulta -> { t, v }: Dropi limita las consultas, asi que 45 s de memoria
async function listar({ pagina, estado, forzar } = {}) {
  const c = await crudo();
  const pag = Math.max(1, +pagina || 1);
  const fecha = (d) => d.toISOString().slice(0, 10);
  const hoy = new Date(), desde = new Date(hoy.getTime() - 88 * 86400000), manana = new Date(hoy.getTime() + 86400000);
  // Forma que Dropi documenta (start, result_number, from, until: maximo 90 dias por consulta)
  const params = { start: (pag - 1) * 100, result_number: 100, from: fecha(desde), until: fecha(manana), status: estado || '' };
  const k = JSON.stringify([c.base, c.token.slice(-6), pag, estado || '', fecha(hoy)]);
  const m = memo.get(k);
  if (!forzar && m && Date.now() - m.t < 45000) return m.v;
  let j;
  try { j = await pedir(c, params); }
  catch (e) {
    if (![400, 404, 422].includes(e.status)) throw e;
    j = await pedir(c, { page: pag, per_page: 100, status: estado || '' }); // respaldo: forma anterior
  }
  const arr = Array.isArray(j) ? j : j.objects || j.data || j.orders || j.items || [];
  const items = (Array.isArray(arr) ? arr : []).map(normalizar).filter((x) => x.id || x.nombre);
  items.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0));
  const v = { items, total: Number(j.total != null ? j.total : j.count != null ? j.count : items.length) || items.length, pagina: pag, hayMas: items.length >= 100, actualizado: new Date().toISOString() };
  memo.set(k, { t: Date.now(), v });
  if (memo.size > 30) memo.delete(memo.keys().next().value);
  return v;
}
async function detalle(id) {
  const c = await crudo();
  return pedir(c, {}, RUTA + '/' + encodeURIComponent(String(id).replace(/[^\w-]/g, '')));
}

async function conectar({ token, base, prefijo }) {
  if (envDropi()) throw new Error('La llave de Dropi esta puesta en Vercel (DROPI_TOKEN). Para cambiarla, cambia esa variable en Vercel y vuelve a publicar.');
  const ant = (await store.get(CLAVE)) || {};
  const t = String(token || '').trim() || descifrar(ant.token) || '';
  if (!t) throw new Error('Pega la llave (token) de Dropi');
  if (/\s/.test(t) || t.length < 20) throw new Error('Esa llave no parece completa. Cópiala entera desde Dropi.');
  const b = base ? basePermitida(base) : (basePermitida(ant.base) || BASE_DEFECTO);
  if (!b) throw new Error('La dirección de Dropi no es válida (debe ser https://api.dropi.xx)');
  const c = { token: t, base: b, prefijo: String(prefijo || '').replace(/\D/g, '').slice(0, 4) || prefijoDeBase(b), plantillas: ant.plantillas || {} };
  let j;
  try { j = await pedir(c, { start: 0, result_number: 1 }); } // prueba antes de guardar
  catch (e) { if (![400, 404, 422].includes(e.status)) throw e; j = await pedir(c, { page: 1, per_page: 1 }); }
  await store.set(CLAVE, { ...ant, token: cifrar(c.token), base: c.base, prefijo: c.prefijo }, 0);
  memo.clear();
  const arr = Array.isArray(j) ? j : j.data || j.objects || j.orders || j.items || [];
  return { ok: true, total: Number(j.total != null ? j.total : j.count != null ? j.count : (arr || []).length) || 0 };
}
async function desconectar() {
  if (envDropi()) throw new Error('La llave de Dropi esta puesta en Vercel (DROPI_TOKEN). Para quitarla, borra esa variable en Vercel.');
  const ant = (await store.get(CLAVE)) || {}; await store.set(CLAVE, { plantillas: ant.plantillas || {} }, 0); memo.clear(); }

// ---- enlace con los chats ----
const cola = (n) => { const d = String(n || '').replace(/\D/g, ''); return d.length >= 8 ? d.slice(-9) : ''; };
// Numero para el enlace de WhatsApp: con el prefijo del pais si viene sin el.
function paraWhatsapp(numero, prefijo) {
  let d = String(numero || '').replace(/\D/g, '').replace(/^00/, '');
  if (d.length < 7) return '';
  const p = String(prefijo || '57');
  if (d.startsWith(p) && d.length > p.length + 6) return d;
  d = d.replace(/^0+/, '');
  return p + d;
}
function limpiarLlave(t) { return String(t || '').trim().replace(/^(bearer|dropi-integration-key\s*[:=])\s+/i, '').replace(/^['"`]+|['"`]+$/g, '').trim(); }
function palabras(t) { return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 1); }
async function enlazar(items, prefijo) {
  const msgs = (await store.lista('log:mensajes', 500).catch(() => [])).filter((m) => m && m.psid && m.ts);
  const pedidos = await store.lista('log:pedidos', 300).catch(() => []);
  const ultCliente = {};
  for (const m of msgs) if (m.rol === 'cliente' && (!ultCliente[m.psid] || m.ts > ultCliente[m.psid])) ultCliente[m.psid] = m.ts;
  const psids = [...new Set([...msgs.map((m) => m.psid), ...pedidos.map((p) => p && p.psid).filter(Boolean)])];
  const datos = psids.length ? await store.getMany(psids.map((p) => `dato:${p}`)).catch(() => []) : [];
  const porTel = {}; // ultimos 9 digitos -> psid (gana el que escribio mas reciente)
  const poner = (num, psid) => { const k = cola(num); if (!k || !psid) return; const a = porTel[k]; if (!a || (ultCliente[psid] || '') > (ultCliente[a] || '')) porTel[k] = psid; };
  const paises = await require('./datoscliente').paisesDe(psids).catch(() => ({}));
  const mapa = tel.mapa(msgs, pedidos, paises);
  Object.keys(mapa).forEach((p) => poner(mapa[p], p));
  // Cualquier numero que el cliente haya escrito en el chat (con espacios, guiones, +57, etc.), aunque el bot no lo haya reconocido como celular
  for (const m of msgs) if (m.rol === 'cliente' && typeof m.texto === 'string') for (const x of m.texto.match(/\+?\d[\d\s().-]{6,}\d/g) || []) poner(x, m.psid);
  psids.forEach((p, i) => { if (datos[i] && datos[i].tel) poner(datos[i].tel, p); });
  for (const p of pedidos) if (p && p.psid && p.telefono) poner(p.telefono, p.psid);
  // Nombres de cada chat (el reconocido por el bot y el de Facebook) para enlazar cuando el celular no coincide
  const perfiles = psids.length ? await store.getMany(psids.map((p) => `perfil:${p}`)).catch(() => []) : [];
  const nombres = psids.map((p, i) => ({ psid: p, toks: [datos[i] && datos[i].nombre, perfiles[i] && perfiles[i].nombre].map(palabras).filter((t) => t.length >= 2) })).filter((x) => x.toks.length);
  // Tambien los contactos del historial de Messenger (chats viejos que ya no estan entre los mensajes recientes)
  try {
    const idxH = await require('./historial').contactos();
    for (const [psid, c] of Object.entries(idxH)) {
      for (const t of (c && c.tl) || []) poner(t, psid); // celulares que ese cliente escribio en su chat (aunque sea viejo)
      if (!c || !c.nm || psids.includes(psid)) continue;
      const t = palabras(c.nm); if (t.length >= 2) nombres.push({ psid, toks: [t] });
      if (c.r === 'cliente' && c.ts && (!ultCliente[psid] || c.ts > ultCliente[psid])) ultCliente[psid] = c.ts;
    }
  } catch { /* sin historial: se sigue con lo reciente */ }
  const porNombre = (nombre) => {
    const t = palabras(nombre);
    if (t.length < 2) return '';
    const c = new Set();
    for (const x of nombres) for (const w of x.toks) if (t.every((a) => w.includes(a)) || w.every((a) => t.includes(a))) c.add(x.psid);
    return c.size === 1 ? [...c][0] : ''; // solo si es una unica persona: dos chats con el mismo nombre no se adivinan
  };
  const ubic = require('./ubicacion');
  const info = (id) => (id ? ubic.infoPais(id) : null);
  const porPrefijo = Object.keys(tel.PAISES).find((k) => tel.PAISES[k].cod === String(prefijo || '').replace(/\D/g, '')) || '';
  const ahora = Date.now();
  // Chats que TU enlazaste a mano con ese celular (cuando ni el celular ni el nombre coincidian)
  const vinculos = await store.getMany(items.map((o) => (cola(o.telefono) ? `dropi:vin:${cola(o.telefono)}` : 'dropi:vin:-'))).catch(() => []);
  return items.map((o, i) => {
    let psid = porTel[cola(o.telefono)] || '', via = psid ? 'celular' : '';
    if (!psid) { psid = porNombre(o.nombre); if (psid) via = 'nombre'; }
    if (!psid && typeof vinculos[i] === 'string' && vinculos[i]) { psid = vinculos[i]; via = 'manual'; }
    const d = tel.detectar(o.telefono, paises[psid]);
    const pid = paises[psid] || (d && d.pais) || porPrefijo || '';
    o = { ...o, via, pais: info(pid) };
    const t = psid && ultCliente[psid] ? Date.parse(ultCliente[psid]) : 0;
    const resta = t ? VENTANA_MS - (ahora - t) : 0;
    return { ...o, psid, puedeMessenger: !!psid && resta > 0, minutosMessenger: resta > 0 ? Math.floor(resta / 60000) : 0, wa: paraWhatsapp(o.telefono, prefijo) };
  });
}
function resumen(items) {
  const por = {};
  for (const o of items) por[o.categoria] = (por[o.categoria] || 0) + 1;
  return por;
}

// Messenger solo dentro de las 24 horas (regla de Meta); si no, se usa WhatsApp.
async function puedeMessenger(psid) {
  const msgs = await store.lista('log:mensajes', 500).catch(() => []);
  let t = 0;
  for (const m of msgs) if (m && m.psid === psid && m.rol === 'cliente') { const x = Date.parse(m.ts); if (x > t) t = x; }
  return t > 0 && Date.now() - t < VENTANA_MS;
}

// Enlaza a mano el celular de un pedido con un chat de Messenger (queda guardado para los siguientes pedidos de ese celular)
async function vincular(telefono, psid) {
  const k = cola(telefono);
  if (!k) throw new Error('Ese pedido no tiene un celular válido');
  const hay = await store.listaPor('log:mensajes', 'psid', String(psid), 1);
  if (!hay.length) throw new Error('No encuentro ese chat de Messenger');
  await store.set(`dropi:vin:${k}`, String(psid), 0);
}
module.exports = { cifrar, descifrar, vincular, categoria, normalizar, listar, detalle, conectar, desconectar, leer, guardarPlantillas, enlazar, resumen, paraWhatsapp, puedeMessenger, basePermitida, prefijoDeBase, CATEGORIAS, PLANTILLAS_BASE, MAX_TEXTO, VENTANA_MS };
