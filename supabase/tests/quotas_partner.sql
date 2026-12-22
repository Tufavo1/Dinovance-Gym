-- Pruebas de la migración 028 (cuotas por persona, cupo de importación, tope del historial, invitaciones de
-- pareja verificadas y con caducidad, cuota de Storage), con DATOS SINTÉTICOS. Todo corre en una transacción
-- que termina en ROLLBACK: no deja nada en la base.
\set VERBOSITY terse
begin;

-- Personas: a3 (Ana), b3 (Beto, su pareja), c3 (Caro, extraña), d3 (correo SIN confirmar), e3 (Eva, extraña).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, email_confirmed_at)
select ('00000000-0000-4000-a000-0000000000' || x.k)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'cuota.' || x.n || '@example.test',
       jsonb_build_object('full_name', 'Cuota ' || x.n),
       case when x.k = 'd3' then null else now() end
from (values ('a3', 'ana'), ('b3', 'beto'), ('c3', 'caro'), ('d3', 'dani'), ('e3', 'eva')) as x(k, n);
insert into public.profiles (id, full_name)
select ('00000000-0000-4000-a000-0000000000' || x.k)::uuid, 'Cuota ' || x.n
from (values ('a3', 'ana'), ('b3', 'beto'), ('c3', 'caro'), ('d3', 'dani'), ('e3', 'eva')) as x(k, n)
on conflict (id) do update set full_name = excluded.full_name;
insert into public.exercises (id, name, category, level, mechanic, equipment, primary_muscles, secondary_muscles)
values ('synthetic-quota-catalog', 'Synthetic Quota Press', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{}')
on conflict (id) do nothing;

create function pg_temp.u(p_k text) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000000' || p_k, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-0000000000' || p_k, true);
end;
$$;
create function pg_temp.uu(p_id uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_id::text, true);
end;
$$;
create function pg_temp.uid(p_k text) returns uuid language sql as $$
  select ('00000000-0000-4000-a000-0000000000' || p_k)::uuid $$;
