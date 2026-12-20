-- 030: implementos propios, edición completa de rutinas. Solo AGREGA tablas y funciones; no cambia ninguna firma.
-- Es seguro ejecutarla más de una vez. Reversa: migrations/down/030_own_gear_update_routine.down.sql
--
--  1. own_gear: implementos que crea cada persona ("Máquina de aductores del gym"). Su código es 'propio:<uuid>'.
--     RLS por dueño; máximo 50 por persona (cuota DG010); nombre de 1 a 40 caracteres, sin controles, único por
--     persona sin distinguir mayúsculas. El borrado va SOLO por delete_own_gear (el DELETE directo está revocado).
--  2. Los códigos 'propio:<uuid>' guardados en health_profiles.place_equipment deben ser implementos de la propia
--     persona (disparador). Un ejercicio propio puede exigir implementos propios en exercises.required_gear
--     (hasta 3; solo del dueño del ejercicio): create/update_own_exercise y _own_exercise_clean lo validan.
--  3. delete_own_gear: bloquea (DG011) si algún ejercicio propio del dueño lo exige; si no, lo quita de
--     place_equipment y lo borra.
--  4. update_routine(p_routine_id, p_routine): edición completa y ATÓMICA de una rutina (activa o no) sin cambiar
--     cuál está activa. Los días que llegan con "id" se ACTUALIZAN (el historial de entrenamientos
--     workout_logs.routine_day_id se conserva); los sin id se crean; los que ya no vienen se borran. Para poder
--     reordenar días (intercambiar day_index) el UNIQUE (routine_id, day_index) pasa a ser DEFERRABLE (mismos
--     datos y misma garantía al terminar la transacción).
-- Compatibilidad: la app anterior no usa nada de esto y sigue funcionando.

-- ---------- 1. Implementos propios ----------
create table if not exists public.own_gear (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 40 and name = btrim(name) and name !~ '[[:cntrl:]]'),
  created_at timestamptz not null default now()
);
create unique index if not exists own_gear_user_name_uniq on public.own_gear (user_id, lower(name));

alter table public.own_gear enable row level security;
drop policy if exists "propio_lectura" on public.own_gear;
drop policy if exists "propio_alta" on public.own_gear;
drop policy if exists "propio_cambio" on public.own_gear;
create policy "propio_lectura" on public.own_gear
  for select to authenticated using (user_id = (select auth.uid()));
create policy "propio_alta" on public.own_gear
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "propio_cambio" on public.own_gear
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on table public.own_gear from public, anon, authenticated;
grant select, insert on public.own_gear to authenticated;
grant update (name) on public.own_gear to authenticated;

drop trigger if exists quota_own_gear on public.own_gear;
create trigger quota_own_gear before insert on public.own_gear
  for each row execute function public.enforce_row_quota('user_id', '50', 'implementos propios');

