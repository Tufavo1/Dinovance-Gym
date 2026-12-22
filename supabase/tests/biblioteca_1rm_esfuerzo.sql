-- Pruebas de la migración 031 (biblioteca de rutinas, 1RM manual, escala de esfuerzo, movilidad y tiempo
-- disponible, catálogo), con DATOS SINTÉTICOS. Todo corre en una transacción que termina en ROLLBACK.
--   1. Catálogo: 3 ejercicios nuevos verificados y sin duplicar la sentadilla con barra de seguridad.
--   2. exercise_one_rm: validaciones, RLS, sin UPDATE, cuota.
--   3. effort_scale, require_effort (save_routine, update_routine, compartir con la pareja).
--   4. mobility_status y available_minutes en log_workout e import_my_workouts.
--   5. Biblioteca: lista blanca, sin notas ni identidad, aislamiento, republicar, cuota, copia con bloqueos.
--   5c. Auditoría: consentimiento, rangos, alias, paginación, auditoría de altas, embarazo/posparto.
--   6. export_my_data, borrado de cuenta.
\set VERBOSITY terse
begin;

-- aa Ana (publica), ab Beto (pareja de Ana, sin restricciones), ac Caro (lesión activa de rodilla),
-- ad Eva (50 rutinas), ae Gus (sin perfil de salud; borra su cuenta), af Fer (lesión activa de rodilla), b1 Gabi
-- (embarazada, sin consentimiento), b2 Hana (posparto).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
select ('00000000-0000-4000-a000-0000000000' || x.k)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'biblioteca.' || x.n || '@example.test',
       jsonb_build_object('full_name', 'Nombre Real ' || x.n)
from (values ('aa', 'ana'), ('ab', 'beto'), ('ac', 'caro'), ('ad', 'eva'), ('ae', 'gus'), ('af', 'fer'), ('b1', 'gabi'), ('b2', 'hana')) as x(k, n);
insert into public.profiles (id, full_name)
select ('00000000-0000-4000-a000-0000000000' || x.k)::uuid, 'Nombre Real ' || x.n
from (values ('aa', 'ana'), ('ab', 'beto'), ('ac', 'caro'), ('ad', 'eva'), ('ae', 'gus'), ('af', 'fer'), ('b1', 'gabi'), ('b2', 'hana')) as x(k, n)
on conflict (id) do update set full_name = excluded.full_name;

create function pg_temp.u(p_k text) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000000' || p_k, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-0000000000' || p_k, true);
end;
$$;
create function pg_temp.anonimo() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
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
create function pg_temp.rutina(p_name text, p_effort boolean, p_exs text[]) returns jsonb language sql as $$
  select jsonb_build_object('name', p_name, 'goal', 'ganar_musculo', 'days_per_week', 1, 'place', 'otro_gimnasio',
    'require_effort', p_effort,
    'days', jsonb_build_array(jsonb_build_object('day_index', 1, 'name', 'Día 1', 'estimated_minutes', 45,
      'exercises', (select jsonb_agg(jsonb_build_object('exercise_id', e, 'sets', 3, 'reps_min', 8, 'reps_max', 12,
                      'rest_seconds', 90, 'notes', 'Nota técnica visible del ejercicio'))
                    from unnest(p_exs) as e)))) $$;
create temp table ctx (k text primary key, val text);
grant all on ctx to authenticated, anon;
grant execute on all functions in schema pg_temp to authenticated, anon;
reset role;

-- Datos de Ana (con notas privadas que NUNCA deben salir) y de Caro (lesión activa de rodilla).
update public.profiles set birth_date = (current_date - interval '30 years 2 months')::date, gender = 'femenino',
  weight_kg = 62.5, height_cm = 168.0 where id = pg_temp.uid('aa');
insert into public.health_profiles (user_id, experience, days_per_week, goal, pregnancy_status, has_medical_condition,
  medical_notes, consent_health_data)
values (pg_temp.uid('aa'), 'intermedio', 4, 'ganar_musculo', 'no', true, 'NOTA MEDICA PRIVADA', true);
insert into public.injury_records (user_id, body_area, kind, status, description) values
  (pg_temp.uid('aa'), 'rodilla', 'lesion', 'recuperada', 'NOTA PRIVADA DE LESION'),
  (pg_temp.uid('aa'), 'cuello', 'condicion', 'recuperada', 'NOTA PRIVADA DE CONDICION');
insert into public.health_profiles (user_id, consent_health_data) values (pg_temp.uid('ab'), true);
insert into public.health_profiles (user_id, consent_health_data) values (pg_temp.uid('ac'), true);
insert into public.injury_records (user_id, body_area, kind, status) values (pg_temp.uid('ac'), 'rodilla', 'lesion', 'activa'), (pg_temp.uid('af'), 'rodilla', 'lesion', 'activa');
insert into public.health_profiles (user_id, consent_health_data) values (pg_temp.uid('af'), true);
-- Ejercicio propio personal de Beto (invisible para Ana).
insert into public.exercises (id, name, category, level, mechanic, equipment, primary_muscles, secondary_muscles, owner_id, visibility, source)
values ('own_ab-secreto', 'Ejercicio secreto de Beto', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{}',
        pg_temp.uid('ab'), 'personal', 'propio'),
       ('own_aa-propio', 'Ejercicio propio de Ana', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{}',
        pg_temp.uid('aa'), 'personal', 'propio');

-- =====================================================================================
-- 1. Catálogo
-- =====================================================================================
do $$
declare r record;
begin
  for r in select unnest(array['DV_Wall_Ball_Thruster', 'DV_Football_Bar_Overhead_Press', 'DV_Football_Bar_Row']) as id loop
    assert exists (select 1 from public.exercises e where e.id = r.id and e.review_status = 'verificado'
                   and e.source = 'dinovance' and e.owner_id is null and e.images = '{}'
                   and e.movement_pattern is not null and cardinality(e.instructions_es) >= 4),
      '1a: ficha incompleta ' || r.id;
    assert (select count(*) from public.exercise_muscles m where m.exercise_id = r.id and m.role = 'principal') >= 1,
      '1b: sin músculos ' || r.id;
  end loop;
  assert (select required_gear from public.exercises where id = 'DV_Wall_Ball_Thruster') = array['balon_medicinal'], '1c: wall ball';
  assert (select required_gear from public.exercises where id = 'DV_Football_Bar_Row') = array['barra_romana'], '1d: row';
  assert (select required_gear from public.exercises where id = 'DV_Football_Bar_Overhead_Press') = array['barra_romana'], '1e: press';
  assert (select count(*) from public.exercises where id ilike '%safety_bar%') = 1, '1f: la barra de seguridad no se duplica';
end;
$$;

