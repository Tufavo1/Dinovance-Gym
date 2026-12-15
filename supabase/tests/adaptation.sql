-- Pruebas de la migración 022 (motor adaptativo en la base), paso RED, con DATOS SINTÉTICOS.
-- Contrato:
--   * routine_exercises.prescription jsonb nullable (objeto, < 8000 bytes); save_routine / insert_routine_exercise
--     aceptan la clave 'prescription' por ejercicio y la guardan; sin la clave todo sigue igual.
--   * set_logs.set_kind (default 'efectiva') y set_logs.shortfall_reason (nullable) con CHECK;
--     workout_logs.discomfort_score smallint nullable 0..10.
--   * log_workout lee set_kind / shortfall_reason por serie y discomfort_score por sesión (inválido -> 22023);
--     effective_sets cuenta solo 'efectiva','top','backoff' con rir <= 3; tonnage_kg incluye toda serie con carga en kg/lb.
--   * public.adaptation_decisions con RLS (leer/insertar/borrar lo propio; UPDATE solo status y decided_at).
--   * export_my_data() incluye la clave 'adaptation_decisions'.
-- Supuesto a confirmar: Opus indicó "10 DecisionKind", pero analyze.ts define 9 (subir_carga, mantener, bajar_carga,
--   reducir_volumen, ajustar_descanso, cambiar_ejercicio, bloquear_progresion, recuperacion, pedir_info).
--   La prueba verifica esos 9 y rechaza un valor inventado.
-- Todo corre en una transacción que termina en ROLLBACK: no deja nada en la base.
--
-- Uso:  scripts/test-db.sh   (contra una copia desechable de la base local en Docker)
\set VERBOSITY terse
begin;

-- ---------- Personas y ejercicios sintéticos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-4000-a000-0000000000a8', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'ana.adapta@example.test', '{"full_name": "Ana Adapta"}'),
  ('00000000-0000-4000-a000-0000000000b8', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'beto.adapta@example.test', '{"full_name": "Beto Adapta"}');
insert into public.profiles (id, full_name) values
  ('00000000-0000-4000-a000-0000000000a8', 'Ana Adapta'),
  ('00000000-0000-4000-a000-0000000000b8', 'Beto Adapta')
