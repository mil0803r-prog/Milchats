// Agente de IA con salida: conversa hasta cumplir su tarea (validar la direccion) y SOLO entonces el flujo sigue.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
process.env.BOT_GUION = '1';
const store = require('../lib/store');
const meta = require('../lib/meta');
const flujos = require('../lib/flujos');
const exec = require('../lib/flujoexec');

const enviados = [];
meta.enviarMensaje = async (id, t) => { enviados.push(t); return {}; };
meta.perfil = async () => ({ nombre: 'Ana Perez', foto: '' });
let respuestasIA = [];           // lo que "contesta" la IA, en orden
let llamadasIA = 0, ultimoSistema = '', ultimoUsuario = '';
global.fetch = async (u, o) => {
  llamadasIA++;
  try { const b = JSON.parse(o.body); ultimoSistema = (b.messages[0] || {}).content || ''; ultimoUsuario = (b.messages[b.messages.length - 1] || {}).content || ''; } catch { /* no es la IA */ }
  const c = respuestasIA.shift() || '{"listo":false,"accion":"responder","mensaje":"?"}';
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: c } }], usage: {} }), text: async () => c };
};
const bot = require('../lib/bot');
const msg = (id, mid, t) => ({ object: 'page', entry: [{ messaging: [{ sender: { id }, recipient: { id: 'PAGE' }, message: { mid, text: t } }] }] });