-- Los 16 ejercicios del dataset de "Vuelta al Primer" quedan curados, verificados y con músculos; el nivel no cambia.
do $$
declare r record; v text;
begin
  for r in select unnest(array['Weighted_Pull_Ups', 'Ring_Dips', 'V-Bar_Pulldown', 'Front_Barbell_Squat', 'Standing_Barbell_Calf_Raise',
      'EZ-Bar_Skullcrusher', 'Triceps_Pushdown_-_V-Bar_Attachment', 'Standing_Biceps_Cable_Curl', 'Suspended_Row',
      'Bent-Arm_Dumbbell_Pullover', 'Rope_Climb', 'Natural_Glute_Ham_Raise', 'One-Arm_Kettlebell_Swings',
      'Arnold_Dumbbell_Press', 'Standing_Dumbbell_Triceps_Extension', 'Barbell_Ab_Rollout']) as id loop
    assert exists (select 1 from public.exercises e where e.id = r.id and e.review_status = 'verificado'
                   and e.movement_pattern is not null and e.muscle_function is not null
                   and cardinality(e.primary_muscles) >= 1 and e.rep_range_min is not null),
      '1g: ficha sin curar ' || r.id;
    assert (select count(*) from public.exercise_muscles m where m.exercise_id = r.id and m.role = 'principal' and m.source = 'curado') >= 1,
      '1h: sin músculos curados ' || r.id;
  end loop;
  assert (select level from public.exercises where id = 'Front_Barbell_Squat') = 'expert', '1i: el nivel real de la sentadilla frontal no cambia';
  assert (select level from public.exercises where id = 'Ring_Dips') = 'intermediate', '1j: el nivel real de Ring Dips no cambia';
  assert (select count(distinct exercise_id) from public.exercise_contraindications
          where exercise_id in ('Ring_Dips', 'Rope_Climb', 'Natural_Glute_Ham_Raise', 'Front_Barbell_Squat', 'Barbell_Ab_Rollout')) = 5,
    '1k: contraindicaciones manuales de los 5 ejercicios exigentes';
  -- Con lesión activa de rodilla (Caro) la base los bloquea; sin lesiones (Ana) no hay bloqueo en un ejercicio de brazo.
  perform pg_temp.u('ac');
  assert exists (select 1 from public.exercise_block_reasons('Natural_Glute_Ham_Raise') where code = 'CONTRA_LESION'), '1l: Caro y el glute ham raise';
  assert exists (select 1 from public.exercise_block_reasons('Front_Barbell_Squat') where code = 'CONTRA_LESION'), '1m: Caro y la sentadilla frontal';
  reset role;
  perform pg_temp.u('aa');
  assert not exists (select 1 from public.exercise_block_reasons('Standing_Biceps_Cable_Curl')), '1n: Ana y el curl en polea';
  assert not exists (select 1 from public.exercise_block_reasons('Ring_Dips')), '1o: Ana sin lesiones activas';
  reset role;
end;
$$;

-- =====================================================================================
-- 2. exercise_one_rm
-- =====================================================================================
do $$
declare v text; n int; v_id uuid; v_other uuid;
begin
  perform pg_temp.u('aa');
  insert into public.exercise_one_rm (exercise_id, kg) values ('Barbell_Squat', 100.25) returning id into v_id;
  insert into public.exercise_one_rm (exercise_id, kg, measured_on) values ('Barbell_Squat', 90, current_date - 30);
  assert (select count(*) from public.exercise_one_rm) = 2, '2a: historial de dos marcas';
  assert pg_temp.intenta($q$ insert into public.exercise_one_rm (exercise_id, kg) values ('Barbell_Squat', 100.1) $q$) like '23514%', '2b: paso de 0,25';
  assert pg_temp.intenta($q$ insert into public.exercise_one_rm (exercise_id, kg) values ('Barbell_Squat', 0.75) $q$) like '23514%', '2c: menos de 1 kg';
  assert pg_temp.intenta($q$ insert into public.exercise_one_rm (exercise_id, kg) values ('Barbell_Squat', 1000.25) $q$) like '23514%', '2d: más de 1000 kg';
  assert pg_temp.intenta($q$ insert into public.exercise_one_rm (exercise_id, kg, measured_on) values ('Barbell_Squat', 100, current_date + 5) $q$) like '23514%', '2e: fecha futura';
  assert pg_temp.intenta($q$ insert into public.exercise_one_rm (exercise_id, kg) values ('No_Existe_Ejercicio', 100) $q$) like '42501%', '2f: ejercicio inexistente';
  assert pg_temp.intenta($q$ insert into public.exercise_one_rm (exercise_id, kg) values ('own_ab-secreto', 100) $q$) like '42501%', '2g: ejercicio propio invisible';
  v := pg_temp.intenta($q$ update public.exercise_one_rm set kg = 5 $q$);
  assert v like '42501%', '2h: UPDATE directo revocado: ' || v;
  reset role;

  perform pg_temp.u('ab');
  assert (select count(*) from public.exercise_one_rm) = 0, '2i: Beto ve marcas de Ana';
  v := pg_temp.intenta($q$ insert into public.exercise_one_rm (user_id, exercise_id, kg) values ('00000000-0000-4000-a000-0000000000aa', 'Barbell_Squat', 50) $q$);
  assert v like '42501%', '2j: Beto inserta a nombre de Ana: ' || v;
  delete from public.exercise_one_rm where id = v_id;
  get diagnostics n = row_count;
  assert n = 0, '2k: Beto borra marcas de Ana';
  reset role;

  perform pg_temp.anonimo();
  assert pg_temp.intenta('select count(*) from public.exercise_one_rm') like '42501%', '2l: anon lee 1RM';
  reset role;

  perform pg_temp.u('aa');
  delete from public.exercise_one_rm where id = v_id;
  get diagnostics n = row_count;
  assert n = 1, '2m: Ana borra su marca';
  reset role;

  -- Cuota: 2.000 por persona (DG010).
  alter table public.exercise_one_rm disable trigger quota_exercise_one_rm;
  insert into public.exercise_one_rm (user_id, exercise_id, kg)
  select pg_temp.uid('aa'), 'Barbell_Squat', 100
  from generate_series(1, 1999 - (select count(*) from public.exercise_one_rm where user_id = pg_temp.uid('aa'))::int);
  alter table public.exercise_one_rm enable trigger quota_exercise_one_rm;
  perform pg_temp.u('aa');
  insert into public.exercise_one_rm (exercise_id, kg) values ('Barbell_Squat', 101);
  v := pg_temp.intenta($q$ insert into public.exercise_one_rm (exercise_id, kg) values ('Barbell_Squat', 102) $q$);
  assert v like 'DG010%', '2n: la marca 2001 debía rechazarse: ' || v;
  reset role;
  delete from public.exercise_one_rm where user_id = pg_temp.uid('aa') and kg = 100;
end;
$$;

