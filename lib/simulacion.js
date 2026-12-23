// "Probar asistente": conversa con el bot tal como esta configurado (bienvenida, flujos, pais, producto, IA)
// SIN mandar nada a Facebook y SIN tocar tus datos reales.
// Todo lo que el bot escribe en la base va a una copia de la prueba (se lee de lo real, pero lo nuevo queda solo aqui),
// lo que iria a Messenger se junta para mostrarlo en pantalla, y no se mandan avisos al celular ni pedidos a tu webhook.
const { AsyncLocalStorage } = require('async_hooks');
const store = require('./store');
const meta = require('./meta');
const push = require('./push');

const als = new AsyncLocalStorage();
const real = {};
let instalado = false;
const vivo = (e) => e && (!e.exp || e.exp > Date.now());

// Hay una prueba en marcha en esta llamada (si no, todo funciona como siempre).
const activo = () => als.getStore() || null;

function instalar() {
  if (instalado) return;
  instalado = true;
  for (const f of ['get', 'getMany', 'set', 'primeraVez', 'borrar', 'push', 'lista']) real[f] = store[f];
  store.get = async (k) => { const s = als.getStore(); if (!s) return real.get(k); const e = s.kv[k]; return e !== undefined ? (vivo(e) ? e.v : null) : real.get(k); };
  store.getMany = async (ks) => {
    const s = als.getStore(); if (!s) return real.getMany(ks);
    const out = new Array(ks.length), faltan = [];
    ks.forEach((k, i) => { const e = s.kv[k]; if (e !== undefined) out[i] = vivo(e) ? e.v : null; else faltan.push(i); });
    if (faltan.length) { const v = await real.getMany(faltan.map((i) => ks[i])); faltan.forEach((i, j) => { out[i] = v[j]; }); }
    return out;
  };
  store.set = async (k, v, ttl) => { const s = als.getStore(); if (!s) return real.set(k, v, ttl); s.kv[k] = { v: v === undefined ? null : JSON.parse(JSON.stringify(v)), exp: ttl ? Date.now() + ttl * 1000 : 0 }; };
  store.primeraVez = async (k, ttl = 3600) => {
    const s = als.getStore(); if (!s) return real.primeraVez(k, ttl);
    if (vivo(s.kv[k]) && s.kv[k].v !== null) return false;
    s.kv[k] = { v: 1, exp: Date.now() + ttl * 1000 }; return true;
  };
  store.borrar = async (k) => { const s = als.getStore(); if (!s) return real.borrar(k); s.kv[k] = null; };
  store.push = async (l, o, max = 1000) => { const s = als.getStore(); if (!s) return real.push(l, o, max); const a = s.listas[l] = s.listas[l] || []; a.unshift(JSON.parse(JSON.stringify(o))); s.listas[l] = a.slice(0, max); };
  store.lista = async (n, c = 300) => { const s = als.getStore(); if (!s) return real.lista(n, c); return (s.listas[n] || []).slice(0, c); };

  // Lo que iria a Messenger se junta para mostrarlo.
  const f0 = { enviarMensaje: meta.enviarMensaje, enviarAdjunto: meta.enviarAdjunto, escribiendo: meta.escribiendo, perfil: meta.perfil, enviarBoton: meta.enviarBoton, enviarTarjeta: meta.enviarTarjeta };
  meta.enviarBoton = async (psid, texto, titulo, url) => { const s = als.getStore(); if (!s) return f0.enviarBoton(psid, texto, titulo, url); s.salida.push({ tipo: 'boton', texto: String(texto), titulo: String(titulo), url: String(url) }); return {}; };
  meta.enviarTarjeta = async (psid, texto, titulo, url) => { const s = als.getStore(); if (!s) return f0.enviarTarjeta(psid, texto, titulo, url); s.salida.push({ tipo: 'boton', texto: String(texto), titulo: String(titulo), url: String(url) }); return {}; };
  meta.enviarMensaje = async (psid, t) => { const s = als.getStore(); if (!s) return f0.enviarMensaje(psid, t); s.salida.push({ tipo: 'texto', texto: String(t) }); return {}; };
  meta.enviarAdjunto = async (psid, tipo, url) => { const s = als.getStore(); if (!s) return f0.enviarAdjunto(psid, tipo, url); s.salida.push({ tipo: tipo === 'video' ? 'video' : 'imagen', url: String(url) }); return {}; };
  meta.escribiendo = (psid) => { if (!als.getStore()) return f0.escribiendo(psid); return Promise.resolve(); };
  meta.perfil = async (id) => { if (!als.getStore()) return f0.perfil(id); return { nombre: 'Cliente de prueba', foto: '' }; };
  const n0 = push.notificar;
  push.notificar = async (...a) => { if (als.getStore()) return null; return n0(...a); };
}

const clave = (usuario) => `sim:${String(usuario || 'u').replace(/[^\w.-]/g, '').slice(0, 40)}`;
const PSID = (usuario) => 'prueba-' + String(usuario || 'u').replace(/[^\w.-]/g, '').slice(0, 30);

