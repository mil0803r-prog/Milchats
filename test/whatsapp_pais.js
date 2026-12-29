// Mensaje con boton de WhatsApp por pais: se guarda en su carpeta, el enlace se arma solo con digitos y solo sale si hay numero.
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'secreto-de-prueba-123456';
const assert = require('assert');
const flujopais = require('../lib/flujopais');
const flujos = require('../lib/flujos');
const flujoexec = require('../lib/flujoexec');
(async () => {
  await assert.rejects(flujopais.guardarWhatsapp({ pais: 'colombia', activo: true, numero: '123' }), /número de WhatsApp/);
  const r = await flujopais.guardarWhatsapp({ pais: 'colombia', activo: true, numero: '+57 300-123 4567', boton: 'Escribirnos por WhatsApp ahora mismo', texto: '¡Perfecto {nombre}! Si prefieres, escríbenos 👇', texto_wa: 'Hola, vengo de Messenger' }, 'prueba');
  assert.strictEqual(r.flujo, 'wa-colombia'); assert.strictEqual(r.carpeta, 'Colombia', 'cae en la carpeta del pais');
  const w = (await flujopais.leerWhatsapp()).colombia;
  assert(w && w.activo && w.numero === '573001234567' && w.boton.length <= 20 && w.texto_wa === 'Hola, vengo de Messenger', 'se guarda limpio');
  assert((await flujos.leerTodo()).carpetas.some((c) => c.id === 'pais-colombia' && c.color && c.icono), 'queda en su carpeta, con color e icono');

  const f = await flujos.porId('wa-colombia'); assert(f, 'flujo activo');
  const dicho = [];
  await flujoexec.correr(f, { enviar: async (t) => dicho.push(['txt', t]), boton: async (t, b, u) => dicho.push(['boton', t, b, u]) }, 'P1', { nombre: 'Ana Torres' });
  assert.strictEqual(dicho.length, 1); assert.strictEqual(dicho[0][0], 'boton');
  assert(dicho[0][1].startsWith('¡Perfecto Ana!'), 'rellena el nombre');
  assert.strictEqual(dicho[0][3], 'https://wa.me/573001234567?text=Hola%2C%20vengo%20de%20Messenger', 'enlace solo con digitos y texto codificado');
  // sin io.boton: el enlace va en el texto
  const t2 = []; await flujoexec.correr(f, { enviar: async (t) => t2.push(t) }, 'P1', {});
  assert(t2.length === 1 && /https:\/\/wa\.me\/573001234567/.test(t2[0]));

  // apagado o sin numero: no hay flujo activo / no envia
  await flujopais.guardarWhatsapp({ pais: 'colombia', activo: false, numero: '573001234567', texto: 'x' }, 'prueba');
  assert.strictEqual(await flujos.porId('wa-colombia'), null, 'apagado: no corre');
  await flujopais.guardarWhatsapp({ pais: 'ecuador', activo: false, numero: '', texto: 'x' }, 'prueba');
  const g = await flujos.leerTodo(); const e = g.flujos.find((x) => x.id === 'wa-ecuador');
  const sal = []; await flujoexec.correr(e, { enviar: async (t) => sal.push(t), boton: async () => sal.push('b') }, 'P2', {});
  assert.strictEqual(sal.length, 0, 'sin numero no se manda nada');
  // un mensaje al cliente nunca es una instruccion para la IA
  const ins = require('../lib/instruccion');
  assert(ins.parece('Objetivo: Responder al cliente y mostrarle los diseños disponibles para Colombia.\n- Si el bot reconoce...'));
  assert(ins.parece('  **Instrucciones:** pregunta una sola cosa'));
  assert(!ins.parece('Perfecto, nuestro objetivo es que llegue rápido: enviamos a todo Colombia'));
  assert(!ins.parece('¡Hola Ana! Hacemos envíos a todo Colombia con pago contraentrega.'));
  assert.strictEqual(ins.parece(''), false);
  assert((await flujopais.leerWhatsapp()).colombia.boton.length <= 20, 'titulo del boton dentro del tope de Meta');
  console.log('whatsapp_pais OK');
})().catch((e) => { console.error(e); process.exit(1); });
