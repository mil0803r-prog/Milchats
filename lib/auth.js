// Usuarios del panel: el dueno (usuario "admin" + DASHBOARD_PASSWORD) y los miembros del equipo.
const crypto = require('crypto');
const store = require('./store');
const espacios = require('./espacios');

const KEY_EQ = 'equipo';
const DIAS = 7;
const secret = () => process.env.SESSION_SECRET || process.env.DASHBOARD_PASSWORD || '';
const ROLES = ['admin', 'agente'];
const emailOk = (e) => typeof e === 'string' && e.length <= 254 && /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e);
const adminEmails = () => String(process.env.ADMIN_EMAILS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);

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
// Lo que ve cada quien en Equipo: su propio espacio. El dueno ve ademas las cuentas de otros espacios (para aprobarlas, pausarlas o borrarlas), marcadas aparte.
const wsDe = (m) => (espacios.ok(m.ws) ? m.ws : '');
async function visibles(yo) {
  const lista = await listar(), w = yo && yo.ws ? yo.ws : '';
  if (!w) return lista.map((m) => ({ ...m, ajeno: !!wsDe(m) }));
  return lista.filter((m) => wsDe(m) === w);
}
const puedeTocar = (yo, m) => !!yo && (!(yo.ws || '') || wsDe(m) === yo.ws);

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
  const u = String(usuario || '').trim().toLowerCase().slice(0, 120);
  const pass = String(password || '').slice(0, 200);
  const kf = `fallos:${u}`;
  const f = (await store.get(kf)) || 0;
  if (f >= 5) return { error: 'Demasiados intentos. Espera 15 minutos.', status: 429 };

  let ok = false, nombre = '', rol = '', uid = u;
  if (u === 'admin' || (u.includes('@') && adminEmails().includes(u))) {
    const p = process.env.DASHBOARD_PASSWORD;
    ok = !!p && crypto.timingSafeEqual(sha(p), sha(pass));
    nombre = 'Administrador'; rol = 'admin'; uid = 'admin';
  } else {
    const lista = await listar();
    const mm = lista.find((x) => (u.includes('@') ? x.email === u : x.usuario === u));
    if (mm && !mm.activo && mm.pendiente && passOk(pass, mm)) return { error: 'Tu cuenta está pendiente de aprobación. Un administrador debe activarla.', status: 403 };
    const m = mm && mm.activo ? mm : null;
    if (m) { ok = passOk(pass, m); nombre = m.nombre; rol = m.rol; uid = m.usuario; if (ok) { m.ultimo = new Date().toISOString(); await guardarLista(lista); } }
    else hashPass(pass); // mismo tiempo de respuesta si el usuario no existe
  }
  if (!ok) { await store.set(kf, f + 1, 900); return { error: 'Usuario o contraseña incorrectos', status: 401 }; }
  await store.borrar(kf);
  const exp = Date.now() + DIAS * 86400000;
  return { token: firmar({ u: uid, exp }), nombre, rol, usuario: uid };
}

// Registro abierto, pero SIN acceso hasta que un administrador active la cuenta (queda "pendiente")
async function registrar({ nombre, email, password }) {
  const n = String(nombre || '').trim().slice(0, 60), e = String(email || '').trim().toLowerCase(), pass = String(password || '');
  if (!n) throw new Error('Escribe tu nombre');
  if (!emailOk(e)) throw new Error('El correo no es válido');
  if (pass.length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres');
  if (pass.length > 200) throw new Error('La contraseña es demasiado larga');
  const kh = 'reg:hora', hechos = (await store.get(kh)) || 0;
  if (hechos >= 20) throw new Error('Hay demasiadas solicitudes ahora mismo. Inténtalo más tarde.');
  const lista = await listar();
  if (lista.filter((m) => m.pendiente).length >= 50) throw new Error('Hay demasiadas solicitudes pendientes. Pídele al administrador que las revise.');
  await store.set(kh, hechos + 1, 3600);
  // Si el correo ya existe, no se avisa (para que nadie pueda averiguar quien tiene cuenta): se responde igual
  if (lista.some((m) => m.email === e) || adminEmails().includes(e)) return { ok: true };
  let base = e.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 24);
  if (base.length < 3) base = (base + 'usuario').slice(0, 24);
  let usuario = base;
  while (usuario === 'admin' || lista.some((m) => m.usuario === usuario)) usuario = `${base.slice(0, 22)}${crypto.randomInt(10, 99)}`;
  lista.push({ id: crypto.randomBytes(6).toString('hex'), nombre: n, usuario, email: e, rol: 'agente', activo: false, pendiente: true, creado: new Date().toISOString(), ...hashPass(pass) });
  await guardarLista(lista);
  return { ok: true };
}

