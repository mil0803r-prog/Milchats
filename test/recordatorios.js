const assert = require('assert');
const store = require('../lib/store');
const rc = require('../lib/recordatorios');
(async () => {
  await assert.rejects(() => rc.guardar({ items: [{ activo: true, valor: 25, unidad: 'horas', texto: 'x' }, {}] }, 't'), /23 horas/);
  await assert.rejects(() => rc.guardar({ items: [{ activo: true, valor: 3, unidad: 'horas', texto: 'a' }, { activo: true, valor: 2, unidad: 'horas', texto: 'b' }] }, 't'), /DESPUÉS/);
  await assert.rejects(() => rc.guardar({ items: [{ activo: true, valor: 2, unidad: 'horas', texto: '' }, {}] }, 't'), /mensaje/);
  await rc.guardar({ items: [{ activo: true, valor: 2, unidad: 'horas', texto: 'Hola {nombre}, ¿sigues ahí?', medios: [{ medio: 'imagen', url: 'https://x.test/a.jpg' }] }, { activo: true, valor: 12, unidad: 'horas', texto: 'Última oportunidad' }], rango: { activo: false } }, 't');

  const T0 = Date.parse('2026-12-16T15:00:00Z'), h = (n) => new Date(T0 + n * 3600e3).toISOString();
  const msg = (psid, rol, ts) => store.push('log:mensajes', { psid, rol, texto: 'x', ts });
  await msg('A', 'cliente', h(0)); await msg('A', 'bot', h(0.01));           // contesto el bot, cliente en silencio
  await msg('B', 'cliente', h(0));                                              // el bot aun no contesto: no se recuerda
  await msg('C', 'bot', h(0));                                                  // nunca escribio: no
  await msg('D', 'cliente', h(0)); await msg('D', 'bot', h(0.01)); await store.push('log:pedidos', { psid: 'D', ts: h(1) }); // ya compro
  await msg('E', 'cliente', h(0)); await msg('E', 'bot', h(0.01)); await store.set('humano:E', 1, 3600); // lo atiende una persona
  const enviados = [];
  const io = { enviar: async (p, t) => enviados.push(['t', p, t]), medio: async (p, tipo, u) => enviados.push(['m', p, u]), nombre: async () => 'María', pausado: async (p) => !!(await store.get(`humano:${p}`)) };

  let r = await rc.procesar(io, { ahora: T0 + 1 * 3600e3 });
  assert.strictEqual(r.enviados, 0, 'a la hora aun no toca');
  r = await rc.procesar(io, { ahora: T0 + 2.5 * 3600e3 });
  assert.strictEqual(r.enviados, 1, 'solo A recibe el 1');
  assert.deepStrictEqual(enviados.map((x) => x[0] + x[1]), ['mA', 'tA'], 'primero la imagen, luego el texto');
  assert(/Hola María/.test(enviados[1][2]));
  r = await rc.procesar(io, { ahora: T0 + 3 * 3600e3 });
  assert.strictEqual(r.enviados, 0, 'no se repite');
  r = await rc.procesar(io, { ahora: T0 + 13 * 3600e3 });
  assert.strictEqual(r.enviados, 1, 'llega el 2');
  assert(/Última/.test(enviados[enviados.length - 1][2]));
  r = await rc.procesar(io, { ahora: T0 + 20 * 3600e3 });
  assert.strictEqual(r.enviados, 0, 'solo 2 recordatorios');
  // pasada la ventana de 24 horas no se escribe
  await msg('F', 'cliente', h(0)); await msg('F', 'bot', h(0.01));
  r = await rc.procesar(io, { ahora: T0 + 30 * 3600e3 });
  assert.strictEqual(r.enviados, 0, 'fuera de las 24 horas no se escribe');
  // el cliente responde: se reinicia
  await msg('A', 'cliente', h(21)); await msg('A', 'bot', h(21.01));
  const antes = enviados.length;
  r = await rc.procesar(io, { ahora: T0 + 23.5 * 3600e3 });
  assert(r.enviados >= 1 && enviados.length > antes, 'nuevo ciclo para A');
  assert(enviados.slice(antes).some((x) => x[1] === 'A' && /Última|Hola/.test(x[2] || '')) || enviados.slice(antes).some((x) => x[1] === 'A'), 'A recibe de nuevo');
  // rango de horas (hora de Colombia = UTC-5)
  assert(rc.dentroDelRango({ rango: { activo: true, desde: '08:00', hasta: '20:00' }, zona: 'America/Bogota' }, new Date('2026-12-16T15:00:00Z')), '10:00 dentro');
  assert(!rc.dentroDelRango({ rango: { activo: true, desde: '08:00', hasta: '20:00' }, zona: 'America/Bogota' }, new Date('2026-12-16T04:00:00Z')), '23:00 fuera');
  assert(rc.dentroDelRango({ rango: { activo: true, desde: '22:00', hasta: '06:00' }, zona: 'America/Bogota' }, new Date('2026-12-16T04:00:00Z')), 'rango que cruza medianoche');
  console.log('recordatorios OK');
})().catch((e) => { console.error(e); process.exit(1); });
