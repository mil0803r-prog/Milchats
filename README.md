# Milchats — tu propia IA para comentarios y Messenger

Responde comentarios de tu pagina de Facebook y mensajes de Messenger con Claude, toma pedidos contra entrega
(Peru, Ecuador, Guatemala, Panama, Mexico) y pasa a un humano cuando hace falta.

## Que hace
- **Comentarios:** responde corto en publico, manda mensaje privado a los interesados, oculta spam.
- **Messenger:** conversa, resuelve objeciones, pide los datos de envio y cierra el pedido.
- **Humano:** si el cliente esta molesto o la IA no sabe, avisa y se calla 24 h. Si tu escribes desde la pagina, el bot tambien se pausa solo.
- **Pedidos:** cada pedido cerrado se envia a `ORDER_WEBHOOK_URL` (Zapier -> Dropi / Google Sheets / Notion).

## Panel web
Al abrir tu URL de Vercel (`https://TU-PROYECTO.vercel.app`) entras con **usuario `admin`** y la contraseña `DASHBOARD_PASSWORD`.

**Equipo:** en la pestaña *Equipo* (solo admin) agregas personas con su propio usuario y contraseña.
- **Agente:** atiende comentarios y chats, ve pedidos y avisos. Sus mensajes salen con su nombre.
- **Admin:** todo lo anterior + equipo + Ajustes IA.
- Puedes desactivar o eliminar a alguien: pierde el acceso al instante. 5 intentos fallidos bloquean el usuario 15 minutos.
- Las sesiones duran 7 días. Si cambias `DASHBOARD_PASSWORD` o `SESSION_SECRET`, todas se cierran.

Dentro del panel:
- **Comentarios:** que dijo cada persona, que respondió el bot (público y privado), filtros, y botones para responder tú o ocultar.
- **Messenger:** cada conversación completa; puedes escribir tú (el bot se pausa) o reactivarlo.
- **Pedidos** tomados por la IA y **Avisos** de casos que necesitan humano.
Prueba local con datos falsos: `npm run demo` -> http://localhost:3000 (contraseña `demo`).
Necesita la base de datos (paso 4) para guardar el historial.

## Instalacion (≈30 min)

### 1. Clave(s) de IA (elige una o varias)
- **DeepSeek** (muy barata): platform.deepseek.com -> API keys.
- **OpenAI**: platform.openai.com -> API keys.
- **Claude**: console.anthropic.com -> API Keys.
- **Otro** servicio compatible con OpenAI: URL base + modelo + clave.

Puedes ponerlas como variables de entorno o pegarlas en el panel (**Ajustes IA**), donde tambien eliges el orden:
si la IA 1º falla o se queda sin saldo, el bot usa la 2º automaticamente. Cada una tiene boton **Probar**.

### 2. App de Meta
1. developers.facebook.com -> Mis apps -> Crear app -> tipo **Empresa**.
2. Agrega los productos **Messenger** y **Webhooks**.
3. En Messenger -> Configuracion de la API: conecta tu pagina y genera el **token de acceso** (`PAGE_ACCESS_TOKEN`).
4. Configuracion -> Basica: copia **Secreto de la app** (`META_APP_SECRET`) y el **ID de la app** (`META_APP_ID`).
5. Tu **ID de pagina** es `PAGE_ID` (Acerca de tu pagina -> Transparencia).

### 3. Subir a Vercel
1. Importa este repo en vercel.com.
2. Variables de entorno: copia las de `.env.example` y pon tus valores (`META_VERIFY_TOKEN` es una clave que inventas).
3. Despliega. Tu URL sera `https://TU-PROYECTO.vercel.app/api/webhook`.

### 4. Base de datos (Supabase, recomendado)
1. supabase.com -> New project (gratis).
2. **SQL Editor** -> pega todo `supabase/schema.sql` -> Run. Crea las tablas y las deja cerradas al publico.
3. **Project Settings -> API**: copia la **URL** y la clave **service_role** (o *secret*).
4. En Vercel crea `SUPABASE_URL` y `SUPABASE_SERVICE_KEY` y vuelve a desplegar.

Se guarda para siempre: comentarios, mensajes, pedidos, avisos, memoria del bot y ajustes de IA.
El panel muestra una etiqueta "Supabase" arriba a la derecha cuando esta conectado.
La clave service_role da acceso total: solo va en variables de Vercel, nunca en el chat ni en el codigo.
*Alternativa:* Upstash Redis (`UPSTASH_REDIS_REST_URL` y `_TOKEN`), con limites de historial. Si no pones ninguna, el panel avisa que los datos se pierden.

### 5. Conectar el webhook
En Meta -> Webhooks -> **Pagina**: URL = la de Vercel, token = `META_VERIFY_TOKEN`.
Suscribete a los campos: `messages`, `messaging_postbacks`, `feed`.
En Messenger -> suscribe tu pagina al webhook.

### 6. Llena `config/negocio.md`
Producto, precios por pais, envios, preguntas frecuentes. **La IA solo afirma lo que este ahi.**

### 7. Probar
Escribe a tu pagina desde tu cuenta (modo desarrollo) y comenta una publicacion.
Para atender a publico real, Meta exige **verificacion del negocio** y aprobar los permisos
`pages_messaging`, `pages_manage_engagement`, `pages_read_engagement`.

## Pruebas locales
```bash
npm test
```

## Audios, fotos y archivos de los clientes
- Todo lo que mande un cliente por Messenger (nota de voz, foto, video, documento o ubicacion) se guarda y se ve en el chat del panel.
- Las notas de voz se transcriben con **OpenAI** (usa la misma clave de *Ajustes IA*) y el bot responde a lo que dice el audio como si lo hubiera escrito. Sin clave de OpenAI el audio se guarda igual, pero el bot pide que lo escriban.
- Los archivos se guardan **14 dias** (cambia con la variable `MEDIA_DIAS`) y pesan como maximo ~2,5 MB cada uno.
- Si el cliente manda una foto, un video o un audio que no se puede leer, el bot **no envía ningún texto automático**: guarda el archivo, lo muestra en el chat del panel y deja un aviso en **Avisos** para que una persona lo revise.
