-- Contraindicaciones manuales por ejercicio (public.exercise_contraindications) en el núcleo de
-- seguridad: exercise_block_reasons las aplica con una lesión ACTIVA en esa zona. Datos sintéticos;
-- todo termina en ROLLBACK. Uso: scripts/test-db.sh
\set VERBOSITY terse
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values ('00000000-0000-4000-a000-0000000000c6', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'carla.manual@example.test', '{"full_name": "Carla Manual"}');
insert into public.profiles (id, full_name) values ('00000000-0000-4000-a000-0000000000c6', 'Carla Manual')
on conflict (id) do update set full_name = excluded.full_name;

-- Pecho NO es zona de riesgo de la muñeca ni de la regla general: solo la contraindicación manual la bloquea.
insert into public.exercises (id, name, category, level, mechanic, equipment, primary_muscles, secondary_muscles) values
  ('synthetic-manual-press', 'Synthetic Manual Press', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{triceps}'),
  ('synthetic-manual-other', 'Synthetic Manual Other', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{triceps}')
on conflict (id) do nothing;
insert into public.exercise_contraindications (exercise_id, body_area, severity)
values ('synthetic-manual-press', 'tobillo', 'precaucion')
on conflict (exercise_id, body_area) do nothing;

create function pg_temp.carla() returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-4000-a000-0000000000c6', 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-0000000000c6', true);
end;
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;

do $$
declare v_n int; v_id uuid; v_err text;
begin
  perform pg_temp.carla();
  -- Sin lesión: no bloquea.
  select count(*) into v_n from public.exercise_block_reasons('synthetic-manual-press');
  assert v_n = 0, 'bloqueó sin lesión';

  -- Desde la 034 la base exige el consentimiento de salud para guardar lesiones.
  insert into public.health_profiles (user_id, consent_health_data) values ('00000000-0000-4000-a000-0000000000c6', true)
    on conflict (user_id) do update set consent_health_data = true;
  -- Lesión de tobillo CURADA: no bloquea.
  insert into public.injury_records (body_area, kind, status) values ('tobillo', 'lesion', 'recuperada');
  select count(*) into v_n from public.exercise_block_reasons('synthetic-manual-press');
  assert v_n = 0, 'bloqueó con la lesión curada';

  -- Lesión de tobillo ACTIVA: CONTRA_LESION solo para el ejercicio contraindicado.
  update public.injury_records set status = 'activa' where body_area = 'tobillo';
  select count(*) into v_n from public.exercise_block_reasons('synthetic-manual-press') where code = 'CONTRA_LESION';
  assert v_n = 1, format('esperaba CONTRA_LESION, hay %s', v_n);
  select count(*) into v_n from public.exercise_block_reasons('synthetic-manual-other');
  assert v_n = 0, 'bloqueó un ejercicio sin contraindicación';

  -- Y el guardado lo rechaza.
  begin
    v_id := public.save_routine(jsonb_build_object(
      'name', 'Manual', 'goal', 'ganar_musculo', 'days_per_week', 1, 'place', 'otro_gimnasio', 'notes', null,
      'days', jsonb_build_array(jsonb_build_object('day_index', 1, 'name', 'D1', 'estimated_minutes', 30, 'objective', null,
        'exercises', jsonb_build_array(jsonb_build_object('exercise_id', 'synthetic-manual-press',
          'sets', 3, 'reps_min', 8, 'reps_max', 12, 'rest_seconds', 90))))));
    v_err := 'sin error';
  exception when others then v_err := sqlerrm;
  end;
  assert v_err like 'CONTRA_LESION%', format('save_routine debía rechazar con CONTRA_LESION; resultado: %s', v_err);
end;
$$;

select 'OK: contraindicaciones manuales en el núcleo de seguridad' as resultado;
rollback;
