// Etiquetas de Messenger: se leen de la bandeja de la pagina y se guardan por contacto.
const assert = require('assert');
process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x';
delete process.env.SUPABASE_URL; delete process.env.UPSTASH_REDIS_REST_URL;
let modo = 'bandeja', pedidos = [];
global.fetch = async (u) => {
  u = decodeURIComponent(String(u)); pedidos.push(u);
  const j = (o, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => o, text: async () => JSON.stringify(o) });
  if (/\/PAGE\/conversations/.test(u)) {
    if (modo === 'sin_campo') return j({ error: { code: 100, message: '(#100) Tried accessing nonexisting field (labels)' } }, false);
    return /after=P2/.test(u)
      ? j({ data: [{ participants: { data: [{ id: 'PAGE' }, { id: 'U3' }] }, labels: { data: [{ name: 'Pagó' }] } }] })
      : j({ data: [
        { participants: { data: [{ id: 'PAGE' }, { id: 'U1' }] }, labels: { data: [{ name: 'Nuevo cliente' }, { name: 'Pendiente' }] } },
        { participants: { data: [{ id: 'PAGE' }, { id: 'U2' }] } },
      ], paging: { cursors: { after: 'P2' }, next: 'https://x' } });
  }
  if (/\/U9\/custom_labels/.test(u)) return j({ data: [{ name: 'VIP' }] });
  if (/custom_labels/.test(u)) return j({ data: [] });
  return j({});
};
const store = require('../lib/store');
const et = require('../lib/etiquetasfb');
(async () => {
  let r = await et.sincronizar({ forzar: true });
  assert.deepStrictEqual(r.mapa.U1, ['Nuevo cliente', 'Pendiente']); assert.deepStrictEqual(r.mapa.U3, ['Pagó']); assert(!r.mapa.U2, 'sin etiquetas no se guarda');
  assert.strictEqual(r.fuente, 'bandeja'); assert.strictEqual(r.error, '');
  assert.deepStrictEqual((await et.leer()).mapa.U1, ['Nuevo cliente', 'Pendiente'], 'queda guardado');
  // no se repite antes de 10 minutos salvo que se fuerce
  pedidos = []; assert((await et.sincronizar()).omitido); assert.strictEqual(pedidos.length, 0);
  // si Facebook no deja leer las de la bandeja, usa las de la API por persona
  modo = 'sin_campo'; await store.push('log:mensajes', { psid: 'U9', rol: 'cliente', texto: 'hola', ts: new Date().toISOString() });
  r = await et.sincronizar({ forzar: true });
  assert.strictEqual(r.fuente, 'api'); assert.deepStrictEqual(r.mapa.U9, ['VIP']);
  console.log('etiquetas_fb OK');
})().catch((e) => { console.error(e); process.exit(1); });
