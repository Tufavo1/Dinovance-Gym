-- Pruebas de la migración 032 (modo invitado y tope de cuentas), con DATOS SINTÉTICOS. Todo corre en una transacción
-- que termina en ROLLBACK. Verifica:
--   G*: las cinco RPC de lectura para anon devuelven solo lo permitido (sin ficha del creador, ids ni ejercicios no
--       aprobados o propios) y paginan con tope.
--   X*: anon no lee ni escribe ninguna otra tabla ni ejecuta otras funciones.
--   S*: el tope diario de cuentas nuevas rechaza la 21.ª, es configurable y se reinicia al cambiar de día.
\set VERBOSITY terse
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values ('00000000-0000-4000-a000-0000000000a7', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'ana.invitado@example.test', '{"full_name": "NOMBRE-SECRETO-ANA"}');
insert into public.profiles (id, full_name) values ('00000000-0000-4000-a000-0000000000a7', 'NOMBRE-SECRETO-ANA')
on conflict (id) do update set full_name = excluded.full_name;

insert into public.exercises (id, name, category, level, mechanic, equipment, primary_muscles, secondary_muscles, review_status)
values ('guest-ok', 'Guest Approved Press', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{}', 'verificado'),
       ('guest-pending', 'Guest Pending Press', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{}', 'pendiente_revision');
insert into public.exercises (id, name, category, level, mechanic, equipment, primary_muscles, secondary_muscles, review_status,
                              owner_id, visibility, source)
values ('guest-own', 'Guest Own Press', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{}', 'pendiente_revision',
        '00000000-0000-4000-a000-0000000000a7', 'personal', 'propio');
insert into public.exercise_contraindications (exercise_id, body_area, severity)
select 'guest-ok', code, 'evitar' from public.body_areas order by code limit 1;
insert into public.exercise_contraindications (exercise_id, body_area, severity)
select 'guest-pending', code, 'evitar' from public.body_areas order by code limit 1;

insert into public.routine_publications (id, owner_id, alias, name, description, payload, creator_snapshot)
values ('00000000-0000-4000-a000-0000000c0001', '00000000-0000-4000-a000-0000000000a7', 'ALIAS-SECRETO', 'Rutina invitada',
        'Descripción pública', '{"days":[{"day_index":1,"name":"Día 1","objective":"SENTINELA-OBJETIVO","exercises":[
           {"exercise_id":"guest-ok","position":2,"sets":3,"notes":"SENTINELA-NOTA","rationale":"SENTINELA-RAZON"},
           {"exercise_id":"guest-ok","position":1,"sets":4}]},
          {"name":"Día sin claves"}]}',
        '{"edad":"30-34","sexo":"femenino"}');

