-- Reversa de 031. Quita la biblioteca (routine_publications y sus funciones), el 1RM manual (exercise_one_rm) y las
-- columnas effort_scale, require_effort, mobility_status y available_minutes, y restaura save_routine (016),
-- update_routine (030), log_workout (025), share_routine_with_partner (024), accept_routine_share (021) y
-- export_my_data (030), copiadas abajo tal cual (no se reaplican migraciones completas).
-- Pérdida de datos: las autorizaciones de ejercicios (exercise_clearances), las fichas curadas de 16 ejercicios del dataset (vuelven a su estado anterior), las publicaciones, las marcas de 1RM, la escala de esfuerzo elegida, la bandera require_effort
-- de las rutinas y el estado de movilidad y el tiempo disponible de los entrenamientos. Los entrenamientos, series y
-- rutinas no se tocan. Los 3 ejercicios del catálogo se quitan solo si nadie los usa (si están en rutinas o series,
-- se conservan con un NOTICE: el historial manda sobre la limpieza del catálogo).

drop function if exists public.copy_published_routine(uuid);
drop function if exists public.list_routine_publications(integer, integer);
drop function if exists public.unpublish_routine(uuid);
drop function if exists public.publish_routine(uuid, text[], text, text);
drop function if exists public._routine_structure(uuid);
drop function if exists public._band(numeric, integer);
drop table if exists public.routine_publications;
drop table if exists public.exercise_one_rm;

-- Primero las funciones que usan las columnas, después las columnas.
create or replace function public.save_routine(p_routine jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_routine_id uuid;
  v_day jsonb;
  v_day_id uuid;
  v_ex jsonb;
  v_pos int;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if jsonb_typeof(p_routine -> 'days') <> 'array'
     or jsonb_array_length(p_routine -> 'days') not between 1 and 7 then
    raise exception 'La rutina debe tener entre 1 y 7 días' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_routine -> 'days') d
    where jsonb_typeof(d -> 'exercises') <> 'array' or jsonb_array_length(d -> 'exercises') > 15
  ) then
    raise exception 'Cada día puede tener como máximo 15 ejercicios' using errcode = '22023';
  end if;

  -- Primero se desactiva la rutina actual (índice único: una activa por usuario).
  update public.routines set is_active = false where user_id = auth.uid() and is_active;

  insert into public.routines (name, goal, days_per_week, place, notes, is_active)
  values (
    left(p_routine ->> 'name', 120),
    p_routine ->> 'goal',
    (p_routine ->> 'days_per_week')::smallint,
    p_routine ->> 'place',
    left(p_routine ->> 'notes', 4000),
    true
  )
  returning id into v_routine_id;

  for v_day in select value from jsonb_array_elements(p_routine -> 'days') loop
    insert into public.routine_days (routine_id, day_index, name, estimated_minutes, objective)
    values (
      v_routine_id,
      (v_day ->> 'day_index')::smallint,
      left(v_day ->> 'name', 120),
      nullif(v_day ->> 'estimated_minutes', '')::smallint,
      nullif(left(v_day ->> 'objective', 300), '')
    )
    returning id into v_day_id;

    v_pos := 0;
    for v_ex in select value from jsonb_array_elements(v_day -> 'exercises') loop
      v_pos := v_pos + 1;
      perform public.insert_routine_exercise(v_day_id, v_pos, v_ex);
    end loop;
  end loop;

  return v_routine_id;
end;
$$;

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

