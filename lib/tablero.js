// Tablero de clientes (kanban): en que etapa va cada cliente.
// La etapa se calcula sola con reglas simples; si alguien arrastra una tarjeta, esa decision manda.
const store = require('./store');
const ubic = require('./ubicacion');

const CLAVE = 'config:tablero';
const DEFECTO = [
  { id: 'comentario', nombre: 'Comentario respondido 💬' },
  { id: 'ia', nombre: 'En interacción con IA 🤖' },
  { id: 'potencial', nombre: 'Cliente potencial ✅' },
  { id: 'venta', nombre: 'Venta finalizada 🎉' },
  { id: 'noauto', nombre: 'No automatizados 🚨' },
  { id: 'eliminados', nombre: 'Eliminados 🗑️' },
];
const ID_OK = /^[a-z0-9_-]{1,24}$/;

async function columnas() {
  const v = await store.get(CLAVE);
  return v && Array.isArray(v.columnas) && v.columnas.length ? v.columnas : DEFECTO;
}

function limpiarColumnas(arr) {
  if (!Array.isArray(arr) || !arr.length) throw new Error('Tiene que haber al menos una columna');
  if (arr.length > 12) throw new Error('Maximo 12 columnas');
  const usados = new Set();
  return arr.map((c, i) => {
    const nombre = String(c.nombre || '').trim().slice(0, 40);
    if (!nombre) throw new Error(`La columna ${i + 1} no tiene nombre`);
    let id = String(c.id || '').toLowerCase();
    if (!ID_OK.test(id) || usados.has(id)) id = 'c' + Math.random().toString(36).slice(2, 9);
    usados.add(id);
    return { id, nombre };
  });
}

async function guardarColumnas(arr) {
  const cols = limpiarColumnas(arr);
  await store.set(CLAVE, { columnas: cols }, 0);
  return cols;
}

// 'auto' vuelve a la etapa automatica
async function mover(id, col) {
  if (!/^[\w.-]{1,64}$/.test(String(id))) throw new Error('Cliente invalido');
  if (col === 'auto') return store.borrar(`etapa:${id}`);
  if (!(await columnas()).some((c) => c.id === col)) throw new Error('Esa columna no existe');
  return store.set(`etapa:${id}`, { col, ts: new Date().toISOString() }, 0);
}

// Tablero por pais: despues de la segunda interaccion el cliente ya tiene pais. 'auto' vuelve al pais detectado.
async function moverPais(id, pais) {
  if (!/^[\w.-]{1,64}$/.test(String(id))) throw new Error('Cliente invalido');
  if (pais === 'auto') return store.borrar(`paisman:${id}`);
  if (!/^[a-z0-9-]{2,30}$/.test(String(pais))) throw new Error('Pais invalido');
  return store.set(`paisman:${id}`, { pais, ts: new Date().toISOString() }, 0);
}

// Etapa automatica:
//   pedido -> venta | una persona atendiendo -> no automatizados | dijo desde donde escribe o ya conversó (3+ mensajes) -> potencial
//   escribio por Messenger -> con IA | solo comentó -> comentario respondido
function etapaAuto(d) {
  if (d.pedidos) return 'venta';
  if (d.pausa) return 'noauto';
  if (d.ubic || d.mensajes >= 3) return 'potencial';
  if (d.mensajes) return 'ia';
  return 'comentario';
}

