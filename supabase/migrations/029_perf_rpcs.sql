-- 029: rendimiento de datos (Lote 3a de la auditoría 0.0.6). Solo AGREGA funciones e índices.
--
--  * catalog_fingerprint(): huella md5 del catálogo global (ejercicios sin dueño, músculos, áreas y
--    contraindicaciones). El cliente guarda el catálogo en IndexedDB y solo lo vuelve a descargar si la huella cambia.
--  * exercise_recent_sessions(ids, n): las últimas n sesiones de cada ejercicio (series incluidas, con tipo y motivo
--    de serie corta) en una sola consulta, en vez de bajar todo el historial y quedarse con unas pocas.
--  * performed_exercise_ids(desde): ejercicios con repeticiones registradas, sin descargar una fila por serie.
--  * store_recommendations(jsonb): guarda en lote las recomendaciones de carga (antes, una consulta + una escritura
--    por ejercicio y semana). Una ya aceptada o rechazada no se reescribe.
--  * export_my_data(): igual que 024, pero sin claves nulas (jsonb_strip_nulls): respaldos mucho más pequeños.
--    La importación trata "clave ausente" igual que "null" (->> devuelve null en ambos casos).
--  * Índices en claves foráneas que no lo tenían.
-- Todas las funciones son SECURITY INVOKER: respetan el RLS de quien llama. Sin sesión fallan con 42501.
-- Compatibilidad: la app anterior no las usa; no cambia ninguna firma existente.

-- ---------- Huella del catálogo ----------
create or replace function public.catalog_fingerprint()
returns text
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  return md5(concat_ws('|',
    (select coalesce(md5(string_agg(md5(t::text), '' order by md5(t::text))), '') from public.exercises t where t.owner_id is null),
    (select coalesce(md5(string_agg(md5(t::text), '' order by md5(t::text))), '') from public.exercise_muscles t),
    (select coalesce(md5(string_agg(md5(t::text), '' order by md5(t::text))), '') from public.area_muscles t),
    (select coalesce(md5(string_agg(md5(t::text), '' order by md5(t::text))), '') from public.exercise_contraindications t)
  ));
end;
$$;
revoke all on function public.catalog_fingerprint() from public, anon;
grant execute on function public.catalog_fingerprint() to authenticated;

-- ---------- Últimas sesiones por ejercicio ----------
create or replace function public.exercise_recent_sessions(p_exercise_ids text[], p_sessions integer default 8)
returns table (
  id uuid,
  workout_id uuid,
  exercise_id text,
  set_number smallint,
  reps smallint,
  load_value numeric,
  load_unit text,
  rir smallint,
  started_at timestamptz,
  set_kind text,
  shortfall_reason text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_n integer := greatest(1, least(coalesce(p_sessions, 8), 500));
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if p_exercise_ids is null or cardinality(p_exercise_ids) > 1000 then
    raise exception 'Se esperaba una lista de hasta 1000 ejercicios' using errcode = '22023';
  end if;
  return query
  with ranked as (
    select s.id, s.workout_id, s.exercise_id, s.set_number, s.reps, s.load_value, s.load_unit, s.rir,
           w.started_at, s.set_kind, s.shortfall_reason,
           dense_rank() over (partition by s.exercise_id order by w.started_at desc, w.id desc) as rk
    from public.set_logs s
    join public.workout_logs w on w.id = s.workout_id
    where w.finished_at is not null
      and s.exercise_id = any (p_exercise_ids)
  )
  select r.id, r.workout_id, r.exercise_id, r.set_number, r.reps, r.load_value, r.load_unit, r.rir,
         r.started_at, r.set_kind, r.shortfall_reason
  from ranked r
  where r.rk <= v_n
  order by r.exercise_id, r.started_at, r.workout_id, r.set_number, r.id;
end;
$$;
revoke all on function public.exercise_recent_sessions(text[], integer) from public, anon;
grant execute on function public.exercise_recent_sessions(text[], integer) to authenticated;

-- ---------- Ejercicios realizados ----------
create or replace function public.performed_exercise_ids(p_since timestamptz default null)
returns setof text
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  return query
  select distinct h.exercise_id
  from public.set_history h
  where h.started_at >= coalesce(p_since, now() - interval '365 days')
    and h.reps is not null
  order by 1;
end;
$$;
revoke all on function public.performed_exercise_ids(timestamptz) from public, anon;
grant execute on function public.performed_exercise_ids(timestamptz) to authenticated;

-- ---------- Recomendaciones de carga en lote ----------
create or replace function public.store_recommendations(p_rows jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_n integer;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 400 then
    raise exception 'Se esperaba una lista de hasta 400 recomendaciones' using errcode = '22023';
  end if;
  -- El dueño siempre es quien llama (auth.uid()); un user_id enviado por el cliente se ignora. Una fila repetida
  -- (mismo ejercicio y semana) en el mismo lote se reduce a una sola (ON CONFLICT no admite dos veces la misma clave).
  insert into public.load_recommendations
    (user_id, exercise_id, week_start, action, current_value, suggested_value, load_unit, reason, evidence)
  select auth.uid(), x.exercise_id, x.week_start, x.action, x.current_value, x.suggested_value,
         coalesce(x.load_unit, 'kg'), left(x.reason, 600), coalesce(x.evidence, '{}'::jsonb)
  from (
    select distinct on (r.exercise_id, r.week_start) r.*
    from jsonb_to_recordset(p_rows) as r(
      exercise_id text, week_start date, action text, current_value numeric, suggested_value numeric,
      load_unit text, reason text, evidence jsonb
    )
    order by r.exercise_id, r.week_start
  ) x
  on conflict (user_id, exercise_id, week_start) do update
    set action = excluded.action,
        current_value = excluded.current_value,
        suggested_value = excluded.suggested_value,
        load_unit = excluded.load_unit,
        reason = excluded.reason,
        evidence = excluded.evidence
    where public.load_recommendations.status = 'pendiente';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.store_recommendations(jsonb) from public, anon;
grant execute on function public.store_recommendations(jsonb) to authenticated;

-- ---------- Índices en claves foráneas ----------
create index if not exists set_logs_workout_exercise_idx on public.set_logs (workout_id, exercise_id);
create index if not exists routine_exercises_exercise_idx on public.routine_exercises (exercise_id);
create index if not exists exercise_preferences_exercise_idx on public.exercise_preferences (exercise_id);
create index if not exists exercise_ratings_exercise_idx on public.exercise_ratings (exercise_id);

-- ---------- export_my_data: sin claves nulas ----------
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
    'own_exercises', coalesce((select jsonb_agg(to_jsonb(x) - 'owner_id' order by x.created_at, x.id) from public.exercises x where x.owner_id = v_me), '[]'::jsonb)
  ));
end;
$$;
revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

notify pgrst, 'reload schema';
