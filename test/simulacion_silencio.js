const assert = require('assert');
process.env.DASHBOARD_PASSWORD = 'clave-dueno-123';
process.env.OPENAI_API_KEY = 'sk-test';
process.env.PAGE_ID = 'PAGE';
process.env.PAGE_ACCESS_TOKEN = 'x';
process.env.BOT_SIN_ESPERA = '1';

// Motivo del silencio: Colombia reconocida, sin flujo y en modo "silencio" -> se explica por que no contesto.
(async () => {
  const comentarios = require('../lib/comentarios');
  const sim = require('../lib/simulacion');
  const cfg = await comentarios.leer();
  const v = { ...cfg.venta, activa: true, bienvenida: '¡Hola! ¿Cuál es tu ciudad?', bienvenida_activa: true, sin_flujo: 'silencio', segunda_ia: true };
  await comentarios.guardar({ ...cfg, venta: v });
  await sim.correr({ usuario: 'motivo', texto: 'Hola', reiniciar: true });
  const r = await sim.correr({ usuario: 'motivo', texto: 'desde bogota' });
  assert.ok(r.silencios.length, 'debe explicar por que no respondio');
  assert.ok(/Silencio|flujo|mensaje/i.test(r.silencios[0].motivo + r.silencios[0].arreglo), 'el motivo menciona que falta');
  console.log('OK simulacion: motivo del silencio →', r.silencios[0].motivo);
  await comentarios.guardar(cfg);
})().catch((e) => { console.error(e); process.exit(1); });
