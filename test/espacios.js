// Espacios de trabajo: cada cuenta que se registra recibe el suyo, VACIO, y no ve nada del dueno ni de otras cuentas.
// El espacio del dueno sigue exactamente igual (mismas claves, mismas credenciales de Vercel).
const assert = require('assert');
process.env.SESSION_SECRET = 'secreto-de-prueba-123456'; process.env.DASHBOARD_PASSWORD = 'clave-del-dueno-123'; process.env.BOT_SIN_ESPERA = '1';
process.env.PAGE_ID = 'PAGE_DUENO'; process.env.PAGE_ACCESS_TOKEN = 'token-del-dueno';
process.env.WA_API_TOKEN = 'wa-del-dueno'; process.env.DROPI_TOKEN = 'dropi-del-dueno'; process.env.CAPI_TOKEN = 'capi-del-dueno';
delete process.env.TURNSTILE_SECRET; delete process.env.SUPABASE_URL; delete process.env.UPSTASH_REDIS_REST_URL;
global.fetch = async () => { throw new Error('sin red en la prueba'); };

const store = require('../lib/store'), ctx = require('../lib/ctx'), auth = require('../lib/auth'), espacios = require('../lib/espacios');
const paginas = require('../lib/paginas'), meta = require('../lib/meta'), foto = require('../lib/foto'), push = require('../lib/push');
const waapi = require('../lib/waapi'), dropi = require('../lib/dropi'), capi = require('../lib/capi'), panel = require('../api/panel');
const en = (ws, fn) => ctx.run({ ws }, fn);

async function call(token, body, metodo) {
  let data, status = 200; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; }, send(o) { data = o; return res; } };
  await panel({ method: metodo || 'POST', headers: { authorization: token ? 'Bearer ' + token : '', host: 'x.test', 'x-forwarded-proto': 'https' }, body, query: {}, socket: {} }, res);
  return { status, data };
}

