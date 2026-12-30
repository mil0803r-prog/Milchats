// WhatsApp: "Probar la conexion" hace las llamadas de prueba de Meta (leer numero/cuenta/plantillas y enviar hello_world) y dice cual falla.
const assert = require('assert');
process.env.SESSION_SECRET = 'secreto-de-prueba-123456';
const store = require('../lib/store');
const dropi = require('../lib/dropi');
const llamadas = [];
let falla = '';
let PLANTILLAS = [{ name: 'hello_world', status: 'APPROVED', language: 'en_US', components: [] }];
global.fetch = async (url, opts = {}) => {
  const u = String(url); llamadas.push({ u, m: opts.method || 'GET', b: opts.body ? JSON.parse(opts.body) : null });
  const j = (o, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => o, text: async () => '' });
  if (falla && u.includes(falla)) return j({ error: { code: 10, message: '(#10) Application does not have permission for this action' } }, false);
  if (u.includes('/messages')) return j({ messages: [{ id: 'wamid.ABCDEFGHIJKLMNOPQRS' }] });
  if (u.includes('message_templates')) return j({ data: PLANTILLAS });
  if (u.includes('phone_numbers')) return j({ data: [{ display_phone_number: '+51 987' }] });
  return j({ display_phone_number: '+51 987 654 321', verified_name: 'Mil Store', quality_rating: 'GREEN' });
};
const waapi = require('../lib/waapi');
(async () => {
  await store.set('config:wa_api', { token: dropi.cifrar('T'.repeat(40)), phone_id: '123456789012', waba_id: '998877665544' }, 0);
  let r = await waapi.probar({ telefono: '+51 987 654 321' });
  assert(r.ok, 'todas las llamadas pasan');
  assert.deepStrictEqual(r.pasos.map((p) => p.permiso), ['whatsapp_business_management', 'whatsapp_business_management', 'whatsapp_business_management', 'whatsapp_business_messaging']);
  const envio = llamadas.find((l) => l.m === 'POST' && l.u.includes('/123456789012/messages'));
  assert(envio && envio.b.to === '51987654321' && envio.b.template.name === 'hello_world', 'envia hello_world al celular limpio');
  // sin hello_world en la cuenta: usa otra plantilla aprobada, con su idioma y sus variables
  PLANTILLAS = [{ name: 'viejita', status: 'REJECTED', language: 'es', components: [] }, { name: 'aviso_pedido', status: 'APPROVED', language: 'es', components: [{ type: 'BODY', text: 'Hola {{1}}, tu pedido {{2}} va en camino' }] }];
  llamadas.length = 0; r = await waapi.probar({ telefono: '51987654321' });
  const e2 = llamadas.find((l) => l.m === 'POST' && l.u.includes('/messages'));
  assert(r.ok && e2.b.template.name === 'aviso_pedido' && e2.b.template.language.code === 'es' && e2.b.template.components[0].parameters.length === 2, 'usa la plantilla aprobada con su idioma y variables');
  PLANTILLAS = [{ name: 'hello_world', status: 'APPROVED', language: 'en_US', components: [] }];
  falla = 'message_templates'; r = await waapi.probar({ telefono: '51987654321' });
  assert(!r.ok && r.pasos.find((p) => !p.ok).que.includes('plantillas'), 'dice que paso fallo');
  falla = ''; r = await waapi.probar({});
  assert(!r.ok && /Falta el número/.test(r.pasos.find((p) => !p.ok).titulo), 'sin celular lo pide, no envia nada');
  // varios numeros en el mismo BM: comparten cuenta y token; se puede probar y quitar uno a uno
  await waapi.conectar({ phone_id: '555666777888' }); // sin pegar token otra vez: usa el guardado
  let st = await waapi.leer();
  assert(st.numeros.length === 2 && st.waba_id === '998877665544', 'agrega un segundo numero reutilizando cuenta y token');
  llamadas.length = 0; r = await waapi.probar({ telefono: '51987654321', phone_id: '555666777888' });
  assert(r.ok && llamadas.some((l) => l.m === 'POST' && l.u.includes('/555666777888/messages')), 'prueba el numero elegido');
  st = await waapi.quitarNumero('123456789012');
  assert(st.conectado && st.numeros.length === 1 && st.numeros[0].phone_id === '555666777888', 'quitar uno deja los demas conectados');
  st = await waapi.quitarNumero('555666777888');
  assert(!st.conectado && st.numeros.length === 0, 'al quitar el ultimo se desconecta todo');
  console.log('wa_probar OK');
})().catch((e) => { console.error(e); process.exit(1); });