create or replace function public.log_workout(p_workout jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  v_set jsonb;
  v_rating jsonb;
  v_client uuid := nullif(p_workout ->> 'client_id', '')::uuid;
  v_started timestamptz := (p_workout ->> 'started_at')::timestamptz;
  v_finished timestamptz := coalesce((p_workout ->> 'finished_at')::timestamptz, now());
  v_unit text;
  v_kind text;
  v_value numeric;
  v_kg numeric;
  v_rir smallint;
  v_rpe numeric;
  v_set_kind text;
  v_shortfall text;
  v_discomfort smallint;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if v_started is null or v_started > v_finished or v_finished - v_started > interval '12 hours' then
    raise exception 'Fechas no válidas' using errcode = '22023';
  end if;
  if v_started > now() + interval '1 day' then
    raise exception 'La fecha del entrenamiento está en el futuro' using errcode = '22023';
  end if;
  -- Entrenamientos de más de 180 días no se registran desde la app (suelen ser un reloj mal puesto o datos
  -- corruptos). La importación de respaldos (import_my_workouts) activa la bandera local de transacción
  -- 'dinovance.importing' y queda exenta; un cliente no puede fijarla.
  if v_started < now() - interval '180 days'
     and coalesce(current_setting('dinovance.importing', true), '') <> 'on' then
    raise exception 'El entrenamiento es de hace más de 180 días: usa la importación de respaldos'
      using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_workout -> 'sets', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_workout -> 'sets', '[]'::jsonb)) > 300
     or jsonb_array_length(coalesce(p_workout -> 'ratings', '[]'::jsonb)) > 50 then
    raise exception 'Datos no válidos' using errcode = '22023';
  end if;

  -- discomfort_score (0-10): se valida antes de escribir nada.
  v_discomfort := nullif(p_workout ->> 'discomfort_score', '')::smallint;
  if v_discomfort is not null and v_discomfort not between 0 and 10 then
    raise exception 'Molestia no válida (0-10)' using errcode = '22023';
  end if;

  -- Idempotencia: si este entrenamiento ya se guardó, se devuelve el mismo id sin duplicar nada.
  if v_client is not null then
    select id into v_id from public.workout_logs where user_id = auth.uid() and client_id = v_client;
    if v_id is not null then
      return v_id;
    end if;
  end if;

  insert into public.workout_logs (
    routine_day_id, started_at, finished_at, session_rpe, guide_rating, notes, paused_s,
    ended_early, end_reasons, end_note, exercises_planned, exercises_done, skipped_exercises,
    client_id, readiness, fatigue, discomfort_areas, discomfort_note, source, discomfort_score
  )
  values (
    nullif(p_workout ->> 'routine_day_id', '')::uuid,
    v_started,
    v_finished,
    nullif(p_workout ->> 'session_rpe', '')::smallint,
    nullif(p_workout ->> 'guide_rating', '')::smallint,
    nullif(left(p_workout ->> 'notes', 500), ''),
    least(43200, greatest(0, coalesce(nullif(p_workout ->> 'paused_s', '')::int, 0))),
    coalesce((p_workout ->> 'ended_early')::boolean, false),
    coalesce(array(select jsonb_array_elements_text(p_workout -> 'end_reasons')), '{}'),
    nullif(left(p_workout ->> 'end_note', 300), ''),
    nullif(p_workout ->> 'exercises_planned', '')::smallint,
    nullif(p_workout ->> 'exercises_done', '')::smallint,
    coalesce(array(select jsonb_array_elements_text(p_workout -> 'skipped_exercises')), '{}'),
    v_client,
    nullif(p_workout ->> 'readiness', '')::smallint,
    nullif(p_workout ->> 'fatigue', '')::smallint,
    coalesce(array(select jsonb_array_elements_text(p_workout -> 'discomfort_areas')), '{}'),
    nullif(left(p_workout ->> 'discomfort_note', 300), ''),
    case when p_workout ->> 'source' = 'importado' then 'importado' else 'app' end,
    v_discomfort
  )
  -- Colisión: otro envío del MISMO entrenamiento ganó la carrera después de la comprobación previa.
  -- No se inserta nada y se devuelve el id del que ya está guardado (sin error 23505).
  on conflict (user_id, client_id) where client_id is not null do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id from public.workout_logs where user_id = auth.uid() and client_id = v_client;
    if v_id is null then
      raise exception 'No se pudo registrar el entrenamiento' using errcode = '40001';
    end if;
    return v_id;
  end if;

  for v_set in select value from jsonb_array_elements(coalesce(p_workout -> 'sets', '[]'::jsonb)) loop
    v_unit := coalesce(nullif(v_set ->> 'load_unit', ''), 'kg');
    v_kind := coalesce(nullif(v_set ->> 'load_kind', ''), 'total');
    -- Compatibilidad: las versiones anteriores de la app solo envían weight_kg.
    v_value := coalesce(nullif(v_set ->> 'load_value', '')::numeric, nullif(v_set ->> 'weight_kg', '')::numeric);
    if v_unit not in ('kg', 'lb', 'nivel', 'placas', 'otro') then
      raise exception 'Unidad de carga no válida: %', v_unit using errcode = '22023';
    end if;
    if v_kind not in ('total', 'por_lado', 'corporal', 'lastre', 'asistido') then
      raise exception 'Tipo de carga no válido: %', v_kind using errcode = '22023';
    end if;
    v_set_kind := coalesce(nullif(v_set ->> 'set_kind', ''), 'efectiva');
    v_shortfall := nullif(v_set ->> 'shortfall_reason', '');
    if v_set_kind not in ('aproximacion', 'efectiva', 'top', 'backoff', 'drop') then
      raise exception 'Tipo de serie no válido: %', v_set_kind using errcode = '22023';
    end if;
    if v_shortfall is not null and v_shortfall not in ('fuerza', 'fatiga', 'tecnica', 'dolor', 'descanso', 'tiempo') then
      raise exception 'Motivo de serie incompleta no válido: %', v_shortfall using errcode = '22023';
    end if;
    -- Solo kg y lb tienen equivalencia en kilos. Un nivel o una placa NO se convierte.
    v_kg := case v_unit when 'kg' then v_value when 'lb' then round(v_value * 0.45359237, 2) else null end;
    v_rir := nullif(v_set ->> 'rir', '')::smallint;
    -- Escala RPE basada en RIR (Zourdos et al., 2016): RPE = 10 - RIR. Si la persona dio RPE, se respeta.
    v_rpe := coalesce(nullif(v_set ->> 'rpe', '')::numeric, case when v_rir is null then null else greatest(1, 10 - v_rir) end);

    insert into public.set_logs
      (workout_id, exercise_id, set_number, reps, weight_kg, rir, rpe, duration_s, rest_s,
       load_value, load_unit, unit_label, load_kind, bodyweight_kg, note, set_kind, shortfall_reason)
    values (
      v_id,
      v_set ->> 'exercise_id',
      (v_set ->> 'set_number')::smallint,
      nullif(v_set ->> 'reps', '')::smallint,
      v_kg,
      v_rir,
      v_rpe,
      least(3600, greatest(0, nullif(v_set ->> 'duration_s', '')::int))::smallint,
      least(3600, greatest(0, nullif(v_set ->> 'rest_s', '')::int))::smallint,
      v_value,
      v_unit,
      nullif(left(v_set ->> 'unit_label', 20), ''),
      v_kind,
      nullif(v_set ->> 'bodyweight_kg', '')::numeric,
      nullif(left(v_set ->> 'note', 200), ''),
      v_set_kind,
      v_shortfall
    );
  end loop;

  for v_rating in select value from jsonb_array_elements(coalesce(p_workout -> 'ratings', '[]'::jsonb)) loop
    insert into public.exercise_ratings (workout_id, exercise_id, rating)
    values (v_id, v_rating ->> 'exercise_id', (v_rating ->> 'rating')::smallint)
    on conflict (workout_id, exercise_id) do update set rating = excluded.rating;
  end loop;

  -- Tonelaje: solo series con equivalencia real en kilos (kg o lb). Las de nivel/placa no suman.
  update public.workout_logs w set
    tonnage_kg = coalesce((select sum(s.reps * s.weight_kg) from public.set_logs s where s.workout_id = v_id), 0),
    effective_sets = (select count(*) from public.set_logs s where s.workout_id = v_id and s.rir <= 3
                      and s.set_kind in ('efectiva', 'top', 'backoff')),
    inol = least(20, greatest(0, nullif(p_workout ->> 'inol', '')::numeric))
  where w.id = v_id;

  return v_id;
