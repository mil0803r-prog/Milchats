// Servidor MCP del panel (JSON-RPC sobre HTTP). Claude u otra IA entra con una llave que creas en Ajustes,
// y solo puede hacer lo que esa llave tenga marcado. Cada llamada queda en el registro.
const store = require('../lib/store');
const keys = require('../lib/apikeys');
const flujos = require('../lib/flujos');
const productos = require('../lib/productos');
const flujoia = require('../lib/flujoia');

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
    return (await store.lista('log:comentarios', 500)).filter((c) => c.texto && (!ini || c.ts >= ini)).slice(0, lim(a.limite, 20, 50))
      .map((c) => ({ id: c.comment_id, ts: c.ts, texto: corto(c.texto, 500), accion: c.accion || null, motivo: c.motivo ? corto(c.motivo, 200) : null, ...(datos ? { autor: c.autor || null } : {}) }));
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
    return ok(id, { protocolVersion: VERSIONES.includes(pedida) ? pedida : VERSIONES[0], capabilities: { tools: {} }, serverInfo: { name: 'milchats', version: '1.0.0' },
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
      await keys.registrar(k, nombre, true, ['bot', 'flujos', 'flujos_crear', 'producto'].includes(t.permiso) ? JSON.stringify(r) : '').catch(() => {});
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
