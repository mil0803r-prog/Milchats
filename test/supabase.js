const assert = require('assert');
process.env.SUPABASE_URL = 'https://x.supabase.co';
process.env.SUPABASE_SERVICE_KEY = 'sb_secret_test';
const tablas = { kv: [], comentarios: [], mensajes: [], pedidos: [], avisos: [] };
let ids = 0, ultimoHeaders = null;
function filtra(rows, q) {
  return rows.filter((r) => {
    for (const [k, v] of q.entries()) {
      if (['select', 'order', 'limit', 'on_conflict'].includes(k)) continue;
      if (k === 'or') { // (expires_at.is.null,expires_at.gt.X)
        const conds = v.slice(1, -1).split(',');
        if (!conds.some((c) => { const [col, op, ...val] = c.split('.'); const x = val.join('.'); return op === 'is' ? r[col] == null : op === 'gt' ? r[col] != null && r[col] > x : false; })) return false;
        continue;
      }
      const [op, ...val] = v.split('.'); const x = val.join('.');
      if (op === 'eq' && String(r[k]) !== x) return false;
      if (op === 'lt' && !(r[k] != null && r[k] < x)) return false;
    }
    return true;
  });
}
global.fetch = async (url, opts) => {
  const u = new URL(url); ultimoHeaders = opts.headers;
  const t = u.pathname.split('/').pop(); const rows = tablas[t]; const q = u.searchParams;
  const body = opts.body ? JSON.parse(opts.body) : null; const pref = (opts.headers.Prefer || '');
  const res = (o, st = 200) => ({ ok: st < 300, status: st, text: async () => (o === undefined ? '' : JSON.stringify(o)) });
  if (opts.method === 'GET') {
    let out = filtra(rows, q);
    if (q.get('order')) out = [...out].sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : b.id - a.id));
    if (q.get('limit')) out = out.slice(0, +q.get('limit'));
    return res(out);
  }
  if (opts.method === 'DELETE') { tablas[t] = rows.filter((r) => !filtra([r], q).length); return res(undefined, 204); }
  if (opts.method === 'POST') {
    if (t === 'kv') {
      const i = rows.findIndex((r) => r.key === body.key);
      if (i >= 0) { if (pref.includes('ignore')) return res([]); rows[i] = { ...rows[i], ...body }; return res(undefined, 201); }
      rows.push({ ...body }); return pref.includes('representation') ? res([body], 201) : res(undefined, 201);
    }
    rows.push({ id: ++ids, ts: body.ts || new Date(Date.now() + ids).toISOString(), ...body }); return res(undefined, 201);
  }
};
const store = require('../lib/store');
(async () => {
  assert.equal(store.modo(), 'supabase');
  assert.equal(ultimoHeaders, null);
  // kv
  await store.set('hist:1', [{ role: 'user', content: 'hola' }], 3600);
  assert.deepEqual(await store.get('hist:1'), [{ role: 'user', content: 'hola' }]);
  assert.equal(await store.get('nada'), null);
  await store.set('config:ia', { a: 1 }, 0); assert.equal(tablas.kv.find((r) => r.key === 'config:ia').expires_at, null);
  assert.deepEqual(await store.get('config:ia'), { a: 1 });
  assert.equal(ultimoHeaders.apikey, 'sb_secret_test'); assert(!ultimoHeaders.Authorization, 'clave nueva solo en apikey');
  // expiracion
  tablas.kv.push({ key: 'viejo', value: 1, expires_at: new Date(Date.now() - 1000).toISOString() });
  assert.equal(await store.get('viejo'), null);
  // primeraVez
  assert.equal(await store.primeraVez('mid:1'), true); assert.equal(await store.primeraVez('mid:1'), false);
  tablas.kv.find((r) => r.key === 'mid:1').expires_at = new Date(Date.now() - 1000).toISOString();
  assert.equal(await store.primeraVez('mid:1'), true, 'tras expirar puede repetirse');
  // borrar / pausa
  await store.set('humano:9', 1, 100); await store.borrar('humano:9'); assert.equal(await store.get('humano:9'), null);
  // logs
  await store.push('log:comentarios', { comment_id: 'c1', autor: 'Ana', texto: 'precio?', accion: 'privado', respuesta: 'hola', ts: new Date().toISOString(), campo_raro: 'x' });
  await store.push('log:comentarios', { comment_id: 'c1', accion: 'manual', manual: true, respuesta: 'otra', ts: new Date(Date.now() + 5).toISOString() });
  await store.push('log:mensajes', { psid: 'u1', rol: 'cliente', texto: 'hola' });
  await store.push('log:pedidos', { nombre: 'Ana', telefono: '999', cantidad: 2, total: 'S/ 99', psid: 'u1', extra: 'x' });
  await store.push('log:avisos', { texto: 'aviso' });
  const c = await store.lista('log:comentarios', 10);
  assert.equal(c.length, 2); assert.equal(c[0].accion, 'manual'); assert.equal(c[0].manual, true);
  assert(!('id' in c[0]) && !('campo_raro' in c[0]) && !('oculto' in c[0]), 'sin id, sin campos desconocidos, sin nulls');
  assert.equal((await store.lista('log:pedidos'))[0].cantidad, '2');
  assert.equal((await store.lista('log:mensajes'))[0].rol, 'cliente');
  assert.equal((await store.lista('log:avisos'))[0].texto, 'aviso');
  // llave JWT antigua -> Authorization
  process.env.SUPABASE_SERVICE_KEY = 'eyJabc'; await store.get('x'); assert.equal(ultimoHeaders.Authorization, 'Bearer eyJabc');
  console.log('OK: supabase');
})().catch((e) => { console.error(e); process.exit(1); });
