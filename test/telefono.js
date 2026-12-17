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
