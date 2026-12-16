// "Llevar a flujo": cada vez que enseñas una respuesta para un pais (precio, envio, pregunta frecuente),
// se crea o se actualiza SOLO el flujo de ese pais: carpeta "<Pais>" -> flujo "Respuestas · <Pais>"
//   Inicio (mensajes, solo clientes de ese pais) -> Condicion (palabras) -si-> Mensaje
//                                                                          -no-> Condicion siguiente ...
const flujos = require('./flujos');
const ubic = require('./ubicacion');
const store = require('./store');

const CLAVE_IMG = 'config:imgpais'; // { peru: [{medio:'imagen'|'video', url}], ... } lo que se envia ANTES del precio en el tablero de ese pais
const MAX_IMG = 5;

const MAX_RESPUESTAS = 14; // 14 condiciones + 14 mensajes + inicio = 29 pasos, lejos del tope de 60

function palabrasDe(pregunta, extra) {
  const base = String(Array.isArray(extra) ? extra.join(',') : extra || '').split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  if (base.length) return [...new Set(base)].slice(0, 12);
  const PARADAS = new Set(['para', 'como', 'cual', 'cuales', 'cuanto', 'cuanta', 'donde', 'tienen', 'tiene', 'puedo', 'quiero', 'saber', 'este', 'esta', 'esto', 'esos', 'esas', 'hay', 'que', 'una', 'uno', 'unos', 'unas', 'del', 'los', 'las', 'con', 'por', 'sus', 'mis', 'son', 'ser', 'hola']);
  const w = flujos.norm(pregunta).trim().split(' ').filter((x) => x.length >= 4 && !PARADAS.has(x));
  return [...new Set(w)].slice(0, 6);
}

// pais: id (peru, colombia...). Devuelve { flujo, carpeta, nuevo, actualizado }
async function agregarRespuesta({ pais, pregunta, palabras, respuesta }, quien) {
  pais = String(pais || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!pais) throw new Error('Elige el país');
  respuesta = String(respuesta || '').trim();
  if (!respuesta) throw new Error('Escribe la respuesta');
  const pal = palabrasDe(pregunta, palabras);
  if (!pal.length) throw new Error('Escribe al menos una palabra que diga el cliente (ej: precio, envío)');
  const nombrePais = ubic.infoPais(pais).nombre || pais;
  const v = await flujos.leerTodo();
  const carpetas = v.carpetas.map((c) => ({ ...c })), lista = v.flujos.map((f) => JSON.parse(JSON.stringify(f)));

  let car = carpetas.find((c) => c.nombre.toLowerCase() === nombrePais.toLowerCase());
  if (!car) { car = { id: 'pais-' + pais, nombre: nombrePais }; carpetas.push(car); }

  const id = 'resp-' + pais;
  let f = lista.find((x) => x.id === id);
  const nuevo = !f;
  if (!f) {
    f = { id, nombre: `💬 Respuestas · ${nombrePais}`, carpeta: car.id, activo: true,
      nodos: [{ id: 'n1', tipo: 'inicio', x: 40, y: 140, modo: 'palabra', canal: 'mensajes', palabras: [], pais }], enlaces: [] };
    lista.push(f);
  }
  const ini = f.nodos.find((n) => n.tipo === 'inicio');
  const conds = f.nodos.filter((n) => n.tipo === 'condicion');
  const clave = (n) => (n.palabras || []).map((p) => flujos.norm(p).trim()).sort().join('|');
  const mia = pal.map((p) => flujos.norm(p).trim()).sort().join('|');
  let cond = conds.find((n) => clave(n) === mia);
  let actualizado = false;
  if (cond) {
    // misma pregunta: se cambia el texto del mensaje que sale por "si"
    const enl = f.enlaces.find((e) => e.de === cond.id && e.puerto === 'si');
    const msj = enl && f.nodos.find((n) => n.id === enl.a && n.tipo === 'mensaje');
    if (msj) { msj.texto = respuesta; actualizado = true; }
  }
  if (!actualizado) {
    if (conds.length >= MAX_RESPUESTAS) throw new Error(`El flujo de ${nombrePais} ya tiene ${MAX_RESPUESTAS} respuestas. Abre Flujos y borra alguna.`);
    const k = conds.length;
    const nid = (p) => p + (Math.max(0, ...f.nodos.map((n) => Number(String(n.id).replace(/\D/g, '')) || 0)) + 1);
    const idC = nid('n'); f.nodos.push({ id: idC, tipo: 'condicion', x: 330 + k * 300, y: 140, palabras: pal });
    const idM = nid('n'); f.nodos.push({ id: idM, tipo: 'mensaje', x: 330 + k * 300, y: 330, texto: respuesta });
    f.enlaces.push({ de: idC, puerto: 'si', a: idM });
    const ult = conds[conds.length - 1];
    if (ult) f.enlaces.push({ de: ult.id, puerto: 'no', a: idC });
    else f.enlaces.push({ de: ini.id, puerto: '', a: idC });
  }
  // El Inicio se activa con cualquiera de las palabras de las condiciones
  const todas = new Set();
  for (const n of f.nodos) if (n.tipo === 'condicion') for (const p of n.palabras || []) todas.add(p);
  ini.palabras = [...todas].slice(0, 30);
  ini.pais = pais; ini.canal = 'mensajes'; ini.modo = 'palabra';
  f.activo = true; f.carpeta = car.id;
  aplicarImagenes(f, (await leerImagenes())[pais]); // antes del precio siempre va la imagen del tablero de ese pais

  const r = await flujos.guardarSeguro({ carpetas, flujos: lista }, quien);
  return { flujo: id, nombreFlujo: f.nombre, carpeta: car.nombre, nuevo, actualizado, apagados: r.apagados };
}

