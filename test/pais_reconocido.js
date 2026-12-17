// El agente reconoce el pais (Chinandega -> Nicaragua), el cliente queda en su tablero y el bot confirma con el texto del panel.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
const store = require('../lib/store');
const meta = require('../lib/meta');
const cfg = require('../lib/comentarios');
const enviados = [];
meta.enviarMensaje = async (id, t) => enviados.push(t);
meta.enviarAdjunto = async () => ({});
meta.perfil = async () => ({ nombre: 'Luis', foto: '' });
let escribiendo = 0;
meta.escribiendo = () => { escribiendo++; return Promise.resolve(); };
let respIA = '{"accion":"responder","mensaje":"ia"}', llamadasIA = 0;
const sistemas = [];
global.fetch = async (u, o) => { llamadasIA++; sistemas.push(JSON.parse(o.body).messages[0].content); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: respIA } }], usage: {} }), text: async () => '' }; };
const G = (v) => cfg.guardar({ venta: { bienvenida: 'Hola 👋 ¿Desde dónde nos escribes?', ...v } }, 't');
const bot = require('../lib/bot');
const m = (id, mid, texto) => ({ object: 'page', entry: [{ messaging: [{ sender: { id }, recipient: { id: 'PAGE' }, message: { mid, text: texto } }] }] });
const geo = require('../lib/geo');