-- =====================================================================================
-- 3. effort_scale y require_effort
-- =====================================================================================
do $$
declare v text; n int; v_r1 uuid; v_r2 uuid; v_r3 uuid; v_offer uuid; v_acc jsonb;
begin
  perform pg_temp.u('aa');
  assert (select effort_scale from public.health_profiles where user_id = pg_temp.uid('aa')) = 'rir', '3a: por defecto rir';
  update public.health_profiles set effort_scale = 'rpe' where user_id = pg_temp.uid('aa');
  assert (select effort_scale from public.health_profiles where user_id = pg_temp.uid('aa')) = 'rpe', '3b: pasa a rpe';
  assert pg_temp.intenta($q$ update public.health_profiles set effort_scale = 'otra' $q$) like '23514%', '3c: valor inválido';
  update public.health_profiles set effort_scale = 'rir' where user_id = pg_temp.uid('aa');
  reset role;
  perform pg_temp.u('ab');
  update public.health_profiles set effort_scale = 'rpe' where user_id = pg_temp.uid('aa');
  get diagnostics n = row_count;
  assert n = 0, '3d: Beto cambia la escala de Ana';
  reset role;

  perform pg_temp.u('aa');
  v_r1 := public.save_routine(pg_temp.rutina('Con esfuerzo', true, array['Barbell_Squat', 'Standing_Military_Press', 'Bent_Over_Barbell_Row']));
  v_r2 := public.save_routine(pg_temp.rutina('Sin esfuerzo', false, array['Standing_Military_Press']));
  insert into ctx values ('r_effort', v_r1::text), ('r_plain', v_r2::text);
  assert (select require_effort from public.routines where id = v_r1), '3e: save_routine guarda require_effort';
  assert not (select require_effort from public.routines where id = v_r2), '3f: por defecto falso';
  -- Una app anterior no envía la clave: falso.
  v_r3 := public.save_routine((pg_temp.rutina('Vieja', true, array['Standing_Military_Press'])) - 'require_effort');
  assert not (select require_effort from public.routines where id = v_r3), '3g: sin clave = falso';
  -- update_routine: conserva si no viene, cambia si viene.
  perform public.update_routine(v_r2, pg_temp.rutina('Sin esfuerzo', true, array['Standing_Military_Press']));
  assert (select require_effort from public.routines where id = v_r2), '3h: update_routine cambia require_effort';
  perform public.update_routine(v_r2, pg_temp.rutina('Sin esfuerzo', true, array['Standing_Military_Press']) - 'require_effort');
  assert (select require_effort from public.routines where id = v_r2), '3i: update_routine conserva si no viene';
  perform public.update_routine(v_r2, pg_temp.rutina('Sin esfuerzo', false, array['Standing_Military_Press']));
  assert not (select require_effort from public.routines where id = v_r2), '3j: update_routine lo apaga';
  reset role;

  -- Compartir con la pareja conserva require_effort.
  insert into public.partner_links (requester_id, partner_id, status, accepted_at)
  values (pg_temp.uid('aa'), pg_temp.uid('ab'), 'aceptada', now());
  perform pg_temp.u('aa');
  v_offer := public.share_routine_with_partner(v_r1);
  reset role;
  assert (select (payload ->> 'require_effort')::boolean from public.routine_share_offers where id = v_offer), '3k: la oferta lleva require_effort';
  perform pg_temp.u('ab');
  v_acc := public.accept_routine_share(v_offer);
  assert (select require_effort from public.routines where id = (v_acc ->> 'routine_id')::uuid), '3l: la copia de la pareja conserva require_effort';
  reset role;
end;
$$;

-- =====================================================================================
-- 4. mobility_status y available_minutes
-- =====================================================================================
do $$
declare v text; v_id uuid; v_c uuid := gen_random_uuid(); v_imp jsonb;
begin
  perform pg_temp.u('aa');
  v_id := public.log_workout(jsonb_build_object('started_at', now() - interval '1 hour', 'finished_at', now(),
    'client_id', v_c, 'mobility_status', 'omitida', 'available_minutes', 45,
    'sets', jsonb_build_array(jsonb_build_object('exercise_id', 'Barbell_Squat', 'set_number', 1, 'reps', 8, 'weight_kg', 60, 'rir', 2))));
  assert (select mobility_status = 'omitida' and available_minutes = 45 from public.workout_logs where id = v_id), '4a: se guardan';
  assert public.log_workout(jsonb_build_object('started_at', now() - interval '1 hour', 'finished_at', now(), 'client_id', v_c,
    'mobility_status', 'hecha', 'available_minutes', 90, 'sets', '[]'::jsonb)) = v_id, '4b: idempotente por client_id';
  assert (select mobility_status = 'omitida' and available_minutes = 45 from public.workout_logs where id = v_id), '4c: el reintento no pisa lo guardado';
  v_id := public.log_workout(jsonb_build_object('started_at', now() - interval '3 hours', 'finished_at', now() - interval '2 hours',
    'client_id', gen_random_uuid(), 'sets', '[]'::jsonb));
  assert (select mobility_status is null and available_minutes is null from public.workout_logs where id = v_id), '4d: sin datos = nulos';
  v := pg_temp.intenta($q$ select public.log_workout(jsonb_build_object('started_at', now() - interval '1 hour', 'finished_at', now(), 'mobility_status', 'tal', 'sets', '[]'::jsonb)) $q$);
  assert v like '22023%', '4e: movilidad inválida: ' || v;
  v := pg_temp.intenta($q$ select public.log_workout(jsonb_build_object('started_at', now() - interval '1 hour', 'finished_at', now(), 'available_minutes', 5, 'sets', '[]'::jsonb)) $q$);
  assert v like '22023%', '4f: 5 minutos: ' || v;
  v := pg_temp.intenta($q$ select public.log_workout(jsonb_build_object('started_at', now() - interval '1 hour', 'finished_at', now(), 'available_minutes', 300, 'sets', '[]'::jsonb)) $q$);
  assert v like '22023%', '4g: 300 minutos: ' || v;
  assert (select count(*) from public.workout_logs where user_id = pg_temp.uid('aa')) = 2, '4h: los rechazados no escriben nada';
  v_imp := public.import_my_workouts(jsonb_build_array(jsonb_build_object('started_at', now() - interval '10 days',
    'finished_at', now() - interval '10 days' + interval '1 hour', 'mobility_status', 'hecha', 'available_minutes', 60, 'sets', '[]'::jsonb)));
  assert (v_imp ->> 'imported')::int = 1, '4i: importación: ' || v_imp::text;
  assert exists (select 1 from public.workout_logs where user_id = pg_temp.uid('aa') and mobility_status = 'hecha' and available_minutes = 60), '4j: la importación conserva los datos';
  reset role;
  assert pg_temp.intenta($q$ update public.workout_logs set available_minutes = 9 $q$) like '23514%', '4k: CHECK de la tabla';
end;
$$;

