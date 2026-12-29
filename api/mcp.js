// Servidor MCP del panel (JSON-RPC sobre HTTP). Claude u otra IA entra con una llave que creas en Ajustes,
// y solo puede hacer lo que esa llave tenga marcado. Cada llamada queda en el registro.
const store = require('../lib/store');
const keys = require('../lib/apikeys');
const flujos = require('../lib/flujos');
const productos = require('../lib/productos');
const flujoia = require('../lib/flujoia');

const crypto = require('crypto');
const comentarios = require('../lib/comentarios');
const respuestas = require('../lib/respuestas');
const MAX_CARPETAS = 20;
const SECCIONES = ['negocio', 'negativos', 'publica', 'venta'];
const NO_EDITABLES = ['agentes', 'medios', 'paises', 'tableros_off']; // eso se maneja en el panel
const esEditable = (valor, campo) => !NO_EDITABLES.includes(campo) && (typeof valor === 'string' || typeof valor === 'boolean' || typeof valor === 'number' || (Array.isArray(valor) && valor.every((x) => typeof x === 'string')));
const CAMPOS_PRODUCTO = ['nombre', 'prompt', 'activo', 'alias', 'resumen', 'beneficios', 'incluye', 'uso', 'precios', 'envio', 'pago', 'garantia', 'faq', 'objeciones', 'no_decir', 'enlace', 'mensajes', 'entrada'];
// precios y envio se guardan como lista [{pais,texto}]; aqui se acepta tambien {pais: texto}
const aListaPais = (v) => (Array.isArray(v) ? v : Object.entries(v && typeof v === 'object' ? v : {}).map(([pais, texto]) => ({ pais, texto })));
const soloCamposProducto = (o) => Object.fromEntries(Object.entries(o || {}).filter(([c, v]) => CAMPOS_PRODUCTO.includes(c) && v !== undefined));
// Busca una carpeta por nombre o id; si no existe, la crea (respetando el maximo).
function resolverCarpeta(t, ref) {
  const nom = String(ref || '').trim().slice(0, 40);
  t.carpetas = t.carpetas || [];
  let c = t.carpetas.find((x) => x.id === nom || String(x.nombre).toLowerCase() === nom.toLowerCase());
  if (!c) { if (t.carpetas.length >= MAX_CARPETAS) throw new Error(`Ya hay ${MAX_CARPETAS} carpetas (el maximo)`); c = { id: crypto.randomBytes(4).toString('hex'), nombre: nom }; t.carpetas.push(c); }
  return c.id;
}
// Papelera: todo lo que borra el MCP queda aqui (ultimos 30) para poder devolverlo.
const PAPELERA = 'mcp:papelera';
async function papelera(tipo, nombre, dato, k) {
  const v = (await store.get(PAPELERA)) || { items: [] };
  const items = [{ id: crypto.randomBytes(4).toString('hex'), ts: new Date().toISOString(), tipo, nombre: corto(nombre, 80), por: k.nombre, dato }, ...(v.items || [])].slice(0, 30);
  await store.set(PAPELERA, { items }, 0);
}
const ESCRIBEN = new Set(['bot', 'flujos', 'flujos_crear', 'flujos_editar', 'carpetas', 'producto', 'producto_editar', 'asistente', 'respuestas', 'borrar']);

const VERSIONES = ['2025-06-18', '2025-03-26', '2024-11-05'];
const hoyIni = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); return d.toISOString(); };
const lim = (v, def, max) => Math.max(1, Math.min(max, parseInt(v, 10) || def));
const copia = (o) => JSON.parse(JSON.stringify(o)); // nunca se cambia el objeto leido: si el guardado falla, no queda nada a medias
const corto = (s, n) => String(s == null ? '' : s).slice(0, n);