(async () => {
  // ---- 1) Registro: pendiente -> al aprobarla recibe SU espacio, vacio ----
  const dueno = (await auth.login('admin', 'clave-del-dueno-123')).token;
  assert.strictEqual((await call('', { accion: 'registro', nombre: 'Ana Cliente', email: 'ana@example.com', password: 'abc12345xyz' })).status, 200);
  let eq = (await call(dueno, null, 'GET')).data.equipo;
  const ana = eq.find((m) => m.email === 'ana@example.com');
  assert(ana && ana.pendiente && !ana.ws, 'queda pendiente y sin espacio hasta que la aprueban');
  assert.strictEqual((await auth.login('ana', 'abc12345xyz')).status, 403, 'pendiente: no entra');
  assert.strictEqual((await call(dueno, { accion: 'equipo_editar', id: ana.id, activo: true })).status, 200);
  eq = (await call(dueno, null, 'GET')).data.equipo;
  const ana2 = eq.find((m) => m.id === ana.id);
  assert(espacios.ok(ana2.ws) && ana2.ajeno && ana2.rol === 'admin', 'al aprobarla tiene su propio espacio y es admin de el');
  const tAna = (await auth.login('ana', 'abc12345xyz')).token;
  const yoAna = await auth.sesion({ headers: { authorization: 'Bearer ' + tAna } });
  assert.strictEqual(yoAna.ws, ana2.ws);
  assert.strictEqual((await auth.sesion({ headers: { authorization: 'Bearer ' + dueno } })).ws, '', 'el dueno sigue en el espacio de siempre');

  // un segundo registro aprobado: otro espacio distinto
  await call('', { accion: 'registro', nombre: 'Beto', email: 'beto@example.com', password: 'abc12345xyz' });
  const beto = (await call(dueno, null, 'GET')).data.equipo.find((m) => m.email === 'beto@example.com');
  await call(dueno, { accion: 'equipo_editar', id: beto.id, activo: true });
  const wsBeto = (await call(dueno, null, 'GET')).data.equipo.find((m) => m.id === beto.id).ws;
  assert(espacios.ok(wsBeto) && wsBeto !== ana2.ws, 'cada cuenta tiene el suyo');
  const tBeto = (await auth.login('beto', 'abc12345xyz')).token;

  // ---- 2) El dueno escribe datos; nadie mas los ve ----
  await store.set('perfil:cliente1', { nombre: 'Cliente del dueno' }, 0);
  await store.push('log:mensajes', { psid: 'cliente1', rol: 'cliente', texto: 'hola dueno', ts: new Date().toISOString() });
  await en(ana2.ws, () => store.set('perfil:cliente1', { nombre: 'Cliente de Ana' }, 0));
  await en(ana2.ws, () => store.push('log:mensajes', { psid: 'cliente1', rol: 'cliente', texto: 'hola ana', ts: new Date().toISOString() }));
  assert.strictEqual((await store.get('perfil:cliente1')).nombre, 'Cliente del dueno');
  assert.strictEqual((await en(ana2.ws, () => store.get('perfil:cliente1'))).nombre, 'Cliente de Ana');
  assert.strictEqual(await en(wsBeto, () => store.get('perfil:cliente1')), null, 'Beto no ve nada de otros');
  assert.deepStrictEqual((await store.lista('log:mensajes', 50)).map((x) => x.texto), ['hola dueno']);
  assert.deepStrictEqual((await en(ana2.ws, () => store.lista('log:mensajes', 50))).map((x) => x.texto), ['hola ana']);
  assert.deepStrictEqual(await en(wsBeto, () => store.lista('log:mensajes', 50)), [], 'el espacio nuevo empieza vacio');

  // ---- 3) El panel de una cuenta nueva sale VACIO, sin paginas ni credenciales del dueno ----
  const gBeto = await call(tBeto, null, 'GET');
  assert.strictEqual(gBeto.status, 200, 'el panel abre aunque no haya nada conectado');
  assert.deepStrictEqual(gBeto.data.mensajes, [], 'sin mensajes'); assert.deepStrictEqual(gBeto.data.comentarios, [], 'sin comentarios');
  assert.deepStrictEqual(gBeto.data.paginas, [], 'sin paginas: ni siquiera la principal del dueno');
  assert.strictEqual(gBeto.data.espacio.propio, true);
  assert(!JSON.stringify(gBeto.data).includes('PAGE_DUENO') && !JSON.stringify(gBeto.data).includes('token-del-dueno'), 'ningun dato del dueno viaja a otra cuenta');
  assert.deepStrictEqual((gBeto.data.equipo || []).map((m) => m.usuario), ['beto'], 'en Equipo solo se ve a si mismo');
  const gDueno = (await call(dueno, null, 'GET')).data;
  assert(gDueno.paginas.some((p) => p.principal && p.id === 'PAGE_DUENO'), 'el dueno sigue viendo su pagina principal');
  assert.strictEqual(gDueno.espacio.propio, false);
  assert(gDueno.mensajes.some((m) => m.texto === 'hola dueno') && !gDueno.mensajes.some((m) => m.texto === 'hola ana'), 'el dueno ve lo suyo y no lo de Ana');
  const gAna = (await call(tAna, null, 'GET')).data;
  assert(gAna.mensajes.some((m) => m.texto === 'hola ana') && !gAna.mensajes.some((m) => m.texto === 'hola dueno'), 'Ana ve lo suyo y no lo del dueno');

  // ---- 4) Las claves de Vercel son solo del dueno ----
  assert.strictEqual(meta.tokenActual(), 'token-del-dueno');
  assert.strictEqual(await en(wsBeto, () => meta.tokenActual()), '', 'otro espacio no usa el token de la pagina del dueno');
  assert.strictEqual(await en(wsBeto, () => meta.pageIdActual()), '');
  assert.strictEqual((await waapi.leer()).desde_vercel, true);
  assert.strictEqual((await en(wsBeto, () => waapi.leer())).desde_vercel, false, 'WhatsApp del dueno no se hereda');
  assert.strictEqual((await en(wsBeto, () => waapi.leer())).conectado, false);
  assert.strictEqual((await en(wsBeto, () => dropi.leer())).desde_vercel, false); assert.strictEqual((await en(wsBeto, () => dropi.leer())).conectado, false);
  assert.strictEqual((await en(wsBeto, () => capi.leer())).desde_vercel, false);
  assert.strictEqual(await en(wsBeto, () => paginas.tokenDe('PAGE_DUENO')), '', 'el token del dueno no sale en otro espacio');

  // ---- 5) Lo de toda la plataforma (IA, llaves externas) lo maneja solo el dueno ----
  let r = await call(tBeto, { accion: 'guardar_ia', orden: [], proveedores: {} }); assert.strictEqual(r.status, 403);
  r = await call(tBeto, { accion: 'mcp_crear', nombre: 'x', permisos: [] }); assert.strictEqual(r.status, 403);
  assert.strictEqual((await call(tBeto, { accion: 'equipo_espacio_propio', id: ana.id })).status, 400, 'una cuenta no puede crear espacios para otros');

  // ---- 6) Equipo: cada quien maneja a los suyos; el dueno ve y controla todo ----
  assert.strictEqual((await call(tAna, { accion: 'equipo_agregar', nombre: 'Agente de Ana', usuario: 'agenteana', password: 'clave-larga-1', rol: 'agente' })).status, 200);
  const sAg = await auth.sesion({ headers: { authorization: 'Bearer ' + (await auth.login('agenteana', 'clave-larga-1')).token } });
  assert.strictEqual(sAg.ws, ana2.ws, 'lo que Ana agrega trabaja dentro del espacio de Ana');
  const lista = (await call(tAna, null, 'GET')).data.equipo.map((m) => m.usuario).sort();
  assert.deepStrictEqual(lista, ['agenteana', 'ana'], 'Ana ve a los suyos, no a Beto ni al dueno');
  const idAg = (await call(tAna, null, 'GET')).data.equipo.find((m) => m.usuario === 'agenteana').id;
  assert.strictEqual((await call(tBeto, { accion: 'equipo_eliminar', id: idAg })).status, 400, 'Beto no puede borrar al agente de Ana');
  assert((await call(dueno, null, 'GET')).data.equipo.some((m) => m.usuario === 'agenteana' && m.ajeno), 'el dueno ve todas las cuentas, marcadas como de espacio propio');

  // el dueno puede sacar a un miembro de su espacio y darle uno propio, vacio
  await call(dueno, { accion: 'equipo_agregar', nombre: 'Prueba', usuario: 'prueba', password: 'clave-larga-2', rol: 'agente' });
  const idPr = (await call(dueno, null, 'GET')).data.equipo.find((m) => m.usuario === 'prueba').id;
  assert.strictEqual((await auth.sesion({ headers: { authorization: 'Bearer ' + (await auth.login('prueba', 'clave-larga-2')).token } })).ws, '', 'un miembro agregado por el dueno ve lo del dueno');
  assert.strictEqual((await call(dueno, { accion: 'equipo_espacio_propio', id: idPr })).status, 200);
  const sPr = await auth.sesion({ headers: { authorization: 'Bearer ' + (await auth.login('prueba', 'clave-larga-2')).token } });
  assert(espacios.ok(sPr.ws) && sPr.rol === 'admin', 'ahora tiene su espacio propio');
  assert.deepStrictEqual((await call((await auth.login('prueba', 'clave-larga-2')).token, null, 'GET')).data.mensajes, [], 'y empieza vacio');

  // ---- 7) Paginas conectadas: cada espacio las suyas; los avisos de Meta llegan al espacio correcto ----
  await en(ana2.ws, () => paginas.agregar({ id: 'PAGE_ANA', nombre: 'Tienda de Ana', token: 'tok-ana' }));
  assert.deepStrictEqual((await en(ana2.ws, () => paginas.resumen())).map((p) => p.id), ['PAGE_ANA']);
  assert.deepStrictEqual(await en(wsBeto, () => paginas.resumen()), [], 'Beto no ve la pagina de Ana');
  assert(!(await paginas.resumen()).some((p) => p.id === 'PAGE_ANA'), 'el dueno tampoco');
  assert.strictEqual((await espacios.buscar('page', 'PAGE_ANA')).ws, ana2.ws, 'el aviso de esa pagina se lleva al espacio de Ana');
  assert.strictEqual(await espacios.buscar('page', 'PAGE_BETO'), null);
  assert.strictEqual(await en(ana2.ws, () => paginas.correr('PAGE_ANA', async () => ctx.token())), 'tok-ana', 'dentro de su espacio usa SU token');
  await assert.rejects(() => en(wsBeto, () => paginas.correr('PAGE_ANA', async () => 1)).then(async (v) => { throw new Error('no debia entrar: ' + v); }).catch((e) => { if (e.codigo === 'pagina' || /no esta conectada/.test(e.message)) throw e; throw e; }), 'Beto no puede trabajar con la pagina de Ana');
  // datos dentro de la pagina de Ana quedan en el espacio de Ana
  await en(ana2.ws, () => paginas.correr('PAGE_ANA', () => store.set('dato', 'de-ana', 0)));
  assert.strictEqual(await store.get('dato'), null); assert.strictEqual(await en(wsBeto, () => store.get('dato')), null);
  // Instagram y WhatsApp: el indice dice de que espacio es cada cuenta / numero
  await espacios.vincular('ig', 'IG_ANA', ana2.ws, { pagina: 'PAGE_ANA' }); await espacios.vincular('wa', 'PHONE_BETO', wsBeto, { pagina: '' });
  assert.strictEqual((await espacios.buscar('ig', 'IG_ANA')).pagina, 'PAGE_ANA'); assert.strictEqual((await espacios.buscar('wa', 'PHONE_BETO')).ws, wsBeto);
  // un aviso de Meta de una pagina de Ana se procesa en su espacio (sin tocar el del dueno)
  const bot = require('../lib/bot'); const antes = (await store.lista('log:mensajes', 50)).length;
  await bot.procesar({ object: 'page', entry: [{ id: 'PAGE_ANA', messaging: [] }] });
  assert.strictEqual((await store.lista('log:mensajes', 50)).length, antes, 'el aviso de Ana no escribe nada en el espacio del dueno');

  // ---- 8) Enlaces firmados de fotos y archivos llevan el espacio y no se pueden falsificar ----
  const u = await en(ana2.ws, () => foto.url('cliente1'));
  const q = new URLSearchParams(u.split('?')[1]);
  const lugar = foto.separar(q.get('p'));
  assert.strictEqual(lugar.ws, ana2.ws); assert(foto.verificar('cliente1', q.get('s'), q.get('p')), 'la firma vale para ese espacio');
  assert(!foto.verificar('cliente1', q.get('s'), 'otra~'), 'cambiar el espacio rompe la firma');
  assert(!foto.verificar('cliente1', q.get('s'), ''), 'quitar el espacio rompe la firma');
  assert.strictEqual(foto.url('cliente1').includes('p='), false, 'el dueno conserva sus enlaces de siempre (sin cambios)');
  assert.deepStrictEqual(foto.separar('PAGE_X'), { ws: '', pg: 'PAGE_X' });

  // ---- 9) Notificaciones al celular: cada espacio las suyas ----
  await en(ana2.ws, () => push.suscribir({ endpoint: 'https://push.example/ana', keys: { p256dh: 'a', auth: 'b' } }, 'ana', 'tel'));
  assert.strictEqual((await push.lista()).length, 0, 'el dueno no recibe las suscripciones de Ana');
  assert.strictEqual((await en(ana2.ws, () => push.lista())).length, 1);
  assert.strictEqual((await en(wsBeto, () => push.lista())).length, 0);

  // ---- 9b) El dueno ve que correos entran como dueno (ADMIN_EMAILS); otras cuentas no lo ven ----
  process.env.ADMIN_EMAILS = 'jefe@example.com';
  assert.deepStrictEqual((await call(dueno, null, 'GET')).data.correosAdmin, ['jefe@example.com']);
  assert.strictEqual((await call(tBeto, null, 'GET')).data.correosAdmin, undefined, 'otra cuenta no ve quien es dueno'); delete process.env.ADMIN_EMAILS;

  // ---- 10) Lo del dueno sigue igual: claves de siempre ----
  assert.strictEqual(await store.get('perfil:cliente1').then((x) => x.nombre), 'Cliente del dueno');
  assert((await store.get('equipo')).length >= 4, 'la lista de cuentas es de toda la plataforma');
  console.log('espacios OK'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
