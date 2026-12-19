-- Lote 2 de la auditoría de seguridad: cuotas de filas por persona, invitaciones de pareja verificadas y con
-- caducidad, cuota de Storage y menos amplificación del historial. Es seguro ejecutarla más de una vez.
-- Reversa: migrations/down/028_user_quotas_partner.down.sql
--
--  1. H-1 Cuotas por persona. Las tablas con política "propio ALL" aceptan inserciones directas desde la API
--     (supabase-js con la clave pública), así que sin tope una cuenta podía crear cientos de miles de filas en
--     segundos. Un disparador BEFORE INSERT (enforce_row_quota) cuenta con el índice existente y rechaza con
--     SQLSTATE DG010 y mensaje en español. Los topes son holgados para dos personas durante muchos años:
--       workout_logs           20.000 por persona  (2 sesiones al día durante ~27 años)
--       set_logs                  300 por entrenamiento (igual que log_workout; 20.000 x 300 acota el total)
--       exercise_ratings           50 por entrenamiento (igual que log_workout)
--       body_metrics           10.000 por persona  (un peso al día durante ~27 años; hay un registro por fecha)
--       body_measurements      20.000 por persona  (hasta ~10 medidas por fecha durante ~5 años o más)
--       injury_records            200 por persona  (el cuestionario acepta 30)
--       routines                  100 por persona  (la app ya limita a 50 al aceptar y compartir)
--       routine_exercises          60 por día      (save_routine acepta 15; margen para el creador manual)
--       fitness_goals             200 por persona
--       weekly_reports          2.000 por persona  (uno por semana: ~38 años)
--       load_recommendations   30.000 por persona  (ejercicio x semana: ~30 ejercicios x 52 x 19 años)
--       adaptation_decisions   20.000 por persona  (las genera cada entrenamiento)
--     Sin disparador porque ya están acotadas: routine_days (día 1 a 7, único por rutina), exercise_preferences
--     y exercise_load_settings (clave primaria persona+ejercicio, con clave foránea al catálogo), exercises
--     propios (200, DG004, create_own_exercise), profiles y health_profiles (una fila por persona).
--     El conteo se detiene en el tope (limit), así cuesta lo mismo a volumen alto (ver EXPLAIN en la prueba).
--     Es una cuota blanda: dos inserciones simultáneas justo en el límite pueden pasarse por una fila.
--     Un upsert que termina en UPDATE también pasa por el BEFORE INSERT: en el tope exacto se rechaza.
--  2. H-1 import_my_workouts: máximo 2.000 por llamada (ya existía) y 2.000 importados por persona y día,
--     con un contador propio (import_usage). Lo que excede se informa como rechazado; no se pierde lo
--     importado. Un reintento del mismo archivo no consume cupo (los ya guardados se omiten).
--  3. H-1 audit_log: ya no se audita un UPDATE sin cambios (sigue igual), y las modificaciones (UPDATE) de una
--     persona se limitan a 10.000 entradas por 24 h (1.000 en tablas con solo metadatos: salud, lesiones,
--     peso, perfil). Pasado el tope no se escribe más y se deja UNA marca por día (table_name '_audit_cap').
--     DELETE se audita siempre (cada borrado necesita una fila que insertar antes, así que no amplifica).
--  4. H-2 invite_partner solo vincula con cuentas de correo CONFIRMADO (auth.users.email_confirmed_at);
--     la respuesta sigue siendo neutra (un id) exista o no la cuenta.
--  5. H-3 Invitaciones: las pendientes caducan a los 7 días (las caducadas se ignoran y se borran al invitar,
--     responder o consultar). Máximo 1 invitación pendiente enviada por persona. Una invitación de un tercero
--     ya no bloquea a quien invita al mismo destino: el destino puede tener hasta 5 pendientes recibidas
--     (la sexta recibe la respuesta neutra). Al aceptar una, se borran las demás pendientes de ambas personas.
--     my_partner devuelve primero el vínculo aceptado y luego las invitaciones recibidas, la más nueva primero.
--  6. H-4 Storage: la política de INSERT del bucket exercise-images limita a 600 objetos por carpeta de
--     persona (3 fotos x 200 ejercicios propios). Lo que SQL no puede hacer: cuota en bytes (el límite por
--     archivo de 1 MB lo impone el bucket) ni borrar objetos huérfanos (storage.delete solo existe por la API).
--  7. H-11 Se intenta quitar los privilegios por defecto amplios de supabase_admin en public; si el rol que
--     migra no puede (Supabase alojado), solo emite un NOTICE.