const FORMATO_FLUJO = `Crea un flujo nuevo de la pizarra. SIEMPRE queda APAGADO: para encenderlo usa flujo_activar. Tipos de paso (campo "tipo"):
- inicio {modo:"palabra"|"tablero", palabras:[..], canal:"mensajes"|"comentarios"|"ambos", tablero:"<id de pais>"}: UNO solo. "palabra" arranca cuando el cliente nombra esas palabras; "tablero" cuando entra al tablero de un pais.
- mensaje {texto}: lo que envia el bot (admite {nombre}, {ciudad}, {pais} y {variable}); una linea con --- parte en varios mensajes.
- comentario {texto}: respuesta publica bajo un comentario.
- media {items:[{medio:"imagen"|"video", url:"https://..."}], texto}: hasta 10 archivos con enlace https.
- espera {seg}: 1 a 8 segundos.
- pregunta {texto, variable}: pregunta y guarda la respuesta del cliente en "variable".
- condicion {palabras:[..]}: dos salidas, puerto "si" y puerto "no".
- ia {instrucciones}: agente de IA. Sin enlace de salida termina y la IA sigue conversando; con enlace de salida la IA cumple su tarea (ej. validar la direccion) y luego el flujo sigue en el paso unido. - tablero {destino:"pais:<id>"|"col:<id>"}: mueve al cliente. - humano {texto}: pasa a una persona. - ir {flujo:"<id>"}: sigue en otro flujo.
Maximo 60 pasos. No inventes precios, promociones ni datos que el dueno no dio.`;
const TOOLS = [
  { name: 'estado', permiso: 'leer_config', description: 'Estado general: si el bot esta encendido, cuantos comentarios, mensajes y pedidos hay hoy, y cuantos flujos y productos activos.', inputSchema: { type: 'object', properties: {} } },
  { name: 'listar_comentarios', permiso: 'leer_comentarios', description: 'Ultimos comentarios recibidos y que hizo el bot con cada uno.', inputSchema: { type: 'object', properties: { limite: { type: 'integer', description: 'Cuantos (1 a 50, por defecto 20)' }, solo_hoy: { type: 'boolean' } } } },
  { name: 'listar_mensajes', permiso: 'leer_mensajes', description: 'Ultimos mensajes de Messenger (clientes, bot y equipo).', inputSchema: { type: 'object', properties: { limite: { type: 'integer', description: '1 a 50, por defecto 20' } } } },
  { name: 'listar_pedidos', permiso: 'leer_pedidos', description: 'Ultimos pedidos tomados por el bot (producto, cantidad, total, pais).', inputSchema: { type: 'object', properties: { limite: { type: 'integer', description: '1 a 50, por defecto 20' } } } },
  { name: 'ver_flujos', permiso: 'leer_config', description: 'Lista los flujos: id, nombre, si estan activos y cuando arrancan.', inputSchema: { type: 'object', properties: {} } },
  { name: 'ver_productos', permiso: 'leer_config', description: 'Lista los productos: id, nombre, si estan activos. Con incluir_prompt=true trae tambien el prompt de un producto.', inputSchema: { type: 'object', properties: { id: { type: 'string' }, incluir_prompt: { type: 'boolean' } } } },
  { name: 'ver_flujo', permiso: 'leer_config', description: 'Trae un flujo completo (pasos y conexiones). Sirve para ver el formato antes de crear uno parecido.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'flujo_crear', permiso: 'flujos_crear', description: FORMATO_FLUJO, inputSchema: { type: 'object', properties: {
      nombre: { type: 'string', description: 'Titulo corto del flujo (maximo 80 caracteres)' },
      carpeta: { type: 'string', description: 'Opcional: nombre o id de una carpeta. Si no existe, se crea.' },
      nodos: { type: 'array', description: 'Los pasos. Cada uno: {id, tipo, ...campos del tipo}. Exactamente UN paso tipo "inicio". x e y son opcionales (se acomodan solos).', items: { type: 'object' } },
      enlaces: { type: 'array', description: 'Conexiones: {de, puerto, a}. puerto es "" salvo en "condicion" ("si" o "no").', items: { type: 'object' } } }, required: ['nombre', 'nodos', 'enlaces'] } },
  { name: 'flujo_crear_con_ia', permiso: 'flujos_crear', description: 'Pide a la IA del panel que arme un flujo a partir de una descripcion en espanol (gasta un poco de saldo de la IA). Queda apagado para revisarlo.', inputSchema: { type: 'object', properties: { descripcion: { type: 'string', description: 'Como quieres que converse el bot (8 a 2000 caracteres)' }, carpeta: { type: 'string' } }, required: ['descripcion'] } },
  { name: 'bot_encender_apagar', permiso: 'bot', description: 'Enciende o apaga el bot. Apagado, sigue guardando todo pero no responde a nadie.', inputSchema: { type: 'object', properties: { activo: { type: 'boolean', description: 'true = encender, false = apagar' } }, required: ['activo'] } },
  { name: 'flujo_activar', permiso: 'flujos', description: 'Activa o apaga un flujo por su id (usa ver_flujos para ver los ids).', inputSchema: { type: 'object', properties: { id: { type: 'string' }, activo: { type: 'boolean' } }, required: ['id', 'activo'] } },
  { name: 'producto_activar', permiso: 'producto', description: 'Activa o apaga un producto por su id.', inputSchema: { type: 'object', properties: { id: { type: 'string' }, activo: { type: 'boolean' } }, required: ['id', 'activo'] } },
  { name: 'producto_editar_prompt', permiso: 'producto', description: 'Reemplaza el prompt completo de un producto (maximo 12.000 caracteres). Sobrescribe el anterior.', inputSchema: { type: 'object', properties: { id: { type: 'string' }, prompt: { type: 'string' } }, required: ['id', 'prompt'] } },
  { name: 'ver_carpetas', permiso: 'leer_config', description: 'Lista las carpetas de flujos: id, nombre y cuantos flujos tiene cada una.', inputSchema: { type: 'object', properties: {} } },
  { name: 'carpeta_crear', permiso: 'carpetas', description: 'Crea una carpeta de flujos (maximo 20). Si ya existe una con ese nombre, devuelve esa.', inputSchema: { type: 'object', properties: { nombre: { type: 'string', description: 'Maximo 40 caracteres' } }, required: ['nombre'] } },
  { name: 'carpeta_renombrar', permiso: 'carpetas', description: 'Cambia el nombre de una carpeta (usa ver_carpetas para el id).', inputSchema: { type: 'object', properties: { id: { type: 'string' }, nombre: { type: 'string' } }, required: ['id', 'nombre'] } },
  { name: 'carpeta_borrar', permiso: 'borrar', description: 'Borra una carpeta. Sus flujos NO se borran: pasan a "sin carpeta". La carpeta va a la papelera (papelera_restaurar la devuelve).', inputSchema: { type: 'object', properties: { id: { type: 'string' }, confirmar: { type: 'boolean', description: 'Debe ser true' } }, required: ['id', 'confirmar'] } },
  { name: 'flujo_editar', permiso: 'flujos_editar', description: 'Edita un flujo que ya existe. Todo es opcional: nombre, carpeta (nombre o id; "" = sin carpeta; si no existe se crea) y/o los pasos. Para cambiar los pasos manda nodos Y enlaces completos (mira ver_flujo primero y cambia solo lo necesario; los pasos que conservan su id mantienen su posicion). NO cambia si el flujo esta encendido o apagado; si queda con algo incompleto y estaba encendido, se apaga solo y te lo dice. Formato de pasos igual que en flujo_crear.', inputSchema: { type: 'object', properties: {
      id: { type: 'string' }, nombre: { type: 'string' }, carpeta: { type: 'string' },
      nodos: { type: 'array', items: { type: 'object' } }, enlaces: { type: 'array', items: { type: 'object' } } }, required: ['id'] } },
  { name: 'flujo_borrar', permiso: 'borrar', description: 'Borra un flujo. Va a la papelera (papelera_restaurar lo devuelve, apagado).', inputSchema: { type: 'object', properties: { id: { type: 'string' }, confirmar: { type: 'boolean', description: 'Debe ser true' } }, required: ['id', 'confirmar'] } },
  { name: 'producto_crear', permiso: 'producto_editar', description: 'Crea un producto nuevo (maximo 30). Solo "nombre" es obligatorio. Campos: prompt (instrucciones completas de la IA, max 12.000), activo, alias[], resumen, beneficios, incluye, uso, precios [{pais,texto}], envio [{pais,texto}] (tambien vale {pais:texto}), pago, garantia, faq [{p,r}], objeciones [{p,r}], no_decir, enlace, mensajes (1-5), entrada {pais:{bienvenida,pregunta,prompt,medios:[{medio,url}]}}. Los paises son ids como colombia, ecuador, peru, mexico, guatemala, panama.', inputSchema: { type: 'object', properties: { nombre: { type: 'string' }, prompt: { type: 'string' }, activo: { type: 'boolean' }, alias: { type: 'array', items: { type: 'string' } }, resumen: { type: 'string' }, beneficios: { type: 'string' }, incluye: { type: 'string' }, uso: { type: 'string' }, precios: { type: ['array', 'object'] }, envio: { type: ['array', 'object'] }, pago: { type: 'string' }, garantia: { type: 'string' }, faq: { type: 'array', items: { type: 'object' } }, objeciones: { type: 'array', items: { type: 'object' } }, no_decir: { type: 'string' }, enlace: { type: 'string' }, mensajes: { type: 'integer' }, entrada: { type: 'object' } }, required: ['nombre'] } },
  { name: 'producto_editar', permiso: 'producto_editar', description: 'Edita un producto: manda solo lo que cambia (mismos campos que producto_crear). Texto = reemplaza ese campo. precios, envio y entrada se MEZCLAN por pais: el pais que mandes reemplaza el de ese pais y los demas quedan igual (texto vacio quita ese pais). Usa ver_productos con incluir_prompt para ver el actual.', inputSchema: { type: 'object', properties: { id: { type: 'string' }, nombre: { type: 'string' }, prompt: { type: 'string' }, activo: { type: 'boolean' }, alias: { type: 'array', items: { type: 'string' } }, resumen: { type: 'string' }, beneficios: { type: 'string' }, incluye: { type: 'string' }, uso: { type: 'string' }, precios: { type: ['array', 'object'] }, envio: { type: ['array', 'object'] }, pago: { type: 'string' }, garantia: { type: 'string' }, faq: { type: 'array', items: { type: 'object' } }, objeciones: { type: 'array', items: { type: 'object' } }, no_decir: { type: 'string' }, enlace: { type: 'string' }, mensajes: { type: 'integer' }, entrada: { type: 'object' } }, required: ['id'] } },
  { name: 'producto_borrar', permiso: 'borrar', description: 'Borra un producto. Va a la papelera (papelera_restaurar lo devuelve).', inputSchema: { type: 'object', properties: { id: { type: 'string' }, confirmar: { type: 'boolean', description: 'Debe ser true' } }, required: ['id', 'confirmar'] } },
  { name: 'asistente_ver', permiso: 'leer_config', description: 'Ver la configuracion de Comentarios IA. Sin "seccion" lista las secciones (negocio, negativos, publica, venta) con sus campos; con "seccion" trae todos los valores de esa seccion, incluidos los prompts.', inputSchema: { type: 'object', properties: { seccion: { type: 'string', enum: ['negocio', 'negativos', 'publica', 'venta'] } } } },
  { name: 'asistente_editar', permiso: 'asistente', description: 'Cambia valores de Comentarios IA (prompts y mensajes). Manda "seccion" y "cambios" con SOLO los campos que cambian; lo demas queda igual. Se pueden cambiar textos, numeros, interruptores y listas de textos. No se tocan los agentes, los medios, la lista de paises ni los tableros apagados (eso se hace en el panel). Mira antes los campos con asistente_ver.', inputSchema: { type: 'object', properties: { seccion: { type: 'string', enum: ['negocio', 'negativos', 'publica', 'venta'] }, cambios: { type: 'object', description: 'Ejemplo: {"humano_mensaje":"Un asesor te escribe en unos minutos"} en la seccion venta' } }, required: ['seccion', 'cambios'] } },
  { name: 'asistente_producto_ver', permiso: 'leer_config', description: 'Ver la «Configuracion del asistente» de Producto: rol, restricciones y analisis. Sin "pais" es la General; con "pais" (ej. colombia) es la de ese pais (lo vacio usa lo General).', inputSchema: { type: 'object', properties: { pais: { type: 'string' } } } },
  { name: 'asistente_producto_editar', permiso: 'asistente', description: 'Edita la «Configuracion del asistente» de Producto. Manda solo lo que cambia: rol, restricciones (texto, max 2.000), analisis (true/false), analisis_prompt. Sin "pais" cambia la General; con "pais" cambia la de ese pais.', inputSchema: { type: 'object', properties: { pais: { type: 'string' }, rol: { type: 'string' }, restricciones: { type: 'string' }, analisis: { type: 'boolean' }, analisis_prompt: { type: 'string' } } } },
  { name: 'respuestas_ver', permiso: 'leer_config', description: 'Lista el almacenamiento de mensajes (respuestas rapidas que se llaman en el chat con /numero o /atajo).', inputSchema: { type: 'object', properties: {} } },
  { name: 'respuesta_guardar', permiso: 'respuestas', description: 'Crea (sin id) o edita (con id) un mensaje guardado. Campos: titulo, atajo (letras/numeros/guion, no solo numeros), texto (max 1.900; admite {nombre}). Las fotos solo se pueden agregar desde el panel; al editar se conservan.', inputSchema: { type: 'object', properties: { id: { type: 'string' }, titulo: { type: 'string' }, atajo: { type: 'string' }, texto: { type: 'string' } } } },
  { name: 'respuesta_borrar', permiso: 'borrar', description: 'Borra un mensaje guardado (va a la papelera).', inputSchema: { type: 'object', properties: { id: { type: 'string' }, confirmar: { type: 'boolean', description: 'Debe ser true' } }, required: ['id', 'confirmar'] } },
  { name: 'papelera_ver', permiso: 'leer_config', description: 'Lo que se borro con el MCP (ultimos 30): id, tipo, nombre, quien y cuando.', inputSchema: { type: 'object', properties: {} } },
  { name: 'papelera_restaurar', permiso: 'borrar', description: 'Devuelve algo de la papelera. Los flujos vuelven APAGADOS.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
];

