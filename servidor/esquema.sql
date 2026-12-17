-- Camino al millón · la tabla que reemplaza al localStorage.
--
-- Todo el estado del app (finanzas, metas, pendientes, proyectos) vive en
-- UNA fila, como JSON. Se eligió así a propósito: el app ya trabaja con ese
-- objeto entero en memoria y guardarlo tal cual significa que la mudanza no
-- pierde ni una fórmula ni una cuota. Normalizar en tablas vendrá después,
-- cuando haga falta consultar por dentro.
--
-- "version" sube en cada guardado. Sirve para que la Mac no pise sin querer
-- algo que el teléfono acaba de escribir: quien guarda manda la versión que
-- leyó, y si ya no es la actual, el servidor le devuelve la buena en vez de
-- aceptar el cambio a ciegas.

create table if not exists camino_estado (
  id          text primary key default 'diego',
  estado      jsonb not null default '{}'::jsonb,
  version     bigint not null default 0,
  actualizado timestamptz not null default now()
);

insert into camino_estado (id, estado, version)
values ('diego', '{}'::jsonb, 0)
on conflict (id) do nothing;

-- Nadie entra a esta tabla sin pasar por el servidor, que ya pide clave.
alter table camino_estado enable row level security;


-- ── las fotos del tablero de visión ──────────────────────────────────────
--
-- NO tienen tabla propia. Van en camino_estado, en filas con id "foto:<hex>"
-- y {mime, datos} en el jsonb. La razón es práctica: Supabase solo acepta
-- DDL desde su panel web, así que una tabla nueva obliga a Diego a ir a
-- pegar SQL a mano. Con filas en la tabla que ya existe, no hay que tocar
-- nada para desplegar.
--
-- Lo que sí importa es que están FUERA del estado del app ('diego'): ese
-- objeto viaja entero en cada guardado, y con diecisiete fotos dentro marcar
-- un vaso de agua mandaría ochocientos kilobytes.