(async () => {
  // Flujo: Inicio (palabra) -> Agente (valida direccion) -> Mensaje final
  const F = { carpetas: [], flujos: [{ id: 'val', nombre: 'Validar y seguir', activo: true, carpeta: '', nodos: [
    { id: 'n1', tipo: 'inicio', x: 0, y: 0, modo: 'palabra', palabras: ['comprar'], canal: 'mensajes' },
    { id: 'n2', tipo: 'ia', x: 300, y: 0, instrucciones: 'Valida la ciudad, el departamento y la direccion del cliente' },
    { id: 'n3', tipo: 'mensaje', x: 600, y: 0, texto: '¡Listo {nombre}! Ya tengo tu direccion 🎉' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }, { de: 'n2', puerto: '', a: 'n3' }] }] };
  const g = await flujos.guardarSeguro(F, 'test');
  assert.equal(g.apagados.length, 0, 'un agente unido a un mensaje es un flujo valido');
  assert.equal((await flujos.listar())[0].enlaces.length, 2, 'la union del agente se conserva al guardar');

  // 1) el cliente dice "comprar": el agente pregunta lo que falta y el flujo NO sigue todavia
  respuestasIA = [JSON.stringify({ listo: false, accion: 'responder', mensaje: '¿En qué ciudad y departamento estás?', ubicacion: null })];
  await bot.procesar(msg('C1', 'm1', 'quiero comprar'));
  assert.deepEqual(enviados, ['¿En qué ciudad y departamento estás?']);
  assert(await store.get('fa:C1'), 'queda esperando al cliente');
  assert(/Valida la ciudad/.test(ultimoSistema), 'el agente recibe sus instrucciones');

  // 2) responde incompleto: el agente sigue pidiendo (una cosa a la vez); aun no pasa al mensaje final
  enviados.length = 0;
  respuestasIA = [JSON.stringify({ listo: false, accion: 'responder', mensaje: 'Gracias 😊 ¿Y la dirección exacta?', ubicacion: { pais: 'Colombia', ciudad: 'Bogotá', departamento: 'Cundinamarca' } })];
  await bot.procesar(msg('C1', 'm2', 'Bogotá, Cundinamarca'));
  assert.deepEqual(enviados, ['Gracias 😊 ¿Y la dirección exacta?']);
  assert(await store.get('fa:C1'));
  const u = await store.get('ubic:C1');
  assert(u && u.ciudad === 'Bogotá' && /colombia/i.test(u.nombre || u.pais), 'se guarda de donde es (el tablero por pais lo usa)');

  // 3) completa: el agente dice listo y el flujo SIGUE con el mensaje final
  enviados.length = 0;
  respuestasIA = [JSON.stringify({ listo: true, accion: 'responder', mensaje: 'Perfecto, dirección validada ✅', ubicacion: null })];
  await bot.procesar(msg('C1', 'm3', 'Calle 10 # 5-20, barrio Centro'));
  assert.deepEqual(enviados, ['Perfecto, dirección validada ✅', '¡Listo Ana! Ya tengo tu direccion 🎉']);
  assert(!(await store.get('fa:C1')), 'ya no espera');

  // 4) sin salida: se comporta como antes (termina y la IA sigue)
  const F2 = { carpetas: [], flujos: [{ id: 'fin', nombre: 'Sin salida', activo: true, carpeta: '', nodos: [
    { id: 'n1', tipo: 'inicio', x: 0, y: 0, modo: 'palabra', palabras: ['asesor'], canal: 'mensajes' },
    { id: 'n2', tipo: 'ia', x: 300, y: 0, instrucciones: 'Atiende con calma' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] }] };
  await flujos.guardarSeguro(F2, 'test');
  enviados.length = 0; const antes = llamadasIA;
  await bot.procesar(msg('C2', 'n1', 'quiero un asesor'));
  assert(!(await store.get('fa:C2')), 'sin salida no queda esperando');
  assert.equal(await store.get('fia:C2'), 'Atiende con calma', 'sin salida: las instrucciones quedan para la IA de siempre');

  // 5) pide una persona: se pasa a humano y el flujo NO sigue
  await flujos.guardarSeguro(F, 'test');
  enviados.length = 0;
  respuestasIA = [JSON.stringify({ listo: false, accion: 'humano', mensaje: 'Te paso con una asesora 🙌', motivo: 'pidio una persona' })];
  await bot.procesar(msg('C3', 'p1', 'quiero comprar pero hablar con alguien'));
  assert.deepEqual(enviados, ['Te paso con una asesora 🙌']);
  assert(await store.get('humano:C3'), 'chat pasado a una persona');
  assert(!(await store.get('fa:C3')) );

  // 6) tope de vueltas: si no logra completar en 6 mensajes, pasa a una persona (no se queda en bucle)
  enviados.length = 0;
  await store.borrar('humano:C4');
  respuestasIA = Array.from({ length: 12 }, () => JSON.stringify({ listo: false, accion: 'responder', mensaje: 'Sigo sin entender 🤔' }));
  await bot.procesar(msg('C4', 'q0', 'quiero comprar'));
  for (let i = 1; i <= 8 && !(await store.get('humano:C4')); i++) await bot.procesar(msg('C4', 'q' + i, 'no se ' + i));
  assert(await store.get('humano:C4'), 'tras muchas vueltas sin lograrlo, pasa a una persona');
  assert(enviados.length <= exec.MAX_VUELTAS_AGENTE + 2, 'no se queda mandando mensajes sin fin');

  // 8) un enlace del Agente de vuelta al Inicio se guarda y NO da vueltas sin fin
  const FB = JSON.parse(JSON.stringify(F));
  const fb = FB.flujos[0] || FB;
  const lista = Array.isArray(FB.flujos) ? FB.flujos : [FB];
  const flu = lista[0];
  const nIa = flu.nodos.find((x) => x.tipo === 'ia');
  const nIni = flu.nodos.find((x) => x.tipo === 'inicio');
  if (nIa && nIni) {
    flu.enlaces = flu.enlaces.filter((e) => !(e.de === nIa.id));
    flu.enlaces.push({ de: nIa.id, puerto: '', a: nIni.id });
    const r8 = await flujos.guardarSeguro(FB, 'test');
    assert(!r8.error, 'un enlace hacia el Inicio es valido');
    enviados.length = 0;
    respuestasIA = Array.from({ length: 12 }, () => JSON.stringify({ listo: true, accion: 'responder', mensaje: 'Direccion validada ✅' }));
    await bot.procesar(msg('C8', 'w1', 'quiero comprar'));
    assert(enviados.length <= 3, 'volver al Inicio no repite pasos sin fin (' + enviados.length + ' mensajes)');
  }

  // 7) si la IA falla: pasa a una persona, no deja al cliente colgado en silencio absoluto ni rompe el bot
  global.fetch = async () => { throw new Error('sin red'); };
  await bot.procesar(msg('C5', 'z1', 'quiero comprar'));
  assert(await store.get('humano:C5'), 'una falla de la IA pasa el chat a una persona');
  assert(!(await store.get('fa:C5')));

  console.log('OK: agente de flujo con salida');
})().catch((e) => { console.error(e); process.exit(1); });
