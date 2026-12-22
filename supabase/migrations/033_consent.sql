-- 033: consentimiento de datos de salud demostrable y revocable, y aceptación versionada de la política de privacidad.
-- Solo AGREGA (una tabla, una columna, funciones y disparadores) y reemplaza save_onboarding con la misma firma.
-- Es seguro ejecutarla más de una vez. Reversa: migrations/down/033_consent.down.sql
--
--  * public.consent_records: historial APPEND-ONLY de aceptaciones y retiros (kind 'privacy_policy' | 'health_data',
--    action 'accept' | 'withdraw', version 'AAAA-MM-DD', recorded_at = now() del SERVIDOR). RLS: cada persona solo LEE lo
--    suyo; nadie escribe directamente (sin INSERT/UPDATE/DELETE para authenticated ni anon): solo las funciones de abajo
--    y el disparador de health_profiles. Así la persona (o la app) no puede fabricar ni reescribir la prueba de cuándo y
--    qué versión aceptó. Se borra con la cuenta (cascada).
--  * health_profiles.consent_health_version: versión de la política con la que se dio el consentimiento. La fecha
--    (consent_at) la fija un disparador BEFORE con now(): el cliente no puede elegirla (ni con un UPDATE directo).
--    Un disparador AFTER (SECURITY DEFINER) anota en consent_records cada paso de falso a verdadero (o cambio de
--    versión) y cada retiro, venga de save_onboarding, del retiro o de una escritura directa.
--  * accept_privacy_policy(p_version): registra la aceptación de la política (versión validada, fecha del servidor;
--    idempotente: repetir la misma versión no duplica).
--  * _wipe_health_data(uid): borrado interno (sin EXECUTE para nadie) de los datos de salud y lo derivado: lesiones,
--    cirugías y condiciones, autorizaciones de ejercicios, en health_profiles embarazo/condición/notas/sueño/estrés/fase
--    nutricional, en workout_logs las zonas, la nota y la puntuación de molestia, la instantánea de las publicaciones,
--    los informes semanales, TODAS las decisiones de adaptación y las recomendaciones de carga que mencionan dolor o
--    molestia. Conserva cuenta, perfil, rutinas, entrenamientos, series y sus notas libres, peso y medidas.
--    Lo llaman withdraw_health_consent(), el disparador AFTER en CUALQUIER transición de consentimiento a falso (UPDATE
--    directo, save_onboarding) y al borrar la fila de health_profiles.
--  * withdraw_health_consent(): retira el consentimiento y llama a _wipe_health_data (solo la propia cuenta). Deja
--    constancia en consent_records y en audit_log (sin datos de salud). Idempotente.
--  * Versiones: LISTA CERRADA (_published_policy_versions; hoy solo '2026-12-21'). Cada cambio de la política exige una
--    migración nueva que agregue la versión, junto con PRIVACY_POLICY_VERSION. Una versión fuera de la lista falla con
--    22023 (RPC y UPDATE) o 23514 (CHECK).
--  * La cuota de consent_records (200) cuenta solo las aceptaciones (_consent_quota): un retiro nunca falla por cuota ni la consume.
--  * my_consent_status(): estado de la persona con sesión (política vigente aceptada, consentimiento de salud, retiro).
--  * save_onboarding: igual que en la 026 más 'consent_health_version' (texto AAAA-MM-DD; ausente = no se toca).
--  * exercise_clearances: el disparador de auditoría ahora REDACTA la nota (antes quedaba en audit_log al revocar o
--    borrar) y se limpian las notas ya auditadas.
--  * export_my_data: igual que en la 031 más 'consent_records' (health_profiles ya incluye la columna nueva).
-- Compatibilidad: la app anterior sigue funcionando (no conoce nada de esto; save_onboarding sin versión no la cambia).
-- Datos existentes: filas con consent_health_data = true no tienen registro en consent_records (consentimiento
-- anterior a la 033, sin versión): se muestra como consentimiento sin versión.

