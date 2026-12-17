// Excepcion libre: "cuando el cliente de un pais diga X (o cualquier cosa) responde Y".
const assert = require('assert');
delete process.env.SUPABASE_URL; delete process.env.UPSTASH_REDIS_REST_URL;
const flujos = require('../lib/flujos');
const fp = require('../lib/flujopais');
(async () => {
  let r = await fp.agregarExcepcion({ pais: 'guatemala', palabras: 'ubicacion, donde estan', respuesta: 'Estamos en Guatemala 📍\n---\nEnvío gratis' }, 't');
  assert(r.nuevo && !r.cualquiera && /Libre/.test(r.carpeta) && /Guatemala/.test(r.carpeta), 'carpeta propia: ' + r.carpeta);
  const v0 = await flujos.leerTodo(); assert(v0.carpetas.some((c) => c.id === 'libre-guatemala') && v0.flujos.find((x) => x.id === r.flujo).carpeta === 'libre-guatemala');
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
  console.log('excepcion_libre OK');
})().catch((e) => { console.error(e); process.exit(1); });
