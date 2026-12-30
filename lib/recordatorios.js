// Recordatorios: si el cliente escribio, el bot le contesto y el cliente se queda en silencio, se le escribe de nuevo
// pasado un tiempo (hasta 2 recordatorios, con texto y fotos/videos). Messenger solo deja escribir dentro de las
// 24 horas desde el ultimo mensaje del cliente, por eso el maximo es 23 horas.
const store = require('./store');
const flujos = require('./flujos');

const CLAVE = 'config:recordatorios';
const MAX_MIN = 23 * 60, MIN_MIN = 5, MAX_MEDIOS = 5, MAX_TEXTO = 800;
const ZONAS = [['America/Bogota', 'Colombia / Perú / Ecuador'], ['America/Panama', 'Panamá'], ['America/Guatemala', 'Guatemala'], ['America/Mexico_City', 'México']];
const DEF_ITEM = { activo: false, valor: 2, unidad: 'horas', texto: '', medios: [] };

const minutos = (i) => Math.round(Number(i.valor)) * (i.unidad === 'minutos' ? 1 : 60);

function item(x, n) {
  x = x || {};
  const valor = Math.round(Number(x.valor));
  const unidad = x.unidad === 'minutos' ? 'minutos' : 'horas';
  const o = { activo: !!x.activo, valor: Number.isFinite(valor) && valor > 0 ? valor : DEF_ITEM.valor, unidad, texto: String(x.texto || '').replace(/\r\n/g, '\n').trim().slice(0, MAX_TEXTO),
    medios: (Array.isArray(x.medios) ? x.medios : []).slice(0, MAX_MEDIOS).map((m) => ({ medio: m && m.medio === 'video' ? 'video' : 'imagen', url: String((m && m.url) || '').trim().slice(0, 600) })).filter((m) => m.url) };
  const mn = minutos(o);
  if (o.activo) {
    if (mn < MIN_MIN) throw new Error(`Recordatorio ${n}: el tiempo mínimo es ${MIN_MIN} minutos`);
    if (mn > MAX_MIN) throw new Error(`Recordatorio ${n}: Messenger solo deja escribir hasta 24 horas después del último mensaje del cliente. Pon máximo 23 horas.`);
    if (!o.texto && !o.medios.length) throw new Error(`Recordatorio ${n}: escribe el mensaje o agrega una imagen`);
    if (o.medios.some((m) => !/^https:\/\/\S+$/i.test(m.url))) throw new Error(`Recordatorio ${n}: cada imagen o video necesita un enlace https`);
  }
  return o;
}
const hhmm = (v, def) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : def);

// Los 2 recordatorios (vale para el general y para los de cada producto en cada pais)
function limpiarItems(arr, donde) {
  const items = [0, 1].map((i) => item((arr || [])[i], i + 1));
  if (items[0].activo && items[1].activo && minutos(items[1]) <= minutos(items[0])) throw new Error((donde ? donde + ': ' : '') + 'el recordatorio 2 tiene que ir DESPUÉS del 1 (más tiempo)');
  return items;
}
function limpiar(c) {
  c = c || {};
  const items = limpiarItems(c.items);
  const r = c.rango || {};
  return { items, rango: { activo: !!r.activo, desde: hhmm(r.desde, '08:00'), hasta: hhmm(r.hasta, '20:00') }, zona: ZONAS.some((z) => z[0] === c.zona) ? c.zona : ZONAS[0][0] };
}
async function leer() {
  const v = await store.get(CLAVE).catch(() => null);
  try { return limpiar(v || {}); } catch { return limpiar({}); }
}
async function guardar(c, quien) {
  const v = limpiar(c);
  await store.set(CLAVE, { ...v, por: quien || null, ts: new Date().toISOString() }, 0);
  return v;
}

