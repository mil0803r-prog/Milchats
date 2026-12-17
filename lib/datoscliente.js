// Datos del cliente que el bot reconoce solo en el chat: su CELULAR y su NOMBRE.
// Dos interruptores en Comentarios IA (recoger_telefono / reconocer_nombre). Lo reconocido queda guardado y el panel lo muestra
// debajo del nombre; el nombre reconocido reemplaza al que trae Facebook (solo en este panel, no cambia su cuenta).
const store = require('./store');
const comentarios = require('./comentarios');
const tel = require('./telefono');

const CLAVE_CUENTAS = 'datos:cuentas';
const NO_NOMBRE = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'uno', 'aqui', 'aca', 'ahi', 'cliente', 'interesado', 'interesada', 'nuevo', 'nueva', 'mama', 'papa', 'hombre', 'mujer', 'mayor', 'joven', 'si', 'no', 'yo', 'tu', 'usted', 'que', 'para', 'por', 'con', 'en', 'muy', 'bien', 'mal', 'colombiano', 'colombiana', 'peruano', 'peruana', 'ecuatoriano', 'ecuatoriana', 'mexicano', 'mexicana', 'guatemalteco', 'guatemalteca', 'panameno', 'panamena', 'nicaraguense', 'cubano', 'cubana', 'hondureno', 'honduregna', 'venezolano', 'venezolana', 'quien', 'esa', 'ese', 'esta', 'este', 'tengo', 'quiero', 'busco', 'estoy', 'vivo', 'trabajo', 'compro']);
const sinTilde = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const bonito = (w) => w.split(/\s+/).map((x, i) => (i && ['de', 'del', 'la', 'las', 'los'].includes(x.toLowerCase())) ? x.toLowerCase() : x.charAt(0).toUpperCase() + x.slice(1).toLowerCase()).join(' ');

