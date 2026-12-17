const assert = require('assert');
const t = require('../lib/telefono');
assert.strictEqual(t.bonito(t.extraer('mi cel es 300 123 4567')), '300 123 4567');
assert.strictEqual(t.bonito(t.extraer('+57 3001234567 gracias')), '+57 300 123 4567');
assert.strictEqual(t.extraer('son 1.250.000'), null);
assert.strictEqual(t.extraer('el 12/05/2024'), null);
assert.strictEqual(t.extraer('precio 90000'), null);
assert.strictEqual(t.extraer('0000000000'), null);
for (const x of ['3243906685', 'Cra 12 34 56 3243906685', 'Calle 45 # 12-30 apto 301 3243906685', 'Carrera 7 No 45 20 Apto 301 3243906685 Bogota', '324-390-6685', 'tel:3243906685.']) {
  assert.strictEqual(t.bonito(t.extraer(x)), '324 390 6685', x);
}
assert.strictEqual(t.bonito(t.extraer('+57 324 390 6685')), '+57 324 390 6685');
assert.strictEqual(t.extraer('precio 90000 el 12/05/2024'), null);
const m = t.mapa([
  { psid: 'a', rol: 'cliente', texto: 'mi cel 3001112222', ts: '2026-01-01T10:00:00Z' },
  { psid: 'a', rol: 'cliente', texto: 'mejor 3003334444', ts: '2026-01-01T11:00:00Z' },
  { psid: 'a', rol: 'bot', texto: '3009999999', ts: '2026-01-01T12:00:00Z' },
  { psid: 'b', rol: 'cliente', texto: 'hola', ts: '2026-01-01T10:00:00Z' },
], [{ psid: 'b', telefono: '3015556666' }]);
assert.strictEqual(m.a, '300 333 4444');
assert.strictEqual(m.b, '301 555 6666');
console.log('telefono OK');
// ---- cada pais con su formato ----
const D = (x, p) => { const d = t.detectar(x, p); return d && { n: t.bonito(d.num, d.pais), p: d.pais }; };
const casos = [
  ['mi cel 3243906685', null, '324 390 6685', 'colombia'],
  ['+57 324 390 6685', null, '+57 324 390 6685', 'colombia'],
  ['0991234567', null, '099 123 4567', 'ecuador'],
  ['+593 99 123 4567', null, '+593 99 123 4567', 'ecuador'],
  ['+51 987654321', null, '+51 987 654 321', 'peru'],
  ['987654321', 'peru', '987 654 321', 'peru'],
  ['5123 4567', 'guatemala', '5123 4567', 'guatemala'],
  ['+502 5123-4567', null, '+502 5123 4567', 'guatemala'],
  ['Zona 10, 5a avenida 12-34 51234567', 'guatemala', '5123 4567', 'guatemala'],
  ['55 1234 5678', 'mexico', '55 1234 5678', 'mexico'],
  ['3312345678', 'mexico', '33 1234 5678', 'mexico'],
  ['+52 81 1234 5678', null, '+52 81 1234 5678', 'mexico'],
  ['6123 4567', 'panama', '6123 4567', 'panama'],
  ['+507 6123 4567', null, '+507 6123 4567', 'panama'],
  ['51234567', 'cuba', '5123 4567', 'cuba'],
  ['+53 5 1234567', null, '+53 5123 4567', 'cuba'],
  ['8123 4567', 'nicaragua', '8123 4567', 'nicaragua'],
  ['9912 3456', 'honduras', '9912 3456', 'honduras'],
  ['7123 4567', 'el-salvador', '7123 4567', 'el-salvador'],
  ['8312 3456', 'costa-rica', '8312 3456', 'costa-rica'],
  ['809 555 1234', 'republica-dominicana', '809 555 1234', 'republica-dominicana'],
  ['+1 829 555 1234', null, '+1 829 555 1234', 'republica-dominicana'],
  ['9 1234 5678', 'chile', '9 1234 5678', 'chile'],
];
for (const [x, p, n, pa] of casos) assert.deepStrictEqual(D(x, p), { n, p: pa }, x + ' / ' + p);
// El numero de la calle o de la zona no se confunde con un celular de 8 cifras.
assert.strictEqual(t.extraer('5a avenida 12-34 zona 10', 'guatemala'), null);
assert.strictEqual(t.extraer('Calle 5 # 10-20 apto 301', 'panama'), null);
// Con el pais del cliente conocido, un formato de otro pais sin +codigo no se toma por suyo.
assert.strictEqual(D('3243906685', 'guatemala').p, null);
// Sin +codigo y sin pais, un numero de 8 cifras sigue guardandose, pero sin decir de que pais es.
assert.strictEqual(D('51234567').p, null);
// Si trae +codigo manda el codigo aunque el cliente figure en otro pais.
assert.deepStrictEqual(D('+57 324 390 6685', 'guatemala'), { n: '+57 324 390 6685', p: 'colombia' });
// mapa() con el pais de cada cliente
const mp = t.mapa([{ psid: 'g', rol: 'cliente', texto: 'es el 51234567', ts: '2026-01-01T10:00:00Z' }], [], { g: 'guatemala' });
assert.strictEqual(mp.g, '5123 4567');
console.log('telefono por pais OK');
