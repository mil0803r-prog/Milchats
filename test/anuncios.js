// Comentarios de anuncios: se leen aparte, se clasifican (organico/publicidad, video o no) y los nuevos pasan por el bot.
const assert = require('assert');
process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x'; process.env.OPENAI_API_KEY = 'sk-test';
const meta = require('../lib/meta');
const publicas = [], privados = [];
meta.responderComentario = async (id, t) => { publicas.push([id, t]); return {}; };
meta.mensajePrivadoDesdeComentario = async (id, t) => { privados.push([id, t]); return {}; };
meta.darMeGusta = async () => ({}); meta.ocultarComentario = async () => ({}); meta.perfil = async () => ({ nombre: 'X', foto: '' });
const hace = (min) => new Date(Date.now() - min * 60000).toISOString().replace('Z', '+0000');
let fallar = false;
const llamadas = [];
global.fetch = async (u) => {
  u = decodeURIComponent(String(u)); llamadas.push(u);
  const j = (o, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => o, text: async () => JSON.stringify(o) });
  if (/\/PAGE\/ads_posts/.test(u)) {
    if (fallar) return j({ error: { code: 10, message: '(#10) Application does not have permission for ads_posts' } }, false);
    return j({ data: [
      { id: 'PAGE_AD1', message: 'Video del set', is_published: false, attachments: { data: [{ media_type: 'video' }] }, permalink_url: 'https://fb.com/ad1' },
      { id: 'PAGE_AD2', message: 'Foto', is_published: false, attachments: { data: [{ media_type: 'photo' }] } },
    ] });
  }
  if (/\/PAGE_AD1\/comments/.test(u)) return j({ data: [
    { id: 'AD1_vieja', message: 'comentario viejo', from: { id: 'U1', name: 'Vieja' }, created_time: hace(60 * 30) },
    { id: 'AD1_nueva', message: 'precio', from: { id: 'U2', name: 'Nueva Cliente' }, created_time: hace(1) },
  ] });
  if (/\/PAGE_AD2\/comments/.test(u)) return j({ data: [{ id: 'AD2_nueva', message: 'precio?', from: { id: 'U3', name: 'Otra' }, created_time: hace(0.5) }] });
  if (/\/PAGE_ORG1\?/.test(u)) return j({ id: 'PAGE_ORG1', is_published: true, status_type: 'added_video', attachments: { data: [{ media_type: 'video' }] }, permalink_url: 'https://fb.com/org1' });
  return j({ choices: [{ message: { content: '{"accion":"responder","mensaje":"Hola, te escribimos"}' } }] });
};
const store = require('../lib/store');
const comentarios = require('../lib/comentarios');
const anuncios = require('../lib/anuncios');
const bot = require('../lib/bot');
(async () => {
  await comentarios.guardar({ publica: { automatica: true, ia: false, texto: 'Te escribimos 📩', me_gusta: true }, venta: { activa: false } });
  // 1) primera pasada: define "desde ahora"; el comentario viejo se muestra pero NO se responde; los nuevos si
  const r1 = await bot.sincronizarAnuncios({ forzar: true });
  assert(r1.ok, 'la lectura funciona: ' + r1.error);
  assert.equal(r1.publicaciones, 2); assert.equal(r1.leidos, 3);
  assert.equal(r1.nuevos, 2, 'dos comentarios nuevos al bot'); assert.equal(r1.antiguos, 1, 'uno viejo solo se muestra');
  const ids = publicas.map((x) => x[0]).sort();
  assert.deepEqual(ids, ['AD1_nueva', 'AD2_nueva'], 'solo se responde a los nuevos');
  const lista = await store.lista('log:comentarios', 50);
  const vieja = lista.find((x) => x.comment_id === 'AD1_vieja');
  assert(vieja && vieja.accion === 'ignorar' && /anterior/i.test(vieja.motivo), 'el viejo queda como ignorado con motivo');
  // 2) segunda pasada: no repite nada
  publicas.length = 0;
  const r2 = await bot.sincronizarAnuncios({ forzar: true });
  assert.equal(r2.nuevos, 0); assert.equal(publicas.length, 0, 'no responde dos veces');
  // 3) la clasificacion llega al panel
  const filas = await anuncios.aplicarPosts(await store.lista('log:comentarios', 50));
  const n1 = filas.find((x) => x.comment_id === 'AD1_nueva'), n2 = filas.find((x) => x.comment_id === 'AD2_nueva');
  assert.equal(n1.origen, 'anuncio'); assert.equal(n1.medio, 'video'); assert.equal(n1.post_url, 'https://fb.com/ad1');
  assert.equal(n2.origen, 'anuncio'); assert.equal(n2.medio, 'foto');
  // 4) un comentario que llega por el aviso normal en un video ORGANICO se clasifica como organico + video
  await bot.procesar({ object: 'page', entry: [{ id: 'PAGE', changes: [{ field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'ORG1_c1', post_id: 'PAGE_ORG1', message: 'hola', from: { id: 'U9', name: 'Ana' } } }] }] });
  const f2 = await anuncios.aplicarPosts(await store.lista('log:comentarios', 80));
  const o = f2.find((x) => x.comment_id === 'ORG1_c1');
  assert.equal(o.origen, 'organico'); assert.equal(o.medio, 'video');
  // 5) si Facebook no deja leer los anuncios, se guarda el motivo (no rompe nada)
  fallar = true;
  const r3 = await anuncios.sincronizar(async () => {}, { forzar: true });
  assert.equal(r3.ok, false); assert(/ads_posts/.test(r3.error));
  assert.equal((await anuncios.estado()).ok, false);
  assert(/anuncios/i.test(require('../lib/errores').explicar(r3.error).titulo), 'explicacion en espanol');
  console.log('OK: comentarios de anuncios y filtro organico/publicidad');
})().catch((e) => { console.error(e); process.exit(1); });
