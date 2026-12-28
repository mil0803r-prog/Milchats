// Varias paginas (BM): datos separados por pagina, token propio, Conectar con Facebook y selector del panel.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.PAGE_ID = 'PRINCIPAL';
process.env.PAGE_ACCESS_TOKEN = 'TOKEN-PRINCIPAL';
process.env.META_APP_ID = '1234';
process.env.META_APP_SECRET = 'secreto-app';
delete process.env.META_LOGIN_CONFIG_ID;
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_KEY;
delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN;

const store = require('../lib/store');
const meta = require('../lib/meta');
const paginas = require('../lib/paginas');
const comentarios = require('../lib/comentarios');
const fotoLib = require('../lib/foto');
const bot = require('../lib/bot');
const panel = require('../api/panel');
const callback = require('../api/fb/callback');

// ---- Facebook simulado ----
const llamadas = [];
const J = (o, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => o, text: async () => JSON.stringify(o) });
global.fetch = async (u, o = {}) => {
  u = String(u); const metodo = o.method || 'GET';
  const q = new URL(u).searchParams, ruta = new URL(u).pathname.replace(/^\/v21\.0/, '');
  const cuerpo = o.body ? new URLSearchParams(String(o.body)) : null;
  llamadas.push({ ruta, metodo, token: q.get('access_token') || (cuerpo && cuerpo.get('access_token')) || '', campos: cuerpo && cuerpo.get('subscribed_fields') });
  if (ruta === '/oauth/access_token') return J({ access_token: q.get('grant_type') === 'fb_exchange_token' ? 'USER-LARGO' : 'USER-CORTO' });
  if (ruta === '/me') return J({ name: 'Dario' });
  if (ruta === '/me/accounts') return J({ data: [{ id: 'P2', name: 'Tienda Dos', access_token: 'TOK-P2', picture: { data: { url: 'https://x/p2.jpg' } }, business: { id: 'B2', name: 'BM Dos' } }, { id: 'PRINCIPAL', name: 'MilStore', access_token: 'TOK-X' }] });
  if (ruta === '/me/businesses') return J({ data: [{ id: 'B3', name: 'BM Tres' }] });
  if (ruta === '/B3/owned_pages') return J({ data: [{ id: 'P3', name: 'Tienda Tres' }] });   // sin token: se pide aparte
  if (ruta === '/B3/client_pages') return J({ data: [] });
  if (ruta === '/P3') return J({ access_token: 'TOK-P3', id: 'P3', name: 'Tienda Tres' });
  if (ruta === '/P2') return J({ id: 'P2', name: 'Tienda Dos' });
  if (ruta === '/PRINCIPAL') return J({ id: 'PRINCIPAL', name: 'MilStore' });
  if (/\/subscribed_apps$/.test(ruta)) return metodo === 'POST' ? J({ success: true }) : J({ data: [{ id: '1234', subscribed_fields: ['messages', 'messaging_postbacks', 'message_echoes', 'feed'] }] });
  if (ruta.endsWith('/messages')) return J({ message_id: 'm' });
  return J({ error: { message: 'ruta no simulada ' + ruta } }, false);
};

const m = (pageId, id, mid, texto) => ({ object: 'page', entry: [{ id: pageId, messaging: [{ sender: { id }, recipient: { id: pageId }, message: { mid, text: texto } }] }] });
async function call(method, body, token, pagina) {
  let status = 200, data;
  const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel({ method, body, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(pagina ? { 'x-pagina': pagina } : {}), host: 'milchats.vercel.app' } }, res);
  return { status, data };
}
const ultimoToken = () => { const l = llamadas.filter((x) => x.ruta === '/me/messages'); return l.length ? l[l.length - 1].token : ''; };

