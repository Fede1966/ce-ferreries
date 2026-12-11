-- La Quiniela del Ferre, automática.
--
-- Una sola función, public.quiniela_automatica(), que se puede ejecutar todas las veces que haga falta:
--   1. Resultados: en las jornadas ya cerradas, rellena el 1-X-2 de cada partido (y el resultado exacto del
--      primero) con los resultados que la app ya tiene de las actas. Nunca cambia un resultado que ya esté puesto.
--      Si a los 10 días un partido sigue sin resultado (aplazado, suspendido…), lo marca como suspendido (no cuenta).
--   2. Jornada de la semana: si no hay ninguna abierta, crea la de esta semana (de hoy al domingo) con los
--      partidos del calendario de la FFIB que usa la portada, ordenados del primer equipo al prebenjamín
--      (el primero es el del desempate). Cierra cuando empieza el primer partido.
--      Mientras nadie haya enviado una quiniela, la rehace si cambia el calendario; después solo actualiza
--      fechas y horas (y el cierre, si un partido se adelanta).
-- Se ejecuta cada hora (pg_cron) y además cada vez que alguien abre la página de la quiniela.
-- Las jornadas creadas a mano por el administrador no se rehacen: solo se les rellenan los resultados.

alter table public.quiniela_jornadas add column if not exists automatica boolean not null default false;

create or replace function public.quiniela_bonito(n text) returns text
language plpgsql immutable set search_path = public as $$
declare
  s text := initcap(btrim(regexp_replace(replace(coalesce(n, ''), '"', ' '), '\s+', ' ', 'g')));
  w text;
  pos int;
begin
  loop  -- mayúscula también después de punto, paréntesis o guion (C.E., P.C.E.)
    pos := regexp_instr(s, '[.(-][[:lower:]]');
    exit when pos = 0;
    s := overlay(s placing upper(substr(s, pos + 1, 1)) from pos + 1 for 1);
  end loop;
  foreach w in array array['Cd', 'Ce', 'Cf', 'Ud', 'Sd', 'Fc', 'Rcd'] loop
    s := regexp_replace(s, '\m' || w || '\M', upper(w), 'g');
  end loop;
  return replace(replace(s, ' De ', ' de '), ' Del ', ' del ');
end
$$;

create or replace function public.quiniela_candidatos(p jsonb, desde date, hasta date)
returns table (obj jsonb, inicio timestamptz)
language sql stable set search_path = public as $$
  with base as (
    select t ->> 'id' as team_id,
           coalesce(nullif(btrim(regexp_replace(t ->> 'name', '^C\.?\s?E\.?\s+Ferreries\s+', '', 'i')), ''), t ->> 'name') as equipo,
           case when t ->> 'id' like '%regional%' then 0 when t ->> 'id' like '%juvenil-nacional%' then 1
                when t ->> 'id' like '%juvenil%' then 2 when t ->> 'id' like '%cadete%' then 3
                when t ->> 'id' like '%infantil%' then 4 when t ->> 'id' like '%alevin-a%' then 5
                when t ->> 'id' like '%alevin-b%' then 6 when t ->> 'id' like '%prebenjamin%' then 9
                when t ->> 'id' like '%benjamin-a%' then 7 when t ->> 'id' like '%benjamin-b%' then 8 else 10 end as rel,
           coalesce(c ->> 'kind', 'league') as kind, jr
    from jsonb_array_elements(coalesce(p -> 'teams', '[]'::jsonb)) t
    cross join lateral jsonb_array_elements(coalesce(p -> 'fixtures' -> (t ->> 'id') -> 'competitions', '[]'::jsonb)) c
    cross join lateral jsonb_array_elements(coalesce(c -> 'jornadas', '[]'::jsonb)) jr
  ), f as (
    select *, (coalesce(jr -> 'exact' ->> 'date', jr ->> 'date'))::date as fecha,
           case when coalesce(jr -> 'exact' ->> 'time', '') ~ '^\d{1,2}:\d{2}$' then jr -> 'exact' ->> 'time' else '' end as hora
    from base
    where coalesce(jr -> 'exact' ->> 'date', jr ->> 'date', '') ~ '^\d{4}-\d{2}-\d{2}$'
      and coalesce(jr ->> 'round', '') ~ '^\d+$'
      and coalesce(jr ->> 'home', '') <> '' and coalesce(jr ->> 'away', '') <> ''
      and (jr ->> 'home') !~* 'descansa' and (jr ->> 'away') !~* 'descansa'
  )
  select distinct on (team_id, kind, (jr ->> 'round')::int)
    jsonb_build_object(
      'id', team_id || '|' || kind || '|' || (jr ->> 'round')::int, 'teamId', team_id, 'kind', kind, 'round', (jr ->> 'round')::int,
      'equipo', equipo || case when kind = 'cup' then ' · Copa' else '' end,
      'local', public.quiniela_bonito(jr ->> 'home'), 'visitante', public.quiniela_bonito(jr ->> 'away'),
      'fecha', to_char(fecha, 'YYYY-MM-DD'), 'hora', hora, 'rel', rel),
    ((fecha + coalesce(nullif(hora, '')::time, time '09:00'))::timestamp at time zone 'Europe/Madrid')
  from f
  where fecha between desde and hasta
  order by team_id, kind, (jr ->> 'round')::int
