-- Fase 6b: persistencia del motor adaptativo.
--  * routine_exercises.prescription: la prescripción del motor (rol, plan de series, RIR objetivo,
--    reglas, versión) junto a cada ejercicio. save_routine / replace_day_exercises la guardan a
--    través de insert_routine_exercise; sin la clave todo sigue igual (compatible con la app anterior).
--  * set_logs.set_kind / shortfall_reason y workout_logs.discomfort_score; log_workout los lee.
--    effective_sets cuenta solo efectiva/top/backoff con RIR <= 3.
--  * public.adaptation_decisions: decisiones del motor (propuesta/aplicada/rechazada) con RLS propia.
--  * export_my_data incluye las decisiones.
-- Solo agrega. Todas las funciones son SECURITY INVOKER. Reversa: migrations/down/022_adaptive_persistence.down.sql
-- Es seguro ejecutarla más de una vez.

-- ---------- Columnas nuevas ----------
alter table public.routine_exercises add column if not exists prescription jsonb;
alter table public.routine_exercises drop constraint if exists routine_exercises_prescription_check;
alter table public.routine_exercises add constraint routine_exercises_prescription_check
  check (prescription is null or (jsonb_typeof(prescription) = 'object' and pg_column_size(prescription) < 8000));

alter table public.set_logs add column if not exists set_kind text not null default 'efectiva';
alter table public.set_logs drop constraint if exists set_logs_set_kind_check;
alter table public.set_logs add constraint set_logs_set_kind_check
  check (set_kind in ('aproximacion', 'efectiva', 'top', 'backoff', 'drop'));
alter table public.set_logs add column if not exists shortfall_reason text;
alter table public.set_logs drop constraint if exists set_logs_shortfall_reason_check;
alter table public.set_logs add constraint set_logs_shortfall_reason_check
  check (shortfall_reason is null or shortfall_reason in ('fuerza', 'fatiga', 'tecnica', 'dolor', 'descanso', 'tiempo'));

alter table public.workout_logs add column if not exists discomfort_score smallint;
alter table public.workout_logs drop constraint if exists workout_logs_discomfort_score_check;
alter table public.workout_logs add constraint workout_logs_discomfort_score_check
  check (discomfort_score is null or discomfort_score between 0 and 10);

-- ---------- Decisiones del motor adaptativo ----------
-- Nunca se aplican solas: nacen 'propuesta' y la persona las acepta o rechaza (solo status y decided_at).
create table if not exists public.adaptation_decisions (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exercise_id    text not null references public.exercises(id) on delete cascade,
  workout_id     uuid references public.workout_logs(id) on delete cascade,
  kind           text not null check (kind in ('mantener', 'subir_carga', 'bajar_carga', 'ajustar_reps', 'ajustar_descanso',
                                               'reducir_volumen', 'cambiar_ejercicio', 'recuperacion', 'bloquear_progresion', 'pedir_info')),
  rule           text not null check (char_length(rule) between 1 and 10),
  scope          text not null check (scope in ('proxima', 'sesion')),
  data_used      jsonb not null check (jsonb_typeof(data_used) = 'object' and pg_column_size(data_used) < 8000),
  previous       jsonb not null check (jsonb_typeof(previous) = 'object' and pg_column_size(previous) < 8000),
  change         jsonb not null check (jsonb_typeof(change) = 'object' and pg_column_size(change) < 8000),
  justification  text not null check (char_length(justification) between 1 and 600),
  engine_version text not null check (char_length(engine_version) between 1 and 20),
  status         text not null default 'propuesta' check (status in ('propuesta', 'aplicada', 'rechazada', 'obsoleta')),
  decided_at     timestamptz,
  created_at     timestamptz not null default now()
);
create index if not exists adaptation_decisions_user_idx
  on public.adaptation_decisions (user_id, exercise_id, created_at desc);
create index if not exists adaptation_decisions_workout_idx on public.adaptation_decisions (workout_id);
-- Una decisión por entrenamiento, ejercicio, regla y tipo: reintentos y sincronizaciones no duplican.
create unique index if not exists adaptation_decisions_unique_idx
  on public.adaptation_decisions (workout_id, exercise_id, rule, kind) where workout_id is not null;

alter table public.adaptation_decisions enable row level security;
drop policy if exists "decisiones_leer" on public.adaptation_decisions;
create policy "decisiones_leer" on public.adaptation_decisions
  for select to authenticated using (user_id = (select auth.uid()));
-- workout_id debe ser null o un entrenamiento propio: sin esto la FK revelaría si un id ajeno existe.
drop policy if exists "decisiones_insertar" on public.adaptation_decisions;
create policy "decisiones_insertar" on public.adaptation_decisions
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (workout_id is null or exists (
      select 1 from public.workout_logs w where w.id = workout_id and w.user_id = (select auth.uid())))
  );
drop policy if exists "decisiones_actualizar" on public.adaptation_decisions;
create policy "decisiones_actualizar" on public.adaptation_decisions
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "decisiones_borrar" on public.adaptation_decisions;
create policy "decisiones_borrar" on public.adaptation_decisions
  for delete to authenticated using (user_id = (select auth.uid()));

-- Privilegios mínimos: UPDATE solo de las columnas de la decisión de la persona.
revoke all on table public.adaptation_decisions from public, anon, authenticated;
grant select, insert, delete on public.adaptation_decisions to authenticated;
grant update (status, decided_at) on public.adaptation_decisions to authenticated;

-- ---------- insert_routine_exercise: guarda la prescripción (opcional) ----------
create or replace function public.insert_routine_exercise(p_day_id uuid, p_pos int, p_ex jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_code text;
  v_msg text;
begin
  select r.code, r.message into v_code, v_msg
  from public.exercise_block_reasons(p_ex ->> 'exercise_id') r
  order by r.code limit 1;
  if v_code is not null then
    raise exception '%: %', v_code, v_msg using errcode = '22023';
  end if;

  insert into public.routine_exercises
    (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds, notes, rir_min, rir_max, tempo, rationale, prescription)
  values (
    p_day_id,
    p_ex ->> 'exercise_id',
    p_pos,
    (p_ex ->> 'sets')::smallint,
    (p_ex ->> 'reps_min')::smallint,
    (p_ex ->> 'reps_max')::smallint,
    (p_ex ->> 'rest_seconds')::smallint,
    nullif(left(p_ex ->> 'notes', 300), ''),
    nullif(p_ex ->> 'rir_min', '')::smallint,
    nullif(p_ex ->> 'rir_max', '')::smallint,
    nullif(left(p_ex ->> 'tempo', 20), ''),
    nullif(left(p_ex ->> 'rationale', 600), ''),
    case when jsonb_typeof(p_ex -> 'prescription') = 'null' then null else p_ex -> 'prescription' end
  );
end;
$$;
revoke all on function public.insert_routine_exercise(uuid, int, jsonb) from public, anon;
grant execute on function public.insert_routine_exercise(uuid, int, jsonb) to authenticated;

-- ---------- log_workout: tipo de serie, motivo de serie incompleta y molestia de la sesión ----------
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
revoke all on function public.log_workout(jsonb) from public, anon;
grant execute on function public.log_workout(jsonb) to authenticated;

-- ---------- export_my_data: incluye las decisiones del motor ----------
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
  return jsonb_build_object(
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
    'adaptation_decisions', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.created_at) from public.adaptation_decisions x where x.user_id = v_me), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

notify pgrst, 'reload schema';