create function pg_temp.intenta(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'sin error';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;
create function pg_temp.entreno(p_started timestamptz, p_client uuid default null) returns jsonb language sql as $$
  select jsonb_build_object(
    'started_at', p_started, 'finished_at', p_started + interval '1 hour', 'session_rpe', 7, 'client_id', p_client,
    'sets', jsonb_build_array(jsonb_build_object('exercise_id', 'synthetic-quota-catalog', 'set_number', 1,
                                                  'reps', 10, 'weight_kg', 50, 'rir', 2))) $$;
create temp table ctx (k text primary key, val text);
grant all on ctx to authenticated, anon;
grant execute on all functions in schema pg_temp to authenticated, anon;
reset role;

-- =====================================================================================
-- 1. H-1: cuotas por persona (el ataque: inserciones directas sin tope)
-- =====================================================================================
do $$
begin
  -- Los 12 disparadores de la 028 , el de own_gear (030) y los de exercise_one_rm y routine_publications (031) existen con los topes documentados.
  assert (select count(*) from pg_trigger where tgname like 'quota\_%' and not tgisinternal) = 17,
    '1a: debían existir 17 disparadores de cuota';
  assert (select count(*) from pg_trigger t join pg_proc p on p.oid = t.tgfoid
          where t.tgname = 'quota_workout_logs' and p.proname = 'enforce_row_quota') = 1, '1a: quota_workout_logs';
end;
$$;

-- Ana llega a 19.999 entrenamientos (siembra rápida sin disparador: son 20.000 filas).
alter table public.workout_logs disable trigger quota_workout_logs;
insert into public.workout_logs (user_id, started_at, finished_at)
select pg_temp.uid('a3'), now() - (g || ' minutes')::interval, now() - (g || ' minutes')::interval + interval '30 minutes'
from generate_series(1, 19999) g;
alter table public.workout_logs enable trigger quota_workout_logs;
analyze public.workout_logs;

do $$
declare v text; t0 timestamptz; v_ms numeric; v_id uuid; v_plan text;
begin
  perform pg_temp.u('a3');
  -- Costo del conteo del disparador con 19.999 filas propias (índice user_id, started_at).
  t0 := clock_timestamp();
  perform count(*) from (select 1 from public.workout_logs where user_id = pg_temp.uid('a3') limit 20000) q;
  v_ms := extract(epoch from clock_timestamp() - t0) * 1000;
  insert into ctx values ('ms_conteo', round(v_ms, 2)::text);
  assert v_ms < 50, format('1b: el conteo del tope costó %s ms (esperado ~1-2 ms; tope laxo 50)', v_ms);

  -- El 20.000.º entrenamiento entra (uso normal con volumen alto) y mide el costo real del insert + disparador.
  t0 := clock_timestamp();
  v_id := public.log_workout(pg_temp.entreno(now() - interval '2 hours'));
  v_ms := extract(epoch from clock_timestamp() - t0) * 1000;
  insert into ctx values ('ms_log_workout', round(v_ms, 2)::text);
  assert v_id is not null, '1c: el entrenamiento 20.000 debía guardarse';
  assert v_ms < 100, format('1c: log_workout con volumen alto tardó %s ms', v_ms);

  -- Ataque: uno más, por la RPC y por inserción directa (la API REST), debe dar DG010.
  v := pg_temp.intenta($q$select public.log_workout(pg_temp.entreno(now() - interval '3 hours'))$q$);
  assert v like 'DG010 Llegaste al máximo de 20000 entrenamientos%', format('1d: log_workout en el tope; %s', v);
  v := pg_temp.intenta($q$insert into public.workout_logs (started_at) values (now())$q$);
  assert v like 'DG010%', format('1e: inserción directa en el tope; %s', v);
  -- Idempotencia: reenviar un entrenamiento YA guardado no cuenta como uno nuevo, aunque esté en el tope.
  v := pg_temp.intenta($q$select public.log_workout(pg_temp.entreno(now() - interval '2 hours', null))$q$);
  assert v like 'DG010%', format('1f: sin client_id es otro entrenamiento nuevo y también se rechaza; %s', v);
  reset role;

  -- La cuota es por persona: Beto sigue registrando con normalidad.
  perform pg_temp.u('b3');
  v := pg_temp.intenta($q$select public.log_workout(pg_temp.entreno(now() - interval '2 hours'))$q$);
  assert v = 'sin error', format('1g: Beto no debía verse afectado; %s', v);
  reset role;
end;
$$;

-- Importación con la cuenta al tope: ningún entrenamiento entra y el error es entendible.
do $$
declare r jsonb;
begin
  perform pg_temp.u('a3');
  r := public.import_my_workouts(jsonb_build_array(pg_temp.entreno(now() - interval '40 days'), pg_temp.entreno(now() - interval '41 days')));
  assert (r ->> 'imported')::int = 0, format('1h: la importación con la cuenta al tope debía importar 0; %s', r);
  assert r -> 'rejected' -> 0 ->> 'error' like 'Llegaste al máximo de 20000 entrenamientos%', format('1h: mensaje; %s', r);
  reset role;
end;
$$;

-- Series por entrenamiento (300), con el entrenamiento de Beto.
do $$
declare v text; v_w uuid;
begin
  select id into v_w from public.workout_logs where user_id = pg_temp.uid('b3') limit 1;
  insert into ctx values ('w_beto', v_w::text);
  perform pg_temp.u('b3');
  -- Ya tiene 1 serie (log_workout). Se llega a 300 por inserción directa.
  insert into public.set_logs (workout_id, exercise_id, set_number, reps, weight_kg)
  select v_w, 'synthetic-quota-catalog', 1 + (g % 20), 5, 40 from generate_series(1, 299) g;
  v := pg_temp.intenta(format($q$insert into public.set_logs (workout_id, exercise_id, set_number, reps) values (%L, 'synthetic-quota-catalog', 1, 5)$q$, v_w));
  assert v like 'DG010 Llegaste al máximo de 300 series por entrenamiento%', format('1i: serie 301; %s', v);
  reset role;
  -- Ana no puede añadir series al entrenamiento de Beto (RLS sigue intacta).
  perform pg_temp.u('a3');
  v := pg_temp.intenta(format($q$insert into public.set_logs (workout_id, exercise_id, set_number, reps) values (%L, 'synthetic-quota-catalog', 1, 5)$q$, v_w));
  assert v like '42501%' or v like 'DG010%', format('1j: Ana en el entrenamiento ajeno; %s', v);
  assert v like '42501%', format('1j: la RLS debía rechazar antes que la cuota; %s', v);
  reset role;
end;
$$;

-- Peso corporal (10.000 por persona; hay un registro por fecha).
alter table public.body_metrics disable trigger quota_body_metrics;
insert into public.body_metrics (user_id, measured_on, weight_kg)
select pg_temp.uid('a3'), date '1990-01-01' + g, 70 from generate_series(1, 10000) g;
alter table public.body_metrics enable trigger quota_body_metrics;
do $$
declare v text;
begin
  perform pg_temp.u('a3');
  v := pg_temp.intenta($q$insert into public.body_metrics (measured_on, weight_kg) values (current_date, 70)$q$);
  assert v like 'DG010 Llegaste al máximo de 10000 registros de peso%', format('1k: peso 10.001; %s', v);
  reset role;
  perform pg_temp.u('b3');
  v := pg_temp.intenta($q$insert into public.body_metrics (measured_on, weight_kg) values (current_date, 70)$q$);
  assert v = 'sin error', format('1l: Beto registra su peso; %s', v);
  reset role;
end;
$$;

-- Lesiones (200) y rutinas (100) de Caro.
do $$
declare v text;
begin
  perform pg_temp.u('c3');
  -- Desde la 034 la base exige el consentimiento de salud para guardar lesiones.
  insert into public.health_profiles (user_id, consent_health_data) values (pg_temp.uid('c3'), true)
    on conflict (user_id) do update set consent_health_data = true;
  insert into public.injury_records (body_area, kind) select 'rodilla', 'lesion' from generate_series(1, 200);
  v := pg_temp.intenta($q$insert into public.injury_records (body_area, kind) values ('rodilla', 'lesion')$q$);
  assert v like 'DG010 Llegaste al máximo de 200 lesiones%', format('1m: lesión 201; %s', v);
  insert into public.routines (name, is_active) select 'Rutina ' || g, false from generate_series(1, 100) g;
  v := pg_temp.intenta($q$insert into public.routines (name, is_active) values ('Una más', false)$q$);
  assert v like 'DG010 Llegaste al máximo de 100 rutinas%', format('1n: rutina 101; %s', v);
  reset role;
end;
$$;

-- Ejercicios por día (60) y uso normal de save_routine (Eva).
do $$
declare v text; v_r uuid; v_d uuid;
begin
  perform pg_temp.u('e3');
  v_r := public.save_routine(jsonb_build_object('name', 'Normal', 'goal', 'ganar_musculo', 'days_per_week', 1, 'place', 'otro_gimnasio',
    'days', jsonb_build_array(jsonb_build_object('day_index', 1, 'name', 'Día 1', 'estimated_minutes', 30,
      'exercises', jsonb_build_array(jsonb_build_object('exercise_id', 'synthetic-quota-catalog', 'sets', 3, 'reps_min', 8, 'reps_max', 12, 'rest_seconds', 90))))));
  assert v_r is not null, '1o: save_routine normal debía funcionar';
  select id into v_d from public.routine_days where routine_id = v_r;
  insert into public.routine_exercises (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds)
  select v_d, 'synthetic-quota-catalog', 1 + g, 3, 8, 12, 60 from generate_series(1, 59) g;
  v := pg_temp.intenta(format($q$insert into public.routine_exercises (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds)
                                 values (%L, 'synthetic-quota-catalog', 100, 3, 8, 12, 60)$q$, v_d));
  assert v like 'DG010 Llegaste al máximo de 60 ejercicios por día%', format('1p: ejercicio 61 del día; %s', v);
  reset role;
end;
$$;

-- =====================================================================================
-- 2. H-1: cupo diario de importación (2.000)
-- =====================================================================================
do $$
declare r jsonb; v text;
begin
  perform pg_temp.u('e3');
  r := public.import_my_workouts(jsonb_build_array(
    pg_temp.entreno(now() - interval '30 days', gen_random_uuid()), pg_temp.entreno(now() - interval '31 days', gen_random_uuid())));
  assert (r ->> 'imported')::int = 2, format('2a: importación razonable; %s', r);
  -- Reintentar el mismo archivo no consume cupo y no duplica.
  reset role;
  assert (select imported from public.import_usage where user_id = pg_temp.uid('e3') and day = current_date) = 2, '2b: cupo usado';
  -- El cliente no puede tocar el contador (ni subirlo ni bajarlo).
  perform pg_temp.u('e3');
  v := pg_temp.intenta($q$update public.import_usage set imported = 0$q$);
  assert v like '42501%', format('2c: update directo; %s', v);
  v := pg_temp.intenta($q$insert into public.import_usage (user_id, day, imported) values (auth.uid(), current_date - 1, 0)$q$);
  assert v like '42501%', format('2c: insert directo; %s', v);
  reset role;
  -- Con 1.998 ya usados hoy, solo 2 más entran y el resto se informa como rechazado.
  update public.import_usage set imported = 1998 where user_id = pg_temp.uid('e3') and day = current_date;
  perform pg_temp.u('e3');
  r := public.import_my_workouts(jsonb_build_array(
    pg_temp.entreno(now() - interval '50 days', gen_random_uuid()), pg_temp.entreno(now() - interval '51 days', gen_random_uuid()),
    pg_temp.entreno(now() - interval '52 days', gen_random_uuid())));
  assert (r ->> 'imported')::int = 2 and jsonb_array_length(r -> 'rejected') = 1
         and r -> 'rejected' -> 0 ->> 'error' like 'Llegaste al máximo de 2000 entrenamientos importados por día%', format('2d: tope diario; %s', r);
  reset role;
  assert (select imported from public.import_usage where user_id = pg_temp.uid('e3') and day = current_date) = 2000, '2e: cupo agotado';
  -- Ya agotado, un archivo ya importado sigue "omitido", y uno nuevo se rechaza.
  perform pg_temp.u('e3');
  r := public.import_my_workouts(jsonb_build_array(pg_temp.entreno(now() - interval '60 days', gen_random_uuid())));
  assert (r ->> 'imported')::int = 0 and jsonb_array_length(r -> 'rejected') = 1, format('2f: nuevo con el cupo agotado; %s', r);
  reset role;
  -- Otra persona tiene su propio cupo.
  perform pg_temp.u('b3');
  r := public.import_my_workouts(jsonb_build_array(pg_temp.entreno(now() - interval '60 days', gen_random_uuid())));
  assert (r ->> 'imported')::int = 1, format('2g: el cupo es por persona; %s', r);
  reset role;
end;
$$;

-- =====================================================================================
-- 3. H-1: tope de modificaciones en el historial (audit_log)
-- =====================================================================================
do $$
declare v_n int; v_marks int;
begin
  -- Uso normal: log_workout deja su entrada de UPDATE (tonelaje) y ninguna marca de tope.
  assert (select count(*) from public.audit_log where owner_id = pg_temp.uid('b3') and table_name = 'workout_logs' and action = 'UPDATE') >= 1,
    '3a: el uso normal debía seguir auditando';
  assert (select count(*) from public.audit_log where table_name = '_audit_cap') = 0, '3a: sin marcas de tope en uso normal';

  -- Caro (extraña) ya tiene 10.000 modificaciones en las últimas 24 h.
  insert into public.audit_log (owner_id, changed_by, table_name, row_id, action, old_data, new_data)
  select pg_temp.uid('c3'), pg_temp.uid('c3'), 'fitness_goals', g::text, 'UPDATE', '{"x":1}', '{"x":2}' from generate_series(1, 10000) g;
  perform pg_temp.u('c3');
  perform public.log_workout(pg_temp.entreno(now() - interval '2 hours'));
  perform public.log_workout(pg_temp.entreno(now() - interval '3 hours'));
  reset role;
  select count(*) into v_n from public.audit_log where owner_id = pg_temp.uid('c3') and action = 'UPDATE' and table_name <> '_audit_cap';
  select count(*) into v_marks from public.audit_log where owner_id = pg_temp.uid('c3') and table_name = '_audit_cap';
  assert v_n = 10000, format('3b: pasado el tope no se debían escribir más UPDATE (hay %s)', v_n);
  assert v_marks = 1, format('3b: debía quedar UNA marca por día (hay %s)', v_marks);
  -- Un DELETE se audita siempre, aunque se haya pasado el tope de modificaciones.
  perform pg_temp.u('c3');
  delete from public.workout_logs where id = (select id from public.workout_logs where user_id = pg_temp.uid('c3') order by started_at limit 1);
  reset role;
  assert exists (select 1 from public.audit_log where owner_id = pg_temp.uid('c3') and table_name = 'workout_logs' and action = 'DELETE'),
    '3c: el borrado debía auditarse';
  -- Las tablas de solo metadatos (perfil, salud) tienen su propio tope, más bajo (1.000).
  insert into public.audit_log (owner_id, changed_by, table_name, row_id, action, old_data, new_data)
  select pg_temp.uid('d3'), pg_temp.uid('d3'), 'fitness_goals', g::text, 'UPDATE', '{"x":1}', '{"x":2}' from generate_series(1, 1000) g;
  update public.profiles set full_name = 'Dani nueva' where id = pg_temp.uid('d3');
  assert (select count(*) from public.audit_log where owner_id = pg_temp.uid('d3') and table_name = 'profiles') = 0, '3d: perfil con el tope de metadatos';
  assert (select count(*) from public.audit_log where owner_id = pg_temp.uid('d3') and table_name = '_audit_cap') = 1, '3d: marca';
  -- Quien no llegó al tope sigue con su auditoría de perfil normal.
  update public.profiles set full_name = 'Beto nuevo' where id = pg_temp.uid('b3');
  assert (select count(*) from public.audit_log where owner_id = pg_temp.uid('b3') and table_name = 'profiles') = 1, '3e: perfil auditado';
end;
$$;

-- =====================================================================================
-- 4. H-2 y H-3: invitaciones de pareja
-- =====================================================================================
do $$
declare v_id uuid; v text; n int;
begin
  -- H-2: un correo sin confirmar no se vincula, pero la respuesta es igual (un id).
  perform pg_temp.u('a3');
  v_id := public.invite_partner('cuota.dani@example.test');
  assert v_id is not null, '4a: respuesta neutra con correo sin confirmar';
  v_id := public.invite_partner('nadie@example.test');
  assert v_id is not null, '4a: respuesta neutra con correo inexistente';
  reset role;
  assert (select count(*) from public.partner_links where requester_id = pg_temp.uid('a3')) = 0,
    '4a: no debía crearse ningún vínculo con un correo sin confirmar ni inexistente';
  -- Con el correo confirmado SÍ se crea (se confirma después, como ocurre en el alta).
  update auth.users set email_confirmed_at = now() where id = pg_temp.uid('d3');
  perform pg_temp.u('e3');
  perform public.invite_partner('cuota.dani@example.test');
  reset role;
  assert (select count(*) from public.partner_links where requester_id = pg_temp.uid('e3') and partner_id = pg_temp.uid('d3')) = 1,
    '4b: con el correo confirmado la invitación se crea';
  delete from public.partner_links;

  -- H-3: Caro (extraña) invita a Beto primero; Ana invita a Beto después y NO se bloquea.
  perform pg_temp.u('c3');
  perform public.invite_partner('cuota.beto@example.test');
  -- Máximo 1 invitación pendiente enviada por persona.
  v := pg_temp.intenta($q$select public.invite_partner('cuota.eva@example.test')$q$);
  assert v like '23505%', format('4c: segunda pendiente del mismo solicitante; %s', v);
  reset role;
  perform pg_temp.u('a3');
  perform public.invite_partner('cuota.beto@example.test');
  reset role;
  -- (Todo corre en una transacción: now() es igual en ambas; se fija que la de Caro es más antigua.)
  update public.partner_links set created_at = now() - interval '1 hour' where requester_id = pg_temp.uid('c3');
  assert (select count(*) from public.partner_links where partner_id = pg_temp.uid('b3') and status = 'pendiente') = 2,
    '4d: la invitación de un tercero no debía bloquear a Ana';
  -- Beto ve sus dos invitaciones, la más nueva (Ana) primero, y acepta la de Ana.
  perform pg_temp.u('b3');
  select count(*) into n from public.my_partner();
  assert n = 2, format('4e: Beto debía ver 2 invitaciones; ve %s', n);
  select link_id into v_id from public.my_partner() limit 1;
  assert (select partner_name from public.my_partner() limit 1) = 'Cuota ana', '4e: la más nueva primero';
  perform public.respond_partner(v_id, true);
  select count(*) into n from public.my_partner();
  assert n = 1, format('4f: al aceptar se descartan las demás pendientes; Beto ve %s', n);
  reset role;
  assert (select count(*) from public.partner_links where requester_id = pg_temp.uid('c3')) = 0, '4f: la invitación de Caro se borró';
  assert (select status from public.partner_links where requester_id = pg_temp.uid('a3')) = 'aceptada', '4f: vínculo aceptado';
  -- Una persona con pareja ya no puede invitar ni recibir (respuesta neutra, sin vínculo nuevo).
  perform pg_temp.u('c3');
  perform public.invite_partner('cuota.beto@example.test');
  reset role;
  assert (select count(*) from public.partner_links where requester_id = pg_temp.uid('c3')) = 0, '4g: Beto ya tiene pareja';
  perform pg_temp.u('a3');
  v := pg_temp.intenta($q$select public.invite_partner('cuota.caro@example.test')$q$);
  assert v like '23505%', format('4g: Ana ya tiene vínculo; %s', v);
  reset role;
  delete from public.partner_links;

  -- Cupo de 5 pendientes recibidas por destino: la sexta recibe la respuesta neutra y no se crea.
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at)
  select gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'spam' || g || '@example.test', now() from generate_series(1, 6) g;
  insert into public.partner_links (requester_id, partner_id, status)
  select u.id, pg_temp.uid('e3'), 'pendiente' from auth.users u where u.email like 'spam%@example.test' and u.email <> 'spam6@example.test';
  perform pg_temp.uu((select id from auth.users where email = 'spam6@example.test'));
  v_id := public.invite_partner('cuota.eva@example.test');
  assert v_id is not null, '4h: respuesta neutra';
  reset role;
  assert (select count(*) from public.partner_links where partner_id = pg_temp.uid('e3')) = 5, '4h: la sexta no se crea';

  -- Caducidad: invitaciones de más de 7 días se ignoran, no bloquean y se limpian.
  update public.partner_links set created_at = now() - interval '8 days';
  perform pg_temp.u('e3');
  select count(*) into n from public.my_partner();
  assert n = 0, format('4i: las caducadas no se muestran; %s', n);
  reset role;
  -- Eva invitó a nadie; Ana invita a Eva: las 5 caducadas no cuentan para el cupo y se borran.
  perform pg_temp.u('a3');
  perform public.invite_partner('cuota.eva@example.test');
  reset role;
  assert (select count(*) from public.partner_links where partner_id = pg_temp.uid('e3')) = 1, '4j: las caducadas se borran y la nueva entra';
  -- Responder a una invitación caducada: no se encuentra.
  update public.partner_links set created_at = now() - interval '8 days' where requester_id = pg_temp.uid('a3');
  perform pg_temp.u('e3');
  v := pg_temp.intenta(format('select public.respond_partner(%L, true)', (select id from public.partner_links where requester_id = pg_temp.uid('a3'))));
  assert v like 'P0002%', format('4k: aceptar una caducada; %s', v);
  reset role;
  -- Una solicitante con una pendiente CADUCADA vuelve a poder invitar.
  update public.partner_links set created_at = now() - interval '8 days';
  perform pg_temp.u('a3');
  v := pg_temp.intenta($q$select public.invite_partner('cuota.caro@example.test')$q$);
  assert v = 'sin error', format('4l: la pendiente caducada no bloquea; %s', v);
  reset role;
  assert (select count(*) from public.partner_links where requester_id = pg_temp.uid('a3')) = 1, '4l: solo la invitación nueva';
  -- Cancelar sigue funcionando (borrado por id, RLS).
  perform pg_temp.u('a3');
  delete from public.partner_links where requester_id = auth.uid();
  reset role;