-- =====================================================================================
-- 5. Biblioteca
-- =====================================================================================
do $$
declare v text; v_pub uuid; v_pub2 uuid; v_snap jsonb; v_list jsonb; v_r1 uuid := (select val::uuid from ctx where k = 'r_effort');
  v_r2 uuid := (select val::uuid from ctx where k = 'r_plain'); v_copy jsonb; n int; v_own_routine uuid;
begin
  -- Lista blanca y alias.
  perform pg_temp.u('aa');
  v_pub := public.publish_routine(v_r1, array['edad', 'peso', 'lesiones', 'condiciones', 'edad'], 'Buena para empezar', 'Ana A');
  insert into ctx values ('pub_a', v_pub::text);
  select creator_snapshot into v_snap from public.list_routine_publications() where id = v_pub;
  assert (select array_agg(k order by k) from jsonb_object_keys(v_snap) k) = array['condiciones', 'edad', 'lesiones', 'peso_kg'],
    '5a: solo los campos elegidos: ' || v_snap::text;
  assert v_snap ->> 'edad' = '30-34' and v_snap ->> 'peso_kg' = '60-64', '5b: edad y peso en rangos de 5: ' || v_snap::text;
  assert v_snap::text not like '%62.5%', '5b2: el peso exacto no se publica';
  assert v_snap -> 'lesiones' -> 0 = '{"zona": "rodilla", "tipo": "lesion", "estado": "recuperada"}'::jsonb, '5c: lesión sin notas: ' || v_snap::text;
  assert (v_snap -> 'condiciones' ->> 'medica')::boolean and v_snap -> 'condiciones' -> 'afectadas' -> 0 = '{"zona": "cuello", "estado": "recuperada"}'::jsonb,
    '5d: condiciones sin notas: ' || v_snap::text;
  select to_jsonb(l) into v_list from public.list_routine_publications() l where l.id = v_pub;
  assert v_list::text not ilike '%NOTA PRIVADA%' and v_list::text not ilike '%NOTA MEDICA%' and v_list::text not ilike '%Nombre Real%' and v_list::text not ilike '%@example.test%'
         and v_list::text not like '%00000000-0000-4000-a000-0000000000aa%', '5e: la publicación filtra identidad o notas: ' || v_list::text;
  assert v_list ->> 'alias' = 'Ana A' and (v_list ->> 'mine')::boolean and (v_list ->> 'require_effort')::boolean, '5f: alias, mine y esfuerzo';
  assert not (v_list -> 'payload' ? 'id') and v_list -> 'payload' -> 'days' -> 0 ? 'day_index' and not (v_list -> 'payload' -> 'days' -> 0 ? 'id')
         and not (v_list -> 'payload' -> 'days' -> 0 -> 'exercises' -> 0 ? 'weight_kg'), '5g: el payload no trae ids ni cargas';
  assert (select array_agg(a) from unnest((select proargnames from pg_proc where proname = 'list_routine_publications')) a
          where a in ('owner_id', 'routine_id', 'user_id')) is null, '5h: la lista no declara owner_id';
  assert pg_temp.intenta($q$ select public.publish_routine((select val::uuid from ctx where k = 'r_effort'), array['email'], '', null) $q$) like '22023%', '5i: campo email';
  assert pg_temp.intenta($q$ select public.publish_routine((select val::uuid from ctx where k = 'r_effort'), array['edad', null], '', null) $q$) like '22023%', '5j: elemento nulo';
  assert pg_temp.intenta($q$ select public.publish_routine((select val::uuid from ctx where k = 'r_effort'), array['full_name'], '', null) $q$) like '22023%', '5k: nombre real';
  assert pg_temp.intenta($q$ select public.publish_routine((select val::uuid from ctx where k = 'r_effort'), '{}', repeat('x', 501), null) $q$) like '22023%', '5l: descripción de 501';
  assert pg_temp.intenta($q$ select public.publish_routine((select val::uuid from ctx where k = 'r_effort'), '{}', '', repeat('x', 41)) $q$) like '22023%', '5m: alias de 41';
  -- Sin campos y sin alias: anónimo y snapshot vacío.
  v_pub2 := public.publish_routine(v_r2, '{}', null);
  select creator_snapshot, alias into v_snap, v from public.list_routine_publications() where id = v_pub2;
  assert v_snap = '{}'::jsonb and v = 'Anónimo', '5n: anónimo y vacío';
  -- Republicar actualiza (no duplica) y cambia la instantánea.
  assert public.publish_routine(v_r1, array['sexo', 'nivel', 'embarazo'], 'Nueva descripción', 'Ana B') = v_pub, '5o: republicar devuelve la misma publicación';
  assert (select count(*) from public.list_routine_publications() where mine) = 2, '5p: sigue habiendo 2 propias';
  select creator_snapshot into v_snap from public.list_routine_publications() where id = v_pub;
  assert (select array_agg(k order by k) from jsonb_object_keys(v_snap) k) = array['embarazo', 'nivel', 'sexo'] and v_snap ->> 'sexo' = 'femenino'
     and v_snap ->> 'nivel' = 'intermedio' and v_snap ->> 'embarazo' = 'no', '5q: snapshot nuevo: ' || v_snap::text;
  -- Una rutina con ejercicio propio no se publica.
  v_own_routine := public.save_routine(pg_temp.rutina('Con propio', false, array['Standing_Military_Press']));
  reset role;
  insert into public.routine_exercises (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds)
  select d.id, 'own_aa-propio', 2, 3, 8, 12, 60 from public.routine_days d where d.routine_id = v_own_routine;
  perform pg_temp.u('aa');
  v := pg_temp.intenta('select public.publish_routine(''' || v_own_routine || ''', ''{}'', '''', null)');
  assert v like 'DG001%', '5r: ejercicio propio: ' || v;
  reset role;

  -- Aislamiento: Beto ve la publicación (mine = false), no el owner_id, y no puede tocarla.
  perform pg_temp.u('ab');
  select to_jsonb(l) into v_list from public.list_routine_publications() l where l.id = v_pub;
  assert v_list is not null and not (v_list ->> 'mine')::boolean, '5s: Beto ve la publicación de Ana como ajena';
  assert not (v_list ? 'owner_id') and v_list::text not like '%00000000-0000-4000-a000-0000000000aa%', '5t: Beto ve el owner_id';
  assert (select count(*) from public.routine_publications) = 0, '5u: Beto lee filas de la tabla (solo las propias)';
  assert pg_temp.intenta('select owner_id from public.routine_publications where id = ''' || v_pub || '''') = 'sin error'
     and (select count(*) from public.routine_publications where id = v_pub) = 0, '5v: owner_id ajeno visible';
  assert pg_temp.intenta('update public.routine_publications set alias = ''x''') like '42501%', '5v2: UPDATE directo';
  assert pg_temp.intenta('delete from public.routine_publications') like '42501%', '5v3: DELETE directo';
  assert pg_temp.intenta($q$ insert into public.routine_publications (owner_id, name, payload) values (auth.uid(), 'x', '{}') $q$) like '42501%', '5w: INSERT directo';
  assert pg_temp.intenta('select count(*) from public.routine_publications') = 'sin error', '5w2: lectura propia';
  assert pg_temp.intenta('select public.unpublish_routine(''' || v_pub || ''')') like 'P0002%', '5x: Beto despublica la de Ana';
  assert pg_temp.intenta('select public.publish_routine(''' || v_r1 || ''', ''{}'', '''', null)') like 'P0002%', '5y: Beto publica la rutina de Ana';
  reset role;
  perform pg_temp.anonimo();
  assert pg_temp.intenta('select * from public.list_routine_publications()') like '42501%', '5z: anon lista';
  assert pg_temp.intenta('select public.copy_published_routine(''' || v_pub || ''')') like '42501%', '5za: anon copia';
  assert pg_temp.intenta('select public.publish_routine(''' || v_r1 || ''', ''{}'', '''', null)') like '42501%', '5zb: anon publica';
  reset role;
  assert (select count(*) from public.routine_publications) = 2, '5zc: la publicación sigue intacta';

  -- Copia: Beto (sin restricciones) recibe todo; Caro (rodilla activa) pierde la sentadilla; ninguna se activa.
  perform pg_temp.u('ab');
  v_copy := public.copy_published_routine(v_pub);
  assert jsonb_array_length(v_copy -> 'omitted') = 0, '5zd: Beto no omite nada: ' || v_copy::text;
  assert (select count(*) from public.routine_exercises e join public.routine_days d on d.id = e.day_id
          where d.routine_id = (v_copy ->> 'routine_id')::uuid) = 3, '5ze: Beto recibe los 3 ejercicios';
  assert (select user_id = pg_temp.uid('ab') and not is_active and require_effort and shared_from is null
          from public.routines where id = (v_copy ->> 'routine_id')::uuid), '5zf: rutina de Beto, inactiva, con esfuerzo';
  reset role;
  perform pg_temp.u('ac');
  v_copy := public.copy_published_routine(v_pub);
  assert v_copy -> 'omitted' ? 'Barbell_Squat' and not (v_copy -> 'omitted' ? 'Standing_Military_Press'), '5zg: omite la sentadilla: ' || v_copy::text;
  assert v_copy -> 'omitted_codes' -> 0 ->> 'code' = 'CONTRA_LESION', '5zh: motivo';
  assert not exists (select 1 from public.routine_exercises e join public.routine_days d on d.id = e.day_id
                     where d.routine_id = (v_copy ->> 'routine_id')::uuid and e.exercise_id = 'Barbell_Squat'), '5zi: la sentadilla no se copia';
  assert (select count(*) from public.routine_exercises e join public.routine_days d on d.id = e.day_id
          where d.routine_id = (v_copy ->> 'routine_id')::uuid) = 3 - jsonb_array_length(v_copy -> 'omitted'), '5zj: lo demás se copia';
  assert pg_temp.intenta('select public.copy_published_routine(gen_random_uuid())') like 'P0002%', '5zk: publicación inexistente';
  reset role;

  -- Cuota de 20 publicaciones por persona.
  alter table public.routine_publications disable trigger quota_routine_publications;
  insert into public.routine_publications (owner_id, alias, name, payload)
  select pg_temp.uid('aa'), 'Relleno', 'Relleno ' || g, '{}' from generate_series(1, 18) g;
  alter table public.routine_publications enable trigger quota_routine_publications;