end;
$$;

create or replace function public.share_routine_with_partner(p_routine_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_other uuid;
  v_name text;
  v_goal text;
  v_days smallint;
  v_place text;
  v_payload jsonb;
  v_id uuid;
  v_personal text[];
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select r.name, r.goal, r.days_per_week, r.place into v_name, v_goal, v_days, v_place
  from public.routines r where r.id = p_routine_id and r.user_id = v_me;
  if not found then
    raise exception 'Rutina no encontrada' using errcode = 'P0002';
  end if;
  select case when requester_id = v_me then partner_id else requester_id end into v_other
  from public.partner_links
  where v_me in (requester_id, partner_id) and status = 'aceptada';
  if v_other is null then
    raise exception 'No tienes un vínculo de pareja aceptado' using errcode = 'P0002';
  end if;
  -- Un ejercicio propio 'personal' no puede viajar en una oferta: la pareja no lo vería.
  select array_agg(distinct re.exercise_id order by re.exercise_id) into v_personal
  from public.routine_days d
  join public.routine_exercises re on re.day_id = d.id
  join public.exercises e on e.id = re.exercise_id
  where d.routine_id = p_routine_id and e.owner_id = v_me and e.visibility = 'personal';
  if v_personal is not null then
    raise exception 'La rutina tiene ejercicios propios personales: cámbialos a visibles para tu pareja'
      using errcode = 'DG001', detail = to_json(v_personal)::text;
  end if;
  if (select count(*) from public.routine_share_offers o
        where o.from_user = v_me and o.to_user = v_other and o.status = 'pendiente')
     + (select count(*) from public.routines r where r.user_id = v_other and r.shared_from = v_me) >= 50 then
    raise exception 'La otra persona ya tiene demasiadas rutinas compartidas' using errcode = '22023';
  end if;

  select jsonb_build_object(
    'goal', v_goal, 'days_per_week', v_days, 'place', v_place,
    'days', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day_index', d.day_index, 'name', d.name, 'estimated_minutes', d.estimated_minutes,
        'objective', d.objective,
        'exercises', coalesce((
          select jsonb_agg(jsonb_build_object(
            'exercise_id', e.exercise_id, 'position', e.position, 'sets', e.sets,
            'reps_min', e.reps_min, 'reps_max', e.reps_max, 'rest_seconds', e.rest_seconds,
            'notes', e.notes, 'rir_min', e.rir_min, 'rir_max', e.rir_max,
            'tempo', e.tempo, 'rationale', e.rationale) order by e.position)
          from public.routine_exercises e where e.day_id = d.id), '[]'::jsonb)
      ) order by d.day_index)
      from public.routine_days d where d.routine_id = p_routine_id), '[]'::jsonb))
  into v_payload;

  insert into public.routine_share_offers (from_user, to_user, routine_name, payload)
  values (v_me, v_other, v_name, v_payload)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.accept_routine_share(p_offer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_o public.routine_share_offers%rowtype;
  v_name text;
  v_new uuid;
  v_day jsonb;
  v_new_day uuid;
  v_ex jsonb;
  v_code text;
  v_skipped jsonb := '[]'::jsonb;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select * into v_o from public.routine_share_offers where id = p_offer_id and to_user = v_me for update;
  if not found then
    raise exception 'Oferta no encontrada' using errcode = 'P0002';
  end if;
  if v_o.status = 'aceptada' then
    return jsonb_build_object('routine_id', v_o.accepted_routine_id, 'skipped', '[]'::jsonb);
  end if;
  if v_o.status <> 'pendiente' then
    raise exception 'La oferta ya fue decidida' using errcode = '22023';
  end if;
  if not exists (select 1 from public.partner_links
                 where status = 'aceptada' and v_me in (requester_id, partner_id)
                   and v_o.from_user in (requester_id, partner_id)) then
    raise exception 'No tienes un vínculo de pareja aceptado' using errcode = 'P0002';
  end if;
  if (select count(*) from public.routines where user_id = v_me) >= 50 then
    raise exception 'Ya tienes demasiadas rutinas guardadas' using errcode = '22023';
  end if;
  select coalesce(nullif(full_name, ''), 'tu pareja') into v_name from public.profiles where id = v_o.from_user;

  insert into public.routines (user_id, name, goal, days_per_week, is_active, place, notes, shared_from, shared_by_name)
  values (v_me, left(v_o.routine_name || ' (compartida)', 120), v_o.payload ->> 'goal',
          (v_o.payload ->> 'days_per_week')::smallint, false, v_o.payload ->> 'place',
          'Rutina compartida. Las cargas son tuyas: salen de tu propio historial.', v_o.from_user,
          coalesce(v_name, 'tu pareja'))
  returning id into v_new;

  for v_day in select d from jsonb_array_elements(v_o.payload -> 'days') d loop
    insert into public.routine_days (routine_id, day_index, name, estimated_minutes, objective)
    values (v_new, (v_day ->> 'day_index')::smallint, v_day ->> 'name',
            nullif(v_day ->> 'estimated_minutes', '')::smallint, v_day ->> 'objective')
    returning id into v_new_day;

    for v_ex in select e from jsonb_array_elements(v_day -> 'exercises') e loop
      select b.code into v_code
      from public._exercise_restrictions_for(v_me, v_ex ->> 'exercise_id') b
      order by b.code limit 1;
      if v_code is not null then
        v_skipped := v_skipped || jsonb_build_object('exercise_id', v_ex ->> 'exercise_id', 'code', v_code);
      else
        insert into public.routine_exercises
          (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds, notes, rir_min, rir_max, tempo, rationale)
        values (v_new_day, v_ex ->> 'exercise_id', (v_ex ->> 'position')::smallint, (v_ex ->> 'sets')::smallint,
                (v_ex ->> 'reps_min')::smallint, (v_ex ->> 'reps_max')::smallint,
                (v_ex ->> 'rest_seconds')::smallint, v_ex ->> 'notes',
                nullif(v_ex ->> 'rir_min', '')::smallint, nullif(v_ex ->> 'rir_max', '')::smallint,
                v_ex ->> 'tempo', v_ex ->> 'rationale');
      end if;
    end loop;
  end loop;

  update public.routine_share_offers
     set status = 'aceptada', decided_at = now(), accepted_routine_id = v_new
   where id = v_o.id;
  return jsonb_build_object('routine_id', v_new, 'skipped', v_skipped);
end;
$$;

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

alter table public.workout_logs drop constraint if exists workout_logs_mobility_status_check;
alter table public.workout_logs drop constraint if exists workout_logs_available_minutes_check;
alter table public.workout_logs drop column if exists mobility_status;
alter table public.workout_logs drop column if exists available_minutes;
alter table public.routines drop column if exists require_effort;
alter table public.health_profiles drop constraint if exists health_profiles_effort_scale_check;
alter table public.health_profiles drop column if exists effort_scale;


-- Reglas de embarazo/posparto que agregó la 031 (auditoría M-3).
delete from public.safety_rules where (rule, area, kind, value) in (
  ('embarazo', '', 'nombre_regex', 'rope climb|weighted (pull|chin)|ring dips?|glute.?ham raise|kettlebell swing|wall ball|thruster'),
  ('posparto', '', 'nombre_regex', 'rope climb|kettlebell swing|wall ball|thruster'));

-- Las 16 fichas curadas vuelven a pendiente_revision con los datos del dataset (dataset_muscles) y el patrón
-- provisional que tenían antes (copiados abajo); se quitan las contraindicaciones manuales de la 031 y las filas de
-- exercise_muscles 'curado' se sustituyen por las originales del dataset.
delete from public.exercise_contraindications where (exercise_id, body_area) in (
  ('Ring_Dips', 'hombro'), ('Ring_Dips', 'codo'), ('Ring_Dips', 'muneca'), ('Rope_Climb', 'hombro'), ('Rope_Climb', 'codo'), ('Rope_Climb', 'muneca'), ('Natural_Glute_Ham_Raise', 'rodilla'), ('Natural_Glute_Ham_Raise', 'espalda_baja'), ('Front_Barbell_Squat', 'rodilla'), ('Front_Barbell_Squat', 'espalda_baja'), ('Front_Barbell_Squat', 'muneca'), ('Front_Barbell_Squat', 'hombro'), ('Barbell_Ab_Rollout', 'espalda_baja'), ('Barbell_Ab_Rollout', 'hombro'), ('Barbell_Ab_Rollout', 'abdomen'), ('V-Bar_Pulldown', 'hombro'), ('EZ-Bar_Skullcrusher', 'muneca'), ('Front_Barbell_Squat', 'tobillo'), ('DV_Football_Bar_Overhead_Press', 'muneca'), ('DV_Football_Bar_Overhead_Press', 'cuello'), ('DV_Football_Bar_Overhead_Press', 'espalda_baja'));
update public.exercises e set
  primary_muscles = coalesce(array(select jsonb_array_elements_text(e.dataset_muscles -> 'primary')), '{}'::text[]),
  secondary_muscles = coalesce(array(select jsonb_array_elements_text(e.dataset_muscles -> 'secondary')), '{}'::text[]),
  muscle_function = null, common_errors = '{}'::text[], variants = '{}'::text[], precautions = '{}'::text[],
  safety_notes = '{}'::text[], rep_range_min = null, rep_range_max = null, required_gear = null,
  review_status = 'pendiente_revision', movement_pattern = null
where e.id in ('Arnold_Dumbbell_Press', 'Barbell_Ab_Rollout', 'Bent-Arm_Dumbbell_Pullover', 'EZ-Bar_Skullcrusher', 'Front_Barbell_Squat', 'Natural_Glute_Ham_Raise', 'One-Arm_Kettlebell_Swings', 'Ring_Dips', 'Rope_Climb', 'Standing_Barbell_Calf_Raise', 'Standing_Biceps_Cable_Curl', 'Standing_Dumbbell_Triceps_Extension', 'Suspended_Row', 'Triceps_Pushdown_-_V-Bar_Attachment', 'V-Bar_Pulldown', 'Weighted_Pull_Ups');
update public.exercises e set movement_pattern = p.pattern
from (values ('Arnold_Dumbbell_Press', 'empuje_vertical'), ('EZ-Bar_Skullcrusher', 'extension_codo'), ('Front_Barbell_Squat', 'dominante_rodilla'), ('Natural_Glute_Ham_Raise', 'flexion_rodilla'), ('Ring_Dips', 'empuje_horizontal'), ('Standing_Barbell_Calf_Raise', 'flexion_plantar'), ('Standing_Biceps_Cable_Curl', 'flexion_codo'), ('Standing_Dumbbell_Triceps_Extension', 'extension_codo'), ('Suspended_Row', 'traccion_horizontal'), ('Triceps_Pushdown_-_V-Bar_Attachment', 'extension_codo'), ('V-Bar_Pulldown', 'traccion_vertical'), ('Weighted_Pull_Ups', 'traccion_vertical')) as p(id, pattern)
where e.id = p.id;
delete from public.exercise_muscles where exercise_id in ('Arnold_Dumbbell_Press', 'Barbell_Ab_Rollout', 'Bent-Arm_Dumbbell_Pullover', 'EZ-Bar_Skullcrusher', 'Front_Barbell_Squat', 'Natural_Glute_Ham_Raise', 'One-Arm_Kettlebell_Swings', 'Ring_Dips', 'Rope_Climb', 'Standing_Barbell_Calf_Raise', 'Standing_Biceps_Cable_Curl', 'Standing_Dumbbell_Triceps_Extension', 'Suspended_Row', 'Triceps_Pushdown_-_V-Bar_Attachment', 'V-Bar_Pulldown', 'Weighted_Pull_Ups');
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
values
  ('Arnold_Dumbbell_Press', 'deltoides', 'principal', 1::smallint, 'dataset'),
  ('Arnold_Dumbbell_Press', 'triceps', 'secundario', 1::smallint, 'dataset'),
  ('Barbell_Ab_Rollout', 'recto_abdominal', 'principal', 1::smallint, 'dataset'),
  ('Barbell_Ab_Rollout', 'erectores_espinales', 'secundario', 1::smallint, 'dataset'),
  ('Barbell_Ab_Rollout', 'deltoides', 'secundario', 2::smallint, 'dataset'),
  ('Bent-Arm_Dumbbell_Pullover', 'pectoral_mayor', 'principal', 1::smallint, 'dataset'),
  ('Bent-Arm_Dumbbell_Pullover', 'dorsal_ancho', 'secundario', 1::smallint, 'dataset'),
  ('Bent-Arm_Dumbbell_Pullover', 'deltoides', 'secundario', 2::smallint, 'dataset'),
  ('Bent-Arm_Dumbbell_Pullover', 'triceps', 'secundario', 3::smallint, 'dataset'),
  ('EZ-Bar_Skullcrusher', 'triceps', 'principal', 1::smallint, 'dataset'),
  ('EZ-Bar_Skullcrusher', 'antebrazo', 'secundario', 1::smallint, 'dataset'),
  ('Front_Barbell_Squat', 'cuadriceps', 'principal', 1::smallint, 'dataset'),
  ('Front_Barbell_Squat', 'gastrocnemio', 'secundario', 1::smallint, 'dataset'),
  ('Front_Barbell_Squat', 'gluteo_mayor', 'secundario', 2::smallint, 'dataset'),
  ('Front_Barbell_Squat', 'isquiotibiales', 'secundario', 3::smallint, 'dataset'),
  ('Natural_Glute_Ham_Raise', 'isquiotibiales', 'principal', 1::smallint, 'dataset'),
  ('Natural_Glute_Ham_Raise', 'gastrocnemio', 'secundario', 1::smallint, 'dataset'),
  ('Natural_Glute_Ham_Raise', 'gluteo_mayor', 'secundario', 2::smallint, 'dataset'),
  ('Natural_Glute_Ham_Raise', 'erectores_espinales', 'secundario', 3::smallint, 'dataset'),
  ('One-Arm_Kettlebell_Swings', 'isquiotibiales', 'principal', 1::smallint, 'dataset'),
  ('One-Arm_Kettlebell_Swings', 'gastrocnemio', 'secundario', 1::smallint, 'dataset'),
  ('One-Arm_Kettlebell_Swings', 'gluteo_mayor', 'secundario', 2::smallint, 'dataset'),
  ('One-Arm_Kettlebell_Swings', 'erectores_espinales', 'secundario', 3::smallint, 'dataset'),
  ('One-Arm_Kettlebell_Swings', 'deltoides', 'secundario', 4::smallint, 'dataset'),
  ('Ring_Dips', 'triceps', 'principal', 1::smallint, 'dataset'),
  ('Ring_Dips', 'pectoral_mayor', 'secundario', 1::smallint, 'dataset'),
  ('Ring_Dips', 'deltoides', 'secundario', 2::smallint, 'dataset'),
  ('Rope_Climb', 'dorsal_ancho', 'principal', 1::smallint, 'dataset'),
  ('Rope_Climb', 'biceps_braquial', 'secundario', 1::smallint, 'dataset'),
  ('Rope_Climb', 'antebrazo', 'secundario', 2::smallint, 'dataset'),
  ('Rope_Climb', 'romboides', 'secundario', 3::smallint, 'dataset'),
  ('Rope_Climb', 'deltoides', 'secundario', 4::smallint, 'dataset'),
  ('Standing_Barbell_Calf_Raise', 'gastrocnemio', 'principal', 1::smallint, 'dataset'),
  ('Standing_Biceps_Cable_Curl', 'biceps_braquial', 'principal', 1::smallint, 'dataset'),
  ('Standing_Dumbbell_Triceps_Extension', 'triceps', 'principal', 1::smallint, 'dataset'),
  ('Suspended_Row', 'romboides', 'principal', 1::smallint, 'dataset'),
  ('Suspended_Row', 'biceps_braquial', 'secundario', 1::smallint, 'dataset'),
  ('Suspended_Row', 'dorsal_ancho', 'secundario', 2::smallint, 'dataset'),
  ('Triceps_Pushdown_-_V-Bar_Attachment', 'triceps', 'principal', 1::smallint, 'dataset'),
  ('V-Bar_Pulldown', 'dorsal_ancho', 'principal', 1::smallint, 'dataset'),
  ('V-Bar_Pulldown', 'biceps_braquial', 'secundario', 1::smallint, 'dataset'),
  ('V-Bar_Pulldown', 'romboides', 'secundario', 2::smallint, 'dataset'),
  ('V-Bar_Pulldown', 'deltoides', 'secundario', 3::smallint, 'dataset'),
  ('Weighted_Pull_Ups', 'dorsal_ancho', 'principal', 1::smallint, 'dataset'),
  ('Weighted_Pull_Ups', 'biceps_braquial', 'secundario', 1::smallint, 'dataset'),
  ('Weighted_Pull_Ups', 'romboides', 'secundario', 2::smallint, 'dataset')
on conflict (exercise_id, muscle_code) do nothing;

drop function if exists public.grant_exercise_clearance(text, text);
drop function if exists public.revoke_exercise_clearance(text);
-- _exercise_restrictions_for tal como la dejó la 024.
create or replace function public._exercise_restrictions_for(p_user uuid, p_exercise_id text)
returns table (code text, message text)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := p_user;
  v_ex public.exercises%rowtype;
  v_preg text;
  v_cond boolean;
  v_age integer;
  v_areas text[];
  v_high boolean;
  v_preg_block boolean;
  v_post_block boolean;
begin
  if v_uid is null then
    raise exception 'Sin persona' using errcode = '22023';
  end if;
  select * into v_ex from public.exercises e
  where e.id = p_exercise_id
    and (e.owner_id is null or e.owner_id = v_uid
         or (e.visibility = 'pareja' and public._are_partners(v_uid, e.owner_id)));
  if not found then
    code := 'EJERCICIO_DESCONOCIDO';
    message := 'Un ejercicio del plan no existe en el catálogo.';
    return next;
    return;
  end if;

  select h.pregnancy_status, h.has_medical_condition into v_preg, v_cond
  from public.health_profiles h where h.user_id = v_uid;
  v_preg := coalesce(v_preg, 'no');
  v_cond := coalesce(v_cond, false);
  select extract(year from age(current_date, p.birth_date))::integer into v_age
  from public.profiles p where p.id = v_uid;

  -- Lesiones activas que cargan este ejercicio.
  select coalesce(array_agg(distinct i.body_area order by i.body_area), '{}'::text[]) into v_areas
  from public.injury_records i
  where i.user_id = v_uid and i.status = 'activa'
    and (
      -- Contraindicación manual de este ejercicio para la zona (catálogo public.exercise_contraindications).
      exists (select 1 from public.exercise_contraindications c where c.exercise_id = v_ex.id and c.body_area = i.body_area)
      or exists (
      select 1 from public.safety_rules r
      where r.rule = 'lesion' and r.area = i.body_area
        and (
          (r.kind = 'patron' and r.value = coalesce(v_ex.movement_pattern, ''))
          or (r.kind = 'categoria' and r.value = v_ex.category)
          or (r.kind = 'nombre_regex' and lower(v_ex.name) ~* r.value)
          or (v_ex.category is distinct from 'cardio' and v_ex.category is distinct from 'stretching' and (
                (r.kind = 'musculo' and (r.value = any (v_ex.primary_muscles) or r.value = any (v_ex.secondary_muscles)))
                or (r.kind = 'musculo_cirugia' and i.kind = 'cirugia' and r.value = any (v_ex.primary_muscles))))
        )
      )
    );
  if coalesce(array_length(v_areas, 1), 0) > 0 then
    code := 'CONTRA_LESION';
    message := 'Lesión activa (' || array_to_string(v_areas, ', ') || '): este ejercicio carga esa zona.';
    return next;
  end if;

  v_high := exists (
    select 1 from public.safety_rules r
    where r.rule = 'riesgo_alto' and r.kind = 'categoria' and r.value = v_ex.category
  );

  if v_preg = 'embarazada' then
    v_preg_block := exists (
      select 1 from public.safety_rules r
      where r.rule = 'embarazo' and (
        (r.kind = 'nombre_regex' and lower(v_ex.name) ~* r.value)
        or (r.kind = 'patron' and r.value = coalesce(v_ex.movement_pattern, ''))
        or (r.kind = 'musculo_primario' and r.value = any (v_ex.primary_muscles))
        or (r.kind = 'instruccion_regex'
            and (array_to_string(v_ex.instructions, E'\n') ~* r.value or array_to_string(v_ex.instructions_es, E'\n') ~* r.value))
        -- Peso libre con empuje horizontal / aperturas de pecho: se hace tumbada o reclinada.
        or (r.kind = 'equipo_pecho' and r.value = coalesce(v_ex.equipment, '')
            and (case when v_ex.movement_pattern is not null
                      then exists (select 1 from public.safety_rules h
                                   where h.rule = 'embarazo' and h.kind = 'patron_pecho' and h.value = v_ex.movement_pattern)
                      else v_ex.primary_muscles[1] = 'chest' end))
      )
    );
    if v_preg_block or v_high then
      code := 'CONTRA_EMBARAZO';
      message := 'Durante el embarazo se evita este ejercicio (impacto, posición o presión abdominal).';
      return next;
    end if;
  end if;

  v_post_block := v_preg = 'posparto' and (
    v_high or exists (
      select 1 from public.safety_rules r
      where r.rule = 'posparto' and (
        (r.kind = 'nombre_regex' and lower(v_ex.name) ~* r.value)
        or (r.kind = 'patron' and r.value = coalesce(v_ex.movement_pattern, ''))
      )
    )
  );
  if v_post_block or (v_high and (v_cond or coalesce(v_age, 0) >= 60)) then
    code := 'CONTRA_CONDICION';
    message := 'Por tu condición de salud, edad o posparto se evita este ejercicio (alto riesgo).';
    return next;
  end if;
end;
$$;
drop table if exists public.exercise_clearances;
-- Auditoría de altas: se quitan sus filas (solo las creó la 031), el disparador (cae con las tablas) y la función, y el
-- CHECK de audit_log vuelve a UPDATE/DELETE. Es la única pérdida de filas de audit_log y solo de altas de la 031.
delete from public.audit_log where action = 'INSERT';
drop function if exists public.audit_insert();
alter table public.audit_log drop constraint if exists audit_log_action_check;
alter table public.audit_log add constraint audit_log_action_check check (action in ('UPDATE', 'DELETE'));

do $$
declare
  v_id text;
begin
  foreach v_id in array array['DV_Wall_Ball_Thruster', 'DV_Football_Bar_Overhead_Press', 'DV_Football_Bar_Row'] loop
    begin
      delete from public.exercises where id = v_id;
    exception when foreign_key_violation then
      raise notice '% está referenciado por datos de usuario: no se elimina.', v_id;
    end;
  end loop;
end $$;

notify pgrst, 'reload schema';