-- ---------- 0. Versiones de la política: lista CERRADA ----------
-- Solo estas versiones existen. Cada cambio de la política exige una migración nueva que agregue su versión aquí, junto con
-- PRIVACY_POLICY_VERSION (src/app/core/privacy-policy-version.ts). Así nadie puede registrar una versión que no se publicó.
create or replace function public._published_policy_versions()
returns text[]
language sql
immutable
set search_path = ''
as $$ select array['2026-12-21']::text[] $$;
revoke all on function public._published_policy_versions() from public, anon, authenticated;
grant execute on function public._published_policy_versions() to authenticated;  -- la usan los CHECK y los disparadores (se ejecutan como quien escribe)

create or replace function public._is_policy_version(p text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select coalesce(p = any (public._published_policy_versions()), false) $$;
revoke all on function public._is_policy_version(text) from public, anon, authenticated;
grant execute on function public._is_policy_version(text) to authenticated;

-- ---------- 1. Historial de consentimientos ----------
create table if not exists public.consent_records (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind        text not null check (kind in ('privacy_policy', 'health_data')),
  action      text not null check (action in ('accept', 'withdraw')),
  version     text check (version is null or public._is_policy_version(version)),
  recorded_at timestamptz not null default now(),
  constraint consent_records_policy_version_check
    check (kind <> 'privacy_policy' or action <> 'accept' or version is not null)
);
create index if not exists consent_records_user_idx on public.consent_records (user_id, kind, recorded_at desc, id desc);

alter table public.consent_records enable row level security;
revoke all on table public.consent_records from public, anon, authenticated;
grant select on table public.consent_records to authenticated;
drop policy if exists "propio_lectura" on public.consent_records;
create policy "propio_lectura" on public.consent_records
  for select to authenticated using (user_id = (select auth.uid()));

-- Cuota de 200 ACEPTACIONES por persona: los retiros no cuentan ni se bloquean (un retiro nunca falla por cuota y los
-- retiros acumulados no impiden volver a aceptar).
create or replace function public._consent_quota()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.action = 'accept' and new.user_id is not null
     and (select count(*) from (select 1 from public.consent_records c
                                where c.user_id = new.user_id and c.action = 'accept' limit 200) q) >= 200 then
    raise exception 'Llegaste al máximo de 200 registros de consentimiento guardados'
      using errcode = 'DG010', detail = 'consent_records';
  end if;
  return new;
end;
$$;
revoke all on function public._consent_quota() from public, anon, authenticated;
drop trigger if exists quota_consent_records on public.consent_records;
create trigger quota_consent_records before insert on public.consent_records
  for each row execute function public._consent_quota();

-- ---------- 2. Versión del consentimiento de salud, con fecha y registro del servidor ----------
alter table public.health_profiles
  add column if not exists consent_health_version text check (consent_health_version is null or public._is_policy_version(consent_health_version));

-- BEFORE: la fecha de consentimiento es del servidor. Se fija al consentir o al cambiar la versión; se conserva si
-- no cambia (aunque el cliente envíe otra); sin consentimiento no hay fecha ni versión.
create or replace function public._health_consent_before()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.consent_health_version is not null and not public._is_policy_version(new.consent_health_version) then
    raise exception 'Versión de consentimiento no válida' using errcode = '22023';
  end if;
  if not new.consent_health_data then
    new.consent_at := null;
    new.consent_health_version := null;
  elsif tg_op = 'INSERT' or not old.consent_health_data
        or new.consent_health_version is distinct from old.consent_health_version then
    new.consent_at := now();
  else
    new.consent_at := old.consent_at;
  end if;
  return new;
end;
$$;
revoke all on function public._health_consent_before() from public, anon, authenticated;

-- Borrado interno de los datos de salud y de lo que se derivó de ellos. SIN EXECUTE para nadie: solo lo llaman el RPC
-- withdraw_health_consent y el disparador health_consent_after (en cualquier camino hacia consentimiento falso y al borrar
-- la fila de health_profiles). Borra: lesiones/cirugías/condiciones, autorizaciones de ejercicios (su nota puede tener
-- salud), en health_profiles embarazo, condición médica, notas, sueño, estrés y fase nutricional, en workout_logs las zonas,
-- la nota y la puntuación de molestia, el embarazo/lesiones/condiciones de la instantánea de las publicaciones propias,
-- los informes semanales (pueden citar molestias; se regeneran), TODAS las decisiones de adaptación (justificaciones y
-- datos usados pueden incluir dolor; separarlas con texto sería frágil; se regeneran) y las recomendaciones de carga cuyo
-- motivo o evidencia mencionan dolor o molestia. CONSERVA entrenamientos, series y sus notas libres (la persona las escribe y
-- las borra desde Datos), el peso y las medidas corporales, y las rutinas.
create or replace function public._wipe_health_data(p_uid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.injury_records where user_id = p_uid;
  delete from public.exercise_clearances where user_id = p_uid;
  update public.workout_logs
     set discomfort_areas = '{}', discomfort_note = null, discomfort_score = null
   where user_id = p_uid and (discomfort_areas <> '{}' or discomfort_note is not null or discomfort_score is not null);
  update public.routine_publications
     set creator_snapshot = creator_snapshot - 'embarazo' - 'lesiones' - 'condiciones'
   where owner_id = p_uid and creator_snapshot ?| array['embarazo', 'lesiones', 'condiciones'];
  delete from public.weekly_reports where user_id = p_uid;
  delete from public.adaptation_decisions where user_id = p_uid;
  delete from public.load_recommendations
   where user_id = p_uid and (reason ~* 'dolor|molest|lesi|pain|discomfort' or evidence::text ~* 'dolor|molest|lesi|pain|discomfort');
  update public.health_profiles
     set pregnancy_status = 'no', has_medical_condition = false, medical_notes = null,
         sleep_hours = null, stress_level = null, nutrition_phase = null
   where user_id = p_uid
     and (pregnancy_status <> 'no' or has_medical_condition or medical_notes is not null
          or sleep_hours is not null or stress_level is not null or nutrition_phase is not null);
end;
$$;
revoke all on function public._wipe_health_data(uuid) from public, anon, authenticated;

-- AFTER: deja constancia en consent_records y BORRA los datos de salud en toda transición de consentimiento a falso
-- (UPDATE directo, save_onboarding o retiro) y al borrar la fila. SECURITY DEFINER porque nadie escribe esa tabla directamente.
create or replace function public._health_consent_after()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform public._wipe_health_data(old.user_id);
    return null;
  end if;
  if new.consent_health_data
     and (tg_op = 'INSERT' or not old.consent_health_data
          or new.consent_health_version is distinct from old.consent_health_version) then
    insert into public.consent_records (user_id, kind, action, version)
    values (new.user_id, 'health_data', 'accept', new.consent_health_version);
  elsif tg_op = 'UPDATE' and old.consent_health_data and not new.consent_health_data then
    insert into public.consent_records (user_id, kind, action, version)
    values (new.user_id, 'health_data', 'withdraw', old.consent_health_version);
    perform public._wipe_health_data(new.user_id);
  end if;
  return null;
end;
$$;
revoke all on function public._health_consent_after() from public, anon, authenticated;

drop trigger if exists health_consent_before on public.health_profiles;
create trigger health_consent_before before insert or update on public.health_profiles
  for each row execute function public._health_consent_before();
drop trigger if exists health_consent_after on public.health_profiles;
create trigger health_consent_after after insert or update or delete on public.health_profiles
  for each row execute function public._health_consent_after();

-- ---------- 3. Aceptar la política de privacidad ----------
create or replace function public.accept_privacy_policy(p_version text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_last public.consent_records;
  v_at timestamptz;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if not public._is_policy_version(p_version) then
    raise exception 'Versión de la política no válida' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('consent:' || v_me::text, 0));
  -- Idempotente: si la última aceptación ya es esta versión, se devuelve su fecha.
  select * into v_last from public.consent_records c
   where c.user_id = v_me and c.kind = 'privacy_policy' and c.action = 'accept'
   order by c.recorded_at desc, c.id desc limit 1;
  if v_last.id is not null and v_last.version = p_version then
    return v_last.recorded_at;
  end if;
  insert into public.consent_records (user_id, kind, action, version)
  values (v_me, 'privacy_policy', 'accept', p_version)
  returning recorded_at into v_at;
  return v_at;
end;
$$;
revoke all on function public.accept_privacy_policy(text) from public, anon;
grant execute on function public.accept_privacy_policy(text) to authenticated;

-- ---------- 4. Retirar el consentimiento de salud y borrar esos datos ----------
create or replace function public.withdraw_health_consent()
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('consent:' || v_me::text, 0));

  -- Borra aunque el consentimiento ya estuviera en falso (datos heredados); si pasa de verdadero a falso, el disparador
  -- health_consent_after vuelve a llamarla (es idempotente) y anota el retiro.
  perform public._wipe_health_data(v_me);
  update public.health_profiles set consent_health_data = false where user_id = v_me;

  -- Constancia sin datos de salud: solo qué se hizo y cuándo.
  insert into public.audit_log (owner_id, changed_by, table_name, row_id, action, old_data, new_data)
  values (v_me, v_me, 'health_consent', v_me::text, 'DELETE',
          jsonb_build_object('redacted', true, 'event', 'withdraw_health_consent',
            'cleared', jsonb_build_array('injury_records', 'exercise_clearances', 'health_profiles',
                                         'workout_logs.discomfort', 'routine_publications.creator_snapshot',
                                         'weekly_reports', 'adaptation_decisions', 'load_recommendations')),
          null);
  return now();
end;
$$;
revoke all on function public.withdraw_health_consent() from public, anon;
grant execute on function public.withdraw_health_consent() to authenticated;

-- ---------- 5. Estado del consentimiento de quien llama ----------
create or replace function public.my_consent_status()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_pol public.consent_records;
  v_acc public.consent_records;
  v_wd public.consent_records;
  v_h public.health_profiles;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select * into v_pol from public.consent_records c
   where c.user_id = v_me and c.kind = 'privacy_policy' and c.action = 'accept'
   order by c.recorded_at desc, c.id desc limit 1;
  select * into v_acc from public.consent_records c
   where c.user_id = v_me and c.kind = 'health_data' and c.action = 'accept'
   order by c.recorded_at desc, c.id desc limit 1;
  select * into v_wd from public.consent_records c
   where c.user_id = v_me and c.kind = 'health_data' and c.action = 'withdraw'
   order by c.recorded_at desc, c.id desc limit 1;
  select * into v_h from public.health_profiles h where h.user_id = v_me;
  return jsonb_build_object(
    'policy_version', v_pol.version,
    'policy_accepted_at', v_pol.recorded_at,
    'health_consent', coalesce(v_h.consent_health_data, false),
    'health_consent_version', case when coalesce(v_h.consent_health_data, false) then v_h.consent_health_version end,
    'health_consent_at', case when coalesce(v_h.consent_health_data, false) then v_h.consent_at end,
    'health_withdrawn_at', case when not coalesce(v_h.consent_health_data, false) and v_wd.id is not null
                                 and (v_acc.id is null or v_wd.id > v_acc.id) then v_wd.recorded_at end
  );
end;
$$;
revoke all on function public.my_consent_status() from public, anon;
grant execute on function public.my_consent_status() to authenticated;

-- ---------- 6. Auditoría de autorizaciones: la nota (puede ser salud) se redacta ----------
drop trigger if exists audit_exercise_clearances on public.exercise_clearances;
create trigger audit_exercise_clearances after update or delete on public.exercise_clearances
  for each row execute function public.audit_row('user_id', 'id', 'note');
update public.audit_log a
   set old_data = (a.old_data - 'note') || jsonb_build_object('redacted_columns', coalesce(a.old_data -> 'redacted_columns', '[]'::jsonb) || '["note"]'::jsonb),
       new_data = case when a.new_data is null then null else a.new_data - 'note' end
 where a.table_name = 'exercise_clearances' and a.action in ('UPDATE', 'DELETE')
   and (a.old_data ? 'note' or coalesce(a.new_data ? 'note', false));

-- ---------- 7. save_onboarding: igual que en la 026 más consent_health_version ----------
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
      ('has_medical_condition', 'boolean'), ('medical_notes', 'string'), ('consent_health_data', 'boolean'),
      ('consent_health_version', 'string')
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
  if p_health -> 'consent_health_version' is not null and jsonb_typeof(p_health -> 'consent_health_version') = 'string'
     and not public._is_policy_version(p_health ->> 'consent_health_version') then
    raise exception 'Versión de consentimiento no válida' using errcode = '22023';
  end if;
  if pg_column_size(p_health -> 'place_equipment') > 8000 then
    raise exception 'Equipamiento no válido' using errcode = '22023';
  end if;

  insert into public.health_profiles as h (
    user_id, experience, days_per_week, session_minutes, places, goal, secondary_goals, focus_areas,
    goal_detail, sports, training_styles, training_styles_other, place_equipment, last_trained,
    past_activities, activity_level, sleep_hours, pregnancy_status, training_approach, nutrition_phase,
    stress_level, training_mode, strength_marks, muscle_frequency, has_medical_condition, medical_notes,
    consent_health_data, consent_health_version, consent_at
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
    p_health ->> 'consent_health_version',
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
    consent_health_version = case when p_health ? 'consent_health_version' then excluded.consent_health_version else h.consent_health_version end,
    consent_at            = excluded.consent_at;  -- el disparador health_consent_before la fija con now() o la conserva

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

-- ---------- 8. Exportación: igual que en la 031 más el historial de consentimientos ----------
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
    'own_exercises', coalesce((select jsonb_agg(to_jsonb(x) - 'owner_id' order by x.created_at, x.id) from public.exercises x where x.owner_id = v_me), '[]'::jsonb),
    'own_gear', coalesce((select jsonb_agg(to_jsonb(g) - 'user_id' order by g.created_at, g.id) from public.own_gear g where g.user_id = v_me), '[]'::jsonb),
    'exercise_one_rm', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.measured_on, x.created_at, x.id) from public.exercise_one_rm x where x.user_id = v_me), '[]'::jsonb),
    'routine_publications', coalesce((select jsonb_agg(to_jsonb(x) - 'owner_id' order by x.published_at, x.id) from public.routine_publications x where x.owner_id = v_me), '[]'::jsonb),
    'exercise_clearances', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.created_at, x.id) from public.exercise_clearances x where x.user_id = v_me), '[]'::jsonb),
    'consent_records', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.recorded_at, x.id) from public.consent_records x where x.user_id = v_me), '[]'::jsonb)
  ));
end;
$$;
revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

-- ---------- 9. Tope diario de cuentas: el día se cuenta en hora de Chile (antes UTC) ----------
-- _signup_day devuelve el día calendario de Chile (America/Santiago) de un instante: a las 23:30 de Chile ya es "el día
-- siguiente" en UTC, y el tope se reiniciaba antes de medianoche. enforce_signup_cap lo usa en lugar de UTC. Misma firma.
create or replace function public._signup_day(p_at timestamptz)
returns date
language sql
immutable
set search_path = ''
as $$ select (p_at at time zone 'America/Santiago')::date $$;
revoke all on function public._signup_day(timestamptz) from public, anon, authenticated;

create or replace function public.enforce_signup_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._register_signup(public._signup_day(now()));
  return new;
end;
$$;
revoke all on function public.enforce_signup_cap() from public, anon, authenticated;

notify pgrst, 'reload schema';
