// Almacen: Supabase (recomendado, permanente) -> Upstash Redis -> memoria local (solo pruebas).
const ctx = require('./ctx');
const REDIS_URL = () => process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = () => process.env.UPSTASH_REDIS_REST_TOKEN;
const local = new Map();
const locales = new Map();

const usaSupabase = () => !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY);
const usaRedis = () => !!(REDIS_URL() && REDIS_TOKEN());
const modo = () => (usaSupabase() ? 'supabase' : usaRedis() ? 'upstash' : 'memoria');

// ---------------- Supabase (PostgREST, sin dependencias) ----------------
const TABLAS = {
  'log:comentarios': ['comment_id', 'post_id', 'autor', 'autor_id', 'texto', 'accion', 'respuesta', 'privado', 'motivo', 'oculto', 'manual', 'por', 'me_gusta', 'ts'],
  'log:mensajes': ['psid', 'rol', 'texto', 'por', 'ts'],
  'log:pedidos': ['psid', 'nombre', 'telefono', 'pais', 'ciudad', 'direccion', 'producto', 'cantidad', 'total', 'ts'],
  'log:avisos': ['texto', 'ts'],
};

// Un emoji cortado a la mitad (texto recortado con slice) deja medio caracter suelto; PostgREST lo rechaza con PGRST102 ("invalid json").
// Se arregla al enviar: el caracter roto pasa a \ufffd y se quita el caracter nulo, que Postgres tampoco acepta.
const limpiarTexto = (k, v) => (typeof v === 'string' ? v.toWellFormed().replace(/\u0000/g, '') : v);