(async () => {
  // ---- sin paginas extra todo sigue como siempre: cualquier id cae en la principal
  await bot.procesar(m('LO-QUE-SEA', 'U0', 'z0', 'hola'));
  assert((await store.lista('log:mensajes', 10)).some((x) => x.psid === 'U0'), 'con una sola pagina nada cambia');

  // ---- aislamiento de datos y token por pagina
  await paginas.agregar({ id: 'P2', nombre: 'Tienda Dos', token: 'TOK-P2', bm: { id: 'B2', nombre: 'BM Dos' }, por: 'test' });
  await store.set('hist:U1', ['principal'], 3600);
  await store.set('config:ia', { orden: ['openai'], p: {} }, 0);
  await paginas.correr('P2', async () => {
    assert.strictEqual(await store.get('hist:U1'), null, 'P2 no ve los datos de la principal');
    await store.set('hist:U1', ['p2'], 3600);
    await store.push('log:avisos', { texto: 'aviso de P2', ts: new Date().toISOString() });
    assert.deepStrictEqual((await store.get('config:ia')).orden, ['openai'], 'la IA es de toda la cuenta');
    assert.strictEqual(await store.primeraVez('mid:1', 60), true);
  });
  assert.deepStrictEqual(await store.get('hist:U1'), ['principal']);
  assert(!(await store.lista('log:avisos', 50)).some((a) => a.texto === 'aviso de P2'), 'los avisos de P2 no salen en la principal');
  await paginas.correr('P2', async () => {
    assert.strictEqual(await store.primeraVez('mid:1', 60), false);
    assert((await store.lista('log:avisos', 50)).some((a) => a.texto === 'aviso de P2'));
  });
  assert.strictEqual(await store.primeraVez('mid:1', 60), true, 'la misma clave en la principal es otra');

  // configuracion propia por pagina (producto, bienvenida...)
  await paginas.correr('P2', () => comentarios.guardar({ venta: { bienvenida: 'Bienvenido a Tienda Dos' } }, 'test'));
  await comentarios.guardar({ venta: { bienvenida: 'Bienvenido a MilStore' } }, 'test');
  assert.strictEqual((await comentarios.leer()).venta.bienvenida, 'Bienvenido a MilStore');
  assert.strictEqual(await paginas.correr('P2', async () => (await comentarios.leer()).venta.bienvenida), 'Bienvenido a Tienda Dos');

  // ---- el webhook usa la pagina y el token de cada evento
  llamadas.length = 0;
  await bot.procesar(m('P2', 'U9', 'k1', 'hola'));
  assert.strictEqual(ultimoToken(), 'TOK-P2', 'responde con el token de la pagina 2');
  await bot.procesar(m('PRINCIPAL', 'U8', 'k2', 'hola'));
  assert.strictEqual(ultimoToken(), 'TOKEN-PRINCIPAL');
  const enP2 = await paginas.correr('P2', () => store.lista('log:mensajes', 50));
  const enPr = await store.lista('log:mensajes', 50);
  assert(enP2.some((x) => x.psid === 'U9' && x.texto === 'Bienvenido a Tienda Dos' && x.rol === 'bot'));
  assert(!enP2.some((x) => x.psid === 'U8') && !enPr.some((x) => x.psid === 'U9'), 'cada pagina ve solo lo suyo');
  assert(enPr.some((x) => x.psid === 'U8' && x.texto === 'Bienvenido a MilStore'));
  llamadas.length = 0;
  await bot.procesar(m('P-DESCONOCIDA', 'U7', 'k3', 'hola'));
  assert.strictEqual(llamadas.length, 0, 'una pagina no conectada se ignora');

  // ---- fotos y archivos: enlace firmado con la pagina
  const uP2 = await paginas.correr('P2', async () => fotoLib.url('U9'));
  assert(uP2.includes('&p=P2'));
  const sig = new URL('http://x' + uP2).searchParams.get('s');
  assert(fotoLib.verificar('U9', sig, 'P2') && !fotoLib.verificar('U9', sig, '') && !fotoLib.verificar('U9', sig, 'OTRA'));
  assert(!fotoLib.url('U9').includes('&p='), 'la principal no cambia');

  // ---- panel: selector de pagina
  const adm = (await call('POST', { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  let r = await call('GET', undefined, adm);
  assert.strictEqual(r.data.paginaActual, 'PRINCIPAL');
  assert.deepStrictEqual(r.data.paginas.map((p) => [p.id, p.principal]), [['PRINCIPAL', true], ['P2', false]]);
  assert(!JSON.stringify(r.data).includes('TOK-P2'), 'el panel nunca recibe tokens');
  assert(r.data.mensajes.some((x) => x.psid === 'U8') && !r.data.mensajes.some((x) => x.psid === 'U9'));
  r = await call('GET', undefined, adm, 'P2');
  assert.strictEqual(r.data.paginaActual, 'P2');
  assert(r.data.mensajes.some((x) => x.psid === 'U9') && !r.data.mensajes.some((x) => x.psid === 'U8'));
  assert.strictEqual(r.data.cfgComentarios.cfg.venta.bienvenida, 'Bienvenido a Tienda Dos');
  r = await call('GET', undefined, adm, 'NOEXISTE');
  assert.strictEqual(r.status, 400); assert.strictEqual(r.data.paginaInvalida, true);
  assert.strictEqual((await call('GET', undefined, adm, 'PRINCIPAL')).data.paginaActual, 'PRINCIPAL');
  // apagar el bot de una pagina no apaga el de la otra
  await call('POST', { accion: 'bot_estado', activo: false }, adm, 'P2');
  assert.strictEqual((await call('GET', undefined, adm, 'P2')).data.botActivo, false);
  assert.strictEqual((await call('GET', undefined, adm)).data.botActivo, true);
  await call('POST', { accion: 'bot_estado', activo: true }, adm, 'P2');
  // el login funciona aunque el selector tenga una pagina vieja
  assert((await call('POST', { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' }, undefined, 'NOEXISTE')).data.token);

  // ---- Conectar con Facebook
  r = await call('GET', undefined, adm);
  assert.strictEqual(r.data.fb.listo, true); assert.strictEqual(r.data.fb.redirect, 'https://milchats.vercel.app/api/fb/callback'); assert.strictEqual(r.data.fb.bd, true);
  r = await call('POST', { accion: 'fb_login_url' }, adm);
  const url = new URL(r.data.url);
  assert.strictEqual(url.host, 'www.facebook.com');
  assert.strictEqual(url.searchParams.get('client_id'), '1234');
  assert.strictEqual(url.searchParams.get('redirect_uri'), 'https://milchats.vercel.app/api/fb/callback');
  assert(url.searchParams.get('scope').includes('pages_messaging') && url.searchParams.get('scope').includes('business_management'));
  const state = url.searchParams.get('state');

  async function volverDeFacebook(query) {
    let loc = '', status = 0;
    const res = { setHeader(k, v) { if (k === 'Location') loc = v; }, status(c) { status = c; return res; }, end() { return res; } };
    await callback({ query, headers: { host: 'milchats.vercel.app' } }, res);
    return { status, loc: new URL(loc) };
  }
  let v = await volverDeFacebook({ state: 'a'.repeat(36), code: 'x' });
  assert.strictEqual(v.loc.searchParams.get('fb'), 'error', 'state inventado');
  v = await volverDeFacebook({ state, error: 'access_denied', error_description: 'Cancelaste' });
  assert.strictEqual(v.loc.searchParams.get('fb'), 'error');
  r = await call('POST', { accion: 'fb_login_url' }, adm);
  const state2 = new URL(r.data.url).searchParams.get('state');
  llamadas.length = 0;
  v = await volverDeFacebook({ state: state2, code: 'CODIGO' });
  const nonce = v.loc.searchParams.get('fb');
  assert(/^[a-f0-9]{36}$/.test(nonce), 'vuelve al panel con un codigo para elegir paginas: ' + v.loc);
  assert.strictEqual(v.loc.pathname, '/panel'); assert.strictEqual(v.status, 302);
  assert(llamadas.some((x) => x.ruta === '/oauth/access_token' && x.token === ''), 'pidio el token');
  assert.strictEqual(llamadas.filter((x) => x.ruta === '/oauth/access_token').length, 2, 'token corto y token largo');
  v = await volverDeFacebook({ state: state2, code: 'CODIGO' });
  assert.strictEqual(v.loc.searchParams.get('fb'), 'error', 'el state se usa una sola vez');

  r = await call('POST', { accion: 'fb_candidatas', nonce }, adm);
  assert.strictEqual(r.data.persona, 'Dario');
  assert.deepStrictEqual(r.data.paginas.map((p) => [p.id, p.ya]).sort(), [['P2', true], ['P3', false], ['PRINCIPAL', true]].sort());
  assert(!JSON.stringify(r.data).includes('TOK-P'), 'las candidatas no traen tokens');
  assert.strictEqual(r.data.paginas.find((p) => p.id === 'P3').bm.nombre, 'BM Tres', 'trae el BM de cada pagina');
  assert.strictEqual((await call('POST', { accion: 'fb_candidatas', nonce }, undefined)).status, 401);
  assert.strictEqual((await call('POST', { accion: 'fb_candidatas', nonce: 'b'.repeat(36) }, adm)).status, 400);

  // ---- conectar pegando un token (sin la ventana de inicio de sesion)
  llamadas.length = 0;
  r = await call('POST', { accion: 'fb_token', token: 'EAAxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx' }, adm);
  assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert(/^[a-f0-9]{36}$/.test(r.data.nonce));
  assert(llamadas.some((x) => x.ruta === '/oauth/access_token'), 'cambia el token por uno largo');
  assert(!JSON.stringify(r.data).includes('EAAxxx'), 'no devuelve el token');
  const nonceTk = r.data.nonce;
  r = await call('POST', { accion: 'fb_candidatas', nonce: nonceTk }, adm);
  assert.deepStrictEqual(r.data.paginas.map((p) => p.id).sort(), ['P2', 'P3', 'PRINCIPAL']);
  assert.strictEqual((await call('POST', { accion: 'fb_token', token: 'corto' }, adm)).status, 400, 'token invalido');
  assert.strictEqual((await call('POST', { accion: 'fb_token', token: 'EAA con espacios dentro del texto que no es un token valido nada' }, adm)).status, 400);
  assert.strictEqual((await call('POST', { accion: 'fb_token', token: 'EAAxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx' }, undefined)).status, 401);

  llamadas.length = 0;
  r = await call('POST', { accion: 'fb_conectar', nonce, ids: ['P3', 'PRINCIPAL', 'NOESTA'] }, adm);
  const res3 = r.data.resultados.find((x) => x.id === 'P3');
  assert(res3.ok && res3.suscrita, JSON.stringify(res3));
  const resPr = r.data.resultados.find((x) => x.id === 'PRINCIPAL');
  assert(resPr.ok, 'la principal TAMBIEN se reconecta: ' + JSON.stringify(resPr));
  const tokNuevo = await paginas.tokenDe('PRINCIPAL');
  assert.notStrictEqual(tokNuevo, 'TOKEN-PRINCIPAL', 'el acceso nuevo de Facebook reemplaza al de Vercel');
  assert.strictEqual(await paginas.correr('PRINCIPAL', async () => meta.tokenActual()), tokNuevo, 'el bot usa el acceso nuevo de la principal');
  assert(!JSON.stringify(await paginas.resumen()).includes(tokNuevo), 'el panel nunca ve el token');
  await paginas.guardarPrincipal({ nombre: 'Otro nombre', foto: '' });
  assert.strictEqual(await paginas.tokenDe('PRINCIPAL'), tokNuevo, 'cambiar el nombre no pierde el acceso');
  assert((await paginas.resumen())[0].actualizada, 'la principal muestra cuando se renovo su acceso');
  const p3a = (await paginas.listar()).find((x) => x.id === 'P3'); await new Promise((r) => setTimeout(r, 15));
  await paginas.agregar({ id: 'P3', nombre: 'Tienda Tres', token: 'TOK-P3-NUEVO', por: 'Admin', bm: { id: 'B3', nombre: 'BM Tres' } });
  const p3b = (await paginas.resumen()).find((x) => x.id === 'P3');
  assert.strictEqual(p3b.desde, p3a.ts, 'la fecha de la primera conexion no se pierde'); assert(p3b.actualizada > p3a.ts, 'la fecha de renovacion se actualiza');
  await paginas.agregar({ id: 'P3', nombre: 'Tienda Tres', token: 'TOK-P3', por: 'Admin', bm: { id: 'B3', nombre: 'BM Tres' } });
  assert.strictEqual(r.data.resultados.find((x) => x.id === 'NOESTA').ok, false);
  const sus = llamadas.find((x) => x.metodo === 'POST' && x.ruta === '/P3/subscribed_apps');
  assert(sus && sus.token === 'TOK-P3' && sus.campos === 'messages,messaging_postbacks,message_echoes,feed,message_reads', 'suscribe la pagina con su propio token (y a las lecturas, para el "Visto")');
  assert.deepStrictEqual((await paginas.listar()).map((p) => p.id), ['P2', 'P3']);
  assert.strictEqual((await paginas.listar()).find((p) => p.id === 'P3').bm.nombre, 'BM Tres');
  // la pagina nueva ya recibe mensajes con su token
  await paginas.correr('P3', () => comentarios.guardar({ venta: { bienvenida: 'Hola desde la pagina 3' } }, 'test'));
  llamadas.length = 0;
  await bot.procesar(m('P3', 'U5', 'z5', 'hola'));
  assert.strictEqual(ultimoToken(), 'TOK-P3');

  // ---- revisar, renombrar y quitar
  r = await call('POST', { accion: 'pagina_revisar', id: 'P3' }, adm);
  assert(r.data.tokenOk && r.data.suscrita && r.data.nombre === 'Tienda Tres');
  r = await call('POST', { accion: 'pagina_revisar', id: 'PRINCIPAL' }, adm);
  assert(r.data.tokenOk);
  assert.strictEqual((await call('GET', undefined, adm)).data.paginas[0].nombre, 'MilStore', 'guarda el nombre de la principal');
  assert.strictEqual((await call('POST', { accion: 'pagina_renombrar', id: 'P3', nombre: 'Mi Tienda 3' }, adm)).status, 200);
  assert((await call('GET', undefined, adm)).data.paginas.some((p) => p.nombre === 'Mi Tienda 3'));
  assert.strictEqual((await call('POST', { accion: 'pagina_quitar', id: 'PRINCIPAL' }, adm)).status, 400);
  assert.strictEqual((await call('POST', { accion: 'pagina_quitar', id: 'P3' }, adm)).status, 200);
  assert.strictEqual((await call('GET', undefined, adm, 'P3')).status, 400, 'una pagina quitada ya no se puede abrir');

  // los agentes (no administradores) no conectan paginas
  assert.strictEqual((await call('POST', { accion: 'equipo_agregar', nombre: 'Ana', usuario: 'ana', password: 'secreta123', rol: 'agente' }, adm)).status, 200);
  const ag = (await call('POST', { accion: 'login', usuario: 'ana', password: 'secreta123' })).data.token;
  assert.strictEqual((await call('POST', { accion: 'fb_login_url' }, ag)).status, 403);
  assert.strictEqual((await call('POST', { accion: 'fb_token', token: 'EAAxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx' }, ag)).status, 403, 'solo el administrador');
  assert.strictEqual((await call('POST', { accion: 'pagina_quitar', id: 'P2' }, ag)).status, 403);
  assert(!('fb' in (await call('GET', undefined, ag)).data));
  assert.strictEqual((await call('GET', undefined, ag, 'P2')).data.paginaActual, 'P2', 'un agente si puede cambiar de pagina');

  // sin META_APP_ID no se puede iniciar sesion con Facebook
  delete process.env.META_APP_ID;
  assert.strictEqual((await call('POST', { accion: 'fb_login_url' }, adm)).status, 400);
  assert.deepStrictEqual((await call('GET', undefined, adm)).data.fb.faltan, ['META_APP_ID']);

  console.log('OK: varias paginas y Conectar con Facebook');
})().catch((e) => { console.error(e); process.exit(1); });
