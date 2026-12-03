-- Núcleo de seguridad en la base (ADR-002). Es seguro ejecutarla más de una vez.
-- Reversa: migrations/down/020_safety_validation.down.sql
--
-- Agrega: tabla public.safety_rules (catálogo de contraindicaciones, GENERADO desde
-- src/app/core/safety/contraindications.ts), función public.exercise_block_reasons(text) y la
-- comprobación en insert_routine_exercise (la usan save_routine y replace_day_exercises) y en
-- swap_exercise. Mismas firmas, mismo modo (SECURITY INVOKER) y mismas validaciones previas.
--
-- Compatibilidad: solo agrega objetos y endurece dos funciones existentes; la app desplegada sigue
-- funcionando, salvo que intente guardar un ejercicio contraindicado para la persona (antes pasaba, ahora
-- falla con 'CONTRA_LESION: ...'). No modifica ni borra datos. Sin pérdida de datos.
-- (La tabla se llama safety_rules y no exercise_contraindications porque esa ya existe, con otro uso.)

-- ---------- Catálogo de reglas ----------
create table if not exists public.safety_rules (
  rule  text not null check (rule in ('lesion', 'embarazo', 'posparto', 'riesgo_alto')),
  area  text not null default '',
  kind  text not null check (kind in ('musculo', 'musculo_cirugia', 'musculo_primario', 'categoria', 'patron',
                                      'nombre_regex', 'instruccion_regex', 'equipo_pecho', 'patron_pecho')),
  value text not null,
  primary key (rule, area, kind, value)
);
alter table public.safety_rules enable row level security;
drop policy if exists "catalogo_lectura" on public.safety_rules;
create policy "catalogo_lectura" on public.safety_rules for select to authenticated using (true);
revoke all on public.safety_rules from public, anon;
revoke insert, update, delete, truncate, references, trigger on public.safety_rules from authenticated;
grant select on public.safety_rules to authenticated;

