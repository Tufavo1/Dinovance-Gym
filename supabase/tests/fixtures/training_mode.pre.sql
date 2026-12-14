-- FIXTURE (datos sintéticos) para comprobar que la migración 026 deja en 'avanzado' los perfiles de salud
-- que YA existían. Se carga en la copia desechable ANTES de las migraciones y SIN rollback
-- (scripts/test-db.sh). La comprobación está en supabase/tests/training_mode.sql. Solo base local.
\set ON_ERROR_STOP on
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values ('00000000-0000-4000-a000-0000000000f2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'modo.legado.qa@example.test', '{"full_name": "Persona Modo Legado"}')
on conflict (id) do nothing;
insert into public.health_profiles (user_id, experience)
values ('00000000-0000-4000-a000-0000000000f2', 'intermedio')
on conflict (user_id) do nothing;
