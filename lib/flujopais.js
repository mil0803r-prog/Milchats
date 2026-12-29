// "Llevar a flujo": cada vez que enseñas una respuesta para un pais (precio, envio, pregunta frecuente),
// se crea o se actualiza SOLO el flujo de ese pais: carpeta "<Pais>" -> flujo "Respuestas · <Pais>"
//   Inicio (mensajes, solo clientes de ese pais) -> Condicion (palabras) -si-> Mensaje
//                                                                          -no-> Condicion siguiente ...
const flujos = require('./flujos');
const ubic = require('./ubicacion');
const store = require('./store');

const CLAVE_IMG = 'config:imgpais'; // { peru: [{medio:'imagen'|'video', url}], ... } lo que se envia ANTES del precio en el tablero de ese pais
const MAX_IMG = 5;


// ---- UNA carpeta por pais (con su color y su icono): todo flujo que se crea para un pais cae ahi ----
const PALETA = ['#0ea5e9', '#f59e0b', '#16a34a', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6', '#eab308', '#6366f1', '#f97316', '#84cc16', '#06b6d4', '#d946ef', '#64748b'];
const COLOR_FIJO = { guatemala: '#0ea5e9', colombia: '#f59e0b', mexico: '#16a34a', peru: '#ef4444', ecuador: '#eab308', panama: '#6366f1' };
function colorPais(pais) {
  if (COLOR_FIJO[pais]) return COLOR_FIJO[pais];
  let h = 0; for (const ch of String(pais)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const usados = new Set(Object.values(COLOR_FIJO));
  const libres = PALETA.filter((c) => !usados.has(c));
  return libres[h % libres.length];
}
function pintarCarpeta(c, pais) {
  const i = ubic.infoPais(pais);
  if (!c.color) c.color = colorPais(pais);
  if (!c.icono) c.icono = (i && i.bandera) || '🌎';
}
function carpetaPais(carpetas, pais, nombrePais) {
  const n = (x) => flujos.norm(String(x || '')).trim();
  let car = carpetas.find((c) => c.id === 'pais-' + pais) || carpetas.find((c) => n(c.nombre) === n(nombrePais));
  if (!car) { car = { id: 'pais-' + pais, nombre: String(nombrePais).slice(0, 40) }; carpetas.push(car); }
  car.nombre = String(nombrePais).slice(0, 40);
  pintarCarpeta(car, pais);
  return car;
}
// ¿Hay carpetas sueltas (WhatsApp / Libre), sin color o con un nombre que no es solo el pais?
function necesitaOrden(v) {
  return (v.carpetas || []).some((c) => {
    if (/^(?:wa|libre)-.+$/.test(String(c.id || ''))) return true;
    const pais = paisDeCarpeta(c);
    return !!pais && (!c.color || !c.icono || c.nombre !== (ubic.infoPais(pais).nombre || c.nombre));
  });
}
// De que pais es una carpeta (por su id o por su nombre), o ''
function paisDeCarpeta(c) {
  const m = /^(?:pais|wa|libre)-(.+)$/.exec(String(c.id || ''));
  if (m && ubic.infoPais(m[1]).nombre) return m[1];
  const n = (x) => flujos.norm(String(x || '')).trim();
  const todos = [...ubic.paisesBase(), ...ubic.personalizados(), ...ubic.extras()];
  const x = todos.find((p) => p && p.nombre && n(p.nombre) === n(c.nombre));
  return x ? x.id : '';
}
// Junta las carpetas sueltas (WhatsApp, Libre) en la del pais y les pone color e icono a todas
async function ordenarCarpetas(quien) {
  const v = await flujos.leerTodo();
  const carpetas = v.carpetas.map((c) => ({ ...c })), lista = v.flujos.map((f) => JSON.parse(JSON.stringify(f)));
  let unidas = 0;
  for (const c of [...carpetas]) {
    const m = /^(?:wa|libre)-(.+)$/.exec(c.id);
    if (!m) continue;
    const pais = m[1];
    const car = carpetaPais(carpetas, pais, ubic.infoPais(pais).nombre || pais);
    if (car.id === c.id) continue;
    for (const f of lista) if (f.carpeta === c.id) f.carpeta = car.id;
    carpetas.splice(carpetas.indexOf(c), 1); unidas++;
  }
  let pintadas = 0;
  for (const c of carpetas) {
    const pais = paisDeCarpeta(c); if (!pais) continue;
    const nom = ubic.infoPais(pais).nombre || c.nombre;
    if (!c.color || !c.icono || c.nombre !== nom) { c.nombre = nom.slice(0, 40); pintarCarpeta(c, pais); pintadas++; }
  }
  const r = await flujos.guardarSeguro({ carpetas, flujos: lista }, quien);
  return { unidas, pintadas, carpetas: carpetas.length, apagados: r.apagados };
}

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

  const car = carpetaPais(carpetas, pais, nombrePais);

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
  if (nuevo) f.activo = true; // si el flujo ya existia y el dueño lo apagó, se queda apagado
  f.carpeta = car.id;
  aplicarImagenes(f, (await leerImagenes())[pais]); // antes del precio siempre va la imagen del tablero de ese pais

  const r = await flujos.guardarSeguro({ carpetas, flujos: lista }, quien);
  return { flujo: id, nombreFlujo: f.nombre, carpeta: car.nombre, nuevo, actualizado, apagados: r.apagados };
}

// "Excepcion libre": cuando el cliente de un pais dice ciertas palabras (o CUALQUIER cosa, si no pones palabras) se le responde
// lo que escribas. Varios mensajes se separan con una linea "---". Cada excepcion es su propio flujo en la carpeta del pais.
const MAX_EXCEPCIONES = 8;

// ---- Mensaje con boton de WhatsApp por pais: vive en su propia carpeta "📲 WhatsApp · <Pais>" (flujo "wa-<pais>")
const idPais = (p) => String(p || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30);
function whatsappDe(lista) {
  const out = {};
  for (const f of lista || []) {
    if (!/^wa-[a-z0-9-]+$/.test(f.id)) continue;
    const w = (f.nodos || []).find((x) => x.tipo === 'whatsapp');
    if (!w) continue;
    out[f.id.slice(3)] = { flujo: f.id, activo: f.activo !== false, numero: w.numero || '', boton: w.boton || '', texto: w.texto || '', texto_wa: w.texto_wa || '' };
  }
  return out;
}
async function leerWhatsapp() { return whatsappDe(await flujos.listar()); }
async function guardarWhatsapp({ pais, activo, numero, boton, texto, texto_wa }, quien) {
  pais = idPais(pais);
  if (!pais) throw new Error('Elige el país');
  numero = String(numero || '').replace(/\D/g, '');
  if (activo && numero.length < 8) throw new Error('Escribe el número de WhatsApp con el código del país (ejemplo 573001234567)');
  if (numero.length > 15) throw new Error('Ese número es muy largo');
  texto = String(texto || '').trim();
  if (texto.length > 600) throw new Error('El mensaje es muy largo (máximo 600 caracteres)');
  const nombrePais = ubic.infoPais(pais).nombre || pais;
  const v = await flujos.leerTodo();
  const carpetas = v.carpetas.map((c) => ({ ...c })), lista = v.flujos.map((f) => JSON.parse(JSON.stringify(f)));
  const car = carpetaPais(carpetas, pais, nombrePais);
  const id = 'wa-' + pais;
  const f = { id, nombre: `📲 Mensaje para WhatsApp · ${nombrePais}`.slice(0, 80), carpeta: car.id, activo: !!activo,
    nodos: [{ id: 'n1', tipo: 'inicio', x: 40, y: 140, modo: 'manual', canal: 'mensajes', pais, palabras: [] },
      { id: 'n2', tipo: 'whatsapp', x: 330, y: 140, texto, boton: String(boton || '').trim().slice(0, 20) || 'Hablar por WhatsApp', numero, texto_wa: String(texto_wa || '').trim().slice(0, 200) }],
    enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] };
  const i = lista.findIndex((x) => x.id === id);
  if (i >= 0) lista[i] = f; else lista.push(f);
  const r = await flujos.guardarSeguro({ carpetas, flujos: lista }, quien);
  return { flujo: id, carpeta: car.nombre, activo: !!activo, apagados: r.apagados };
}
async function agregarExcepcion({ pais, palabras, respuesta }, quien) {
  pais = String(pais || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!pais) throw new Error('Elige el país');
  respuesta = String(respuesta || '').trim();
  if (!respuesta) throw new Error('Escribe lo que quieres que responda');
  if (respuesta.length > 1500) throw new Error('La respuesta es muy larga (máximo 1.500 caracteres)');
  const pal = palabrasDe('', palabras);
  const nombrePais = ubic.infoPais(pais).nombre || pais;
  const v = await flujos.leerTodo();
  const carpetas = v.carpetas.map((c) => ({ ...c })), lista = v.flujos.map((f) => JSON.parse(JSON.stringify(f)));
  // Las excepciones libres viven en la carpeta del pais (una sola por pais)
  const car = carpetaPais(carpetas, pais, nombrePais);
  // las que ya existian en la carpeta del pais pasan a esta
  for (const x of lista) if (x.id.startsWith('libre-' + pais + '-')) x.carpeta = car.id;
  const clave = pal.length ? pal.map((p) => flujos.norm(p).trim()).sort().join('|') : '*';
  const id = ('libre-' + pais + '-' + require('crypto').createHash('sha1').update(clave).digest('hex').slice(0, 6)).slice(0, 40);
  let f = lista.find((x) => x.id === id);
  const nuevo = !f;
  if (nuevo && lista.filter((x) => x.id.startsWith('libre-' + pais + '-')).length >= MAX_EXCEPCIONES) throw new Error(`Ya hay ${MAX_EXCEPCIONES} excepciones en ${nombrePais}. Abre Flujos y borra alguna.`);
  const nombre = `⚡ Excepción · ${nombrePais} · ${pal.length ? pal.slice(0, 3).join(', ') : 'cualquier mensaje'}`.slice(0, 80);
  f = { id, nombre, carpeta: car.id, activo: nuevo ? true : f.activo !== false, // una excepcion existente que el dueño apagó sigue apagada
    nodos: [{ id: 'n1', tipo: 'inicio', x: 40, y: 140, modo: 'palabra', canal: 'mensajes', palabras: pal, pais, cualquiera: !pal.length },
      { id: 'n2', tipo: 'ia', x: 330, y: 140, instrucciones: respuesta }], // un Agente de IA: cada cliente recibe una respuesta distinta, no el mismo texto
    enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] };
  const i = lista.findIndex((x) => x.id === id);
  if (i >= 0) lista[i] = f; else lista.push(f);
  const r = await flujos.guardarSeguro({ carpetas, flujos: lista }, quien);
  return { flujo: id, nombreFlujo: nombre, carpeta: car.nombre, nuevo, cualquiera: !pal.length, apagados: r.apagados };
}

