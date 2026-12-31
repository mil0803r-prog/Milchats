// Pagina de Facebook con la que se esta trabajando en este momento (varias paginas, un solo panel).
// Se guarda en AsyncLocalStorage: asi el almacen y los envios a Messenger saben a que pagina pertenecen
// sin tener que pasar la pagina por todas las funciones.
const { AsyncLocalStorage } = require('async_hooks');

const als = new AsyncLocalStorage();
let multi = false; // hay paginas extra conectadas (entonces los registros de Supabase se filtran por pagina)

module.exports = {
  run: (datos, fn) => als.run(datos, fn),
  con: (extra, fn) => als.run({ ...(als.getStore() || {}), ...extra }, fn), // lo mismo, anadiendo datos al contexto actual (canal, cuenta de Instagram)
  canal: () => (als.getStore() || {}).canal || '',
  igId: () => (als.getStore() || {}).igId || '',
  pagina: () => (als.getStore() || {}).pagina || '', // '' = la pagina principal (las claves de siempre)
  ws: () => (als.getStore() || {}).ws || '', // espacio de trabajo: '' = el del dueno (las claves de siempre); cualquier otro empieza vacio y es solo de su cuenta
  token: () => (als.getStore() || {}).token || '',
  pageId: () => (als.getStore() || {}).pageId || '',
  multi: () => multi,
  setMulti: (v) => { multi = !!v; },
};