-- ---------- 1. Cuotas por persona ----------
create or replace function public.enforce_row_quota()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  -- TG_ARGV: [0] columna que identifica a quien cuenta, [1] tope, [2] nombre en plural para el mensaje.
  v_key uuid := (to_jsonb(new) ->> tg_argv[0])::uuid;
  v_limit integer := tg_argv[1]::integer;
  v_n integer;
begin
  if v_key is null then
    return new;
  end if;
  execute format('select count(*) from (select 1 from public.%I where %I = $1 limit %s) q',
                 tg_table_name, tg_argv[0], v_limit)
    into v_n using v_key;
  if v_n >= v_limit then
    raise exception 'Llegaste al máximo de % % guardados', v_limit, tg_argv[2]
      using errcode = 'DG010', detail = tg_table_name;
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_row_quota() from public, anon, authenticated;

do $$
declare
  t record;
begin
  for t in
    select * from (values
      ('workout_logs',          'user_id',    20000, 'entrenamientos'),
      ('set_logs',              'workout_id',   300, 'series por entrenamiento'),
      ('exercise_ratings',      'workout_id',    50, 'calificaciones por entrenamiento'),
      ('body_metrics',          'user_id',    10000, 'registros de peso'),
      ('body_measurements',     'user_id',    20000, 'medidas corporales'),
      ('injury_records',        'user_id',      200, 'lesiones'),
      ('routines',              'user_id',      100, 'rutinas'),
      ('routine_exercises',     'day_id',        60, 'ejercicios por día'),
      ('fitness_goals',         'user_id',      200, 'metas'),
      ('weekly_reports',        'user_id',     2000, 'informes semanales'),
      ('load_recommendations',  'user_id',    30000, 'recomendaciones de carga'),
      ('adaptation_decisions',  'user_id',    20000, 'decisiones de adaptación')
    ) as x(tbl, col, lim, label)
  loop
    if to_regclass('public.' || quote_ident(t.tbl)) is not null then
      execute format('drop trigger if exists quota_%I on public.%I', t.tbl, t.tbl);
      execute format(
        'create trigger quota_%I before insert on public.%I for each row execute function public.enforce_row_quota(%L, %L, %L)',
        t.tbl, t.tbl, t.col, t.lim::text, t.label);
    end if;
  end loop;
end;
$$;

-- ---------- 2. Cupo diario de importación ----------
create table if not exists public.import_usage (
  user_id   uuid not null references auth.users(id) on delete cascade,
  day       date not null,
  imported  integer not null default 0 check (imported >= 0),
  primary key (user_id, day)
);
alter table public.import_usage enable row level security;
drop policy if exists "importacion_lectura" on public.import_usage;
create policy "importacion_lectura" on public.import_usage
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on table public.import_usage from public, anon, authenticated;
grant select on public.import_usage to authenticated;

