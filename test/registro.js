// Registro con nombre, correo y contrasena: la cuenta queda PENDIENTE y no entra hasta que un administrador la active.
const assert = require('assert');
process.env.SESSION_SECRET = 'secreto-de-prueba-123456';
process.env.DASHBOARD_PASSWORD = 'clave-del-dueno-123';
process.env.ADMIN_EMAILS = 'dueno@gmail.com';
const auth = require('../lib/auth'), store = require('../lib/store');
(async () => {
  await assert.rejects(() => auth.registrar({ nombre: '', email: 'a@b.co', password: '12345678' }), /nombre/, 'pide el nombre');
  await assert.rejects(() => auth.registrar({ nombre: 'Ana', email: 'no-es', password: '12345678' }), /correo/, 'valida el correo');
  await assert.rejects(() => auth.registrar({ nombre: 'Ana', email: 'ana@gmail.com', password: '1234' }), /8 caracteres/, 'pide minimo 8 caracteres');
  assert((await auth.registrar({ nombre: 'Ana Perez', email: 'Ana.Perez@Gmail.com', password: 'clave-segura-1' })).ok, 'se registra');
  const l = await auth.listar(), m = l.find((x) => x.email === 'ana.perez@gmail.com');
  assert(m && m.activo === false && m.pendiente === true && m.rol === 'agente' && m.hash && !JSON.stringify(m).includes('clave-segura-1'), 'queda pendiente, de agente y con la contrasena cifrada');
  let r = await auth.login('ana.perez@gmail.com', 'clave-segura-1');
  assert(!r.token && r.status === 403 && /pendiente/.test(r.error), 'pendiente: no entra y se le explica por que');
  r = await auth.login('ana.perez@gmail.com', 'mala'); assert(r.status === 401 && !/pendiente/.test(r.error), 'con contrasena mala no se revela que existe');
  assert((await auth.loginGoogle('ana.perez@gmail.com')).status === 403, 'pendiente: Google tampoco la deja entrar');
  await auth.editar({ id: m.id, activo: true });
  assert(!(await auth.listar()).find((x) => x.id === m.id).pendiente, 'al activarla deja de estar pendiente');
  assert((await auth.login('ana.perez@gmail.com', 'clave-segura-1')).token, 'activada: ya entra');
  assert((await auth.registrar({ nombre: 'Otra', email: 'ana.perez@gmail.com', password: 'otra-clave-99' })).ok && (await auth.listar()).filter((x) => x.email === 'ana.perez@gmail.com').length === 1, 'un correo repetido no crea otra cuenta ni avisa');
  assert((await auth.registrar({ nombre: 'Fake', email: 'dueno@gmail.com', password: 'otra-clave-99' })).ok && !(await auth.listar()).some((x) => x.email === 'dueno@gmail.com'), 'no se puede registrar el correo del dueno');
  await auth.registrar({ nombre: 'Adm', email: 'admin@empresa.com', password: 'clave-segura-1' });
  assert((await auth.listar()).find((x) => x.email === 'admin@empresa.com').usuario !== 'admin', 'el usuario "admin" queda reservado');
  for (let i = 0; i < 25; i++) await auth.registrar({ nombre: 'X' + i, email: `x${i}@gmail.com`, password: 'clave-segura-1' }).catch(() => {});
  await assert.rejects(() => auth.registrar({ nombre: 'Z', email: 'z@gmail.com', password: 'clave-segura-1' }), /demasiadas/, 'hay tope de solicitudes');
  console.log('registro OK');
})().catch((e) => { console.error(e); process.exit(1); });
