-- Pruebas del NÚCLEO DE SEGURIDAD en la base (ADR-002), paso RED, con DATOS SINTÉTICOS.
-- Contrato supuesto (a confirmar por Opus / backend-data-engineer):
--   * public.save_routine(jsonb) y public.insert_routine_exercise(uuid, int, jsonb) rechazan un
--     ejercicio contraindicado para las lesiones ACTIVAS de auth.uid() con una excepción cuyo
--     mensaje contiene 'CONTRA_LESION'.
--   * public.exercise_block_reasons(p_exercise_id text) devuelve (code, message) para auth.uid();
--     NO recibe el id de otra persona.
-- Todo corre en una transacción que termina en ROLLBACK: no deja nada en la base.
--
-- Uso:  scripts/test-db.sh   (contra una copia desechable de la base local en Docker)
\set VERBOSITY terse
begin;

-- ---------- Personas y ejercicios sintéticos ----------
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-4000-a000-0000000000a5', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'ana.seguridad@example.test', '{"full_name": "Ana Seguridad"}'),
  ('00000000-0000-4000-a000-0000000000b5', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'beto.seguridad@example.test', '{"full_name": "Beto Seguridad"}');
insert into public.profiles (id, full_name) values
  ('00000000-0000-4000-a000-0000000000a5', 'Ana Seguridad'),
  ('00000000-0000-4000-a000-0000000000b5', 'Beto Seguridad')
on conflict (id) do update set full_name = excluded.full_name;

