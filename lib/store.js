// Almacen: Supabase (recomendado, permanente) -> Upstash Redis -> memoria local (solo pruebas).
const REDIS_URL = () => process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = () => process.env.UPSTASH_REDIS_REST_TOKEN;
const local = new Map();
const locales = new Map();

const usaSupabase = () => !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY);
const usaRedis = () => !!(REDIS_URL() && REDIS_TOKEN());
const modo = () => (usaSupabase() ? 'supabase' : usaRedis() ? 'upstash' : 'memoria');

// ---------------- Supabase (PostgREST, sin dependencias) ----------------
const TABLAS = {
  'log:comentarios': ['comment_id', 'post_id', 'autor', 'autor_id', 'texto', 'accion', 'respuesta', 'privado', 'motivo', 'oculto', 'manual', 'por', 'ts'],
  'log:mensajes': ['psid', 'rol', 'texto', 'por', 'ts'],
  'log:pedidos': ['psid', 'nombre', 'telefono', 'pais', 'ciudad', 'direccion', 'producto', 'cantidad', 'total', 'ts'],
  'log:avisos': ['texto', 'ts'],
};

async function sb(metodo, tabla, { query = '', body, prefer } = {}) {
  const base = process.env.SUPABASE_URL.replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_KEY;
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`; // claves antiguas (JWT)
  if (prefer) headers.Prefer = prefer;
  const r = await fetch(`${base}/rest/v1/${tabla}${query ? '?' + query : ''}`, {
    method: metodo, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const txt = await r.text();
  if (!r.ok) throw new Error(`Supabase ${r.status} (${tabla}): ${txt.slice(0, 200)}`);
  return txt ? JSON.parse(txt) : null;
}
const iso = () => new Date().toISOString();
const venc = (ttl) => (ttl === 0 ? null : new Date(Date.now() + (ttl || 86400) * 1000).toISOString());

// ---------------- Redis (Upstash) ----------------
async function redis(cmd) {
  const r = await fetch(REDIS_URL(), {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  return (await r.json()).result;
}

// ---------------- API publica ----------------
async function get(key) {
  if (usaSupabase()) {
    const rows = await sb('GET', 'kv', { query: `select=value&key=eq.${encodeURIComponent(key)}&or=(expires_at.is.null,expires_at.gt.${iso()})` });
    return rows && rows[0] ? rows[0].value : null;
  }
  if (usaRedis()) { const v = await redis(['GET', key]); return v ? JSON.parse(v) : null; }
  const e = local.get(key);
  return e && (!e.exp || e.exp > Date.now()) ? e.v : null;
}

// ttlSeg: undefined = 1 dia, 0 = para siempre
async function set(key, value, ttlSeg) {
  if (usaSupabase()) {
    return sb('POST', 'kv', { body: { key, value, expires_at: venc(ttlSeg) }, prefer: 'resolution=merge-duplicates,return=minimal' });
  }
  if (usaRedis()) {
    if (ttlSeg === 0) return redis(['SET', key, JSON.stringify(value)]);
    return redis(['SET', key, JSON.stringify(value), 'EX', String(ttlSeg || 86400)]);
  }
  local.set(key, { v: value, exp: ttlSeg ? Date.now() + ttlSeg * 1000 : 0 });
}

// true si es la primera vez que vemos la clave (evita responder dos veces por reintentos de Meta)
async function primeraVez(key, ttlSeg = 3600) {
  if (usaSupabase()) {
    await sb('DELETE', 'kv', { query: `key=eq.${encodeURIComponent(key)}&expires_at=lt.${iso()}` });
    const r = await sb('POST', 'kv', { body: { key, value: 1, expires_at: venc(ttlSeg) }, prefer: 'resolution=ignore-duplicates,return=representation' });
    return Array.isArray(r) && r.length > 0;
  }
  if (usaRedis()) return (await redis(['SET', key, '1', 'NX', 'EX', String(ttlSeg)])) === 'OK';
  if (await get(key)) return false;
  await set(key, 1, ttlSeg);
  return true;
}

async function borrar(key) {
  if (usaSupabase()) return sb('DELETE', 'kv', { query: `key=eq.${encodeURIComponent(key)}` });
  if (usaRedis()) return redis(['DEL', key]);
  local.delete(key);
}

// Registro de actividad para el panel. Lo mas nuevo primero.
async function push(lista, obj, max = 1000) {
  if (usaSupabase() && TABLAS[lista]) {
    const fila = {};
    for (const c of TABLAS[lista]) if (obj[c] !== undefined && obj[c] !== null) fila[c] = typeof obj[c] === 'object' ? JSON.stringify(obj[c]) : (c === 'oculto' || c === 'manual' ? !!obj[c] : String(obj[c]));
    return sb('POST', lista.slice(4), { body: fila, prefer: 'return=minimal' });
  }
  if (usaRedis()) {
    await redis(['LPUSH', lista, JSON.stringify(obj)]);
    return redis(['LTRIM', lista, '0', String(max - 1)]);
  }
  const a = locales.get(lista) || [];
  a.unshift(obj);
  locales.set(lista, a.slice(0, max));
}

async function lista(nombre, n = 300) {
  if (usaSupabase() && TABLAS[nombre]) {
    const rows = (await sb('GET', nombre.slice(4), { query: `select=*&order=ts.desc,id.desc&limit=${n}` })) || [];
    return rows.map((r) => { const { id, ...resto } = r; return Object.fromEntries(Object.entries(resto).filter(([, v]) => v !== null)); });
  }
  if (usaRedis()) return ((await redis(['LRANGE', nombre, '0', String(n - 1)])) || []).map((x) => JSON.parse(x));
  return (locales.get(nombre) || []).slice(0, n);
}

// Borra de verdad lo vencido (solo Supabase; Upstash y la memoria ya lo hacen solos).
async function limpiarVencidos() {
  if (usaSupabase()) await sb('DELETE', 'kv', { query: `expires_at=lt.${iso()}`, prefer: 'return=minimal' });
}

module.exports = { get, set, primeraVez, push, lista, borrar, modo, limpiarVencidos };
