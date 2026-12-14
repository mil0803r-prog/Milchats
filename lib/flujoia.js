// Crea un flujo de la pizarra a partir de lo que el usuario cuenta (escrito o dictado).
// La IA propone los pasos; aqui se acomodan en el lienzo y se validan. Siempre queda APAGADO para que se revise.
const ai = require('./ai');
const flujos = require('./flujos');
const ubic = require('./ubicacion');
const tablero = require('./tablero');

const SISTEMA = (paises, cols, otros) => `Eres experto en armar flujos de conversacion de ventas por Messenger (pago contra entrega, Latinoamerica). El usuario te cuenta como quiere que converse el bot; tu devuelves el flujo como pasos conectados.

PASOS (campo "tipo"):
- inicio {modo:"palabra"|"tablero"|"manual", palabras:["..."], canal:"ambos"|"mensajes"|"comentarios", tablero:"<id de pais>"}. UNO solo, id "n1". "palabra": arranca cuando el cliente menciona esas palabras. "tablero": arranca cuando el cliente, tras la bienvenida, dice su ciudad y queda en el tablero de ese pais. "manual": solo si otro flujo lo llama.
- mensaje {texto}: lo que envia el bot por Messenger. Puede llevar {nombre}, {ciudad}, {departamento}, {pais} y {variable} de una pregunta anterior. Una linea con --- parte el texto en varios mensajes.
- comentario {texto}: respuesta publica bajo el comentario (solo en flujos que arrancan por comentario).
- media {items:[{medio:"imagen"|"video", url}], texto}: envia una o VARIAS imagenes o videos (hasta 10, en orden) y despues el texto. Solo si el usuario da enlaces https; si no, no pongas este paso.
- espera {seg}: 1 a 8 segundos.
- pregunta {texto, variable}: hace una pregunta y espera la respuesta del cliente; la guarda en "variable" (minusculas, sin espacios).
- condicion {palabras:["..."]}: mira lo ultimo que dijo el cliente. Tiene dos salidas: puerto "si" (dijo alguna de esas palabras) y puerto "no".
- ia {instrucciones}: un agente de IA conversa con el cliente siguiendo esas instrucciones. SIN salida: termina el flujo y la IA sigue conversando. CON salida (un enlace de este paso al siguiente): la IA conversa hasta cumplir su tarea (por ejemplo validar la ciudad o la direccion) y entonces el flujo sigue en el paso unido. Usa la salida cuando el usuario pida "primero validar X y despues enviar Y".
- tablero {destino}: mueve al cliente. destino = "pais:<id>" o "col:<id de columna>".
- humano {texto}: pasa el chat a una persona (texto opcional).
- ir {flujo}: sigue en otro flujo (id).

IDS DE PAISES (para tablero e inicio): ${paises}
COLUMNAS DEL TABLERO: ${cols}
OTROS FLUJOS (para "ir"): ${otros}

REGLAS
- Cada paso tiene id unico ("n1", "n2", ...) y se conecta con "enlaces": {de, puerto, a}. puerto es "" salvo en condicion ("si" / "no"). Cada salida va a UN solo paso. "humano" e "ir" no tienen salida. "ia" puede tener una salida opcional (puerto "").
- Maximo 14 pasos. Un flujo simple de 3 a 8 pasos es mejor que uno enorme.
- Mensajes cortos (1 a 3 lineas), cercanos, espanol latino, 1 a 3 emojis. Usa {nombre} cuando sea natural.
- NO inventes precios, promociones, tiempos de entrega, garantias ni datos de la tienda. Si el usuario no los dio, pregunta al cliente o deja que siga el paso "ia" con instrucciones que digan que use solo los datos del negocio.
- Si el usuario nombra un pais o ciudad de un pais, usa su id de la lista. Si dice "cuando entre al tablero de Colombia", el inicio es modo "tablero".
- Si el usuario pide pasar a una persona, usa "humano". Si pide seguir conversando con la IA, termina con "ia".
- "nombre": titulo corto del flujo (maximo 60 caracteres). "nota": una frase con lo que armaste y lo que le falta decidir al usuario.
RESPONDE UNICAMENTE con un objeto JSON (json): {"nombre":"","nota":"","nodos":[{"id":"n1","tipo":"inicio",...}],"enlaces":[{"de":"n1","puerto":"","a":"n2"}]}`;

// Acomoda los pasos en columnas segun la distancia al Inicio.
function acomodar(nodos, enlaces) {
  const raiz = (nodos.find((n) => n.tipo === 'inicio') || { id: 'n1' }).id;
  const prof = { [raiz]: 0 };
  const cola = [raiz];
  while (cola.length) {
    const id = cola.shift();
    for (const e of enlaces) if (e.de === id && prof[e.a] == null) { prof[e.a] = prof[id] + 1; cola.push(e.a); }
  }
  const max = Math.max(0, ...Object.values(prof));
  const filas = {};
  for (const n of nodos) {
    const d = prof[n.id] == null ? max + 1 : prof[n.id];
    filas[d] = (filas[d] || 0) + 1;
    n.x = 40 + d * 290;
    n.y = 60 + (filas[d] - 1) * 180;
  }
  // el Inicio queda a la altura del medio de lo que le sigue
  const ini = nodos.find((n) => n.tipo === 'inicio');
  if (ini) ini.y = Math.max(60, Math.round(((Math.max(...Object.values(filas)) - 1) * 180) / 2) + 60);
}

async function generar(descripcion) {
  const texto = String(descripcion || '').replace(/\s+/g, ' ').trim();
  if (texto.length < 8) throw new Error('Cuéntame un poco más de cómo quieres que sea el flujo');
  if (texto.length > 2000) throw new Error('El texto es muy largo (máximo 2000 caracteres)');
  const paises = [...ubic.paisesBase(), ...ubic.extras()].map((p) => `${p.id} (${p.nombre})`).join(', ');
  const cols = (await tablero.columnas()).map((c) => `${c.id} (${c.nombre})`).join(', ');
  const otros = (await flujos.listar()).map((f) => `${f.id} (${f.nombre})`).join(', ') || 'ninguno';
  const r = await ai.consultar(SISTEMA(paises, cols, otros), [{ role: 'user', content: texto }], 3500);
  if (!r || !Array.isArray(r.nodos) || !r.nodos.length) throw new Error('La IA no armó un flujo válido. Intenta explicarlo con otras palabras.');
  const nodos = r.nodos.slice(0, 14).map((n) => ({ ...n, x: 0, y: 0 }));
  const ids = new Set(nodos.map((n) => n.id));
  const enlaces = (Array.isArray(r.enlaces) ? r.enlaces : []).filter((e) => e && ids.has(e.de) && ids.has(e.a));
  if (!nodos.some((n) => n.id === 'n1' && n.tipo === 'inicio')) throw new Error('La IA no puso el paso de Inicio. Intenta de nuevo.');
  acomodar(nodos, enlaces);
  let limpio;
  try { limpio = flujos.limpiar({ flujos: [{ id: 'nuevo', nombre: String(r.nombre || 'Flujo con IA').slice(0, 80), activo: false, nodos, enlaces }] }).flujos[0]; }
  catch (e) { throw new Error('La IA armó un flujo con errores (' + e.message + '). Intenta de nuevo.'); }
  return { flujo: limpio, nota: String(r.nota || '').slice(0, 400) };
}

module.exports = { generar, acomodar };