-- ---------- 2. Los códigos 'propio:' deben ser de la propia persona ----------
-- Interna. Lanza 22023 si algún código 'propio:<uuid>' no es un implemento de p_uid (o no tiene ese formato).
-- VOLATILE a propósito: toma FOR SHARE sobre el implemento (un STABLE no puede bloquear filas).
create or replace function public._assert_own_gear(p_uid uuid, p_codes text[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_code text;
begin
  foreach v_code in array coalesce(p_codes, '{}'::text[]) loop
    if v_code is null or v_code !~ '^propio:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not exists (select 1 from public.own_gear g
                      where g.user_id = p_uid and g.id = substr(v_code, 8)::uuid for share) then
      raise exception 'Un implemento propio no existe o no es tuyo' using errcode = '22023';
    end if;
  end loop;
end;
$$;
revoke all on function public._assert_own_gear(uuid, text[]) from public, anon, authenticated;

create or replace function public.check_place_equipment_own_gear()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_codes text[];
begin
  if tg_op = 'UPDATE' and new.place_equipment is not distinct from old.place_equipment then
    return new;
  end if;
  if jsonb_typeof(new.place_equipment) is distinct from 'object' then
    return new;
  end if;
  select coalesce(array_agg(distinct x #>> '{}'), '{}'::text[]) into v_codes
  from jsonb_each(new.place_equipment) as e(k, v),
       lateral jsonb_array_elements(case when jsonb_typeof(e.v) = 'array' then e.v else '[]'::jsonb end) as x
  where jsonb_typeof(x) = 'string' and (x #>> '{}') like 'propio:%';
  -- Inline (no llama a _assert_own_gear: el disparador corre con los privilegios de quien escribe).
  if exists (select 1 from unnest(v_codes) c
             where c !~ '^propio:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                or not exists (select 1 from public.own_gear g
                               where g.user_id = new.user_id and g.id = substr(c, 8)::uuid for share)) then
    raise exception 'Un implemento propio no existe o no es tuyo' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.check_place_equipment_own_gear() from public, anon, authenticated;
drop trigger if exists check_place_equipment_own_gear on public.health_profiles;
create trigger check_place_equipment_own_gear
  before insert or update of place_equipment on public.health_profiles
  for each row execute function public.check_place_equipment_own_gear();

-- ---------- 3. Borrar un implemento propio ----------
-- SECURITY DEFINER: el DELETE directo de la tabla está revocado, así que el borrado pasa solo por aquí. Todo se
-- limita a auth.uid() (dueño del implemento, sus ejercicios y su perfil).
create or replace function public.delete_own_gear(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_code text;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  -- FOR UPDATE: serializa con quien lo esté usando (los disparadores toman FOR SHARE) y evita la carrera borrar/usar.
  perform 1 from public.own_gear g where g.id = p_id and g.user_id = v_me for update;
  if not found then
    raise exception 'Implemento no encontrado' using errcode = 'P0002';
  end if;
  v_code := 'propio:' || p_id::text;
  if exists (select 1 from public.exercises e where e.owner_id = v_me and e.required_gear @> array[v_code]) then
    raise exception 'Hay ejercicios tuyos que usan este implemento. Cámbialos o bórralos antes.'
      using errcode = 'DG011';
  end if;
  update public.health_profiles h
     set place_equipment = (
       select coalesce(jsonb_object_agg(e.k,
                case when jsonb_typeof(e.v) = 'array'
                     then (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(e.v) x
                           where x is distinct from to_jsonb(v_code))
                     else e.v end), '{}'::jsonb)
       from jsonb_each(h.place_equipment) as e(k, v))
   where h.user_id = v_me and jsonb_typeof(h.place_equipment) = 'object' and h.place_equipment::text like '%' || v_code || '%';
  delete from public.own_gear where id = p_id and user_id = v_me;
end;
$$;
revoke all on function public.delete_own_gear(uuid) from public, anon;
grant execute on function public.delete_own_gear(uuid) to authenticated;

-- ---------- 4. Ejercicios propios con implementos propios (required_gear) ----------
create or replace function public._own_exercise_clean(p_uid uuid, p_ex jsonb)
returns public.exercises
language plpgsql
security invoker
set search_path = ''
as $$
declare
  c_categories text[] := array['cardio', 'olympic weightlifting', 'strongman', 'plyometrics',
                               'powerlifting', 'strength', 'stretching'];
  c_equipment  text[] := array['bands', 'barbell', 'body only', 'cable', 'dumbbell', 'e-z curl bar',
                               'exercise ball', 'foam roll', 'kettlebells', 'machine', 'medicine ball'];
  c_muscles    text[] := array['abdominals', 'abductors', 'adductors', 'biceps', 'calves', 'chest', 'forearms',
                               'glutes', 'hamstrings', 'lats', 'lower back', 'middle back', 'neck',
                               'quadriceps', 'shoulders', 'traps', 'triceps'];
  r public.exercises;
  v_name text;
  v_primary text;
  v_sec text[];
  v_instr text[];
  v_images text[];
  v_gear text[];
  v_item text;
begin
  if jsonb_typeof(p_ex) is distinct from 'object' then
    raise exception 'Datos del ejercicio no válidos' using errcode = '22023';
  end if;

  v_name := btrim(coalesce(p_ex ->> 'name', ''));
  if char_length(v_name) not between 2 and 60 or v_name ~ '[[:cntrl:]]' then
    raise exception 'El nombre debe tener entre 2 y 60 caracteres' using errcode = '22023';
  end if;

  r.category := p_ex ->> 'category';
  if r.category is null or not (r.category = any (c_categories)) then
    raise exception 'La categoría no es válida' using errcode = '22023';
  end if;
  r.equipment := p_ex ->> 'equipment';
  if r.equipment is null or not (r.equipment = any (c_equipment)) then
    raise exception 'El equipo no es válido' using errcode = '22023';
  end if;
  v_primary := p_ex ->> 'primary_muscle';
  if v_primary is null or not (v_primary = any (c_muscles)) then
    raise exception 'El músculo principal no es válido' using errcode = '22023';
  end if;

  if jsonb_typeof(coalesce(p_ex -> 'secondary_muscles', '[]'::jsonb)) <> 'array' then
    raise exception 'Los músculos secundarios no son válidos' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct m order by m), '{}'::text[]) into v_sec
  from jsonb_array_elements_text(coalesce(p_ex -> 'secondary_muscles', '[]'::jsonb)) m;
  if cardinality(v_sec) > 5 or not (v_sec <@ c_muscles) or v_primary = any (v_sec) then
    raise exception 'Los músculos secundarios no son válidos' using errcode = '22023';
  end if;

  r.movement_pattern := p_ex ->> 'movement_pattern';
  if r.movement_pattern is null
     or not exists (select 1 from public.movement_patterns mp where mp.code = r.movement_pattern) then
    raise exception 'El patrón de movimiento no es válido' using errcode = '22023';
  end if;

  r.level := coalesce(nullif(p_ex ->> 'level', ''), 'beginner');
  if r.level not in ('beginner', 'intermediate', 'expert') then
    raise exception 'El nivel no es válido' using errcode = '22023';
  end if;
  r.mechanic := nullif(p_ex ->> 'mechanic', '');
  if r.mechanic is not null and r.mechanic not in ('compound', 'isolation') then
    raise exception 'La mecánica no es válida' using errcode = '22023';
  end if;
  r.force_type := nullif(p_ex ->> 'force_type', '');
  if r.force_type is not null and r.force_type not in ('push', 'pull', 'static') then
    raise exception 'El tipo de fuerza no es válido' using errcode = '22023';
  end if;

  if jsonb_typeof(coalesce(p_ex -> 'instructions', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_ex -> 'instructions', '[]'::jsonb)) > 8 then
    raise exception 'Las instrucciones admiten hasta 8 pasos' using errcode = '22023';
  end if;
  v_instr := '{}';
  for v_item in select btrim(x) from jsonb_array_elements_text(coalesce(p_ex -> 'instructions', '[]'::jsonb)) x loop
    if v_item is null or char_length(v_item) not between 1 and 300 or v_item ~ '[[:cntrl:]]' then
      raise exception 'Cada paso debe tener entre 1 y 300 caracteres' using errcode = '22023';
    end if;
    v_instr := v_instr || v_item;
  end loop;

  if jsonb_typeof(coalesce(p_ex -> 'images', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_ex -> 'images', '[]'::jsonb)) > 3 then
    raise exception 'Se admiten hasta 3 imágenes' using errcode = '22023';
  end if;
  v_images := '{}';
  for v_item in select x from jsonb_array_elements_text(coalesce(p_ex -> 'images', '[]'::jsonb)) x loop
    -- Solo rutas del propio bucket: '<uid>/<nombre>.webp|jpg', sin subcarpetas ni '..'.
    if v_item is null or v_item !~ ('^' || p_uid::text || '/[A-Za-z0-9_-]{8,64}\.(webp|jpg)$') or v_item = any (v_images) then
      raise exception 'La ruta de una imagen no es válida' using errcode = '22023';
    end if;
    v_images := v_images || v_item;
  end loop;

  -- Implementos propios que exige el ejercicio ('propio:<uuid>', hasta 3, solo los del dueño). Sin ellos: null.
  if jsonb_typeof(coalesce(p_ex -> 'required_gear', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_ex -> 'required_gear', '[]'::jsonb)) > 3 then
    raise exception 'Los implementos del ejercicio no son válidos' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct x), '{}'::text[]) into v_gear
  from jsonb_array_elements_text(coalesce(p_ex -> 'required_gear', '[]'::jsonb)) x;
  perform public._assert_own_gear(p_uid, v_gear);
  r.required_gear := case when cardinality(v_gear) = 0 then null else v_gear end;

  r.visibility := coalesce(p_ex ->> 'visibility', 'personal');
  if r.visibility not in ('personal', 'pareja') then
    raise exception 'La visibilidad no es válida' using errcode = '22023';
  end if;

  r.name := v_name;
  r.name_es := v_name;
  r.primary_muscles := array[v_primary];
  r.secondary_muscles := v_sec;
  r.instructions := v_instr;
  r.instructions_es := v_instr;
  r.images := v_images;
  r.owner_id := p_uid;
  r.source := 'propio';
  r.review_status := 'pendiente_revision';
  return r;
