// Revisa los comentarios de anuncios de todas las paginas conectadas. Vercel lo llama una vez al dia (vercel.json);
// para revisarlos cada pocos minutos aunque el panel este cerrado, un servicio gratis de "cron" puede abrir esta direccion.
const paginas = require('../lib/paginas');
const ctx = require('../lib/ctx');
const espacios = require('../lib/espacios');

module.exports = async function handler(req, res) {
  const bot = require('../lib/bot');
  // Cada espacio de trabajo (el del dueno y los de cada cuenta) revisa SUS paginas, con SUS datos
  const tarea = async () => { const rec = await bot.procesarRecordatorios().catch(() => ({})); await require('../lib/historial').paso().catch(() => {}); return { ...(await bot.sincronizarAnuncios()), recordatorios: rec.enviados || 0 }; };
  const out = [];
  const espaciosIds = ['', ...Object.keys(await espacios.todos().catch(() => ({}))).slice(0, 50)];
  for (const w of espaciosIds) {
    await ctx.run({ ws: w }, async () => {
      const lista = await paginas.resumen().catch(() => []);
      for (const p of lista.slice(0, 20)) {
        try { const r = await paginas.correr(p.principal ? '' : p.id, tarea); out.push({ pagina: p.nombre, nuevos: r.nuevos || 0, recordatorios: r.recordatorios || 0, saltado: !!r.saltado, ok: r.ok !== false }); }
        catch (e) { out.push({ pagina: p.nombre, error: true }); }
      }
    });
  }
  res.status(200).json({ ok: true, paginas: out });
};
