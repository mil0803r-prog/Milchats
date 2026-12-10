// Usuarios del panel: el dueno (usuario "admin" + DASHBOARD_PASSWORD) y los miembros del equipo.
const crypto = require('crypto');
const store = require('./store');

const KEY_EQ = 'equipo';
const DIAS = 7;
const secret = () => process.env.SESSION_SECRET || process.env.DASHBOARD_PASSWORD || '';
const ROLES = ['admin', 'agente'];

function hashPass(pass, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(pass, salt, 32).toString('hex') };
}
function passOk(pass, m) {
  const h = crypto.scryptSync(String(pass), m.salt, 32), b = Buffer.from(m.hash, 'hex');
  return b.length === h.length && crypto.timingSafeEqual(h, b);
}
const sha = (x) => crypto.createHash('sha256').update(String(x)).digest();

const listar = async () => (await store.get(KEY_EQ)) || [];
const guardarLista = (l) => store.set(KEY_EQ, l, 0);
const publico = ({ salt, hash, ...r }) => r;

// ---- tokens de sesion firmados ----
function firmar(p) {
  const b = Buffer.from(JSON.stringify(p)).toString('base64url');
  return b + '.' + crypto.createHmac('sha256', secret()).update(b).digest('base64url');
}
function leer(t) {
  if (!secret() || typeof t !== 'string') return null;
  const [b, s] = t.split('.');
  if (!b || !s) return null;
  const e = crypto.createHmac('sha256', secret()).update(b).digest('base64url');
  const A = Buffer.from(s), B = Buffer.from(e);
  if (A.length !== B.length || !crypto.timingSafeEqual(A, B)) return null;
  try { const p = JSON.parse(Buffer.from(b, 'base64url').toString()); return p.exp > Date.now() ? p : null; } catch { return null; }
}

// ---- login ----
async function login(usuario, password) {
  const u = String(usuario || '').trim().toLowerCase().slice(0, 40);
  const pass = String(password || '').slice(0, 200);
  const kf = `fallos:${u}`;
  const f = (await store.get(kf)) || 0;
  if (f >= 5) return { error: 'Demasiados intentos. Espera 15 minutos.', status: 429 };

  let ok = false, nombre = '', rol = '';
  if (u === 'admin') {
    const p = process.env.DASHBOARD_PASSWORD;
    ok = !!p && crypto.timingSafeEqual(sha(p), sha(pass));
    nombre = 'Administrador'; rol = 'admin';
  } else {
    const lista = await listar();
    const m = lista.find((x) => x.usuario === u && x.activo);
    if (m) { ok = passOk(pass, m); nombre = m.nombre; rol = m.rol; if (ok) { m.ultimo = new Date().toISOString(); await guardarLista(lista); } }
    else hashPass(pass); // mismo tiempo de respuesta si el usuario no existe
  }
  if (!ok) { await store.set(kf, f + 1, 900); return { error: 'Usuario o contraseña incorrectos', status: 401 }; }
  await store.borrar(kf);
  const exp = Date.now() + DIAS * 86400000;
  return { token: firmar({ u, exp }), nombre, rol, usuario: u };
}

// Devuelve {usuario,nombre,rol} o null. Revisa que el miembro siga activo en cada peticion.
async function sesion(req) {
  const h = req.headers.authorization || '';
  const p = leer(h.startsWith('Bearer ') ? h.slice(7) : '');
  if (!p) return null;
  if (p.u === 'admin') return { usuario: 'admin', nombre: 'Administrador', rol: 'admin' };
  const m = (await listar()).find((x) => x.usuario === p.u && x.activo);
  return m ? { usuario: m.usuario, nombre: m.nombre, rol: m.rol } : null;
}

// ---- gestion del equipo (solo admin) ----
function validar({ nombre, usuario, password, rol }, nuevo) {
  if (nuevo || nombre !== undefined) if (!String(nombre || '').trim()) throw new Error('Falta el nombre');
  if (nuevo || usuario !== undefined) if (!/^[a-z0-9._-]{3,30}$/.test(String(usuario || ''))) throw new Error('Usuario: 3-30 caracteres, solo minúsculas, números, punto, guion');
  if (nuevo || password) if (String(password || '').length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres');
  if (nuevo || rol !== undefined) if (!ROLES.includes(rol)) throw new Error('Rol inválido');
}
async function agregar(d) {
  validar(d, true);
  const usuario = d.usuario.toLowerCase();
  if (usuario === 'admin') throw new Error('Ese usuario está reservado');
  const lista = await listar();
  if (lista.some((m) => m.usuario === usuario)) throw new Error('Ese usuario ya existe');
  lista.push({ id: crypto.randomBytes(6).toString('hex'), nombre: String(d.nombre).trim().slice(0, 60), usuario, rol: d.rol, activo: true, creado: new Date().toISOString(), ...hashPass(d.password) });
  await guardarLista(lista);
}
async function editar(d) {
  const lista = await listar(), m = lista.find((x) => x.id === d.id);
  if (!m) throw new Error('No existe ese miembro');
  validar({ nombre: d.nombre, rol: d.rol, password: d.password }, false);
  if (d.nombre !== undefined) m.nombre = String(d.nombre).trim().slice(0, 60);
  if (d.rol !== undefined) m.rol = d.rol;
  if (d.activo !== undefined) m.activo = !!d.activo;
  if (d.password) Object.assign(m, hashPass(d.password));
  await guardarLista(lista);
}
async function eliminar(id) {
  const lista = await listar();
  if (!lista.some((x) => x.id === id)) throw new Error('No existe ese miembro');
  await guardarLista(lista.filter((x) => x.id !== id));
}

module.exports = { login, sesion, listar, publico, agregar, editar, eliminar, firmar, leer };
