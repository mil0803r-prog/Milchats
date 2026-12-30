// WhatsApp API oficial de Meta (Cloud API): conexion directa con el numero de WhatsApp Business.
// El token se guarda CIFRADO en el servidor (o en la variable WA_API_TOKEN de Vercel) y nunca vuelve a mostrarse completo.
const store = require('./store');
const dropi = require('./dropi');
const CLAVE = 'config:wa_api';
const GRAPH = 'https://graph.facebook.com/v21.0';

async function crudo() {
  const c = (await store.get(CLAVE).catch(() => null)) || {};
  const token = process.env.WA_API_TOKEN ? String(process.env.WA_API_TOKEN).trim() : dropi.descifrar(c.token);
  // Antes se guardaba un solo numero; ahora es una lista (todos los numeros de un BM comparten cuenta y token)
  const numeros = Array.isArray(c.numeros) ? c.numeros : (c.phone_id ? [{ phone_id: c.phone_id, numero: c.numero || '', nombre: c.nombre || '', calidad: c.calidad || '', ts: c.ts || '' }] : []);
  return { ...c, token, numeros };
}
async function leer() {
  const c = await crudo();
  const p = c.numeros[0] || {};
  return {
    desde_vercel: !!process.env.WA_API_TOKEN, conectado: !!(c.token && c.numeros.length), token_fin: c.token ? '…' + c.token.slice(-4) : '',
    waba_id: c.waba_id || '', numeros: c.numeros,
    phone_id: p.phone_id || '', numero: p.numero || '', nombre: p.nombre || '', calidad: p.calidad || '', ts: p.ts || c.ts || '',
  };
}
async function pedir(token, phoneId) {
  const r = await fetch(`${GRAPH}/${encodeURIComponent(phoneId)}?fields=display_phone_number,verified_name,quality_rating`, { headers: { Authorization: `Bearer ${token}` } });
  let j = {}; try { j = await r.json(); } catch (e) { /* sin cuerpo */ }
  if (!r.ok) {
    const e = (j && j.error) || {};
    const msg = e.code === 190 ? 'Meta dice que ese token no es válido o ya venció. Genera uno nuevo (de usuario del sistema, permanente) y pégalo otra vez.'
      : e.code === 100 || r.status === 404 ? 'Meta no encuentra ese «Identificador del número de teléfono». Cópialo de WhatsApp → Configuración de la API.'
      : e.code === 10 || e.code === 200 ? 'El token no tiene permiso sobre ese número: falta whatsapp_business_messaging y whatsapp_business_management.'
      : 'Meta no aceptó la conexión: ' + String(e.message || r.status).slice(0, 160);
    throw new Error(msg);
  }
  return j;
}
async function conectar({ token, phone_id, waba_id }) {
  if (process.env.WA_API_TOKEN) throw new Error('El token de WhatsApp está puesto en Vercel (WA_API_TOKEN). Para cambiarlo, cambia esa variable en Vercel y vuelve a publicar.');
  const ant = (await store.get(CLAVE).catch(() => null)) || {};
  const t = String(token || '').trim() || dropi.descifrar(ant.token) || '';
  const pid = String(phone_id || ant.phone_id || '').replace(/\D/g, '');
  const wid = String(waba_id || ant.waba_id || '').replace(/\D/g, '');
  if (!t) throw new Error('Pega el token de WhatsApp');
  if (/\s/.test(t) || t.length < 30) throw new Error('Ese token no parece completo. Cópialo entero desde Meta.');
  if (pid.length < 8 || pid.length > 20) throw new Error('Escribe el «Identificador del número de teléfono» (solo números, no es el celular).');
  const j = await pedir(t, pid); // se prueba ANTES de guardar
  const cur = await crudo();
  const numeros = cur.numeros.filter((x) => x.phone_id !== pid);
  numeros.push({ phone_id: pid, numero: j.display_phone_number || '', nombre: j.verified_name || '', calidad: j.quality_rating || '', ts: new Date().toISOString() });
  await store.set(CLAVE, { token: dropi.cifrar(t), waba_id: wid, numeros, ts: new Date().toISOString() }, 0);
  return leer();
}
// Quita UN numero (los demas del BM siguen). Si era el ultimo, se desconecta todo.
async function quitarNumero(phone_id) {
  if (process.env.WA_API_TOKEN && !(await store.get(CLAVE).catch(() => null))) throw new Error('El token está puesto en Vercel (WA_API_TOKEN): quítalo allá.');
  const cur = await crudo();
  const numeros = cur.numeros.filter((x) => x.phone_id !== String(phone_id));
  if (!numeros.length) { await store.borrar(CLAVE); return leer(); }
  await store.set(CLAVE, { token: dropi.cifrar(cur.token), waba_id: cur.waba_id || '', numeros, ts: new Date().toISOString() }, 0);
  return leer();
}
async function desconectar() {
  if (process.env.WA_API_TOKEN) throw new Error('El token está puesto en Vercel (WA_API_TOKEN): quítalo allá.');
  await store.borrar(CLAVE);
  return leer();
}