async function sb(metodo, tabla, { query = '', body, prefer } = {}) {
  const base = process.env.SUPABASE_URL.replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_KEY;
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`; // claves antiguas (JWT)
  if (prefer) headers.Prefer = prefer;
  const r = await fetch(`${base}/rest/v1/${tabla}${query ? '?' + query : ''}`, {
    method: metodo, headers, body: body === undefined ? undefined : JSON.stringify(body, limpiarTexto),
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

// ---------------- Varias paginas ----------------
// La pagina principal usa las claves de siempre. Las demas paginas guardan todo con el prefijo pg:<id>:
// excepto lo que es de toda la cuenta (IA, equipo del panel, paginas conectadas, inicios de sesion).
const GLOBALES = ['config:ia', 'uso:ia', 'equipo', 'espacios', 'idx:', 'fallos:', 'fb:', 'config:apikeys', 'log:mcp', 'mcp:', 'config:vapid', 'push:'];
const esGlobal = (k) => GLOBALES.some((g) => k === g || k.startsWith(g));
// Cada espacio de trabajo (cuenta) tiene sus propias claves: el del dueno ('' ) conserva las de siempre, asi no cambia nada de lo que ya funciona.
// Dentro de un espacio, cada pagina conectada tiene ademas las suyas. Las paginas conectadas de un espacio viven en su propio 'config:paginas'.
const sc = (k) => {
  if (esGlobal(k)) return k;
  const w = ctx.ws(), p = ctx.pagina();
  const base = w ? `ws:${w}:` : '';
  if (k === 'config:paginas') return base + k;
  return base + (p ? `pg:${p}:` : '') + k;
};
// Valor de la columna "pagina" de los registros (Supabase): separa los de cada espacio y cada pagina
const pgKey = () => { const w = ctx.ws(), p = ctx.pagina(); return w ? (p ? `w${w}:${p}` : `w${w}`) : p; };

// Supabase: comprueba que las tablas ya tienen la columna "pagina" (hace falta para varias paginas)
let colPagina = { ok: null, ts: 0 };
async function soportaPaginas() {
  if (!usaSupabase()) return { ok: true };
  if (colPagina.ok !== null && Date.now() - colPagina.ts < 60000) return { ok: colPagina.ok };
  let ok = true;
  try { for (const t of ['comentarios', 'mensajes', 'pedidos', 'avisos']) await sb('GET', t, { query: 'select=pagina&limit=1' }); }
  catch { ok = false; }
  colPagina = { ok, ts: Date.now() };
  return { ok };
}
const SQL_PAGINAS = `alter table comentarios add column if not exists pagina text;
alter table mensajes    add column if not exists pagina text;
alter table pedidos     add column if not exists pagina text;
alter table avisos      add column if not exists pagina text;
create index if not exists mensajes_pagina    on mensajes (pagina, ts desc);
create index if not exists comentarios_pagina on comentarios (pagina, ts desc);
create index if not exists pedidos_pagina     on pedidos (pagina, ts desc);
create index if not exists avisos_pagina      on avisos (pagina, ts desc);`;

// Con otros espacios o paginas conectadas, los registros del espacio principal se leen solo los suyos (pagina nula).
// Se comprueba aqui mismo (barato: 10 s en memoria) para no depender de quien llamo primero (cron, MCP, webhooks).
async function hayVarios() {
  if (ctx.multi()) return true;
  try { if (await require('./espacios').hay()) { ctx.setMulti(true); return true; } } catch { /* sin base: no hay otros espacios */ }
  return false;
}

// ---------------- API publica ----------------
async function get(key) {
  key = sc(key);
  if (usaSupabase()) {
    const rows = await sb('GET', 'kv', { query: `select=value&key=eq.${encodeURIComponent(key)}&or=(expires_at.is.null,expires_at.gt.${iso()})` });
    return rows && rows[0] ? rows[0].value : null;
  }
  if (usaRedis()) { const v = await redis(['GET', key]); return v ? JSON.parse(v) : null; }
  const e = local.get(key);
  return e && (!e.exp || e.exp > Date.now()) ? e.v : null;
}

// Lee muchas claves de una sola vez (en Supabase: una consulta por cada 100 claves, no una por clave).
// Devuelve un arreglo en el mismo orden que keys, con null donde no hay valor.
async function getMany(keys) {
  const orig = keys, ks = keys.map(sc);
  if (!ks.length) return [];
  if (usaSupabase()) {
    const mapa = new Map();
    const trozos = [];
    for (let i = 0; i < ks.length; i += 150) trozos.push(ks.slice(i, i + 150));
    await Promise.all(trozos.map(async (t) => {
      const lista = t.map((k) => '"' + String(k).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join(',');
      const rows = await sb('GET', 'kv', { query: `select=key,value&key=in.(${encodeURIComponent(lista)})&or=(expires_at.is.null,expires_at.gt.${iso()})` });
      for (const r of rows || []) mapa.set(r.key, r.value);
    }));
    return ks.map((k) => (mapa.has(k) ? mapa.get(k) : null));
  }
  if (usaRedis()) {
    const vs = await redis(['MGET', ...ks]);
    return (vs || []).map((v) => { try { return v ? JSON.parse(v) : null; } catch { return null; } });
  }
  return orig.map((k) => { const e = local.get(sc(k)); return e && (!e.exp || e.exp > Date.now()) ? e.v : null; });
}

// ttlSeg: undefined = 1 dia, 0 = para siempre
async function set(key, value, ttlSeg) {
  key = sc(key);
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
  key = sc(key);
  if (usaSupabase()) {
    await sb('DELETE', 'kv', { query: `key=eq.${encodeURIComponent(key)}&expires_at=lt.${iso()}` });
    const r = await sb('POST', 'kv', { body: { key, value: 1, expires_at: venc(ttlSeg) }, prefer: 'resolution=ignore-duplicates,return=representation' });
    return Array.isArray(r) && r.length > 0;
  }
  if (usaRedis()) return (await redis(['SET', key, '1', 'NX', 'EX', String(ttlSeg)])) === 'OK';
  const e = local.get(key);
  if (e && (!e.exp || e.exp > Date.now())) return false;
  local.set(key, { v: 1, exp: Date.now() + ttlSeg * 1000 });
  return true;
}

async function borrar(key) {
  key = sc(key);
  if (usaSupabase()) return sb('DELETE', 'kv', { query: `key=eq.${encodeURIComponent(key)}` });
  if (usaRedis()) return redis(['DEL', key]);
  local.delete(key);
}

// Registro de actividad para el panel. Lo mas nuevo primero.
async function push(lista, obj, max = 1000) {
  const pg = pgKey();
  if (usaSupabase() && TABLAS[lista]) {
    const fila = {};
    for (const c of TABLAS[lista]) if (obj[c] !== undefined && obj[c] !== null) fila[c] = typeof obj[c] === 'object' ? JSON.stringify(obj[c]) : (c === 'oculto' || c === 'manual' ? !!obj[c] : String(obj[c]));
    if (pg) fila.pagina = pg;
    try { return await sb('POST', lista.slice(4), { body: fila, prefer: 'return=minimal' }); }
    catch (e) {
      // Si todavia no se creo la columna me_gusta en Supabase, se guarda igual lo demas (nunca perder un comentario por eso)
      if (fila.me_gusta !== undefined && /me_gusta/i.test(String(e.message))) {
        delete fila.me_gusta;
        if (!fila.texto && !fila.accion && !fila.respuesta && !fila.privado) return null; // era solo la anotacion del me gusta: sin la columna no hay donde guardarla
        return sb('POST', lista.slice(4), { body: fila, prefer: 'return=minimal' });
      }
      throw e;
    }
  }
  lista = sc(lista);
  if (usaRedis()) {
    await redis(['LPUSH', lista, JSON.stringify(obj)]);
    return redis(['LTRIM', lista, '0', String(max - 1)]);
  }
  const a = locales.get(lista) || [];
  a.unshift(obj);
  locales.set(lista, a.slice(0, max));
}

async function lista(nombre, n = 300) {
  const pg = pgKey();
  if (usaSupabase() && TABLAS[nombre]) {
    const filtro = pg ? `&pagina=eq.${encodeURIComponent(pg)}` : ((await hayVarios()) ? '&pagina=is.null' : '');
    const rows = (await sb('GET', nombre.slice(4), { query: `select=*&order=ts.desc,id.desc&limit=${n}${filtro}` })) || [];
    return rows.map((r) => { const { id, pagina, ...resto } = r; return Object.fromEntries(Object.entries(resto).filter(([, v]) => v !== null)); });
  }
  nombre = sc(nombre);
  if (usaRedis()) return ((await redis(['LRANGE', nombre, '0', String(n - 1)])) || []).map((x) => JSON.parse(x));
  return (locales.get(nombre) || []).slice(0, n);
}

// Filas de un registro filtradas por un campo (por ejemplo todos los mensajes de UNA persona), las mas nuevas primero.
async function listaPor(nombre, campo, valor, n = 500) {
  const pg = pgKey();
  valor = String(valor);
  if (usaSupabase() && TABLAS[nombre]) {
    if (!TABLAS[nombre].includes(campo)) throw new Error('Campo no valido');
    const filtro = pg ? `&pagina=eq.${encodeURIComponent(pg)}` : ((await hayVarios()) ? '&pagina=is.null' : '');
    const rows = (await sb('GET', nombre.slice(4), { query: `select=*&${campo}=eq.${encodeURIComponent(valor)}&order=ts.desc,id.desc&limit=${n}${filtro}` })) || [];
    return rows.map((r) => { const { id, pagina, ...resto } = r; return Object.fromEntries(Object.entries(resto).filter(([, v]) => v !== null)); });
  }
  const todos = await lista(nombre, 100000);
  return todos.filter((x) => x && String(x[campo]) === valor).slice(0, n);
}

// Quita del registro (comentarios, mensajes...) todas las filas cuyo campo valga lo indicado. Devuelve cuantas quito.
async function quitarLog(nombre, campo, valor) {
  const pg = pgKey();
  valor = String(valor);
  if (usaSupabase() && TABLAS[nombre]) {
    if (!TABLAS[nombre].includes(campo)) throw new Error('Campo no valido');
    const filtro = pg ? `&pagina=eq.${encodeURIComponent(pg)}` : ((await hayVarios()) ? '&pagina=is.null' : '');
    const r = await sb('DELETE', nombre.slice(4), { query: `${campo}=eq.${encodeURIComponent(valor)}${filtro}&select=${campo}`, prefer: 'return=representation' });
    return Array.isArray(r) ? r.length : 0;
  }
  nombre = sc(nombre);
  if (usaRedis()) {
    const todos = (await redis(['LRANGE', nombre, '0', '-1'])) || [];
    const quedan = todos.filter((x) => { try { return String(JSON.parse(x)[campo]) !== valor; } catch { return true; } });
    if (quedan.length === todos.length) return 0;
    await redis(['DEL', nombre]);
    if (quedan.length) await redis(['RPUSH', nombre, ...quedan]);
    return todos.length - quedan.length;
  }
  const a = locales.get(nombre) || [];
  const quedan = a.filter((o) => String(o[campo]) !== valor);
  locales.set(nombre, quedan);
  return a.length - quedan.length;
}

// Borra de verdad lo vencido (solo Supabase; Upstash y la memoria ya lo hacen solos).
async function limpiarVencidos() {
  if (usaSupabase()) await sb('DELETE', 'kv', { query: `expires_at=lt.${iso()}`, prefer: 'return=minimal' });
}

module.exports = { limpiarTexto, listaPor, quitarLog, getMany, get, set, primeraVez, push, lista, borrar, modo, limpiarVencidos, soportaPaginas, SQL_PAGINAS };
