// Almacenamiento de mensajes (respuestas rapidas con fotos): reglas de guardado y permisos.
const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.PAGE_ID = 'PAGE'; process.env.PAGE_ACCESS_TOKEN = 'x';
const storage = require('../lib/storage');
const PROPIA = 'https://demo.supabase.co/storage/v1/object/public/milchats/m/';
storage.esPropia = (u) => String(u).startsWith(PROPIA);
const resp = require('../lib/respuestas'), panel = require('../api/panel');
async function call(body, token) {
  let data, status = 200; const res = { setHeader() {}, status(c) { status = c; return res; }, json(o) { data = o; return res; }, end() { return res; }, send(o) { data = o; return res; } };
  await panel({ method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body, query: {} }, res); return { status, data };
}
(async () => {
  // reglas
  const L = resp.limpiar([
    { titulo: ' Precio  y envío ', atajo: '/Precio!', texto: 'Hola {nombre}', fotos: [PROPIA + 'a.jpg', 'https://malo.example.com/x.jpg', PROPIA + 'b.jpg'] },
    { atajo: 'Garantía', texto: '30 días' },
    { texto: '   ', fotos: [] },            // vacio: no se guarda
    { texto: '', fotos: [PROPIA + 'solo.jpg'] }, // solo fotos: si
  ]);
  assert.strictEqual(L.length, 3, 'el mensaje vacio no se guarda');
  assert.strictEqual(L[0].titulo, 'Precio y envío'); assert.strictEqual(L[0].atajo, 'precio', 'atajo en minusculas, sin simbolos');
  assert.deepStrictEqual(L[0].fotos, [PROPIA + 'a.jpg', PROPIA + 'b.jpg'], 'solo fotos subidas a nuestro almacenamiento');
  assert.strictEqual(L[1].atajo, 'garantia', 'sin tildes'); assert.strictEqual(L[1].titulo, '30 días', 'sin titulo usa el texto');
  assert.strictEqual(L[2].titulo, 'Fotos'); assert(L.every((x) => /^[a-z0-9]{4,20}$/.test(x.id)) && new Set(L.map((x) => x.id)).size === 3, 'cada uno con su id');
  assert.throws(() => resp.limpiar([{ atajo: '3', texto: 'x' }]), /solo un número/);
  assert.throws(() => resp.limpiar([{ atajo: 'a', texto: 'x' }, { atajo: 'A', texto: 'y' }]), /repetido/);
  assert.throws(() => resp.limpiar([{ texto: 'x'.repeat(1901) }]), /supera/);
  assert.throws(() => resp.limpiar(Array.from({ length: 61 }, () => ({ texto: 'x' }))), /Máximo 60/);
  assert.strictEqual(resp.limpiar([{ texto: 'x', fotos: Array.from({ length: 9 }, (_, i) => PROPIA + i) }])[0].fotos.length, 5, 'maximo 5 fotos');
  // el id se conserva al volver a guardar
  const otra = resp.limpiar(L); assert.deepStrictEqual(otra.map((x) => x.id), L.map((x) => x.id));
  // API: solo el administrador guarda; todos leen
  assert.strictEqual((await call({ accion: 'respuestas_listar' })).status, 401);
  const adm = (await call({ accion: 'login', usuario: 'admin', password: 'clave-dueno-123' })).data.token;
  await call({ accion: 'equipo_agregar', nombre: 'Ana', usuario: 'ana', password: 'secreta123', rol: 'agente' }, adm);
  const ag = (await call({ accion: 'login', usuario: 'ana', password: 'secreta123' })).data.token;
  assert.strictEqual((await call({ accion: 'guardar_respuestas', items: [{ texto: 'hola' }] }, ag)).status, 403, 'un agente no edita');
  let r = await call({ accion: 'guardar_respuestas', items: L }, adm); assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert.strictEqual(r.data.items.length, 3); assert.strictEqual(r.data.por, 'Administrador');
  r = await call({ accion: 'respuestas_listar' }, ag); assert.strictEqual(r.status, 200); assert.strictEqual(r.data.items.length, 3, 'el agente las lee para usarlas en el chat');
  assert.strictEqual((await call({ accion: 'guardar_respuestas', items: [{ atajo: '7', texto: 'x' }] }, adm)).status, 400);
  assert.strictEqual((await call({ accion: 'respuestas_listar' }, adm)).data.items.length, 3, 'un guardado con error no borra lo anterior');
  // guardar lista vacia vacia el almacen
  r = await call({ accion: 'guardar_respuestas', items: [] }, adm); assert.strictEqual(r.data.items.length, 0);
  console.log('almacen_mensajes OK');
})().catch((e) => { console.error(e); process.exit(1); });
