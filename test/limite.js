// Cuando Facebook dice "Application request limit reached" la app deja de pedir fotos y nombres (no gasta mas cupo).
const assert = require('assert');
process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x'; process.env.DASHBOARD_PASSWORD = 'clave-123';
delete process.env.SUPABASE_URL; delete process.env.UPSTASH_REDIS_REST_URL;
const store = require('../lib/store');
const limite = require('../lib/limite');
const meta = require('../lib/meta');
const bot = require('../lib/bot');

let llamadas = 0, modo = 'limite';
global.fetch = async (u) => {
  llamadas++;
  const j = modo === 'limite' ? { error: { code: 4, message: 'Application request limit reached' } } : { first_name: 'Ana', last_name: 'Gil', profile_pic: 'https://x/p.jpg' };
  return { ok: modo !== 'limite', status: modo === 'limite' ? 400 : 200, json: async () => j, text: async () => JSON.stringify(j), headers: { get: () => 'image/jpeg' } };
};

(async () => {
  assert.strictEqual(await limite.activo(), false);
  assert.strictEqual(await meta.perfil('U1'), null);               // 1.a llamada: Facebook responde #4
  assert(llamadas <= 2, 'tras el primer #4 no insiste: ' + llamadas);
  assert.strictEqual(await limite.activo(), true, 'queda frenado');
  const n = llamadas;
  for (let i = 0; i < 20; i++) await meta.perfil('U' + i);
  assert.strictEqual(llamadas, n, 'con el limite activo NO se pide ningun perfil mas');
  const r = await bot.asegurarPerfil('U77', 'Luis');
  assert.strictEqual(llamadas, n, 'asegurarPerfil tampoco pregunta a Facebook');
  assert((await store.get('perfil:U77')) == null, 'y no anota un fallo falso');
  assert((await limite.estado()).codigo === 4);
  // cuando pasa el tiempo, se vuelve a intentar
  limite.reiniciar(); await store.borrar('meta:limite'); modo = 'ok';
  const p = await meta.perfil('U5');
  assert(p && p.nombre === 'Ana Gil', 'se recupera solo');
  // fallo por permiso (#10): no repite la misma llamada con otros campos
  limite.reiniciar(); llamadas = 0;
  global.fetch = async () => { llamadas++; const j = { error: { code: 10, message: 'permiso' } }; return { ok: false, status: 400, json: async () => j }; };
  await meta.perfil('U9');
  assert(llamadas <= 3, 'sin permiso no se repite: ' + llamadas);
  console.log('OK: limite de Facebook');
})().catch((e) => { console.error(e); process.exit(1); });
