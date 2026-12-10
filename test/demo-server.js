// Panel de demostracion local con datos falsos: npm run demo  ->  http://localhost:3000
process.env.DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD || 'demo';
process.env.PAGE_ACCESS_TOKEN = 'x';
process.env.DEEPSEEK_API_KEY = 'sk-demo-1234';
const http = require('http'), fs = require('fs'), path = require('path');
const store = require('../lib/store');
const panel = require('../api/panel');
const fotoApi = require('../api/foto');
const fetchReal = global.fetch;
global.fetch = async (u) => String(u).startsWith('data:') ? fetchReal(u) : String(u).includes('/u55555') ? { ok: false, status: 400, json: async () => ({ error: { code: 10, message: 'Application does not have permission for this action' } }) } : ({ ok: true, status: 200, json: async () => ({ id: 'ok', choices: [{ message: { content: 'OK' } }], content: [{ text: 'OK' }] }) }); // sin llamar a Meta ni a las IA
const t = (m) => new Date(Date.now() - m * 60000).toISOString();
(async () => {
  const C = [
    { comment_id: 'c1', autor_id: 'u12345', autor: 'María Gómez', texto: '¿Cuánto cuesta? ¿Hacen envíos a Lima?', accion: 'privado', respuesta: 'Hola María 😊 ¡Sí enviamos a Lima! Te escribo por privado con el precio.', privado: 'Hola María! Soy la asesora. El precio en Perú es S/ 129 con envío gratis y pagas al recibir 🙌', ts: t(5) },
    { comment_id: 'c2', autor: 'Carlos R.', texto: 'GANA DINERO DESDE CASA http://spam.xyz', accion: 'ocultar', oculto: true, ts: t(40) },
    { comment_id: 'c3', autor: 'Lucía P.', texto: 'Me llegó dañado y nadie me responde!!', accion: 'humano', motivo: 'Reclamo de producto dañado', ts: t(90) },
    { comment_id: 'c4', autor: 'Jorge M.', texto: 'Precio en México?', accion: 'responder', respuesta: 'Hola Jorge 😊 En México está en $599 MXN, pagas al recibir. ¡Escríbenos al privado!', ts: t(200) },
  ];
  const M = [
    ['u12345', 'cliente', 'Hola, vi el video, ¿cómo funciona?', 60], ['u12345', 'bot', 'Hola! 😊 Con gusto te cuento. ¿De qué país nos escribes?', 59],
    ['u12345', 'cliente', 'De Ecuador', 58], ['u12345', 'bot', 'Perfecto! En Ecuador el precio es $29 con envío gratis y pagas al recibir 🙌 ¿Te separo uno?', 57],
    ['u55555', 'cliente', 'Buenas, ¿tienen el set en rosado?', 12],
    ['u99887', 'cliente', 'Quiero devolución, llegó roto', 30], ['u99887', 'bot', 'Lamento eso 🙏 Una asesora te escribirá enseguida.', 29],
  ];
  for (const c of C.reverse()) await store.push('log:comentarios', c);
  for (const [psid, rol, texto, m] of M) await store.push('log:mensajes', { psid, rol, texto, ts: t(m) });
  await store.set('humano:u99887', 1, 3600);
  await store.set('config:flujos', { flujos: [
    { id: 'f1', nombre: 'Precio', palabras: ['precio', 'cuánto cuesta', 'valor'], canal: 'ambos', respuesta: 'Hola {nombre} 😊 Ya te paso el precio.\n---\n¿Desde qué ciudad nos escribes?', privado: 'Hola {nombre}, te escribo por aquí 📩', activo: true },
    { id: 'f2', nombre: 'Garantía', palabras: ['garantía', 'garantia', 'devolución'], canal: 'mensajes', respuesta: 'Sí, tu compra tiene garantía.', privado: '', activo: true },
  ] }, 0);
  // perfiles de ejemplo (foto de prueba generada en local)
  const foto = (c) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="${c}"/><circle cx="40" cy="32" r="14" fill="#fff"/><path d="M12 80c4-22 20-30 28-30s24 8 28 30z" fill="#fff"/></svg>`);
  await store.set('perfil:u12345', { nombre: 'María Fernanda Quispe', foto: foto('#f59e0b') }, 3600);
  await store.set('perfil:u99887', { nombre: 'Carlos Mendoza', foto: foto('#10b981') }, 3600);
  const mes = new Date().toISOString().slice(0, 7);
  await store.set('uso:ia', { deepseek: { llamadas: 342, errores: 2, entrada: 410500, salida: 61200, ultimo: new Date().toISOString(), meses: { [mes]: { llamadas: 128, errores: 1, entrada: 152000, salida: 23400 } }, ultimoError: { msg: 'DeepSeek 402: Insufficient Balance', ts: new Date().toISOString() } } }, 0);
  const auth = require('../lib/auth');
  await auth.agregar({ nombre: 'Ana Pérez', usuario: 'ana', password: 'ana-clave-123', rol: 'agente' });
  await auth.agregar({ nombre: 'Luis Soto', usuario: 'luis', password: 'luis-clave-123', rol: 'admin' });
  await store.push('log:pedidos', { nombre: 'Ana Torres', telefono: '+51 987654321', pais: 'Perú', ciudad: 'Lima', direccion: 'Av. Arequipa 123, ref. frente al parque', producto: 'Producto X', cantidad: 2, total: 'S/ 229', ts: t(15) });
  await store.push('log:avisos', { texto: 'Cliente necesita humano. PSID u99887. Motivo: devolución', ts: t(29) });
  http.createServer(async (req, res) => {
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
      const types={'.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.webmanifest':'application/manifest+json','.html':'text/html'};
      if(f.startsWith(base)&&fs.existsSync(f)&&fs.statSync(f).isFile()){res.setHeader('content-type',types[path.extname(f)]||'text/html');res.end(fs.readFileSync(f))}
      else{res.setHeader('content-type','text/html');res.end(fs.readFileSync(path.join(base,'panel.html')))}; }
  }).listen(3000, () => console.log('Panel demo en http://localhost:3000  (contraseña: demo)'));
})();
