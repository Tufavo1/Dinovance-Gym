-- Pruebas de las correcciones a la 033 (auditoría): F2 alcance del borrado, F3 cuota de consent_records, F4 versiones
-- de una lista cerrada, F5 borrado en CUALQUIER transición de consentimiento a falso. DATOS SINTÉTICOS, ROLLBACK al final.
\set VERBOSITY terse
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
select ('00000000-0000-4000-a000-0000000000d' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'wipe' || n || '@example.test', '{}'
from generate_series(1, 9) n;

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
end;
$$;
create function pg_temp.u(p text) returns uuid language sql as $$ select ('00000000-0000-4000-a000-0000000000' || p)::uuid $$;
create function pg_temp.admin() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
end;
$$;
create temp table results (n serial, id text not null, ok boolean not null, detail text);
grant all on results to authenticated, anon;
grant usage on sequence results_n_seq to authenticated, anon;
create function pg_temp.check(p_id text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (id, ok, detail) values (p_id, coalesce(p_ok, false), p_detail);
$$;
create function pg_temp.sqlstate_of(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end;
$$;

insert into public.exercises (id, name, category, level, mechanic, equipment, primary_muscles, secondary_muscles, review_status)
values ('cw-ok', 'Wipe Press', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{}', 'verificado');

-- Siembra completa de datos de salud y derivados de una persona (como administrador).
create function pg_temp.q(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute p_sql into v;
  return coalesce(v, '<null>');
exception when others then
  return 'ERR:' || sqlstate;
end;
$$;
create function pg_temp.seed(p_uid uuid) returns void language plpgsql as $$
declare v_w uuid := gen_random_uuid();
begin
  perform set_config('role', 'postgres', true);
  insert into public.health_profiles (user_id, consent_health_data, pregnancy_status, has_medical_condition, medical_notes,
                                       sleep_hours, stress_level, nutrition_phase, goal)
  values (p_uid, true, 'embarazada', true, 'SENTINELA-NOTA', 'menos_5', 'alto', 'deficit', 'fuerza')
  on conflict (user_id) do update set consent_health_data = true, pregnancy_status = 'embarazada', has_medical_condition = true,
    medical_notes = 'SENTINELA-NOTA', sleep_hours = 'menos_5', stress_level = 'alto', nutrition_phase = 'deficit', goal = 'fuerza';
  insert into public.injury_records (user_id, body_area, kind, description) values (p_uid, 'rodilla', 'lesion', 'SENTINELA-LESION');
  insert into public.exercise_clearances (user_id, exercise_id, note) values (p_uid, 'cw-ok', 'SENTINELA-AUT');
  insert into public.workout_logs (id, user_id, discomfort_areas, discomfort_note, discomfort_score, notes)
  values (v_w, p_uid, array['rodilla'], 'SENTINELA-MOLESTIA', 7, 'nota libre');
  insert into public.set_logs (workout_id, exercise_id, set_number, reps, note) values (v_w, 'cw-ok', 1, 8, 'nota de serie');
  insert into public.weekly_reports (user_id, week_start, report)
  values (p_uid, '2026-12-14', '{"recovery": {"notes": ["me duele la rodilla operada"]}}');
  insert into public.adaptation_decisions (user_id, exercise_id, kind, rule, scope, data_used, previous, change, justification, engine_version)
  values (p_uid, 'cw-ok', 'bloquear_progresion', 'R13', 'proxima', '{"pain": [{"area": "rodilla", "score": 7}]}', '{}', '{}',
          'Dolor de rodilla (7/10): mantén la carga', '1'),
         (p_uid, 'cw-ok', 'mantener', 'R01', 'proxima', '{}', '{}', '{}', 'Sin cambios', '1');
  insert into public.load_recommendations (user_id, exercise_id, week_start, action, load_unit, reason, evidence) values
    (p_uid, 'cw-ok', '2026-12-07', 'bajar', 'kg', 'Por el dolor de rodilla baja la carga', '{}'),
    (p_uid, 'cw-ok', '2026-12-14', 'mantener', 'kg', 'Mantén', '{"nota": "hubo molestia en el hombro"}'),
    (p_uid, 'cw-ok', '2026-12-21', 'subir', 'kg', 'Subiste repeticiones', '{"reps": 12}');
end;
$$;
-- Verifica lo borrado y lo conservado; devuelve '' si todo está bien o la lista de fallos.
create function pg_temp.wiped(p_uid uuid) returns text language plpgsql as $$
declare v text := '';
begin
  perform set_config('role', 'postgres', true);
  if exists (select 1 from public.injury_records where user_id = p_uid) then v := v || ' lesiones'; end if;
  if exists (select 1 from public.exercise_clearances where user_id = p_uid) then v := v || ' autorizaciones'; end if;
  if exists (select 1 from public.weekly_reports where user_id = p_uid) then v := v || ' informes'; end if;
  if exists (select 1 from public.adaptation_decisions where user_id = p_uid) then v := v || ' adaptaciones'; end if;
  if exists (select 1 from public.load_recommendations where user_id = p_uid and (reason ~* 'dolor|molest' or evidence::text ~* 'dolor|molest|pain')) then
    v := v || ' recomendaciones-con-dolor'; end if;
  if not exists (select 1 from public.load_recommendations where user_id = p_uid and reason = 'Subiste repeticiones') then
    v := v || ' (se borró una recomendación neutra)'; end if;
  if exists (select 1 from public.workout_logs where user_id = p_uid and (discomfort_areas <> '{}' or discomfort_note is not null or discomfort_score is not null)) then
    v := v || ' molestias'; end if;
  if not exists (select 1 from public.workout_logs where user_id = p_uid and notes = 'nota libre') then v := v || ' (se perdió el entrenamiento)'; end if;
  if not exists (select 1 from public.set_logs s join public.workout_logs w on w.id = s.workout_id
                 where w.user_id = p_uid and s.note = 'nota de serie') then v := v || ' (se perdió la serie)'; end if;
  if exists (select 1 from public.health_profiles where user_id = p_uid and (pregnancy_status <> 'no' or has_medical_condition
        or medical_notes is not null or sleep_hours is not null or stress_level is not null or nutrition_phase is not null)) then
    v := v || ' campos-de-salud'; end if;
  return v;
end;
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- ---------- F5/F2: cada camino hacia consentimiento falso borra lo mismo ----------
select pg_temp.seed(pg_temp.u('d1'));
select pg_temp.seed(pg_temp.u('d2'));
select pg_temp.seed(pg_temp.u('d3'));
select pg_temp.seed(pg_temp.u('d4'));
select pg_temp.seed(pg_temp.u('d5'));   -- control: nadie la toca

select pg_temp.login(pg_temp.u('d1'));
select pg_temp.check('W1 RPC withdraw_health_consent', pg_temp.sqlstate_of($q$select public.withdraw_health_consent()$q$) = 'ok');
select pg_temp.admin();
select pg_temp.check('W1b RPC: borra salud y derivados y conserva entrenamientos y series', pg_temp.wiped(pg_temp.u('d1')) = '', pg_temp.wiped(pg_temp.u('d1')));

select pg_temp.login(pg_temp.u('d2'));
select pg_temp.check('W2 UPDATE directo consent_health_data = false',
  pg_temp.sqlstate_of($q$update public.health_profiles set consent_health_data = false$q$) = 'ok');
select pg_temp.admin();
select pg_temp.check('W2b UPDATE directo: borra lo mismo que el RPC', pg_temp.wiped(pg_temp.u('d2')) = '', pg_temp.wiped(pg_temp.u('d2')));

select pg_temp.login(pg_temp.u('d3'));
select pg_temp.check('W3 save_onboarding con consentimiento en falso',
  pg_temp.sqlstate_of($q$select public.save_onboarding('{"consent_health_data": false}'::jsonb)$q$) = 'ok');
select pg_temp.admin();
select pg_temp.check('W3b save_onboarding(false): borra lo mismo', pg_temp.wiped(pg_temp.u('d3')) = '', pg_temp.wiped(pg_temp.u('d3')));

select pg_temp.login(pg_temp.u('d4'));
select pg_temp.check('W4 borrar la fila de health_profiles',
  pg_temp.sqlstate_of($q$delete from public.health_profiles$q$) = 'ok');
select pg_temp.admin();
select pg_temp.check('W4b borrar la fila: se van las lesiones y derivados (sin fila de salud que revisar)',
  pg_temp.wiped(pg_temp.u('d4')) = '', pg_temp.wiped(pg_temp.u('d4')));

select pg_temp.check('W5 el control (otra persona) conserva todo',
  exists (select 1 from public.injury_records where user_id = pg_temp.u('d5'))
  and exists (select 1 from public.weekly_reports where user_id = pg_temp.u('d5'))
  and (select count(*) from public.adaptation_decisions where user_id = pg_temp.u('d5')) = 2
  and (select count(*) from public.load_recommendations where user_id = pg_temp.u('d5')) = 3
  and (select discomfort_score from public.workout_logs where user_id = pg_temp.u('d5')) = 7
  and (select medical_notes from public.health_profiles where user_id = pg_temp.u('d5')) = 'SENTINELA-NOTA');

-- Borrar la cuenta entera con datos de salud no falla (cascada + disparador de borrado).
select pg_temp.login(pg_temp.u('d5'));
select pg_temp.check('W6 delete_my_account con datos de salud no falla', pg_temp.sqlstate_of($q$select public.delete_my_account()$q$) = 'ok');
select pg_temp.admin();
select pg_temp.check('W6b la cuenta ya no existe', not exists (select 1 from auth.users where id = pg_temp.u('d5')));

-- ---------- F3: un retiro nunca falla por cuota ----------
select pg_temp.admin();
insert into public.health_profiles (user_id, consent_health_data, consent_health_version) values (pg_temp.u('d6'), true, '2026-12-21');
insert into public.consent_records (user_id, kind, action, version)
select pg_temp.u('d6'), 'health_data', 'accept', '2026-12-21' from generate_series(1, 199);
select pg_temp.check('Q1 la cuota de aceptaciones sigue vigente (la 201.ª falla con DG010)',
  pg_temp.sqlstate_of(format($q$insert into public.consent_records (user_id, kind, action, version) values (%L, 'health_data', 'accept', '2026-12-21')$q$, pg_temp.u('d6'))) = 'DG010');
select pg_temp.login(pg_temp.u('d6'));
select pg_temp.check('Q2 con 200 registros, el retiro funciona', pg_temp.sqlstate_of($q$select public.withdraw_health_consent()$q$) = 'ok');
select pg_temp.admin();
select pg_temp.check('Q3 el retiro quedó registrado',
  exists (select 1 from public.consent_records where user_id = pg_temp.u('d6') and action = 'withdraw'));

-- La cuota cuenta SOLO aceptaciones: 100 aceptaciones + 100 retiros no impiden volver a aceptar.
select pg_temp.admin();
insert into public.consent_records (user_id, kind, action, version)
select pg_temp.u('d9'), 'health_data', 'accept', '2026-12-21' from generate_series(1, 100);
insert into public.consent_records (user_id, kind, action, version)
select pg_temp.u('d9'), 'health_data', 'withdraw', '2026-12-21' from generate_series(1, 100);
select pg_temp.check('Q4 con 100 aceptaciones y 100 retiros una nueva aceptación sigue funcionando',
  pg_temp.sqlstate_of(format($q$insert into public.consent_records (user_id, kind, action, version) values (%L, 'health_data', 'accept', '2026-12-21')$q$, pg_temp.u('d9'))) = 'ok');
select pg_temp.check('Q5 y las aceptaciones llegan a 200 y la 201.ª falla con DG010',
  pg_temp.sqlstate_of(format($q$insert into public.consent_records (user_id, kind, action, version)
    select %L, 'health_data', 'accept', '2026-12-21' from generate_series(1, 99)$q$, pg_temp.u('d9'))) = 'ok'
  and pg_temp.sqlstate_of(format($q$insert into public.consent_records (user_id, kind, action, version) values (%L, 'health_data', 'accept', '2026-12-21')$q$, pg_temp.u('d9'))) = 'DG010');

-- ---------- F4: versiones de una lista cerrada ----------
select pg_temp.admin();
select pg_temp.check('V1 la lista de versiones publicadas es solo 2026-12-21',
  pg_temp.q('select public._published_policy_versions()::text') = '{2026-12-21}', pg_temp.q('select public._published_policy_versions()::text'));
insert into public.health_profiles (user_id, consent_health_data, consent_health_version) values (pg_temp.u('d7'), true, '2026-12-21');
select pg_temp.login(pg_temp.u('d7'));
do $$
declare v text;
begin
  foreach v in array array['2099-12-31', '2020-01-01', '2026-12-20'] loop
    perform pg_temp.check('V2 accept_privacy_policy(' || v || ') falla con 22023',
      pg_temp.sqlstate_of(format('select public.accept_privacy_policy(%L)', v)) = '22023');
    perform pg_temp.check('V3 UPDATE de consent_health_version a ' || v || ' falla con 22023',
      pg_temp.sqlstate_of(format('update public.health_profiles set consent_health_version = %L', v)) = '22023',
      pg_temp.sqlstate_of(format('update public.health_profiles set consent_health_version = %L', v)));
    perform pg_temp.check('V4 save_onboarding con la versión ' || v || ' falla con 22023',
      pg_temp.sqlstate_of(format($q$select public.save_onboarding(jsonb_build_object('consent_health_data', true, 'consent_health_version', %L))$q$, v)) = '22023');
  end loop;
  perform pg_temp.check('V5 la versión publicada pasa por RPC y por UPDATE',
    pg_temp.sqlstate_of($q$select public.accept_privacy_policy('2026-12-21')$q$) = 'ok'
    and pg_temp.sqlstate_of($q$update public.health_profiles set consent_health_version = '2026-12-21'$q$) = 'ok');
end;
$$;

select pg_temp.admin();
\echo '--- Resultados (id | ok | detalle) ---'
select id, case when ok then 'PASA' else 'FALLA' end, coalesce(detail, '') from results order by n;
do $$
declare v text;
begin
  select string_agg(id, E'\n  ' order by n) into v from results where not ok;
  if v is not null then raise exception E'Pruebas del borrado de salud que fallan:\n  %', v; end if;
end;
$$;
select 'OK: pruebas del borrado de salud, cuota y versiones superadas' as resultado;
rollback;
