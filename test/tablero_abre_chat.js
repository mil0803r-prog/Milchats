// Tablero: tocar cualquier parte de la tarjeta de un contacto abre su chat (no solo el boton «Abrir»).
const assert = require('assert');
const html = require('fs').readFileSync(require('path').join(__dirname, '../public/panel.html'), 'utf8');
const tarjeta = html.match(/<div class="kcard [^`]*?>/);
assert(tarjeta, 'no se encontro la tarjeta del tablero');
assert(/onclick="kbClic\(event,'\$\{esc\(k\.id\)\}'\)"/.test(tarjeta[0]), 'la tarjeta entera debe abrir el chat al tocarla');
assert(/draggable="true"/.test(tarjeta[0]), 'arrastrar para mover sigue funcionando');
const kb = html.match(/function kbClic\(ev,id\)\{([^}]*)\}/);
assert(kb, 'falta kbClic');
assert(/closest\('button,select,option,a,input,label'\)/.test(kb[1]) && /abrirCli\(id\)/.test(kb[1]), 'los botones y selectores de la tarjeta no deben abrir el chat');
const ab = html.match(/function abrirCli\(id\)\{([^\n]*)\n/);
assert(ab && /chatAbrir\(id,true\)/.test(ab[1]) && /ir\('mensajes'\)/.test(ab[1]), 'abrirCli debe dejar el chat abierto, no solo ir a Mensajes');
assert(/function chatAbrir\(id,sinRender\)/.test(html), 'chatAbrir acepta abrir sin pintar dos veces');
console.log('tablero_abre_chat OK');