-- BEGIN GENERATED safety_rules (scripts/build-safety-sql.mjs; no editar a mano)
insert into public.safety_rules (rule, area, kind, value) values
  ('lesion', 'abdomen', 'musculo', 'abdominals'),
  ('lesion', 'abdomen', 'patron', 'flexion_columna'),
  ('lesion', 'abdomen', 'patron', 'core_estabilidad'),
  ('lesion', 'abdomen', 'patron', 'flexion_cadera'),
  ('lesion', 'abdomen', 'nombre_regex', 'sit-up|situp|crunch|plank|leg raise|twist|woodchop'),
  ('lesion', 'cadera', 'musculo', 'glutes'),
  ('lesion', 'cadera', 'musculo', 'abductors'),
  ('lesion', 'cadera', 'musculo', 'adductors'),
  ('lesion', 'cadera', 'musculo_cirugia', 'hamstrings'),
  ('lesion', 'cadera', 'musculo_cirugia', 'quadriceps'),
  ('lesion', 'cadera', 'categoria', 'plyometrics'),
  ('lesion', 'cadera', 'categoria', 'olympic weightlifting'),
  ('lesion', 'cadera', 'categoria', 'strongman'),
  ('lesion', 'cadera', 'patron', 'dominante_cadera'),
  ('lesion', 'cadera', 'patron', 'dominante_rodilla'),
  ('lesion', 'cadera', 'patron', 'aduccion_cadera'),
  ('lesion', 'cadera', 'patron', 'abduccion_cadera'),
  ('lesion', 'cadera', 'patron', 'flexion_cadera'),
  ('lesion', 'cadera', 'nombre_regex', 'squat|lunge|deadlift|hip|jump|sprint|abduct|adduct|good morning'),
  ('lesion', 'codo', 'musculo', 'biceps'),
  ('lesion', 'codo', 'musculo', 'triceps'),
  ('lesion', 'codo', 'musculo_cirugia', 'forearms'),
  ('lesion', 'codo', 'categoria', 'strongman'),
  ('lesion', 'codo', 'patron', 'flexion_codo'),
  ('lesion', 'codo', 'patron', 'extension_codo'),
  ('lesion', 'codo', 'nombre_regex', 'skull|french|extension|\ydips?\y|chin|close-grip|preacher'),
  ('lesion', 'cuello', 'musculo', 'neck'),
  ('lesion', 'cuello', 'musculo_cirugia', 'traps'),
  ('lesion', 'cuello', 'categoria', 'olympic weightlifting'),
  ('lesion', 'cuello', 'categoria', 'strongman'),
  ('lesion', 'cuello', 'patron', 'elevacion_escapular'),
  ('lesion', 'cuello', 'nombre_regex', 'neck|shrug|behind the neck|bridge|headstand'),
  ('lesion', 'espalda_alta', 'musculo', 'middle back'),
  ('lesion', 'espalda_alta', 'musculo', 'lats'),
  ('lesion', 'espalda_alta', 'musculo_cirugia', 'traps'),
  ('lesion', 'espalda_baja', 'musculo', 'lower back'),
  ('lesion', 'espalda_baja', 'musculo_cirugia', 'hamstrings'),
  ('lesion', 'espalda_baja', 'musculo_cirugia', 'glutes'),
  ('lesion', 'espalda_baja', 'musculo_cirugia', 'abdominals'),
  ('lesion', 'espalda_baja', 'categoria', 'olympic weightlifting'),
  ('lesion', 'espalda_baja', 'categoria', 'powerlifting'),
  ('lesion', 'espalda_baja', 'categoria', 'strongman'),
  ('lesion', 'espalda_baja', 'patron', 'dominante_cadera'),
  ('lesion', 'espalda_baja', 'patron', 'extension_columna'),
  ('lesion', 'espalda_baja', 'patron', 'flexion_columna'),
  ('lesion', 'espalda_baja', 'nombre_regex', 'deadlift|good morning|bent over|bent-over|t-bar|long bar|hyperextension|back extension|clean|snatch|superman|stiff|romanian|sit-up|situp|barbell.*(row|lunge|squat)|walking lunge|hip thrust|glute bridge'),
  ('lesion', 'hombro', 'musculo', 'shoulders'),
  ('lesion', 'hombro', 'musculo_cirugia', 'chest'),
  ('lesion', 'hombro', 'musculo_cirugia', 'lats'),
  ('lesion', 'hombro', 'musculo_cirugia', 'traps'),
  ('lesion', 'hombro', 'musculo_cirugia', 'triceps'),
  ('lesion', 'hombro', 'categoria', 'olympic weightlifting'),
  ('lesion', 'hombro', 'categoria', 'strongman'),
  ('lesion', 'hombro', 'patron', 'empuje_vertical'),
  ('lesion', 'hombro', 'nombre_regex', 'overhead|behind the neck|snatch|jerk|military|arnold|upright row|push press|handstand|\ydips?\y|plank|push-?up'),
  ('lesion', 'muneca', 'musculo', 'forearms'),
  ('lesion', 'muneca', 'musculo_cirugia', 'biceps'),
  ('lesion', 'muneca', 'musculo_cirugia', 'triceps'),
  ('lesion', 'muneca', 'categoria', 'olympic weightlifting'),
  ('lesion', 'muneca', 'categoria', 'strongman'),
  ('lesion', 'muneca', 'patron', 'antebrazo_agarre'),
  ('lesion', 'muneca', 'nombre_regex', 'push-up|pushup|handstand|clean|snatch|wrist|plank|front squat'),
  ('lesion', 'pecho', 'musculo', 'chest'),
  ('lesion', 'rodilla', 'musculo', 'quadriceps'),
  ('lesion', 'rodilla', 'musculo_cirugia', 'hamstrings'),
  ('lesion', 'rodilla', 'musculo_cirugia', 'calves'),
  ('lesion', 'rodilla', 'categoria', 'plyometrics'),
  ('lesion', 'rodilla', 'categoria', 'olympic weightlifting'),
  ('lesion', 'rodilla', 'categoria', 'strongman'),
  ('lesion', 'rodilla', 'patron', 'dominante_rodilla'),
  ('lesion', 'rodilla', 'patron', 'extension_rodilla'),
  ('lesion', 'rodilla', 'nombre_regex', 'squat|lunge|jump|leg extension|leg press|hack|step-up|step ups|sprint|pistol|box|hop|jogging|running|stairmaster|step mill'),
  ('lesion', 'tobillo', 'musculo', 'calves'),
  ('lesion', 'tobillo', 'categoria', 'plyometrics'),
  ('lesion', 'tobillo', 'categoria', 'olympic weightlifting'),
  ('lesion', 'tobillo', 'categoria', 'strongman'),
  ('lesion', 'tobillo', 'patron', 'flexion_plantar'),
  ('lesion', 'tobillo', 'patron', 'flexion_dorsal'),
  ('lesion', 'tobillo', 'patron', 'eversion_tobillo'),
  ('lesion', 'tobillo', 'nombre_regex', 'jump|sprint|calf|hop|skip|run|jog|box|lunge|stairmaster|step mill'),
  ('embarazo', '', 'nombre_regex', 'crunch|sit-up|situp|leg raise|twist|plank|jump|hop|sprint|running|jogging|bench press|prone|lying|superman|bridge|hip thrust|woodchop|mountain|burpee|push-up|pushup|dead bug|air bike|bicycle|inchworm|locust|lower back curl|cobra|olympic|snatch|clean|jerk|deadlift'),
  ('embarazo', '', 'patron', 'flexion_columna'),
  ('embarazo', '', 'patron', 'extension_columna'),
  ('embarazo', '', 'patron', 'core_estabilidad'),
  ('embarazo', '', 'patron', 'flexion_cadera'),
  ('embarazo', '', 'musculo_primario', 'abdominals'),
  ('embarazo', '', 'musculo_primario', 'lower back'),
  ('embarazo', '', 'instruccion_regex', '\y(lie|lies|lying|lay|laying|supine|prone|decline)\y|face ?down|face ?up|on your back|on your stomach'),
  ('embarazo', '', 'instruccion_regex', 't[uú]mbate|tumbad[oa]|ac[uú]estate|acostad[oa]|boca arriba|boca abajo|dec[uú]bito|declinad[oa]'),
  ('embarazo', '', 'equipo_pecho', 'barbell'),
  ('embarazo', '', 'equipo_pecho', 'dumbbell'),
  ('embarazo', '', 'equipo_pecho', 'kettlebells'),
  ('embarazo', '', 'equipo_pecho', 'e-z curl bar'),
  ('embarazo', '', 'patron_pecho', 'empuje_horizontal'),
  ('embarazo', '', 'patron_pecho', 'aduccion_horizontal_hombro'),
  ('posparto', '', 'nombre_regex', 'crunch|sit-up|situp|leg raise|twist|plank|woodchop|mountain|burpee|jump|hop|running|jogging'),
  ('posparto', '', 'patron', 'flexion_columna'),
  ('riesgo_alto', '', 'categoria', 'plyometrics'),
  ('riesgo_alto', '', 'categoria', 'olympic weightlifting'),
  ('riesgo_alto', '', 'categoria', 'powerlifting'),
  ('riesgo_alto', '', 'categoria', 'strongman')