-- Suma lo importado hoy por quien llama. Solo la usa import_my_workouts; si alguien la invoca a mano solo
-- consume su propio cupo.
create or replace function public.record_import_usage(p_n integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if p_n is null or p_n < 0 or p_n > 2000 then
    raise exception 'Cantidad no válida' using errcode = '22023';
  end if;
  insert into public.import_usage (user_id, day, imported)
  values (auth.uid(), current_date, p_n)
  on conflict (user_id, day) do update set imported = public.import_usage.imported + excluded.imported;
  -- Solo se conservan unos días: lo antiguo no sirve para nada.
  delete from public.import_usage where user_id = auth.uid() and day < current_date - 7;
end;
$$;
revoke all on function public.record_import_usage(integer) from public, anon;
grant execute on function public.record_import_usage(integer) to authenticated;

create or replace function public.import_my_workouts(p_workouts jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_w jsonb;
  v_client uuid;
  v_day uuid;
  v_imported int := 0;
  v_skipped int := 0;
  v_rejected jsonb := '[]'::jsonb;
  v_n int := 0;
  v_budget int;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if jsonb_typeof(p_workouts) <> 'array' or jsonb_array_length(p_workouts) > 2000 then
    raise exception 'Se esperaba una lista de hasta 2000 entrenamientos' using errcode = '22023';
  end if;
  if octet_length(p_workouts::text) > 5 * 1024 * 1024 then
    raise exception 'El archivo de importación supera el máximo de 5 MB' using errcode = '22023';
  end if;

  -- Cupo diario: 2.000 entrenamientos importados por persona y día (dos importaciones simultáneas se
  -- serializan para no pasarse).
  perform pg_advisory_xact_lock(hashtextextended('import:' || auth.uid()::text, 0));
  v_budget := 2000 - coalesce((select u.imported from public.import_usage u
                               where u.user_id = auth.uid() and u.day = current_date), 0);

  -- Bandera local de la transacción: log_workout no aplica aquí la ventana de 180 días.
  perform set_config('dinovance.importing', 'on', true);

  for v_w in select value from jsonb_array_elements(p_workouts) loop
    v_n := v_n + 1;
    begin
      -- Sin client_id se deriva uno estable de la fecha de inicio: importar dos veces no duplica.
      v_client := coalesce(
        nullif(v_w ->> 'client_id', '')::uuid,
        md5('dinovance-import:' || (v_w ->> 'started_at'))::uuid
      );
      if exists (select 1 from public.workout_logs where user_id = auth.uid() and (client_id = v_client or id = v_client)) then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      if v_imported >= v_budget then
        v_rejected := v_rejected || jsonb_build_object('index', v_n, 'started_at', v_w ->> 'started_at',
          'error', 'Llegaste al máximo de 2000 entrenamientos importados por día: vuelve a importar mañana');
        continue;
      end if;
      -- El día de rutina solo se conserva si es de una rutina propia que aún existe.
      v_day := nullif(v_w ->> 'routine_day_id', '')::uuid;
      if v_day is not null and not exists (
        select 1 from public.routine_days d join public.routines r on r.id = d.routine_id
        where d.id = v_day and r.user_id = auth.uid()
      ) then
        v_day := null;
      end if;
      perform public.log_workout(
        v_w || jsonb_build_object('client_id', v_client, 'routine_day_id', v_day, 'source', 'importado')
      );
      v_imported := v_imported + 1;
    exception when others then
      v_rejected := v_rejected || jsonb_build_object('index', v_n, 'started_at', v_w ->> 'started_at', 'error', sqlerrm);
    end;
  end loop;

  perform set_config('dinovance.importing', 'off', true);
  if v_imported > 0 then
    perform public.record_import_usage(v_imported);
  end if;
  return jsonb_build_object('imported', v_imported, 'skipped_existing', v_skipped, 'rejected', v_rejected);
end;
$$;
revoke all on function public.import_my_workouts(jsonb) from public, anon;
grant execute on function public.import_my_workouts(jsonb) to authenticated;

-- ---------- 3. audit_log: tope de modificaciones por día ----------
-- Igual que en 019, más el tope de UPDATE por persona y 24 h (ver arriba). Firma y privilegios sin cambios.
create or replace function public.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := case when tg_op = 'UPDATE' then to_jsonb(new) else null end;
  v_meta boolean := tg_nargs > 2 and tg_argv[2] = 'meta';
  v_cols text[] := case when tg_nargs > 2 and tg_argv[2] <> 'meta' then string_to_array(tg_argv[2], ',') end;
  v_owner uuid;
  v_changed jsonb;
  v_cap integer := case when tg_nargs > 2 and tg_argv[2] = 'meta' then 1000 else 10000 end;
  v_n integer;
begin
  if tg_op = 'UPDATE' and v_old = v_new then
    return new;
  end if;
  if tg_argv[0] = 'workout' then
    select user_id into v_owner from public.workout_logs where id = (v_old ->> 'workout_id')::uuid;
    -- El entrenamiento padre se borró en la misma sentencia (cascada). Por la API solo puede
    -- hacerlo su dueña (RLS), así que se atribuye a quien llama SOLO si es una petición de la app.
    if v_owner is null and current_setting('role', true) = 'authenticated' then
      v_owner := auth.uid();
    end if;
  else
    v_owner := (v_old ->> tg_argv[0])::uuid;
  end if;
  -- Sin una dueña que exista no se registra nada. Así, al borrar una cuenta, la cascada no vuelve
  -- a escribir su historial (que se borra por la clave foránea audit_log_owner_fkey) ni se atribuye
  -- a otra persona.
  if v_owner is null or not exists (select 1 from auth.users u where u.id = v_owner) then
    return coalesce(new, old);
  end if;
  -- Tope de modificaciones por persona y 24 h: pasado el tope solo queda una marca por día.
  if tg_op = 'UPDATE' then
    select count(*) into v_n from (
      select 1 from public.audit_log a
      where a.owner_id = v_owner and a.changed_at > now() - interval '1 day' and a.action = 'UPDATE'
        and a.table_name <> '_audit_cap'
      limit v_cap
    ) q;
    if v_n >= v_cap then
      if not exists (select 1 from public.audit_log a
                     where a.owner_id = v_owner and a.table_name = '_audit_cap'
                       and a.changed_at > now() - interval '1 day') then
        insert into public.audit_log (owner_id, changed_by, table_name, row_id, action, old_data, new_data)
        values (v_owner, auth.uid(), '_audit_cap', '-', 'UPDATE',
                jsonb_build_object('capped', true, 'cap', v_cap, 'first_table', tg_table_name), null);
      end if;
      return new;
    end if;
  end if;
  if v_meta then
    select coalesce(jsonb_agg(k order by k), '[]'::jsonb) into v_changed
    from jsonb_object_keys(v_old) as k
    where tg_op = 'DELETE' or (v_old -> k) is distinct from (v_new -> k);
    v_old := jsonb_build_object('redacted', true, 'changed_columns', v_changed);
    v_new := null;
  elsif v_cols is not null then
    select coalesce(jsonb_agg(k order by k), '[]'::jsonb) into v_changed
    from unnest(v_cols) as k
    where v_old ? k and (tg_op = 'DELETE' or (v_old -> k) is distinct from (v_new -> k));
    v_old := (v_old - v_cols) || jsonb_build_object('redacted_columns', v_changed);
    v_new := v_new - v_cols;
  end if;
  insert into public.audit_log (owner_id, changed_by, table_name, row_id, action, old_data, new_data)
  values (v_owner, auth.uid(), tg_table_name, (to_jsonb(old)) ->> tg_argv[1], tg_op, v_old, v_new);
  return coalesce(new, old);
end;
$$;
revoke all on function public.audit_row() from public, anon, authenticated;

-- ---------- 4 y 5. Invitaciones de pareja: correo confirmado, caducidad y sin bloqueo por terceros ----------
create or replace function public.invite_partner(p_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email, '')));
  v_other uuid;
  v_id uuid;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if v_email = '' or char_length(v_email) > 254 then
    raise exception 'Correo no válido' using errcode = '22023';
  end if;
  if exists (select 1 from auth.users where id = v_me and lower(email) = v_email) then
    raise exception 'No puedes vincularte contigo' using errcode = '22023';
  end if;
  -- Solo cuentas con el correo confirmado: nadie puede vincularse con un correo ajeno sin demostrar que es suyo.
  select u.id into v_other from auth.users u
  where lower(u.email) = v_email and u.email_confirmed_at is not null limit 1;
  -- Las invitaciones pendientes caducadas (7 días) no bloquean a nadie: se borran.
  delete from public.partner_links l
  where l.status = 'pendiente' and l.created_at < now() - interval '7 days'
    and (v_me in (l.requester_id, l.partner_id) or (v_other is not null and v_other in (l.requester_id, l.partner_id)));
  -- Errores que solo dependen de quien invita: vínculo aceptado, o ya tiene una invitación enviada pendiente.
  if exists (select 1 from public.partner_links
             where requester_id = v_me or (status = 'aceptada' and partner_id = v_me)) then
    raise exception 'Ya tienes un vínculo de pareja' using errcode = '23505';
  end if;
  -- Respuesta neutra (un id cualquiera) si no existe, no está confirmada, ya tiene pareja o ya recibió 5
  -- invitaciones pendientes. Una invitación pendiente de un tercero NO impide invitarla.
  if v_other is null
     or exists (select 1 from public.partner_links where status = 'aceptada' and v_other in (requester_id, partner_id))
     or (select count(*) from public.partner_links where status = 'pendiente' and partner_id = v_other) >= 5 then
    return gen_random_uuid();
  end if;
  insert into public.partner_links (requester_id, partner_id) values (v_me, v_other)
  on conflict do nothing
  returning id into v_id;
  return coalesce(v_id, gen_random_uuid());