on conflict (id) do update set full_name = excluded.full_name;
insert into public.exercises (id, name, category, level, mechanic, equipment, primary_muscles, secondary_muscles) values
  ('synthetic-adapt-press', 'Synthetic Adapt Press', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{triceps}')
on conflict (id) do nothing;

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
end;
$$;
create function pg_temp.ana() returns void language sql as $$ select pg_temp.login('00000000-0000-4000-a000-0000000000a8') $$;
create function pg_temp.beto() returns void language sql as $$ select pg_temp.login('00000000-0000-4000-a000-0000000000b8') $$;
create function pg_temp.anonimo() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
end;
$$;
-- Ejecuta una sentencia y devuelve 'sin error' o 'sqlstate mensaje'.
create function pg_temp.intenta(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'sin error';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;
-- Entrenamiento mínimo con las series dadas (jsonb array).
create function pg_temp.entreno(p_client uuid, p_sets jsonb, p_extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('client_id', p_client, 'started_at', now() - interval '1 hour', 'finished_at', now(), 'sets', p_sets) || p_extra
$$;
create function pg_temp.serie(p_n int, p_reps int, p_kg numeric, p_rir int, p_extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('exercise_id', 'synthetic-adapt-press', 'set_number', p_n, 'reps', p_reps,
                            'load_value', p_kg, 'load_unit', 'kg', 'rir', p_rir) || p_extra
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;
create temp table ctx (k text primary key, v text);
grant all on ctx to authenticated, anon;

-- ---------- 1. Esquema nuevo (también sirve tras reaplicar la migración: sin columnas huérfanas) ----------
do $$
declare v_missing text;
begin
  select string_agg(c.t || '.' || c.col, ', ') into v_missing
  from (values ('routine_exercises', 'prescription'), ('set_logs', 'set_kind'), ('set_logs', 'shortfall_reason'),
               ('workout_logs', 'discomfort_score')) as c(t, col)
  where not exists (select 1 from information_schema.columns i
                    where i.table_schema = 'public' and i.table_name = c.t and i.column_name = c.col);
  assert v_missing is null, format('1: faltan columnas de la 022: %s', v_missing);
  assert (select column_default from information_schema.columns
          where table_schema = 'public' and table_name = 'set_logs' and column_name = 'set_kind') like '%efectiva%',
    '1: set_kind debe tener default efectiva';
  assert (select is_nullable from information_schema.columns
          where table_schema = 'public' and table_name = 'set_logs' and column_name = 'set_kind') = 'NO',
    '1: set_kind debe ser not null';
  assert to_regclass('public.adaptation_decisions') is not null, '1: falta la tabla adaptation_decisions';
  assert (select relrowsecurity from pg_class where oid = 'public.adaptation_decisions'::regclass),
    '1: adaptation_decisions sin RLS';
end;
$$;

-- ---------- 2. save_routine / insert_routine_exercise con y sin prescription ----------
do $$
declare
  v_id uuid; v_id2 uuid; v_day uuid; v_pres jsonb := '{"role":"compuesto_principal","rule_ids":["P1"],"engine_version":"2.0.0"}';
  v_ex jsonb := '{"exercise_id":"synthetic-adapt-press","sets":3,"reps_min":8,"reps_max":12,"rest_seconds":90}';
  v_p jsonb; v_id3 uuid; v_notes text; v_rmin smallint; v_rmax smallint;
  v_manual jsonb := '{"role":"aislamiento","rir_target":[1,1],"rule_ids":["R-04","R-07","R-08"],"engine_version":"2.0.0","set_plan":[
    {"kind":"efectiva","reps":[8,12],"rir":1,"rest_sec":90,"counts_as_volume":true},
    {"kind":"efectiva","reps":[8,12],"rir":1,"rest_sec":90,"counts_as_volume":true},
    {"kind":"drop","reps":[6,12],"rir":1,"load_pct":0.75,"rest_sec":0,"counts_as_volume":false}]}';
begin
  perform pg_temp.ana();
  v_id := public.save_routine(jsonb_build_object('name', 'Con prescripción', 'goal', 'ganar_musculo', 'days_per_week', 1,
    'place', 'otro_gimnasio', 'days', jsonb_build_array(jsonb_build_object('day_index', 1, 'name', 'Día 1', 'estimated_minutes', 30,
      'exercises', jsonb_build_array(v_ex || jsonb_build_object('prescription', v_pres))))));
  select re.prescription into v_p from public.routine_exercises re join public.routine_days d on d.id = re.day_id where d.routine_id = v_id;
  assert v_p = v_pres, format('2a: save_routine no guardó la prescripción: %s', v_p);

  v_id2 := public.save_routine(jsonb_build_object('name', 'Sin prescripción', 'goal', 'ganar_musculo', 'days_per_week', 1,
    'place', 'otro_gimnasio', 'days', jsonb_build_array(jsonb_build_object('day_index', 1, 'name', 'Día 1', 'estimated_minutes', 30,
      'exercises', jsonb_build_array(v_ex)))));
  assert (select re.prescription from public.routine_exercises re join public.routine_days d on d.id = re.day_id
          where d.routine_id = v_id2) is null, '2b: sin la clave, prescription debe ser null';

  select id into v_day from public.routine_days where routine_id = v_id2;
  perform public.insert_routine_exercise(v_day, 5, v_ex || jsonb_build_object('prescription', v_pres));
  assert (select prescription from public.routine_exercises where day_id = v_day and position = 5) = v_pres,
    '2c: insert_routine_exercise no guardó la prescripción';
  perform public.insert_routine_exercise(v_day, 6, v_ex);
  assert (select prescription from public.routine_exercises where day_id = v_day and position = 6) is null,
    '2d: insert_routine_exercise sin la clave debía guardar null';
  -- 2g: creador manual (Parte B): set_plan con drop set, RIR y notas llegan intactos a la fila.
  v_id3 := public.save_routine(jsonb_build_object('name', 'Manual con drop', 'goal', 'ganar_musculo', 'days_per_week', 1,
    'place', 'otro_gimnasio', 'days', jsonb_build_array(jsonb_build_object('day_index', 1, 'name', 'Día 1', 'estimated_minutes', 30,
      'exercises', jsonb_build_array(v_ex || jsonb_build_object('notes', 'Pausa de 1 s abajo', 'rir_min', 1, 'rir_max', 1,
        'prescription', v_manual))))));
  select re.prescription, re.notes, re.rir_min, re.rir_max into v_p, v_notes, v_rmin, v_rmax
  from public.routine_exercises re join public.routine_days d on d.id = re.day_id where d.routine_id = v_id3;
  assert v_p = v_manual, format('2g: la prescripción con drop set no se guardó intacta: %s', v_p);
  assert jsonb_array_length(v_p -> 'set_plan') = 3 and v_p -> 'set_plan' -> 2 ->> 'kind' = 'drop',
    '2g: el set_plan debe terminar con la serie drop';
  assert v_notes = 'Pausa de 1 s abajo' and v_rmin = 1 and v_rmax = 1, format('2g: notes/rir no guardados (%s, %s, %s)', v_notes, v_rmin, v_rmax);
  insert into ctx values ('a_day', v_day::text);
end;
$$;
reset role;

-- CHECK de prescription (como administrador: los CHECK valen igual para todos).
do $$
declare v_day uuid := (select v::uuid from ctx where k = 'a_day'); v_err text;
begin
  v_err := pg_temp.intenta(format($q$insert into public.routine_exercises (day_id, exercise_id, position, prescription)
    values (%L, 'synthetic-adapt-press', 20, '[1,2]'::jsonb)$q$, v_day));
  assert v_err like '23514%', format('2e: una prescripción que no es objeto debía violar el CHECK; resultado: %s', v_err);
  v_err := pg_temp.intenta(format($q$insert into public.routine_exercises (day_id, exercise_id, position, prescription)
    values (%L, 'synthetic-adapt-press', 21, jsonb_build_object('x', repeat('a', 8100)))$q$, v_day));
  assert v_err like '23514%', format('2f: una prescripción de más de 8000 bytes debía violar el CHECK; resultado: %s', v_err);
  v_err := pg_temp.intenta(format($q$insert into public.routine_exercises (day_id, exercise_id, position, prescription)
    values (%L, 'synthetic-adapt-press', 22, '{"ok": true}'::jsonb)$q$, v_day));
  assert v_err = 'sin error', format('2g: una prescripción válida debía aceptarse; resultado: %s', v_err);
end;
$$;

-- ---------- 3. log_workout con las claves nuevas, effective_sets y tonnage_kg ----------
do $$
declare
  v_c uuid := '00000000-0000-4000-a000-00000000c801'; v_id uuid; v_w public.workout_logs;
begin
  perform pg_temp.ana();
  v_id := public.log_workout(pg_temp.entreno(v_c, jsonb_build_array(
    pg_temp.serie(1, 10, 20, 3, '{"set_kind":"aproximacion"}'),                         -- no cuenta (aproximación)
    pg_temp.serie(2, 8, 50, 2, '{"set_kind":"efectiva"}'),                              -- cuenta
    pg_temp.serie(3, 5, 60, 1, '{"set_kind":"top"}'),                                   -- cuenta
    pg_temp.serie(4, 8, 50, 3, '{"set_kind":"backoff"}'),                               -- cuenta
    pg_temp.serie(5, 8, 50, 4, '{"set_kind":"efectiva","shortfall_reason":"fatiga"}'),  -- RIR 4: no cuenta
    pg_temp.serie(6, 10, 30, 0, '{"set_kind":"drop"}'),                                 -- no cuenta (drop)
    pg_temp.serie(7, 8, 50, null)),                                                     -- sin set_kind ni RIR: efectiva, no cuenta
    '{"discomfort_score": 4}'));
  select * into v_w from public.workout_logs where id = v_id;
  assert v_w.user_id = auth.uid(), '3a: el entrenamiento no es de Ana';
  assert v_w.effective_sets = 3, format('3b: effective_sets debía ser 3 (efectiva/top/backoff con RIR<=3); fue %s', v_w.effective_sets);
  assert v_w.tonnage_kg = 2400, format('3c: tonnage_kg debía incluir TODAS las series con carga (2400); fue %s', v_w.tonnage_kg);
  assert v_w.discomfort_score = 4, '3d: discomfort_score no se guardó';
  assert (select set_kind from public.set_logs where workout_id = v_id and set_number = 1) = 'aproximacion', '3e: set_kind aproximacion';
  assert (select set_kind from public.set_logs where workout_id = v_id and set_number = 3) = 'top', '3e: set_kind top';
  assert (select set_kind from public.set_logs where workout_id = v_id and set_number = 7) = 'efectiva', '3f: sin set_kind debe ser efectiva';
  assert (select shortfall_reason from public.set_logs where workout_id = v_id and set_number = 5) = 'fatiga', '3g: shortfall_reason no se guardó';
  assert (select shortfall_reason from public.set_logs where workout_id = v_id and set_number = 2) is null, '3g: shortfall_reason debía ser null';
  insert into ctx values ('a_workout', v_id::text);

  -- Idempotencia: el mismo client_id devuelve el mismo id y no duplica series.
  assert public.log_workout(pg_temp.entreno(v_c, jsonb_build_array(pg_temp.serie(1, 10, 20, 3)))) = v_id,
    '3h: reenviar el mismo client_id debía devolver el mismo entrenamiento';
  assert (select count(*) from public.set_logs where workout_id = v_id) = 7, '3h: el reenvío duplicó series';
  assert (select count(*) from public.workout_logs where client_id = v_c) = 1, '3h: el reenvío duplicó el entrenamiento';
end;
$$;
reset role;

-- Compatibilidad: sin las claves nuevas funciona como hoy.
do $$
declare v_id uuid; v_w public.workout_logs;
begin
  perform pg_temp.ana();
  v_id := public.log_workout(pg_temp.entreno('00000000-0000-4000-a000-00000000c802', jsonb_build_array(
    pg_temp.serie(1, 10, 40, 2), pg_temp.serie(2, 10, 40, 2))));
  select * into v_w from public.workout_logs where id = v_id;
  assert v_w.effective_sets = 2 and v_w.tonnage_kg = 800, format('3i: compatibilidad rota (%s, %s)', v_w.effective_sets, v_w.tonnage_kg);
  assert v_w.discomfort_score is null, '3i: discomfort_score debía ser null';
  assert (select count(*) from public.set_logs where workout_id = v_id and set_kind = 'efectiva' and shortfall_reason is null) = 2,
    '3i: las series sin claves nuevas debían quedar efectivas y sin shortfall';
end;
$$;
reset role;

-- Valores inválidos: 22023 y no queda nada guardado.
do $$
declare v_err text; v_case record; i int := 0;
begin
  perform pg_temp.ana();
  for v_case in select * from (values
    ('set_kind inválido', '{"set_kind":"calentamiento"}'::jsonb, '{}'::jsonb),
    ('shortfall_reason inválido', '{"shortfall_reason":"aburrimiento"}'::jsonb, '{}'::jsonb),
    ('discomfort_score 11', '{}'::jsonb, '{"discomfort_score": 11}'::jsonb),
    ('discomfort_score -1', '{}'::jsonb, '{"discomfort_score": -1}'::jsonb)
  ) as x(what, serie_extra, extra) loop
    i := i + 1;
    v_err := pg_temp.intenta(format('select public.log_workout(%L::jsonb)',
      pg_temp.entreno(('00000000-0000-4000-a000-00000000c8f' || i)::uuid,
                      jsonb_build_array(pg_temp.serie(1, 8, 50, 2, v_case.serie_extra)), v_case.extra)::text));
    assert v_err like '22023%', format('3j: %s debía dar 22023; resultado: %s', v_case.what, v_err);
    assert not exists (select 1 from public.workout_logs where client_id = ('00000000-0000-4000-a000-00000000c8f' || i)::uuid),
      format('3j: %s dejó un entrenamiento a medias', v_case.what);
  end loop;
end;
$$;
reset role;

-- CHECK a nivel de tabla (administrador): cada columna nueva acepta lo válido y rechaza lo inválido.
do $$
declare v_w uuid := (select v::uuid from ctx where k = 'a_workout'); v_err text; k text; n int := 7;
begin
  foreach k in array array['aproximacion', 'efectiva', 'top', 'backoff', 'drop'] loop
    n := n + 1;
    v_err := pg_temp.intenta(format($q$insert into public.set_logs (workout_id, exercise_id, set_number, reps, set_kind)
      values (%L, 'synthetic-adapt-press', %s, 1, %L)$q$, v_w, n, k));
    assert v_err = 'sin error', format('4a: set_kind %s debía aceptarse; resultado: %s', k, v_err);
  end loop;
  v_err := pg_temp.intenta(format($q$insert into public.set_logs (workout_id, exercise_id, set_number, reps, set_kind)
    values (%L, 'synthetic-adapt-press', 1, 1, 'otra')$q$, v_w));
  assert v_err like '23514%', format('4b: set_kind inválido debía violar el CHECK; resultado: %s', v_err);
  v_err := pg_temp.intenta(format($q$insert into public.set_logs (workout_id, exercise_id, set_number, reps, set_kind)
    values (%L, 'synthetic-adapt-press', 1, 1, null)$q$, v_w));
  assert v_err like '23502%', format('4c: set_kind null debía violar NOT NULL; resultado: %s', v_err);
  foreach k in array array['fuerza', 'fatiga', 'tecnica', 'dolor', 'descanso', 'tiempo'] loop
    n := n + 1;
    v_err := pg_temp.intenta(format($q$insert into public.set_logs (workout_id, exercise_id, set_number, reps, shortfall_reason)
      values (%L, 'synthetic-adapt-press', %s, 1, %L)$q$, v_w, n, k));
    assert v_err = 'sin error', format('4d: shortfall_reason %s debía aceptarse; resultado: %s', k, v_err);
  end loop;
  v_err := pg_temp.intenta(format($q$insert into public.set_logs (workout_id, exercise_id, set_number, reps, shortfall_reason)
    values (%L, 'synthetic-adapt-press', 1, 1, 'otro')$q$, v_w));
  assert v_err like '23514%', format('4e: shortfall_reason inválido debía violar el CHECK; resultado: %s', v_err);
  foreach k in array array['0', '10'] loop
    v_err := pg_temp.intenta(format('update public.workout_logs set discomfort_score = %s where id = %L', k, v_w));
    assert v_err = 'sin error', format('4f: discomfort_score %s debía aceptarse; resultado: %s', k, v_err);
  end loop;
  foreach k in array array['11', '-1'] loop
    v_err := pg_temp.intenta(format('update public.workout_logs set discomfort_score = %s where id = %L', k, v_w));
    assert v_err like '23514%', format('4g: discomfort_score %s debía violar el CHECK; resultado: %s', k, v_err);
  end loop;
end;
$$;

-- ---------- 5. adaptation_decisions: CHECKs ----------
-- Sentencia INSERT de una decisión válida de p_user; p_o sustituye columnas (texto; los jsonb se castean).
create function pg_temp.dec(p_user uuid, p_kind text default 'subir_carga', p_o jsonb default '{}') returns text language sql as $$
  select format($q$insert into public.adaptation_decisions
    (user_id, exercise_id, workout_id, kind, rule, scope, data_used, previous, change, justification, engine_version, status)
    values (%L, 'synthetic-adapt-press', %L, %L, %L, %L, %L::jsonb, %L::jsonb, %L::jsonb, %L, %L, %L)$q$,
    p_user, (select v from ctx where k = 'a_workout')::uuid, p_kind,
    coalesce(p_o ->> 'rule', 'A2'), coalesce(p_o ->> 'scope', 'proxima'),
    coalesce(p_o ->> 'data_used', '{"a":1}'), coalesce(p_o ->> 'previous', '{"load":30}'), coalesce(p_o ->> 'change', '{"load":32.5}'),
    coalesce(p_o ->> 'justification', 'Subió la carga tras dos sesiones perfectas.'),
    coalesce(p_o ->> 'engine_version', '2.0.0'), coalesce(p_o ->> 'status', 'propuesta'))
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;

do $$
declare
  a constant uuid := '00000000-0000-4000-a000-0000000000a8'; v_err text; k text; v_row public.adaptation_decisions; v_i int;
begin
  foreach k in array array['subir_carga', 'mantener', 'bajar_carga', 'reducir_volumen', 'ajustar_descanso',
                           'cambiar_ejercicio', 'bloquear_progresion', 'recuperacion', 'pedir_info'] loop
    v_err := pg_temp.intenta(pg_temp.dec(a, k));
    assert v_err = 'sin error', format('5a: kind %s debía aceptarse; resultado: %s', k, v_err);
  end loop;
  v_err := pg_temp.intenta(pg_temp.dec(a, 'inventada'));
  assert v_err like '23514%', format('5b: kind inválido debía violar el CHECK; resultado: %s', v_err);

  select * into v_row from public.adaptation_decisions where kind = 'subir_carga' limit 1;
  assert v_row.status = 'propuesta', '5c: status por defecto debía ser propuesta';
  assert v_row.created_at is not null and v_row.decided_at is null, '5c: created_at/decided_at inesperados';
  assert v_row.id is not null, '5c: sin id por defecto';

  foreach k in array array['propuesta', 'aplicada', 'rechazada', 'obsoleta'] loop
    assert pg_temp.intenta(pg_temp.dec(a, 'mantener', jsonb_build_object('status', k, 'rule', 'S_' || left(k, 4)))) = 'sin error', format('5d: status %s debía aceptarse', k);
  end loop;
  assert pg_temp.intenta(pg_temp.dec(a, 'mantener', jsonb_build_object('status', 'perdida'))) like '23514%', '5d: status inválido debía violar el CHECK';
  assert pg_temp.intenta(pg_temp.dec(a, 'mantener', jsonb_build_object('scope', 'global'))) like '23514%', '5e: scope inválido debía violar el CHECK';
  assert pg_temp.intenta(pg_temp.dec(a, 'mantener', jsonb_build_object('rule', 'ABCDEFGHIJK'))) like '23514%', '5f: rule de más de 10 caracteres';
  assert pg_temp.intenta(pg_temp.dec(a, 'mantener', jsonb_build_object('justification', ''))) like '23514%', '5g: justification vacía';
  assert pg_temp.intenta(pg_temp.dec(a, 'mantener', jsonb_build_object('justification', repeat('x', 601)))) like '23514%', '5g: justification > 600';
  assert pg_temp.intenta(pg_temp.dec(a, 'mantener', jsonb_build_object('engine_version', repeat('1', 21)))) like '23514%', '5h: engine_version > 20';
  assert pg_temp.intenta(pg_temp.dec(a, 'mantener', jsonb_build_object('data_used', '[1]'))) like '23514%', '5i: data_used que no es objeto';
  assert pg_temp.intenta(pg_temp.dec(a, 'mantener', jsonb_build_object('previous', jsonb_build_object('x', repeat('a', 8100))::text))) like '23514%',
    '5i: previous de más de 8000 bytes';
  assert pg_temp.intenta(pg_temp.dec(a, 'mantener', jsonb_build_object('change', jsonb_build_object('x', repeat('a', 8100))::text))) like '23514%',
    '5i: change de más de 8000 bytes';
  -- Índice único parcial (workout_id, exercise_id, rule, kind) donde workout_id no es null.
  v_err := pg_temp.intenta(pg_temp.dec(a, 'subir_carga'));
  assert v_err like '23505%', format('5m: repetir la misma decisión del mismo entrenamiento debía dar 23505; resultado: %s', v_err);
  assert pg_temp.intenta(pg_temp.dec(a, 'subir_carga', jsonb_build_object('rule', 'A9'))) = 'sin error',
    '5m: otra regla del mismo entrenamiento debía aceptarse';
  for v_i in 1..2 loop
    v_err := pg_temp.intenta(format($q$insert into public.adaptation_decisions (user_id, exercise_id, kind, rule, scope, data_used, previous, change, justification, engine_version)
      values (%L, 'synthetic-adapt-press', 'mantener', 'A0', 'proxima', '{"a":1}', '{"a":1}', '{"a":1}', 'sin workout', '2.0.0')$q$, a));
    assert v_err = 'sin error', format('5n: sin workout_id el índice no aplica (intento %s); resultado: %s', v_i, v_err);
  end loop;
  -- FK a ejercicios y borrado en cascada con el entrenamiento.
  assert pg_temp.intenta(replace(pg_temp.dec(a), 'synthetic-adapt-press', 'no-existe')) like '23503%', '5j: exercise_id sin FK';
  -- workout_id nullable
  assert pg_temp.intenta(format($q$insert into public.adaptation_decisions (user_id, exercise_id, kind, rule, scope, data_used, previous, change, justification, engine_version)
    values (%L, 'synthetic-adapt-press', 'mantener', 'A0', 'proxima', '{"a":1}', '{"a":1}', '{"a":1}', 'ok', '2.0.0')$q$, a)) = 'sin error',
    '5k: workout_id debía poder ser null';
  assert exists (select 1 from pg_indexes where tablename = 'adaptation_decisions'
                 and indexdef ~* 'user_id.*exercise_id.*created_at'), '5l: falta el índice (user_id, exercise_id, created_at desc)';
end;
$$;

-- ---------- 6. adaptation_decisions: RLS, UPDATE por columna, aislamiento y anon ----------
do $$
declare
  a constant uuid := '00000000-0000-4000-a000-0000000000a8'; b constant uuid := '00000000-0000-4000-a000-0000000000b8';
  v_a uuid; v_b uuid; v_err text; n int;
begin
  reset role;
  select id into v_a from public.adaptation_decisions where user_id = a and kind = 'subir_carga' limit 1;

  -- Ana inserta lo suyo por la API (user_id por defecto = auth.uid()) y lo lee.
  perform pg_temp.ana();
  insert into public.adaptation_decisions (exercise_id, kind, rule, scope, data_used, previous, change, justification, engine_version)
    values ('synthetic-adapt-press', 'bajar_carga', 'A3', 'proxima', '{"a":1}', '{"a":1}', '{"a":1}', 'Propia de Ana.', '2.0.0');
  assert (select count(*) from public.adaptation_decisions where id = v_a) = 1, '6a: Ana no lee su decisión';
  assert (select user_id from public.adaptation_decisions where justification = 'Propia de Ana.') = a, '6a: user_id por defecto distinto de auth.uid()';

  -- UPDATE permitido solo en status y decided_at.
  update public.adaptation_decisions set status = 'aplicada', decided_at = now() where id = v_a;
  assert (select status from public.adaptation_decisions where id = v_a) = 'aplicada', '6b: Ana no pudo cambiar el status de su decisión';
  v_err := pg_temp.intenta(format($q$update public.adaptation_decisions set justification = 'reescrita' where id = %L$q$, v_a));
  assert v_err like '42501%', format('6c: Ana pudo reescribir justification; resultado: %s', v_err);
  v_err := pg_temp.intenta(format($q$update public.adaptation_decisions set kind = 'mantener' where id = %L$q$, v_a));
  assert v_err like '42501%', format('6c: Ana pudo cambiar kind; resultado: %s', v_err);
  v_err := pg_temp.intenta(format($q$update public.adaptation_decisions set user_id = %L where id = %L$q$, b, v_a));
  assert v_err like '42501%', format('6c: Ana pudo reasignar user_id; resultado: %s', v_err);
  -- Ana no inserta a nombre de Beto.
  v_err := pg_temp.intenta(pg_temp.dec(b));
  assert v_err like '42501%', format('6d: Ana insertó a nombre de Beto; resultado: %s', v_err);

  -- Beto: no ve, no modifica, no borra lo de Ana; sí inserta y ve lo suyo.
  perform pg_temp.beto();
  select count(*) into n from public.adaptation_decisions;
  assert n = 0, format('6e: Beto ve %s decisiones de Ana', n);
  update public.adaptation_decisions set status = 'rechazada';
  get diagnostics n = row_count;
  assert n = 0, format('6f: Beto actualizó %s decisiones ajenas', n);
  delete from public.adaptation_decisions;
  get diagnostics n = row_count;
  assert n = 0, format('6g: Beto borró %s decisiones ajenas', n);
  v_err := pg_temp.intenta(pg_temp.dec(a));
  assert v_err like '42501%', format('6h: Beto insertó a nombre de Ana; resultado: %s', v_err);
  insert into public.adaptation_decisions (exercise_id, kind, rule, scope, data_used, previous, change, justification, engine_version)
    values ('synthetic-adapt-press', 'mantener', 'A0', 'proxima', '{"a":1}', '{"a":1}', '{"a":1}', 'Propia de Beto.', '2.0.0')
    returning id into v_b;
  assert (select count(*) from public.adaptation_decisions) = 1, '6i: Beto debía ver solo la suya';

  -- Ana tampoco ve lo de Beto y puede borrar lo suyo.
  perform pg_temp.ana();
  assert not exists (select 1 from public.adaptation_decisions where id = v_b), '6j: Ana ve una decisión de Beto';
  delete from public.adaptation_decisions where justification = 'Propia de Ana.';
  get diagnostics n = row_count;
  assert n = 1, '6k: Ana debía poder borrar la suya';
  reset role;
  assert exists (select 1 from public.adaptation_decisions where id = v_b), '6l: la decisión de Beto cambió por acciones de Ana';
  assert (select count(*) from public.adaptation_decisions where user_id = a and id = v_a and status = 'aplicada') = 1, '6l: la decisión de Ana cambió indebidamente';

  -- anon: sin acceso de ningún tipo.
  perform pg_temp.anonimo();
  assert pg_temp.intenta('select count(*) from public.adaptation_decisions') like '42501%', '6m: anon pudo leer adaptation_decisions';
  assert pg_temp.intenta(pg_temp.dec(a)) like '42501%', '6m: anon pudo insertar';
  assert pg_temp.intenta('update public.adaptation_decisions set status = ''aplicada''') like '42501%', '6m: anon pudo actualizar';
  assert pg_temp.intenta('delete from public.adaptation_decisions') like '42501%', '6m: anon pudo borrar';
  reset role;

  -- Borrado en cascada con el entrenamiento.
  delete from public.workout_logs where id = (select v::uuid from ctx where k = 'a_workout');
  assert not exists (select 1 from public.adaptation_decisions where user_id = a and workout_id is not null),
    '6n: las decisiones ligadas al entrenamiento debían borrarse en cascada';
end;
$$;
reset role;

-- ---------- 7. export_my_data incluye las decisiones del usuario (y solo las suyas) ----------
do $$
declare v_exp jsonb;
begin
  perform pg_temp.beto();
  v_exp := public.export_my_data();
  assert v_exp ? 'adaptation_decisions', '7a: la exportación no trae adaptation_decisions';
  assert jsonb_typeof(v_exp -> 'adaptation_decisions') = 'array' and jsonb_array_length(v_exp -> 'adaptation_decisions') = 1,
    format('7b: Beto debía exportar exactamente su decisión; trae %s', v_exp -> 'adaptation_decisions');
  assert v_exp::text like '%Propia de Beto.%', '7b: falta el contenido de la decisión de Beto';
  assert v_exp::text not like '%Subió la carga tras dos sesiones%' and v_exp::text not like '%Propia de Ana.%',
    '7c: la exportación de Beto incluye decisiones de Ana';
  perform pg_temp.ana();
  v_exp := public.export_my_data();
  assert v_exp ? 'adaptation_decisions' and v_exp::text not like '%Propia de Beto.%',
    '7d: la exportación de Ana incluye decisiones de Beto o carece de la clave';
end;
$$;
reset role;

select 'OK: pruebas del motor adaptativo en la base (022) superadas' as resultado;
rollback;