async function calcular({ ids, mensajes, comentarios, pedidos, pausas }) {
  const cols = await columnas();
  const existe = new Set(cols.map((c) => c.id));
  const nMsg = {}, ultPedido = {};
  for (const m of mensajes) if (m.rol === 'cliente') nMsg[m.psid] = (nMsg[m.psid] || 0) + 1;
  for (const p of pedidos) if (p.psid && (!ultPedido[p.psid] || p.ts > ultPedido[p.psid])) ultPedido[p.psid] = p.ts;
  const n = ids.length;
  const todo = await store.getMany([...ids.map((i) => `etapa:${i}`), ...ids.map((i) => `ubic:${i}`), ...ids.map((i) => `paisman:${i}`)]);
  const manuales = todo.slice(0, n), ubics = todo.slice(n, 2 * n), paisMan = todo.slice(2 * n);
  const col = {}, manual = {}, manualTs = {}, pais = {}, paisId = {}, paisManual = {};
  ids.forEach((id, i) => {
    let c = etapaAuto({ pedidos: !!ultPedido[id], pausa: !!pausas[id], ubic: !!ubics[i], mensajes: nMsg[id] || 0 });
    const m = manuales[i];
    if (m && existe.has(m.col)) {
      // un pedido nuevo, hecho despues de mover la tarjeta, la lleva a Venta (salvo que este en Eliminados)
      const pedidoNuevo = ultPedido[id] && ultPedido[id] > m.ts && m.col !== 'eliminados' && existe.has('venta');
      c = pedidoNuevo ? 'venta' : m.col;
      if (!pedidoNuevo) { manual[id] = true; manualTs[id] = m.ts; }
    }
    col[id] = existe.has(c) ? c : cols[0].id;
    const auto = ubics[i] ? (ubics[i].pais || ubic.slug(ubics[i].nombre)) : '';
    const pm = paisMan[i] && paisMan[i].pais;
    paisId[id] = pm || auto || '';
    if (pm) paisManual[id] = true;
    if (ubics[i]) pais[id] = { texto: [ubics[i].ciudad && String(ubics[i].ciudad).replace(/(^|[\s-])\p{L}/gu, (x) => x.toUpperCase()), ubics[i].nombre].filter(Boolean).join(', '), bandera: ubics[i].bandera || '' };
  });
  await require('./paisesextra').cargar().catch(() => []);
  const base = [...ubic.paisesBase(), ...ubic.personalizados()], vistos = new Set(base.map((p) => p.id));
  const paises = [...base];
  for (const pid of new Set(Object.values(paisId))) if (pid && !vistos.has(pid)) { vistos.add(pid); paises.push(ubic.infoPais(pid)); }
  return { columnas: cols, col, manual, manualTs, pais, paisId, paisManual, paises };
}

// Columnas de ventas del tablero ("Venta finalizada", "Ventas exitosas"...): por id o por nombre.
function columnasVenta(cols) {
  return (cols || []).filter((c) => c.id === 'venta' || /venta/i.test(c.nombre || '')).map((c) => c.id);
}

// Clientes que estan en una columna de ventas pero no tienen pedido guardado (los movio una persona a mano):
// aparecen igual en Pedidos, con lo que se sabe de ellos. El ts es el de la fecha en que se movio la tarjeta.
function pedidosDelTablero(tb, pedidos, perfiles, telefonos) {
  const vc = new Set(columnasVenta(tb.columnas)), con = new Set((pedidos || []).map((p) => p.psid));
  const out = [];
  for (const id of Object.keys(tb.col || {})) {
    if (!vc.has(tb.col[id]) || con.has(id) || !(tb.manualTs || {})[id]) continue;
    const lugar = (tb.pais[id] && tb.pais[id].texto) || '', pid = tb.paisId[id];
    const ip = pid ? ubic.infoPais(pid) : null;
    out.push({ psid: id, nombre: (perfiles[id] && perfiles[id].nombre) || '', telefono: (telefonos || {})[id] || '', pais: ip ? ip.nombre : lugar.split(',').pop().trim(), ciudad: lugar.includes(',') ? lugar.split(',')[0].trim() : '', direccion: '', producto: '', cantidad: '', total: '', ts: tb.manualTs[id], tablero: true });
  }
  return out.sort((a, b) => String(b.ts).localeCompare(String(a.ts)));
}

module.exports = { pedidosDelTablero, columnasVenta, moverPais, columnas, guardarColumnas, limpiarColumnas, mover, calcular, etapaAuto, DEFECTO };
