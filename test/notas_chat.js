// Las notas amarillas del chat: avisan de un fallo o guardan un apunte del equipo, y NUNCA son un mensaje ni cuentan como respuesta.
process.env.SUPABASE_URL = ''; process.env.SUPABASE_SERVICE_KEY = ''; process.env.UPSTASH_REDIS_REST_URL = ''; process.env.KV_REST_API_URL = '';
const assert = require('assert');
const store = require('../lib/store');
const notas = require('../lib/notas');
(async () => {
  assert.strictEqual(await notas.falloEnvio('wa:c1', 'Un mensaje del asistente no pudo ser enviado', 'Pasaron más de 24 horas desde el último mensaje de este cliente. (#131047)'), true);
  assert.strictEqual(await notas.falloEnvio('wa:c1', 'Un mensaje del asistente no pudo ser enviado', 'Pasaron más de 24 horas desde el último mensaje de este cliente. (#131047)'), false, 'el mismo fallo no se repite en el chat');
  await notas.poner('wa:c1', { titulo: '📝 Nota del equipo', texto: 'Pidió cambio de dirección', por: 'Ana' });
  const f = (await store.listaPor('log:mensajes', 'psid', 'wa:c1', 50)).filter((m) => m.rol === 'nota');
  assert.strictEqual(f.length, 2);
  assert(/Un mensaje del asistente no pudo ser enviado/.test(f.find((m) => m.por === 'Sistema').texto) && /24 horas/.test(f.find((m) => m.por === 'Sistema').texto), 'la del sistema explica que paso');
  assert.strictEqual(await notas.falloEnvio('1234', 'x', 'y'), false, 'Messenger no lleva notas');
  assert(f.find((m) => m.por === 'Ana').texto.includes('Pidió cambio de dirección'), 'la del equipo lleva su texto');
  // una nota no es una respuesta: los recordatorios no deben creer que el bot ya contestó
  await store.push('log:mensajes', { psid: 'wa:c2', rol: 'cliente', texto: 'hola', ts: new Date(Date.now() - 3600e3).toISOString() });
  await notas.poner('wa:c2', { titulo: 'x', texto: 'y' });
  const src = require('fs').readFileSync(require('path').join(__dirname, '../lib/recordatorios.js'), 'utf8');
  assert(/m\.rol !== 'nota'/.test(src), 'los recordatorios ignoran las notas');
  console.log('OK: notas del chat');
})().catch((e) => { console.error(e); process.exit(1); });
