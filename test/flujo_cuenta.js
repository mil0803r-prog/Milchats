// Cuenta cuantos clientes DISTINTOS entraron a cada flujo (se muestra en el panel).
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
const flujos = require('../lib/flujos');
const exec = require('../lib/flujoexec');
const f = flujos.limpiar({ flujos: [{ id: 'fc1', nombre: 'Cuenta', activo: true, carpeta: '', nodos: [{ id: 'n1', tipo: 'inicio', x: 0, y: 0, modo: 'palabra', palabras: 'hola', canal: 'ambos' }, { id: 'n2', tipo: 'mensaje', x: 300, y: 0, texto: 'Hola' }], enlaces: [{ de: 'n1', a: 'n2' }] }] }).flujos[0];
const io = { enviar: async () => {}, medio: async () => {}, publico: async () => {}, tablero: async () => {}, humano: async () => {}, aviso: async () => {}, ia: async () => ({}) };
(async () => {
  assert.deepStrictEqual(await exec.cuentas(), {});
  await exec.correr(f, io, 'A', { texto: 'hola' });
  await exec.correr(f, io, 'A', { texto: 'hola' }); // el mismo cliente otra vez: no suma
  await exec.correr(f, io, 'B', { texto: 'hola' });
  const c = await exec.cuentas();
  assert.strictEqual(c.fc1.n, 2); assert(c.fc1.ult);
  console.log('flujo_cuenta OK');
})().catch((e) => { console.error(e); process.exit(1); });
