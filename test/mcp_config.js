// MCP con acceso a la configuracion: carpetas, flujos, productos, prompts de asistentes, mensajes guardados y papelera.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123'; process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x'; process.env.OPENAI_API_KEY = 'sk-test';
global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '' } }], usage: {} }), text: async () => '' });
const store = require('../lib/store'), keys = require('../lib/apikeys'), flujos = require('../lib/flujos'), productos = require('../lib/productos');
const comentarios = require('../lib/comentarios'), respuestas = require('../lib/respuestas');
const panel = require('../api/panel'), mcp = require('../api/mcp');
// El MCP limita a 60 llamadas por minuto por llave (protege la cuenta); esta prueba hace mas, asi que adelanta el reloj cada 40.
const ahoraReal = Date.now; let salto = 0, llamadas = 0; Date.now = () => ahoraReal() + salto;
async function http(handler, method, body, headers = {}) {
  let status = 200, data; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await handler({ method, headers, body }, res); return { status, data };
}
const P = (body, token) => http(panel, 'POST', body, token ? { authorization: 'Bearer ' + token } : {});
const rpc = (llave, method, params) => { if (++llamadas % 40 === 0) salto += 61000; return rpc0(llave, method, params); };
const rpc0 = (llave, method, params) => http(mcp, 'POST', { jsonrpc: '2.0', id: 1, method, params }, { authorization: 'Bearer ' + llave, 'x-forwarded-for': '2.2.2.2' });
const T = async (llave, name, args) => { const rr = (await rpc(llave, 'tools/call', { name, arguments: args || {} })).data; const r = rr.result; if (!r) throw new Error('MCP respondio: ' + JSON.stringify(rr).slice(0, 200) + ' en ' + name); const txt = r.content[0].text; return { error: !!r.isError, txt, d: r.isError ? null : JSON.parse(txt) }; };

