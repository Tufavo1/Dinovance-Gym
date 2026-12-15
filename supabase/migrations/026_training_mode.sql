-- Modos de entrenamiento "básico" y "avanzado" (Parte C, etapa 1). Es seguro ejecutarla más de una vez.
-- Reversa: migrations/down/026_training_mode.down.sql
--
-- health_profiles.training_mode ('basico' | 'avanzado'): solo cambia la interfaz y qué se puede editar; el
-- motor, las validaciones y los límites son los mismos en ambos modos.
--  * Filas existentes -> 'avanzado' (ya veían todo); filas nuevas -> 'basico' (default).
--  * RLS: sin cambios. health_profiles solo tiene la política "propio" (user_id = auth.uid()); ninguna
--    función ni vista expone esta tabla a la pareja (la pareja solo ve lo que entregan share_routine_with_partner
--    y my_partner, que no leen health_profiles). Por tanto cada persona lee y cambia solo su modo, y el de
--    cada miembro de la pareja es independiente.
--  * export_my_data (to_jsonb(h)) lo incluye sin cambios; delete_my_account lo borra por la cascada del
--    usuario; handle_new_user no toca health_profiles.
--  * save_onboarding: acepta 'training_mode' (texto) y lo guarda SOLO al crear el perfil (por defecto 'basico');
--    al reeditar un perfil existente se ignora, para no pisar el modo elegido. Cambiar de modo después es una
--    actualización directa de la columna (ProfileService.setTrainingMode), que no toca nada más.

-- ---------- 1. Columna ----------
-- add column con default 'avanzado' rellena las filas existentes; luego el default de las nuevas pasa a 'basico'.
alter table public.health_profiles add column if not exists training_mode text not null default 'avanzado';
alter table public.health_profiles alter column training_mode set default 'basico';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'health_profiles_training_mode_check'
                 and conrelid = 'public.health_profiles'::regclass) then
    alter table public.health_profiles
      add constraint health_profiles_training_mode_check check (training_mode in ('basico', 'avanzado'));
  end if;
end;
$$;

