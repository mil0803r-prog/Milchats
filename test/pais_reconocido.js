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
  // catalogo grande: ciudades pequeñas de cada pais se reconocen; las grandes no se pisan con pueblos homonimos
  for (const [t, p] of [['soy de Tuluá', 'colombia'], ['vivo en Soacha', 'colombia'], ['de Chiclayo', 'peru'], ['Tarapoto', 'peru'], ['de Chetumal', 'mexico'], ['Tegucigalpa', 'honduras'], ['Medellin', 'colombia'], ['de Cienfuegos', 'cuba']]) {
    const r = geo.buscar(t); assert(r && r.pais === p, t + ' -> ' + JSON.stringify(r));
  }
  for (const t of ['gracias', 'dime el precio por favor', 'buenas tardes quiero informacion del set de collar']) assert.strictEqual(geo.buscar(t), null, 'no es un lugar: ' + t);
  // errores de tecleo: "calil" es Cali; las palabras comunes no se toman por un lugar
  assert.strictEqual(geo.buscar('de calil').pais, 'colombia'); assert.strictEqual(geo.buscar('de calil').ciudad, 'Cali');
  assert.strictEqual(geo.buscar('bogta').pais, 'colombia'); assert.strictEqual(geo.buscar('medelin').ciudad, 'Medellín');
  assert.strictEqual(geo.buscar('limaa').pais, 'peru'); assert.strictEqual(geo.buscar('soy de guayaquill').pais, 'ecuador');
  for (const t of ['hola', 'hola buenas tardes', 'quiero comprar', 'cuanto cuesta', 'cuna', 'si me interesa el set', 'pago contra entrega', 'dime el precio', 'envian a domicilio', 'calle 5']) {
    assert.strictEqual(geo.buscar(t), null, 'no debe tomar «' + t + '» por un lugar');
  }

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
  assert.deepStrictEqual(enviados, [], 'con ese pais apagado no responde nada (solo la bienvenida ya salio)');
  assert.strictEqual((await store.get('ubic:T2')).pais, 'nicaragua', 'igual queda en su tablero');
  await G({ pais_ok_mensaje: 'CONFIRMO {pais}', espera_seg: 0, seguir_tableros: false, tableros_off: [] });
  await bot.procesar(m('T3', 'v1', 'hola')); enviados.length = 0;
  await bot.procesar(m('T3', 'v2', 'Chinandega'));
  assert.deepStrictEqual(enviados, [], 'con todo apagado no responde nada (solo la bienvenida ya salio)');
  assert.strictEqual((await store.get('ubic:T3')).pais, 'nicaragua', 'igual queda en su tablero');

  // Despues del pedido el bot no responde (encendido por defecto) y llega un aviso
  assert.strictEqual(cfg.normalizar(null).venta.callar_tras_pedido, true);
  await cfg.guardar({ venta: { bienvenida_activa: false, callar_tras_pedido: true, espera_seg: 0 } }, 't');
  await store.set('ped:ult:PD1', '2026-01-01T10:00:00Z', 86400);
  respIA = '{"accion":"responder","mensaje":"respuesta de la IA"}'; llamadasIA = 0; enviados.length = 0;
  await bot.procesar(m('PD1', 'pd1', 'puedo recoger el paquete el domingo?'));
  assert.deepStrictEqual(enviados, [], 'con pedido: el bot se calla'); assert.strictEqual(llamadasIA, 0, 'ni gasta IA');
  assert.strictEqual((await store.get('hist:PD1')).slice(-1)[0].content, 'puedo recoger el paquete el domingo?', 'queda en el historial');
  await cfg.guardar({ venta: { bienvenida_activa: false, callar_tras_pedido: false, espera_seg: 0 } }, 't');
  await bot.procesar(m('PD1', 'pd2', 'hola?'));
  assert(enviados.length === 1, 'apagado: el bot vuelve a escribir (aqui pregunta de donde es) ' + JSON.stringify(enviados));
  // un cliente que moviste a mano a la columna de ventas del Tablero tambien cuenta como con pedido
  await cfg.guardar({ venta: { bienvenida_activa: false, callar_tras_pedido: true, espera_seg: 0 } }, 't');
  await require('../lib/tablero').mover('PD2', 'venta'); enviados.length = 0;
  await bot.procesar(m('PD2', 'pd3', 'hola buenas'));
  assert.deepStrictEqual(enviados, [], 'movido a Venta: el bot se calla');

  // Cliente que escribe "cuanto cuesta" sin que el bot sepa su pais (y sin bienvenida): primero se le pregunta de donde es y luego responde el flujo de su pais.
  const base3 = await flujos.leerTodo();
  base3.flujos = base3.flujos.filter((f) => f.id !== 'tab-ni');
  base3.flujos.push({ id: 'tab-ni2', nombre: 'Tablero Nicaragua', carpeta: '', activo: true, nodos: [{ id: 'n1', tipo: 'inicio', x: 0, y: 0, modo: 'tablero', tablero: 'nicaragua', canal: 'mensajes', palabras: [] }, { id: 'n2', tipo: 'mensaje', x: 200, y: 0, texto: 'PRECIO NICARAGUA C$500' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] });
  await flujos.guardar(base3, 't');
  await cfg.guardar({ venta: { bienvenida: '¡Hola! ¿Cuál es tu ciudad o departamento?', bienvenida_activa: false, callar_tras_pedido: true, espera_seg: 0 } }, 't');
  respIA = '{"accion":"responder","mensaje":"No tengo disponible el precio"}'; llamadasIA = 0; enviados.length = 0;
  await bot.procesar(m('Y1', 'yy1', 'Cuanto cuesta'));
  assert.deepStrictEqual(enviados, ['¡Hola! ¿Cuál es tu ciudad o departamento?'], 'primero manda la pregunta de bienvenida');
  assert.strictEqual(llamadasIA, 0, 'sin gastar IA ni inventar que no hay precio');
  enviados.length = 0;
  await bot.procesar(m('Y1', 'yy2', 'Chinandega'));
  assert(enviados.some((t) => t.includes('PRECIO NICARAGUA')), 'ahora responde el flujo de su pais: ' + JSON.stringify(enviados));

  // espera real: con espera_seg=1 el bot tarda al menos ~1 segundo y muestra "escribiendo"
  delete process.env.BOT_SIN_ESPERA;
  await G({ espera_seg: 1 });
  await bot.procesar(m('N8', 'h1', 'hola')); enviados.length = 0; escribiendo = 0;
  const t0 = Date.now();
  await bot.procesar(m('N8', 'h2', 'Estelí'));
  assert(Date.now() - t0 >= 900, 'espero el tiempo configurado');
  assert(escribiendo >= 1, 'mostro escribiendo');
  assert.strictEqual(enviados.length, 1);
  // Un "precio" suelto de un cliente cuyo pais aun no se sabe NO arranca el flujo general de palabras:
  // primero se le pregunta de donde es y despues le responde el flujo de SU pais.
  {
    process.env.BOT_SIN_ESPERA = '1';
    const flujos = require('../lib/flujos');
    await flujos.guardarSeguro({ carpetas: [], flujos: [
      { id: 'gen-precio', nombre: 'Precio general', activo: true, nodos: [
        { id: 'n1', tipo: 'inicio', modo: 'palabra', canal: 'ambos', palabras: ['precio'] }, { id: 'n2', tipo: 'mensaje', texto: 'GENERAL-PRECIO' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] },
      { id: 'col-flujo', nombre: 'Colombia', activo: true, nodos: [
        { id: 'n1', tipo: 'inicio', modo: 'tablero', tablero: 'colombia' }, { id: 'n2', tipo: 'mensaje', texto: 'COLOMBIA-FLUJO' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] }] }, 't');
    await G({ activa: true, bienvenida: 'Hola 👋 ¿Desde dónde nos escribes?', bienvenida_activa: true, espera_seg: 0, segunda_ia: false });
    enviados.length = 0;
    await bot.procesar(m('PX1', 'px1', 'precio'));
    assert(!enviados.includes('GENERAL-PRECIO'), 'el flujo general no arranca sin saber el pais');
    assert(enviados.some((t) => t.includes('Desde dónde')), 'primero se pregunta de donde es: ' + JSON.stringify(enviados));
    enviados.length = 0;
    await bot.procesar(m('PX1', 'px2', 'de bogota'));
    assert(enviados.includes('COLOMBIA-FLUJO') && !enviados.includes('GENERAL-PRECIO'), 'responde el flujo de su pais: ' + JSON.stringify(enviados));
  }
  // Interruptor "Siempre empezar con la bienvenida" (sin flujos por pais): lo que escriba al inicio no arranca el flujo de palabras
  {
    const flujos = require('../lib/flujos');
    await flujos.guardarSeguro({ carpetas: [], flujos: [
      { id: 'gen-precio', nombre: 'Precio general', activo: true, nodos: [
        { id: 'n1', tipo: 'inicio', modo: 'palabra', canal: 'ambos', palabras: ['precio'] }, { id: 'n2', tipo: 'mensaje', texto: 'GENERAL-PRECIO' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] }] }, 't');
    await G({ activa: true, bienvenida: 'Hola 👋 ¿Desde dónde nos escribes?', bienvenida_activa: true, bienvenida_siempre: true, segunda_ia: false });
    enviados.length = 0;
    await bot.procesar(m('PS1', 'ps1', 'precio'));
    assert.deepStrictEqual(enviados, ['Hola 👋 ¿Desde dónde nos escribes?'], 'siempre empieza con la bienvenida: ' + JSON.stringify(enviados));
    await G({ activa: true, bienvenida: 'Hola 👋 ¿Desde dónde nos escribes?', bienvenida_activa: true, bienvenida_siempre: false, segunda_ia: false });
    enviados.length = 0;
    await bot.procesar(m('PS2', 'ps2', 'precio'));
    assert(enviados.includes('GENERAL-PRECIO'), 'apagado: el flujo de la palabra arranca directo: ' + JSON.stringify(enviados));
  }
  // Tableros apagados: un pais apagado no responde NI con su excepcion "cualquier mensaje"; con todos apagados el bot no se queda esperando el pais
  {
    const flujos = require('../lib/flujos');
    process.env.BOT_SIN_ESPERA = '1';
    const f = (id, pais, extra) => ({ id, nombre: id, activo: true, nodos: [
      { id: 'n1', tipo: 'inicio', modo: 'palabra', canal: 'mensajes', pais, cualquiera: true, palabras: [], ...extra }, { id: 'n2', tipo: 'mensaje', texto: 'EXC-' + pais }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] });
    await flujos.guardarSeguro({ carpetas: [], flujos: [
      f('exc-ec', 'ecuador'), f('exc-pe', 'peru'),
      { id: 'ec-tab', nombre: 'Ecuador', activo: true, nodos: [{ id: 'n1', tipo: 'inicio', modo: 'tablero', tablero: 'ecuador' }, { id: 'n2', tipo: 'mensaje', texto: 'TAB-ECUADOR' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] }] }, 't');
    // buscar(): con el pais apagado, ni palabras clave ni "cualquier mensaje" y NO gasta la primera vez del cliente
    const apag = (p) => p === 'ecuador';
    assert(!(await flujos.buscar('hola', 'mensajes', 'ecuador', 'AP1', apag)), 'ecuador apagado: su excepcion no corre');
    assert((await flujos.buscar('hola', 'mensajes', 'peru', 'AP1', apag)).id === 'exc-pe', 'peru encendido: si corre');
    assert((await flujos.buscar('hola', 'mensajes', 'ecuador', 'AP1')).id === 'exc-ec', 'al encenderlo la excepcion sigue disponible (no se gasto la primera vez)');
    // bot: Ecuador apagado, Peru encendido
    await flujos.guardarSeguro({ carpetas: [], flujos: [
      f('exc-ec', 'ecuador'), f('exc-pe', 'peru'),
      { id: 'ec-tab', nombre: 'Ecuador', activo: true, nodos: [{ id: 'n1', tipo: 'inicio', modo: 'tablero', tablero: 'ecuador' }, { id: 'n2', tipo: 'mensaje', texto: 'TAB-ECUADOR' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] },
      { id: 'pe-tab', nombre: 'Peru', activo: true, nodos: [{ id: 'n1', tipo: 'inicio', modo: 'tablero', tablero: 'peru' }, { id: 'n2', tipo: 'mensaje', texto: 'TAB-PERU' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] }] }, 't');
    for (const sin of ['perfecto', 'ia']) {
      await G({ activa: true, bienvenida_activa: true, bienvenida_siempre: true, segunda_ia: true, espera_seg: 0, seguir_tableros: true, tableros_off: ['ecuador'], sin_flujo: sin, pais_ok_activo: true });
      respIA = '{"ubicacion":{"pais":"Ecuador","ciudad":"Quito","departamento":""},"accion":"responder","mensaje":"¡Perfecto! Sí hacemos envíos a Ecuador"}';
      enviados.length = 0;
      await bot.procesar(m('AE' + sin, 'ae1' + sin, 'hola'));
      assert.deepStrictEqual(enviados, ['Hola 👋 ¿Desde dónde nos escribes?'], 'primero solo la bienvenida');
      enviados.length = 0; llamadasIA = 0;
      await bot.procesar(m('AE' + sin, 'ae2' + sin, 'Soy de Quito Ecuador'));
      assert.deepStrictEqual(enviados, [], `Ecuador apagado (${sin}): ni "Perfecto", ni flujo, ni excepcion: ` + JSON.stringify(enviados));
      assert.strictEqual(llamadasIA, 0, 'no gasta IA en un pais apagado');
      assert.strictEqual((await store.get(`ubic:AE${sin}`) || {}).pais, 'ecuador', 'igual queda ubicado en su tablero');
      enviados.length = 0; respIA = '{"accion":"responder","mensaje":"IA respondio"}';
      await bot.procesar(m('AE' + sin, 'ae3' + sin, 'precio?'));
      await bot.procesar(m('AE' + sin, 'ae4' + sin, 'hola buenas'));
      assert.deepStrictEqual(enviados, [], 'despues sigue en silencio (ni flujos ni IA): ' + JSON.stringify(enviados));
    }
    // Peru (encendido) sigue normal
    await G({ activa: true, bienvenida_activa: true, bienvenida_siempre: true, segunda_ia: false, espera_seg: 0, seguir_tableros: true, tableros_off: ['ecuador'] });
    await bot.procesar(m('AP9', 'ap91', 'hola')); enviados.length = 0;
    await bot.procesar(m('AP9', 'ap92', 'Soy de Lima Peru'));
    assert(enviados.includes('TAB-PERU'), 'Peru encendido responde su flujo: ' + JSON.stringify(enviados));
    // Interruptor general apagado: solo la bienvenida y nada mas, aunque haya flujos de palabras
    await flujos.guardarSeguro({ carpetas: [], flujos: [
      { id: 'gen-precio', nombre: 'Precio general', activo: true, nodos: [
        { id: 'n1', tipo: 'inicio', modo: 'palabra', canal: 'ambos', palabras: ['precio'] }, { id: 'n2', tipo: 'mensaje', texto: 'GENERAL-PRECIO' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] },
      { id: 'pe-tab', nombre: 'Peru', activo: true, nodos: [{ id: 'n1', tipo: 'inicio', modo: 'tablero', tablero: 'peru' }, { id: 'n2', tipo: 'mensaje', texto: 'TAB-PERU' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] }] }, 't');
    await G({ activa: true, bienvenida_activa: true, bienvenida_siempre: false, segunda_ia: false, espera_seg: 0, seguir_tableros: false, tableros_off: [] });
    enviados.length = 0;
    await bot.procesar(m('AT1', 'at1', 'hola'));
    assert.deepStrictEqual(enviados, ['Hola 👋 ¿Desde dónde nos escribes?'], 'todo apagado: la bienvenida sale');
    enviados.length = 0; llamadasIA = 0;
    await bot.procesar(m('AT1', 'at2', 'Soy de Lima Peru'));
    await bot.procesar(m('AT1', 'at3', 'precio'));
    assert.deepStrictEqual(enviados, [], 'todo apagado: despues de la bienvenida no contesta nada: ' + JSON.stringify(enviados));
    assert.strictEqual(llamadasIA, 0, 'ni IA');
  }
  // Sudamerica completa: un cliente de Chile/Argentina/Venezuela se reconoce sin IA y no pasa a una persona
  await G({ activa: true, bienvenida_activa: true, bienvenida_siempre: true, segunda_ia: true, espera_seg: 0, seguir_tableros: true, tableros_off: [], pais_ok_activo: true });
  for (const [i, t, p] of [[1, 'de Temuco', 'chile'], [2, 'Soy de Mendoza', 'argentina'], [3, 'Maracaibo', 'venezuela'], [4, 'Curitiba Brasil', 'brasil']]) {
    await bot.procesar(m('SA' + i, 'sa' + i + '1', 'hola')); llamadasIA = 0;
    await bot.procesar(m('SA' + i, 'sa' + i + '2', t));
    assert.strictEqual((await store.get('ubic:SA' + i)).pais, p, t + ' -> ' + p);
    assert.strictEqual(llamadasIA, 0, 'sin IA: ' + t); assert(!(await store.get('humano:SA' + i)), 'no pasa a una persona: ' + t);
  }
  // el cliente escribe mal la ciudad ("calil"): se reconoce Colombia sin IA y sin pasar a una persona
  await G({ activa: true, bienvenida_activa: true, bienvenida_siempre: true, segunda_ia: true, espera_seg: 0, seguir_tableros: true, tableros_off: [], pais_ok_activo: true });
  await bot.procesar(m('TY1', 'ty11', 'Hola')); enviados.length = 0; llamadasIA = 0;
  await bot.procesar(m('TY1', 'ty12', 'de calil'));
  assert.strictEqual((await store.get('ubic:TY1')).pais, 'colombia', 'reconocio Colombia aunque escribio calil');
  assert.strictEqual(llamadasIA, 0, 'sin gastar IA'); assert(!(await store.get('humano:TY1')), 'no pasa a una persona');
  // WhatsApp del pais: sale al reconocer el pais aunque no haya tablero con flujo y el mensaje «Perfecto» este apagado
  {
    const flp = require('../lib/flujopais');
    const botones = [];
    meta.enviarBoton = async (id, texto, titulo, url) => { botones.push({ id, texto, titulo, url }); return {}; };
    await flp.guardarWhatsapp({ pais: 'colombia', activo: true, numero: '+57 300 123 4567', boton: 'Hablar por WhatsApp', texto: 'Escríbenos por WhatsApp 👇', texto_wa: 'Hola' }, 't');
    await G({ activa: true, bienvenida_activa: true, bienvenida_siempre: true, segunda_ia: false, espera_seg: 0, seguir_tableros: true, tableros_off: [], pais_ok_activo: false, sin_flujo: 'perfecto' });
    await bot.procesar(m('WA1', 'wa11', 'hola')); enviados.length = 0;
    await bot.procesar(m('WA1', 'wa12', 'Soy de Cali'));
    assert.strictEqual((await store.get('ubic:WA1')).pais, 'colombia', 'reconocio Colombia');
    assert.strictEqual(botones.length, 1, 'mando el boton de WhatsApp: ' + JSON.stringify({ botones, enviados }));
    assert.strictEqual(botones[0].titulo, 'Hablar por WhatsApp');
    assert(botones[0].url.startsWith('https://wa.me/573001231234567'.slice(0, 25)) || botones[0].url.includes('573001234567'), 'enlace de Colombia: ' + botones[0].url);
    assert(!enviados.some((t) => /Perfecto/.test(t)), 'no mando el mensaje apagado');
    // otro cliente de otro pais sin WhatsApp configurado: nada
    await bot.procesar(m('WA2', 'wa21', 'hola')); botones.length = 0;
    await bot.procesar(m('WA2', 'wa22', 'Soy de Lima Peru'));
    assert.strictEqual(botones.length, 0, 'Peru no tiene WhatsApp: no manda boton');
  }
  console.log('pais_reconocido OK');
})().catch((e) => { console.error(e); process.exit(1); });