end;
$$;

do $$
declare v text; v_r3 uuid;
begin
  perform pg_temp.u('aa');
  v_r3 := public.save_routine(pg_temp.rutina('Tercera', false, array['Standing_Military_Press']));
  reset role;
  perform pg_temp.u('aa');
  -- Ana tiene 2 publicaciones propias reales + 18 de relleno = 20: la 21.ª se rechaza.
  assert (select count(*) from public.list_routine_publications() where mine) = 20, '5zl: Ana debía tener 20 publicaciones';
  v := pg_temp.intenta('select public.publish_routine(''' || v_r3 || ''', ''{}'', '''', null)');
  assert v like 'DG010%', '5zm: la publicación 21 debía rechazarse: ' || v;
  -- Republicar una existente no cuenta como nueva.
  assert public.publish_routine((select val::uuid from ctx where k = 'r_effort'), '{}', '', null) is not null, '5zn: republicar con el cupo lleno';
  -- Despublicar libera cupo.
  perform public.unpublish_routine((select val::uuid from ctx where k = 'pub_a'));
  assert (select count(*) from public.list_routine_publications() where mine) = 19, '5zo: despublicar libera cupo';
  assert pg_temp.intenta('select public.unpublish_routine(''' || (select val from ctx where k = 'pub_a') || ''')') like 'P0002%', '5zp: despublicar dos veces';
  reset role;
end;
$$;

-- Copia con la cuenta al tope de rutinas (50).
do $$
declare v text;
begin
  insert into public.routines (user_id, name, is_active) select pg_temp.uid('ad'), 'R' || g, false from generate_series(1, 50) g;
  perform pg_temp.u('ad');
  v := pg_temp.intenta('select public.copy_published_routine((select id from public.list_routine_publications() limit 1))');
  assert v like '22023%', '5zq: con 50 rutinas no se copia: ' || v;
  reset role;
end;
$$;

-- =====================================================================================
-- 5b. Autorización de un profesional (exercise_clearances)
-- =====================================================================================
do $$
declare v text; v_r uuid; v_p uuid; v_copy jsonb;
begin
  -- Sin autorización sigue bloqueando (CONTRA_LESION) en save_routine; el generador no se consulta en el servidor.
  perform pg_temp.u('ac');
  v := pg_temp.intenta($q$ select public.save_routine(pg_temp.rutina('Con sentadilla', false, array['Barbell_Squat'])) $q$);
  assert v like '22023%CONTRA_LESION%', '8a: sin autorización debía bloquear: ' || v;
  assert exists (select 1 from public.exercise_block_reasons('Barbell_Squat') where code = 'CONTRA_LESION'), '8b: razones sin autorización';
  assert pg_temp.intenta($q$ select public.grant_exercise_clearance('No_Existe', null) $q$) like 'P0002%', '8c: ejercicio inexistente';
  assert pg_temp.intenta($q$ select public.grant_exercise_clearance('own_ab-secreto', null) $q$) like 'P0002%', '8d: ejercicio propio ajeno';
  assert pg_temp.intenta($q$ select public.grant_exercise_clearance('Barbell_Squat', repeat('x', 201)) $q$) like '22023%', '8e: nota de 201';
  assert pg_temp.intenta($q$ insert into public.exercise_clearances (exercise_id) values ('Barbell_Squat') $q$) like '42501%', '8f: INSERT directo';
  perform public.grant_exercise_clearance('Barbell_Squat', 'Visto bueno de mi kinesiólogo');
  perform public.grant_exercise_clearance('Barbell_Squat', 'Nota nueva');
  assert (select count(*) from public.exercise_clearances where revoked_at is null) = 1, '8g: una sola activa';
  assert (select note from public.exercise_clearances where revoked_at is null) = 'Nota nueva', '8h: la nota se actualiza';
  assert not exists (select 1 from public.exercise_block_reasons('Barbell_Squat')), '8i: con autorización no hay razones';
  v_r := public.save_routine(pg_temp.rutina('Con sentadilla', false, array['Barbell_Squat', 'Standing_Military_Press']));
  assert (select count(*) from public.routine_exercises e join public.routine_days d on d.id = e.day_id where d.routine_id = v_r) = 2, '8j: guardó la sentadilla';
  assert pg_temp.intenta($q$ select public.save_routine(pg_temp.rutina('X', false, array['Natural_Glute_Ham_Raise'])) $q$) like '22023%', '8k: otro ejercicio sigue bloqueado';
  perform public.update_routine(v_r, pg_temp.rutina('Con sentadilla', false, array['Barbell_Squat']));
  v_p := public.publish_routine(v_r, '{}', '', 'Caro');
  insert into ctx values ('pub_caro', v_p::text);
  reset role;

  perform pg_temp.u('af');
  assert (select count(*) from public.exercise_clearances) = 0, '8l: Fer ve autorizaciones de Caro';
  assert pg_temp.intenta($q$ insert into public.exercise_clearances (user_id, exercise_id) values ('00000000-0000-4000-a000-0000000000af', 'Barbell_Squat') $q$) like '42501%', '8m: INSERT directo propio';
  assert pg_temp.intenta($q$ update public.exercise_clearances set revoked_at = now() $q$) like '42501%', '8n: UPDATE directo';
  assert pg_temp.intenta($q$ select public.save_routine(pg_temp.rutina('Fer', false, array['Barbell_Squat'])) $q$) like '22023%CONTRA_LESION%', '8o: la autorización de Caro no sirve a Fer';
  assert exists (select 1 from public.exercise_block_reasons('Barbell_Squat')), '8p: razones de Fer';
  v_copy := public.copy_published_routine(v_p);
  assert v_copy -> 'omitted' ? 'Barbell_Squat', '8q: Fer no hereda la autorización de Caro: ' || v_copy::text;
  reset role;
  perform pg_temp.u('ac');
  v_copy := public.copy_published_routine(v_p);
  assert not (v_copy -> 'omitted' ? 'Barbell_Squat'), '8r: Caro conserva la sentadilla con su autorización: ' || v_copy::text;
  perform public.revoke_exercise_clearance('Barbell_Squat');
  perform public.revoke_exercise_clearance('Barbell_Squat');
  perform public.revoke_exercise_clearance('Standing_Military_Press');
  assert pg_temp.intenta($q$ select public.save_routine(pg_temp.rutina('Otra', false, array['Barbell_Squat'])) $q$) like '22023%CONTRA_LESION%', '8s: revocada vuelve a bloquear';
  assert exists (select 1 from public.exercise_block_reasons('Barbell_Squat')), '8t: razones tras revocar';
  perform public.grant_exercise_clearance('Barbell_Squat', null);
  assert (select count(*) from public.exercise_clearances) = 1, '8u: reactivar reutiliza la fila';
  perform public.revoke_exercise_clearance('Barbell_Squat');
  reset role;
  assert exists (select 1 from public.audit_log where table_name = 'exercise_clearances' and action = 'UPDATE'
                 and owner_id = pg_temp.uid('ac')), '8v: la revocación queda en audit_log';

  perform pg_temp.anonimo();
  assert pg_temp.intenta($q$ select public.grant_exercise_clearance('Barbell_Squat', null) $q$) like '42501%', '8w: anon otorga';
  assert pg_temp.intenta($q$ select public.revoke_exercise_clearance('Barbell_Squat') $q$) like '42501%', '8x: anon revoca';
  assert pg_temp.intenta('select count(*) from public.exercise_clearances') like '42501%', '8y: anon lee';
  reset role;

  alter table public.exercise_clearances disable trigger quota_exercise_clearances;
  insert into public.exercise_clearances (user_id, exercise_id, revoked_at)
  select pg_temp.uid('aa'), 'Barbell_Squat', now() from generate_series(1, 299);
  alter table public.exercise_clearances enable trigger quota_exercise_clearances;
  perform pg_temp.u('aa');
  perform public.grant_exercise_clearance('Standing_Military_Press', null);
  v := pg_temp.intenta($q$ select public.grant_exercise_clearance('Bent_Over_Barbell_Row', null) $q$);
  assert v like 'DG010%', '8z: la autorización 301 debía rechazarse: ' || v;
  assert jsonb_array_length(public.export_my_data() -> 'exercise_clearances') >= 1
     and not exists (select 1 from jsonb_array_elements(public.export_my_data() -> 'exercise_clearances') x where x ? 'user_id'), '8za: exportación';
  reset role;
end;
$$;

-- =====================================================================================
-- 5c. Auditoría de la 031 (M-1, M-3, L-2, L-3, L-4)
-- =====================================================================================
do $$
declare v text; v_t1 timestamptz; v_snap jsonb; v_a uuid[]; v_b uuid[]; n int; v_r uuid := (select val::uuid from ctx where k = 'r_effort');
begin
  -- Datos de Gabi (embarazada, SIN consentimiento) y de Hana (posparto, con consentimiento).
  insert into public.health_profiles (user_id, pregnancy_status, consent_health_data) values (pg_temp.uid('b1'), 'embarazada', false);
  insert into public.health_profiles (user_id, pregnancy_status, consent_health_data) values (pg_temp.uid('b2'), 'posparto', true);

  -- M-1: sin consentimiento de datos de salud no se publica (DG012), con o sin perfil de salud.
  perform pg_temp.u('b1');
  v := pg_temp.intenta('select public.publish_routine(gen_random_uuid(), ''{}'', '''', null)');
  assert v like 'DG012%', '9a: consent_health_data = false: ' || v;
  reset role;
  perform pg_temp.u('ae');
  v := pg_temp.intenta('select public.publish_routine(gen_random_uuid(), ''{}'', '''', null)');
  assert v like 'DG012%', '9b: sin perfil de salud: ' || v;
  reset role;
  -- Retirar el consentimiento también bloquea a quien ya publicó.
  update public.health_profiles set consent_health_data = false where user_id = pg_temp.uid('aa');
  perform pg_temp.u('aa');
  v := pg_temp.intenta('select public.publish_routine((select val::uuid from ctx where k = ''r_effort''), ''{}'', '''', null)');
  assert v like 'DG012%', '9c: consentimiento retirado: ' || v;
  reset role;
  update public.health_profiles set consent_health_data = true where user_id = pg_temp.uid('aa');

  -- M-1: edad, peso y estatura en rangos de 5; los bordes caen en su rango.
  update public.profiles set weight_kg = 84.9, height_cm = 170.0 where id = pg_temp.uid('aa');
  perform pg_temp.u('aa');
  perform public.publish_routine(v_r, array['edad', 'peso', 'estatura', 'sexo'], 'Rangos', 'Ana C');
  select creator_snapshot into v_snap from public.list_routine_publications() where mine and alias = 'Ana C';
  assert v_snap ->> 'peso_kg' = '80-84' and v_snap ->> 'estatura_cm' = '170-174' and v_snap ->> 'edad' = '30-34',
    '9d: rangos en el borde: ' || v_snap::text;
  assert v_snap::text not like '%84.9%' and v_snap::text not like '%170.0%', '9e: sin valores exactos';
  reset role;
  update public.profiles set weight_kg = 85, height_cm = 169.9 where id = pg_temp.uid('aa');
  perform pg_temp.u('aa');
  perform public.publish_routine(v_r, array['peso', 'estatura'], 'Rangos', 'Ana C');
  select creator_snapshot into v_snap from public.list_routine_publications() where mine and alias = 'Ana C';
  assert v_snap ->> 'peso_kg' = '85-89' and v_snap ->> 'estatura_cm' = '165-169', '9f: 85 kg y 169,9 cm: ' || v_snap::text;
  reset role;

  -- L-2: caracteres Unicode de formato y alias que imitan a la app.
  perform pg_temp.u('aa');
  v := pg_temp.intenta($q$ select public.publish_routine((select val::uuid from ctx where k = 'r_effort'), '{}', '', E'Ana\u200B') $q$);
  assert v like '22023%', '9h: alias con espacio de ancho cero: ' || v;
  v := pg_temp.intenta($q$ select public.publish_routine((select val::uuid from ctx where k = 'r_effort'), '{}', '', E'\u202Eana') $q$);
  assert v like '22023%', '9i: alias con inversión de dirección: ' || v;
  v := pg_temp.intenta($q$ select public.publish_routine((select val::uuid from ctx where k = 'r_effort'), '{}', E'hola\uFEFFmundo', null) $q$);
  assert v like '22023%', '9j: descripción con BOM: ' || v;
  v := pg_temp.intenta($q$ select public.publish_routine((select val::uuid from ctx where k = 'r_effort'), '{}', E'a\u2066b', null) $q$);
  assert v like '22023%', '9k: descripción con aislamiento bidireccional: ' || v;
  foreach v in array array['Dinovance', 'DiNoVáNcE', 'Dínovance', 'Soporte', 'ADMIN', 'Equipo Oficial', 'admin_ana', 'Oficiál'] loop
    assert pg_temp.intenta(format('select public.publish_routine((select val::uuid from ctx where k = ''r_effort''), ''{}'', '''', %L)', v)) like '22023%',
      '9l: alias suplantador permitido: ' || v;
  end loop;
  -- Nombres normales con tildes y ñ siguen permitidos (los emojis ya no: 034, solo letras latinas).
  perform public.publish_routine(v_r, '{}', 'Con tildes: ñandú, café', 'María José Muñoz');
  assert (select alias from public.list_routine_publications() where mine and description like 'Con tildes%') = 'María José Muñoz', '9m: alias normal';
  reset role;

  -- L-4: republicar sin cambios no mueve la publicación; con cambios, sí.
  update public.routine_publications set updated_at = now() - interval '5 days' where owner_id = pg_temp.uid('aa') and routine_id = v_r;
  perform pg_temp.u('aa');
  perform public.publish_routine(v_r, '{}', 'Con tildes: ñandú, café', 'María José Muñoz');
  select updated_at into v_t1 from public.routine_publications where routine_id = v_r;
  assert v_t1 < now() - interval '4 days', '9n: republicar igual no debe tocar updated_at: ' || v_t1::text;
  perform public.publish_routine(v_r, '{}', 'Otra descripción', 'María José Muñoz');
  select updated_at into v_t1 from public.routine_publications where routine_id = v_r;
  assert v_t1 >= now() - interval '1 minute', '9o: republicar con cambios sí actualiza: ' || v_t1::text;

  -- L-4: paginación de list_routine_publications.
  assert (select count(*) from public.list_routine_publications(5, 0)) = 5, '9p: página de 5';
  select array_agg(id order by id) into v_a from public.list_routine_publications(5, 0);
  select array_agg(id order by id) into v_b from public.list_routine_publications(5, 5);
  assert cardinality(v_b) = 5 and not (v_a && v_b), '9q: las páginas no se solapan';
  select count(*) into n from public.list_routine_publications(100, 0);
  assert (select count(*) from public.list_routine_publications(100, n)) = 0, '9r: pasada la última página no hay filas';
  assert (select count(*) from public.list_routine_publications()) = least(n, 50), '9s: por defecto 50';
  assert pg_temp.intenta('select * from public.list_routine_publications(0, 0)') like '22023%', '9t: límite 0';
  assert pg_temp.intenta('select * from public.list_routine_publications(101, 0)') like '22023%', '9u: límite 101';
  assert pg_temp.intenta('select * from public.list_routine_publications(10, -1)') like '22023%', '9v: desplazamiento negativo';
  assert pg_temp.intenta('select * from public.list_routine_publications(null, 0)') like '22023%', '9w: límite nulo';
  reset role;

  -- L-3: las altas de publicaciones y autorizaciones quedan en audit_log, sin contenido de salud.
  assert exists (select 1 from public.audit_log where action = 'INSERT' and table_name = 'routine_publications' and owner_id = pg_temp.uid('aa')),
    '9x: alta de publicación sin auditar';
  assert exists (select 1 from public.audit_log where action = 'INSERT' and table_name = 'exercise_clearances' and owner_id = pg_temp.uid('ac')),
    '9y: alta de autorización sin auditar';
  assert not exists (select 1 from public.audit_log where action = 'INSERT' and table_name in ('routine_publications', 'exercise_clearances')
                     and (new_data ?| array['note', 'payload', 'description', 'creator_snapshot'])), '9z: la auditoría guarda contenido de salud';
  assert (select new_data -> 'redacted_columns' from public.audit_log where action = 'INSERT' and table_name = 'exercise_clearances' limit 1) = '["note"]'::jsonb,
    '9za: se declara lo omitido';
  perform pg_temp.u('ab');
  assert (select count(*) from public.audit_log where action = 'INSERT') = 0, '9zb: Beto ve auditoría ajena';
  assert pg_temp.intenta($q$ insert into public.audit_log (owner_id, table_name, row_id, action, old_data) values (auth.uid(), 'x', '1', 'INSERT', '{}') $q$) like '42501%', '9zc: audit_log no se escribe directamente';
  reset role;
  -- Tope: con 1.000 altas auditadas en 24 h solo queda una marca por día.
  insert into public.audit_log (owner_id, table_name, row_id, action, old_data)
  select pg_temp.uid('b2'), 'relleno', g::text, 'INSERT', '{}' from generate_series(1, 1000) g;
  perform pg_temp.u('b2');
  perform public.grant_exercise_clearance('Leg_Press', null);
  perform public.grant_exercise_clearance('Barbell_Squat', null);
  reset role;
  assert not exists (select 1 from public.audit_log where owner_id = pg_temp.uid('b2') and table_name = 'exercise_clearances'), '9zd: pasado el tope no se audita';
  assert (select count(*) from public.audit_log where owner_id = pg_temp.uid('b2') and table_name = '_audit_cap_insert') = 1, '9ze: una sola marca por día';

  -- M-3: embarazo y posparto bloquean colgarse con carga, balísticos, trepar cuerda y lanzamientos.
  perform pg_temp.u('b1');
  for v in select unnest(array['Rope_Climb', 'Weighted_Pull_Ups', 'Ring_Dips', 'Natural_Glute_Ham_Raise', 'One-Arm_Kettlebell_Swings',
                               'DV_Wall_Ball_Thruster', 'Kettlebell_Thruster']) loop
    assert exists (select 1 from public.exercise_block_reasons(v) where code = 'CONTRA_EMBARAZO'), '9zf: embarazo no bloquea ' || v;
  end loop;
  assert pg_temp.intenta($q$ select public.save_routine(pg_temp.rutina('Con cuerda', false, array['Rope_Climb'])) $q$) like '22023%CONTRA_EMBARAZO%', '9zg: save_routine con cuerda';
  reset role;
  perform pg_temp.u('b2');
  for v in select unnest(array['Rope_Climb', 'One-Arm_Kettlebell_Swings', 'DV_Wall_Ball_Thruster', 'Kettlebell_Thruster']) loop
    assert exists (select 1 from public.exercise_block_reasons(v) where code = 'CONTRA_CONDICION'), '9zh: posparto no bloquea ' || v;
  end loop;
  for v in select unnest(array['Weighted_Pull_Ups', 'Ring_Dips', 'Natural_Glute_Ham_Raise']) loop
    assert not exists (select 1 from public.exercise_block_reasons(v)), '9zi: posparto bloquea de más ' || v;
  end loop;
  reset role;
  perform pg_temp.u('aa');
  for v in select unnest(array['Rope_Climb', 'One-Arm_Kettlebell_Swings', 'DV_Wall_Ball_Thruster', 'Weighted_Pull_Ups']) loop
    assert not exists (select 1 from public.exercise_block_reasons(v) where code in ('CONTRA_EMBARAZO', 'CONTRA_CONDICION')), '9zj: sin embarazo no debe bloquear ' || v;
  end loop;
  reset role;
  -- Las reglas viven en safety_rules (la 031 solo agrega 2 filas a las de la 020).
  assert (select count(*) from public.safety_rules where rule in ('embarazo', 'posparto') and kind = 'nombre_regex'
          and (value like '%rope climb%')) = 2, '9zk: reglas de la 031 en safety_rules';

  -- L-1: curar no relaja; los equivalentes quedan igual de bloqueados (lesión activa en la zona).
  assert (select count(*) from public.exercise_contraindications where (exercise_id, body_area) in (
    ('V-Bar_Pulldown', 'hombro'), ('EZ-Bar_Skullcrusher', 'muneca'), ('Front_Barbell_Squat', 'tobillo'),
    ('DV_Football_Bar_Overhead_Press', 'muneca'), ('DV_Football_Bar_Overhead_Press', 'cuello'),
    ('DV_Football_Bar_Overhead_Press', 'espalda_baja'))) = 6, '9zl: contraindicaciones manuales de la auditoría';
end;
$$;

-- =====================================================================================
-- 6. Exportación y borrado de cuenta
-- =====================================================================================
do $$
declare e jsonb; v_r uuid; n int;
begin
  perform pg_temp.u('aa');
  e := public.export_my_data();
  assert jsonb_array_length(e -> 'exercise_one_rm') >= 1, '6a: la exportación trae el 1RM';
  assert not exists (select 1 from jsonb_array_elements(e -> 'exercise_one_rm') x where x ? 'user_id'), '6b: sin user_id';
  assert jsonb_array_length(e -> 'routine_publications') >= 1
     and not exists (select 1 from jsonb_array_elements(e -> 'routine_publications') x where x ? 'owner_id'), '6c: publicaciones sin owner_id';
  assert exists (select 1 from jsonb_array_elements(e -> 'workouts') w where w ->> 'mobility_status' = 'omitida' and (w ->> 'available_minutes')::int = 45), '6d: workouts con movilidad y tiempo';
  assert exists (select 1 from jsonb_array_elements(e -> 'routines') r where (r ->> 'require_effort')::boolean), '6e: rutinas con require_effort';
  assert e -> 'health_profile' ->> 'effort_scale' = 'rir', '6f: perfil con effort_scale';
  reset role;
  perform pg_temp.u('ab');
  e := public.export_my_data();
  assert jsonb_array_length(e -> 'exercise_one_rm') = 0 and jsonb_array_length(e -> 'routine_publications') = 0, '6g: Beto exporta lo de Ana';
  reset role;

  -- Borrar la cuenta borra sus publicaciones y marcas (Gus acepta primero el consentimiento: sin él no publica).
  insert into public.health_profiles (user_id, consent_health_data) values (pg_temp.uid('ae'), true) on conflict (user_id) do update set consent_health_data = true;
  perform pg_temp.u('ae');
  v_r := public.save_routine(pg_temp.rutina('Gus', false, array['Standing_Military_Press']));
  perform public.publish_routine(v_r, '{}', '', 'Gus');
  insert into public.exercise_one_rm (exercise_id, kg) values ('Barbell_Squat', 80);
  perform public.delete_my_account();
  reset role;
  assert not exists (select 1 from public.routine_publications where alias = 'Gus'), '6h: la publicación sobrevive al borrado de cuenta';
  assert not exists (select 1 from public.exercise_one_rm where user_id = pg_temp.uid('ae')), '6i: el 1RM sobrevive al borrado';
end;
$$;

-- Funciones SECURITY DEFINER: search_path vacío y sin EXECUTE para anon.
do $$
declare f text;
begin
  for f in select unnest(array['publish_routine', 'unpublish_routine', 'list_routine_publications', 'copy_published_routine', 'grant_exercise_clearance', 'revoke_exercise_clearance']) loop
    assert (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = f), '7a: ' || f;
    assert not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                       where n.nspname = 'public' and p.proname = f and has_function_privilege('anon', p.oid, 'execute')), '7b: anon ejecuta ' || f;
  end loop;
  assert not has_function_privilege('authenticated', 'public._routine_structure(uuid)', 'execute'), '7c: función interna expuesta';
end;
$$;

select 'OK: pruebas de biblioteca, 1RM, esfuerzo y movilidad (031) superadas' as resultado;
rollback;
