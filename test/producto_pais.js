// Producto por pais: bienvenida + multimedia + pregunta + prompt -> flujo en la carpeta del pais, unido al flujo del tablero.
const assert = require('assert');
const productos = require('../lib/productos');
const flujos = require('../lib/flujos');
const fp = require('../lib/flujopais');
const exec = require('../lib/flujoexec');
(async () => {
  const entrada = { guatemala: { bienvenida: 'Hola! Soy Daniela 😊', medios: [{ medio: 'imagen', url: 'https://x.test/1.jpg' }, { medio: 'imagen', url: 'https://x.test/2.jpg' }], pregunta: '¿Te muestro las ofertas de hoy?', prompt: 'Vende el HydroJet. '.repeat(500) } };
  const v = await productos.guardar({ items: [{ nombre: 'HydroJet', entrada }] }, 't');
  const it = v.items[0];
  assert(it.entrada.guatemala.prompt.length > 8000, 'prompt largo se guarda');
  assert.strictEqual(it.entrada.guatemala.medios.length, 2);
  await assert.rejects(() => productos.guardar({ items: [{ nombre: 'A', entrada: { peru: { prompt: 'x'.repeat(12001) } } }] }, 't'), /12\.000|12,000|12000/);
  await assert.rejects(() => productos.guardar({ items: [{ nombre: 'A', entrada: { peru: { medios: [{ url: 'http://malo' }] } } }] }, 't'), /https/);
  await productos.guardar({ items: [{ nombre: 'HydroJet', id: it.id, entrada }] }, 't');

  // 1) sin flujo de tablero: este flujo ES el del tablero
  let r = await fp.productoAFlujo({ producto: it.id, pais: 'guatemala' }, 't');
  assert(r.nuevo && r.union === 'tablero');
  let todo = await flujos.leerTodo();
  let f = todo.flujos.find((x) => x.id === r.flujo);
  assert(todo.carpetas.some((c) => c.id === f.carpeta && /guatemala/i.test(c.nombre)), 'carpeta del pais');
  assert.deepStrictEqual(f.nodos.map((n) => n.tipo), ['inicio', 'mensaje', 'media', 'pregunta', 'ia']);
  assert.strictEqual(flujos.inicioDe(f).tablero, 'guatemala');
  assert(f.nodos.find((n) => n.tipo === 'ia').instrucciones.length > 8000, 'el prompt llega entero a la IA');
  assert.strictEqual((await flujos.buscarTablero('guatemala')).id, r.flujo);

  // 2) ya hay un flujo de tablero con un agente al final: se une con "Ir a flujo"
  const base = await flujos.leerTodo();
  const prod = base.flujos.find((x) => x.id === r.flujo);
  prod.nodos[0].modo = 'manual'; prod.nodos[0].tablero = '';
  base.flujos.push({ id: 'tab-gt', nombre: 'Tablero Guatemala', carpeta: '', activo: true, nodos: [{ id: 'n1', tipo: 'inicio', x: 0, y: 0, modo: 'tablero', tablero: 'guatemala', canal: 'mensajes', palabras: [] }, { id: 'n2', tipo: 'ia', x: 300, y: 0, instrucciones: 'Valida la direccion' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] });
  await flujos.guardar(base, 't');
  r = await fp.productoAFlujo({ producto: it.id, pais: 'guatemala' }, 't');
  assert.strictEqual(r.union, 'unido', 'se une al final del flujo del tablero');
  const tab = (await flujos.leerTodo()).flujos.find((x) => x.id === 'tab-gt');
  const ir = tab.nodos.find((n) => n.tipo === 'ir');
  assert(ir && ir.flujo === r.flujo);
  assert(tab.enlaces.some((e) => e.de === 'n2' && e.a === ir.id), 'el agente sigue con el producto');
  assert.strictEqual((await fp.productoAFlujo({ producto: it.id, pais: 'guatemala' }, 't')).union, 'ya', 'no se duplica el paso');

  // 3) la pasada que termina en las instrucciones de la IA lo avisa (el bot deja que la IA conteste ese mensaje)
  const dichos = [];
  const io = { enviar: async (t) => dichos.push(t), medio: async () => {}, ia: async () => {}, tablero: async () => {}, humano: async () => {}, aviso: async () => {} };
  const fl = (await flujos.leerTodo()).flujos.find((x) => x.id === r.flujo);
  const corrida = await exec.correr(fl, io, 'psid1', { texto: 'hola' });
  assert(corrida.esperando && !corrida.ia, 'se queda esperando la respuesta a la pregunta de entrada');
  assert(/Daniela/.test(dichos[0]));
  const seg = await exec.continuar(io, 'psid1', { texto: 'si, muestrame' });
  assert(seg && seg.ia, 'tras la respuesta llega a la IA');
  await assert.rejects(() => fp.productoAFlujo({ producto: it.id, pais: 'peru' }, 't'), /entrada/);
  console.log('producto_pais OK');
})().catch((e) => { console.error(e); process.exit(1); });