end;
$$;

create or replace function public.respond_partner(p_link_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_req uuid;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  delete from public.partner_links l
  where l.status = 'pendiente' and l.created_at < now() - interval '7 days' and v_me in (l.requester_id, l.partner_id);
  select requester_id into v_req from public.partner_links
  where id = p_link_id and partner_id = v_me and status = 'pendiente';
  if v_req is null then
    raise exception 'Invitación no encontrada' using errcode = 'P0002';
  end if;
  if p_accept then
    if exists (select 1 from public.partner_links
               where status = 'aceptada' and (v_me in (requester_id, partner_id) or v_req in (requester_id, partner_id))) then
      raise exception 'Alguna de las dos cuentas ya tiene un vínculo de pareja' using errcode = '23505';
    end if;
    update public.partner_links set status = 'aceptada', accepted_at = now() where id = p_link_id;
    -- Las demás invitaciones pendientes de ambas personas ya no tienen sentido.
    delete from public.partner_links
    where status = 'pendiente' and id <> p_link_id
      and (requester_id in (v_me, v_req) or partner_id in (v_me, v_req));
  else
    delete from public.partner_links where id = p_link_id;
  end if;
end;
$$;

create or replace function public.my_partner()
returns table (
  link_id uuid,
  partner_user_id uuid,
  partner_name text,
  status text,
  i_invited boolean,
  i_share boolean,
  partner_shares boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    l.id,
    case
      when l.status = 'pendiente' and l.requester_id = auth.uid() then null
      when l.requester_id = auth.uid() then l.partner_id
      else l.requester_id
    end,
    case
      when l.status = 'pendiente' and l.requester_id = auth.uid() then 'Invitación pendiente'
      else coalesce(nullif(p.full_name, ''), 'Tu pareja')
    end,
    l.status,
    l.requester_id = auth.uid(),
    case when l.requester_id = auth.uid() then l.requester_shares_stats else l.partner_shares_stats end,
    case when l.requester_id = auth.uid() then l.partner_shares_stats else l.requester_shares_stats end
  from public.partner_links l
  left join public.profiles p
    on p.id = case when l.requester_id = auth.uid() then l.partner_id else l.requester_id end
  where auth.uid() in (l.requester_id, l.partner_id)
    and (l.status = 'aceptada' or l.created_at > now() - interval '7 days')
  order by (l.status = 'aceptada') desc, l.created_at desc;
$$;

revoke all on function public.invite_partner(text) from public, anon;
revoke all on function public.respond_partner(uuid, boolean) from public, anon;
revoke all on function public.my_partner() from public, anon;
grant execute on function public.invite_partner(text) to authenticated;
grant execute on function public.respond_partner(uuid, boolean) to authenticated;
grant execute on function public.my_partner() to authenticated;

-- ---------- 6. Storage: tope de objetos por carpeta ----------
-- La política de INSERT no puede consultar storage.objects directamente (Postgres detecta recursión entre sus
-- propias políticas), así que cuenta una función SECURITY DEFINER que solo mira la carpeta de quien llama.
create or replace function public.own_exercise_image_count()
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_n integer := 0;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if to_regclass('storage.objects') is not null then
    -- Rango de nombres con la ordenación "C" del índice (bucket_id, name) de Storage.
    execute 'select count(*)::integer from storage.objects o where o.bucket_id = ''exercise-images''
             and o.name collate "C" >= ($1 || ''/'') collate "C" and o.name collate "C" < ($1 || ''0'') collate "C"'
      into v_n using v_me::text;
  end if;
  return v_n;
end;
$$;
revoke all on function public.own_exercise_image_count() from public, anon;
grant execute on function public.own_exercise_image_count() to authenticated;

do $$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'El esquema storage no existe: se omite la cuota del bucket exercise-images.';
    return;
  end if;
  begin
    drop policy if exists "ejercicio_img_insertar" on storage.objects;
    -- Igual que en 024 (carpeta propia y nombre <uid>/<nombre>.webp|jpg) más un máximo de 600 objetos por carpeta.
    create policy "ejercicio_img_insertar" on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'exercise-images'
        and split_part(name, '/', 1) = (select auth.uid())::text
        and name ~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]{8,64}\.(webp|jpg)$'
        and (select public.own_exercise_image_count()) < 600
      );
  exception when insufficient_privilege then
    raise notice 'Sin privilegio sobre storage.* (%): aplica a mano la política ejercicio_img_insertar con el tope de 600 objetos (ver 028).', sqlerrm;
  end;
end;
$$;

-- ---------- 7. Privilegios por defecto de supabase_admin ----------
do $$
begin
  alter default privileges for role supabase_admin in schema public revoke all on tables from anon;
  alter default privileges for role supabase_admin in schema public revoke all on sequences from anon;
  alter default privileges for role supabase_admin in schema public revoke all on functions from anon;
  alter default privileges for role supabase_admin in schema public revoke truncate, references, trigger on tables from authenticated;
exception when insufficient_privilege then
  raise notice 'No se pueden cambiar los privilegios por defecto de supabase_admin (%): es lo esperado en Supabase alojado; las migraciones ya revocan de forma explícita en cada tabla.', sqlerrm;
end;
$$;

notify pgrst, 'reload schema';