create temp table results (n serial, id text not null, ok boolean not null, detail text);
grant all on results to anon, authenticated;
grant usage on sequence results_n_seq to anon, authenticated;
create function pg_temp.check(p_id text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (id, ok, detail) values (p_id, coalesce(p_ok, false), p_detail);
$$;
create function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  perform set_config('request.jwt.claim.sub', '', true);
end;
$$;
create function pg_temp.as_ana() returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000000a7', 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-0000000000a7', true);
end;
$$;
-- Ejecuta SQL y devuelve el SQLSTATE del fallo ('ok' si no falla).
create function pg_temp.sqlstate_of(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end;
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- =====================================================================================
-- G. Lecturas para el invitado
-- =====================================================================================
select pg_temp.as_anon();
do $$
declare
  v jsonb; v_all jsonb; v_cnt integer; v_keys text[]; v_txt text; r record;
begin
  v_all := public.guest_catalog_exercises(300, 0);
  perform pg_temp.check('G1 el catálogo incluye el ejercicio aprobado', v_all @> '[{"id":"guest-ok"}]'::jsonb);
  perform pg_temp.check('G2 el catálogo no incluye ejercicios pendientes de revisión', not (v_all @> '[{"id":"guest-pending"}]'::jsonb));
  perform pg_temp.check('G3 el catálogo no incluye ejercicios propios', not (v_all @> '[{"id":"guest-own"}]'::jsonb));
  perform pg_temp.check('G4 el catálogo no expone owner_id ni visibility',
    not exists (select 1 from jsonb_array_elements(v_all) e where e ? 'owner_id' or e ? 'visibility'));
  perform pg_temp.check('G5 todo el catálogo devuelto está aprobado',
    not exists (select 1 from jsonb_array_elements(v_all) e where e ->> 'review_status' is distinct from 'verificado'));
  perform pg_temp.check('G6 la página respeta el límite',
    jsonb_array_length(public.guest_catalog_exercises(2, 0)) = 2 and jsonb_array_length(public.guest_catalog_exercises(2, 1)) = 2
    and public.guest_catalog_exercises(2, 0) -> 1 = public.guest_catalog_exercises(2, 1) -> 0);
  perform pg_temp.check('G7 límites de página inválidos: 22023',
    pg_temp.sqlstate_of('select public.guest_catalog_exercises(301, 0)') = '22023'
    and pg_temp.sqlstate_of('select public.guest_catalog_exercises(0, 0)') = '22023'
    and pg_temp.sqlstate_of('select public.guest_catalog_exercises(10, -1)') = '22023'
    and pg_temp.sqlstate_of('select public.guest_catalog_contraindications(1001, 0)') = '22023'
    and pg_temp.sqlstate_of('select * from public.guest_list_publications(101, 0)') = '22023'
    and pg_temp.sqlstate_of('select * from public.guest_list_publications(10, -1)') = '22023');

  v := public.guest_catalog_contraindications(1000, 0);
  perform pg_temp.check('G8 contraindicaciones solo de ejercicios aprobados',
    v @> '[{"exercise_id":"guest-ok"}]'::jsonb and not (v @> '[{"exercise_id":"guest-pending"}]'::jsonb));
  perform pg_temp.check('G9 area_muscles devuelve filas', jsonb_array_length(public.guest_area_muscles()) > 0);

  select count(*) into v_cnt from public.guest_list_publications(50, 0);
  perform pg_temp.check('G10 lista de publicaciones', v_cnt >= 1);
  -- Columnas exactas del resultado
  select array_agg(x.k order by x.k) into v_keys
  from (select jsonb_object_keys(to_jsonb(t)) k from public.guest_get_publication('00000000-0000-4000-a000-0000000c0001') t) x;
  perform pg_temp.check('G11 la publicación solo trae columnas permitidas',
    v_keys = array['description', 'id', 'name', 'payload', 'published_at', 'require_effort'], array_to_string(v_keys, ','));
  select (select jsonb_agg(to_jsonb(t)) from public.guest_list_publications(100, 0) t)::text
      || (select jsonb_agg(to_jsonb(t)) from public.guest_get_publication('00000000-0000-4000-a000-0000000c0001') t)::text into v_txt;
  perform pg_temp.check('G12 sin alias, ficha del creador, ids de usuario ni nombres',
    v_txt !~ 'ALIAS-SECRETO|creator|edad|femenino|00000000-0000-4000-a000-0000000000a7|NOMBRE-SECRETO|owner');
  perform pg_temp.check('G13 la publicación trae su contenido',
    (select t.payload -> 'days' -> 0 ->> 'name' from public.guest_get_publication('00000000-0000-4000-a000-0000000c0001') t) = 'Día 1'
    and (select t.payload -> 'days' -> 0 -> 'exercises' -> 0 ->> 'sets' from public.guest_get_publication('00000000-0000-4000-a000-0000000c0001') t) = '3'
    and (select t.payload -> 'days' -> 1 ->> 'name' from public.guest_get_publication('00000000-0000-4000-a000-0000000c0001') t) = 'Día sin claves');
  perform pg_temp.check('G15 anon no recibe notes, rationale ni objective (texto libre) por ninguna de las dos RPC',
    v_txt !~ 'SENTINELA' and (select string_agg(to_jsonb(t)::text, '') from public.guest_list_publications(100, 0) t) !~ 'SENTINELA');
  perform pg_temp.check('G14 publicación inexistente: P0002',
    pg_temp.sqlstate_of('select * from public.guest_get_publication(gen_random_uuid())') = 'P0002');
end;
$$;
reset role;

-- =====================================================================================
-- X. Todo lo demás sigue cerrado para anon
-- =====================================================================================
select pg_temp.as_anon();
do $$
declare t text; s text; bad text := ''; f text;
begin
  foreach t in array array['profiles', 'health_profiles', 'injury_records', 'workout_logs', 'set_logs', 'body_metrics',
      'body_measurements', 'fitness_goals', 'routines', 'routine_days', 'routine_exercises', 'exercises', 'exercise_muscles',
      'area_muscles', 'exercise_contraindications', 'routine_publications', 'routine_share_offers', 'partner_links',
      'own_gear', 'exercise_one_rm', 'exercise_clearances', 'weekly_reports', 'audit_log', 'app_limits', 'signup_counters',
      'safety_rules', 'app_migrations'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    s := pg_temp.sqlstate_of(format('select * from public.%I limit 1', t));
    if s <> '42501' then bad := bad || t || ':select=' || s || ' '; end if;
  end loop;
  perform pg_temp.check('X1 anon no puede LEER ninguna tabla sensible', bad = '', bad);

  bad := '';
  foreach t in array array['profiles', 'workout_logs', 'routines', 'routine_publications', 'exercises', 'app_limits', 'signup_counters'] loop
    s := pg_temp.sqlstate_of(format('insert into public.%I default values', t));
    if s <> '42501' then bad := bad || t || ':insert=' || s || ' '; end if;
    s := pg_temp.sqlstate_of(format('update public.%I set id = id', t));
    if s not in ('42501', '42703') then bad := bad || t || ':update=' || s || ' '; end if;
    s := pg_temp.sqlstate_of(format('delete from public.%I', t));
    if s <> '42501' then bad := bad || t || ':delete=' || s || ' '; end if;
  end loop;
  perform pg_temp.check('X2 anon no puede ESCRIBIR en tablas', bad = '', bad);

  bad := '';
  foreach f in array array['select public.list_routine_publications(10, 0)', 'select public.catalog_fingerprint()',
      'select public.export_my_data()', 'select public.copy_published_routine(gen_random_uuid())',
      'select public.publish_routine(gen_random_uuid(), ''{}'', '''')', 'select public.my_partner()',
      'select public._register_signup(current_date)', 'select public.enforce_signup_cap()'] loop
    s := pg_temp.sqlstate_of(f);
    if s <> '42501' then bad := bad || f || '=' || s || ' | '; end if;
  end loop;
  perform pg_temp.check('X3 anon no ejecuta funciones de cuenta ni internas', bad = '', bad);
end;
$$;
reset role;

do $$
declare v text;
begin
  select string_agg(format('%s:%s', routine_name, grantee), ', ') into v
  from information_schema.routine_privileges
  where routine_schema = 'public' and grantee = 'anon' and routine_name not like 'guest\_%';
  perform pg_temp.check('X4 anon solo tiene EXECUTE en las funciones guest_*', v is null, v);
  select string_agg(format('%s:%s', table_name, privilege_type), ', ') into v
  from information_schema.role_table_grants where table_schema = 'public' and grantee = 'anon';
  perform pg_temp.check('X5 anon sigue sin privilegios de tabla en public', v is null, v);
  select string_agg(p.proname, ', ') into v
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'guest\_%'
    and (not p.prosecdef or p.proconfig is null or not ('search_path=""' = any (p.proconfig)));
  perform pg_temp.check('X6 las funciones guest_* son SECURITY DEFINER con search_path fijo', v is null, v);
  perform pg_temp.check('X7 las funciones guest_* no son ejecutables por authenticated',
    not exists (select 1 from information_schema.routine_privileges
                where routine_schema = 'public' and grantee = 'authenticated' and routine_name like 'guest\_%'));
end;
$$;

-- Un usuario autenticado conserva su acceso: sigue viendo la biblioteca con alias.
select pg_temp.as_ana();
do $$
begin
  perform pg_temp.check('X8 authenticated sigue usando list_routine_publications (con alias)',
    exists (select 1 from public.list_routine_publications(50, 0) l where l.alias = 'ALIAS-SECRETO' and l.mine));
  perform pg_temp.check('X9 authenticated sigue viendo notes, rationale y objective completos',
    (select l.payload::text from public.list_routine_publications(50, 0) l where l.alias = 'ALIAS-SECRETO') ~ 'SENTINELA-NOTA.*SENTINELA-RAZON|SENTINELA-OBJETIVO');
end;
$$;
reset role;

-- =====================================================================================
-- S. Tope de cuentas nuevas por día
-- =====================================================================================
do $$
declare s text; v integer;
begin
  perform pg_temp.check('S1 el tope por defecto es 20', (select value from public.app_limits where key = 'signups_per_day') = 20);
  delete from public.signup_counters;
  -- 20 cuentas pasan
  for i in 1..20 loop
    insert into auth.users (id, instance_id, aud, role, email)
    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tope' || i || '@example.test');
  end loop;
  perform pg_temp.check('S2 las primeras 20 cuentas del día se crean',
    (select count(*) from auth.users where email like 'tope%@example.test') = 20);
  begin
    insert into auth.users (id, instance_id, aud, role, email)
    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tope21@example.test');
    s := 'ok';
  exception when others then
    s := sqlstate || '|' || sqlerrm;
  end;
  perform pg_temp.check('S3 la cuenta 21 del día se rechaza con DG020 y mensaje reconocible',
    s = 'DG020|Límite diario de cuentas nuevas alcanzado', s);
  perform pg_temp.check('S4 la cuenta rechazada no queda creada ni cuenta en el contador',
    not exists (select 1 from auth.users where email = 'tope21@example.test')
    and (select n from public.signup_counters where day = public._signup_day(now())) = 20);

  -- Otro día: el contador se reinicia
  perform public._register_signup((public._signup_day(now()) + 1));
  perform pg_temp.check('S5 otro día acepta de nuevo', (select n from public.signup_counters where day = public._signup_day(now()) + 1) = 1);

  -- El día se cuenta en hora de Chile: 23:30 en Chile (verano UTC-3, invierno UTC-4) ya es el día siguiente en UTC.
  perform pg_temp.check('S5b 23:30 de Chile (verano) cuenta como el día de Chile, no el siguiente de UTC',
    public._signup_day('2027-01-15 23:30:00-03') = date '2027-01-15' and ('2027-01-15 23:30:00-03'::timestamptz at time zone 'utc')::date = date '2027-01-16');
  perform pg_temp.check('S5c 23:30 de Chile (invierno) también',
    public._signup_day('2027-07-15 23:30:00-04') = date '2027-07-15' and ('2027-07-15 23:30:00-04'::timestamptz at time zone 'utc')::date = date '2027-07-16');
  perform pg_temp.check('S5d a medianoche de Chile el contador cambia de día',
    public._signup_day('2027-01-16 00:00:00-03') = date '2027-01-16' and public._signup_day('2027-01-15 23:59:59-03') = date '2027-01-15');

  -- El tope se cambia con un solo valor
  update public.app_limits set value = 21 where key = 'signups_per_day';
  insert into auth.users (id, instance_id, aud, role, email)
  values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tope21b@example.test');
  s := pg_temp.sqlstate_of($q$insert into auth.users (id, instance_id, aud, role, email)
    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tope22@example.test')$q$);
  perform pg_temp.check('S6 subir el tope a 21 permite la 21.ª y rechaza la 22.ª', s = 'DG020'
    and exists (select 1 from auth.users where email = 'tope21b@example.test'), s);

  -- Tope 0 cierra el registro (también en un día sin contador)
  update public.app_limits set value = 0 where key = 'signups_per_day';
  s := pg_temp.sqlstate_of($q$select public._register_signup(date '2099-01-01')$q$);
  perform pg_temp.check('S7 con tope 0 se rechaza incluso el primer alta del día', s = 'DG020'
    and not exists (select 1 from public.signup_counters where day = date '2099-01-01'), s);
  update public.app_limits set value = 20 where key = 'signups_per_day';

  -- Borrar cuentas no devuelve cupo (el contador no baja)
  delete from auth.users where email = 'tope1@example.test';
  perform pg_temp.check('S8 borrar una cuenta no devuelve cupo al día',
    (select n from public.signup_counters where day = public._signup_day(now())) = 21);
  perform pg_temp.check('S9 las tablas del tope no son accesibles por authenticated',
    not exists (select 1 from information_schema.role_table_grants
                where table_schema = 'public' and table_name in ('app_limits', 'signup_counters')
                  and grantee in ('anon', 'authenticated', 'public')));

  -- El trigger también funciona cuando inserta el rol real de GoTrue (supabase_auth_admin).
  -- Como `postgres` no puede hacer SET ROLE a supabase_auth_admin en Supabase local, la inserción real solo se prueba si la
  -- sesión puede (pg_has_role); si no, se comprueba el mecanismo (SECURITY DEFINER dueño postgres, y el rol de GoTrue sin
  -- permisos sobre las tablas del tope). El alta real vía GoTrue local se verificó a mano (HTTP 500 al superar el tope).
  if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    null;
  elsif not pg_has_role(current_user, 'supabase_auth_admin', 'usage') then
    perform pg_temp.check('S10 el trigger no depende de permisos de supabase_auth_admin (SECURITY DEFINER, dueño postgres)',
      (select p.prosecdef and p.proowner = 'postgres'::regrole from pg_proc p where p.oid = 'public.enforce_signup_cap()'::regprocedure)
      and (select p.prosecdef and p.proowner = 'postgres'::regrole from pg_proc p where p.oid = 'public._register_signup(date)'::regprocedure)
      and not has_table_privilege('supabase_auth_admin', 'public.signup_counters', 'select,insert,update')
      and not has_table_privilege('supabase_auth_admin', 'public.app_limits', 'select')
      and not has_function_privilege('supabase_auth_admin', 'public._register_signup(date)', 'execute')
      and (select t.tgenabled = 'O' from pg_trigger t where t.tgname = 'signup_cap' and t.tgrelid = 'auth.users'::regclass));
  else
    update public.app_limits set value = 22 where key = 'signups_per_day';
    perform set_config('role', 'supabase_auth_admin', true);
    s := pg_temp.sqlstate_of($q$insert into auth.users (id, instance_id, aud, role, email)
      values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tope-gotrue@example.test')$q$);
    perform set_config('role', 'postgres', true);
    perform pg_temp.check('S10 el trigger corre cuando inserta supabase_auth_admin (sin permiso propio sobre las tablas del tope)',
      s = 'ok' and (select n from public.signup_counters where day = public._signup_day(now())) = 22, s);
    perform set_config('role', 'supabase_auth_admin', true);
    s := pg_temp.sqlstate_of($q$insert into auth.users (id, instance_id, aud, role, email)
      values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tope-gotrue2@example.test')$q$);
    perform set_config('role', 'postgres', true);
    perform pg_temp.check('S11 con supabase_auth_admin el tope también rechaza (DG020)', s = 'DG020', s);
  end if;
end;
$$;

-- =====================================================================================
-- Resultado
-- =====================================================================================
\echo '--- Resultados (id | ok | detalle) ---'
select id, case when ok then 'PASA' else 'FALLA' end, coalesce(detail, '') from results order by n;
do $$
declare v text;
begin
  select string_agg(id, E'\n  ' order by n) into v from results where not ok;
  if v is not null then
    raise exception E'Pruebas del modo invitado que fallan:\n  %', v;
  end if;
end;
$$;
select 'OK: pruebas del modo invitado y del tope de cuentas superadas' as resultado;
rollback;
