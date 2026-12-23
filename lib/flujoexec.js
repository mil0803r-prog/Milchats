// Ejecuta un flujo de la pizarra paso a paso. No sabe nada de Facebook: todo lo que hace hacia afuera
// pasa por "io" (enviar, medio, publico, tablero, humano, aviso, ia), que pone el bot.
const store = require('./store');
const flujos = require('./flujos');

const MAX_PASOS = 40, MAX_SALTOS = 4, DIAS = 86400, MAX_VUELTAS_AGENTE = 6;
const sig = (f, de, puerto = '') => { const e = f.enlaces.find((x) => x.de === de && (x.puerto || '') === puerto); return e ? e.a : null; };

async function vars(psid) { return (await store.get(`fv:${psid}`)) || {}; }

// Corre el flujo desde el paso "desde" (el siguiente de ese paso). datos: { texto, nombre, ciudad, departamento, pais }
// Cuenta clientes DISTINTOS que entraron a cada flujo (una vez por cliente) para mostrarlo en el panel.
async function contar(fid, psid) {
  try {
    if (!psid || !(await store.primeraVez(`fcuenta:${fid}:${psid}`, 365 * 86400))) return;
    const c = (await store.get('flujos:cuentas')) || {};
    c[fid] = { n: ((c[fid] && c[fid].n) || 0) + 1, ult: new Date().toISOString() };
    await store.set('flujos:cuentas', c, 365 * 86400);
  } catch { /* contar nunca debe frenar la conversacion */ }
}
async function cuentas() { try { return (await store.get('flujos:cuentas')) || {}; } catch { return {}; } }

async function correr(flujo, io, psid, datos, desde, saltos = 0) {
  if (desde == null && saltos === 0) await contar(flujo.id, psid); // cuantos clientes distintos entraron a este flujo
  const v = { ...(await vars(psid)), ...datos };
  let actual = desde == null ? sig(flujo, flujos.inicioDe(flujo).id) : desde, pasos = 0, esperando = false, termineEnIA = false;
  const t = (x) => flujos.rellenar(x, v);
  const vistos = new Set();
  while (actual && pasos++ < MAX_PASOS) {
    if (vistos.has(actual)) break; // un paso no se repite en la misma pasada: asi unir hacia atras nunca da vueltas sin fin
    vistos.add(actual);
    const n = flujo.nodos.find((x) => x.id === actual);
    if (!n) break;
    let proximo = sig(flujo, n.id);
    if (n.tipo === 'mensaje') {
      for (const p of flujos.partes(t(n.texto))) await io.enviar(p);
    } else if (n.tipo === 'comentario') {
      if (io.publico) await io.publico(flujos.partes(t(n.texto))[0] || '');
    } else if (n.tipo === 'media') {
      // Uno o varios archivos, en orden; el texto (si hay) sale despues del ultimo
      const lista = Array.isArray(n.items) && n.items.length ? n.items : [{ medio: n.medio, url: n.url }];
      for (let i = 0; i < lista.length; i++) {
        if (i) await new Promise((r) => setTimeout(r, 600));
        await io.medio(lista[i].medio, lista[i].url, i === lista.length - 1 ? t(n.texto) : '');
      }
    } else if (n.tipo === 'espera') {
      await new Promise((r) => setTimeout(r, Math.min(8, n.seg || 2) * 1000));
    } else if (n.tipo === 'pregunta') {
      for (const p of flujos.partes(t(n.texto))) await io.enviar(p);
      await store.set(`fs:${psid}`, { flujo: flujo.id, siguiente: proximo, variable: n.variable || '' }, DIAS);
      esperando = true; proximo = null;
    } else if (n.tipo === 'condicion') {
      const tx = flujos.norm(v.texto);
      const ok = (n.palabras || []).some((p) => { const k = flujos.norm(p).trim(); return k && tx.includes(' ' + k + ' '); });
      proximo = sig(flujo, n.id, ok ? 'si' : 'no');
    } else if (n.tipo === 'ia') {
      if (proximo && io.agente) {
        // Agente con salida: conversa hasta cumplir lo que pediste (validar la direccion, etc.) y SOLO entonces el flujo sigue.
        const r = (await io.agente(n.instrucciones || '', v, 0)) || {};
        if (r.listo) { await store.borrar(`fa:${psid}`); }
        else if (r.humano) { await store.borrar(`fa:${psid}`); proximo = null; }
        else { await store.set(`fa:${psid}`, { flujo: flujo.id, nodo: n.id, siguiente: proximo, vueltas: 0 }, DIAS); esperando = true; proximo = null; }
      } else {
        await io.ia(n.instrucciones || '');
        termineEnIA = true;
        proximo = null;
      }
    } else if (n.tipo === 'tablero') {
      if (n.destino) await io.tablero(n.destino);
    } else if (n.tipo === 'whatsapp') {
      const num = String(n.numero || '').replace(/\D/g, '');
      if (num.length >= 8) {
        const url = 'https://wa.me/' + num + (n.texto_wa ? '?text=' + encodeURIComponent(t(n.texto_wa)) : '');
        const msg = flujos.partes(t(n.texto))[0] || 'Si prefieres, escríbenos por WhatsApp 👇';
        if (io.boton) await io.boton(msg, n.boton || 'Escribir por WhatsApp', url); else await io.enviar(msg + '\n' + url);
      }
    } else if (n.tipo === 'humano') {
      await io.humano(t(n.texto));
      proximo = null;
    } else if (n.tipo === 'ir') {
      const otro = n.flujo && saltos < MAX_SALTOS ? await flujos.porId(n.flujo) : null;
      if (otro) return correr(otro, io, psid, datos, null, saltos + 1);
      proximo = null;
    }
    actual = proximo;
  }
  if (!esperando) await store.borrar(`fs:${psid}`);
  if (!esperando && desde == null && saltos === 0) await store.borrar(`fa:${psid}`);
  return { esperando, pasos, ia: termineEnIA };
}

// El cliente contesto una pregunta del flujo: se guarda la respuesta y sigue el flujo.
// Devuelve null si no habia nada esperando.
async function continuar(io, psid, datos) {
  // 1) un agente de IA esperando que el cliente complete lo que pidio
  const ag = await store.get(`fa:${psid}`);
  if (ag) {
    const fl = await flujos.porId(ag.flujo);
    const nodo = fl && fl.nodos.find((x) => x.id === ag.nodo);
    if (!fl || !nodo || !io.agente) await store.borrar(`fa:${psid}`);
    else {
      const vueltas = (ag.vueltas || 0) + 1;
      const r = (await io.agente(nodo.instrucciones || '', { ...(await vars(psid)), ...datos }, vueltas)) || {};
      if (r.listo) { await store.borrar(`fa:${psid}`); return correr(fl, io, psid, datos, ag.siguiente); }
      if (r.humano) { await store.borrar(`fa:${psid}`); return { esperando: false, pasos: 1 }; }
      await store.set(`fa:${psid}`, { ...ag, vueltas }, DIAS);
      return { esperando: true, pasos: 1 };
    }
  }
  const est = await store.get(`fs:${psid}`);
  if (!est) return null;
  await store.borrar(`fs:${psid}`);
  const flujo = await flujos.porId(est.flujo);
  if (!flujo) return null;
  if (est.variable) await store.set(`fv:${psid}`, { ...(await vars(psid)), [est.variable]: String(datos.texto || '').slice(0, 300) }, 30 * DIAS);
  if (!est.siguiente) return { esperando: false, pasos: 0 };
  return correr(flujo, io, psid, datos, est.siguiente);
}

module.exports = { cuentas, correr, continuar, MAX_VUELTAS_AGENTE };
