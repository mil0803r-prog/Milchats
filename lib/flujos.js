// Flujos (pizarra): cada flujo es un dibujo de pasos conectados (Inicio -> Mensaje -> Pregunta -> ...).
// El Inicio dice cuando arranca: por palabra clave, cuando el cliente entra a un tablero de pais, o solo si otro flujo lo llama.
// Se guardan en carpetas. Los flujos viejos (palabra -> respuesta) se convierten solos al leerlos.
const store = require('./store');

const CLAVE = 'config:flujos';
const MAX_MEDIOS = 10;
const MAX_FLUJOS = 60, MAX_NODOS = 60, MAX_CARPETAS = 20, MAX_PALABRAS = 30, MAX_TEXTO = 1900;
const TIPOS = ['inicio', 'mensaje', 'comentario', 'media', 'espera', 'pregunta', 'condicion', 'ia', 'tablero', 'humano', 'ir', 'whatsapp'];
const ID_OK = /^[\w-]{1,40}$/;

const rid = () => Math.random().toString(36).slice(2, 10);

function norm(t) {
  return ' ' + String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ$]+/g, ' ').trim() + ' ';
}
const lista = (v) => [...new Set(String(Array.isArray(v) ? v.join(',') : v || '').split(/[,\n]/).map((p) => p.trim()).filter(Boolean))].slice(0, MAX_PALABRAS);
const txt = (v, max) => String(v || '').replace(/\r\n/g, '\n').trim().slice(0, max);

// ---- Formato viejo -> pizarra
function convertir(f) {
  const palabras = lista(f.palabras), canal = ['mensajes', 'comentarios', 'ambos'].includes(f.canal) ? f.canal : 'ambos';
  const base = { id: String(f.id || rid()).slice(0, 40), nombre: String(f.nombre || 'Flujo').slice(0, 80), carpeta: '', activo: f.activo !== false };
  const arma = (canalX, sufijo, id) => {
    const nodos = [{ id: 'n1', tipo: 'inicio', x: 40, y: 120, modo: 'palabra', palabras, canal: canalX }];
    const ens = [];
    let ant = 'n1', n = 2, x = 330;
    const pon = (nodo) => { const id2 = 'n' + n++; nodos.push({ id: id2, x, y: 120, ...nodo }); ens.push({ de: ant, puerto: '', a: id2 }); ant = id2; x += 290; };
    if (canalX === 'comentarios') {
      const ps = String(f.respuesta || '').split(/\n\s*---\s*\n/).map((s) => s.trim()).filter(Boolean);
      pon({ tipo: 'comentario', texto: ps[0] || '' });
      if (String(f.privado || '').trim()) pon({ tipo: 'mensaje', texto: String(f.privado).trim() });
    } else {
      for (const p of String(f.respuesta || '').split(/\n\s*---\s*\n/).map((s) => s.trim()).filter(Boolean)) pon({ tipo: 'mensaje', texto: p });
    }
    return { ...base, id, nombre: base.nombre + sufijo, nodos, enlaces: ens };
  };
  if (canal === 'ambos') return [arma('mensajes', ' (Messenger)', base.id), arma('comentarios', ' (comentarios)', base.id + 'c')];
  return [arma(canal, '', base.id)];
}

async function leerTodo() {
  const v = (await store.get(CLAVE)) || {};
  if (v.version === 2) return { carpetas: v.carpetas || [], flujos: v.flujos || [] };
  const viejos = Array.isArray(v.flujos) ? v.flujos : [];
  return { carpetas: [], flujos: viejos.flatMap(convertir) };
}
async function listar() { return (await leerTodo()).flujos; }

