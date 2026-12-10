// Memoria: Upstash Redis si hay credenciales; si no, memoria local (solo pruebas).
const URL_ = process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const local = new Map();

async function redis(cmd) {
  const r = await fetch(URL_, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  const j = await r.json();
  return j.result;
}

async function get(key) {
  if (URL_ && TOKEN) {
    const v = await redis(['GET', key]);
    return v ? JSON.parse(v) : null;
  }
  const e = local.get(key);
  return e && (!e.exp || e.exp > Date.now()) ? e.v : null;
}

async function set(key, value, ttlSeg) {
  if (URL_ && TOKEN) {
    if (ttlSeg === 0) return redis(['SET', key, JSON.stringify(value)]); // sin expiracion
    return redis(['SET', key, JSON.stringify(value), 'EX', String(ttlSeg || 86400)]);
  }
  local.set(key, { v: value, exp: ttlSeg ? Date.now() + ttlSeg * 1000 : 0 });
}

// true si es la primera vez que vemos esta clave (evita responder dos veces por reintentos de Meta)
async function primeraVez(key, ttlSeg = 3600) {
  if (URL_ && TOKEN) {
    return (await redis(['SET', key, '1', 'NX', 'EX', String(ttlSeg)])) === 'OK';
  }
  if (await get(key)) return false;
  await set(key, 1, ttlSeg);
  return true;
}

// Listas (registro de actividad para el panel). Lo mas nuevo primero.
const locales = new Map();
async function push(lista, obj, max = 1000) {
  if (URL_ && TOKEN) {
    await redis(['LPUSH', lista, JSON.stringify(obj)]);
    return redis(['LTRIM', lista, '0', String(max - 1)]);
  }
  const a = locales.get(lista) || [];
  a.unshift(obj);
  locales.set(lista, a.slice(0, max));
}
async function lista(nombre, n = 300) {
  if (URL_ && TOKEN) {
    const r = (await redis(['LRANGE', nombre, '0', String(n - 1)])) || [];
    return r.map((x) => JSON.parse(x));
  }
  return (locales.get(nombre) || []).slice(0, n);
}
async function borrar(key) {
  if (URL_ && TOKEN) return redis(['DEL', key]);
  local.delete(key);
}

module.exports = { get, set, primeraVez, push, lista, borrar };
