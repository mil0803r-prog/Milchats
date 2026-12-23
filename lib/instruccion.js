// Un mensaje al cliente jamas debe ser una instruccion para la IA ("Objetivo: ...", "Instrucciones: ...").
// Pasa cuando esas instrucciones quedan escritas en un paso "Mensaje" en vez de en un paso "Agente de IA".
const RE = /^[\s"'`*_>#\-•]*(objetivo|instrucciones?|rol|tarea)\s*(del agente|para el agente|del bot)?\s*:/i;
const parece = (t) => RE.test(String(t || '').slice(0, 80));
module.exports = { parece };