(async () => {
  const adm = (await P({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  await P({ accion: 'equipo_agregar', nombre: 'Ana', usuario: 'ana', password: 'secreta123', rol: 'agente' }, adm);
  const ag = (await P({ accion: 'login', usuario: 'ana', password: 'secreta123' })).data.token;

  // ---- permisos nuevos y atajos
  assert(['flujos_editar', 'carpetas', 'producto_editar', 'asistente', 'respuestas', 'borrar'].every((p) => keys.ORDEN.includes(p)), 'permisos nuevos');
  assert(keys.PRESETS.total.every((p) => keys.ORDEN.includes(p)) && keys.PRESETS.total.includes('borrar') && !keys.PRESETS.configuracion.includes('borrar') && !keys.PRESETS.total.includes('datos_personales'), 'atajos: total incluye borrar, configuracion no; ninguno da datos personales');

  // ---- una llave de solo lectura NO ve ni puede usar las herramientas de escritura
  const lec = (await P({ accion: 'mcp_crear', nombre: 'solo lee', permisos: ['leer_config'] }, adm)).data.llave;
  const vistas = (await rpc(lec.llave, 'tools/list')).data.result.tools.map((t) => t.name);
  assert(vistas.includes('asistente_ver') && vistas.includes('ver_carpetas') && !vistas.includes('carpeta_crear') && !vistas.includes('flujo_editar') && !vistas.includes('producto_editar') && !vistas.includes('flujo_borrar'), 'lectura: solo herramientas de lectura');
  const neg = await T(lec.llave, 'carpeta_crear', { nombre: 'X' }); assert(neg.error && /no tiene el permiso/.test(neg.txt));

  // ---- cambiar los permisos de una llave que ya existe (solo admin); la llave sigue siendo la misma
  assert.equal((await P({ accion: 'mcp_permisos', id: lec.id, permisos: keys.PRESETS.total }, ag)).status, 403, 'un agente no cambia permisos');
  assert.equal((await P({ accion: 'mcp_permisos', id: lec.id, permisos: [] }, adm)).status, 400);
  assert.equal((await P({ accion: 'mcp_permisos', id: 'noexiste', permisos: ['bot'] }, adm)).status, 400);
  assert.equal((await P({ accion: 'mcp_permisos', id: lec.id, permisos: [...keys.PRESETS.total, 'inventado'] }, adm)).status, 200);
  const K = lec.llave; // la MISMA llave, ahora con todo
  assert.deepStrictEqual((await keys.listar()).find((k) => k.id === lec.id).permisos, keys.ORDEN.filter((p) => keys.PRESETS.total.includes(p)));
  const todas = (await rpc(K, 'tools/list')).data.result.tools.map((t) => t.name);
  for (const n of ['carpeta_crear', 'flujo_editar', 'flujo_borrar', 'producto_crear', 'producto_editar', 'asistente_editar', 'asistente_producto_editar', 'respuesta_guardar', 'papelera_restaurar']) assert(todas.includes(n), 'con todo ve ' + n);

  // ---- carpetas
  let r = await T(K, 'carpeta_crear', { nombre: 'Colombia' }); assert(!r.error && r.d.id); const cid = r.d.id;
  assert.strictEqual((await T(K, 'carpeta_crear', { nombre: 'colombia' })).d.id, cid, 'no duplica carpetas');
  assert.strictEqual((await T(K, 'carpeta_renombrar', { id: cid, nombre: 'Colombia 🇨🇴' })).d.nombre, 'Colombia 🇨🇴');
  assert((await T(K, 'carpeta_renombrar', { id: 'nada', nombre: 'x' })).error);

  // ---- flujos: crear, editar (sin cambiar si esta encendido o apagado), mover de carpeta
  r = await T(K, 'flujo_crear', { nombre: 'Bienvenida', carpeta: 'Colombia 🇨🇴', nodos: [{ id: 'n1', tipo: 'inicio', modo: 'palabra', palabras: ['hola'], canal: 'mensajes', x: 0, y: 0 }, { id: 'n2', tipo: 'mensaje', texto: 'Hola {nombre}', x: 300, y: 0 }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] });
  assert(!r.error, r.txt); const fid = r.d.id; assert.strictEqual(r.d.activo, false);
  await T(K, 'flujo_activar', { id: fid, activo: true });
  r = await T(K, 'flujo_editar', { id: fid, nombre: 'Bienvenida v2', nodos: [{ id: 'n1', tipo: 'inicio', modo: 'palabra', palabras: ['hola', 'buenas'], canal: 'mensajes' }, { id: 'n2', tipo: 'mensaje', texto: 'Hola {nombre}, bienvenido 🙌' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] });
  assert(!r.error, r.txt); assert.deepStrictEqual(r.d.cambios, ['nombre', 'pasos']); assert.strictEqual(r.d.activo, true, 'editar NO cambia si esta encendido');
  let f = (await flujos.listar()).find((x) => x.id === fid);
  assert.strictEqual(f.nombre, 'Bienvenida v2'); assert.deepStrictEqual(f.nodos.find((n) => n.tipo === 'inicio').palabras, ['hola', 'buenas']); assert.strictEqual(f.nodos.find((n) => n.id === 'n2').x, 300, 'conserva la posicion de los pasos que ya existian'); assert.strictEqual(f.carpeta, cid, 'conserva su carpeta');
  r = await T(K, 'flujo_editar', { id: fid, carpeta: '' }); assert(!r.error); assert.strictEqual((await flujos.listar()).find((x) => x.id === fid).carpeta, '', 'sin carpeta');
  r = await T(K, 'flujo_editar', { id: fid, nodos: [{ id: 'n1', tipo: 'mensaje', texto: 'sin inicio' }], enlaces: [] }); assert(r.error, 'un flujo sin Inicio se rechaza'); assert.strictEqual((await flujos.listar()).find((x) => x.id === fid).nombre, 'Bienvenida v2', 'un error no deja nada a medias');
  assert((await T(K, 'flujo_editar', { id: fid })).error, 'sin cambios'); assert((await T(K, 'flujo_editar', { id: fid, nodos: [] })).error);
  // un flujo ENCENDIDO que queda incompleto se apaga solo y avisa (no se pierde)
  r = await T(K, 'flujo_editar', { id: fid, nodos: [{ id: 'n1', tipo: 'inicio', modo: 'palabra', palabras: ['hola'], canal: 'mensajes' }, { id: 'n2', tipo: 'mensaje', texto: '' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] });
  assert(!r.error, r.txt); assert.strictEqual(r.d.activo, false); assert(/APAGADO/.test(r.d.aviso));

  // ---- productos
  r = await T(K, 'producto_crear', { nombre: 'Set Llave', prompt: 'Vende el set de llave y corazon.', precios: { colombia: '$89.900', ecuador: '$24' }, envio: [{ pais: 'colombia', texto: 'Gratis 3-5 dias' }], faq: [{ p: 'Es original?', r: 'Si' }] });
  assert(!r.error, r.txt); const pid = r.d.id; let p = (await productos.leer()).items.find((x) => x.id === pid);
  assert.deepStrictEqual(p.precios.map((x) => x.pais).sort(), ['colombia', 'ecuador']); assert.strictEqual(p.envio[0].texto, 'Gratis 3-5 dias'); assert.strictEqual(p.faq.length, 1);
  assert((await T(K, 'producto_crear', { nombre: 'set llave' })).error, 'nombre repetido se rechaza');
  r = await T(K, 'producto_editar', { id: pid, prompt: 'Nuevo prompt completo', precios: { colombia: '$99.900' } }); assert(!r.error, r.txt);
  p = (await productos.leer()).items.find((x) => x.id === pid);
  assert.strictEqual(p.prompt, 'Nuevo prompt completo'); assert.strictEqual(p.precios.find((x) => x.pais === 'colombia').texto, '$99.900'); assert.strictEqual(p.precios.find((x) => x.pais === 'ecuador').texto, '$24', 'los otros paises quedan igual'); assert.strictEqual(p.faq.length, 1, 'lo que no mandas queda igual');
  await T(K, 'producto_editar', { id: pid, precios: { ecuador: '' } }); assert(!(await productos.leer()).items.find((x) => x.id === pid).precios.some((x) => x.pais === 'ecuador'), 'texto vacio quita ese pais');
  r = await T(K, 'producto_editar', { id: pid, entrada: { colombia: { bienvenida: 'Hola desde Colombia', prompt: 'Solo Colombia' } } }); assert(!r.error, r.txt); assert.strictEqual((await productos.leer()).items.find((x) => x.id === pid).entrada.colombia.prompt, 'Solo Colombia');
  assert((await T(K, 'producto_editar', { id: pid, prompt: 'x'.repeat(12001) })).error, 'prompt demasiado largo'); assert((await T(K, 'producto_editar', { id: 'nada', prompt: 'x' })).error); assert((await T(K, 'producto_editar', { id: pid })).error);
  assert.strictEqual((await productos.leer()).items.find((x) => x.id === pid).prompt, 'Nuevo prompt completo', 'un error no cambia nada');

  // ---- asistente de producto (general y por pais)
  r = await T(K, 'asistente_producto_editar', { rol: 'Eres una asesora amable de Mil Store.', restricciones: 'No prometas descuentos.' }); assert(!r.error, r.txt);
  assert.strictEqual((await T(K, 'asistente_producto_ver')).d.rol, 'Eres una asesora amable de Mil Store.');
  await T(K, 'asistente_producto_editar', { pais: 'colombia', rol: 'Asesora de Colombia' }); assert.strictEqual((await T(K, 'asistente_producto_ver', { pais: 'colombia' })).d.rol, 'Asesora de Colombia'); assert.strictEqual((await T(K, 'asistente_producto_ver')).d.rol, 'Eres una asesora amable de Mil Store.', 'lo general no cambia');
  assert((await T(K, 'asistente_producto_editar', { pais: 'marte', rol: 'x' })).error); assert((await T(K, 'asistente_producto_editar', {})).error);

  // ---- Comentarios IA: prompts y mensajes (el resto de la configuracion no se toca)
  const antes = await comentarios.leer();
  const sec = (await T(K, 'asistente_ver')).d; assert(sec.venta.some((c) => c.campo === 'humano_mensaje' && c.editable) && sec.venta.some((c) => c.campo === 'agentes' && !c.editable));
  r = await T(K, 'asistente_editar', { seccion: 'venta', cambios: { humano_mensaje: 'Un asesor te escribe en unos minutos 🙌', segunda_prompt: 'Reconoce el pais del cliente.' } }); assert(!r.error, r.txt);
  const despues = await comentarios.leer(); assert.strictEqual(despues.venta.humano_mensaje, 'Un asesor te escribe en unos minutos 🙌'); assert.strictEqual(despues.venta.segunda_prompt, 'Reconoce el pais del cliente.');
  assert.deepStrictEqual({ ...despues.venta, humano_mensaje: 0, segunda_prompt: 0 }, { ...antes.venta, humano_mensaje: 0, segunda_prompt: 0 }, 'lo demas de venta queda exactamente igual (incluidos los interruptores apagados)');
  assert.deepStrictEqual(despues.negativos, antes.negativos); assert.deepStrictEqual(despues.publica, antes.publica);
  for (const malo of [{ seccion: 'venta', cambios: { agentes: [] } }, { seccion: 'venta', cambios: { tableros_off: [] } }, { seccion: 'venta', cambios: { inventado: 'x' } }, { seccion: 'venta', cambios: { humano_mensaje: 5 } }, { seccion: 'venta', cambios: { segunda_ia: 'si' } }, { seccion: 'otra', cambios: { a: 1 } }, { seccion: 'venta', cambios: {} }]) assert((await T(K, 'asistente_editar', malo)).error, 'rechaza ' + JSON.stringify(malo));
  assert((await T(K, 'asistente_editar', { seccion: 'negativos', cambios: { prompt: 'x'.repeat(10001) } })).error, 'respeta los topes'); assert.strictEqual((await comentarios.leer()).negativos.prompt, antes.negativos.prompt);

  // ---- almacenamiento de mensajes
  r = await T(K, 'respuesta_guardar', { titulo: 'Precio', atajo: 'precio', texto: 'Hola {nombre}, el set cuesta $89.900' }); assert(!r.error, r.txt); const rid = r.d.id; assert.strictEqual(r.d.numero, 1);
  r = await T(K, 'respuesta_guardar', { id: rid, texto: 'Hola {nombre}, el set cuesta $99.900' }); assert(!r.error); assert.strictEqual((await T(K, 'respuestas_ver')).d[0].texto, 'Hola {nombre}, el set cuesta $99.900'); assert.strictEqual((await T(K, 'respuestas_ver')).d[0].atajo, 'precio', 'conserva lo que no mandas');
  assert((await T(K, 'respuesta_guardar', { titulo: 'x', atajo: '7', texto: 'y' })).error, 'atajo solo numero'); assert((await T(K, 'respuesta_guardar', { titulo: 'sin texto' })).error);

  // ---- borrar: pide confirmar, va a la papelera y se puede restaurar
  assert((await T(K, 'flujo_borrar', { id: fid })).error, 'sin confirmar no borra'); assert((await flujos.listar()).some((x) => x.id === fid));
  assert(!(await T(K, 'flujo_borrar', { id: fid, confirmar: true })).error); assert(!(await flujos.listar()).some((x) => x.id === fid));
  const pap = (await T(K, 'papelera_ver')).d; assert(pap.length === 1 && pap[0].tipo === 'flujo' && pap[0].por === 'solo lee');
  r = await T(K, 'papelera_restaurar', { id: pap[0].id }); assert(!r.error, r.txt); f = (await flujos.listar()).find((x) => x.id === fid); assert(f && f.activo === false, 'vuelve APAGADO'); assert.strictEqual(f.nombre, 'Bienvenida v2');
  assert.strictEqual((await T(K, 'papelera_ver')).d.length, 0);
  // carpeta con flujos dentro: los flujos no se borran
  await T(K, 'flujo_editar', { id: fid, carpeta: 'Colombia 🇨🇴' }); r = await T(K, 'carpeta_borrar', { id: cid, confirmar: true }); assert(!r.error, r.txt); assert.strictEqual(r.d.flujos_sin_carpeta, 1); assert((await flujos.listar()).some((x) => x.id === fid), 'el flujo sigue');
  assert.strictEqual((await flujos.leerTodo()).carpetas.length, 0); await T(K, 'papelera_restaurar', { id: (await T(K, 'papelera_ver')).d[0].id }); assert.strictEqual((await flujos.leerTodo()).carpetas.length, 1, 'la carpeta vuelve'); assert.strictEqual((await flujos.listar()).find((x) => x.id === fid).carpeta, cid, 'y sus flujos vuelven a ella');
  assert(!(await T(K, 'producto_borrar', { id: pid, confirmar: true })).error); assert(!(await productos.leer()).items.some((x) => x.id === pid));
  assert(!(await T(K, 'papelera_restaurar', { id: (await T(K, 'papelera_ver')).d[0].id })).error); assert((await productos.leer()).items.some((x) => x.nombre === 'Set Llave'), 'producto restaurado');
  assert(!(await T(K, 'respuesta_borrar', { id: rid, confirmar: true })).error); assert.strictEqual((await respuestas.leer()).items.length, 0);
  assert(!(await T(K, 'papelera_restaurar', { id: (await T(K, 'papelera_ver')).d[0].id })).error); assert.strictEqual((await respuestas.leer()).items.length, 1);

  // ---- TODA herramienta de borrado exige confirmar:true (sin eso no borra nada)
  const antesB = { f: (await flujos.leerTodo()).flujos.length, c: (await flujos.leerTodo()).carpetas.length, p: (await productos.leer()).items.length, r: (await respuestas.leer()).items.length };
  const idsB = { flujo_borrar: fid, carpeta_borrar: cid, producto_borrar: (await productos.leer()).items[0].id, respuesta_borrar: (await respuestas.leer()).items[0].id };
  for (const [h, id] of Object.entries(idsB)) { for (const conf of [undefined, false, 'true', 1]) assert((await T(K, h, { id, confirmar: conf })).error, `${h} con confirmar=${conf} no debe borrar`); }
  assert.deepStrictEqual({ f: (await flujos.leerTodo()).flujos.length, c: (await flujos.leerTodo()).carpetas.length, p: (await productos.leer()).items.length, r: (await respuestas.leer()).items.length }, antesB, 'nada se borro sin confirmar');

  // ---- una llave con permiso de editar pero SIN borrar no puede borrar
  const ed = (await P({ accion: 'mcp_crear', nombre: 'edita', permisos: keys.PRESETS.configuracion }, adm)).data.llave.llave;
  const nb = await T(ed, 'flujo_borrar', { id: fid, confirmar: true }); assert(nb.error && /borrar/.test(nb.txt)); assert((await flujos.listar()).some((x) => x.id === fid));
  assert(!(await rpc(ed, 'tools/list')).data.result.tools.some((t) => /borrar|papelera_restaurar/.test(t.name)), 'sin permiso borrar no ve las herramientas de borrado');
  // ---- el registro anota cada cambio
  const reg = await keys.registro(200); assert(reg.some((x) => x.herramienta === 'flujo_editar' && x.ok && x.detalle) && reg.some((x) => x.herramienta === 'flujo_borrar' && !x.ok));
  console.log('mcp_config OK');
})().catch((e) => { console.error(e); process.exit(1); });
