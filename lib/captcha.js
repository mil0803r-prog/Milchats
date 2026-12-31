// Casilla "No soy un robot" de Cloudflare (Turnstile) para entrar y crear cuenta.
// Solo se activa cuando existe TURNSTILE_SECRET en Vercel: sin esa clave el login funciona como siempre.
const SITEKEY_DEFECTO = '0x4AAAAAAHKZNqrI-SjhRcMl'; // publica, es la que va en la pagina

function activo() { return !!String(process.env.TURNSTILE_SECRET || '').trim(); }
function sitekey() { return activo() ? String(process.env.TURNSTILE_SITEKEY || SITEKEY_DEFECTO).trim() : ''; }

// Devuelve { ok, codigo }. ok=false solo si la casilla no se marco o Cloudflare dice que ese token es malo (codigo = motivo).
// Si el problema es de configuracion (clave secreta mala) o Cloudflare no responde, deja pasar para que nunca te quedes fuera, y lo avisa en el registro.
const CONFIG_MALA = ['invalid-input-secret', 'missing-input-secret', 'internal-error'];
async function verificar(token, ip) {
  if (!activo()) return { ok: true, codigo: '' };
  const t = String(token || '').trim();
  if (!t || t.length > 4096) return { ok: false, codigo: 'sin-casilla' };
  try {
    const cuerpo = new URLSearchParams({ secret: String(process.env.TURNSTILE_SECRET).trim(), response: t });
    if (ip) cuerpo.set('remoteip', String(ip));
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: cuerpo, signal: AbortSignal.timeout(5000) });
    const j = await r.json();
    if (j && j.success === true) return { ok: true, codigo: '' };
    const codigos = (j && j['error-codes']) || [];
    if (codigos.some((c) => CONFIG_MALA.includes(c))) { console.error('[captcha] la clave secreta TURNSTILE_SECRET esta mal, se deja pasar:', codigos.join(',')); return { ok: true, codigo: codigos[0] }; }
    return { ok: false, codigo: String(codigos[0] || 'rechazado') };
  } catch (e) {
    console.error('[captcha] Cloudflare no respondio, se deja pasar:', String(e.message || e).slice(0, 120));
    return { ok: true, codigo: 'sin-respuesta' };
  }
}
const mensaje = (codigo) => codigo === 'sin-casilla'
  ? 'Espera un segundo a que termine la verificación y pulsa Entrar de nuevo'
  : `No se pudo verificar que eres humano. Actualiza la página (Ctrl+F5) e intenta de nuevo (motivo: ${codigo || 'desconocido'})`;
module.exports = { activo, sitekey, verificar, mensaje };
