// WhatsApp API oficial de Meta (Cloud API): conexion directa con el numero de WhatsApp Business.
// El token se guarda CIFRADO en el servidor (o en la variable WA_API_TOKEN de Vercel) y nunca vuelve a mostrarse completo.
const store = require('./store');
const dropi = require('./dropi');
const CLAVE = 'config:wa_api';
const GRAPH = 'https://graph.facebook.com/v21.0';

async function crudo() {
  const c = (await store.get(CLAVE).catch(() => null)) || {};
  const token = process.env.WA_API_TOKEN ? String(process.env.WA_API_TOKEN).trim() : dropi.descifrar(c.token);
  return { ...c, token };
}
async function leer() {
  const c = await crudo();
  return {
    desde_vercel: !!process.env.WA_API_TOKEN, conectado: !!(c.token && c.phone_id), token_fin: c.token ? '…' + c.token.slice(-4) : '',
    phone_id: c.phone_id || '', waba_id: c.waba_id || '', numero: c.numero || '', nombre: c.nombre || '', calidad: c.calidad || '', ts: c.ts || '',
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
  await store.set(CLAVE, { token: dropi.cifrar(t), phone_id: pid, waba_id: wid, numero: j.display_phone_number || '', nombre: j.verified_name || '', calidad: j.quality_rating || '', ts: new Date().toISOString() }, 0);
  return leer();
}
async function desconectar() {
  if (process.env.WA_API_TOKEN) throw new Error('El token está puesto en Vercel (WA_API_TOKEN): quítalo allá.');
  await store.borrar(CLAVE);
  return leer();
}
module.exports = { leer, conectar, desconectar };
