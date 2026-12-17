// Abrir el panel debe ser RAPIDO: pocas consultas a la base, y sin esperar a Facebook.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.SUPABASE_URL = 'https://x.supabase.co';
process.env.SUPABASE_SERVICE_KEY = 'sb_secret_test';
process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x';
const ts = () => new Date().toISOString();
const comentarios = Array.from({ length: 300 }, (_, i) => ({ comment_id: 'c' + i, autor_id: 'A' + i, autor: 'Autor ' + i, texto: 'hola ' + i, accion: 'responder', respuesta: 'ok', ts: ts() }));
const mensajes = Array.from({ length: 200 }, (_, i) => ({ psid: 'P' + i, rol: 'cliente', texto: 'hola', ts: ts() }));
const llamadas = [];
let graph = 0;
global.fetch = async (u) => {
  u = decodeURIComponent(String(u));
  if (u.includes('graph.facebook.com')) { graph++; return { ok: false, status: 400, json: async () => ({ error: { code: 10, message: 'sin permiso' } }), text: async () => '' }; }
  llamadas.push(u);
  const j = (o) => ({ ok: true, status: 200, text: async () => JSON.stringify(o) });
  if (/rest\/v1\/comentarios/.test(u)) return j(comentarios);
  if (/rest\/v1\/mensajes/.test(u)) return j(mensajes);
  if (/rest\/v1\/(pedidos|avisos)/.test(u)) return j([]);
  if (/rest\/v1\/kv/.test(u) && /key=eq\.equipo/.test(u)) return j([{ value: [] }]);
  if (/rest\/v1\/kv/.test(u) && /key=in\./.test(u)) return j([]);
  return j([]);
};
const panel = require('../api/panel');
async function api(method, body, token) {
  const req = { method, headers: token ? { authorization: 'Bearer ' + token } : {}, body };
  let status = 200, data; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; } };
  await panel(req, res); return { status, data };
}
(async () => {
  const login = await api('POST', { accion: 'login', usuario: 'admin', password: 'clave-dueno-123' });
  llamadas.length = 0; graph = 0;
  const t0 = Date.now();
  const r = await api('GET', undefined, login.data.token);
  const ms = Date.now() - t0;
  assert.equal(r.status, 200, 'el panel abre');
  assert.equal(graph, 0, 'abrir el panel NO llama a Facebook');
  assert(llamadas.length <= 45, 'pocas consultas a la base (antes ~1700), fueron ' + llamadas.length);
  assert(ms < 3000, 'abre rapido, tardo ' + ms + ' ms');
  console.log(`OK: el panel abre con ${llamadas.length} consultas (antes ~1700) en ${ms} ms, sin llamar a Facebook`);
})().catch((e) => { console.error(e); process.exit(1); });
