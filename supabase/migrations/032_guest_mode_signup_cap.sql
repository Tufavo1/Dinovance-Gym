-- 032: modo invitado (lectura SIN cuenta) y tope de cuentas nuevas por día. Solo AGREGA tablas y funciones.
--
--  A. Lectura mínima para el rol `anon` (invitado). anon no recibe NINGÚN privilegio de tabla: solo EXECUTE de
--     cinco funciones SECURITY DEFINER (search_path fijo, columnas explícitas, paginación con tope, solo lectura):
--       guest_catalog_exercises(limit, offset)         ejercicios del catálogo global YA APROBADO (verificado, sin
--                                                      dueño), con sus músculos; sin owner_id ni visibilidad.
--       guest_catalog_contraindications(limit, offset) contraindicaciones de esos mismos ejercicios.
--       guest_area_muscles()                           áreas del cuerpo y músculos (datos de seguridad del catálogo).
--       guest_list_publications(limit, offset)         rutinas publicadas por la comunidad.
--       guest_get_publication(id)                      una rutina publicada.
--     De una publicación se devuelve SOLO: id, name, description, payload (estructura: días, ejercicios,
--     prescripción, SIN notes/rationale de ejercicios ni objective de días: texto libre), require_effort y
--     published_at. NO se devuelve alias, creator_snapshot (ficha del creador),
--     owner_id ni routine_id. Las plantillas de la app viven en el cliente (no son filas de la base).
--     Todo lo demás sigue cerrado para anon (migraciones 019 y 028).
--  B. Tope de cuentas nuevas por día (UTC) para el registro abierto: public.app_limits('signups_per_day', 20)
--     (se cambia con un UPDATE de ese único valor; 0 cierra el registro), public.signup_counters (contador diario
--     atómico, no se descuenta al borrar cuentas) y un trigger BEFORE INSERT en auth.users. Al superarlo el registro
--     falla con SQLSTATE DG020 y el mensaje «Límite diario de cuentas nuevas alcanzado». GoTrue lo muestra al cliente
--     como un error genérico del registro (Database error saving new user); la app lo trata como «registro
--     no disponible hoy». Los topes por persona (028) no cambian.
-- Compatibilidad: la app anterior no usa nada de esto; no cambia ninguna firma existente.

-- ---------- A. Lectura para invitados ----------

-- Ejercicios aprobados del catálogo global. p_limit 1-300 (200 por defecto), p_offset >= 0; fuera de rango: 22023.
create or replace function public.guest_catalog_exercises(p_limit integer default 200, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 300 or p_offset is null or p_offset < 0 then
    raise exception 'La página pedida no es válida (1 a 300 filas, desde 0)' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(row order by row ->> 'id')
    from (
      select jsonb_build_object(
        'id', e.id, 'name', e.name, 'name_es', e.name_es, 'category', e.category, 'level', e.level,
        'force_type', e.force_type, 'mechanic', e.mechanic, 'equipment', e.equipment,
        'primary_muscles', e.primary_muscles, 'secondary_muscles', e.secondary_muscles,
        'instructions', e.instructions, 'images', e.images, 'instructions_es', e.instructions_es,
        'movement_pattern', e.movement_pattern, 'review_status', e.review_status,
        'muscle_function', e.muscle_function, 'common_errors', e.common_errors, 'variants', e.variants,
        'precautions', e.precautions, 'safety_notes', e.safety_notes,
        'rep_range_min', e.rep_range_min, 'rep_range_max', e.rep_range_max, 'required_gear', e.required_gear,
        'exercise_muscles', coalesce((
          select jsonb_agg(jsonb_build_object('muscle_code', m.muscle_code, 'role', m.role,
                                              'position', m.position, 'source', m.source)
                           order by m.position, m.muscle_code)
          from public.exercise_muscles m where m.exercise_id = e.id), '[]'::jsonb)) as row
      from public.exercises e
      where e.owner_id is null and e.review_status = 'verificado'
      order by e.id
      limit p_limit offset p_offset
    ) page), '[]'::jsonb);
end;
$$;
revoke all on function public.guest_catalog_exercises(integer, integer) from public, anon, authenticated;
grant execute on function public.guest_catalog_exercises(integer, integer) to anon;

-- Contraindicaciones de los ejercicios aprobados. p_limit 1-1000 (500 por defecto), p_offset >= 0.
create or replace function public.guest_catalog_contraindications(p_limit integer default 500, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 or p_offset is null or p_offset < 0 then
    raise exception 'La página pedida no es válida (1 a 1000 filas, desde 0)' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(row order by row ->> 'exercise_id', row ->> 'body_area', row ->> 'severity')
    from (
      select jsonb_build_object('exercise_id', c.exercise_id, 'body_area', c.body_area, 'severity', c.severity) as row
      from public.exercise_contraindications c
      join public.exercises e on e.id = c.exercise_id
      where e.owner_id is null and e.review_status = 'verificado'
      order by c.exercise_id, c.body_area, c.severity
      limit p_limit offset p_offset
    ) page), '[]'::jsonb);