// Entrada con Google: el correo ya esta verificado por Google; aqui solo se decide si TIENE ACCESO al panel
async function loginGoogle(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!emailOk(e)) return { error: 'Google no devolvió un correo válido', status: 401 };
  const kf = `fallos:g:${e}`;
  const f = (await store.get(kf)) || 0;
  if (f >= 5) return { error: 'Demasiados intentos. Espera 15 minutos.', status: 429 };
  let uid = '', nombre = '', rol = '';
  if (adminEmails().includes(e)) { uid = 'admin'; nombre = 'Administrador'; rol = 'admin'; }
  else {
    const lista = await listar();
    const m = lista.find((x) => x.email === e && x.activo);
    if (m) { uid = m.usuario; nombre = m.nombre; rol = m.rol; m.ultimo = new Date().toISOString(); await guardarLista(lista); }
  }
  if (!uid) { await store.set(kf, f + 1, 900); return { error: 'Ese correo de Google no tiene acceso al panel. Pídele al administrador que lo agregue.', status: 403 }; }
  await store.borrar(kf);
  return { token: firmar({ u: uid, exp: Date.now() + DIAS * 86400000 }), nombre, rol, usuario: uid };
}

// Devuelve {usuario,nombre,rol} o null. Revisa que el miembro siga activo en cada peticion.
async function sesion(req) {
  const h = req.headers.authorization || '';
  const p = leer(h.startsWith('Bearer ') ? h.slice(7) : '');
  if (!p) return null;
  if (p.u === 'admin') return { usuario: 'admin', nombre: 'Administrador', rol: 'admin', ws: '' };
  const m = (await listar()).find((x) => x.usuario === p.u && x.activo);
  return m ? { usuario: m.usuario, nombre: m.nombre, rol: m.rol, ws: espacios.ok(m.ws) ? m.ws : '' } : null;
}

// ---- gestion del equipo (solo admin) ----
function validar({ nombre, usuario, password, rol, email }, nuevo) {
  if (email) if (!emailOk(String(email).trim().toLowerCase())) throw new Error('El correo no es válido');
  if (nuevo || nombre !== undefined) if (!String(nombre || '').trim()) throw new Error('Falta el nombre');
  if (nuevo || usuario !== undefined) if (!/^[a-z0-9._-]{3,30}$/.test(String(usuario || ''))) throw new Error('Usuario: 3-30 caracteres, solo minúsculas, números, punto, guion');
  if (nuevo || password) if (String(password || '').length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres');
  if (nuevo || rol !== undefined) if (!ROLES.includes(rol)) throw new Error('Rol inválido');
}
async function agregar(d, yo) {
  validar(d, true);
  const usuario = d.usuario.toLowerCase();
  if (usuario === 'admin') throw new Error('Ese usuario está reservado');
  const lista = await listar();
  if (lista.some((m) => m.usuario === usuario)) throw new Error('Ese usuario ya existe');
  const email = String(d.email || '').trim().toLowerCase();
  if (email && (lista.some((m) => m.email === email) || adminEmails().includes(email))) throw new Error('Ese correo ya está en uso');
  lista.push({ id: crypto.randomBytes(6).toString('hex'), nombre: String(d.nombre).trim().slice(0, 60), usuario, ...(email ? { email } : {}), ...(yo && yo.ws ? { ws: yo.ws } : {}), rol: d.rol, activo: true, creado: new Date().toISOString(), ...hashPass(d.password) });
  await guardarLista(lista);
}
async function editar(d, yo) {
  const lista = await listar(), m = lista.find((x) => x.id === d.id);
  if (!m || (yo && !puedeTocar(yo, m))) throw new Error('No existe ese miembro');
  validar({ nombre: d.nombre, rol: d.rol, password: d.password, email: d.email }, false);
  if (d.email !== undefined) {
    const email = String(d.email || '').trim().toLowerCase();
    if (email && (lista.some((x) => x.id !== m.id && x.email === email) || adminEmails().includes(email))) throw new Error('Ese correo ya está en uso');
    if (email) m.email = email; else delete m.email;
  }
  if (d.nombre !== undefined) m.nombre = String(d.nombre).trim().slice(0, 60);
  if (d.rol !== undefined) m.rol = d.rol;
  if (d.activo !== undefined) {
    m.activo = !!d.activo;
    // Una cuenta que se registro sola recibe SU PROPIO espacio, vacio, al aprobarla: no ve nada del dueno
    if (m.activo && m.pendiente && !wsDe(m)) { m.ws = await espacios.crear(m.usuario); m.rol = 'admin'; }
    if (m.activo) delete m.pendiente;
  }
  if (d.password) Object.assign(m, hashPass(d.password));
  await guardarLista(lista);
}
async function eliminar(id, yo) {
  const lista = await listar(), m = lista.find((x) => x.id === id);
  if (!m || (yo && !puedeTocar(yo, m))) throw new Error('No existe ese miembro');
  await guardarLista(lista.filter((x) => x.id !== id));
}

// Saca a un miembro del espacio del dueno y le da uno propio, VACIO (para cuentas de prueba o clientes). Solo el dueno.
async function darEspacioPropio(id, yo) {
  if (!yo || yo.ws) throw new Error('Solo el dueño de la plataforma puede hacerlo');
  const lista = await listar(), m = lista.find((x) => x.id === id);
  if (!m) throw new Error('No existe ese miembro');
  if (wsDe(m)) return { ws: m.ws };
  m.ws = await espacios.crear(m.usuario); m.rol = 'admin';
  await guardarLista(lista);
  return { ws: m.ws };
}

const correosAdmin = () => adminEmails();

module.exports = { correosAdmin, login, loginGoogle, registrar, sesion, listar, visibles, publico, agregar, editar, eliminar, darEspacioPropio, firmar, leer };
