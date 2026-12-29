// Dropi en vivo: conexion segura, pedidos con su estado, enlace con el chat por celular y plantillas listas.
const assert = require('assert');
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
const LLAVE = 'eyJhbGciOiJIUzI1NiJ9.llave-de-prueba-larga-1234567890.firma';
const llamadas = [];
let estadoRespuesta = 200;
const PEDIDOS = [
  { id: 101, status: 'EN TRANSITO', client_name: 'Ana Torres', phone: '3114010993', city: 'Cali', shipping_company: 'INTERRAPIDISIMO', guide_number: 'G-777', total: 91900, currency: 'COP', rate_type: 'CON RECAUDO', created_at: '2026-12-20T10:00:00' },
  { id: 102, status: 'NOVEDAD', name: 'Luis', surname: 'Perez', phone: '+57 300 555 1234', city: { name: 'Bogota' }, distribution_company: { name: 'COORDINADORA' }, total_order: 120000, created_at: '2026-12-21T09:00:00' },
  { id: 103, status: 'ENTREGADO', customer_name: 'Sin Chat', customer_phone: '3999999999', city: 'Pasto', total: 50000, created_at: '2026-12-19T09:00:00' },
];
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (!u.startsWith('https://api.dropi.co/integrations/orders/myorders')) throw new Error('llamada inesperada: ' + u);
  llamadas.push({ u, llave: (opts.headers || {})['dropi-integration-key'] });
  if ((opts.headers || {})['dropi-integration-key'] !== LLAVE) return { ok: false, status: 401, json: async () => ({}) };
  if (estadoRespuesta !== 200) return { ok: false, status: estadoRespuesta, json: async () => ({}) };
  if (/\/myorders\/101/.test(u)) return { ok: true, status: 200, json: async () => ({ id: 101, guide_number: 'G-777', status: 'EN TRANSITO' }) };
  return { ok: true, status: 200, json: async () => ({ data: PEDIDOS, current_page: 1, total: 3 }) };
};
const store = require('../lib/store');
const meta = require('../lib/meta');
const enviados = [];
meta.enviarMensaje = async (id, t) => enviados.push([id, t]);
meta.perfil = async () => null;
const dropi = require('../lib/dropi');
const panel = require('../api/panel');
async function llamar(h, req) {
  let status = 200, body;
  const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { body = o; return res; }, end(b) { body = b; return res; } };
  await h(req, res); return { status, body };
}