$$;

create or replace function public.quiniela_automatica() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  p jsonb := public.ferreries_portada();
  hoy date := (now() at time zone 'Europe/Madrid')::date;
  domingo date := hoy + ((7 - extract(isodow from hoy)::int) % 7);
  meses text[] := array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  j public.quiniela_jornadas;
  m jsonb;
  i int;
  r jsonb;
  sc text[];
  nuevos jsonb;
  ex jsonb;
  cands jsonb;
  cierre_n timestamptz;
  d1 date;
  d2 date;
  nombre_n text;
  rellenados int := 0;
  accion text := 'nada';
begin
  if p is null then return jsonb_build_object('ok', false); end if;
  perform pg_advisory_xact_lock(hashtext('quiniela_automatica'));

  -- 1. Resultados de las jornadas cerradas
  for j in select * from public.quiniela_jornadas where cierre <= now() and sorteo is null loop
    nuevos := j.resultados;
    ex := j.exacto;
    for m, i in select e.value, e.ordinality - 1 from jsonb_array_elements(j.partidos) with ordinality e loop
      if nuevos ? (m ->> 'id') and not (i = 0 and ex is null and nuevos ->> (m ->> 'id') <> 'S') then continue; end if;
      r := null;
      if coalesce(m ->> 'teamId', '') <> '' and coalesce(m ->> 'round', '') ~ '^\d+$' and coalesce(m ->> 'fecha', '') ~ '^\d{4}-\d{2}-\d{2}$' then
        select x into r from jsonb_array_elements(coalesce(p -> 'results', '[]'::jsonb)) x
        where x ->> 'teamId' = m ->> 'teamId'
          and coalesce(x ->> 'competition', 'league') = coalesce(m ->> 'kind', 'league')
          and coalesce(x ->> 'round', '') ~ '^\d+$' and (x ->> 'round')::int = (m ->> 'round')::int
          and coalesce(x ->> 'date', '') ~ '^\d{4}-\d{2}-\d{2}$'
          and abs((x ->> 'date')::date - (m ->> 'fecha')::date) <= 6
          and coalesce(x ->> 'score', '') ~ '^\s*\d+\s*[-:]\s*\d+\s*$'
        order by abs((x ->> 'date')::date - (m ->> 'fecha')::date)
        limit 1;
      end if;
      if r is not null then
        sc := regexp_match(r ->> 'score', '(\d+)\s*[-:]\s*(\d+)');
        if not nuevos ? (m ->> 'id') then
          nuevos := nuevos || jsonb_build_object(m ->> 'id',
            case when sc[1]::int > sc[2]::int then '1' when sc[1]::int < sc[2]::int then '2' else 'X' end);
          rellenados := rellenados + 1;
        end if;
        if i = 0 and ex is null and nuevos ->> (m ->> 'id') <> 'S' then
          ex := jsonb_build_object('local', sc[1]::int, 'visitante', sc[2]::int);
        end if;
      elsif not nuevos ? (m ->> 'id')
            and coalesce(nullif(m ->> 'fecha', '')::date, (j.cierre at time zone 'Europe/Madrid')::date) < hoy - 10 then
        nuevos := nuevos || jsonb_build_object(m ->> 'id', 'S');
        rellenados := rellenados + 1;
      end if;
    end loop;
    if nuevos is distinct from j.resultados or ex is distinct from j.exacto then
      update public.quiniela_jornadas set resultados = nuevos, exacto = ex, updated_at = now() where id = j.id;
    end if;
  end loop;

  -- 2. Jornada de esta semana
  select coalesce(jsonb_agg(c.obj - 'rel' order by (c.obj ->> 'rel')::int, c.obj ->> 'equipo', c.inicio), '[]'::jsonb), min(c.inicio)
    into cands, cierre_n
    from public.quiniela_candidatos(p, hoy, domingo) c;

  select * into j from public.quiniela_jornadas where cierre > now() order by cierre limit 1;
  if j.id is null then
    if jsonb_array_length(cands) > 0 and cierre_n > now() + interval '30 minutes'
       and not exists (select 1 from public.quiniela_jornadas where id = to_char(domingo, 'YYYY-MM-DD')) then
      select min((x ->> 'fecha')::date), max((x ->> 'fecha')::date) into d1, d2 from jsonb_array_elements(cands) x;
      nombre_n := case
        when d1 = d2 then 'Jornada del ' || extract(day from d1) || ' de ' || meses[extract(month from d1)::int]
        when extract(month from d1) = extract(month from d2) then 'Jornada del ' || extract(day from d1) || ' al ' || extract(day from d2) || ' de ' || meses[extract(month from d2)::int]
        else 'Jornada del ' || extract(day from d1) || ' de ' || meses[extract(month from d1)::int] || ' al ' || extract(day from d2) || ' de ' || meses[extract(month from d2)::int] end;
      insert into public.quiniela_jornadas (id, nombre, cierre, partidos, automatica)
        values (to_char(domingo, 'YYYY-MM-DD'), nombre_n, cierre_n, cands, true);
      accion := 'creada';
    end if;
  elsif j.automatica and not exists (select 1 from public.quiniela_boletos where jornada_id = j.id) then
    -- Sin quinielas enviadas: se rehace con el calendario actual
    if jsonb_array_length(cands) > 0 and cierre_n > now() and (j.partidos is distinct from cands or j.cierre is distinct from cierre_n) then
      update public.quiniela_jornadas set partidos = cands, cierre = cierre_n, updated_at = now() where id = j.id;
      accion := 'actualizada';
    end if;
  else
    -- Con quinielas enviadas (o creada a mano): mismos partidos, pero fechas, horas y cierre al día
    select coalesce(jsonb_agg(coalesce(
             (select jsonb_set(jsonb_set(x, '{fecha}', c.obj -> 'fecha'), '{hora}', c.obj -> 'hora')
                from jsonb_array_elements(cands) c(obj) where c.obj ->> 'id' = x ->> 'id'), x) order by o), '[]'::jsonb)
      into nuevos
      from jsonb_array_elements(j.partidos) with ordinality e(x, o);
    select least(j.cierre, min(((x ->> 'fecha')::date + coalesce(nullif(x ->> 'hora', '')::time, time '09:00'))::timestamp at time zone 'Europe/Madrid'))
      into cierre_n
      from jsonb_array_elements(nuevos) x where coalesce(x ->> 'fecha', '') ~ '^\d{4}-\d{2}-\d{2}$';
    if nuevos is distinct from j.partidos or coalesce(cierre_n, j.cierre) is distinct from j.cierre then
      update public.quiniela_jornadas set partidos = nuevos, cierre = coalesce(cierre_n, j.cierre), updated_at = now() where id = j.id;
      accion := 'horas';
    end if;
  end if;

  return jsonb_build_object('ok', true, 'resultados', rellenados, 'jornada', accion);