-- ---------- 2. save_onboarding: igual que en 019 más training_mode (solo al crear) ----------
create or replace function public.save_onboarding(p_health jsonb, p_injuries jsonb default null)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_key text;
  v_type text;
  v_inj jsonb;
  v_year numeric;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if p_health is null or jsonb_typeof(p_health) <> 'object' or pg_column_size(p_health) > 20000 then
    raise exception 'Cuestionario no válido' using errcode = '22023';
  end if;
  if p_injuries is not null and (jsonb_typeof(p_injuries) <> 'array' or jsonb_array_length(p_injuries) > 30) then
    raise exception 'Lista de lesiones no válida' using errcode = '22023';
  end if;

  -- Tipos de cada campo (null siempre se acepta; los CHECK de la tabla validan los valores).
  for v_key, v_type in
    select * from (values
      ('experience', 'string'), ('days_per_week', 'number'), ('session_minutes', 'number'),
      ('places', 'array'), ('goal', 'string'), ('secondary_goals', 'array'), ('focus_areas', 'array'),
      ('goal_detail', 'string'), ('sports', 'array'), ('training_styles', 'array'),
      ('training_styles_other', 'string'), ('place_equipment', 'object'), ('last_trained', 'string'),
      ('past_activities', 'array'), ('activity_level', 'string'), ('sleep_hours', 'string'),
      ('pregnancy_status', 'string'), ('training_approach', 'string'), ('nutrition_phase', 'string'),
      ('stress_level', 'string'), ('training_mode', 'string'), ('strength_marks', 'object'), ('muscle_frequency', 'object'),
      ('has_medical_condition', 'boolean'), ('medical_notes', 'string'), ('consent_health_data', 'boolean')
    ) as x(k, t)
  loop
    if jsonb_typeof(p_health -> v_key) not in (v_type, 'null') then
      raise exception 'Campo no válido: %', v_key using errcode = '22023';
    end if;
    if v_type = 'array' and jsonb_typeof(p_health -> v_key) = 'array' and (
      jsonb_array_length(p_health -> v_key) > 30
      or exists (
        select 1 from jsonb_array_elements(p_health -> v_key) as e
        where jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') > 100
      )
    ) then
      raise exception 'Lista no válida: %', v_key using errcode = '22023';
    end if;
  end loop;
  if pg_column_size(p_health -> 'place_equipment') > 8000 then
    raise exception 'Equipamiento no válido' using errcode = '22023';
  end if;

  insert into public.health_profiles as h (
    user_id, experience, days_per_week, session_minutes, places, goal, secondary_goals, focus_areas,
    goal_detail, sports, training_styles, training_styles_other, place_equipment, last_trained,
    past_activities, activity_level, sleep_hours, pregnancy_status, training_approach, nutrition_phase,
    stress_level, training_mode, strength_marks, muscle_frequency, has_medical_condition, medical_notes,
    consent_health_data, consent_at
  )
  values (
    v_me,
    p_health ->> 'experience',
    (p_health ->> 'days_per_week')::smallint,
    (p_health ->> 'session_minutes')::smallint,
    array(select jsonb_array_elements_text(coalesce(p_health -> 'places', '[]'))),
    p_health ->> 'goal',
    array(select jsonb_array_elements_text(coalesce(p_health -> 'secondary_goals', '[]'))),
    array(select jsonb_array_elements_text(coalesce(p_health -> 'focus_areas', '[]'))),
    p_health ->> 'goal_detail',
    array(select jsonb_array_elements_text(coalesce(p_health -> 'sports', '[]'))),
    array(select jsonb_array_elements_text(coalesce(p_health -> 'training_styles', '[]'))),
    p_health ->> 'training_styles_other',
    coalesce(nullif(p_health -> 'place_equipment', 'null'), '{}'::jsonb),
    p_health ->> 'last_trained',
    array(select jsonb_array_elements_text(coalesce(p_health -> 'past_activities', '[]'))),
    p_health ->> 'activity_level',
    p_health ->> 'sleep_hours',
    coalesce(p_health ->> 'pregnancy_status', 'no'),
    p_health ->> 'training_approach',
    p_health ->> 'nutrition_phase',
    p_health ->> 'stress_level',
    coalesce(p_health ->> 'training_mode', 'basico'),
    coalesce(nullif(p_health -> 'strength_marks', 'null'), '{}'::jsonb),
    coalesce(nullif(p_health -> 'muscle_frequency', 'null'), '{}'::jsonb),
    coalesce((p_health ->> 'has_medical_condition')::boolean, false),
    p_health ->> 'medical_notes',
    coalesce((p_health ->> 'consent_health_data')::boolean, false),
    now()
  )
  on conflict (user_id) do update set
    experience            = case when p_health ? 'experience' then excluded.experience else h.experience end,
    days_per_week         = case when p_health ? 'days_per_week' then excluded.days_per_week else h.days_per_week end,
    session_minutes       = case when p_health ? 'session_minutes' then excluded.session_minutes else h.session_minutes end,
    places                = case when p_health ? 'places' then excluded.places else h.places end,
    goal                  = case when p_health ? 'goal' then excluded.goal else h.goal end,
    secondary_goals       = case when p_health ? 'secondary_goals' then excluded.secondary_goals else h.secondary_goals end,
    focus_areas           = case when p_health ? 'focus_areas' then excluded.focus_areas else h.focus_areas end,
    goal_detail           = case when p_health ? 'goal_detail' then excluded.goal_detail else h.goal_detail end,
    sports                = case when p_health ? 'sports' then excluded.sports else h.sports end,
    training_styles       = case when p_health ? 'training_styles' then excluded.training_styles else h.training_styles end,
    training_styles_other = case when p_health ? 'training_styles_other' then excluded.training_styles_other else h.training_styles_other end,
    place_equipment       = case when p_health ? 'place_equipment' then excluded.place_equipment else h.place_equipment end,
    last_trained          = case when p_health ? 'last_trained' then excluded.last_trained else h.last_trained end,
    past_activities       = case when p_health ? 'past_activities' then excluded.past_activities else h.past_activities end,
    activity_level        = case when p_health ? 'activity_level' then excluded.activity_level else h.activity_level end,
    sleep_hours           = case when p_health ? 'sleep_hours' then excluded.sleep_hours else h.sleep_hours end,
    pregnancy_status      = case when p_health ? 'pregnancy_status' then excluded.pregnancy_status else h.pregnancy_status end,
    training_approach     = case when p_health ? 'training_approach' then excluded.training_approach else h.training_approach end,
    nutrition_phase       = case when p_health ? 'nutrition_phase' then excluded.nutrition_phase else h.nutrition_phase end,
    stress_level          = case when p_health ? 'stress_level' then excluded.stress_level else h.stress_level end,
    strength_marks        = case when p_health ? 'strength_marks' then excluded.strength_marks else h.strength_marks end,
    muscle_frequency      = case when p_health ? 'muscle_frequency' then excluded.muscle_frequency else h.muscle_frequency end,
    has_medical_condition = case when p_health ? 'has_medical_condition' then excluded.has_medical_condition else h.has_medical_condition end,
    medical_notes         = case when p_health ? 'medical_notes' then excluded.medical_notes else h.medical_notes end,
    consent_health_data   = case when p_health ? 'consent_health_data' then excluded.consent_health_data else h.consent_health_data end,
    consent_at            = excluded.consent_at;

  -- Lesiones y cirugías: sin lista no se tocan; con lista se reemplaza completa.
  if p_injuries is null then
    return;
  end if;
  for v_inj in select value from jsonb_array_elements(p_injuries) loop
    if jsonb_typeof(v_inj) <> 'object'
       or jsonb_typeof(v_inj -> 'body_area') is distinct from 'string'
       or jsonb_typeof(v_inj -> 'kind') is distinct from 'string'
       or jsonb_typeof(v_inj -> 'status') not in ('string', 'null')
       or jsonb_typeof(v_inj -> 'year') not in ('number', 'null')
       or jsonb_typeof(v_inj -> 'description') not in ('string', 'null')
       or char_length(v_inj ->> 'description') > 300 then
      raise exception 'Lesión no válida' using errcode = '22023';
    end if;
    v_year := (v_inj ->> 'year')::numeric;
    if v_year is not null and (v_year <> trunc(v_year) or v_year < 1950 or v_year > extract(year from now())) then
      raise exception 'Año de la lesión no válido' using errcode = '22023';
    end if;
  end loop;
  delete from public.injury_records where user_id = v_me;
  insert into public.injury_records (user_id, body_area, kind, status, year, description)
  select v_me, i ->> 'body_area', i ->> 'kind', coalesce(i ->> 'status', 'activa'),
         (i ->> 'year')::smallint, nullif(trim(i ->> 'description'), '')
  from jsonb_array_elements(p_injuries) as i;
end;
$$;

revoke all on function public.save_onboarding(jsonb, jsonb) from public, anon;
grant execute on function public.save_onboarding(jsonb, jsonb) to authenticated;

notify pgrst, 'reload schema';