// FLUJO POR DEFECTO de un pais: carpeta "<Pais>" -> flujo "⭐ Por defecto · <Pais>": Inicio (tablero del pais) -> Agente de IA.
// No pisa nada: si ese pais ya tiene un flujo en su tablero (o ya existe el por defecto) lo deja como esta y avisa.
const instruccionesDefecto = (nombre) => `Atiendes por Messenger a clientes de ${nombre} que ya fueron ubicados en su tablero. Responde SOLO con la información del producto configurado (precio, beneficios, envío y pago contra entrega). Mensajes cortos, de 1 a 3 líneas, cercanos y sin repetir lo que ya dijiste. Si el cliente quiere comprar, pídele de a un dato por mensaje: nombre completo, teléfono y dirección. Si pregunta algo que no está en la información del producto, no lo inventes: avisa que una persona le responde.`;

async function flujoDefecto({ pais }, quien) {
  pais = idPais(pais);
  const conocidos = [...ubic.paisesBase(), ...ubic.personalizados(), ...ubic.extras()];
  if (!pais || !conocidos.some((p) => p.id === pais)) throw new Error('Elige un país válido');
  const nombrePais = ubic.infoPais(pais).nombre;
  const v = await flujos.leerTodo();
  const carpetas = v.carpetas.map((c) => ({ ...c })), lista = v.flujos.map((f) => JSON.parse(JSON.stringify(f)));
  const id = ('defecto-' + pais).slice(0, 40);
  if (lista.some((f) => f.id === id)) return { pais, nombre: nombrePais, creado: false, motivo: 'ya_existe', flujo: id };
  const dueno = lista.find((f) => (flujos.inicioDe(f) || {}).modo === 'tablero' && flujos.inicioDe(f).tablero === pais);
  if (dueno) return { pais, nombre: nombrePais, creado: false, motivo: 'ya_tiene_flujo', flujo: dueno.id, nombreFlujo: dueno.nombre };
  if (lista.length >= 60) throw new Error('Ya hay 60 flujos. Borra alguno para crear otro.');
  const car = carpetaPais(carpetas, pais, nombrePais);
  lista.push({ id, nombre: `⭐ Por defecto · ${nombrePais}`.slice(0, 80), carpeta: car.id, activo: true,
    nodos: [{ id: 'n1', tipo: 'inicio', x: 40, y: 140, modo: 'tablero', tablero: pais, canal: 'mensajes', palabras: [], pais: '' },
      { id: 'n2', tipo: 'ia', x: 330, y: 140, instrucciones: instruccionesDefecto(nombrePais) }],
    enlaces: [{ de: 'n1', puerto: '', a: 'n2' }] });
  const r = await flujos.guardarSeguro({ carpetas, flujos: lista }, quien);
  return { pais, nombre: nombrePais, creado: true, flujo: id, carpeta: car.nombre, apagados: r.apagados };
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

// ---- Producto por pais -> flujo
const HOJAS_OK = ['ia', 'mensaje', 'media', 'pregunta', 'espera', 'tablero'];
// Une el flujo del tablero del pais con el flujo del producto: al final del flujo del tablero (ej. el agente que valida la direccion)
// se agrega "Ir a flujo -> producto". Solo si hay UN final claro; si no, se avisa.
function encadenar(f, idProducto) {
  if (f.nodos.some((n) => n.tipo === 'ir' && n.flujo === idProducto)) return 'ya';
  if (f.nodos.some((n) => n.tipo === 'condicion')) return 'condicion';
  const salen = new Set(f.enlaces.map((e) => e.de));
  const hojas = f.nodos.filter((n) => n.tipo !== 'inicio' && !salen.has(n.id));
  if (hojas.length !== 1 || !HOJAS_OK.includes(hojas[0].tipo)) return 'ambiguo';
  const h = hojas[0];
  const nuevo = 'ir' + (Math.max(0, ...f.nodos.map((n) => Number(String(n.id).replace(/\D/g, '')) || 0)) + 1);
  if (f.nodos.length >= 59) return 'lleno';
  f.nodos.push({ id: nuevo, tipo: 'ir', x: h.x + 300, y: h.y, flujo: idProducto });
  f.enlaces.push({ de: h.id, puerto: '', a: nuevo });
  return 'unido';
}

// Crea o actualiza el flujo "🛍 Producto · Pais": Inicio -> bienvenida -> fotos/videos -> pregunta de entrada -> IA con las instrucciones del pais
async function productoAFlujo({ producto, pais }, quien) {
  const productos = require('./productos');
  pais = String(pais || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  const cfg = await productos.leer();
  const it = cfg.items.find((x) => x.id === producto);
  if (!it) throw new Error('No encontré ese producto. Guarda los productos primero.');
  const e = (it.entrada || {})[pais];
  if (!e) throw new Error('Llena primero la entrada de este país y guarda los productos');
  const nombrePais = ubic.infoPais(pais).nombre || pais;
  const v = await flujos.leerTodo();
  const carpetas = v.carpetas.map((c) => ({ ...c })), lista = v.flujos.map((f) => JSON.parse(JSON.stringify(f)));
  const car = carpetaPais(carpetas, pais, nombrePais);

  const id = ('prod-' + it.id.replace(/^p_/, '') + '-' + pais).slice(0, 40);
  const previo = lista.find((x) => x.id === id);
  const tableroLibre = !lista.some((f) => f.id !== id && (flujos.inicioDe(f) || {}).modo === 'tablero' && flujos.inicioDe(f).tablero === pais);
  const nodos = [], enlaces = [];
  let n = 1, ant = null, x = 40;
  const pon = (nodo) => { const nid = 'n' + n++; nodos.push({ id: nid, x, y: 140, ...nodo }); if (ant) enlaces.push({ de: ant, puerto: '', a: nid }); ant = nid; x += 290; };
  pon({ tipo: 'inicio', modo: tableroLibre ? 'tablero' : 'manual', tablero: tableroLibre ? pais : '', canal: 'mensajes', palabras: [], pais: '' });
  if (e.bienvenida) pon({ tipo: 'mensaje', texto: e.bienvenida });
  if (e.medios.length) pon({ tipo: 'media', items: e.medios, texto: '' });
  if (e.pregunta) pon({ tipo: 'pregunta', texto: e.pregunta, variable: '' });
  const instr = e.prompt || it.prompt || '';
  if (instr) pon({ tipo: 'ia', instrucciones: instr });
  if (nodos.length < 2) throw new Error('Escribe al menos el mensaje inicial, la pregunta o las instrucciones de este país');
  const f = { id, nombre: `🛍 ${it.nombre} · ${nombrePais}`, carpeta: car.id, activo: previo ? previo.activo !== false : it.activo !== false, nodos, enlaces }; // si ya existia y el dueño lo apagó, sigue apagado
  if (previo) lista[lista.indexOf(previo)] = f; else lista.push(f);

  // Unirlo con el flujo del tablero de ese pais (el del agente que reconoce el pais/direccion), si ya hay uno
  let union = tableroLibre ? 'tablero' : 'ninguno';
  if (!tableroLibre) {
    const fb = lista.find((q) => q.id !== id && (flujos.inicioDe(q) || {}).modo === 'tablero' && flujos.inicioDe(q).tablero === pais);
    union = fb ? encadenar(fb, id) : 'ninguno';
  }
  const r = await flujos.guardarSeguro({ carpetas, flujos: lista }, quien);
  return { flujo: id, nombreFlujo: f.nombre, carpeta: car.nombre, nuevo: !previo, union, apagados: r.apagados };
}

module.exports = { necesitaOrden, ordenarCarpetas, carpetaPais, flujoDefecto, whatsappDe, leerWhatsapp, guardarWhatsapp, agregarExcepcion, productoAFlujo, agregarRespuesta, palabrasDe, guardarImagenes, leerImagenes, aplicarImagenes };