end
$$;

revoke all on function public.quiniela_bonito(text), public.quiniela_candidatos(jsonb, date, date), public.quiniela_automatica() from public, anon, authenticated;
-- (quiniela_automatica solo la llaman la tarea de cada hora y quiniela_al_dia)

-- Cada hora, en el minuto 7
create extension if not exists pg_cron with schema pg_catalog;
select cron.unschedule(jobid) from cron.job where jobname = 'quiniela-automatica';
select cron.schedule('quiniela-automatica', '7 * * * *', 'select public.quiniela_automatica()');

notify pgrst, 'reload schema';

-- Para la página de la quiniela: como mucho una puesta al día cada 5 minutos y sin esperas si ya hay
-- otra en marcha (así aguanta aunque muchos la abran a la vez). La tarea de cada hora llama directamente
-- a quiniela_automatica().
create table if not exists public.quiniela_control (id int primary key default 1 check (id = 1), ultima timestamptz not null default 'epoch');
alter table public.quiniela_control enable row level security;
revoke all on public.quiniela_control from anon, authenticated;
insert into public.quiniela_control (id) values (1) on conflict do nothing;

create or replace function public.quiniela_al_dia() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if (select ultima from public.quiniela_control where id = 1) > now() - interval '5 minutes' then
    return jsonb_build_object('ok', true, 'reciente', true);
  end if;
  if not pg_try_advisory_xact_lock(hashtext('quiniela_al_dia')) then
    return jsonb_build_object('ok', true, 'ocupado', true);
  end if;
  update public.quiniela_control set ultima = now() where id = 1;
  return public.quiniela_automatica();
end
$$;
revoke all on function public.quiniela_al_dia() from public;
grant execute on function public.quiniela_al_dia() to anon, authenticated;
revoke execute on function public.quiniela_automatica() from anon, authenticated;
notify pgrst, 'reload schema';
