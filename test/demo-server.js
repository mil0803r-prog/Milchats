// Panel de demostracion local con datos falsos: npm run demo  ->  http://localhost:3000
process.env.DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD || 'demo';
process.env.PAGE_ACCESS_TOKEN = 'x';
process.env.DEEPSEEK_API_KEY = 'sk-demo-1234';
const http = require('http'), fs = require('fs'), path = require('path');
const store = require('../lib/store');
const panel = require('../api/panel');
const fotoApi = require('../api/foto');
const mediaApi = require('../api/media');
const zlib = require('zlib');
const fetchReal = global.fetch;
global.fetch = async (u, o) => String(o && o.body || '').includes('ENVIO Y COBERTURA') ? { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ precio: '1 unidad: $99.900 COP · 2 unidades: $159.900 COP · pagas al recibir', envio: 'Cundinamarca 2-3 días hábiles, envío gratis' }) } }] }), text: async () => '' } : String(o && o.body || '').includes('instruccion mejorada') ? { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ texto: 'Objetivo: validar de dónde es el cliente.\n1. Valida la ciudad y el departamento y a qué país pertenecen.\n2. Si la ciudad existe en varios países y no dijo el país, pregunta "¿De qué país eres?".\n3. Si es válida, envía la siguiente respuesta para su zona.\n4. Si es de Colombia, queda en el tablero de Colombia.' }) } }], usage: {} }), text: async () => '' } : String(o && o.body || '').includes('variaciones') ? { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ variaciones: ['¡Hola! 👋 ¿Desde qué ciudad nos escribes? Así te cuento todo sobre el set 🎁', 'Hola 😊 Dime de qué ciudad eres y te paso los detalles del set 🛍️', '¡Bienvenido! ¿De dónde eres? Con eso te doy toda la información del set ✨', 'Hola, qué gusto 🙌 ¿En qué ciudad estás? Te explico el set completo 🎀'] }) } }], usage: {} }), text: async () => '' } : String(u).startsWith('data:') ? fetchReal(u) : String(u).includes('/u55555') ? { ok: false, status: 400, json: async () => ({ error: { code: 10, message: 'Application does not have permission for this action' } }) } : ({ ok: true, status: 200, json: async () => ({ id: 'ok', choices: [{ message: { content: 'OK' } }], content: [{ text: 'OK' }] }) }); // sin llamar a Meta ni a las IA
const t = (m) => new Date(Date.now() - m * 60000).toISOString();
(async () => {
  const C = [
    { comment_id: 'c1', post_id: 'P_AD', autor_id: 'u12345', autor: 'María Gómez', texto: '¿Cuánto cuesta? ¿Hacen envíos a Lima?', accion: 'privado', respuesta: 'Hola María 😊 ¡Sí enviamos a Lima! Te escribo por privado con el precio.', privado: 'Hola María! Soy la asesora. El precio en Perú es S/ 129 con envío gratis y pagas al recibir 🙌', ts: t(5) },
    { comment_id: 'c2', autor: 'Carlos R.', texto: 'GANA DINERO DESDE CASA http://spam.xyz', accion: 'ocultar', oculto: true, ts: t(40) },
    { comment_id: 'c3', post_id: 'P_FOTO', autor_id: 'u30003', autor: 'Lucía P.', texto: 'Me llegó dañado y nadie me responde!!', accion: 'humano', motivo: 'Reclamo de producto dañado', ts: t(90) },
    { comment_id: 'c4', post_id: 'P_ORG', autor_id: 'u30004', autor: 'Jorge M.', texto: 'Precio en México?', accion: 'responder', respuesta: 'Hola Jorge 😊 En México está en $599 MXN, pagas al recibir. ¡Escríbenos al privado!', ts: t(200) },
  ];
  const M = [
    ['u12345', 'cliente', 'Hola, vi el video, ¿cómo funciona?', 60], ['u12345', 'bot', 'Hola! 😊 Con gusto te cuento. ¿De qué país nos escribes?', 59],
    ['u12345', 'cliente', 'De Ecuador, mi cel es 0991234567', 58], ['u12345', 'bot', 'Perfecto! En Ecuador el precio es $29 con envío gratis y pagas al recibir 🙌 ¿Te separo uno?', 57],
    ['u55555', 'cliente', 'Buenas, ¿tienen el set en rosado?', 12],
    ['u12345', 'cliente', 'Quiero devolución, llegó roto', 30], ['u12345', 'bot', 'Lamento eso 🙏 Una asesora te escribirá enseguida.', 29],
  ];
  C.push(
    { comment_id: 'c5', autor_id: 'u30005', autor: 'Ana Torres', texto: 'Quiero uno, ¿cómo pago?', accion: 'responder', respuesta: 'Hola Ana 😊 Pagas al recibir. Te escribo por privado.', ts: t(300) },
    { comment_id: 'c6', autor_id: 'u30006', autor: 'Pedro Ruiz', texto: 'info', accion: 'ignorar', motivo: 'Respuesta automatica apagada', ts: t(320) },
    { comment_id: 'c7', autor_id: 'u30007', autor: 'Sofía Vega', texto: 'Me encanta 😍', accion: 'ignorar', ts: t(400) },
    { comment_id: 'c8', autor_id: 'u30008', autor: 'Diego Paz', texto: '¿Hay en color negro?', accion: 'manual', respuesta: 'Sí, Diego, en negro y rosado 😊', manual: true, por: 'Ana', ts: t(500) },
    { comment_id: 'c9', autor_id: 'u30009', autor: 'Rosa Quispe', texto: '¿Cuánto cuesta el set?', accion: 'error', respuesta: '', motivo: 'Meta no le da permiso a la app para esta acción||Falta aprobar el permiso (pages_manage_engagement para responder, pages_read_user_content para leer comentarios). Revisa la sección Revisión de la app en Meta.||(#200) Requires pages_manage_engagement permission', ts: t(15) },
    { comment_id: 'c10', autor_id: 'u30010', autor: 'Marco Rivas', texto: 'precio', accion: 'error', respuesta: '', motivo: 'El acceso de la página a Facebook venció o no es válido||Genera otro token de la página en Meta y pégalo en Vercel como PAGE_ACCESS_TOKEN. Después haz Redeploy.||(#190) Error validating access token: Session has expired', ts: t(9) },
    { comment_id: 'c11', autor_id: 'u30011', autor: 'Lucía Torres', texto: '(comentario sin texto: foto, sticker o gif)', accion: 'ignorar', motivo: 'El comentario no trae texto (foto, sticker o gif), así que el bot no lo contesta.', ts: t(5) });
  const likes = { c1: 'si', c4: 'si', c5: 'si', c3: 'error: (#200) Permissions error' };
  for (const c of C) if (likes[c.comment_id]) c.me_gusta = likes[c.comment_id];
  const meta = require('../lib/meta');
  meta.darMeGusta = async () => { await new Promise((r) => setTimeout(r, 120)); };
  meta.responderComentario = async () => { await new Promise((r) => setTimeout(r, 120)); };
  meta.mensajePrivadoDesdeComentario = async () => { await new Promise((r) => setTimeout(r, 120)); };
  for (const c of C.reverse()) await store.push('log:comentarios', c);
  for (const [psid, rol, texto, m] of M) await store.push('log:mensajes', { psid, rol, texto, ts: t(m) });
  // audio y foto de ejemplo (un tono y un degradado generados aqui)
  const wav = (() => { const n = 8000 * 2, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 8000 * 2 * Math.PI * 440) * 4000), 44 + i * 2); return b; })();
  const png = (() => { const w = 240, h = 160, raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = 240 - x / 2; raw[o + 1] = 120 + y / 3; raw[o + 2] = 160 + x / 4; } } const crc = (buf) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let r = 0xffffffff; for (const x of buf) r = t[(r ^ x) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; }; const ch = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32LE(0); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l.subarray(0, 0), (() => { const a = Buffer.alloc(4); a.writeUInt32BE(d.length); return a; })(), td, c]); }; const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ihdr), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]); })();
  await store.set('media:aaaaaaaaaaaaaaaa', { tipo: 'audio', mime: 'audio/wav', b64: wav.toString('base64') }, 3600);
  await store.set('media:bbbbbbbbbbbbbbbb', { tipo: 'imagen', mime: 'image/png', b64: png.toString('base64') }, 3600);
  await store.push('log:mensajes', { psid: 'u12345', rol: 'cliente', texto: '[[m:audio:aaaaaaaaaaaaaaaa]] Hola, quiero el set de llave y corazón. Estoy en Lima, ¿cuánto cuesta el envío?', ts: t(5) });
  await store.push('log:mensajes', { psid: 'u12345', rol: 'bot', texto: 'Claro María 😊 En Lima el envío es gratis y pagas al recibir. ¿Me confirmas tu dirección?', ts: t(4) });
  await store.push('log:mensajes', { psid: 'u12345', rol: 'cliente', texto: '[[m:imagen:bbbbbbbbbbbbbbbb]]', ts: t(2) });
  await store.set('humano:u12345', 1, 3600);
  await store.set('ubic:u30003', { nombre: 'Colombia', ciudad: 'Medellín', departamento: 'Antioquia' }, 3600);
  await store.set('ubic:u12345', { pais: 'ecuador', nombre: 'Ecuador', bandera: '🇪🇨', ciudad: 'quito' }, 3600);
  const ini = (o) => ({ id: 'n1', tipo: 'inicio', x: 40, y: 150, modo: 'palabra', palabras: ['precio', 'cuánto cuesta'], canal: 'ambos', ...o });
  const apik = require('../lib/apikeys');
  const kd = await apik.crear({ nombre: 'Claude de la oficina', permisos: ['leer_config', 'leer_comentarios', 'bot', 'flujos'], dias: 90 }, 'Administrador');
  await apik.crear({ nombre: 'Lectura para contador', permisos: ['leer_pedidos'], dias: 30 }, 'Administrador');
  await store.push('log:mcp', { ts: new Date().toISOString(), llave: 'a', nombre: 'Claude de la oficina', herramienta: 'bot_encender_apagar', ok: true, detalle: '{"botActivo":false}' });
  await store.push('log:mcp', { ts: new Date().toISOString(), llave: 'b', nombre: 'Lectura para contador', herramienta: 'bot_encender_apagar', ok: false, detalle: 'sin permiso: bot' });
  await store.set('config:flujos', { version: 2, carpetas: [{ id: 'k1', nombre: 'Colombia' }, { id: 'k2', nombre: 'Perú' }], flujos: [
    { id: 'col', nombre: 'Colombia: bienvenida', carpeta: 'k1', activo: true, nodos: [
      ini({ modo: 'tablero', tablero: 'colombia', palabras: [] }),
      { id: 'n2', tipo: 'mensaje', x: 330, y: 60, texto: '¡Qué bien, {nombre}! Atendemos {ciudad}, {pais} con pago contra entrega 🏠' },
      { id: 'n3', tipo: 'media', x: 330, y: 250, medio: 'imagen', url: 'https://ejemplo.com/set.jpg', texto: 'Así luce 😍' },
      { id: 'n4', tipo: 'pregunta', x: 620, y: 60, texto: '¿Cuántas unidades quieres?', variable: 'cantidad' },
      { id: 'n5', tipo: 'condicion', x: 910, y: 60, palabras: ['dos', '2'] },
      { id: 'n6', tipo: 'tablero', x: 1200, y: 10, destino: 'col:potencial' },
      { id: 'n7', tipo: 'ia', x: 1200, y: 230, instrucciones: 'Precios de Colombia en pesos. Pide nombre, dirección y ciudad.' },
    ], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }, { de: 'n2', puerto: '', a: 'n3' }, { de: 'n3', puerto: '', a: 'n4' }, { de: 'n4', puerto: '', a: 'n5' }, { de: 'n5', puerto: 'si', a: 'n6' }, { de: 'n5', puerto: 'no', a: 'n7' }] },
    { id: 'peru', nombre: 'Perú: bienvenida', carpeta: 'k2', activo: false, nodos: [ini({ modo: 'tablero', tablero: 'peru', palabras: [] })], enlaces: [] },
    { id: 'precio', nombre: 'Precio', carpeta: '', activo: true, nodos: [ini(), { id: 'n2', tipo: 'mensaje', x: 330, y: 150, texto: 'Hola {nombre} 😊 Ya te paso el precio.' }], enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] },
  ] }, 0);
  // perfiles de ejemplo (foto de prueba generada en local)
  const foto = (c) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="${c}"/><circle cx="40" cy="32" r="14" fill="#fff"/><path d="M12 80c4-22 20-30 28-30s24 8 28 30z" fill="#fff"/></svg>`);
  await store.set('perfil:u12345', { nombre: 'María Fernanda Quispe', foto: foto('#f59e0b') }, 3600);
  await store.set('perfil:u12345', { nombre: 'Carlos Mendoza', foto: foto('#10b981') }, 3600);
  const mes = new Date().toISOString().slice(0, 7);
  await store.set('config:productos', { items: [
    { id: 'p_aaaaaaaaaa', nombre: 'Set Llave & Corazón', activo: true, alias: ['cajita', 'set llave', 'regalo'], resumen: 'Pulsera con dije de llave y corazón, ideal para regalar a quien más quieres.', beneficios: '- Acero inoxidable\n- Ajustable', incluye: 'Pulsera + caja de regalo', uso: '', precios: [{ pais: 'peru', texto: '1 unidad S/ 89 · 2 unidades S/ 150' }, { pais: 'ecuador', texto: '$19' }], envio: [{ pais: 'peru', texto: '2 a 4 días en Lima' }], pago: 'Pago contra entrega', garantia: '30 días', faq: [{ p: '¿Es de acero?', r: 'Sí, acero inoxidable.' }], objeciones: [], no_decir: '', enlace: '', prompt: 'PRODUCTO: Set Llave & Corazón\n\nBENEFICIOS CLAVE: ...', mensajes: null },
    { id: 'p_bbbbbbbbbb', nombre: 'Reloj Lunar', activo: false, alias: ['reloj'], resumen: 'Reloj elegante con fase lunar.', beneficios: '', incluye: '', uso: '', precios: [{ pais: 'mexico', texto: '$699 MXN' }], envio: [], pago: '', garantia: '', faq: [], objeciones: [], no_decir: '', enlace: '', prompt: '', mensajes: 1 },
  ], respuesta: { mensajes: 3, max_chars: 280, modo: 'hasta' }, por: 'Administrador', ts: new Date().toISOString() }, 0);
  await store.set('uso:ia', { deepseek: { llamadas: 342, errores: 2, entrada: 410500, salida: 61200, ultimo: new Date().toISOString(), meses: { [mes]: { llamadas: 128, errores: 1, entrada: 152000, salida: 23400 } }, ultimoError: { msg: 'DeepSeek 402: Insufficient Balance', ts: new Date().toISOString() } } }, 0);
  process.env.PAGE_ID = 'DEMO-PRINCIPAL'; process.env.META_APP_ID = '1134139459228899'; process.env.META_APP_SECRET = 'demo';
  const paginasLib = require('../lib/paginas');
  await paginasLib.guardarPrincipal({ nombre: 'MilStore', foto: '' });
  await paginasLib.agregar({ id: 'DEMO-P2', nombre: 'Tienda Dos', token: 'x', bm: { id: 'B2', nombre: 'Mil Store BM 2' }, por: 'Administrador' });
  process.env.OPENAI_API_KEY = 'sk-demo-BroA';
  const dias = {}; [0.01, 0.03, 0.02, 0.05, 0.04, 0.02, 0.06, 0.03, 0.07, 0.05, 0.04, 0.08, 0.06, 0.09].forEach((g, i) => { dias[new Date(Date.now() - (13 - i) * 86400000).toISOString().slice(0, 10)] = { llamadas: Math.round(g * 400), gasto: g }; });
  await store.set('uso:ia', { openai: { llamadas: 412, errores: 0, entrada: 1700000, salida: 260000, gasto: 0.65, desde: new Date(Date.now() - 38 * 86400000).toISOString(), dias, ultimo: new Date().toISOString(), meses: { [mes]: { llamadas: 412, errores: 0, entrada: 1700000, salida: 260000, gasto: 0.65 } } } }, 0);
  await store.set('config:ia', { orden: ['openai'], p: { openai: { model: 'gpt-6-luna', limite: { usd: 1, alerta: 80 }, credito: { monto: 5, base: 0, ts: new Date(Date.now() - 6 * 864e5).toISOString() } } } }, 0);
  const auth = require('../lib/auth');
  await auth.agregar({ nombre: 'Ana Pérez', usuario: 'ana', password: 'ana-clave-123', rol: 'agente' });
  await auth.agregar({ nombre: 'Luis Soto', usuario: 'luis', password: 'luis-clave-123', rol: 'admin' });
  // Un cliente que moviste a mano a "Venta finalizada" en el Tablero (sin pedido guardado): tambien sale en Pedidos.
  await store.push('log:mensajes', { psid: 'u77001', rol: 'cliente', texto: 'Listo, ya hice el pago. Mi cel es 3243906685, soy de Bogotá', ts: t(30) });
  await require('../lib/tablero').mover('u77001', 'venta');
  await store.push('log:pedidos', { psid: 'u12345', nombre: 'Ana Torres', telefono: '+51 987654321', pais: 'Perú', ciudad: 'Lima', direccion: 'Av. Arequipa 123, ref. frente al parque', producto: 'Producto X', cantidad: 2, total: 'S/ 229', ts: t(15) });
  await store.push('log:avisos', { texto: 'Cliente necesita humano. PSID u12345. Motivo: devolución', ts: t(29) });
  // publicaciones de ejemplo: anuncio en video, video organico, foto organica
  await store.set('post:P_AD', { origen: 'anuncio', medio: 'video', url: 'https://facebook.com/ad', texto: 'Video del set', ts: Date.now() }, 0);
  await store.set('post:P_ORG', { origen: 'organico', medio: 'video', url: '', texto: 'Video organico', ts: Date.now() }, 0);
  await store.set('post:P_FOTO', { origen: 'organico', medio: 'foto', url: '', texto: 'Foto', ts: Date.now() }, 0);
  await store.set('ads:estado', { ok: true, ts: new Date().toISOString(), publicaciones: 3, leidos: 5, nuevos: 1 }, 0);
  await store.push('log:avisos', { texto: 'Cliente necesita humano. PSID u12345. Motivo: La información del negocio no incluye precios ni cobertura para Colombia.. Ultimo mensaje: Gama cundinamarca\u2063{"tipo":"humano","psid":"u12345","donde":"faq","pregunta":"Gama cundinamarca"}', ts: t(2) });
  await store.push('log:avisos', { texto: '🇵🇪 María Gómez entró al tablero de Perú (Lima).\u2063{"tipo":"pais","psid":"u12345","pais":"peru","titulo":"🇵🇪 Nuevo cliente de Perú"}', ts: t(40) });
  await store.push('log:avisos', { texto: '🇨🇴 Jorge M. entró al tablero de Colombia (Bogotá).\u2063{"tipo":"pais","psid":"u30004","pais":"colombia","titulo":"🇨🇴 Nuevo cliente de Colombia"}', ts: t(38) });
  await store.push('log:avisos', { texto: '🇬🇹 Lucía P. entró al tablero de Guatemala (Petén).\u2063{"tipo":"pais","psid":"u30003","pais":"guatemala","titulo":"🇬🇹 Nuevo cliente de Guatemala"}', ts: t(36) });
  await store.push('log:avisos', { texto: 'Cliente necesita humano. PSID u12345. Motivo: pregunta por la garantía. Ultimo mensaje: ¿Cuánto dura la garantía?\u2063{"tipo":"humano","psid":"u12345","donde":"faq","pregunta":"¿Cuánto dura la garantía?"}', ts: t(25) });
  await store.push('log:avisos', { texto: 'Nuevo pedido: {"producto":"Set Llave y Corazón","cantidad":2}\u2063{"tipo":"pedido","psid":"u12345"}', ts: t(20) });
  await store.push('log:avisos', { texto: 'No se pudo responder un comentario (123_456): Facebook no deja responder a esta persona o a este comentario\u2063{"tipo":"error","comment_id":"123_456"}', ts: t(15) });
  await store.push('log:avisos', { texto: 'El cliente u12345 envió una foto. Revísalo en el panel (Messenger).\u2063{"tipo":"archivo","psid":"u12345"}', ts: t(10) });
  http.createServer(async (req, res) => {
    if (req.url.startsWith('/api/media')) {
      req.query = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
      res.status = (c) => { res.statusCode = c; return res; };
      return mediaApi(req, res);
    }
    if (req.url.startsWith('/api/foto')) {
      req.query = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
      res.status = (c) => { res.statusCode = c; return res; };
      return fotoApi(req, res);
    }
    if (req.url.startsWith('/api/panel')) {
      let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
        req.body = b; res.status = (c) => { res.statusCode = c; return res; };
        res.json = (o) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
        res.end0 = res.end; panel(req, res);
      });
    } else {
      const base=path.join(__dirname,'../public'); const u=(req.url||'/').split('?')[0];
      const f=path.join(base,u==='/'||u==='/panel'?'panel.html':u);
      const types={'.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.webmanifest':'application/manifest+json','.html':'text/html','.js':'text/javascript'};
      if(f.startsWith(base)&&fs.existsSync(f)&&fs.statSync(f).isFile()){res.setHeader('content-type',types[path.extname(f)]||'text/html');res.end(fs.readFileSync(f))}
      else{res.setHeader('content-type','text/html');res.end(fs.readFileSync(path.join(base,'panel.html')))}; }
  }).listen(3000, () => console.log('Panel demo en http://localhost:3000  (contraseña: demo)'));
})();