const HERR = {
  async estado() {
    const ini = hoyIni();
    const [apagado, com, men, ped, fl, pr] = await Promise.all([store.get('bot:apagado'), store.lista('log:comentarios', 500), store.lista('log:mensajes', 1000), store.lista('log:pedidos', 200), flujos.listar(), productos.leer()]);
    return {
      botActivo: !apagado,
      hoy: { comentarios: com.filter((c) => c.texto && c.ts >= ini).length, mensajes: men.filter((m) => m.ts >= ini).length, pedidos: ped.filter((p) => p.ts >= ini).length },
      flujos: { total: fl.length, activos: fl.filter((f) => f.activo !== false).length },
      productos: { total: (pr.items || []).length, activos: (pr.items || []).filter((p) => p.activo !== false).length },
    };
  },
  async listar_comentarios(a, k) {
    const ini = a.solo_hoy ? hoyIni() : '';
    const datos = k.permisos.includes('datos_personales');
    return (await store.lista('log:comentarios', 500)).filter((c) => (c.texto || c.accion === 'error') && (!ini || (c.ts || '') >= ini)).slice(0, lim(a.limite, 20, 50))
      .map((c) => ({ id: c.comment_id, ts: c.ts, texto: corto(c.texto || '', 500), accion: c.accion || null, motivo: c.motivo ? corto(c.motivo, c.accion === 'error' ? 500 : 200) : null, ...(datos ? { autor: c.autor || null } : {}) }));
  },
  async listar_mensajes(a, k) {
    const datos = k.permisos.includes('datos_personales');
    return (await store.lista('log:mensajes', 300)).slice(0, lim(a.limite, 20, 50))
      .map((m) => ({ ts: m.ts, de: m.rol, texto: corto(m.texto, 500), ...(datos ? { chat: m.psid } : {}) }));
  },
  async listar_pedidos(a, k) {
    const datos = k.permisos.includes('datos_personales');
    return (await store.lista('log:pedidos', 200)).slice(0, lim(a.limite, 20, 50))
      .map((p) => ({ ts: p.ts, producto: p.producto || null, cantidad: p.cantidad || null, total: p.total || null, pais: p.pais || null, ...(datos ? { nombre: p.nombre, telefono: p.telefono, ciudad: p.ciudad, direccion: p.direccion } : {}) }));
  },
  async ver_flujos() {
    return (await flujos.listar()).map((f) => { const i = flujos.inicioDe(f) || {}; return { id: f.id, nombre: f.nombre, activo: f.activo !== false, arranca: i.modo === 'tablero' ? `al entrar al tablero ${i.tablero}` : `palabras: ${(i.palabras || []).join(', ')}`, canal: i.canal || null, pasos: f.nodos.length }; });
  },
  async ver_productos(a) {
    const items = (await productos.leer()).items || [];
    if (a.id) {
      const p = items.find((x) => x.id === a.id);
      if (!p) throw new Error('No existe un producto con ese id');
      return a.incluir_prompt ? { id: p.id, nombre: p.nombre, activo: p.activo !== false, prompt: p.prompt || '' } : { id: p.id, nombre: p.nombre, activo: p.activo !== false, caracteres_prompt: (p.prompt || '').length };
    }
    return items.map((p) => ({ id: p.id, nombre: p.nombre, activo: p.activo !== false, caracteres_prompt: (p.prompt || '').length }));
  },
  async ver_flujo(a) {
    const f = (await flujos.listar()).find((x) => x.id === a.id);
    if (!f) throw new Error('No existe un flujo con ese id (mira ver_flujos)');
    return f;
  },
  async flujo_crear(a, k) {
    if (!Array.isArray(a.nodos) || !a.nodos.length) throw new Error('Faltan los pasos (nodos)');
    if (!Array.isArray(a.enlaces)) throw new Error('Faltan las conexiones (enlaces)');
    if (a.nodos.length > 60) throw new Error('Maximo 60 pasos');
    const nodos = a.nodos.map((n) => ({ ...n, x: Number(n && n.x), y: Number(n && n.y) }));
    if (nodos.some((n) => !Number.isFinite(n.x) || !Number.isFinite(n.y))) { nodos.forEach((n) => { n.x = 0; n.y = 0; }); flujoia.acomodar(nodos, a.enlaces); }
    return agregarFlujo({ nombre: String(a.nombre || '').trim() || 'Flujo nuevo', nodos, enlaces: a.enlaces }, a.carpeta, k);
  },
  async flujo_crear_con_ia(a, k) {
    const r = await flujoia.generar(a.descripcion);
    const out = await agregarFlujo(r.flujo, a.carpeta, k);
    return { ...out, nota: r.nota };
  },
  async bot_encender_apagar(a, k) {
    if (typeof a.activo !== 'boolean') throw new Error('Falta "activo" (true o false)');
    if (a.activo) await store.borrar('bot:apagado'); else await store.set('bot:apagado', { por: 'MCP: ' + k.nombre, ts: new Date().toISOString() }, 0);
    return { botActivo: a.activo };
  },
  async flujo_activar(a, k) {
    if (typeof a.activo !== 'boolean') throw new Error('Falta "activo" (true o false)');
    const t = copia(await flujos.leerTodo());
    const f = (t.flujos || []).find((x) => x.id === a.id);
    if (!f) throw new Error('No existe un flujo con ese id (mira ver_flujos)');
    f.activo = a.activo;
    await flujos.guardar(t, 'MCP: ' + k.nombre);
    return { id: f.id, nombre: f.nombre, activo: a.activo };
  },
  async producto_activar(a, k) {
    if (typeof a.activo !== 'boolean') throw new Error('Falta "activo" (true o false)');
    const c = copia(await productos.leer());
    const p = (c.items || []).find((x) => x.id === a.id);
    if (!p) throw new Error('No existe un producto con ese id (mira ver_productos)');
    p.activo = a.activo;
    await productos.guardar(c, 'MCP: ' + k.nombre);
    return { id: p.id, nombre: p.nombre, activo: a.activo };
  },
  async ver_carpetas() {
    const t = await flujos.leerTodo();
    return (t.carpetas || []).map((c) => ({ id: c.id, nombre: c.nombre, flujos: (t.flujos || []).filter((f) => f.carpeta === c.id).length }));
  },
  async carpeta_crear(a, k) {
    const nom = String(a.nombre || '').trim().slice(0, 40);
    if (!nom) throw new Error('Falta el nombre de la carpeta');
    const t = copia(await flujos.leerTodo()); t.carpetas = t.carpetas || [];
    const ya = t.carpetas.find((c) => String(c.nombre).toLowerCase() === nom.toLowerCase());
    if (ya) return { id: ya.id, nombre: ya.nombre, nota: 'Ya existia' };
    if (t.carpetas.length >= MAX_CARPETAS) throw new Error(`Ya hay ${MAX_CARPETAS} carpetas (el maximo)`);
    const c = { id: crypto.randomBytes(4).toString('hex'), nombre: nom };
    t.carpetas.push(c); await flujos.guardar(t, 'MCP: ' + k.nombre);
    return { id: c.id, nombre: c.nombre };
  },
  async carpeta_renombrar(a, k) {
    const nom = String(a.nombre || '').trim().slice(0, 40);
    if (!nom) throw new Error('Falta el nombre nuevo');
    const t = copia(await flujos.leerTodo());
    const c = (t.carpetas || []).find((x) => x.id === a.id);
    if (!c) throw new Error('No existe una carpeta con ese id (mira ver_carpetas)');
    if (t.carpetas.some((x) => x.id !== c.id && String(x.nombre).toLowerCase() === nom.toLowerCase())) throw new Error('Ya hay otra carpeta con ese nombre');
    const antes = c.nombre; c.nombre = nom; await flujos.guardar(t, 'MCP: ' + k.nombre);
    return { id: c.id, antes, nombre: nom };
  },
  async carpeta_borrar(a, k) {
    if (a.confirmar !== true) throw new Error('Para borrar manda confirmar: true');
    const t = copia(await flujos.leerTodo());
    const c = (t.carpetas || []).find((x) => x.id === a.id);
    if (!c) throw new Error('No existe una carpeta con ese id (mira ver_carpetas)');
    const dentro = (t.flujos || []).filter((f) => f.carpeta === c.id);
    await papelera('carpeta', c.nombre, { carpeta: c, flujos: dentro.map((f) => f.id) }, k);
    dentro.forEach((f) => { f.carpeta = ''; });
    t.carpetas = t.carpetas.filter((x) => x.id !== c.id);
    await flujos.guardar(t, 'MCP: ' + k.nombre);
    return { borrada: c.nombre, flujos_sin_carpeta: dentro.length, nota: 'Esta en la papelera: papelera_restaurar la devuelve.' };
  },
  async flujo_editar(a, k) {
    const t = copia(await flujos.leerTodo());
    const f = (t.flujos || []).find((x) => x.id === a.id);
    if (!f) throw new Error('No existe un flujo con ese id (mira ver_flujos)');
    const cambios = [];
    if (a.nombre !== undefined) { const n = String(a.nombre).trim().slice(0, 80); if (!n) throw new Error('El nombre no puede quedar vacio'); f.nombre = n; cambios.push('nombre'); }
    if (a.carpeta !== undefined) { f.carpeta = a.carpeta === '' ? '' : resolverCarpeta(t, a.carpeta); cambios.push('carpeta'); }
    if (a.nodos !== undefined || a.enlaces !== undefined) {
      if (!Array.isArray(a.nodos) || !a.nodos.length || !Array.isArray(a.enlaces)) throw new Error('Para cambiar los pasos manda nodos Y enlaces completos (mira ver_flujo)');
      if (a.nodos.length > 60) throw new Error('Maximo 60 pasos');
      const viejos = new Map((f.nodos || []).map((n) => [n.id, n]));
      const nodos = a.nodos.map((n) => { const o = viejos.get(n && n.id) || {}; const x = n && n.x != null ? Number(n.x) : o.x, y = n && n.y != null ? Number(n.y) : o.y; return { ...n, x: Number(x), y: Number(y) }; });
      if (nodos.some((n) => !Number.isFinite(n.x) || !Number.isFinite(n.y))) { nodos.forEach((n) => { n.x = 0; n.y = 0; }); flujoia.acomodar(nodos, a.enlaces); }
      f.nodos = nodos; f.enlaces = a.enlaces; cambios.push('pasos');
    }
    if (!cambios.length) throw new Error('No mandaste nada que cambiar (nombre, carpeta, nodos y enlaces)');
    const estaba = f.activo !== false;
    const r = await flujos.guardarSeguro(t, 'MCP: ' + k.nombre);
    const g = r.flujos.flujos ? r.flujos.flujos.find((x) => x.id === f.id) : (r.flujos.find ? r.flujos.find((x) => x.id === f.id) : null);
    const apagado = r.apagados.find((x) => x.id === f.id);
    return { id: f.id, nombre: (g || f).nombre, cambios, activo: g ? g.activo !== false : estaba, ...(apagado ? { aviso: 'Quedo APAGADO porque le falta algo: ' + apagado.motivo + '. Corrigelo con flujo_editar y activalo con flujo_activar.' } : {}) };
  },
  async flujo_borrar(a, k) {
    if (a.confirmar !== true) throw new Error('Para borrar manda confirmar: true');
    const t = copia(await flujos.leerTodo());
    const i = (t.flujos || []).findIndex((x) => x.id === a.id);
    if (i < 0) throw new Error('No existe un flujo con ese id (mira ver_flujos)');
    const f = t.flujos[i];
    await papelera('flujo', f.nombre, f, k);
    t.flujos.splice(i, 1);
    await flujos.guardar(t, 'MCP: ' + k.nombre);
    return { borrado: f.nombre, nota: 'Esta en la papelera: papelera_restaurar lo devuelve (apagado).' };
  },
  async producto_crear(a, k) {
    if (!String(a.nombre || '').trim()) throw new Error('Falta el nombre del producto');
    const c = copia(await productos.leer());
    const { id, ...campos } = a; // el id lo pone el sistema
    c.items = c.items || [];
    const nuevo = soloCamposProducto(campos);
    for (const kk of ['precios', 'envio']) if (nuevo[kk] !== undefined) nuevo[kk] = aListaPais(nuevo[kk]);
    c.items.push(nuevo);
    const v = await productos.guardar(c, 'MCP: ' + k.nombre);
    const p = v.items[v.items.length - 1];
    return { id: p.id, nombre: p.nombre, activo: p.activo !== false, caracteres_prompt: (p.prompt || '').length };
  },
  async producto_editar(a, k) {
    const c = copia(await productos.leer());
    const p = (c.items || []).find((x) => x.id === a.id);
    if (!p) throw new Error('No existe un producto con ese id (mira ver_productos)');
    const { id, ...campos } = a;
    const nuevos = soloCamposProducto(campos);
    if (!Object.keys(nuevos).length) throw new Error('No mandaste nada que cambiar');
    for (const [kk, v] of Object.entries(nuevos)) {
      if (kk === 'precios' || kk === 'envio') { // lista [{pais,texto}]: el pais que mandas reemplaza el suyo; texto vacio lo quita
        const nv = aListaPais(v), tocados = new Set(nv.map((x) => x && x.pais));
        p[kk] = [...(p[kk] || []).filter((x) => !tocados.has(x.pais)), ...nv.filter((x) => x && String(x.texto || '').trim())];
      } else if (kk === 'entrada') p[kk] = { ...(p[kk] || {}), ...(v && typeof v === 'object' && !Array.isArray(v) ? v : {}) }; // por pais
      else p[kk] = v;
    }
    await productos.guardar(c, 'MCP: ' + k.nombre);
    return { id: p.id, nombre: p.nombre, cambios: Object.keys(nuevos), caracteres_prompt: (p.prompt || '').length };
  },
  async producto_borrar(a, k) {
    if (a.confirmar !== true) throw new Error('Para borrar manda confirmar: true');
    const c = copia(await productos.leer());
    const i = (c.items || []).findIndex((x) => x.id === a.id);
    if (i < 0) throw new Error('No existe un producto con ese id (mira ver_productos)');
    const p = c.items[i];
    await papelera('producto', p.nombre, p, k);
    c.items.splice(i, 1);
    await productos.guardar(c, 'MCP: ' + k.nombre);
    return { borrado: p.nombre, nota: 'Esta en la papelera: papelera_restaurar lo devuelve.' };
  },
  async asistente_ver(a) {
    const cfg = await comentarios.leer();
    if (!a.seccion) return Object.fromEntries(SECCIONES.map((s) => [s, Object.keys(cfg[s] || {}).map((c) => ({ campo: c, tipo: Array.isArray(cfg[s][c]) ? 'lista' : typeof cfg[s][c], editable: esEditable(cfg[s][c], c) }))]));
    if (!SECCIONES.includes(a.seccion)) throw new Error('Seccion no valida: ' + SECCIONES.join(', '));
    return cfg[a.seccion];
  },
  async asistente_editar(a, k) {
    if (!SECCIONES.includes(a.seccion)) throw new Error('Seccion no valida: ' + SECCIONES.join(', '));
    if (!a.cambios || typeof a.cambios !== 'object' || Array.isArray(a.cambios) || !Object.keys(a.cambios).length) throw new Error('Manda "cambios" con los campos a cambiar');
    const cfg = copia(await comentarios.leer());
    const sec = cfg[a.seccion];
    for (const [campo, valor] of Object.entries(a.cambios)) {
      if (!(campo in sec)) throw new Error(`«${campo}» no existe en ${a.seccion} (mira asistente_ver)`);
      if (!esEditable(sec[campo], campo)) throw new Error(`«${campo}» no se puede cambiar por el MCP: se edita en el panel`);
      const act = sec[campo];
      const tipoOk = Array.isArray(act) ? Array.isArray(valor) && valor.every((x) => typeof x === 'string') : typeof valor === typeof act;
      if (!tipoOk) throw new Error(`«${campo}» debe ser ${Array.isArray(act) ? 'una lista de textos' : act === true || act === false ? 'true o false' : typeof act === 'number' ? 'un numero' : 'un texto'}`);
      sec[campo] = valor;
    }
    await comentarios.guardar(cfg, 'MCP: ' + k.nombre); // valida topes y normaliza; lo demas queda igual
    const ya = (await comentarios.leer())[a.seccion];
    return { seccion: a.seccion, cambiados: Object.keys(a.cambios), valores: Object.fromEntries(Object.keys(a.cambios).map((c) => [c, typeof ya[c] === 'string' ? corto(ya[c], 300) : ya[c]])) };
  },
  async asistente_producto_ver(a) {
    const c = await productos.leer();
    if (!a.pais) return { pais: 'general', ...c.asistente };
    if (!productos.PAISES.some((p) => p[0] === a.pais)) throw new Error('Pais no valido: ' + productos.PAISES.map((p) => p[0]).join(', '));
    return { pais: a.pais, ...((c.asistentePais || {})[a.pais] || {}), nota: 'Lo que este vacio usa lo General.' };
  },
  async asistente_producto_editar(a, k) {
    const c = copia(await productos.leer());
    const cambios = {};
    for (const campo of ['rol', 'restricciones', 'analisis', 'analisis_prompt']) if (a[campo] !== undefined) cambios[campo] = a[campo];
    if (!Object.keys(cambios).length) throw new Error('No mandaste nada que cambiar (rol, restricciones, analisis, analisis_prompt)');
    if ('analisis' in cambios && typeof cambios.analisis !== 'boolean') throw new Error('«analisis» debe ser true o false');
    for (const campo of ['rol', 'restricciones', 'analisis_prompt']) if (campo in cambios && typeof cambios[campo] !== 'string') throw new Error(`«${campo}» debe ser un texto`);
    if (a.pais) {
      if (!productos.PAISES.some((p) => p[0] === a.pais)) throw new Error('Pais no valido: ' + productos.PAISES.map((p) => p[0]).join(', '));
      c.asistentePais = c.asistentePais || {};
      c.asistentePais[a.pais] = { ...(c.asistentePais[a.pais] || {}), ...cambios };
    } else c.asistente = { ...(c.asistente || {}), ...cambios };
    await productos.guardar(c, 'MCP: ' + k.nombre);
    return { pais: a.pais || 'general', cambiados: Object.keys(cambios) };
  },
  async respuestas_ver() {
    return (await respuestas.leer()).items.map((x, i) => ({ numero: i + 1, id: x.id, titulo: x.titulo, atajo: x.atajo || null, texto: x.texto, fotos: (x.fotos || []).length }));
  },
  async respuesta_guardar(a, k) {
    const c = await respuestas.leer();
    const items = copia(c.items);
    let it;
    if (a.id) { it = items.find((x) => x.id === a.id); if (!it) throw new Error('No existe un mensaje guardado con ese id (mira respuestas_ver)'); }
    else { it = { id: '', titulo: '', atajo: '', texto: '', fotos: [] }; items.push(it); }
    for (const campo of ['titulo', 'atajo', 'texto']) if (a[campo] !== undefined) it[campo] = String(a[campo]);
    if (!a.id && !String(it.texto).trim()) throw new Error('Falta el texto del mensaje');
    const g = await respuestas.guardar(items, 'MCP: ' + k.nombre);
    const x = a.id ? g.items.find((y) => y.id === a.id) : g.items[g.items.length - 1];
    return { numero: g.items.indexOf(x) + 1, id: x.id, titulo: x.titulo, atajo: x.atajo || null };
  },
  async respuesta_borrar(a, k) {
    if (a.confirmar !== true) throw new Error('Para borrar manda confirmar: true');
    const items = copia((await respuestas.leer()).items);
    const i = items.findIndex((x) => x.id === a.id);
    if (i < 0) throw new Error('No existe un mensaje guardado con ese id (mira respuestas_ver)');
    const x = items[i];
    await papelera('respuesta', x.titulo, x, k);
    items.splice(i, 1);
    await respuestas.guardar(items, 'MCP: ' + k.nombre);
    return { borrado: x.titulo, nota: 'Esta en la papelera: papelera_restaurar lo devuelve.' };
  },
  async papelera_ver() {
    return (((await store.get(PAPELERA)) || {}).items || []).map((x) => ({ id: x.id, tipo: x.tipo, nombre: x.nombre, por: x.por, ts: x.ts }));
  },
  async papelera_restaurar(a, k) {
    const v = (await store.get(PAPELERA)) || { items: [] };
    const x = (v.items || []).find((y) => y.id === a.id);
    if (!x) throw new Error('No esta en la papelera (mira papelera_ver)');
    if (x.tipo === 'flujo' || x.tipo === 'carpeta') {
      const t = copia(await flujos.leerTodo()); t.carpetas = t.carpetas || []; t.flujos = t.flujos || [];
      if (x.tipo === 'flujo') {
        if (t.flujos.length >= 60) throw new Error('Ya hay 60 flujos (el maximo)');
        const f = { ...x.dato, activo: false };
        if (t.flujos.some((y) => y.id === f.id)) f.id = crypto.randomBytes(4).toString('hex');
        if (f.carpeta && !t.carpetas.some((c) => c.id === f.carpeta)) f.carpeta = '';
        t.flujos.push(f);
      } else {
        if (t.carpetas.length >= MAX_CARPETAS) throw new Error(`Ya hay ${MAX_CARPETAS} carpetas (el maximo)`);
        const c = t.carpetas.find((y) => y.id === x.dato.carpeta.id) || (t.carpetas.push({ ...x.dato.carpeta }), x.dato.carpeta);
        t.flujos.forEach((f) => { if (x.dato.flujos.includes(f.id) && !f.carpeta) f.carpeta = c.id; });
      }
      await flujos.guardar(t, 'MCP: ' + k.nombre);
    } else if (x.tipo === 'producto') {
      const c = copia(await productos.leer()); c.items = c.items || [];
      if (c.items.some((y) => y.id === x.dato.id)) x.dato.id = '';
      c.items.push(x.dato);
      await productos.guardar(c, 'MCP: ' + k.nombre);
    } else if (x.tipo === 'respuesta') {
      const items = copia((await respuestas.leer()).items); items.push(x.dato);
      await respuestas.guardar(items, 'MCP: ' + k.nombre);
    }
    await store.set(PAPELERA, { items: v.items.filter((y) => y.id !== a.id) }, 0);
    return { restaurado: x.nombre, tipo: x.tipo, nota: x.tipo === 'flujo' ? 'Volvio APAGADO.' : undefined };
  },
  async producto_editar_prompt(a, k) {
    if (typeof a.prompt !== 'string' || !a.prompt.trim()) throw new Error('Falta el texto del prompt');
    const c = copia(await productos.leer());
    const p = (c.items || []).find((x) => x.id === a.id);
    if (!p) throw new Error('No existe un producto con ese id (mira ver_productos)');
    p.prompt = a.prompt;
    await productos.guardar(c, 'MCP: ' + k.nombre);
    return { id: p.id, nombre: p.nombre, caracteres_prompt: a.prompt.length };
  },
};

