// Casilla "No soy un robot" de Cloudflare (Turnstile) para entrar y crear cuenta.
// Solo se activa cuando existe TURNSTILE_SECRET en Vercel: sin esa clave el login funciona como siempre.
const SITEKEY_DEFECTO = '0x4AAAAAAHKZNqrI-SjhRcMl'; // publica, es la que va en la pagina

function activo() { return !!String(process.env.TURNSTILE_SECRET || '').trim(); }
function sitekey() { return activo() ? String(process.env.TURNSTILE_SITEKEY || SITEKEY_DEFECTO).trim() : ''; }

// true = pasa. Si la casilla no se marco o Cloudflare dice que no, false. Si Cloudflare no responde, deja pasar
// (no te quedas fuera por una caida de ellos) y lo avisa en el registro del servidor.
async function verificar(token, ip) {
  if (!activo()) return true;
  const t = String(token || '').trim();
  if (!t || t.length > 4096) return false;
  try {
    const cuerpo = new URLSearchParams({ secret: String(process.env.TURNSTILE_SECRET).trim(), response: t });
    if (ip) cuerpo.set('remoteip', String(ip));
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: cuerpo, signal: AbortSignal.timeout(5000) });
    const j = await r.json();
    return j && j.success === true;
  } catch (e) {
    console.error('[captcha] Cloudflare no respondio, se deja pasar:', String(e.message || e).slice(0, 120));
    return true;
  }
}
const MENSAJE = 'Marca la casilla "Verificando que eres humano" y vuelve a intentar';
module.exports = { activo, sitekey, verificar, MENSAJE };
