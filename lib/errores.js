// Traduce los errores de Meta, de la IA y de la base de datos a una explicacion en espanol sencillo.
// Devuelve { titulo, solucion, detalle }. El detalle tecnico se conserva tal cual para poder buscarlo.
const REGLAS = [
  [/#?\b(132001|132000|132005|132007|132012|132015|132016)\b|template name .*does not exist|template.*(paused|disabled|not approved)/i,
    'WhatsApp no encuentra esa plantilla de mensaje',
    'La plantilla no existe en ese idioma o aún no está aprobada. En WhatsApp Manager revisa tus plantillas y usa una con estado Aprobada; el panel elige una aprobada solo.'],
  [/#?\b(131030|131026|131047|131049)\b|recipient phone number not in allowed list|not in allowed list|re-engagement/i,
    'WhatsApp no deja enviarle a ese número',
    'Con el número de prueba de Meta solo se puede enviar a celulares agregados en la lista «Para» (WhatsApp → Configuración de la API). Agrega tu celular y verifícalo con el código.'],
  [/ads_posts|promotable_posts|ads_read|ads_management/i,
    'Facebook no deja leer los anuncios de esta página',
    'Falta un permiso de la app o tu cuenta no administra los anuncios de la página. Genera de nuevo el token marcando pages_read_engagement, pages_read_user_content y ads_read, y reconecta la página.'],
  [/#?10903|1893049|cant reply to this activity|can't reply to this activity/i,
    'Facebook no deja responder a esta persona o a este comentario',
    'Esto NO es de permisos: Facebook rechazó esta respuesta puntual. Pasa cuando ya se le mandó un privado a ese comentario (solo deja uno), la persona ya conversa contigo por Messenger, el comentario es muy viejo o lo borró, o bloqueó la página. Qué hacer: abre la pestaña Messenger, y si esa persona ya escribió ahí, contéstale desde ese chat (el bot lo hace solo dentro de las 24 h de su último mensaje). Solo si falla con TODAS las personas, revisa que la app esté en modo ACTIVO (Live) en Meta y pulsa «Reconectar con Facebook» en Ajustes.'],
  [/#?\b(190|102)\b|access token|session has expired|token.*(expired|invalid)|invalid oauth/i,
    'El acceso de la página a Facebook venció o no es válido',
    'Genera otro token de la página en Meta (Configuración de la API de Messenger → Generar token) y pégalo en Vercel como PAGE_ACCESS_TOKEN, o vuelve a conectar la página desde Ajustes. Después haz Redeploy.'],
  [/#?\b(200|10|299)\b|permission|permiso|not authorized|requires.*(pages_|permission)/i,
    'Meta no le da permiso a la app para esta acción',
    'Si Meta ya aprobó los permisos, lo más probable es que la página siga con un acceso VIEJO (creado antes de la aprobación): en Ajustes pulsa «Conectar con Facebook» y vuelve a conectar la página para generar un acceso nuevo con todos los permisos. Si aún no los aprobó: pages_manage_engagement es para responder y pages_read_user_content para leer comentarios. También pasa si el comentario es de alguien que no tiene rol en la app mientras esté en modo Desarrollo: revisa que la app esté en modo Activo.'],
  [/#?\b368\b|temporarily blocked|bloquead|spam/i,
    'Facebook bloqueó la página por un rato por actividad sospechosa',
    'Deja el bot apagado unas horas, varía los textos (botón Generar variaciones con IA) y evita enviar el mismo mensaje a muchas personas seguidas.'],
  [/#?\b(4|17|32|613|80006)\b|rate limit|too many calls|request limit/i,
    'Se hicieron demasiadas llamadas a Facebook en poco tiempo',
    'Espera unos minutos. Si pasa seguido, baja la cantidad de comentarios que se responden de golpe.'],
  [/2018108|2018278|7 days|7 d[ií]as|outside.*window|one reply|ya se (envi|respond)|only one/i,
    'Facebook solo permite 1 mensaje privado por comentario y dentro de los 7 días',
    'Si ya se le escribió a esa persona, no se puede volver a mandar un privado desde ese comentario. Respóndele por Messenger si ella escribe.'],
  [/\b100\b.*(does not exist|unsupported|cannot be loaded)|does not exist|unsupported (get|post) request|object with id|no existe|deleted/i,
    'El comentario ya no existe o no se puede abrir',
    'Probablemente la persona lo borró o la publicación se eliminó. No hay nada que hacer.'],
  [/is_hidden|cannot hide|no se puede ocultar/i,
    'Facebook no dejó ocultar el comentario',
    'Revisa que la página tenga el permiso de moderar comentarios (pages_manage_engagement).'],
  [/No hay ninguna IA|sin clave|api key|incorrect api|unauthorized|401/i,
    'La IA no está configurada o su clave no funciona',
    'Entra a Ajustes IA, pega una clave válida, pon la IA en prioridad 1º y pulsa Probar.'],
  [/insufficient|quota|balance|billing|saldo|402|429/i,
    'La IA se quedó sin saldo o llegó a su límite',
    'Recarga saldo en el sitio de la IA (Ajustes IA → Ver saldo) o cambia a otra IA en prioridad 1º.'],
  [/supabase|postgrest|relation .* does not exist|column .* does not exist|PGRST/i,
    'Falló la base de datos (Supabase)',
    'Revisa que SUPABASE_URL y SUPABASE_SERVICE_KEY estén bien en Vercel y que ya corriste el SQL de supabase/schema.sql.'],
  [/timeout|timed out|abort|ETIMEDOUT|ECONNRESET|fetch failed|Sin respuesta/i,
    'No hubo respuesta a tiempo de Facebook o de la IA',
    'Suele ser algo pasajero. Si se repite, revisa el estado de Meta o intenta responder tú mismo desde el panel.'],
];

function explicar(msg) {
  const detalle = String(msg || 'error desconocido').replace(/\s+/g, ' ').slice(0, 300);
  for (const [re, titulo, solucion] of REGLAS) if (re.test(detalle)) return { titulo, solucion, detalle };
  return { titulo: 'Facebook o el servidor devolvió un error', solucion: 'Copia el detalle técnico de abajo; con eso se puede revisar. Mientras tanto responde tú mismo desde el panel.', detalle };
}

// Texto que se guarda en la columna "motivo": titulo||que hacer||detalle tecnico
const aTexto = (msg) => { const e = explicar(msg); return [e.titulo, e.solucion, e.detalle].join('||'); };

module.exports = { explicar, aTexto };