// Hora local "HH:MM" en una zona
function horaLocal(zona, fecha) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: zona, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(fecha || new Date());
  const g = (t) => (p.find((x) => x.type === t) || {}).value || '00';
  return `${g('hour') === '24' ? '00' : g('hour')}:${g('minute')}`;
}
function dentroDelRango(cfg, fecha) {
  if (!cfg.rango.activo) return true;
  const h = horaLocal(cfg.zona, fecha), { desde, hasta } = cfg.rango;
  return desde <= hasta ? h >= desde && h <= hasta : h >= desde || h <= hasta;
}

// io: { enviar(psid, texto), medio(psid, tipo, url), nombre(psid), pausado(psid), propios(psid) }
// propios(psid) -> { fuente, items } con los recordatorios del producto del cliente en SU pais, o null para usar los generales
async function procesar(io, { ahora = Date.now(), max = 15 } = {}) {
  const cfg = await leer();
  const generales = cfg.items.map((it, i) => ({ ...it, i })).filter((x) => x.activo);
  if (!dentroDelRango(cfg, new Date(ahora))) return { enviados: 0, revisados: 0, fueraDeHora: true };
  const msgs = (await store.lista('log:mensajes', 500)).filter((m) => m && m.psid && m.ts && m.rol !== 'nota').sort((a, b) => (a.ts < b.ts ? -1 : 1));
  const pedidos = await store.lista('log:pedidos', 200).catch(() => []);
  const ultPedido = {};
  for (const p of pedidos) if (p.psid && (!ultPedido[p.psid] || p.ts > ultPedido[p.psid])) ultPedido[p.psid] = p.ts;
  const por = new Map();
  for (const m of msgs) {
    const c = por.get(m.psid) || { ultimo: null, cliente: null };
    c.ultimo = m; if (m.rol === 'cliente') c.cliente = m;
    por.set(m.psid, c);
  }
  let enviados = 0, revisados = 0;
  for (const [psid, c] of por) {
    if (enviados >= max) break;
    if (!c.cliente || c.ultimo.rol === 'cliente') continue; // nunca escribio, o el bot todavia le debe una respuesta
    revisados++;
    const tCli = Date.parse(c.cliente.ts), espera = (ahora - tCli) / 60000;
    if (!(tCli > 0) || espera > MAX_MIN + 30) continue; // ya paso la ventana de 24 horas
    if (ultPedido[psid] && ultPedido[psid] > c.cliente.ts) continue; // ya compro
    const propios = io.propios ? await io.propios(psid).catch(() => null) : null;
    const fuente = propios ? propios.fuente : 'general';
    const activos = propios ? propios.items.map((it, i) => ({ ...it, i })).filter((x) => x.activo) : generales;
    if (!activos.length) continue;
    let est = await store.get(`rec:${psid}`);
    if (!est || est.base !== c.cliente.ts || est.fuente !== fuente) est = { base: c.cliente.ts, fuente, hechos: [] };
    const toca = activos.find((x) => !est.hechos.includes(x.i) && espera >= minutos(x));
    if (!toca) continue;
    // si hay mas de uno vencido a la vez, se manda solo el ultimo (nunca dos seguidos)
    const venc = activos.filter((x) => !est.hechos.includes(x.i) && espera >= minutos(x));
    const este = venc[venc.length - 1];
    if (await io.pausado(psid)) continue;
    if (!(await store.primeraVez(`rec:envio:${psid}:${este.i}:${c.cliente.ts}`, 3 * 86400))) continue;
    try {
      const vars = { nombre: await io.nombre(psid) };
      const texto = flujos.rellenar(este.texto, vars);
      for (let k = 0; k < este.medios.length; k++) { if (k) await new Promise((r) => setTimeout(r, 600)); await io.medio(psid, este.medios[k].medio, este.medios[k].url); }
      if (texto) await io.enviar(psid, texto);
      est.hechos.push(...venc.map((x) => x.i));
      await store.set(`rec:${psid}`, est, 3 * 86400);
      enviados++;
    } catch (e) { console.error('recordatorio', e.message); }
  }
  return { enviados, revisados };
}

module.exports = { limpiarItems, leer, guardar, limpiar, procesar, dentroDelRango, horaLocal, ZONAS, MAX_MIN, MIN_MIN, MAX_MEDIOS, MAX_TEXTO };