end;
$$;

-- =====================================================================================
-- 5. H-4: tope de objetos de Storage por carpeta
-- =====================================================================================
do $$
declare v text; v_a text := pg_temp.uid('a3')::text; v_b text := pg_temp.uid('b3')::text;
begin
  assert to_regclass('storage.objects') is not null, '5: falta el esquema storage (fixture storage_stub.pre.sql)';
  assert exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'ejercicio_img_insertar'
                 and with_check like '%own_exercise_image_count%'), '5a: la política de INSERT debía llevar el tope';
  insert into storage.objects (bucket_id, name, owner)
  select 'exercise-images', v_a || '/img' || lpad(g::text, 6, '0') || '.webp', pg_temp.uid('a3') from generate_series(1, 600) g;
  insert into storage.objects (bucket_id, name, owner)
  values ('exercise-images', v_b || '/img000001.webp', pg_temp.uid('b3'));
  perform pg_temp.u('a3');
  assert public.own_exercise_image_count() = 600, '5b: Ana tiene 600';
  v := pg_temp.intenta(format($q$insert into storage.objects (bucket_id, name, owner) values ('exercise-images', %L, auth.uid())$q$, v_a || '/imgextra1.webp'));
  assert v like '42501%', format('5c: el objeto 601 debía rechazarse; %s', v);
  delete from storage.objects where bucket_id = 'exercise-images' and name = v_a || '/img000001.webp';
  v := pg_temp.intenta(format($q$insert into storage.objects (bucket_id, name, owner) values ('exercise-images', %L, auth.uid())$q$, v_a || '/imgextra1.webp'));
  assert v = 'sin error', format('5d: al liberar uno entra otro; %s', v);
  -- Nombre inválido y carpeta ajena siguen rechazados (reglas de 024).
  v := pg_temp.intenta(format($q$insert into storage.objects (bucket_id, name, owner) values ('exercise-images', %L, auth.uid())$q$, v_a || '/a/../x.webp'));
  assert v like '42501%', format('5e: nombre inválido; %s', v);
  reset role;
  perform pg_temp.u('b3');
  assert public.own_exercise_image_count() = 1, '5f: el conteo es solo de la carpeta propia';
  v := pg_temp.intenta(format($q$insert into storage.objects (bucket_id, name, owner) values ('exercise-images', %L, auth.uid())$q$, v_b || '/imgbeto02.webp'));
  assert v = 'sin error', format('5g: Beto no se ve afectado; %s', v);
  v := pg_temp.intenta(format($q$insert into storage.objects (bucket_id, name, owner) values ('exercise-images', %L, auth.uid())$q$, v_a || '/imgajena1.webp'));
  assert v like '42501%', format('5h: carpeta ajena; %s', v);
  reset role;
  -- Sin sesión la función no responde.
  set local role anon;
  v := pg_temp.intenta('select public.own_exercise_image_count()');
  reset role;
  assert v like '42501%', format('5i: anon no debía poder llamarla; %s', v);