const esPrecio = (n) => n.tipo === 'condicion' && (n.palabras || []).some((p) => /^(precio|precios|cuesta|cuanto|valor|costo)$/.test(flujos.norm(p).trim()));

async function leerImagenes() { return (await store.get(CLAVE_IMG)) || {}; }

// Pone (o quita) el paso de imagen/video justo antes del mensaje del precio: Condicion -si-> [Imagen] -> Mensaje
function aplicarImagenes(f, items) {
  const lista = (items || []).filter((x) => x && /^https:\/\/\S+$/i.test(x.url || '')).slice(0, MAX_IMG);
  let cambio = false;
  for (const c of f.nodos.filter(esPrecio)) {
    const enl = f.enlaces.find((e) => e.de === c.id && e.puerto === 'si');
    if (!enl) continue;
    const destino = f.nodos.find((n) => n.id === enl.a);
    const idImg = 'ig' + c.id;
    if (destino && destino.id === idImg) {
      if (lista.length) { destino.items = lista.map((x) => ({ medio: x.medio === 'video' ? 'video' : 'imagen', url: x.url })); cambio = true; }
      else { // quitar: la condicion vuelve a apuntar al mensaje
        const sig = f.enlaces.find((e) => e.de === idImg);
        f.nodos = f.nodos.filter((n) => n.id !== idImg);
        f.enlaces = f.enlaces.filter((e) => e.de !== idImg && !(e.de === c.id && e.puerto === 'si'));
        if (sig) f.enlaces.push({ de: c.id, puerto: 'si', a: sig.a });
        cambio = true;
      }
    } else if (lista.length && destino) {
      f.nodos.push({ id: idImg, tipo: 'media', x: Math.max(0, destino.x - 150), y: destino.y, items: lista.map((x) => ({ medio: x.medio === 'video' ? 'video' : 'imagen', url: x.url })), texto: '' });
      destino.y = destino.y + 190;
      f.enlaces = f.enlaces.filter((e) => !(e.de === c.id && e.puerto === 'si'));
      f.enlaces.push({ de: c.id, puerto: 'si', a: idImg }, { de: idImg, puerto: '', a: destino.id });
      cambio = true;
    }
  }
  return cambio;
}

// Guarda las imagenes del precio de un pais y las aplica al flujo de ese pais (si ya existe)
async function guardarImagenes(pais, items, quien) {
  pais = String(pais || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!pais) throw new Error('Elige el país');
  const lista = (Array.isArray(items) ? items : []).slice(0, MAX_IMG).map((x) => ({ medio: x && x.medio === 'video' ? 'video' : 'imagen', url: String((x && x.url) || '').trim().slice(0, 600) })).filter((x) => x.url);
  if (lista.some((x) => !/^https:\/\/\S+$/i.test(x.url))) throw new Error('Cada imagen o video necesita un enlace que empiece con https://');
  const todo = await leerImagenes();
  if (lista.length) todo[pais] = lista; else delete todo[pais];
  await store.set(CLAVE_IMG, todo, 0);
  const v = await flujos.leerTodo();
  const f = v.flujos.find((x) => x.id === 'resp-' + pais);
  let aplicado = false;
  if (f && aplicarImagenes(f, lista)) { await flujos.guardarSeguro(v, quien); aplicado = true; }
  return { imagenes: lista, aplicado };
}

module.exports = { agregarRespuesta, palabrasDe, guardarImagenes, leerImagenes, aplicarImagenes };
