-- Sesiones de entrenamiento y biblioteca de ejercicios.
-- Se ejecuta UNA vez en Supabase > SQL Editor. Solo crea tablas nuevas: no toca la temporada ni las demás
-- tablas. Necesita ferreries_mi_rol() y ferreries_mi_equipo(), que ya existen (supabase-permisos.sql).
--   · Visitante sin sesión: nada.
--   · Entrenador: ejercicios comunes + los suyos privados; solo las sesiones de su equipo.
--   · Coordinador y administrador: todos los comunes (pueden corregirlos) y las sesiones de todos.
--   · Un ejercicio privado solo lo ve quien lo creó.

create or replace function public.ferreries_mi_email() returns text
language sql stable set search_path = public as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

create table if not exists public.ferreries_ejercicios (
  id text primary key check (length(id) between 1 and 80),
  autor text not null default public.ferreries_mi_email(),
  visibilidad text not null default 'comun' check (visibilidad in ('comun', 'privada')),
  ficha jsonb not null check (jsonb_typeof(ficha) = 'object' and length(ficha::text) < 30000),
  dibujo jsonb check (dibujo is null or length(dibujo::text) < 60000),
  con_imagen boolean not null default false,
  borrado boolean not null default false,
  creado timestamptz not null default now(),
  modificado timestamptz not null default now()
);

-- La imagen va aparte para que abrir la biblioteca no descargue todas de golpe.
create table if not exists public.ferreries_ejercicio_imagenes (
  ejercicio_id text primary key references public.ferreries_ejercicios(id) on delete cascade,
  imagen text not null check (imagen ~ '^data:image/(webp|jpeg|png);base64,' and length(imagen) < 700000)
);

-- Sesiones, y también (con fecha vacía) los días de entreno del equipo y los objetivos de cada semana.
create table if not exists public.ferreries_sesiones (
  id text primary key check (length(id) between 1 and 120),
  equipo text not null,
  fecha date,
  datos jsonb not null check (jsonb_typeof(datos) = 'object' and length(datos::text) < 400000),
  creado timestamptz not null default now(),
  modificado timestamptz not null default now()
);
create index if not exists ferreries_sesiones_equipo_fecha on public.ferreries_sesiones (equipo, fecha);

create or replace function public.ferreries_marca_modificado() returns trigger
language plpgsql set search_path = public as $$
begin new.modificado := now(); return new; end
$$;
drop trigger if exists marca_modificado on public.ferreries_ejercicios;
create trigger marca_modificado before update on public.ferreries_ejercicios
  for each row execute function public.ferreries_marca_modificado();
drop trigger if exists marca_modificado on public.ferreries_sesiones;
create trigger marca_modificado before update on public.ferreries_sesiones
  for each row execute function public.ferreries_marca_modificado();

alter table public.ferreries_ejercicios enable row level security;
alter table public.ferreries_ejercicio_imagenes enable row level security;
alter table public.ferreries_sesiones enable row level security;

revoke all on public.ferreries_ejercicios, public.ferreries_ejercicio_imagenes, public.ferreries_sesiones from anon, authenticated;
grant select, insert, delete on public.ferreries_ejercicios to authenticated;
-- El autor y la fecha de creación no se pueden cambiar después.
grant update (visibilidad, ficha, dibujo, con_imagen, borrado) on public.ferreries_ejercicios to authenticated;
grant select, insert, update, delete on public.ferreries_ejercicio_imagenes, public.ferreries_sesiones to authenticated;

drop policy if exists "ver ejercicios" on public.ferreries_ejercicios;
create policy "ver ejercicios" on public.ferreries_ejercicios for select to authenticated
  using (public.ferreries_mi_rol() is not null and (visibilidad = 'comun' or autor = public.ferreries_mi_email()));
drop policy if exists "crear ejercicios" on public.ferreries_ejercicios;
create policy "crear ejercicios" on public.ferreries_ejercicios for insert to authenticated
  with check (public.ferreries_mi_rol() is not null and autor = public.ferreries_mi_email());
drop policy if exists "cambiar ejercicios" on public.ferreries_ejercicios;
create policy "cambiar ejercicios" on public.ferreries_ejercicios for update to authenticated
  using (public.ferreries_mi_rol() is not null
    and (autor = public.ferreries_mi_email() or (visibilidad = 'comun' and public.ferreries_mi_rol() in ('admin', 'coordinador'))))
  with check (autor = public.ferreries_mi_email() or (visibilidad = 'comun' and public.ferreries_mi_rol() in ('admin', 'coordinador')));
drop policy if exists "eliminar ejercicios" on public.ferreries_ejercicios;
create policy "eliminar ejercicios" on public.ferreries_ejercicios for delete to authenticated
  using (public.ferreries_mi_rol() = 'admin' and (visibilidad = 'comun' or autor = public.ferreries_mi_email()));

drop policy if exists "ver imagenes" on public.ferreries_ejercicio_imagenes;
create policy "ver imagenes" on public.ferreries_ejercicio_imagenes for select to authenticated
  using (exists (select 1 from public.ferreries_ejercicios e where e.id = ejercicio_id));
drop policy if exists "cambiar imagenes" on public.ferreries_ejercicio_imagenes;
create policy "cambiar imagenes" on public.ferreries_ejercicio_imagenes for all to authenticated
  using (exists (select 1 from public.ferreries_ejercicios e where e.id = ejercicio_id
    and (e.autor = public.ferreries_mi_email() or public.ferreries_mi_rol() in ('admin', 'coordinador'))))
  with check (exists (select 1 from public.ferreries_ejercicios e where e.id = ejercicio_id
    and (e.autor = public.ferreries_mi_email() or public.ferreries_mi_rol() in ('admin', 'coordinador'))));

drop policy if exists "sesiones del equipo" on public.ferreries_sesiones;
create policy "sesiones del equipo" on public.ferreries_sesiones for all to authenticated
  using (public.ferreries_mi_rol() in ('admin', 'coordinador')
    or (public.ferreries_mi_rol() = 'entrenador' and equipo = public.ferreries_mi_equipo()))
  with check (public.ferreries_mi_rol() in ('admin', 'coordinador')
    or (public.ferreries_mi_rol() = 'entrenador' and equipo = public.ferreries_mi_equipo()));

notify pgrst, 'reload schema';
