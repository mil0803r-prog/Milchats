// Los clientes que una persona mueve a la columna de ventas del Tablero tambien aparecen en Pedidos.
const assert = require('assert');
const tablero = require('../lib/tablero');
(async () => {
  const cols = [{ id: 'ia', nombre: 'IA' }, { id: 'venta', nombre: 'Venta finalizada 🎉' }, { id: 'cx', nombre: 'Ventas exitosas' }, { id: 'otra', nombre: 'Otra' }];
  assert.deepStrictEqual(tablero.columnasVenta(cols), ['venta', 'cx']);
  const tb = {
    columnas: cols,
    col: { A: 'venta', B: 'cx', C: 'ia', D: 'venta', E: 'venta' },
    manualTs: { A: '2026-01-02T10:00:00Z', B: '2026-01-03T10:00:00Z', C: '2026-01-04T10:00:00Z', E: '2026-01-05T10:00:00Z' },
    pais: { A: { texto: 'Lima, Perú' } }, paisId: { A: 'peru' },
  };
  const pedidos = [{ psid: 'E', ts: '2026-01-05T09:00:00Z', nombre: 'Ya tiene' }];
  const r = tablero.pedidosDelTablero(tb, pedidos, { A: { nombre: 'Ana' } }, { A: '987 654 321' });
  // A y B (movidos a mano a ventas) salen; C esta en otra columna; D no tiene fecha de movimiento (es automatica); E ya tiene pedido.
  assert.deepStrictEqual(r.map((x) => x.psid), ['B', 'A']);
  const a = r.find((x) => x.psid === 'A');
  assert.strictEqual(a.nombre, 'Ana'); assert.strictEqual(a.telefono, '987 654 321'); assert.strictEqual(a.ciudad, 'Lima');
  assert(a.tablero === true && a.ts === '2026-01-02T10:00:00Z');
  console.log('pedidos_tablero OK');
})().catch((e) => { console.error(e); process.exit(1); });
