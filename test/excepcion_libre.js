// Excepcion libre: "cuando el cliente de un pais diga X (o cualquier cosa) responde Y".
const assert = require('assert');
delete process.env.SUPABASE_URL; delete process.env.UPSTASH_REDIS_REST_URL;
const flujos = require('../lib/flujos');
const fp = require('../lib/flujopais');
(async () => {
  let r = await fp.agregarExcepcion({ pais: 'guatemala', palabras: 'ubicacion, donde estan', respuesta: 'Estamos en Guatemala 📍\n---\nEnvío gratis' }, 't');
  assert(r.nuevo && !r.cualquiera && r.carpeta === 'Guatemala', 'va a la carpeta del pais: ' + r.carpeta);
  const v0 = await flujos.leerTodo(); assert(v0.carpetas.some((c) => c.id === 'pais-guatemala' && c.color && c.icono) && v0.flujos.find((x) => x.id === r.flujo).carpeta === 'pais-guatemala', 'una sola carpeta por pais, con color e icono');
  const nodo2 = v0.flujos.find((x) => x.id === r.flujo).nodos.find((n) => n.id === 'n2');
  assert(nodo2.tipo === 'ia' && /Estamos en Guatemala/.test(nodo2.instrucciones), 'la excepcion se guarda como Agente de IA, no como Mensaje');
  let f = await flujos.buscar('donde estan ustedes', 'mensajes', 'guatemala', 'U1');
  assert(f && f.id === r.flujo, 'con palabras clave');
  assert(!(await flujos.buscar('donde estan', 'mensajes', 'peru', 'U1')), 'otro pais no');
  // cualquier mensaje: solo si nada mas coincide y una sola vez por cliente
  const c = await fp.agregarExcepcion({ pais: 'guatemala', palabras: '', respuesta: 'Gracias por escribirnos, en un momento te atendemos' }, 't');
  assert(c.cualquiera);
  const g1 = await flujos.buscar('Soy de guatemala amigo', 'mensajes', 'guatemala', 'U2');
  assert(g1 && g1.id === c.flujo, 'cualquier mensaje');
  assert(!(await flujos.buscar('otra cosa', 'mensajes', 'guatemala', 'U2')), 'solo la primera vez de cada cliente');
  assert((await flujos.buscar('hola', 'mensajes', 'guatemala', 'U3')).id === c.flujo, 'otro cliente si');
  assert((await flujos.buscar('ubicacion', 'mensajes', 'guatemala', 'U4')).id === r.flujo, 'las palabras ganan al cualquier mensaje');
  assert(!(await flujos.buscar('hola', 'mensajes', 'guatemala', 'U5')) === false);
  assert(!(await flujos.buscar('hola', 'comentarios', 'guatemala', 'U6')), 'no aplica a comentarios');
  // actualizar la misma excepcion no duplica
  const r2 = await fp.agregarExcepcion({ pais: 'guatemala', palabras: 'donde estan, ubicacion', respuesta: 'Nueva' }, 't');
  assert.strictEqual(r2.flujo, r.flujo); assert(!r2.nuevo);
  await assert.rejects(fp.agregarExcepcion({ pais: 'guatemala', palabras: 'x', respuesta: '' }, 't'), /responda/);
  // paises que agrega el dueno: tienen nombre, bandera, carpeta y flujos propios
  const extra = require('../lib/paisesextra'), ubic = require('../lib/ubicacion');
  assert(ubic.infoPais('cuba').nombre === 'Cuba' && ubic.infoPais('nicaragua').nombre === 'Nicaragua', 'Cuba y Nicaragua ya vienen');
  const n = await extra.agregar({ nombre: 'Chipre', bandera: '🇨🇾' }, 't');
  assert.strictEqual(n.id, 'chipre'); assert.strictEqual(ubic.infoPais('chipre').bandera, '🇨🇾');
  await assert.rejects(extra.agregar({ nombre: 'Chipre' }, 't'), /ya está/);
  ubic.setCustom([]); await new Promise((r) => setTimeout(r, 3100)); await extra.cargar(); assert.strictEqual(ubic.infoPais('chipre').nombre, 'Chipre', 'se recuerda al recargar');
  const x = await fp.agregarExcepcion({ pais: 'chipre', palabras: 'hola', respuesta: 'Ola' }, 't');
  assert.strictEqual(x.carpeta, 'Chipre');
  console.log('excepcion_libre OK');
})().catch((e) => { console.error(e); process.exit(1); });
