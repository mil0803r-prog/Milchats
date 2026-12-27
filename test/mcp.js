const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
process.env.OPENAI_API_KEY = 'sk-test';
let cuerpoIA = '';
global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: cuerpoIA } }], usage: {} }), text: async () => cuerpoIA });
const store = require('../lib/store');
const keys = require('../lib/apikeys');
const flujos = require('../lib/flujos');
const productos = require('../lib/productos');
const panel = require('../api/panel');
const mcp = require('../api/mcp');

async function http(handler, method, body, headers = {}) {
  let status = 200, data;
  const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await handler({ method, headers, body }, res); return { status, data };
}
const P = (body, token) => http(panel, 'POST', body, token ? { authorization: 'Bearer ' + token } : {});
const rpc = (llave, method, params, id = 1) => http(mcp, 'POST', { jsonrpc: '2.0', id, method, params }, { authorization: 'Bearer ' + llave, 'x-forwarded-for': '1.1.1.1' });
const llamar = async (llave, name, args) => (await rpc(llave, 'tools/call', { name, arguments: args || {} })).data.result;

(async () => {
  const adm = (await P({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  await P({ accion: 'equipo_agregar', nombre: 'Ana', usuario: 'ana', password: 'secreta123', rol: 'agente' }, adm);
  const ag = (await P({ accion: 'login', usuario: 'ana', password: 'secreta123' })).data.token;

  // seeds
  await flujos.guardar({ carpetas: [], flujos: [{ id: 'f1', nombre: 'Precio', activo: true, carpeta: '', nodos: [{ id: 'n1', tipo: 'inicio', x: 0, y: 0, modo: 'palabra', palabras: ['precio'], canal: 'mensajes' }, { id: 'n2', tipo: 'mensaje', x: 0, y: 0, texto: 'Hola' }], enlaces: [{ de: 'n1', a: 'n2' }] }] }, 'test');
  await productos.guardar({ items: [{ nombre: 'Set Corazon', prompt: 'prompt viejo' }] }, 'test');
  const pid = (await productos.leer()).items[0].id;
  await store.push('log:comentarios', { comment_id: 'c1', autor: 'Luis Gomez', autor_id: 'U1', texto: 'precio?', ts: new Date().toISOString(), accion: 'responder' });
  await store.push('log:pedidos', { nombre: 'Ana Torres', telefono: '+51 999', pais: 'Perú', ciudad: 'Lima', direccion: 'Av 1', producto: 'Set', cantidad: 2, total: 'S/ 229', ts: new Date().toISOString() });

  // ---- crear llaves: solo admin, validaciones
  assert.equal((await P({ accion: 'mcp_crear', nombre: 'x', permisos: ['bot'] }, ag)).status, 403, 'un agente no crea llaves');
  assert.equal((await P({ accion: 'mcp_crear', nombre: '', permisos: ['bot'] }, adm)).status, 400);
  assert.equal((await P({ accion: 'mcp_crear', nombre: 'x', permisos: [] }, adm)).status, 400);
  assert.equal((await P({ accion: 'mcp_crear', nombre: 'x', permisos: ['inventado'] }, adm)).status, 400, 'permisos desconocidos no cuentan');
  assert.equal((await P({ accion: 'mcp_crear', nombre: 'x', permisos: ['bot'], dias: 999 }, adm)).status, 400);
  const L = (await P({ accion: 'mcp_crear', nombre: 'Solo lectura', permisos: ['leer_config', 'leer_comentarios', 'leer_pedidos'] }, adm)).data.llave;
  const C = (await P({ accion: 'mcp_crear', nombre: 'Configurador', permisos: ['leer_config', 'bot', 'flujos', 'producto'] }, adm)).data.llave;
  const D = (await P({ accion: 'mcp_crear', nombre: 'Con datos', permisos: ['leer_comentarios', 'leer_pedidos', 'datos_personales'] }, adm)).data.llave;
  assert(/^mc_[0-9a-f]{48}$/.test(L.llave), 'la llave se muestra al crearla');

  // el panel nunca vuelve a mostrar la llave ni su huella
  const g = (await http(panel, 'GET', undefined, { authorization: 'Bearer ' + adm })).data;
  assert.equal(g.mcp.llaves.length, 3);
  const crudo = JSON.stringify(g.mcp);
  assert(!crudo.includes(L.llave) && !crudo.includes('huella'), 'ni la llave ni la huella salen otra vez');
  assert(!('mcp' in (await http(panel, 'GET', undefined, { authorization: 'Bearer ' + ag })).data), 'el agente no ve las llaves');
  const guardado = JSON.stringify(await store.get('config:apikeys'));
  assert(!guardado.includes(L.llave), 'en la base solo queda la huella');

  // las llaves son de todo el panel: se ven igual desde cualquier pagina conectada
  const paginasLib = require('../lib/paginas');
  await paginasLib.agregar({ id: 'P2', nombre: 'Otra pagina', token: 't2', por: 'test' });
  assert.equal((await paginasLib.correr('P2', () => keys.listar())).length, 3, 'desde otra pagina se ven las mismas llaves');
  const gP2 = (await http(panel, 'GET', undefined, { authorization: 'Bearer ' + adm, 'x-pagina': 'P2' })).data;
  assert.equal(gP2.mcp.llaves.length, 3);
  const nuevaP2 = (await http(panel, 'POST', { accion: 'mcp_crear', nombre: 'Creada desde P2', permisos: ['leer_config'] }, { authorization: 'Bearer ' + adm, 'x-pagina': 'P2' })).data.llave;
  assert((await rpc(nuevaP2.llave, 'ping')).data.result, 'una llave creada desde otra pagina tambien entra al MCP');
  await P({ accion: 'mcp_revocar', id: nuevaP2.id }, adm);

  // ---- MCP: sin llave / llave mala
  assert.equal((await http(mcp, 'POST', { jsonrpc: '2.0', id: 1, method: 'ping' }, {})).status, 401);
  assert.equal((await rpc('mc_' + 'a'.repeat(48), 'ping')).status, 401);
  assert.equal((await http(mcp, 'GET', undefined, {})).status, 405);

  // ---- protocolo
  const ini = (await rpc(L.llave, 'initialize', { protocolVersion: '2025-03-26' })).data.result;
  assert.equal(ini.protocolVersion, '2025-03-26'); assert(ini.capabilities.tools);
  assert.equal((await http(mcp, 'POST', { jsonrpc: '2.0', method: 'notifications/initialized' }, { authorization: 'Bearer ' + L.llave })).status, 202);
  // cada llave ve solo las herramientas que le tocan
  const nombres = async (k) => (await rpc(k, 'tools/list')).data.result.tools.map((t) => t.name).sort();
  assert.deepEqual(await nombres(L.llave), ['asistente_producto_ver', 'asistente_ver', 'estado', 'listar_comentarios', 'listar_pedidos', 'papelera_ver', 'respuestas_ver', 'ver_carpetas', 'ver_flujo', 'ver_flujos', 'ver_productos']); // solo lectura: nada que escriba
  assert(!(await nombres(L.llave)).includes('bot_encender_apagar'));
  assert((await nombres(C.llave)).includes('flujo_activar'));

  // ---- permisos: lectura no puede cambiar nada, y queda anotado
  const neg = await llamar(L.llave, 'bot_encender_apagar', { activo: false });
  assert(neg.isError && /permiso/.test(neg.content[0].text));
  assert(!(await store.get('bot:apagado')), 'el bot NO se apago');

  // ---- cambios con permiso
  assert.equal(JSON.parse((await llamar(C.llave, 'bot_encender_apagar', { activo: false })).content[0].text).botActivo, false);
  assert(await store.get('bot:apagado')); 
  assert.equal(JSON.parse((await llamar(L.llave, 'estado')).content[0].text).botActivo, false);
  await llamar(C.llave, 'bot_encender_apagar', { activo: true });
  assert(!(await store.get('bot:apagado')));
  await llamar(C.llave, 'flujo_activar', { id: 'f1', activo: false });
  assert.equal((await flujos.listar())[0].activo, false);
  assert((await llamar(C.llave, 'flujo_activar', { id: 'nada', activo: true })).isError);
  assert((await llamar(C.llave, 'flujo_activar', { id: 'f1' })).isError, 'falta activo');
  await llamar(C.llave, 'producto_editar_prompt', { id: pid, prompt: 'prompt nuevo' });
  assert.equal((await productos.leer()).items[0].prompt, 'prompt nuevo');
  const largo = await llamar(C.llave, 'producto_editar_prompt', { id: pid, prompt: 'x'.repeat(12001) });
  assert(largo.isError && /12\.000|12,000|12000/.test(largo.content[0].text), 'respeta el tope de 12.000');
  assert.equal((await productos.leer()).items[0].prompt, 'prompt nuevo', 'no se piso con el texto largo');
  await llamar(C.llave, 'producto_activar', { id: pid, activo: false });
  assert.equal((await productos.leer()).items[0].activo, false);

  // ---- datos personales: solo con ese permiso
  const sin = JSON.parse((await llamar(L.llave, 'listar_comentarios')).content[0].text);
  assert.equal(sin.length, 1); assert(!('autor' in sin[0]), 'sin permiso no sale el nombre');
  const con = JSON.parse((await llamar(D.llave, 'listar_comentarios')).content[0].text);
  assert.equal(con[0].autor, 'Luis Gomez');
  const pSin = JSON.parse((await llamar(L.llave, 'listar_pedidos')).content[0].text)[0];
  assert(!pSin.nombre && !pSin.telefono && !pSin.direccion && pSin.producto === 'Set');
  const pCon = JSON.parse((await llamar(D.llave, 'listar_pedidos')).content[0].text)[0];
  assert.equal(pCon.telefono, '+51 999');

  // ---- registro: quedan anotados los cambios y los rechazos
  const reg = await keys.registro(100);
  assert(reg.some((r) => r.herramienta === 'bot_encender_apagar' && r.ok === false && r.nombre === 'Solo lectura'));
  assert(reg.some((r) => r.herramienta === 'bot_encender_apagar' && r.ok === true && r.nombre === 'Configurador'));

  // ---- crear flujos (permiso aparte)
  const F = (await P({ accion: 'mcp_crear', nombre: 'Creador de flujos', permisos: ['leer_config', 'flujos_crear', 'flujos'] }, adm)).data.llave;
  assert((await nombres(F.llave)).includes('flujo_crear') && (await nombres(F.llave)).includes('flujo_crear_con_ia'));
  assert(!(await nombres(C.llave)).includes('flujo_crear'), 'sin el permiso la herramienta ni aparece');
  const sinPerm = await llamar(C.llave, 'flujo_crear', { nombre: 'x', nodos: [], enlaces: [] });
  assert(sinPerm.isError && /permiso/.test(sinPerm.content[0].text), 'sin permiso no crea flujos');

  const antes = (await flujos.listar()).length;
  // sin x/y y con el Inicio llamado distinto de n1: se acomodan solos
  const nuevo = JSON.parse((await llamar(F.llave, 'flujo_crear', { nombre: 'Bienvenida Colombia', carpeta: 'Colombia',
    nodos: [{ id: 'a', tipo: 'inicio', modo: 'tablero', tablero: 'colombia', canal: 'mensajes' }, { id: 'b', tipo: 'mensaje', texto: 'Hola {nombre} 😊' },
            { id: 'c', tipo: 'pregunta', texto: '¿Cuántas unidades quieres?', variable: 'cantidad' }, { id: 'd', tipo: 'ia', instrucciones: 'Sigue con los datos del negocio' }],
    enlaces: [{ de: 'a', puerto: '', a: 'b' }, { de: 'b', puerto: '', a: 'c' }, { de: 'c', puerto: '', a: 'd' }] })).content[0].text);
  assert.equal(nuevo.activo, false); assert.equal(nuevo.pasos, 4); assert(/APAGADO/.test(nuevo.aviso));
  const fNuevo = (await flujos.listar()).find((f) => f.id === nuevo.id);
  assert.equal((await flujos.listar()).length, antes + 1);
  assert.equal(fNuevo.activo, false, 'un flujo creado por MCP nunca queda encendido');
  const xs = fNuevo.nodos.map((n) => n.x); assert(new Set(xs).size === 4 && xs[0] < xs[1] && xs[1] < xs[2], 'los pasos se acomodaron en columnas');
  const carp = (await flujos.leerTodo()).carpetas.find((c) => c.nombre === 'Colombia');
  assert(carp && fNuevo.carpeta === carp.id, 'la carpeta se creo y se uso');
  const otro = JSON.parse((await llamar(F.llave, 'flujo_crear', { nombre: 'Otro', carpeta: 'colombia', nodos: [{ id: 'n1', tipo: 'inicio', modo: 'palabra', palabras: ['hola'], canal: 'ambos' }], enlaces: [] })).content[0].text);
  assert.equal((await flujos.leerTodo()).carpetas.filter((c) => /colombia/i.test(c.nombre)).length, 1, 'no repite la carpeta aunque cambie la mayuscula');
  assert.equal((await flujos.listar()).find((f) => f.id === otro.id).carpeta, carp.id);

  // mal formados: no se guarda nada
  const n0 = (await flujos.listar()).length;
  assert((await llamar(F.llave, 'flujo_crear', { nombre: 'Sin inicio', nodos: [{ id: 'a', tipo: 'mensaje', texto: 'x' }], enlaces: [] })).isError);
  assert((await llamar(F.llave, 'flujo_crear', { nombre: 'Dos inicios', nodos: [{ id: 'a', tipo: 'inicio', modo: 'palabra', palabras: ['x'], canal: 'ambos' }, { id: 'b', tipo: 'inicio', modo: 'palabra', palabras: ['y'], canal: 'ambos' }], enlaces: [] })).isError);
  assert((await llamar(F.llave, 'flujo_crear', { nombre: 'Vacio', nodos: [], enlaces: [] })).isError);
  assert((await llamar(F.llave, 'flujo_crear', { nombre: 'Sin enlaces' , nodos: [{ id: 'a', tipo: 'inicio', modo: 'palabra', palabras: ['x'], canal: 'ambos' }] })).isError);
  assert.equal((await flujos.listar()).length, n0, 'lo mal formado no deja nada a medias');
  // ver_flujo trae el formato completo
  const ver = JSON.parse((await llamar(F.llave, 'ver_flujo', { id: nuevo.id })).content[0].text);
  assert.equal(ver.nodos.length, 4); assert(ver.enlaces.length === 3);
  assert((await llamar(F.llave, 'ver_flujo', { id: 'nada' })).isError);
  // y se puede encender despues con el otro permiso (valida que este completo)
  await llamar(F.llave, 'flujo_activar', { id: nuevo.id, activo: true });
  assert.equal((await flujos.listar()).find((f) => f.id === nuevo.id).activo, true);

  // con IA: queda apagado y en su carpeta
  cuerpoIA = JSON.stringify({ nombre: 'Precio por IA', nota: 'Pregunta la ciudad', nodos: [{ id: 'n1', tipo: 'inicio', modo: 'palabra', palabras: ['precio'], canal: 'mensajes' }, { id: 'n2', tipo: 'mensaje', texto: '¿Desde qué ciudad nos escribes?' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] });
  const ia = JSON.parse((await llamar(F.llave, 'flujo_crear_con_ia', { descripcion: 'Cuando pregunten precio, pregunta la ciudad', carpeta: 'Con IA' })).content[0].text);
  assert.equal(ia.activo, false); assert.equal(ia.nota, 'Pregunta la ciudad'); assert.equal(ia.pasos, 2);
  assert.equal((await flujos.listar()).find((f) => f.id === ia.id).activo, false);
  assert((await llamar(F.llave, 'flujo_crear_con_ia', { descripcion: 'corto' })).isError, 'descripcion muy corta');
  const regF = await keys.registro(100);
  assert(regF.some((r) => r.herramienta === 'flujo_crear' && r.ok && /Bienvenida Colombia/.test(r.detalle)), 'queda en el registro');

  // ---- revocar y vencer
  await P({ accion: 'mcp_revocar', id: g.mcp.llaves.find((x) => x.nombre === 'Solo lectura').id }, adm);
  assert.equal((await rpc(L.llave, 'ping')).status, 401, 'llave revocada');
  const items = (await store.get('config:apikeys')).items;
  items.find((k) => k.nombre === 'Con datos').vence = new Date(Date.now() - 1000).toISOString();
  await store.set('config:apikeys', { items }, 0);
  assert.equal((await rpc(D.llave, 'ping')).status, 401, 'llave vencida');
  assert.equal((await P({ accion: 'mcp_revocar', id: 'zzzz' }, adm)).status, 400);

  // ---- tope de llamadas por minuto y por intentos fallidos
  let tope = 0; for (let i = 0; i < 70; i++) { const r = await rpc(C.llave, 'ping'); if (r.status === 429) tope++; }
  assert(tope >= 9, 'mas de 60 llamadas por minuto se frenan');
  let bloq = 0; for (let i = 0; i < 14; i++) { const r = await http(mcp, 'POST', { jsonrpc: '2.0', id: 1, method: 'ping' }, { authorization: 'Bearer mc_' + 'b'.repeat(48), 'x-forwarded-for': '9.9.9.9' }); if (r.status === 429) bloq++; }
  assert(bloq >= 3, 'muchos intentos con llave falsa bloquean esa direccion');

  console.log('OK: MCP con llaves personalizadas');
})().catch((e) => { console.error(e); process.exit(1); });
