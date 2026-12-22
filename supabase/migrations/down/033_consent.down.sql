-- Reversa de 033. Quita las funciones nuevas, los disparadores de consentimiento, la columna
-- health_profiles.consent_health_version y la tabla consent_records, y restaura el disparador de auditoría de
-- exercise_clearances, save_onboarding (026, vía reapply) y export_my_data (031, copiada abajo).
-- Pérdida de datos: el historial de consentimientos (consent_records: aceptaciones de la política, consentimientos
-- y retiros) y la versión del consentimiento de salud. NO restaura lo que un retiro ya borró (lesiones, notas
-- médicas, etc.) ni las notas de auditoría ya redactadas. Cuentas, rutinas y entrenamientos no se tocan.
-- consent_health_data y consent_at se conservan.

-- El tope diario de cuentas vuelve a contar el día en UTC (como en la 032).
create or replace function public.enforce_signup_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._register_signup((now() at time zone 'utc')::date);
  return new;
end;
$$;
revoke all on function public.enforce_signup_cap() from public, anon, authenticated;
drop function if exists public._signup_day(timestamptz);

drop function if exists public.accept_privacy_policy(text);
drop function if exists public.withdraw_health_consent();
drop function if exists public.my_consent_status();

drop trigger if exists health_consent_before on public.health_profiles;
drop trigger if exists health_consent_after on public.health_profiles;
drop function if exists public._health_consent_before();
drop function if exists public._health_consent_after();
drop function if exists public._wipe_health_data(uuid);

drop trigger if exists audit_exercise_clearances on public.exercise_clearances;
create trigger audit_exercise_clearances after update or delete on public.exercise_clearances
  for each row execute function public.audit_row('user_id', 'id');

alter table public.health_profiles drop column if exists consent_health_version;
drop table if exists public.consent_records;
drop function if exists public._consent_quota();
drop function if exists public._is_policy_version(text);
drop function if exists public._published_policy_versions();

-- export_my_data como en la 031 (sin 'consent_records').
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
    'exercise_clearances', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.created_at, x.id) from public.exercise_clearances x where x.user_id = v_me), '[]'::jsonb)
  ));
end;
$$;
revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

-- reapply: 026_training_mode.sql

notify pgrst, 'reload schema';