// ---- Validacion
function limpiarNodo(n, i) {
  if (!n || !TIPOS.includes(n.tipo)) throw new Error('Paso desconocido');
  const o = { id: String(n.id || '').slice(0, 20), tipo: n.tipo, x: Math.round(Number(n.x) || 0), y: Math.round(Number(n.y) || 0) };
  if (!/^[\w-]{1,20}$/.test(o.id)) throw new Error('Paso sin identificador');
  if (n.tipo === 'inicio') {
    o.modo = ['palabra', 'tablero', 'manual'].includes(n.modo) ? n.modo : 'palabra';
    o.canal = ['mensajes', 'comentarios', 'ambos'].includes(n.canal) ? n.canal : 'ambos';
    o.palabras = lista(n.palabras);
    o.cualquiera = n.cualquiera === true; // excepcion libre: responde a cualquier mensaje del pais (una vez por cliente)
    o.tablero = String(n.tablero || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30);
    o.pais = String(n.pais || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30); // si se llena: este flujo solo atiende a clientes de ese pais
  } else if (n.tipo === 'mensaje' || n.tipo === 'comentario') {
    o.texto = txt(n.texto, MAX_TEXTO);
  } else if (n.tipo === 'media') {
    // Varias imagenes o videos en un mismo paso (los flujos viejos traian uno solo: medio + url)
    const origen = Array.isArray(n.items) ? n.items : [{ medio: n.medio, url: n.url }];
    o.items = origen.slice(0, MAX_MEDIOS).map((x) => ({ medio: x && x.medio === 'video' ? 'video' : 'imagen', url: String((x && x.url) || '').trim().slice(0, 600) }));
    if (!o.items.length) o.items = [{ medio: 'imagen', url: '' }];
    o.medio = o.items[0].medio; o.url = o.items[0].url; // compatibilidad: el primero
    o.texto = txt(n.texto, 600);
  } else if (n.tipo === 'espera') {
    o.seg = Math.max(1, Math.min(8, Math.round(Number(n.seg) || 2)));
  } else if (n.tipo === 'pregunta') {
    o.texto = txt(n.texto, MAX_TEXTO);
    o.variable = String(n.variable || '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20);
  } else if (n.tipo === 'condicion') {
    o.palabras = lista(n.palabras);
  } else if (n.tipo === 'ia') {
    o.instrucciones = txt(n.instrucciones, 12000);
  } else if (n.tipo === 'tablero') {
    o.destino = /^(pais|col):[\w-]{1,30}$/.test(String(n.destino || '')) ? String(n.destino) : '';
  } else if (n.tipo === 'whatsapp') {
    // Mensaje con un boton que abre WhatsApp (https://wa.me/<numero>?text=...). El enlace se arma solo con digitos.
    o.texto = txt(n.texto, 600);
    o.boton = txt(n.boton, 20) || 'Hablar por WhatsApp';
    o.numero = String(n.numero || '').replace(/\D/g, '').slice(0, 15);
    o.texto_wa = txt(n.texto_wa, 200);
  } else if (n.tipo === 'humano') {
    o.texto = txt(n.texto, 600);
  } else if (n.tipo === 'ir') {
    o.flujo = String(n.flujo || '').slice(0, 40);
  }
  return o;
}

function limpiarFlujo(f, i) {
  const nombre = String(f.nombre || '').trim().slice(0, 80) || `Flujo ${i + 1}`;
  if (!Array.isArray(f.nodos) || f.nodos.length > MAX_NODOS) throw new Error(`"${nombre}": maximo ${MAX_NODOS} pasos`);
  const nodos = f.nodos.map(limpiarNodo);
  const ids = new Set();
  for (const n of nodos) { if (ids.has(n.id)) throw new Error(`"${nombre}": pasos repetidos`); ids.add(n.id); }
  const inicios = nodos.filter((n) => n.tipo === 'inicio');
  if (inicios.length !== 1) throw new Error(`"${nombre}": tiene que tener un solo paso de Inicio`);
  const ini = inicios[0];
  const activo = f.activo !== false;
  if (activo && ini.modo === 'palabra' && !ini.palabras.length && !(ini.cualquiera && ini.pais)) throw new Error(`"${nombre}": en el Inicio escribe al menos una palabra clave (o cambia a "Entra a un tablero")`);
  if (activo && ini.modo === 'tablero' && !ini.tablero) throw new Error(`"${nombre}": en el Inicio elige el tablero`);
  for (const n of nodos) {
    if ((n.tipo === 'mensaje' || n.tipo === 'comentario' || n.tipo === 'pregunta') && !n.texto && activo) throw new Error(`"${nombre}": hay un paso de ${n.tipo === 'mensaje' ? 'mensaje' : n.tipo === 'comentario' ? 'comentario' : 'pregunta'} sin texto`);
    if (n.tipo === 'media' && activo && n.items.some((x) => !/^https:\/\/\S+$/i.test(x.url))) throw new Error(`"${nombre}": hay una imagen o video sin enlace https`);
    if (n.tipo === 'tablero' && activo && !n.destino) throw new Error(`"${nombre}": hay un paso "Mover a tablero" sin destino`);
    if (n.tipo === 'condicion' && activo && !n.palabras.length) throw new Error(`"${nombre}": hay una condicion sin palabras`);
  }
  const enlaces = [];
  const vistos = new Set();
  for (const e of Array.isArray(f.enlaces) ? f.enlaces : []) {
    const de = String(e.de || ''), a = String(e.a || ''), puerto = ['si', 'no'].includes(e.puerto) ? e.puerto : '';
    if (!ids.has(de) || !ids.has(a) || de === a) continue;
    const k = de + '|' + puerto; if (vistos.has(k)) continue; // una salida, un destino
    const dn = nodos.find((n) => n.id === de);
    if ((dn.tipo === 'condicion') !== !!puerto) continue;
    vistos.add(k); enlaces.push({ de, puerto, a });
  }
  const id = ID_OK.test(String(f.id || '')) ? String(f.id) : rid();
  return { id, nombre, carpeta: String(f.carpeta || '').slice(0, 40), activo, nodos, enlaces };
}

function limpiar(entrada) {
  const v = Array.isArray(entrada) ? { carpetas: [], flujos: entrada } : (entrada || {});
  if (!Array.isArray(v.flujos)) throw new Error('Formato invalido');
  if (v.flujos.length > MAX_FLUJOS) throw new Error(`Maximo ${MAX_FLUJOS} flujos`);
  const carpetas = (Array.isArray(v.carpetas) ? v.carpetas : []).slice(0, MAX_CARPETAS).map((c) => ({ id: ID_OK.test(String(c.id || '')) ? String(c.id) : rid(), nombre: String(c.nombre || '').trim().slice(0, 40) || 'Carpeta', ...(/^#[0-9a-f]{6}$/i.test(String(c.color || '')) ? { color: String(c.color).toLowerCase() } : {}), ...(c.icono ? { icono: String(c.icono).slice(0, 8) } : {}) }));
  const cid = new Set(carpetas.map((c) => c.id));
  const usados = new Set();
  const flujos = v.flujos.map((f, i) => {
    const o = limpiarFlujo(f, i);
    if (usados.has(o.id)) o.id = rid();
    usados.add(o.id);
    if (o.carpeta && !cid.has(o.carpeta)) o.carpeta = '';
    return o;
  });
  for (const f of flujos) for (const n of f.nodos) if (n.tipo === 'ir' && n.flujo && !usados.has(n.flujo)) n.flujo = '';
  return { carpetas, flujos };
}

async function guardar(entrada, por) {
  const v = limpiar(entrada);
  await store.set(CLAVE, { version: 2, ...v, por, ts: new Date().toISOString() }, 0);
  return v;
}

// Guarda SIN perder nada: un flujo ENCENDIDO al que le falta algo (palabras, textos, enlaces) se guarda APAGADO,
// como borrador, y se avisa cual y por que. Antes se rechazaba todo y al recargar el flujo desaparecia.
// Lo estructural (sin Inicio, mas de 60 pasos...) si sigue rechazandose.
async function guardarSeguro(entrada, por) {
  const v = entrada && typeof entrada === 'object' ? JSON.parse(JSON.stringify(entrada)) : entrada;
  const apagados = [];
  if (v && Array.isArray(v.flujos)) {
    v.flujos.forEach((f, i) => {
      if (!f || typeof f !== 'object' || f.activo === false) return;
      try { limpiarFlujo(JSON.parse(JSON.stringify(f)), i); }
      catch (e) {
        if (/maximo|Inicio|repetidos/.test(e.message) && !/palabra|tablero|texto|enlace|destino|condicion|mensaje|pregunta|respuesta/i.test(e.message)) return; // estructural: lo rechaza guardar()
        apagados.push({ id: String(f.id || ''), nombre: String(f.nombre || '').slice(0, 80) || `Flujo ${i + 1}`, motivo: String(e.message).replace(/^"[^"]*":\s*/, '') });
        f.activo = false;
      }
    });
  }
  const flujos = await guardar(v, por);
  return { flujos, apagados };
}

// ---- Busquedas
const inicioDe = (f) => f.nodos.find((n) => n.tipo === 'inicio');

// Primer flujo activo cuyo Inicio coincide con la palabra. Devuelve { flujo, inicio }.
// apagado(pais) -> true si el tablero de ese pais esta apagado en Comentarios IA: sus flujos (palabra clave o excepcion libre) no corren.
async function buscar(texto, canal, pais, psid, apagado) {
  const t = norm(texto);
  const lis = await listar();
  for (const f of lis) {
    if (f.activo === false) continue;
    const ini = inicioDe(f);
    if (!ini || ini.modo !== 'palabra' || (ini.cualquiera && !ini.palabras.length)) continue;
    if (ini.canal !== 'ambos' && ini.canal !== (canal === 'comentarios' ? 'comentarios' : 'mensajes')) continue;
    if (ini.pais && ini.pais !== pais) continue; // flujo de un pais: solo si el cliente es de ese pais
    if (ini.pais && apagado && apagado(ini.pais)) continue; // tablero de ese pais apagado
    if (ini.palabras.some((p) => { const n = norm(p).trim(); return n && t.includes(' ' + n + ' '); })) return f;
  }
  // Excepcion libre: si ninguna palabra clave coincidio, responde a cualquier mensaje de ese pais (solo la primera vez de cada cliente)
  if (canal !== 'comentarios' && pais) {
    for (const f of lis) {
      if (f.activo === false) continue;
      const ini = inicioDe(f);
      if (!ini || ini.modo !== 'palabra' || !ini.cualquiera || ini.palabras.length || ini.pais !== pais || (ini.canal !== 'ambos' && ini.canal !== 'mensajes')) continue;
      if (apagado && apagado(ini.pais)) continue; // antes de gastar la "primera vez" del cliente
      if (psid && !(await store.primeraVez(`libre:${f.id}:${psid}`, 90 * 86400))) continue;
      return f;
    }
  }
  return null;
}
// Flujo que arranca cuando el cliente entra al tablero de un pais.
async function buscarTablero(pais) {
  if (!pais) return null;
  for (const f of await listar()) {
    if (f.activo === false) continue;
    const ini = inicioDe(f);
    if (ini && ini.modo === 'tablero' && ini.tablero === pais) return f;
  }
  return null;
}
async function porId(id) { return (await listar()).find((f) => f.id === id && f.activo !== false) || null; }

// "---" en una linea sola separa mensajes distintos.
function partes(texto) { return String(texto || '').split(/\n\s*---\s*\n/).map((x) => x.trim()).filter(Boolean); }

function rellenar(texto, vars) {
  const v = vars || {};
  const primero = String(v.nombre || '').trim().split(/\s+/)[0] || '';
  let t = String(texto).replace(/\{([a-z0-9_]{1,20})\}/gi, (m, k) => {
    k = k.toLowerCase();
    if (k === 'nombre') return primero;
    return v[k] != null ? String(v[k]) : '';
  });
  return t.replace(/ +([,.!?¡¿])/g, '$1').replace(/ {2,}/g, ' ').replace(/¡\s*,/g, '¡').replace(/\(\s*\)/g, '').trim();
}

module.exports = {
  MAX_MEDIOS, listar, leerTodo, guardar, guardarSeguro, limpiar, buscar, buscarTablero, porId, inicioDe, partes, rellenar, norm, TIPOS };