end;
$$;
revoke all on function public._own_exercise_clean(uuid, jsonb) from public, anon, authenticated;

-- ---------- Crear ----------
-- p_exercise: { name, category, equipment, primary_muscle, secondary_muscles?, movement_pattern,
--   level?, mechanic?, force_type?, instructions?, images?, visibility?, required_gear? }. Devuelve el id nuevo.
create or replace function public.create_own_exercise(p_exercise jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  r public.exercises;
  v_id text;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  r := public._own_exercise_clean(v_me, p_exercise);
  -- Serializa las altas de la misma persona para respetar el tope sin carreras.
  perform pg_advisory_xact_lock(hashtextextended('own_exercise:' || v_me::text, 0));
  if (select count(*) from public.exercises e where e.owner_id = v_me) >= 200 then
    raise exception 'Llegaste al máximo de 200 ejercicios propios' using errcode = 'DG004';
  end if;
  if exists (select 1 from public.exercises e where e.owner_id = v_me and lower(e.name) = lower(r.name)) then
    raise exception 'Ya tienes un ejercicio con ese nombre' using errcode = '23505';
  end if;
  v_id := 'own_' || gen_random_uuid()::text;
  insert into public.exercises
    (id, name, name_es, category, level, force_type, mechanic, equipment, primary_muscles, secondary_muscles,
     instructions, instructions_es, images, movement_pattern, review_status, source, owner_id, visibility, required_gear)
  values
    (v_id, r.name, r.name_es, r.category, r.level, r.force_type, r.mechanic, r.equipment, r.primary_muscles,
     r.secondary_muscles, r.instructions, r.instructions_es, r.images, r.movement_pattern,
     'pendiente_revision', 'propio', v_me, r.visibility, r.required_gear);
  return v_id;
end;
$$;
revoke all on function public.create_own_exercise(jsonb) from public, anon;
grant execute on function public.create_own_exercise(jsonb) to authenticated;

-- ---------- Editar (reemplaza todos los campos editables) ----------
create or replace function public.update_own_exercise(p_id text, p_exercise jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  o public.exercises;
  r public.exercises;
  v_in_use boolean;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select * into o from public.exercises e where e.id = p_id and e.owner_id = v_me for update;
  if not found then
    raise exception 'Ejercicio no encontrado' using errcode = 'P0002';
  end if;
  r := public._own_exercise_clean(v_me, p_exercise);
  if exists (select 1 from public.exercises e
             where e.owner_id = v_me and lower(e.name) = lower(r.name) and e.id <> p_id) then
    raise exception 'Ya tienes un ejercicio con ese nombre' using errcode = '23505';
  end if;
  select exists (select 1 from public._exercise_usage(p_id)) into v_in_use;
  if v_in_use and (r.name is distinct from o.name or r.category is distinct from o.category
                   or r.equipment is distinct from o.equipment
                   or r.instructions is distinct from o.instructions
                   or r.instructions_es is distinct from o.instructions_es
                   or r.primary_muscles is distinct from o.primary_muscles
                   or r.secondary_muscles is distinct from o.secondary_muscles
                   or r.movement_pattern is distinct from o.movement_pattern) then
    raise exception 'El ejercicio está en uso: no se pueden cambiar nombre, categoría, equipo, instrucciones, músculos ni patrón. Crea uno nuevo.'
      using errcode = 'DG006';
  end if;
  if r.visibility = 'personal' and o.visibility = 'pareja'
     and exists (select 1 from public._exercise_usage(p_id) u where u.user_id <> v_me) then
    raise exception 'Tu pareja ya usa este ejercicio: no puede pasar a personal' using errcode = 'DG003';
  end if;
  update public.exercises set
    name = r.name, name_es = r.name_es, category = r.category, level = r.level, force_type = r.force_type,
    mechanic = r.mechanic, equipment = r.equipment, primary_muscles = r.primary_muscles,
    secondary_muscles = r.secondary_muscles, instructions = r.instructions, instructions_es = r.instructions_es,
    images = r.images, movement_pattern = r.movement_pattern, visibility = r.visibility,
    required_gear = r.required_gear
  where id = p_id;
end;
$$;
revoke all on function public.update_own_exercise(text, jsonb) from public, anon;
grant execute on function public.update_own_exercise(text, jsonb) to authenticated;

-- ---------- 5. Edición completa de una rutina ----------
-- UNIQUE (routine_id, day_index) deferrable: permite intercambiar días de lugar dentro de la transacción.
-- Mismas filas y misma garantía (se comprueba al final); solo cambia CUÁNDO. Idempotente.
do $$
begin
  if exists (select 1 from pg_constraint
             where conname = 'routine_days_routine_id_day_index_key'
               and conrelid = 'public.routine_days'::regclass and not condeferrable) then
    alter table public.routine_days drop constraint routine_days_routine_id_day_index_key;
    alter table public.routine_days add constraint routine_days_routine_id_day_index_key
      unique (routine_id, day_index) deferrable initially immediate;
  end if;
end;
$$;

-- p_routine: { name, goal?, place?, notes?, days: [{ id?, day_index, name, estimated_minutes?, objective?,
--   exercises: [...] }] } con el mismo formato que save_routine; "id" opcional por día. Reemplaza el contenido
-- de la rutina (no cambia cuál está activa). Los ejercicios pasan por insert_routine_exercise (seguridad en el
-- servidor).
create or replace function public.update_routine(p_routine_id uuid, p_routine jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_day jsonb;
  v_day_id uuid;
  v_ex jsonb;
  v_pos int;
  v_ids uuid[];
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  perform 1 from public.routines where id = p_routine_id and user_id = auth.uid() for update;
  if not found then
    raise exception 'Rutina no encontrada' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_routine) is distinct from 'object' or jsonb_typeof(p_routine -> 'days') is distinct from 'array'
     or jsonb_array_length(p_routine -> 'days') not between 1 and 7 then
    raise exception 'La rutina debe tener entre 1 y 7 días' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_routine -> 'days') d
    where jsonb_typeof(d) is distinct from 'object' or jsonb_typeof(d -> 'exercises') is distinct from 'array'
       or jsonb_array_length(d -> 'exercises') > 15
  ) then
    raise exception 'Cada día puede tener como máximo 15 ejercicios' using errcode = '22023';
  end if;
  if (select count(distinct (d ->> 'day_index')::smallint) from jsonb_array_elements(p_routine -> 'days') d)
     <> jsonb_array_length(p_routine -> 'days') then
    raise exception 'Cada día necesita un número distinto' using errcode = '22023';
  end if;
  v_name := btrim(coalesce(p_routine ->> 'name', ''));
  if v_name = '' then
    raise exception 'La rutina necesita un nombre' using errcode = '22023';
  end if;

  select coalesce(array_agg((d ->> 'id')::uuid), '{}'::uuid[]) into v_ids
  from jsonb_array_elements(p_routine -> 'days') d
  where nullif(d ->> 'id', '') is not null;
  if cardinality(v_ids) <> (select count(distinct x) from unnest(v_ids) x) then
    raise exception 'Un día está repetido' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_ids) x
             where not exists (select 1 from public.routine_days rd where rd.id = x and rd.routine_id = p_routine_id)) then
    raise exception 'Día no encontrado' using errcode = 'P0002';
  end if;

  update public.routines set
    name = left(v_name, 120),
    goal = left(coalesce(p_routine ->> 'goal', goal), 120),
    days_per_week = coalesce((p_routine ->> 'days_per_week')::smallint, jsonb_array_length(p_routine -> 'days')::smallint),
    place = left(coalesce(p_routine ->> 'place', place), 120),
    notes = nullif(left(p_routine ->> 'notes', 4000), '')
  where id = p_routine_id;

  -- Solo se borran los días que ya no vienen (sus entrenamientos quedan con routine_day_id nulo).
  delete from public.routine_days where routine_id = p_routine_id and not (id = any (v_ids));

  set constraints public.routine_days_routine_id_day_index_key deferred;
  for v_day in select value from jsonb_array_elements(p_routine -> 'days') loop
    if nullif(v_day ->> 'id', '') is not null then
      v_day_id := (v_day ->> 'id')::uuid;
      update public.routine_days set
        day_index = (v_day ->> 'day_index')::smallint,
        name = left(v_day ->> 'name', 120),
        estimated_minutes = nullif(v_day ->> 'estimated_minutes', '')::smallint,
        objective = nullif(left(v_day ->> 'objective', 300), '')
      where id = v_day_id and routine_id = p_routine_id;
      delete from public.routine_exercises where day_id = v_day_id;
    else
      insert into public.routine_days (routine_id, day_index, name, estimated_minutes, objective)
      values (
        p_routine_id,
        (v_day ->> 'day_index')::smallint,
        left(v_day ->> 'name', 120),
        nullif(v_day ->> 'estimated_minutes', '')::smallint,
        nullif(left(v_day ->> 'objective', 300), '')
      )
      returning id into v_day_id;
    end if;

    v_pos := 0;
    for v_ex in select value from jsonb_array_elements(v_day -> 'exercises') loop
      v_pos := v_pos + 1;
      perform public.insert_routine_exercise(v_day_id, v_pos, v_ex);
    end loop;
  end loop;
  set constraints public.routine_days_routine_id_day_index_key immediate;