// Agrega un flujo nuevo (siempre apagado) al final, en la carpeta indicada (se crea si no existe).
async function agregarFlujo(f, carpeta, k) {
  const t = copia(await flujos.leerTodo());
  t.carpetas = t.carpetas || []; t.flujos = t.flujos || [];
  if (t.flujos.length >= 60) throw new Error('Ya hay 60 flujos (el maximo). Borra alguno desde el panel.');
  let cid = '';
  const nom = String(carpeta || '').trim().slice(0, 40);
  if (nom) {
    let c = t.carpetas.find((x) => x.id === nom || String(x.nombre).toLowerCase() === nom.toLowerCase());
    if (!c) { if (t.carpetas.length >= 20) throw new Error('Ya hay 20 carpetas (el maximo)'); c = { id: require('crypto').randomBytes(4).toString('hex'), nombre: nom }; t.carpetas.push(c); }
    cid = c.id;
  }
  const id = require('crypto').randomBytes(4).toString('hex');
  t.flujos.push({ ...f, id, activo: false, carpeta: cid });
  const v = await flujos.guardar(t, 'MCP: ' + k.nombre);
  const g = v.flujos.find((x) => x.id === id);
  if (!g) throw new Error('No se pudo guardar el flujo');
  return { id: g.id, nombre: g.nombre, activo: false, pasos: g.nodos.length, carpeta: nom || null, aviso: 'Quedo APAGADO. Revisalo en el panel y activalo con flujo_activar.' };
}

