-- Modo de entrenamiento (health_profiles.training_mode, migración 026), con DATOS SINTÉTICOS.
--  * perfiles nuevos: 'basico'; perfiles anteriores a la migración (fixture training_mode.pre.sql): 'avanzado'
--  * cada persona lee y cambia solo su modo, aunque sean pareja; valores inválidos rechazados
--  * save_onboarding fija el modo solo al crear y no lo pisa al reeditar; export_my_data lo incluye
--  * cambiar de modo no toca otras columnas ni rutinas
-- Transacción con ROLLBACK. Uso: scripts/test-db.sh
\set VERBOSITY terse
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-4000-a000-0000000000a6', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'ana.modo@example.test', '{"full_name": "Ana Modo"}'),
  ('00000000-0000-4000-a000-0000000000b6', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'beto.modo@example.test', '{"full_name": "Beto Modo"}');

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
end;
$$;
create function pg_temp.ana() returns void language sql as $$ select pg_temp.login('00000000-0000-4000-a000-0000000000a6') $$;
create function pg_temp.beto() returns void language sql as $$ select pg_temp.login('00000000-0000-4000-a000-0000000000b6') $$;
create temp table results (n serial, id text not null, ok boolean not null, detail text);
grant all on results to authenticated, anon;
grant usage on sequence results_n_seq to authenticated, anon;
create function pg_temp.check(p_id text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (id, ok, detail) values (p_id, coalesce(p_ok, false), p_detail);
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- ---------- 1. Estructura y datos previos ----------
do $$
begin
  perform pg_temp.check('TM-01 la columna es text not null con default basico',
    exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'health_profiles'
            and column_name = 'training_mode' and is_nullable = 'NO' and column_default like '%basico%'));
  perform pg_temp.check('TM-02 el perfil anterior a la migración quedó en avanzado (fixture)',
    (select training_mode from public.health_profiles where user_id = '00000000-0000-4000-a000-0000000000f2') = 'avanzado'
    or not exists (select 1 from public.health_profiles where user_id = '00000000-0000-4000-a000-0000000000f2'),
    'si la fila fixture existe, debe ser avanzado');
  perform pg_temp.check('TM-02b existe el perfil fixture (la prueba de migración sobre datos se ejecutó)',
    exists (select 1 from public.health_profiles where user_id = '00000000-0000-4000-a000-0000000000f2'));
end;
$$;

-- ---------- 2. Creación por save_onboarding ----------
select pg_temp.ana();
select public.save_onboarding('{"experience": "principiante", "goal": "salud_general", "consent_health_data": true}');
select pg_temp.beto();
select public.save_onboarding('{"experience": "avanzado", "training_mode": "avanzado", "consent_health_data": true}');
reset role;
do $$
begin
  perform pg_temp.check('TM-03 usuario nuevo sin training_mode en el payload: basico',
    (select training_mode from public.health_profiles where user_id = '00000000-0000-4000-a000-0000000000a6') = 'basico');
  perform pg_temp.check('TM-04 el modo enviado al crear se respeta (avanzado)',
    (select training_mode from public.health_profiles where user_id = '00000000-0000-4000-a000-0000000000b6') = 'avanzado');
end;
$$;

-- Reeditar el perfil no pisa el modo elegido.
select pg_temp.ana();
update public.health_profiles set training_mode = 'avanzado';
select public.save_onboarding('{"experience": "principiante", "training_mode": "basico", "goal": "fuerza"}');
do $$
begin
  perform pg_temp.check('TM-05 save_onboarding sobre un perfil existente no sobreescribe training_mode',
    (select training_mode from public.health_profiles) = 'avanzado'
    and (select goal from public.health_profiles) = 'fuerza');
end;
$$;

-- ---------- 3. Aislamiento (con vínculo de pareja aceptado) ----------
reset role;
insert into public.partner_links (requester_id, partner_id, status)
  values ('00000000-0000-4000-a000-0000000000a6', '00000000-0000-4000-a000-0000000000b6', 'aceptada');

select pg_temp.ana();
do $$
declare n int;
begin
  perform pg_temp.check('TM-06 Ana solo ve su propia fila de health_profiles (aunque Beto sea su pareja)',
    (select count(*) from public.health_profiles) = 1
    and (select count(*) from public.health_profiles where user_id = '00000000-0000-4000-a000-0000000000b6') = 0);
  update public.health_profiles set training_mode = 'basico' where user_id = '00000000-0000-4000-a000-0000000000b6';
  get diagnostics n = row_count;
  perform pg_temp.check('TM-07 Ana no puede cambiar el modo de Beto (0 filas)', n = 0);
  begin
    insert into public.health_profiles (user_id, training_mode) values ('00000000-0000-4000-a000-0000000000b6', 'basico');
    perform pg_temp.check('TM-08 Ana no puede insertar un perfil a nombre de Beto', false);
  exception when others then
    perform pg_temp.check('TM-08 Ana no puede insertar un perfil a nombre de Beto', true, sqlstate);
  end;
  begin
    update public.health_profiles set training_mode = 'experto';
    perform pg_temp.check('TM-09 valor inválido rechazado (23514)', false);
  exception when check_violation then
    perform pg_temp.check('TM-09 valor inválido rechazado (23514)', true);
  end;
  begin
    update public.health_profiles set training_mode = null;
    perform pg_temp.check('TM-10 null rechazado (23502)', false);
  exception when not_null_violation then
    perform pg_temp.check('TM-10 null rechazado (23502)', true);
  end;
  -- Cambiar el modo solo cambia esa columna.
  update public.health_profiles set training_mode = 'basico';
  perform pg_temp.check('TM-11 Ana cambia su propio modo y el resto de su perfil queda igual',
    (select training_mode from public.health_profiles) = 'basico'
    and (select experience from public.health_profiles) = 'principiante'
    and (select goal from public.health_profiles) = 'fuerza');
  perform pg_temp.check('TM-12 my_partner no expone training_mode',
    coalesce((select string_agg(x::text, '') from public.my_partner() x), '') !~ 'training_mode');
end;
$$;
select pg_temp.beto();
do $$
begin
  perform pg_temp.check('TM-13 el modo de Beto es independiente del de Ana',
    (select training_mode from public.health_profiles) = 'avanzado');
  perform pg_temp.check('TM-14 export_my_data incluye el modo propio',
    (public.export_my_data() -> 'health_profile' ->> 'training_mode') = 'avanzado');
end;
$$;

select pg_temp.beto();
select public.delete_my_account();
reset role;
do $$
begin
  perform pg_temp.check('TM-15 delete_my_account borra el perfil (y su modo)',
    not exists (select 1 from public.health_profiles where user_id = '00000000-0000-4000-a000-0000000000b6'));
end;
$$;

\echo '--- Resultados (id | ok | detalle) ---'
select id, case when ok then 'PASA' else 'FALLA' end, coalesce(detail, '') from results order by n;
do $$
declare v text;
begin
  select string_agg(id, E'\n  ' order by n) into v from results where not ok;
  if v is not null then
    raise exception E'Pruebas del modo de entrenamiento que fallan:\n  %', v;
  end if;
end;
$$;
select 'OK: pruebas del modo de entrenamiento superadas' as resultado;
rollback;
