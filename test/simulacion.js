// "Probar asistente": el bot conversa con la configuracion real pero NO manda nada a Facebook ni deja rastro en los datos reales.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
process.env.BOT_SIN_ESPERA = '1';
const store = require('../lib/store');
const meta = require('../lib/meta');
const cfg = require('../lib/comentarios');
const enviadosReales = [];
meta.enviarMensaje = async (id, t) => enviadosReales.push(t);
meta.enviarAdjunto = async () => ({});
meta.perfil = async () => ({ nombre: 'Real', foto: '' });
meta.escribiendo = () => Promise.resolve();
let respIA = '{"accion":"responder","mensaje":"Cuesta S/ 99 con envio gratis"}', llamadasIA = 0;
global.fetch = async (u, o) => { if (/graph\.facebook/.test(String(u))) throw new Error('NO debe llamar a Facebook en la prueba'); llamadasIA++; return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: respIA } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), text: async () => '' }; };
const sim = require('../lib/simulacion');

(async () => {
  await cfg.guardar({ venta: { bienvenida: 'Hola 👋 ¿Desde dónde nos escribes?', espera_seg: 0, pais_ok_mensaje: 'Perfecto, enviamos a {pais}' } }, 't');
  const antes = { msgs: (await store.lista('log:mensajes', 50)).length, peds: (await store.lista('log:pedidos', 50)).length };

  // 1) primer mensaje: sale la bienvenida (en pantalla, no en Messenger)
  let r = await sim.correr({ usuario: 'admin', texto: 'Hola', reiniciar: true });
  assert.deepStrictEqual(r.salida.map((x) => x.texto), ['Hola 👋 ¿Desde dónde nos escribes?']);
  assert.strictEqual(enviadosReales.length, 0, 'no se mando nada a Messenger');
  assert.strictEqual(r.estado.bienvenida, true);

  // 2) la conversacion sigue en la siguiente llamada (cada mensaje es una peticion distinta)
  r = await sim.correr({ usuario: 'admin', texto: 'Chinandega' });
  assert.strictEqual(r.estado.pais, 'nicaragua');
  assert(r.salida.some((x) => /Nicaragua/.test(x.texto)), JSON.stringify(r.salida));
  assert.strictEqual(r.charla.length, 4, 'la charla guarda lo dicho');
  assert.strictEqual(enviadosReales.length, 0);

  // 3) nada de la prueba se mezcla con lo real
  assert.strictEqual((await store.lista('log:mensajes', 50)).length, antes.msgs, 'no aparece en la pestana Messenger');
  assert.strictEqual(await store.get('ubic:' + sim.PSID('admin')), null, 'no queda ubicacion real');
  assert.strictEqual(await store.get('bv:' + sim.PSID('admin')), null);

  // 4) un pedido de prueba no llega a la lista real ni al webhook
  respIA = '{"accion":"pedido","mensaje":"Listo, tu pedido quedo registrado","pedido":{"nombre":"Ana","telefono":"987654321","producto":"Set","cantidad":1}}';
  r = await sim.correr({ usuario: 'admin', texto: 'quiero comprar, soy Ana 987654321' });
  assert.strictEqual((await store.lista('log:pedidos', 50)).length, antes.peds, 'el pedido de prueba no se guarda de verdad');
  assert(r.avisos.some((a) => /Pedido de prueba/.test(a)) || r.avisos.some((a) => /pedido/i.test(a)), JSON.stringify(r.avisos));

  // 5) reiniciar borra la prueba
  r = await sim.correr({ usuario: 'admin', texto: '', reiniciar: true });
  assert.deepStrictEqual(r.charla, []); assert.strictEqual(r.estado.bienvenida, false);

  // 6) otro usuario del panel tiene su propia prueba
  const a = await sim.correr({ usuario: 'luis', texto: 'Hola', reiniciar: true });
  assert.strictEqual(a.salida.length, 1);

  // 7) fuera de la prueba el bot sigue mandando a Messenger como siempre
  const bot = require('../lib/bot');
  await bot.procesar({ object: 'page', entry: [{ messaging: [{ sender: { id: 'REAL1' }, recipient: { id: 'PAGE' }, message: { mid: 'real.1', text: 'Hola' } }] }] });
  assert.strictEqual(enviadosReales.length, 1, 'un cliente real si recibe su mensaje');

  // 8) revisar la prueba (la IA sugiere mejoras)
  await sim.correr({ usuario: 'admin', texto: 'Hola', reiniciar: true });
  respIA = '{"resumen":"Va bien.","mejoras":[{"titulo":"Agrega el precio","problema":"No dice el precio","sugerencia":"Pon el precio en la bienvenida","donde":"Producto"}]}';
  const m = await sim.mejoras('admin');
  assert.strictEqual(m.mejoras.length, 1); assert.strictEqual(m.mejoras[0].donde, 'Producto');
  // 9) WhatsApp del pais: sale como boton en la prueba (no llama a Facebook) y el estado lo marca como enviado
  await require('../lib/flujopais').guardarWhatsapp({ pais: 'peru', activo: true, numero: '51987654321', boton: 'Hablar por WhatsApp', texto: 'Escríbenos 👇', texto_wa: 'Hola' }, 't');
  await sim.correr({ usuario: 'admin', texto: 'Hola', reiniciar: true });
  r = await sim.correr({ usuario: 'admin', texto: 'Soy de Lima Peru' });
  const bt = r.salida.find((x) => x.tipo === 'boton');
  assert(bt && bt.titulo === 'Hablar por WhatsApp' && bt.url.includes('51987654321'), 'el boton sale en la prueba: ' + JSON.stringify(r.salida));
  assert.strictEqual(r.estado.whatsappEnviado, true, 'estado: WhatsApp enviado');
  assert.strictEqual(r.estado.whatsappConfigurado, true);
  // 10) el error "el interruptor del tablero esta apagado" trae un boton que lo corrige con un clic
  await cfg.guardar({ venta: { seguir_tableros: false, activa: true, bienvenida_activa: true, bienvenida_siempre: true, segunda_ia: false, espera_seg: 0 } }, 't');
  await sim.correr({ usuario: 'admin', texto: 'Hola', reiniciar: true });
  r = await sim.correr({ usuario: 'admin', texto: 'de cauca' });
  const si = r.silencios.find((x) => x.accion && x.accion.id === 'seguir_tableros');
  assert(si && si.accion.boton, 'el error trae el boton de corregir: ' + JSON.stringify(r.silencios));
  const panelApi = require('../api/panel');
  const llamar = async (body, token) => { let data, status = 200; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } }; await panelApi({ method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body }, res); return { status, data }; };
  const adm = (await llamar({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  assert.strictEqual((await llamar({ accion: 'arreglar_config', id: 'borrar-todo' }, adm)).status, 400, 'solo corrige ajustes conocidos');
  assert.strictEqual((await llamar({ accion: 'arreglar_config', id: 'seguir_tableros' }, adm)).status, 200);
  assert.strictEqual((await cfg.leer()).venta.seguir_tableros, true, 'quedo encendido');
  r = await sim.correr({ usuario: 'admin', texto: 'de cauca' });
  assert.strictEqual(r.estado.pais, 'colombia', 'despues de corregir reconoce Cauca: ' + JSON.stringify(r.estado));
  // 11) WhatsApp del pais APAGADO: el bot lo explica y trae un boton para encenderlo con un clic
  const fpais = require('../lib/flujopais');
  await require('../lib/flujos').guardarSeguro({ carpetas: [], flujos: [{ id: 'col-tab', nombre: 'Tablero Colombia', activo: true, nodos: [{ id: 'n1', tipo: 'inicio', modo: 'tablero', tablero: 'colombia', canal: 'mensajes' }], enlaces: [] }] }, 't');
  await fpais.guardarWhatsapp({ pais: 'colombia', activo: false, numero: '573332669073', boton: 'Hablar por WhatsApp', texto: 'Escribenos', texto_wa: 'Hola' }, 't');
  await cfg.guardar({ venta: { seguir_tableros: true, tableros_off: [] } }, 't');
  await sim.correr({ usuario: 'admin', texto: 'Hola', reiniciar: true });
  r = await sim.correr({ usuario: 'admin', texto: 'barranquilla' });
  const wa = r.silencios.find((x) => x.accion && /^wa_encender:colombia$/.test(x.accion.id));
  assert(wa, 'explica que el WhatsApp esta apagado y trae el boton: ' + JSON.stringify(r.silencios));
  assert.strictEqual((await llamar({ accion: 'arreglar_config', id: 'wa_encender:colombia' }, adm)).status, 200);
  assert.strictEqual((await fpais.leerWhatsapp()).colombia.activo, true, 'el boton lo dejo encendido');
  await sim.correr({ usuario: 'admin', texto: 'Hola', reiniciar: true });
  r = await sim.correr({ usuario: 'admin', texto: 'barranquilla' });
  assert(r.salida.some((x) => x.tipo === 'boton' && /wa\.me\/573332669073/.test(x.url)), 'ahora si sale el boton de WhatsApp: ' + JSON.stringify(r.salida));
  // 12) flujo del tablero con su PROPIO paso de WhatsApp (Inicio -> Agente -> WhatsApp): sale una sola vez, no se duplica con el flujo aparte
  await require('../lib/flujos').guardarSeguro({ carpetas: [], flujos: [
    { id: 'col-tab', nombre: 'Tablero Colombia', activo: true, nodos: [{ id: 'n1', tipo: 'inicio', modo: 'tablero', tablero: 'colombia', canal: 'mensajes' }, { id: 'n2', tipo: 'mensaje', texto: 'Hola desde Colombia' }, { id: 'n3', tipo: 'whatsapp', texto: 'Escribenos', boton: 'Hablar por WhatsApp', numero: '573332669073', texto_wa: 'Hola' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }, { de: 'n2', puerto: '', a: 'n3' }] },
    { id: 'wa-colombia', nombre: 'WA aparte', activo: true, nodos: [{ id: 'n1', tipo: 'inicio', modo: 'manual', canal: 'mensajes', pais: 'colombia' }, { id: 'n2', tipo: 'whatsapp', texto: 'Aparte', boton: 'Hablar por WhatsApp', numero: '573332669073', texto_wa: '' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] }] }, 't');
  await sim.correr({ usuario: 'admin', texto: 'Hola', reiniciar: true });
  r = await sim.correr({ usuario: 'admin', texto: 'barranquilla' });
  assert.strictEqual(r.salida.filter((x) => x.tipo === 'boton').length, 1, 'un solo boton de WhatsApp: ' + JSON.stringify(r.salida));
  // 13) REGRESION: los botones de corregir NO deben reactivar lo que el dueno apago ni borrar sus textos
  await cfg.guardar({ negocio: { pais: 'colombia', contacto: 'MI-CONTACTO' }, publica: { automatica: false, me_gusta: false, texto: 'MI RESPUESTA PUBLICA' }, venta: { activa: true, bienvenida: 'MI BIENVENIDA', bienvenida_activa: true, bienvenida_siempre: false, callar_tras_pedido: false, seguir_tableros: false, tableros_off: ['peru'], un_producto: true } }, 't');
  const previo13 = await cfg.leer();
  assert.strictEqual((await llamar({ accion: 'arreglar_config', id: 'seguir_tableros' }, adm)).status, 200);
  let d13 = await cfg.leer();
  assert.strictEqual(d13.venta.seguir_tableros, true, 'lo pedido si se enciende');
  const sin = (c) => { const x = JSON.parse(JSON.stringify(c)); delete x.venta.seguir_tableros; return x; };
  assert.deepStrictEqual(sin(d13), sin(previo13), 'todo lo demas queda IGUAL (apagado sigue apagado, textos intactos)');
  assert.strictEqual(d13.venta.callar_tras_pedido, false); assert.strictEqual(d13.publica.automatica, false); assert.strictEqual(d13.venta.bienvenida, 'MI BIENVENIDA');
  await llamar({ accion: 'arreglar_config', id: 'tablero_pais:peru' }, adm);
  d13 = await cfg.leer();
  assert.deepStrictEqual(d13.venta.tableros_off, [], 'quita solo ese pais'); assert.strictEqual(d13.venta.un_producto, true); assert.strictEqual(d13.publica.texto, 'MI RESPUESTA PUBLICA');
  console.log('simulacion OK');
})().catch((e) => { console.error(e); process.exit(1); });
