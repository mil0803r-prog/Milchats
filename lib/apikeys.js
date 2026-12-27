// Llaves de acceso para el MCP: cada llave tiene su nombre, sus permisos, su vencimiento y se puede revocar.
// La llave completa se muestra UNA sola vez al crearla; aqui solo se guarda su huella (sha256).
const crypto = require('crypto');
const store = require('./store');

const KEY = 'config:apikeys';
const MAX_LLAVES = 20;

// Lo que cada permiso deja hacer. Lo que no esta marcado, la llave NO puede hacerlo.
const PERMISOS = {
  leer_config: 'Ver el estado del bot, los flujos y los productos',
  leer_comentarios: 'Leer los comentarios (sin nombres de clientes)',
  leer_mensajes: 'Leer los mensajes de Messenger (sin nombres de clientes)',
  leer_pedidos: 'Leer los pedidos (sin datos de entrega)',
  datos_personales: 'Ver nombres, telefonos y direcciones de clientes',
  bot: 'Encender y apagar el bot',
  flujos: 'Activar o apagar flujos',
  flujos_crear: 'Crear flujos nuevos (siempre quedan apagados hasta que tú los actives)',
  producto: 'Activar o apagar productos y cambiar su prompt',
  flujos_editar: 'Editar flujos que ya existen (pasos, conexiones, nombre, carpeta). No cambia si están encendidos o apagados',
  carpetas: 'Crear y renombrar carpetas de flujos',
  producto_editar: 'Crear productos y editar todo de un producto: datos, precios, preguntas frecuentes, prompt y lo de cada país',
  asistente: 'Ver y editar los prompts y mensajes de los asistentes (Comentarios IA y «Configuración del asistente» de Producto)',
  respuestas: 'Ver y editar el almacenamiento de mensajes (respuestas rápidas)',
  borrar: 'Borrar flujos, carpetas, productos y mensajes guardados (todo va a una papelera y se puede restaurar)',
};
// Atajos para marcar varios permisos de una vez en el panel
const PRESETS = {
  lectura: ['leer_config', 'leer_comentarios', 'leer_mensajes', 'leer_pedidos'],
  configuracion: ['leer_config', 'leer_comentarios', 'leer_mensajes', 'leer_pedidos', 'bot', 'flujos', 'flujos_crear', 'flujos_editar', 'carpetas', 'producto', 'producto_editar', 'asistente', 'respuestas'],
  total: ['leer_config', 'leer_comentarios', 'leer_mensajes', 'leer_pedidos', 'bot', 'flujos', 'flujos_crear', 'flujos_editar', 'carpetas', 'producto', 'producto_editar', 'asistente', 'respuestas', 'borrar'],
};
const ORDEN = Object.keys(PERMISOS);

const huella = (k) => crypto.createHash('sha256').update(String(k)).digest('hex');
const ahora = () => new Date().toISOString();

async function leer() {
  const v = (await store.get(KEY)) || {};
  return Array.isArray(v.items) ? v.items : [];
}
async function guardar(items) { await store.set(KEY, { items }, 0); }

// Datos que ve el panel (nunca la huella completa ni la llave).
const publica = (k) => ({
  id: k.id, nombre: k.nombre, permisos: k.permisos, prefijo: k.prefijo, creada: k.creada, por: k.por,
  vence: k.vence || null, ultimoUso: k.ultimoUso || null, usos: k.usos || 0, activa: k.activa !== false,
  vencida: !!(k.vence && Date.parse(k.vence) < Date.now()),
});
async function listar() { return (await leer()).map(publica); }

async function crear({ nombre, permisos, dias }, por) {
  nombre = String(nombre || '').trim().slice(0, 40);
  if (!nombre) throw new Error('Ponle un nombre a la llave, por ejemplo "Claude de la oficina"');
  const perm = ORDEN.filter((p) => Array.isArray(permisos) && permisos.includes(p));
  if (!perm.length) throw new Error('Marca al menos un permiso');
  const d = dias === '' || dias == null || dias === 0 ? 0 : Number(dias);
  if (!Number.isFinite(d) || d < 0 || d > 365) throw new Error('El vencimiento va de 1 a 365 días (o vacío para que no venza)');
  const items = await leer();
  if (items.length >= MAX_LLAVES) throw new Error(`Máximo ${MAX_LLAVES} llaves. Borra alguna que ya no uses.`);
  const llave = 'mc_' + crypto.randomBytes(24).toString('hex');
  const k = {
    id: crypto.randomBytes(4).toString('hex'), nombre, permisos: perm, huella: huella(llave), prefijo: llave.slice(0, 7),
    creada: ahora(), por: por || null, vence: d ? new Date(Date.now() + d * 86400000).toISOString() : null, activa: true, usos: 0,
  };
  items.push(k);
  await guardar(items);
  return { llave, ...publica(k) };
}

// Cambia los permisos de una llave que ya existe (la llave sigue siendo la misma: quien la usa no tiene que reconfigurar nada).
async function actualizar(id, permisos) {
  const perm = ORDEN.filter((p) => Array.isArray(permisos) && permisos.includes(p));
  if (!perm.length) throw new Error('Marca al menos un permiso');
  const items = await leer();
  const k = items.find((x) => x.id === id);
  if (!k) throw new Error('No encuentro esa llave');
  k.permisos = perm;
  await guardar(items);
  return publica(k);
}

async function revocar(id) {
  const items = await leer();
  const i = items.findIndex((k) => k.id === id);
  if (i < 0) throw new Error('No encuentro esa llave');
  items.splice(i, 1);
  await guardar(items);
}

// Devuelve la llave si el token es valido, no esta revocada ni vencida; si no, null.
async function verificar(token) {
  const t = String(token || '');
  if (!/^mc_[0-9a-f]{48}$/.test(t)) return null;
  const h = huella(t);
  const items = await leer();
  const k = items.find((x) => {
    const a = Buffer.from(x.huella || '', 'hex'), b = Buffer.from(h, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });
  if (!k || k.activa === false) return null;
  if (k.vence && Date.parse(k.vence) < Date.now()) return null;
  return k;
}

// Anota el uso (a lo mucho una vez por minuto, para no escribir en cada llamada).
async function anotarUso(id) {
  if (await store.get(`mcp:uso:${id}`)) return;
  await store.set(`mcp:uso:${id}`, 1, 60);
  const items = await leer();
  const k = items.find((x) => x.id === id);
  if (!k) return;
  k.ultimoUso = ahora(); k.usos = (k.usos || 0) + 1;
  await guardar(items);
}

// Registro de lo que hizo cada llave (para poder revisarlo despues).
async function registrar(llave, herramienta, ok, detalle) {
  await store.push('log:mcp', { ts: ahora(), llave: llave.id, nombre: llave.nombre, herramienta, ok: !!ok, detalle: String(detalle || '').slice(0, 200) });
}
async function registro(n = 100) { return store.lista('log:mcp', n); }

module.exports = { PERMISOS, PRESETS, ORDEN, MAX_LLAVES, listar, crear, actualizar, revocar, verificar, anotarUso, registrar, registro };
