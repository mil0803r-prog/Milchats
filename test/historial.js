// Historial de Messenger: trae nombres y mensajes viejos, no duplica y el chat de una persona sale completo.
const assert = require('assert');
process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x';
delete process.env.SUPABASE_URL; delete process.env.UPSTASH_REDIS_REST_URL;
const pedidos = [];
global.fetch = async (u) => {
  u = decodeURIComponent(String(u)); pedidos.push(u);
  const j = (o, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => o, text: async () => JSON.stringify(o) });
  if (/\/C1\/messages/.test(u)) return j({ data: [{ message: 'mensaje muy viejo', from: { id: 'U1' }, created_time: '2026-01-01T10:00:00+0000' }] });
  if (/\/PAGE\/conversations/.test(u)) {
    if (/after=P2/.test(u)) return j({ data: [{ id: 'C2', participants: { data: [{ id: 'PAGE' }, { id: 'U2', name: 'Luis Pérez' }] }, messages: { data: [{ message: 'Hola', from: { id: 'U2' }, created_time: '2026-02-01T10:00:00+0000' }, { attachments: { data: [{ mime_type: 'image/jpeg' }] }, from: { id: 'U2' }, created_time: '2026-02-01T10:01:00+0000' }, { message: 'llamame al 300 555 1234', from: { id: 'U2' }, created_time: '2026-02-01T10:02:00+0000' }, { message: 'nuestro cel 311 222 3333', from: { id: 'PAGE' }, created_time: '2026-02-01T10:03:00+0000' }] } }] });
    return j({ data: [{ id: 'C1', updated_time: '2026-03-01T10:00:00+0000', participants: { data: [{ id: 'PAGE' }, { id: 'U1', name: 'Ana Torres' }] },
      messages: { data: [
        { message: 'Hola, precio?', from: { id: 'U1' }, created_time: '2026-02-10T10:00:00+0000' },
        { message: 'Claro, $90.000', from: { id: 'PAGE' }, created_time: '2026-02-10T10:01:00+0000' },
        { message: 'ya reciente (la app ya lo tenia)', from: { id: 'U1' }, created_time: '2026-03-01T10:00:00+0000' },
      ], paging: { cursors: { after: 'M2' }, next: 'https://x' } } }], paging: { cursors: { after: 'P2' }, next: 'https://x' } });
  }
  if (/\/U\d\/picture/.test(u)) return j({ data: { url: 'https://foto/x.jpg', is_silhouette: false } });
  if (/\/U1\?/.test(u)) return j({ first_name: 'Ana', last_name: 'Torres', profile_pic: 'https://foto/ana.jpg' });
  if (/\/U2\?/.test(u)) return j({ first_name: 'Luis', last_name: 'Pérez', profile_pic: 'https://foto/luis.jpg' });
  return j({});
};
const store = require('../lib/store');
const h = require('../lib/historial');
(async () => {
  // La app ya tenia un mensaje reciente de Ana (lo guardo el bot al llegar): eso NO se debe duplicar
  await store.push('log:mensajes', { psid: 'U1', rol: 'cliente', texto: 'ya reciente (la app ya lo tenia)', ts: '2026-03-01T10:00:00.000Z' });
  let e = await h.paso();
  assert.strictEqual(e.fin, false, 'queda otra tanda'); assert.strictEqual(e.conversaciones, 1);
  e = await h.paso();
  assert.strictEqual(e.fin, true, 'termino'); assert.strictEqual(e.conversaciones, 2);
  const ana = (await store.listaPor('log:mensajes', 'psid', 'U1', 100)).sort((a, b) => (a.ts < b.ts ? -1 : 1));
  assert.deepStrictEqual(ana.map((m) => m.texto), ['mensaje muy viejo', 'Hola, precio?', 'Claro, $90.000', 'ya reciente (la app ya lo tenia)'], 'orden correcto y sin duplicar el reciente');
  assert.strictEqual(ana[2].rol, 'humano', 'lo que escribio la pagina'); assert.strictEqual(ana[0].rol, 'cliente');
  const luis = await store.listaPor('log:mensajes', 'psid', 'U2', 100);
  assert(luis.some((m) => m.texto === '📷 Foto'), 'una foto sin texto se anota');
  const pf = await store.get('perfil:U2'); assert.strictEqual(pf.nombre, 'Luis Pérez', 'nombre desde la conversacion');
  assert((await store.get('perfil:U1')).nombre, 'nombre de Ana guardado');
  assert((await store.get('perfil:U1')).foto, 'foto de Ana traida');
  const idx = await h.contactos(); assert(idx.U1 && idx.U2, 'indice de contactos');
  assert.deepStrictEqual(idx.U2.tl, ['005551234'], 'anota el celular que escribio el cliente (no el de la pagina)');
  // repetir no duplica nada
  const antes = (await store.lista('log:mensajes', 1000)).length;
  await h.paso({ reiniciar: true }); await h.paso();
  assert.strictEqual((await store.lista('log:mensajes', 1000)).length, antes, 'repetir no duplica');
  // contactos viejos salen en la lista aunque no tengan mensajes recientes
  const viejos = await h.sinMensajesRecientes(['U1']);
  assert.deepStrictEqual(viejos.map((x) => x.psid), ['U2']); assert(viejos[0]._hist);
  // ya terminado: sigue completando fotos que faltaron (sin pedirlas para siempre a quien no tiene)
  const ix = await h.contactos(); ix.X9 = { nm: 'Sin foto', f: 0, t: 'x', r: 'cliente', ts: '2026-01-01T00:00:00.000Z' }; await store.set('historial:contactos', ix, 0);
  assert.strictEqual((await h.estadoCompleto()).fotosFaltan, 1, 'cuenta las fotos que faltan');
  let e3 = await h.paso(); assert.strictEqual(e3.fin, true); assert.strictEqual(e3.fotosFaltan, 1, 'primer intento: sigue faltando');
  e3 = await h.paso(); assert.strictEqual(e3.fotosFaltan, 0, 'tras 2 intentos se deja de insistir');
  console.log('historial ok');
})().catch((e) => { console.error(e); process.exit(1); });