const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
const err = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

async function mensaje(m, k) {
  const id = m && m.id !== undefined ? m.id : null;
  if (!m || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return err(id, -32600, 'Peticion no valida');
  if (m.id === undefined) return null; // notificacion: no se responde
  if (m.method === 'ping') return ok(id, {});
  if (m.method === 'initialize') {
    const pedida = m.params && m.params.protocolVersion;
    return ok(id, { protocolVersion: VERSIONES.includes(pedida) ? pedida : VERSIONES[0], capabilities: { tools: {} }, serverInfo: { name: 'milchats', version: '1.1.0' },
      instructions: 'Panel de MILCHATS: lee comentarios, mensajes y pedidos, y cambia la configuracion segun los permisos de esta llave. Los cambios se aplican al instante.' });
  }
  if (m.method === 'tools/list') return ok(id, { tools: TOOLS.filter((t) => k.permisos.includes(t.permiso)).map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
  if (m.method === 'tools/call') {
    const nombre = m.params && m.params.name;
    const t = TOOLS.find((x) => x.name === nombre);
    if (!t) return err(id, -32602, 'Herramienta desconocida');
    if (!k.permisos.includes(t.permiso)) {
      await keys.registrar(k, nombre, false, 'sin permiso: ' + t.permiso).catch(() => {});
      return ok(id, { isError: true, content: [{ type: 'text', text: `Esta llave no tiene el permiso "${t.permiso}". Pide al administrador que cree otra con ese permiso.` }] });
    }
    const a = (m.params && m.params.arguments) || {};
    try {
      const r = await HERR[nombre](a, k);
      await keys.registrar(k, nombre, true, ESCRIBEN.has(t.permiso) ? JSON.stringify(r) : '').catch(() => {});
      return ok(id, { content: [{ type: 'text', text: JSON.stringify(r) }] });
    } catch (e) {
      await keys.registrar(k, nombre, false, e.message).catch(() => {});
      return ok(id, { isError: true, content: [{ type: 'text', text: corto(e.message, 300) }] });
    }
  }
  return err(id, -32601, 'Metodo no soportado');
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type, mcp-protocol-version, mcp-session-id');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Usa POST' }); }
  try {
    const ip = String((req.headers && req.headers['x-forwarded-for']) || 'x').split(',')[0].trim().slice(0, 45);
    const kf = `mcp:fallos:${ip}`;
    if (((await store.get(kf)) || 0) >= 10) return res.status(429).json({ error: 'Demasiados intentos con llave incorrecta. Espera 15 minutos.' });
    const h = (req.headers && req.headers.authorization) || '';
    const k = await keys.verificar(h.startsWith('Bearer ') ? h.slice(7).trim() : '');
    if (!k) { await store.set(kf, (((await store.get(kf)) || 0) + 1), 900); res.setHeader('WWW-Authenticate', 'Bearer'); return res.status(401).json({ error: 'Llave no valida, vencida o revocada' }); }
    // tope por llave: 60 llamadas por minuto
    const rk = `mcp:rl:${k.id}:${Math.floor(Date.now() / 60000)}`;
    const n = ((await store.get(rk)) || 0) + 1;
    await store.set(rk, n, 120);
    if (n > 60) return res.status(429).json({ error: 'Demasiadas llamadas por minuto con esta llave' });
    keys.anotarUso(k.id).catch(() => {});

    const cuerpo = typeof req.body === 'string' ? JSON.parse(req.body || 'null') : req.body;
    if (Array.isArray(cuerpo)) {
      if (cuerpo.length > 20) return res.status(400).json(err(null, -32600, 'Demasiadas peticiones juntas'));
      const r = (await Promise.all(cuerpo.map((x) => mensaje(x, k)))).filter(Boolean);
      return r.length ? res.status(200).json(r) : res.status(202).end();
    }
    const r = await mensaje(cuerpo, k);
    return r ? res.status(200).json(r) : res.status(202).end();
  } catch (e) {
    console.error('mcp', e.message);
    return res.status(400).json(err(null, -32700, 'No pude leer la peticion'));
  }
};