// Una vuelta de la prueba: el "cliente" escribe y se devuelve lo que el bot contesto.
async function correr({ usuario, texto, reiniciar }) {
  instalar();
  const k = clave(usuario), psid = PSID(usuario);
  if (reiniciar) await real.borrar(k);
  const guardado = reiniciar ? null : await real.get(k);
  const s = { kv: (guardado && guardado.kv) || {}, listas: (guardado && guardado.listas) || {}, salida: [], avisos: [], silencios: [] };
  const charla = (guardado && guardado.charla) || [];
  if (String(texto || '').trim()) {
    const bot = require('./bot');
    const t0 = Date.now();
    await als.run(s, () => bot.mensajeDePrueba(psid, String(texto).slice(0, 1000)));
    charla.push({ rol: 'cliente', texto: String(texto).slice(0, 1000) });
    for (const x of s.salida) charla.push({ rol: 'bot', ...x });
    s.ms = Date.now() - t0;
  }
  const e = await estado(s, psid);
  await real.set(k, { kv: limpiar(s.kv), listas: s.listas, charla: charla.slice(-60) }, 3 * 3600);
  if (String(texto || '').trim() && !s.salida.length && !s.silencios.length) s.silencios.push({ motivo: 'El bot no contestó y no quedó anotado el motivo (puede que la IA no tenga datos o que no haya nada configurado para este paso).', arreglo: 'Mira «Sugerir mejoras» o revisa la bienvenida, los flujos y el producto en el panel.' });
  return { salida: s.salida, avisos: s.avisos, silencios: s.silencios, estado: e, charla, ms: s.ms || 0 };
}

function limpiar(kv) { const o = {}; for (const k of Object.keys(kv)) if (vivo(kv[k])) o[k] = kv[k]; return o; }

// Lo que el bot "sabe" del cliente de prueba despues de esa vuelta.
async function estado(s, psid) {
  const g = (k) => (s.kv[k] && vivo(s.kv[k]) ? s.kv[k].v : null);
  const u = g(`ubic:${psid}`), pm = g(`paisman:${psid}`), d = g(`dato:${psid}`);
  const pid = (pm && pm.pais) || (u && (u.pais || '')) || '';
  let waCfg = null;
  try { waCfg = pid ? (await require('./flujopais').leerWhatsapp())[pid] || null : null; } catch (e) { /* sin flujos: no se muestra */ }
  return {
    whatsappEnviado: !!(pid && g(`waok:${pid}:${psid}`)),
    whatsappConfigurado: !!(waCfg && waCfg.activo && String(waCfg.numero || '').replace(/\D/g, '').length >= 8),
    pais: pid,
    paisNombre: (u && u.nombre) || '', bandera: (u && u.bandera) || '',
    ciudad: (u && (u.ciudad || u.departamento)) || '',
    bienvenida: !!g(`bv:${psid}`), segundaRespuesta: !!g(`seg:${psid}`),
    personaAtendiendo: !!g(`humano:${psid}`), conPedido: !!g(`ped:ult:${psid}`),
    celular: (d && d.tel) || '', nombre: (d && d.nombre) || '',
    instruccionIA: g(`fia:${psid}`) || '',
  };
}

// Resumen corto de como esta configurado el bot (para que la IA revise la prueba con contexto).
async function resumenConfig() {
  const comentarios = require('./comentarios'), flujos = require('./flujos');
  const cc = await comentarios.leer(), v = cc.venta || {};
  const fl = (await flujos.listar().catch(() => [])).map((f) => { const i = flujos.inicioDe(f) || {}; return `- ${f.nombre} (${f.activo === false ? 'apagado' : 'activo'}; inicio: ${i.modo || '?'}${i.tablero ? ' tablero ' + i.tablero : ''}${i.palabras && i.palabras.length ? ' palabras: ' + i.palabras.slice(0, 6).join(', ') : ''})`; }).join('\n') || '(sin flujos)';
  return [
    `Negocio: pais ${(cc.negocio || {}).pais || '?'}; contacto ${(cc.negocio || {}).contacto || '-'}; envios ${(cc.negocio || {}).t_envio || '-'}; extra ${(cc.negocio || {}).info_extra || '-'}`,
    `Bienvenida (${v.bienvenida_activa === false ? 'apagada' : 'activa'}): ${v.bienvenida || '(vacia)'}`,
    `Al reconocer el pais: mensaje "${v.pais_ok_mensaje || ''}" (${v.pais_ok_activo === false ? 'apagado' : 'activo'}); si no hay flujo: ${v.sin_flujo}; seguir flujo del tablero: ${v.seguir_tableros !== false ? 'si' : 'no'}; callar tras pedido: ${v.callar_tras_pedido !== false ? 'si' : 'no'}`,
    `Instrucciones de venta (primeros caracteres): ${String(v.prompt || '').slice(0, 1200) || '(vacio)'}`,
    `Flujos:\n${fl}`,
  ].join('\n');
}
async function mejoras(usuario) {
  const g = await real.get(clave(usuario));
  const charla = (g && g.charla) || [];
  return require('./ai').revisarPrueba(charla, await resumenConfig());
}

module.exports = { correr, mejoras, activo, instalar, PSID };