// "me llamo juan perez", "mi nombre es Ana Gómez", "Nombre: Luis Torres", "a nombre de Rosa Quispe", "soy Carlos Mendoza"
function extraerNombre(texto) {
  const s = String(texto || '');
  const fuertes = /(?:me llamo|mi nombre completo es|mi nombre es|mi nombre|a nombre de|nombre completo|nombre y apellido|nombre)\s*[:\-]?\s+/i;
  const debil = /\bsoy\s+/i;
  const intentos = [[fuertes, true], [debil, false]];
  for (const [re, fuerte] of intentos) {
    const m = re.exec(s);
    if (!m) continue;
    const resto = s.slice(m.index + m[0].length).split(/[\n.,;:!?()\d@#]/)[0];
    const palabras = resto.trim().split(/\s+/).filter(Boolean);
    const out = [];
    const CON = ['de', 'del', 'la', 'las', 'los'];
    for (const w of palabras) {
      if (!/^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ'’-]{2,}$/.test(w)) break;
      const k = sinTilde(w);
      if (CON.includes(k) && out.length) { out.push(w.toLowerCase()); continue; } // "María de los Ángeles"
      if (['y', 'e', 'pero', 'quiero', 'tengo', 'vivo', 'estoy', 'busco', 'necesito', 'queria', 'quisiera'].includes(k) && out.length) break;
      if (NO_NOMBRE.has(k)) break;
      if (!fuerte && !/^[A-ZÁÉÍÓÚÑ]/.test(w)) break; // "soy ..." solo si empieza con mayuscula (evita "soy de Bogota")
      out.push(w);
      if (out.length >= 5) break;
    }
    while (out.length && ['de', 'del', 'la', 'las', 'los'].includes(sinTilde(out[out.length - 1]))) out.pop();
    if (out.length && out.join('').length >= 3) return bonito(out.join(' '));
  }
  return null;
}

async function activos() {
  try { const v = (await comentarios.leer()).venta || {}; return { tel: v.recoger_telefono !== false, nombre: v.reconocer_nombre === true, estado: v.reconocer_estado === true }; }
  catch { return { tel: true, nombre: false, estado: false }; }
}

async function sumar(k) {
  const c = (await store.get(CLAVE_CUENTAS)) || {};
  c[k] = (c[k] || 0) + 1; c.ts = new Date().toISOString();
  await store.set(CLAVE_CUENTAS, c, 365 * 86400);
}

// Lee un mensaje del cliente y guarda el celular y/o el nombre. Devuelve lo que reconocio.
async function capturar(psid, texto, opciones) {
  const o = (opciones && opciones.activos) || (await activos());
  const out = {};
  if (!psid || !texto) return out;
  const prev = (await store.get(`dato:${psid}`)) || {};
  const nuevo = { ...prev };
  if (o.tel) { const d = tel.detectar(texto, opciones && opciones.pais); if (d) { const b = tel.bonito(d.num, d.pais); if (b !== prev.tel) { nuevo.tel = b; out.tel = b; if (d.pais) nuevo.telPais = d.pais; if (!prev.tel) await sumar('tel'); } } }
  if (o.nombre) { const n = extraerNombre(texto); if (n && n !== prev.nombre) { nuevo.nombre = n; out.nombre = n; if (!prev.nombre) await sumar('nombre'); } }
  if (out.tel || out.nombre) { nuevo.ts = new Date().toISOString(); await store.set(`dato:${psid}`, nuevo, 365 * 86400); }
  return out;
}

// { psid: idPais } con el pais de cada cliente (el movido a mano en el tablero o el detectado en la conversacion).
async function paisesDe(psids) {
  const ids = [...new Set(psids)].filter(Boolean);
  const v = await store.getMany([...ids.map((i) => `paisman:${i}`), ...ids.map((i) => `ubic:${i}`)]);
  const out = {};
  ids.forEach((id, i) => {
    const pm = v[i], u = v[ids.length + i];
    const p = (pm && pm.pais) || (u && (u.pais || (u.nombre ? require('./ubicacion').slug(u.nombre) : '')));
    if (p) out[id] = p;
  });
  return out;
}

// Un pedido trae datos confirmados por el cliente: mandan sobre lo que se dedujo del chat.
async function deLaOrden(psid, pedido, pais) {
  if (!psid || !pedido) return;
  const o = await activos();
  const prev = (await store.get(`dato:${psid}`)) || {};
  const nuevo = { ...prev }; let cambio = false;
  const d = o.tel && pedido.telefono ? tel.detectar(pedido.telefono, pais) : null;
  if (d) { const b = tel.bonito(d.num, d.pais); if (b !== prev.tel) { nuevo.tel = b; if (d.pais) nuevo.telPais = d.pais; cambio = true; if (!prev.tel) await sumar('tel'); } }
  const nom = o.nombre && pedido.nombre ? String(pedido.nombre).trim().slice(0, 60) : '';
  if (nom && nom !== prev.nombre) { nuevo.nombre = bonito(nom); cambio = true; if (!prev.nombre) await sumar('nombre'); }
  if (cambio) { nuevo.ts = new Date().toISOString(); await store.set(`dato:${psid}`, nuevo, 365 * 86400); }
}

// Revisa los chats anteriores (boton "Buscar en chats anteriores"). Devuelve { revisados, tel, nombre }.
async function recorrer(mensajes, cual, paises) {
  const o = { tel: cual !== 'nombre', nombre: cual !== 'tel' };
  const porCliente = {};
  for (const m of mensajes || []) if (m && m.rol === 'cliente' && m.psid && m.texto) (porCliente[m.psid] = porCliente[m.psid] || []).push(m);
  let t = 0, n = 0;
  for (const psid of Object.keys(porCliente)) {
    const l = porCliente[psid].sort((a, b) => +new Date(a.ts) - +new Date(b.ts));
    for (const m of l) { const r = await capturar(psid, m.texto, { activos: o, pais: paises && paises[psid] }); if (r.tel) t++; if (r.nombre) n++; }
  }
  return { revisados: Object.keys(porCliente).length, tel: t, nombre: n };
}

// { telefonos: {psid: '300 123 4567'}, nombres: {psid: 'Juan Perez'} } de los clientes pedidos.
async function mapas(psids, mensajes, pedidos, paises) {
  const o = await activos();
  const datos = await store.getMany(psids.map((p) => `dato:${p}`));
  const telefonos = o.tel ? { ...tel.mapa(mensajes, pedidos, paises) } : {}, nombres = {};
  psids.forEach((p, i) => {
    const d = datos[i]; if (!d) return;
    if (o.tel && d.tel) telefonos[p] = d.tel;
    if (o.nombre && d.nombre) nombres[p] = d.nombre;
  });
  return { telefonos, nombres, activos: o };
}

async function cuentas() { const c = (await store.get(CLAVE_CUENTAS)) || {}; return { tel: c.tel || 0, nombre: c.nombre || 0, estado: c.estado || 0, ts: c.ts || null }; }

module.exports = { paisesDe, sumar, extraerNombre, capturar, deLaOrden, recorrer, mapas, cuentas, activos };
