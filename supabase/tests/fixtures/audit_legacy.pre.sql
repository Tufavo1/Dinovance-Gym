-- FIXTURE (datos sintéticos) para comprobar que la migración anonimiza el historial que YA existía.
--
-- Debe cargarse en la copia desechable ANTES de aplicar las migraciones (scripts/test-db.sh, entre
-- la copia y el paso de migraciones) y SIN rollback: simula filas de audit_log escritas por la
-- versión anterior, que copiaba los valores completos. La comprobación está en security.sql
-- (E0-S12). No se ejecuta por sí solo: test-db.sh solo recorre supabase/tests/*.sql, no esta carpeta.
--
-- Nunca contra una base real: solo la copia local que crea test-db.sh.
\set ON_ERROR_STOP on
create schema if not exists qa;
create table if not exists qa.fixtures (name text primary key, audit_log_oid oid, loaded_at timestamptz default now());
revoke all on schema qa from public;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values ('00000000-0000-4000-a000-0000000000f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'legado.qa@example.test', '{"full_name": "Persona Legado"}')
on conflict (id) do nothing;

do $$
begin
  if to_regclass('public.audit_log') is null then
    -- Sin historial todavía (base anterior a la 018): nada que simular.
    insert into qa.fixtures (name, audit_log_oid) values ('audit_legacy', null) on conflict (name) do nothing;
    return;
  end if;
  insert into public.audit_log (owner_id, changed_by, table_name, row_id, action, old_data, new_data, changed_at)
  values
    -- N-02: filas sin dueño (escritas por la versión anterior de audit_row) con peso corporal.
    (null, null, 'set_logs', 'qa-legacy-1', 'DELETE',
     '{"reps": 8, "bodyweight_kg": 66.61, "note": "NOTA-LEGADA-SERIE"}', null, now() - interval '40 days'),
    (null, null, 'set_logs', 'qa-legacy-2', 'UPDATE',
     '{"reps": 8, "bodyweight_kg": 66.61, "note": null}', '{"reps": 9, "bodyweight_kg": 66.62, "note": "NOTA-LEGADA-SERIE-2"}',
     now() - interval '40 days'),
    -- N-01: entrenamiento con estado declarado y molestias.
    ('00000000-0000-4000-a000-0000000000f1', '00000000-0000-4000-a000-0000000000f1', 'workout_logs', 'qa-legacy-3', 'UPDATE',
     '{"readiness": 2, "fatigue": 4, "discomfort_areas": ["rodilla"], "discomfort_note": "MOLESTIA-LEGADA", "notes": "NOTAS-LEGADAS", "session_rpe": 7}',
     '{"readiness": 3, "fatigue": 4, "discomfort_areas": ["rodilla", "hombro"], "discomfort_note": "MOLESTIA-LEGADA-2", "notes": "NOTAS-LEGADAS", "session_rpe": 8}',
     now() - interval '40 days'),
    -- N-01: metas de peso corporal y de medida.
    ('00000000-0000-4000-a000-0000000000f1', '00000000-0000-4000-a000-0000000000f1', 'fitness_goals', 'qa-legacy-4', 'UPDATE',
     '{"kind": "peso_corporal", "start_value": 66.61, "target_value": 61.17, "title": "Meta legado"}',
     '{"kind": "peso_corporal", "start_value": 66.61, "target_value": 60.93, "title": "Meta legado"}', now() - interval '40 days'),
    ('00000000-0000-4000-a000-0000000000f1', '00000000-0000-4000-a000-0000000000f1', 'fitness_goals', 'qa-legacy-5', 'DELETE',
     '{"kind": "medida", "measure_kind": "cintura", "start_value": 91.37, "target_value": 84.29, "title": "Meta legado"}', null,
     now() - interval '40 days'),
    -- Ya cubierto por la 019 (regresión): salud sin dueño.
    (null, null, 'health_profiles', 'qa-legacy-6', 'UPDATE',
     '{"medical_notes": "SALUD-LEGADA", "pregnancy_status": "embarazada"}', '{"medical_notes": "SALUD-LEGADA-2", "pregnancy_status": "no"}',
     now() - interval '40 days');
  insert into qa.fixtures (name, audit_log_oid) values ('audit_legacy', 'public.audit_log'::regclass)
  on conflict (name) do update set audit_log_oid = excluded.audit_log_oid, loaded_at = now();
end;
$$;