on conflict do nothing;
-- END GENERATED safety_rules

-- ---------- Motivos de bloqueo de un ejercicio para la persona autenticada ----------
-- Solo mira los datos de auth.uid(): lesiones ACTIVAS, embarazo, condición médica y edad. No recibe el
-- id de nadie y nunca devuelve descripciones privadas (solo código y un texto fijo con la zona).
create or replace function public.exercise_block_reasons(p_exercise_id text)
returns table (code text, message text)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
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
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select * into v_ex from public.exercises e where e.id = p_exercise_id;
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
revoke all on function public.exercise_block_reasons(text) from public, anon;
grant execute on function public.exercise_block_reasons(text) to authenticated;

-- ---------- Las RPC de rutinas comprueban cada ejercicio ----------
-- insert_routine_exercise la usan save_routine y replace_day_exercises (una sola transacción: si
-- falla, no queda nada escrito).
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
    (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds, notes, rir_min, rir_max, tempo, rationale)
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
    nullif(left(p_ex ->> 'rationale', 600), '')
  );
end;
$$;
revoke all on function public.insert_routine_exercise(uuid, int, jsonb) from public, anon;
grant execute on function public.insert_routine_exercise(uuid, int, jsonb) to authenticated;

create or replace function public.swap_exercise(
  p_routine_id uuid,
  p_old_exercise text,
  p_new jsonb,
  p_reason text default 'no_me_gusta'
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
  v_code text;
  v_msg text;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if not exists (select 1 from public.routines where id = p_routine_id and user_id = auth.uid()) then
    raise exception 'Rutina no encontrada' using errcode = 'P0002';
  end if;
  if (p_new ->> 'exercise_id') = p_old_exercise then
    raise exception 'Es el mismo ejercicio' using errcode = '22023';
  end if;

  select r.code, r.message into v_code, v_msg
  from public.exercise_block_reasons(p_new ->> 'exercise_id') r
  order by r.code limit 1;
  if v_code is not null then
    raise exception '%: %', v_code, v_msg using errcode = '22023';
  end if;

  update public.routine_exercises re set
    exercise_id  = p_new ->> 'exercise_id',
    sets         = (p_new ->> 'sets')::smallint,
    reps_min     = (p_new ->> 'reps_min')::smallint,
    reps_max     = (p_new ->> 'reps_max')::smallint,
    rest_seconds = (p_new ->> 'rest_seconds')::smallint,
    notes        = nullif(left(p_new ->> 'notes', 300), ''),
    rir_min      = nullif(p_new ->> 'rir_min', '')::smallint,
    rir_max      = nullif(p_new ->> 'rir_max', '')::smallint,
    tempo        = nullif(left(p_new ->> 'tempo', 20), ''),
    rationale    = nullif(left(p_new ->> 'rationale', 600), '')
  from public.routine_days d
  where re.day_id = d.id
    and d.routine_id = p_routine_id
    and re.exercise_id = p_old_exercise;
  get diagnostics v_count = row_count;

  if v_count = 0 then
    raise exception 'El ejercicio no está en la rutina' using errcode = 'P0002';
  end if;

  insert into public.exercise_preferences (exercise_id, reason)
  values (p_old_exercise, coalesce(p_reason, 'no_me_gusta'))
  on conflict (user_id, exercise_id) do update set reason = excluded.reason, created_at = now();

  return v_count;
end;
$$;
revoke all on function public.swap_exercise(uuid, text, jsonb, text) from public, anon;
grant execute on function public.swap_exercise(uuid, text, jsonb, text) to authenticated;

notify pgrst, 'reload schema';