-- Cuádriceps = músculo de riesgo ALTO para la zona 'rodilla' (public.area_muscles); pecho no lo es.
insert into public.exercises (id, name, category, level, mechanic, equipment, primary_muscles, secondary_muscles) values
  ('synthetic-safety-squat', 'Synthetic Hack Squat', 'strength', 'beginner', 'compound', 'machine', '{quadriceps}', '{glutes}'),
  ('synthetic-safety-press', 'Synthetic Chest Press', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{triceps}')
on conflict (id) do nothing;

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
end;
$$;
create function pg_temp.ana() returns void language sql as $$ select pg_temp.login('00000000-0000-4000-a000-0000000000a5') $$;
create function pg_temp.beto() returns void language sql as $$ select pg_temp.login('00000000-0000-4000-a000-0000000000b5') $$;
-- Rutina de un día con un solo ejercicio.
create function pg_temp.rutina(p_exercise text) returns jsonb language sql as $$
  select jsonb_build_object(
    'name', 'Rutina sintética de seguridad', 'goal', 'ganar_musculo', 'days_per_week', 1, 'place', 'otro_gimnasio',
    'notes', null,
    'days', jsonb_build_array(jsonb_build_object(
      'day_index', 1, 'name', 'Día 1', 'estimated_minutes', 30, 'objective', null,
      'exercises', jsonb_build_array(jsonb_build_object(
        'exercise_id', p_exercise, 'sets', 3, 'reps_min', 8, 'reps_max', 12, 'rest_seconds', 90))
    ))
  );
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- Ana: lesión de rodilla ACTIVA con una descripción privada que nadie más debe ver.
select pg_temp.ana();
-- Desde la 034 la base exige el consentimiento de salud para guardar lesiones.
insert into public.health_profiles (user_id, consent_health_data) values ('00000000-0000-4000-a000-0000000000a5', true)
  on conflict (user_id) do update set consent_health_data = true;
insert into public.injury_records (body_area, kind, description, status)
values ('rodilla', 'lesion', 'LESION-PRIVADA-SINTETICA-DE-ANA', 'activa');

-- ---------- 1. Ana NO puede guardar un ejercicio contraindicado ----------
do $$
declare v_err text;
begin
  perform pg_temp.ana();
  begin
    perform public.save_routine(pg_temp.rutina('synthetic-safety-squat'));
    v_err := 'sin error';
  exception when others then v_err := sqlstate || ' ' || sqlerrm;
  end;
  assert v_err like '%CONTRA_LESION%',
    format('save_routine debía rechazar con CONTRA_LESION un ejercicio de cuádriceps con rodilla activa; resultado: %s', v_err);
  assert not exists (select 1 from public.routines where name = 'Rutina sintética de seguridad'),
    'el rechazo dejó una rutina a medias';
end;
$$;

-- ---------- 2. Ana SÍ puede guardar un ejercicio seguro ----------
do $$
declare v_id uuid;
begin
  perform pg_temp.ana();
  v_id := public.save_routine(pg_temp.rutina('synthetic-safety-press'));
  assert v_id is not null, 'Ana no pudo guardar un ejercicio seguro';
  assert (select count(*) from public.routine_exercises re join public.routine_days d on d.id = re.day_id
          where d.routine_id = v_id) = 1, 'la rutina segura no quedó guardada';
end;
$$;

-- ---------- 3. insert_routine_exercise también bloquea ----------
do $$
declare v_day uuid; v_err text;
begin
  perform pg_temp.ana();
  select d.id into v_day from public.routine_days d
    join public.routines r on r.id = d.routine_id where r.user_id = auth.uid() and r.is_active limit 1;
  assert v_day is not null, 'no hay día de rutina de Ana para la prueba';
  begin
    perform public.insert_routine_exercise(v_day, 9, jsonb_build_object(
      'exercise_id', 'synthetic-safety-squat', 'sets', 3, 'reps_min', 8, 'reps_max', 12, 'rest_seconds', 90));
    v_err := 'sin error';
  exception when others then v_err := sqlstate || ' ' || sqlerrm;
  end;
  assert v_err like '%CONTRA_LESION%',
    format('insert_routine_exercise debía rechazar con CONTRA_LESION; resultado: %s', v_err);
  -- y uno seguro sí entra
  perform public.insert_routine_exercise(v_day, 10, jsonb_build_object(
    'exercise_id', 'synthetic-safety-press', 'sets', 3, 'reps_min', 8, 'reps_max', 12, 'rest_seconds', 90));
end;
$$;

-- ---------- 4. Beto, sin lesión, SÍ puede guardar el mismo ejercicio ----------
do $$
declare v_id uuid;
begin
  perform pg_temp.beto();
  v_id := public.save_routine(pg_temp.rutina('synthetic-safety-squat'));
  assert v_id is not null, 'Beto (sin lesión) no pudo guardar el ejercicio que a Ana se le bloquea';
end;
$$;

-- ---------- 5. La función de validación no revela lesiones de otra persona ----------
do $$
declare v_n int; v_leak int;
begin
  -- Beto consulta el mismo ejercicio: no hay bloqueo (él no tiene lesión) ni rastro de Ana.
  perform pg_temp.beto();
  select count(*) into v_n from public.exercise_block_reasons('synthetic-safety-squat');
  assert v_n = 0, format('Beto recibió %s motivos de bloqueo que pertenecen a la lesión de Ana', v_n);
  select count(*) into v_leak from public.exercise_block_reasons('synthetic-safety-squat') r
    where r.message ilike '%LESION-PRIVADA%' or r.message ilike '%ana.seguridad%';
  assert v_leak = 0, 'la validación de Beto filtra datos de Ana';

  -- Ana sí ve su propio motivo, sin la descripción privada ajena a la validación.
  perform pg_temp.ana();
  select count(*) into v_n from public.exercise_block_reasons('synthetic-safety-squat') r where r.code = 'CONTRA_LESION';
  assert v_n >= 1, 'Ana no recibió CONTRA_LESION para su propio ejercicio contraindicado';
end;
$$;

do $$
declare v_bad text; v_err text;
begin
  -- Ninguna función de validación/restricciones que reciba un uuid (consulta de OTRA persona) puede
  -- ser ejecutable por anon ni authenticated. Se mira el privilegio real, no el nombre de la función.
  select string_agg(p.oid::regprocedure::text, ', ') into v_bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and (p.proname ilike '%block_reason%' or p.proname ilike '%restriction%'
         or p.proname ilike '%safety%' or p.proname ilike '%violation%')
    and exists (select 1 from unnest(p.proargtypes::oid[]) t where t = 'uuid'::regtype::oid)
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'));
  assert v_bad is null, format('función de restricciones con parámetro uuid ejecutable por la API: %s', v_bad);

  -- La función interna existe y, llamada por una persona con la API, recibe 42501 aunque pida a OTRA.
  assert to_regprocedure('public._exercise_restrictions_for(uuid, text)') is not null,
    'no existe public._exercise_restrictions_for(uuid, text)';
  perform pg_temp.beto();
  begin
    perform * from public._exercise_restrictions_for('00000000-0000-4000-a000-0000000000a5', 'synthetic-safety-squat');
    v_err := 'sin error';
  exception when others then v_err := sqlstate;
  end;
  assert v_err = '42501', format('authenticated consultó las restricciones de otra persona; resultado: %s', v_err);
  reset role;
end;
$$;

-- ---------- 6. Inventario de funciones SECURITY DEFINER en public ----------
-- Una función DEFINER nueva y no listada debe hacer fallar esta prueba (revisión de seguridad obligatoria).
do $$
declare
  v_found text[]; v_expected text[] := (select array_agg(x order by x) from unnest(array[
    '_are_partners', 'accept_routine_share', 'audit_insert', 'audit_row', 'create_own_exercise', 'decline_routine_share',
    'delete_my_account', 'delete_own_exercise', 'delete_own_gear', 'exercise_block_reasons', 'exercise_is_visible', 'handle_new_user',
    'invite_partner', 'my_partner', 'own_exercise_image_count', 'partner_weekly_summary', 'record_import_usage', 'respond_partner', 'routine_exercises_safety',
    'set_own_exercise_visibility', 'set_partner_sharing', 'share_routine_with_partner', 'update_own_exercise',
    'copy_published_routine', 'grant_exercise_clearance', 'list_routine_publications', 'publish_routine', 'revoke_exercise_clearance', 'unpublish_routine',
    -- Migración 032: lectura del invitado (anon) y tope diario de cuentas.
    'guest_area_muscles', 'guest_catalog_contraindications', 'guest_catalog_exercises', 'guest_get_publication', 'guest_list_publications',
    '_register_signup', 'enforce_signup_cap',
    -- Migración 033: consentimiento (retiro y aceptación; el disparador anota en una tabla que nadie escribe directamente).
    'accept_privacy_policy', 'withdraw_health_consent', '_health_consent_after',
    -- Migración 034: limpieza del metadato de registro (disparador) y la lista de pareja con el correo enmascarado.
    'scrub_new_user_metadata', 'my_partner_v2', '_wipe_health_data']) x);
  v_bad text;
begin
  select array_agg(p.proname::text order by p.proname) into v_found
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef;
  assert v_found = v_expected,
    format('inventario SECURITY DEFINER distinto del esperado. Esperado: %s. Real: %s', v_expected, v_found);

  select string_agg(p.oid::regprocedure::text, ', ') into v_bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef
    and not (coalesce(p.proconfig, '{}') && array['search_path=""', 'search_path=']);
  assert v_bad is null, format('SECURITY DEFINER sin search_path vacío: %s', v_bad);

  select string_agg(p.oid::regprocedure::text, ', ') into v_bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'execute')
    and p.proname <> all (array['guest_area_muscles', 'guest_catalog_contraindications', 'guest_catalog_exercises',
                                'guest_get_publication', 'guest_list_publications']);
  assert v_bad is null, format('SECURITY DEFINER ejecutable por anon: %s', v_bad);
end;
$$;

select 'OK: pruebas del núcleo de seguridad superadas' as resultado;
rollback;
