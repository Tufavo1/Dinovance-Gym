-- Reversa de 028. Quita los disparadores de cuota, import_usage y record_import_usage, y restaura las
-- definiciones previas de audit_row (019), import_my_workouts (025), invite_partner (019), respond_partner
-- (017) y my_partner (019), copiadas abajo tal cual (no se reaplican migraciones completas). La política de
-- Storage vuelve a la de 024 y los privilegios por defecto de supabase_admin al estado de Supabase.
-- Pérdida de datos: solo el contador diario de importación. Las filas guardadas no se tocan.

do $$
declare
  t text;
begin
  foreach t in array array['workout_logs', 'set_logs', 'exercise_ratings', 'body_metrics', 'body_measurements',
    'injury_records', 'routines', 'routine_exercises', 'fitness_goals', 'weekly_reports', 'load_recommendations',
    'adaptation_decisions']
  loop
    if to_regclass('public.' || quote_ident(t)) is not null then
      execute format('drop trigger if exists quota_%I on public.%I', t, t);
    end if;
  end loop;
end;
$$;
drop function if exists public.enforce_row_quota();

-- import_my_workouts (025)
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
  return jsonb_build_object('imported', v_imported, 'skipped_existing', v_skipped, 'rejected', v_rejected);
end;
$$;
revoke all on function public.import_my_workouts(jsonb) from public, anon;
grant execute on function public.import_my_workouts(jsonb) to authenticated;

drop function if exists public.record_import_usage(integer);
drop table if exists public.import_usage;

-- audit_row (019)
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

-- invite_partner (019)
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
  if exists (select 1 from public.partner_links where v_me in (requester_id, partner_id)) then
    raise exception 'Ya tienes un vínculo de pareja' using errcode = '23505';
  end if;
  select id into v_other from auth.users where lower(email) = v_email limit 1;
  if v_other is null or exists (select 1 from public.partner_links where v_other in (requester_id, partner_id)) then
    return gen_random_uuid();
  end if;
  insert into public.partner_links (requester_id, partner_id) values (v_me, v_other) returning id into v_id;
  return v_id;
end;
$$;

-- respond_partner (017)
create or replace function public.respond_partner(p_link_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.partner_links where id = p_link_id and partner_id = auth.uid() and status = 'pendiente'
  ) then
    raise exception 'Invitación no encontrada' using errcode = 'P0002';
  end if;
  if p_accept then
    update public.partner_links set status = 'aceptada', accepted_at = now() where id = p_link_id;
  else
    delete from public.partner_links where id = p_link_id;
  end if;
end;
$$;

-- my_partner (019)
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
  where auth.uid() in (l.requester_id, l.partner_id);
$$;

revoke all on function public.invite_partner(text) from public, anon;
revoke all on function public.respond_partner(uuid, boolean) from public, anon;
revoke all on function public.my_partner() from public, anon;
grant execute on function public.invite_partner(text) to authenticated;
grant execute on function public.respond_partner(uuid, boolean) to authenticated;
grant execute on function public.my_partner() to authenticated;

-- Storage: política de INSERT de 024 (sin tope de objetos).
do $$
begin
  if to_regclass('storage.objects') is null then
    return;
  end if;
  begin
    drop policy if exists "ejercicio_img_insertar" on storage.objects;
    create policy "ejercicio_img_insertar" on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'exercise-images'
        and split_part(name, '/', 1) = (select auth.uid())::text
        and name ~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]{8,64}\.(webp|jpg)$'
      );
  exception when insufficient_privilege then
    raise notice 'Sin privilegio sobre storage.* (%): restaura a mano la política ejercicio_img_insertar de 024.', sqlerrm;
  end;
end;
$$;

drop function if exists public.own_exercise_image_count();

-- Privilegios por defecto de supabase_admin: los de Supabase (sin privilegio no se hace nada).
do $$
begin
  alter default privileges for role supabase_admin in schema public grant all on tables to anon;
  alter default privileges for role supabase_admin in schema public grant all on sequences to anon;
  alter default privileges for role supabase_admin in schema public grant all on functions to anon;
  alter default privileges for role supabase_admin in schema public grant truncate, references, trigger on tables to authenticated;
exception when insufficient_privilege then
  raise notice 'Sin privilegio para restaurar los privilegios por defecto de supabase_admin (%).', sqlerrm;
end;
$$;

notify pgrst, 'reload schema';