(async () => {
  // categorias: estados de Dropi y de las transportadoras
  const cat = (e) => dropi.categoria(e);
  assert.strictEqual(cat('PENDIENTE CONFIRMACION'), 'pendiente');
  assert.strictEqual(cat('GUIA_GENERADA'), 'guia');
  assert.strictEqual(cat('ENTREGADO A TRANSPORTADORA'), 'guia', 'entregado a la transportadora NO es entregado al cliente');
  assert.strictEqual(cat('EN TRANSITO'), 'transito');
  assert.strictEqual(cat('VIAJANDO EN RUTA NACIONAL'), 'transito');
  assert.strictEqual(cat('EN REPARTO'), 'reparto');
  assert.strictEqual(cat('EN DISTRIBUCIÓN URBANA'), 'reparto');
  assert.strictEqual(cat('NOVEDAD'), 'novedad');
  assert.strictEqual(cat('PARA NUEVO INTENTO ENTREGA'), 'novedad');
  assert.strictEqual(cat('NOVEDAD SOLUCIONADA'), 'transito');
  assert.strictEqual(cat('ENTREGADO'), 'entregado');
  assert.strictEqual(cat('ENTREGA EXITOSA'), 'entregado');
  assert.strictEqual(cat('NO ENTREGADO'), 'novedad');
  assert.strictEqual(cat('DEVOLUCION EN TRANSITO'), 'devolucion');
  assert.strictEqual(cat('CANCELADO'), 'cancelado');
  assert.strictEqual(cat('GUIA_ANULADA'), 'cancelado');
  assert.strictEqual(cat(''), 'otro');

  // seguridad: la llave solo se manda a dominios de Dropi
  assert.strictEqual(dropi.basePermitida('https://api.dropi.co'), 'https://api.dropi.co');
  assert.strictEqual(dropi.basePermitida('https://api.dropi.com.mx/x'), 'https://api.dropi.com.mx');
  assert.strictEqual(dropi.basePermitida('https://evil.example.com'), null);
  assert.strictEqual(dropi.basePermitida('https://dropi.co.evil.com'), null);
  assert.strictEqual(dropi.basePermitida('http://api.dropi.co'), null);
  await assert.rejects(dropi.conectar({ token: LLAVE, base: 'https://evil.example.com' }), /no es válida/);
  assert.strictEqual(llamadas.length, 0, 'no se mando la llave a un dominio ajeno');
  await assert.rejects(dropi.conectar({ token: 'corta' }), /no parece completa/);
  await assert.rejects(dropi.conectar({ token: 'x'.repeat(30) }), /no aceptó la llave/);
  assert.strictEqual((await dropi.leer()).conectado, false, 'una llave mala no se guarda');

  // conexion buena: se prueba y se guarda; el panel nunca ve la llave completa
  const c = await dropi.conectar({ token: LLAVE });
  assert(c.ok && c.total === 3);
  const cfg = await dropi.leer();
  assert(cfg.conectado && cfg.token_fin === '…7890'.replace('7890', LLAVE.slice(-4)) && !JSON.stringify(cfg).includes('llave-de-prueba'), 'no se expone la llave');
  assert.strictEqual(cfg.prefijo, '57'); assert.strictEqual(llamadas[llamadas.length - 1].llave, LLAVE, 'va en el encabezado dropi-integration-key');

  // chats: Ana escribio su celular en el chat (dentro de 24 h); Luis tiene pedido del bot pero escribio hace 3 dias
  const hace = (h) => new Date(Date.now() - h * 3600 * 1000).toISOString();
  await store.push('log:mensajes', { psid: 'ANA', rol: 'cliente', texto: 'mi celular es 311 401 0993', ts: hace(2) });
  await store.push('log:mensajes', { psid: 'LUIS', rol: 'cliente', texto: 'hola quiero comprar', ts: hace(72) });
  await store.push('log:pedidos', { psid: 'LUIS', nombre: 'Luis Perez', telefono: '3005551234', ts: hace(70) });

  const r = await dropi.listar({});
  assert.strictEqual(r.items.length, 3); assert.strictEqual(r.items[0].id, '102', 'el mas reciente primero');
  const luis = r.items[0];
  assert.strictEqual(luis.nombre, 'Luis Perez'); assert.strictEqual(luis.ciudad, 'Bogota'); assert.strictEqual(luis.transportadora, 'COORDINADORA'); assert.strictEqual(luis.total, 120000); assert.strictEqual(luis.categoria, 'novedad');
  const ana = r.items.find((x) => x.id === '101'); assert.strictEqual(ana.guia, 'G-777'); assert.strictEqual(ana.categoria, 'transito');
  const u1 = new URL(llamadas[llamadas.length - 1].u);
  assert(u1.searchParams.get('result_number') === '100' && u1.searchParams.get('start') === '0' && /^\d{4}-\d\d-\d\d$/.test(u1.searchParams.get('from')) && /^\d{4}-\d\d-\d\d$/.test(u1.searchParams.get('until')), 'pide con start/result_number/from/until');
  assert(!u1.searchParams.has('status'), 'sin estado no manda status vacio');
  const n = llamadas.length; await dropi.listar({}); assert.strictEqual(llamadas.length, n, 'dos consultas seguidas usan la memoria (Dropi limita las consultas)');
  await dropi.listar({ forzar: true }); assert.strictEqual(llamadas.length, n + 1, 'forzar vuelve a preguntar');

  const e = await dropi.enlazar(r.items, '57');
  const E = (id) => e.find((x) => x.id === id);
  assert.strictEqual(E('101').psid, 'ANA'); assert(E('101').puedeMessenger && E('101').minutosMessenger > 1000, 'Ana: dentro de las 24 h');
  assert.strictEqual(E('101').wa, '573114010993', 'prefijo del pais');
  assert.strictEqual(E('102').psid, 'LUIS'); assert.strictEqual(E('102').puedeMessenger, false, 'Luis: pasaron mas de 24 h => solo WhatsApp');
  assert.strictEqual(E('102').wa, '573005551234', 'con +57 y espacios tambien enlaza');
  assert.strictEqual(E('103').psid, ''); assert.strictEqual(E('103').puedeMessenger, false);
  assert.deepStrictEqual(dropi.resumen(e), { transito: 1, novedad: 1, entregado: 1 });
  // enlace por NOMBRE cuando el celular no coincide, y pais de cada pedido
  assert.strictEqual(E('101').via, 'celular'); assert.strictEqual(E('101').pais.id, 'colombia', 'sin otro dato, el pais sale del prefijo de la cuenta');
  await store.push('log:mensajes', { psid: 'MARIA', rol: 'cliente', texto: 'hola', ts: hace(1) });
  await store.push('log:mensajes', { psid: 'MARIA2', rol: 'cliente', texto: 'hola', ts: hace(1) });
  await store.set('dato:MARIA', { nombre: 'María Torres' }); await store.set('paisman:MARIA', { pais: 'ecuador' });
  const nm = await dropi.enlazar([{ id: '900', nombre: 'maria torres', telefono: '0999999999' }, { id: '901', nombre: 'Maria', telefono: '0988888888' }], '593');
  assert.strictEqual(nm[0].psid, 'MARIA'); assert.strictEqual(nm[0].via, 'nombre'); assert.strictEqual(nm[0].pais.id, 'ecuador'); assert(nm[0].pais.bandera, 'lleva su bandera');
  assert.strictEqual(nm[1].psid, '', 'un solo nombre de pila no alcanza para adivinar');
  await store.set('dato:MARIA2', { nombre: 'Maria Torres' });
  const nm2 = await dropi.enlazar([{ id: '902', nombre: 'Maria Torres', telefono: '0977777777' }], '593');
  assert.strictEqual(nm2[0].psid, '', 'dos chats con el mismo nombre: no se adivina');
  assert.strictEqual(dropi.paraWhatsapp('573001112222', '57'), '573001112222', 'no duplica el prefijo');
  assert.strictEqual(dropi.paraWhatsapp('0987654321', '593'), '593987654321');

  // detalle y errores de Dropi con mensajes claros
  assert.strictEqual((await dropi.detalle('101')).guide_number, 'G-777');
  estadoRespuesta = 429; await assert.rejects(dropi.listar({ forzar: true }), /esperar un momento/);
  estadoRespuesta = 500; await assert.rejects(dropi.listar({ forzar: true }), /error 500/);
  llamadas.length = 0; global.__falla400 = true;
  const ant = global.fetch; global.fetch = async (url, o) => { if (/result_number/.test(String(url))) { llamadas.push({ u: String(url) }); return { ok: false, status: 400, text: async () => 'bad params', json: async () => ({}) }; } return ant(url, o); };
  estadoRespuesta = 200; assert.strictEqual((await dropi.listar({ forzar: true })).items.length, 3, 'si Dropi rechaza la forma nueva, usa la anterior');
  assert(llamadas.some((l) => /page=1/.test(l.u)), 'reintento con page/per_page'); global.fetch = ant;
  estadoRespuesta = 200;

  // plantillas: las de fabrica + las tuyas
  assert(Object.keys(dropi.PLANTILLAS_BASE).length === 15 && Object.keys(dropi.CATEGORIAS).every((k) => dropi.PLANTILLAS_BASE[k]), 'una plantilla lista por cada estado, variante y recordatorio');
  // "Reclama en oficina": se reconoce el estado, hay 4 variantes distintas y 2 recordatorios (todas con los datos del pedido)
  for (const e of ['RECLAMA EN OFICINA', 'Disponible para reclamar en oficina', 'EN OFICINA TRANSPORTADORA', 'PARA RECLAMAR']) assert.strictEqual(cat(e), 'oficina', e);
  assert.strictEqual(cat('ENTREGADO EN OFICINA'), 'entregado'); assert.strictEqual(cat('NO ENTREGADO EN OFICINA'), 'novedad'); assert.strictEqual(cat('DEVOLUCION DESDE OFICINA'), 'devolucion');
  const OF = ['oficina', 'oficina_v2', 'oficina_v3', 'oficina_v4'], REC = ['oficina_r1', 'oficina_r2'];
  assert.strictEqual(new Set(OF.map((k) => dropi.PLANTILLAS_BASE[k])).size, 4, '4 variantes distintas');
  for (const k of [...OF, ...REC]) { const t = dropi.PLANTILLAS_BASE[k]; assert(/\{nombre\}/.test(t) && /\{pedido\}/.test(t) && /\{ciudad\}/.test(t) && (k === 'oficina_r2' || /\{total\}/.test(t)), k + ' trae nombre, pedido, ciudad y total (el ultimo aviso va sin guia ni valor)'); assert(t.length < 600, k + ' corta'); }
  assert(dropi.CATEGORIAS.oficina_r1.plantilla_de === 'oficina' && dropi.CATEGORIAS.oficina_r2.plantilla_de === 'oficina' && !dropi.CATEGORIAS.oficina.plantilla_de, 'los recordatorios son solo plantillas, no estados de Dropi');
  // "En camino" es estar en transito (sin pedir atencion al celular); eso va en "En reparto". Quien guardo el texto de fabrica viejo recibe el nuevo.
  assert(!/celular/i.test(dropi.PLANTILLAS_BASE.transito), 'en camino no pide estar atento al celular'); assert(/celular/i.test(dropi.PLANTILLAS_BASE.reparto) && /repartidor/i.test(dropi.PLANTILLAS_BASE.reparto), 'en reparto si');
  await dropi.guardarPlantillas({ transito: 'Hola {nombre} 🚚 Tu pedido #{pedido} va en camino ({estado}).\nTransportadora: {transportadora}\nGuía: {guia}\nMantén tu celular a la mano para recibirlo 🙌', novedad: 'Mi texto propio {nombre}' });
  let pv = (await dropi.leer()).plantillas; assert.strictEqual(pv.transito, dropi.PLANTILLAS_BASE.transito, 'el texto de fabrica viejo se actualiza solo'); assert.strictEqual(pv.novedad, 'Mi texto propio {nombre}', 'lo que tu editaste se respeta');
  await dropi.guardarPlantillas({ transito: 'Mi en camino {nombre}' }); assert.strictEqual((await dropi.leer()).plantillas.transito, 'Mi en camino {nombre}', 'un texto propio de en camino se respeta'); await dropi.guardarPlantillas({});
  // WhatsApp de la tienda por pais: Colombia viene puesto, se puede cambiar y se valida
  assert.strictEqual((await dropi.leer()).wa_tienda.colombia, '573184326530');
  let w = await dropi.guardarPlantillas({}, { colombia: '57 300 111 2233', peru: 'abc', 'MAL CLAVE': '1234567890' });
  assert.strictEqual(w.wa_tienda.colombia, '573001112233'); assert(!w.wa_tienda.peru && !w.wa_tienda['MAL CLAVE'], 'solo numeros validos');
  w = await dropi.guardarPlantillas({}, { colombia: '' }); assert.strictEqual(w.wa_tienda.colombia, '', 'vaciarlo lo quita');
  w = await dropi.guardarPlantillas({}); assert.strictEqual(w.wa_tienda.colombia, '', 'guardar solo plantillas no toca el numero');
  await dropi.guardarPlantillas({}, { colombia: '573184326530' });
  const p = await dropi.guardarPlantillas({ transito: 'Va en camino {nombre}', mala: 'x', entregado: '   ' });
  assert.strictEqual(p.plantillas.transito, 'Va en camino {nombre}'); assert.strictEqual(p.plantillas.entregado, dropi.PLANTILLAS_BASE.entregado, 'vacio = vuelve a la de fabrica'); assert(!p.plantillas.mala);

  // panel: solo el administrador; la llave jamas vuelve
  let x = await llamar(panel, { method: 'POST', headers: {}, body: { accion: 'dropi_listar' } });
  assert.strictEqual(x.status, 401, 'sin iniciar sesion no entra');
  const tk = (await llamar(panel, { method: 'POST', headers: {}, body: { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' } })).body.token;
  const H = { authorization: 'Bearer ' + tk };
  x = await llamar(panel, { method: 'POST', headers: H, body: { accion: 'dropi_estado' } });
  assert(x.body.ok && x.body.conectado && !JSON.stringify(x.body).includes('llave-de-prueba'));
  x = await llamar(panel, { method: 'POST', headers: H, body: { accion: 'dropi_listar', forzar: true } });
  assert(x.body.ok && x.body.items.length === 3 && x.body.resumen.novedad === 1 && x.body.items.find((i) => i.id === '101').psid === 'ANA');
  // enviar por Messenger: dentro de 24 h si; fuera no
  x = await llamar(panel, { method: 'POST', headers: H, body: { accion: 'dropi_enviar_messenger', psid: 'ANA', texto: 'Tu pedido va en camino', pedido: '101' } });
  assert(x.body.ok, JSON.stringify(x.body)); assert.deepStrictEqual(enviados[0], ['ANA', 'Tu pedido va en camino']);
  const log = (await store.lista('log:mensajes', 50)).find((m) => m.psid === 'ANA' && m.rol === 'humano');
  assert(log && log.texto === 'Tu pedido va en camino', 'queda en el chat');
  x = await llamar(panel, { method: 'POST', headers: H, body: { accion: 'dropi_enviar_messenger', psid: 'LUIS', texto: 'hola' } });
  assert.strictEqual(x.status, 400); assert(/24 horas/.test(x.body.error)); assert.strictEqual(enviados.length, 1, 'no se envio fuera de la ventana');
  x = await llamar(panel, { method: 'POST', headers: H, body: { accion: 'dropi_conectar', token: LLAVE, base: 'https://malo.example.com' } });
  assert.strictEqual(x.status, 400);
  x = await llamar(panel, { method: 'POST', headers: H, body: { accion: 'dropi_desconectar' } });
  assert(x.body.ok && x.body.conectado === false && (await dropi.leer()).plantillas.transito === 'Va en camino {nombre}', 'desconectar conserva tus plantillas');
  // la llave se guarda cifrada: en la base no aparece en texto claro
  {
  await dropi.conectar({ token: LLAVE });
  const crudoDB = await store.get('config:dropi');
  assert(String(crudoDB.token).startsWith('enc1:') && !JSON.stringify(crudoDB).includes(LLAVE.slice(0, 20)), 'la llave debe estar cifrada en la base');
  assert.strictEqual((await dropi.leer()).token_fin, '…' + LLAVE.slice(-4));
  await store.set('config:dropi', { ...crudoDB, token: LLAVE }, 0); // llave vieja sin cifrar
  assert((await dropi.leer()).conectado, 'acepta la llave vieja');
  assert(String((await store.get('config:dropi')).token).startsWith('enc1:'), 'la llave vieja se re-guarda cifrada');
  const sec = process.env.SESSION_SECRET; process.env.SESSION_SECRET = 'otra-clave-distinta';
  assert.strictEqual((await dropi.leer()).conectado, false, 'si cambia la clave secreta no descifra');
  if (sec === undefined) delete process.env.SESSION_SECRET; else process.env.SESSION_SECRET = sec;
}
  // llave puesta en Vercel (DROPI_TOKEN): manda esa, no se toca desde el panel
  {
    process.env.DROPI_TOKEN = LLAVE;
    const c = await dropi.leer();
    assert(c.conectado && c.desde_vercel && c.token_fin === '…' + LLAVE.slice(-4), 'lee la llave de Vercel');
    await assert.rejects(dropi.conectar({ token: 'otra'.repeat(10) }), /Vercel/);
    await assert.rejects(dropi.desconectar(), /Vercel/);
    delete process.env.DROPI_TOKEN;
  }
  // enlazar a mano un pedido sin chat: queda guardado y vale para los siguientes pedidos de ese celular
  const sin = await dropi.enlazar([{ id: '950', nombre: 'Nombre Raro Zeta', telefono: '3151112233' }], '57');
  assert.strictEqual(sin[0].psid, '', 'sin chat parecido no se enlaza solo');
  await assert.rejects(dropi.vincular('3151112233', 'NOEXISTE'), /No encuentro ese chat/);
  await assert.rejects(dropi.vincular('12', 'U1'), /celular válido/);
  await store.push('log:mensajes', { psid: 'PSID-MANUAL', rol: 'cliente', texto: 'hola', ts: new Date().toISOString() });
  await dropi.vincular('3151112233', 'PSID-MANUAL');
  const con = await dropi.enlazar([{ id: '951', nombre: 'Otro Nombre', telefono: '+57 315 111 2233' }], '57');
  assert.strictEqual(con[0].psid, 'PSID-MANUAL'); assert.strictEqual(con[0].via, 'manual'); assert.strictEqual(con[0].puedeMessenger, true, 'su ultimo mensaje es de ahora: dentro de las 24 h');
  // varias paginas: cada pedido dice en cual pagina esta el chat de ese cliente y se envia DESDE esa pagina
  const paginas = require('../lib/paginas');
  await paginas.agregar({ id: 'P2', nombre: 'Tienda Dos', token: 'TOK2', por: 'test' });
  await paginas.correr('P2', async () => { await store.push('log:mensajes', { psid: 'SINCHAT-P2', rol: 'cliente', texto: 'mi cel es 3999999999', ts: new Date().toISOString() }); });
  x = await llamar(panel, { method: 'POST', headers: H, body: { accion: 'dropi_listar', forzar: true } });
  const o103 = x.body.items.find((i) => i.id === '103'), o101 = x.body.items.find((i) => i.id === '101');
  assert.strictEqual(o103.psid, 'SINCHAT-P2', 'lo encuentra en la otra pagina'); assert.strictEqual(o103.pagina.id, 'P2'); assert.strictEqual(o103.pagina.nombre, 'Tienda Dos');
  assert.strictEqual(o101.pagina.id, 'PAGE', 'el chat de Ana esta en la pagina principal'); assert.strictEqual(o103.puedeMessenger, true);
  const antes = enviados.length;
  x = await llamar(panel, { method: 'POST', headers: H, body: { accion: 'dropi_enviar_messenger', psid: 'SINCHAT-P2', texto: 'Hola desde la pagina dos', pedido: '103', pagina: 'P2' } });
  assert.strictEqual(x.status, 200, JSON.stringify(x.body)); assert.strictEqual(enviados.length, antes + 1);
  const logP2 = await paginas.correr('P2', () => store.lista('log:mensajes', 20));
  assert(logP2.some((m) => m.rol === 'humano' && m.psid === 'SINCHAT-P2'), 'queda anotado en el chat de la pagina dos');
  assert(!(await store.lista('log:mensajes', 50)).some((m) => m.psid === 'SINCHAT-P2' && m.rol === 'humano'), 'y NO en la principal');
  // un contacto del historial (sin mensajes recientes) tambien se enlaza por nombre
  await store.set('historial:contactos', { HIST1: { nm: 'Rosa Quintero', f: 0, t: 'hola', r: 'cliente', ts: new Date().toISOString() } }, 0);
  const hh = await dropi.enlazar([{ id: '960', nombre: 'Rosa Elena Quintero Perez', telefono: '3010000000' }], '57');
  assert.strictEqual(hh[0].psid, 'HIST1', 'lo encuentra por el nombre en el historial'); assert.strictEqual(hh[0].puedeMessenger, true);
  // un celular escrito en un chat VIEJO (solo en el indice del historial) tambien enlaza el pedido
  await store.set('historial:contactos', { HIST2: { nm: 'Zeta', tl: ['151112299'], t: 'x', r: 'cliente', ts: new Date().toISOString() } }, 0);
  const hc = await dropi.enlazar([{ id: '970', nombre: 'Otro Distinto', telefono: '+57 315 111 2299' }], '57');
  assert.strictEqual(hc[0].psid, 'HIST2', 'lo encuentra por el celular que el cliente escribio en un chat viejo'); assert.strictEqual(hc[0].via, 'celular');
  console.log('dropi OK');
})().catch((e) => { console.error(e); process.exit(1); });