(async () => {
  // validacion de los campos nuevos
  assert.throws(() => cfg.normalizar({ venta: { espera_seg: 99 } }), /Segundos/);
  assert.throws(() => cfg.normalizar({ venta: { pais_intentos: 0 } }), /Veces/);
  const d = cfg.normalizar(null).venta;
  assert.strictEqual(d.espera_seg, 4); assert.strictEqual(d.sin_flujo, 'perfecto'); assert.strictEqual(d.humano_falta, false); assert(d.pais_ok_mensaje.includes('{pais}'));

  // Nicaragua, Cuba, etc. se reconocen sin IA
  assert.strictEqual(geo.buscar('Chinandega').pais, 'nicaragua');
  assert.strictEqual(geo.buscar('Habana').pais, 'cuba');
  assert.deepStrictEqual(geo.buscar('León').ambiguo.sort(), ['mexico', 'nicaragua']);

  // Chinandega: tablero de Nicaragua + mensaje "Perfecto" (no "no tengo informacion", no humano, sin gastar IA)
  await G({ pais_ok_mensaje: '¡Perfecto, {nombre}! Sí hacemos envíos a {pais} {bandera} 🙌' });
  await bot.procesar(m('N1', 'a1', 'hola'));
  enviados.length = 0; llamadasIA = 0;
  await bot.procesar(m('N1', 'a2', 'Chinandega'));
  assert.deepStrictEqual(enviados, ['¡Perfecto, Luis! Sí hacemos envíos a Nicaragua 🇳🇮 🙌']);
  assert.strictEqual(llamadasIA, 0, 'sin IA');
  const u = await store.get('ubic:N1');
  assert.strictEqual(u.pais, 'nicaragua'); assert.strictEqual(u.departamento, 'Chinandega');
  assert(await store.get('seg:N1')); assert(!(await store.get('humano:N1')), 'no pasa a una persona');

  // la IA no repite la confirmacion: despues conversa normal
  enviados.length = 0;
  await bot.procesar(m('N1', 'a3', 'cuanto cuesta?'));
  assert(!enviados.some((t) => t.includes('Perfecto')), 'no repite el mensaje del pais');

  // apagar el mensaje: solo se ubica en el tablero
  await G({ pais_ok_activo: false });
  await bot.procesar(m('N2', 'b1', 'hola')); enviados.length = 0;
  await bot.procesar(m('N2', 'b2', 'Managua'));
  assert.deepStrictEqual(enviados, []); assert.strictEqual((await store.get('ubic:N2')).pais, 'nicaragua');

  // modo "no enviar nada"
  await G({ sin_flujo: 'silencio' });
  await bot.procesar(m('N3', 'c1', 'hola')); enviados.length = 0;
  await bot.procesar(m('N3', 'c2', 'Cuba'));
  assert.deepStrictEqual(enviados, []);

  // modo IA: vuelve a escribir la IA (comportamiento anterior)
  await G({ sin_flujo: 'ia' });
  respIA = JSON.stringify({ ubicacion: { pais: 'Nicaragua', ciudad: 'Masaya', departamento: 'Masaya' }, accion: 'responder', mensaje: 'Texto escrito por la IA' });
  await bot.procesar(m('N4', 'd1', 'hola')); enviados.length = 0;
  await bot.procesar(m('N4', 'd2', 'Masaya'));
  assert.deepStrictEqual(enviados, ['Texto escrito por la IA']);

  // la IA entiende un lugar raro pero no tiene datos: NO pasa a humano (por defecto), confirma el pais
  await G({});
  respIA = JSON.stringify({ ubicacion: { pais: 'Nicaragua', ciudad: 'Chichigalpa', departamento: 'Chinandega' }, accion: 'humano', mensaje: 'No tengo información confirmada. Te comunicaré con una persona', motivo: 'sin datos' });
  await bot.procesar(m('N5', 'e1', 'hola')); enviados.length = 0;
  await bot.procesar(m('N5', 'e2', 'vivo en una finca cerca del rio Tamarindo'));
  assert(enviados.length === 1 && enviados[0].includes('Nicaragua') && !enviados[0].includes('persona'), enviados.join('|'));
  assert(!(await store.get('humano:N5')));
  // ...salvo que el dueno lo active
  await G({ humano_falta: true });
  await bot.procesar(m('N6', 'f1', 'hola')); enviados.length = 0;
  await bot.procesar(m('N6', 'f2', 'vivo en una finca cerca del rio Tamarindo'));
  assert(await store.get('humano:N6'), 'con humano_falta activo si pasa a una persona');

  // no pregunta el pais mas veces de las permitidas
  await G({ pais_intentos: 2 });
  await bot.procesar(m('N7', 'g1', 'hola')); enviados.length = 0; sistemas.length = 0;
  for (let i = 0; i < 4; i++) {
    respIA = JSON.stringify({ ubicacion: null, accion: 'responder', mensaje: '¿De qué ciudad nos escribes? (' + i + ')' });
    await bot.procesar(m('N7', 'g2' + i, 'no se ' + i));
  }
  const preguntas = sistemas.filter((x) => x.includes('DE DONDE ES')).length;
  assert.strictEqual(preguntas, 2, 'el agente de zona solo se usa 2 veces, despues sigue la IA normal');

  // Tableros por pais: encender / apagar el flujo de un tablero para todos o para un pais
  assert.strictEqual(cfg.normalizar(null).venta.seguir_tableros, true);
  assert.deepStrictEqual(cfg.normalizar({ venta: { tableros_off: ['Cuba', 'cuba', 'x', 'peru'] } }).venta.tableros_off, ['cuba', 'peru']);
  assert.strictEqual(cfg.tableroEncendido({ venta: { seguir_tableros: true, tableros_off: ['cuba'] } }, 'cuba'), false);
  assert.strictEqual(cfg.tableroEncendido({ venta: { seguir_tableros: true, tableros_off: ['cuba'] } }, 'peru'), true);
  assert.strictEqual(cfg.tableroEncendido({ venta: { seguir_tableros: false, tableros_off: [] } }, 'peru'), false);
  const flujos = require('../lib/flujos');
  const base = await flujos.leerTodo();
  base.flujos.push({ id: 'tab-ni', nombre: 'Tablero Nicaragua', carpeta: '', activo: true, nodos: [{ id: 'n1', tipo: 'inicio', x: 0, y: 0, modo: 'tablero', tablero: 'nicaragua', canal: 'mensajes', palabras: [] }, { id: 'n2', tipo: 'mensaje', x: 200, y: 0, texto: 'FLUJO NICARAGUA' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] });
  await flujos.guardar(base, 't');
  await G({ pais_ok_activo: true, pais_ok_mensaje: 'CONFIRMO {pais}', seguir_tableros: true, tableros_off: [], espera_seg: 0 });
  await bot.procesar(m('T1', 't1', 'hola')); enviados.length = 0;
  await bot.procesar(m('T1', 't2', 'Chinandega'));
  assert(enviados.some((t) => t.includes('FLUJO NICARAGUA')), 'con el tablero encendido sigue su flujo: ' + JSON.stringify(enviados));
  await G({ pais_ok_mensaje: 'CONFIRMO {pais}', espera_seg: 0, tableros_off: ['nicaragua'] });
  await bot.procesar(m('T2', 'u1', 'hola')); enviados.length = 0;
  await bot.procesar(m('T2', 'u2', 'Chinandega'));
  assert.deepStrictEqual(enviados, ['CONFIRMO Nicaragua'], 'con ese pais apagado solo confirma');
  await G({ pais_ok_mensaje: 'CONFIRMO {pais}', espera_seg: 0, seguir_tableros: false, tableros_off: [] });
  await bot.procesar(m('T3', 'v1', 'hola')); enviados.length = 0;
  await bot.procesar(m('T3', 'v2', 'Chinandega'));
  assert.deepStrictEqual(enviados, ['CONFIRMO Nicaragua'], 'con todo apagado solo confirma');
  assert.strictEqual((await store.get('ubic:T3')).pais, 'nicaragua', 'igual queda en su tablero');

  // Responder dudas ya en el tablero del pais: encendido por defecto, se puede apagar para todos o por pais
  assert.strictEqual(cfg.normalizar(null).venta.responder_dudas, true);
  assert.strictEqual(cfg.respondeDudas({ venta: { responder_dudas: true, dudas_off: ['nicaragua'] } }, 'nicaragua'), false);
  assert.strictEqual(cfg.respondeDudas({ venta: { responder_dudas: true, dudas_off: ['nicaragua'] } }, 'peru'), true);
  assert.strictEqual(cfg.respondeDudas({ venta: { responder_dudas: false, dudas_off: [] } }, 'peru'), false);
  const base2 = await flujos.leerTodo(); base2.flujos = base2.flujos.filter((f) => f.id !== 'tab-ni'); await flujos.guardar(base2, 't');
  const Gd = (v) => G({ pais_ok_mensaje: 'CONFIRMO {pais}', espera_seg: 0, ...v });
  await Gd({}); respIA = '{"accion":"responder","mensaje":"respuesta de la IA"}';
  await bot.procesar(m('D1', 'dud1', 'hola')); await bot.procesar(m('D1', 'dud2', 'Chinandega'));
  enviados.length = 0;
  await bot.procesar(m('D1', 'dud3', 'cuanto cuesta el envio?'));
  assert(enviados.includes('respuesta de la IA'), 'encendido: contesta la duda ' + JSON.stringify(enviados));
  await Gd({ dudas_off: ['nicaragua'] }); enviados.length = 0; llamadasIA = 0;
  await bot.procesar(m('D1', 'dud4', 'y cuanto demora?'));
  assert.deepStrictEqual(enviados, [], 'Nicaragua apagado: no contesta'); assert.strictEqual(llamadasIA, 0, 'ni gasta IA');
  assert.strictEqual((await store.get('hist:D1')).slice(-1)[0].content, 'y cuanto demora?', 'el mensaje queda en el historial');
  respIA = '{"accion":"responder","mensaje":"otra respuesta de la IA"}';
  await Gd({ dudas_off: ['peru'] }); enviados.length = 0;
  await bot.procesar(m('D1', 'dud5', 'hay garantia?'));
  assert(enviados.includes('otra respuesta de la IA'), 'otro pais apagado: aqui si contesta ' + JSON.stringify(enviados));
  await Gd({ responder_dudas: false }); enviados.length = 0;
  await bot.procesar(m('D1', 'dud6', 'hola?'));
  assert.deepStrictEqual(enviados, [], 'general apagado: no contesta');

  // espera real: con espera_seg=1 el bot tarda al menos ~1 segundo y muestra "escribiendo"
  delete process.env.BOT_SIN_ESPERA;
  await G({ espera_seg: 1 });
  await bot.procesar(m('N8', 'h1', 'hola')); enviados.length = 0; escribiendo = 0;
  const t0 = Date.now();
  await bot.procesar(m('N8', 'h2', 'Estelí'));
  assert(Date.now() - t0 >= 900, 'espero el tiempo configurado');
  assert(escribiendo >= 1, 'mostro escribiendo');
  assert.strictEqual(enviados.length, 1);
  console.log('pais_reconocido OK');
})().catch((e) => { console.error(e); process.exit(1); });
