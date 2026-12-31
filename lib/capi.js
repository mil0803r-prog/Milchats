// API de Conversiones de Meta (eventos al Pixel), con el canal de mensajes de WhatsApp.
// Permiso: whatsapp_business_manage_events. El token del Pixel se guarda CIFRADO y nunca vuelve a mostrarse completo.
const store = require('./store');
const ctx = require('./ctx');
// La clave de Vercel es solo del espacio del dueno: un espacio nuevo conecta la suya
const envCapi = () => (ctx.ws() ? '' : process.env.CAPI_TOKEN);
const dropi = require('./dropi');
const waapi = require('./waapi');
const CLAVE = 'config:capi';
const GRAPH = 'https://graph.facebook.com/v21.0';

async function crudo() {
  const c = (await store.get(CLAVE).catch(() => null)) || {};
  const token = envCapi() ? String(envCapi()).trim() : dropi.descifrar(c.token);
  return { ...c, token };
}
async function leer() {
  const c = await crudo();
  return { desde_vercel: !!envCapi(), conectado: !!(c.token && c.pixel_id), token_fin: c.token ? '…' + c.token.slice(-4) : '', pixel_id: c.pixel_id || '', nombre: c.nombre || '', test_code: c.test_code || '', ts: c.ts || '' };
}
async function llamar(token, metodo, ruta, cuerpo) {
  const r = await fetch(`${GRAPH}${ruta}${ruta.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(token)}`, { method: metodo, headers: { 'Content-Type': 'application/json' }, body: cuerpo ? JSON.stringify(cuerpo) : undefined, signal: AbortSignal.timeout(12000) });
  let j = {}; try { j = await r.json(); } catch (e) { /* sin cuerpo */ }
  if (!r.ok || j.error) {
    const e = j.error || {};
    const det = [e.error_user_title, e.error_user_msg, e.error_subcode ? 'subcódigo ' + e.error_subcode : '', e.error_data && e.error_data.details ? JSON.stringify(e.error_data).slice(0, 160) : '', e.fbtrace_id ? 'trace ' + e.fbtrace_id : ''].filter(Boolean).join(' · ');
    throw new Error(`(#${e.code || r.status}) ${e.message || 'Meta no respondio'}${det ? ' · ' + det : ''}`.slice(0, 480));
  }
  return j;
}
async function conectar({ token, pixel_id, test_code }) {
  if (envCapi()) throw new Error('El token está puesto en Vercel (CAPI_TOKEN). Para cambiarlo, cambia esa variable en Vercel y vuelve a publicar.');
  const ant = (await store.get(CLAVE).catch(() => null)) || {};
  const t = String(token || '').trim() || dropi.descifrar(ant.token) || '';
  const pid = String(pixel_id || ant.pixel_id || '').replace(/\D/g, '');
  if (!t) throw new Error('Pega el token de acceso del Pixel');
  if (/\s/.test(t) || t.length < 30) throw new Error('Ese token no parece completo. Cópialo entero desde Meta.');
  if (pid.length < 8 || pid.length > 20) throw new Error('Escribe el ID del Pixel (solo números).');
  let nombre = '';
  try { const j = await llamar(t, 'GET', `/${pid}?fields=name`); nombre = j.name || ''; }
  catch (e) { if (/\(#190\)/.test(e.message)) throw new Error('Meta dice que ese token no es válido o ya venció. Genera uno nuevo en Events Manager.'); /* otros errores: se guarda igual, el token de Conversiones a veces no puede leer el nombre */ }
  await store.set(CLAVE, { token: dropi.cifrar(t), pixel_id: pid, nombre, test_code: String(test_code || ant.test_code || '').trim().slice(0, 30), ts: new Date().toISOString() }, 0);
  return leer();
}
async function desconectar() {
  if (envCapi()) throw new Error('El token está puesto en Vercel (CAPI_TOKEN): quítalo allá.');
  await store.borrar(CLAVE);
  return leer();
}
// Un evento de WhatsApp (Compra, Lead...). ctwa_clid viene del anuncio "clic a WhatsApp"; sin el, Meta lo acepta pero no lo une a un anuncio.
async function enviar({ evento = 'Purchase', ctwa_clid, valor, moneda = 'USD', prueba = false } = {}) {
  const c = await crudo();
  if (!(c.token && c.pixel_id)) throw new Error('Primero conecta el Pixel (ID y token).');
  const wa = await waapi.leer();
  if (!wa.waba_id) throw new Error('Falta el identificador de la cuenta de WhatsApp Business (conecta WhatsApp API con ese dato).');
  const ev = { event_name: evento, event_time: Math.floor(Date.now() / 1000), event_id: 'mc-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), action_source: 'business_messaging', messaging_channel: 'whatsapp',
    user_data: { whatsapp_business_account_id: wa.waba_id, ...(ctwa_clid ? { ctwa_clid: String(ctwa_clid) } : {}) } };
  if (valor !== undefined && valor !== null && valor !== '') ev.custom_data = { currency: String(moneda).toUpperCase(), value: Number(valor) };
  const cuerpo = { data: [ev] };
  if (prueba && c.test_code) cuerpo.test_event_code = c.test_code;
  const j = await llamar(c.token, 'POST', `/${c.pixel_id}/events`, cuerpo);
  return { recibidos: j.events_received || 0, mensajes: j.messages || [], trace: j.fbtrace_id || '' };
}
// La llamada de prueba que Meta pide para whatsapp_business_manage_events
async function probar({ ctwa_clid } = {}) {
  const errores = require('./errores');
  const pasos = [];
  try {
    const r = await enviar({ evento: 'Purchase', ctwa_clid: String(ctwa_clid || '').trim() || undefined, valor: 1, moneda: 'USD', prueba: true });
    pasos.push({ permiso: 'whatsapp_business_manage_events', que: 'Enviar un evento de compra de prueba al Pixel', ok: r.recibidos > 0, detalle: `Meta recibió ${r.recibidos} evento${r.recibidos === 1 ? '' : 's'}${(await crudo()).test_code ? ' (modo prueba)' : ''}`, ...(r.recibidos > 0 ? {} : { error: 'Meta no confirmó el evento', titulo: 'Meta no confirmó el evento' }) });
  } catch (e) { const x = errores.explicar(e.message); pasos.push({ permiso: 'whatsapp_business_manage_events', que: 'Enviar un evento de compra de prueba al Pixel', ok: false, error: e.message, titulo: x.titulo, solucion: x.solucion }); }
  return { ok: pasos.every((p) => p.ok), pasos };
}
module.exports = { leer, conectar, desconectar, enviar, probar };