// Las llamadas que Meta pide como prueba (una por permiso). Cada paso dice si funciono y, si no, por que.
async function llamar(token, metodo, ruta, cuerpo) {
  const r = await fetch(`${GRAPH}${ruta}`, { method: metodo, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined, signal: AbortSignal.timeout(12000) });
  let j = {}; try { j = await r.json(); } catch (e) { /* sin cuerpo */ }
  if (!r.ok || j.error) { const e = j.error || {}; throw new Error(`(#${e.code || r.status}) ${e.message || 'Meta no respondio'}${e.error_data && e.error_data.details ? ' · ' + e.error_data.details : ''}`.slice(0, 300)); }
  return j;
}
// Elige una plantilla APROBADA para la prueba: hello_world si existe (en el idioma que tenga), si no una sin variables, si no la primera aprobada con sus variables de texto llenas.
function elegirPlantilla(lista) {
  const ok = (lista || []).filter((x) => x && x.status === 'APPROVED');
  const nVars = (x) => { const b = (x.components || []).find((k) => k.type === 'BODY'); return b && b.text ? new Set(b.text.match(/\{\{\d+\}\}/g) || []).size : 0; };
  const simple = (x) => !(x.components || []).some((k) => (k.type === 'HEADER' && k.format && k.format !== 'TEXT') || (k.type === 'BUTTONS' && (k.buttons || []).some((b) => /\{\{/.test(b.url || ''))));
  const x = ok.find((p) => p.name === 'hello_world') || ok.find((p) => simple(p) && nVars(p) === 0) || ok.find((p) => simple(p));
  if (!x) return { name: 'hello_world', language: { code: 'en_US' } };
  const n = nVars(x);
  const t = { name: x.name, language: { code: x.language || 'en_US' } };
  if (n) t.components = [{ type: 'body', parameters: Array.from({ length: n }, () => ({ type: 'text', text: 'Prueba' })) }];
  return t;
}
async function probar({ telefono, phone_id } = {}) {
  const c0 = await crudo();
  const sel = c0.numeros.find((x) => x.phone_id === String(phone_id || '')) || c0.numeros[0];
  const c = { ...c0, phone_id: sel ? sel.phone_id : '' };
  if (!(c.token && c.phone_id)) throw new Error('Primero conecta WhatsApp (token e identificador del número).');
  const errores = require('./errores');
  const pasos = [];
  let plantillas = [];
  const paso = async (permiso, que, fn) => {
    try { const d = await fn(); pasos.push({ permiso, que, ok: true, detalle: d || '' }); return true; }
    catch (e) { const x = errores.explicar(e.message); pasos.push({ permiso, que, ok: false, error: e.message, titulo: x.titulo, solucion: x.solucion }); return false; }
  };
  await paso('whatsapp_business_management', 'Leer los datos del número de WhatsApp', async () => {
    const j = await llamar(c.token, 'GET', `/${encodeURIComponent(c.phone_id)}?fields=display_phone_number,verified_name,quality_rating,code_verification_status`);
    return `${j.display_phone_number || ''} · ${j.verified_name || ''}`;
  });
  if (c.waba_id) {
    await paso('whatsapp_business_management', 'Leer los números de la cuenta de WhatsApp Business', async () => {
      const j = await llamar(c.token, 'GET', `/${encodeURIComponent(c.waba_id)}/phone_numbers?fields=display_phone_number,quality_rating&limit=5`);
      return `${(j.data || []).length} número${(j.data || []).length === 1 ? '' : 's'}`;
    });
    await paso('whatsapp_business_management', 'Leer las plantillas de mensajes', async () => {
      const j = await llamar(c.token, 'GET', `/${encodeURIComponent(c.waba_id)}/message_templates?fields=name,status,language,components&limit=50`);
      plantillas = j.data || [];
      return `${(j.data || []).length} plantilla${(j.data || []).length === 1 ? '' : 's'} leída${(j.data || []).length === 1 ? '' : 's'}`;
    });
  } else pasos.push({ permiso: 'whatsapp_business_management', que: 'Leer la cuenta de WhatsApp Business', ok: false, error: 'Falta el identificador de la cuenta de WhatsApp Business', titulo: 'Falta un dato', solucion: 'Desconecta y vuelve a conectar poniendo también el «Identificador de la cuenta de WhatsApp Business».' });
  const tel = String(telefono || '').replace(/\D/g, '');
  if (tel.length >= 8) {
    await paso('whatsapp_business_messaging', 'Enviar un mensaje de prueba', async () => {
      const t = elegirPlantilla(plantillas);
      const j = await llamar(c.token, 'POST', `/${encodeURIComponent(c.phone_id)}/messages`, { messaging_product: 'whatsapp', to: tel, type: 'template', template: t });
      return `Enviado a +${tel} con la plantilla «${t.name}»${j.messages && j.messages[0] ? ' (' + String(j.messages[0].id).slice(0, 18) + '…)' : ''}`;
    });
  } else pasos.push({ permiso: 'whatsapp_business_messaging', que: 'Enviar un mensaje de prueba', ok: false, error: 'Escribe un número de WhatsApp para enviarle la prueba', titulo: 'Falta el número de prueba', solucion: 'Escribe tu celular con el código del país, sin + ni espacios, y pulsa Probar otra vez.' });
  return { ok: pasos.every((p) => p.ok), pasos };
}
module.exports = { leer, conectar, quitarNumero, desconectar, probar, elegirPlantilla };