end;
$$;
revoke all on function public.guest_catalog_contraindications(integer, integer) from public, anon, authenticated;
grant execute on function public.guest_catalog_contraindications(integer, integer) to anon;

-- Áreas del cuerpo y músculos que cargan (tabla pequeña y sin datos personales).
create or replace function public.guest_area_muscles()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('area', a.area, 'muscle', a.muscle, 'risk', a.risk)
                            order by a.area, a.muscle), '[]'::jsonb)
  from public.area_muscles a
$$;
revoke all on function public.guest_area_muscles() from public, anon, authenticated;
grant execute on function public.guest_area_muscles() to anon;

-- Quita del payload el texto libre por ejercicio y por día (notes, rationale de cada ejercicio; objective de cada día),
-- que no debe verlo quien no tiene cuenta. Conserva el orden original y no falla si faltan claves (sin casts).
create or replace function public._guest_payload(p jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p -> 'days') = 'array' then
    jsonb_set(p, '{days}', coalesce((
      select jsonb_agg(
        case when jsonb_typeof(d) = 'object' then
          (d - 'objective') || case when jsonb_typeof(d -> 'exercises') = 'array' then
            jsonb_build_object('exercises', coalesce((
              select jsonb_agg(case when jsonb_typeof(e) = 'object' then e - 'notes' - 'rationale' else e end order by x.i)
              from jsonb_array_elements(d -> 'exercises') with ordinality as x(e, i)), '[]'::jsonb))
            else '{}'::jsonb end
        else d end order by y.i)
      from jsonb_array_elements(p -> 'days') with ordinality as y(d, i)), '[]'::jsonb))
  else p end
$$;
revoke all on function public._guest_payload(jsonb) from public, anon, authenticated;

-- Rutinas publicadas (más recientes primero). p_limit 1-100 (50 por defecto), p_offset >= 0; fuera de rango: 22023.
-- Sin alias, ficha del creador, owner_id ni routine_id.
create or replace function public.guest_list_publications(p_limit integer default 50, p_offset integer default 0)
returns table (
  id uuid, name text, description text, payload jsonb, require_effort boolean, published_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 or p_offset is null or p_offset < 0 then
    raise exception 'La página pedida no es válida (1 a 100 filas, desde 0)' using errcode = '22023';
  end if;
  return query
    select p.id, p.name, p.description, public._guest_payload(p.payload), p.require_effort, p.published_at
    from public.routine_publications p
    order by p.updated_at desc, p.id
    limit p_limit offset p_offset;
end;
$$;
revoke all on function public.guest_list_publications(integer, integer) from public, anon, authenticated;
grant execute on function public.guest_list_publications(integer, integer) to anon;

-- Una rutina publicada. Inexistente: P0002.
create or replace function public.guest_get_publication(p_id uuid)
returns table (
  id uuid, name text, description text, payload jsonb, require_effort boolean, published_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
    select p.id, p.name, p.description, public._guest_payload(p.payload), p.require_effort, p.published_at
    from public.routine_publications p
    where p.id = p_id;
  if not found then
    raise exception 'Publicación no encontrada' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.guest_get_publication(uuid) from public, anon, authenticated;
grant execute on function public.guest_get_publication(uuid) to anon;

-- ---------- B. Tope de cuentas nuevas por día ----------

create table if not exists public.app_limits (
  key   text primary key,
  value integer not null check (value >= 0)
);
-- Solo el dueño de la base (SQL/panel) lee o cambia esto: sin privilegios ni políticas para la API.
alter table public.app_limits enable row level security;
revoke all on table public.app_limits from public, anon, authenticated;
insert into public.app_limits (key, value) values ('signups_per_day', 20) on conflict (key) do nothing;

create table if not exists public.signup_counters (
  day date primary key,
  n   integer not null default 0 check (n >= 0)
);
alter table public.signup_counters enable row level security;
revoke all on table public.signup_counters from public, anon, authenticated;

-- Cuenta una cuenta nueva en el día p_day o falla con DG020 si ya se alcanzó el tope. El upsert condicionado es atómico
-- (serializa las altas simultáneas). Interna: la usa el trigger.
create or replace function public._register_signup(p_day date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_max integer := coalesce((select l.value from public.app_limits l where l.key = 'signups_per_day'), 20);
  v_n integer;
begin
  insert into public.signup_counters as c (day, n) values (p_day, 1)
  on conflict (day) do update set n = c.n + 1 where c.n < v_max
  returning c.n into v_n;
  -- Con tope 0 el primer INSERT ya pasaría: se vuelve a comprobar.
  if v_n is null or v_n > v_max then
    raise exception 'Límite diario de cuentas nuevas alcanzado' using errcode = 'DG020';
  end if;
end;
$$;
revoke all on function public._register_signup(date) from public, anon, authenticated;

create or replace function public.enforce_signup_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._register_signup((now() at time zone 'utc')::date);
  return new;
end;
$$;
revoke all on function public.enforce_signup_cap() from public, anon, authenticated;

drop trigger if exists signup_cap on auth.users;
create trigger signup_cap before insert on auth.users
  for each row execute function public.enforce_signup_cap();

notify pgrst, 'reload schema';