end;
$$;
revoke all on function public.update_routine(uuid, jsonb) from public, anon;
grant execute on function public.update_routine(uuid, jsonb) to authenticated;

-- ---------- 6. Exportación: incluye los implementos propios ----------
-- Igual que en la 029 (con jsonb_strip_nulls) más 'own_gear' (id, name, created_at): sin ellos los códigos
-- 'propio:<uuid>' de place_equipment y de los ejercicios propios no tendrían significado en un respaldo.
-- La IMPORTACIÓN (DataService -> import_my_workouts) solo lee entrenamientos: ignora 'own_gear' a propósito;
-- no se importa en este lote.
create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'format', 'dinovance-gym',
    'version', 1,
    'exported_at', now(),
    'profile', (select to_jsonb(p) - 'id' from public.profiles p where p.id = v_me),
    'health_profile', (select to_jsonb(h) - 'user_id' from public.health_profiles h where h.user_id = v_me),
    'injuries', coalesce((select jsonb_agg(to_jsonb(i) - 'user_id') from public.injury_records i where i.user_id = v_me), '[]'::jsonb),
    'routines', coalesce((
      select jsonb_agg(to_jsonb(r) - 'user_id' || jsonb_build_object('days', coalesce((
        select jsonb_agg(to_jsonb(d) - 'routine_id' || jsonb_build_object('exercises', coalesce((
          select jsonb_agg(to_jsonb(e) - 'day_id' order by e.position) from public.routine_exercises e where e.day_id = d.id
        ), '[]'::jsonb)) order by d.day_index)
        from public.routine_days d where d.routine_id = r.id
      ), '[]'::jsonb)) order by r.created_at)
      from public.routines r where r.user_id = v_me
    ), '[]'::jsonb),
    'workouts', coalesce((
      select jsonb_agg(to_jsonb(w) - 'user_id' || jsonb_build_object(
        'client_id', coalesce(w.client_id, w.id),
        'sets', coalesce((
          select jsonb_agg(to_jsonb(s) - 'workout_id' order by s.created_at, s.set_number) from public.set_logs s where s.workout_id = w.id
        ), '[]'::jsonb),
        'ratings', coalesce((
          select jsonb_agg(jsonb_build_object('exercise_id', x.exercise_id, 'rating', x.rating)) from public.exercise_ratings x where x.workout_id = w.id
        ), '[]'::jsonb)
      ) order by w.started_at)
      from public.workout_logs w where w.user_id = v_me
    ), '[]'::jsonb),
    'body_metrics', coalesce((select jsonb_agg(to_jsonb(b) - 'user_id' order by b.measured_on) from public.body_metrics b where b.user_id = v_me), '[]'::jsonb),
    'body_measurements', coalesce((select jsonb_agg(to_jsonb(b) - 'user_id' order by b.measured_on) from public.body_measurements b where b.user_id = v_me), '[]'::jsonb),
    'fitness_goals', coalesce((select jsonb_agg(to_jsonb(g) - 'user_id') from public.fitness_goals g where g.user_id = v_me), '[]'::jsonb),
    'load_settings', coalesce((select jsonb_agg(to_jsonb(l) - 'user_id') from public.exercise_load_settings l where l.user_id = v_me), '[]'::jsonb),
    'exercise_preferences', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id') from public.exercise_preferences x where x.user_id = v_me), '[]'::jsonb),
    'load_recommendations', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id') from public.load_recommendations x where x.user_id = v_me), '[]'::jsonb),
    'weekly_reports', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.week_start) from public.weekly_reports x where x.user_id = v_me), '[]'::jsonb),
    'adaptation_decisions', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.created_at) from public.adaptation_decisions x where x.user_id = v_me), '[]'::jsonb),
    'own_exercises', coalesce((select jsonb_agg(to_jsonb(x) - 'owner_id' order by x.created_at, x.id) from public.exercises x where x.owner_id = v_me), '[]'::jsonb),
    'own_gear', coalesce((select jsonb_agg(to_jsonb(g) - 'user_id' order by g.created_at, g.id) from public.own_gear g where g.user_id = v_me), '[]'::jsonb)
  ));
end;
$$;
revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

notify pgrst, 'reload schema';
