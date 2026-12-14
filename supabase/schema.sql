-- Milchats: pega TODO esto en Supabase -> SQL Editor -> Run (una sola vez)

create table if not exists comentarios (
  id          bigserial primary key,
  comment_id  text,
  post_id     text,
  autor       text,
  autor_id    text,
  texto       text,
  accion      text,
  respuesta   text,
  privado     text,
  motivo      text,
  oculto      boolean,
  manual      boolean,
  me_gusta    text,
  ts          timestamptz not null default now()
);
create index if not exists comentarios_ts on comentarios (ts desc);
create index if not exists comentarios_cid on comentarios (comment_id);

create table if not exists mensajes (
  id    bigserial primary key,
  psid  text not null,
  rol   text not null,          -- cliente | bot | humano
  texto text,
  ts    timestamptz not null default now()
);
create index if not exists mensajes_ts on mensajes (ts desc);
create index if not exists mensajes_psid on mensajes (psid, ts);

create table if not exists pedidos (
  id        bigserial primary key,
  psid      text,
  nombre    text,
  telefono  text,
  pais      text,
  ciudad    text,
  direccion text,
  producto  text,
  cantidad  text,
  total     text,
  estado    text not null default 'nuevo',
  ts        timestamptz not null default now()
);
create index if not exists pedidos_ts on pedidos (ts desc);

create table if not exists avisos (
  id    bigserial primary key,
  texto text,
  ts    timestamptz not null default now()
);
create index if not exists avisos_ts on avisos (ts desc);

-- memoria del bot, pausas por humano, ajustes de IA, anti-duplicados
create table if not exists kv (
  key        text primary key,
  value      jsonb,
  expires_at timestamptz
);
create index if not exists kv_exp on kv (expires_at);

-- Seguridad: nadie con la clave publica (anon) puede leer nada. Solo el servidor (service role).
alter table comentarios enable row level security;
alter table mensajes    enable row level security;
alter table pedidos     enable row level security;
alter table avisos      enable row level security;
alter table kv          enable row level security;

-- Permisos SOLO para el servidor (service_role). Necesario si en Supabase desmarcaste
-- "Grant API access to new tables automatically". anon y authenticated NO reciben nada.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- Quien atendio (equipo). Seguro de correr aunque las tablas ya existan.
alter table comentarios add column if not exists por text;
alter table mensajes    add column if not exists por text;

-- VARIAS PAGINAS / BUSINESS MANAGERS (solo si vas a conectar otra pagina desde Ajustes)
-- Pega y corre esto UNA vez en el SQL Editor de Supabase:
alter table comentarios add column if not exists pagina text;
alter table mensajes    add column if not exists pagina text;
alter table pedidos     add column if not exists pagina text;
alter table avisos      add column if not exists pagina text;
create index if not exists mensajes_pagina    on mensajes (pagina, ts desc);
create index if not exists comentarios_pagina on comentarios (pagina, ts desc);
create index if not exists pedidos_pagina     on pedidos (pagina, ts desc);
create index if not exists avisos_pagina      on avisos (pagina, ts desc);

-- Me gusta dados a los comentarios (para las estadisticas del panel). Ejecutalo una vez:
alter table comentarios add column if not exists me_gusta text;