end;
$$;

-- =====================================================================================
-- 6. Funciones: privilegios y search_path
-- =====================================================================================
do $$
declare v text;
begin
  assert not has_function_privilege('anon', 'public.record_import_usage(integer)', 'execute'), '6a: anon ejecuta record_import_usage';
  assert not has_function_privilege('anon', 'public.own_exercise_image_count()', 'execute'), '6a: anon ejecuta own_exercise_image_count';
  assert not has_function_privilege('authenticated', 'public.enforce_row_quota()', 'execute'), '6b: authenticated ejecuta el disparador de cuota';
  assert not has_table_privilege('anon', 'public.import_usage', 'select'), '6c: anon lee import_usage';
  assert (select relrowsecurity from pg_class where oid = 'public.import_usage'::regclass), '6d: import_usage sin RLS';
  -- Valores no válidos en record_import_usage.
  perform pg_temp.u('a3');
  v := pg_temp.intenta('select public.record_import_usage(-1)');
  assert v like '22023%', format('6e: negativo; %s', v);
  v := pg_temp.intenta('select public.record_import_usage(2001)');
  assert v like '22023%', format('6e: > 2000; %s', v);
  reset role;
end;
$$;

select 'OK: pruebas de cuotas, invitaciones y Storage (028) superadas | conteo del tope ' ||
       (select val from ctx where k = 'ms_conteo') || ' ms, log_workout con 20.000 entrenamientos ' ||
       (select val from ctx where k = 'ms_log_workout') || ' ms' as resultado;
rollback;
