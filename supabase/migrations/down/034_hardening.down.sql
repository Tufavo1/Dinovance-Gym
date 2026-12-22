-- Reversa de 034. Restaura (idéntico a antes) handle_new_user, publish_routine, invite_partner y delete_my_account,
-- quita los disparadores, la tabla partner_invite_log, las restricciones de longitud y las funciones nuevas, y devuelve los
-- privilegios que la 034 quitó a authenticated.
-- Pérdida de datos: el registro de invitaciones (partner_invite_log) y NADA más. NO restaura el metadato que la 034 quitó
-- de auth.users.raw_user_meta_data (los datos siguen en profiles) ni los nombres que delete_my_account ya anonimizó.

-- Consentimiento
drop trigger if exists health_consent_guard on public.health_profiles;
drop trigger if exists injury_consent_guard on public.injury_records;
drop function if exists public._health_consent_guard();

-- Privilegios (como estaban antes de la 034)
grant insert, update on table public.partner_links to authenticated;
grant select on table public.app_migrations to authenticated;

-- delete_my_account como en la 025
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  r record;
  v_name text;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;

  -- Ejercicios propios que usa otra persona (la pareja): se traspasan a quien los usa.
  for r in
    select e.id, e.name, h.user_id as heir
    from public.exercises e
    cross join lateral (
      select u.user_id from public._exercise_usage(e.id) u
      where u.user_id <> v_me
      order by u.user_id::text
      limit 1
    ) h
    where e.owner_id = v_me
  loop
    v_name := r.name;
    if exists (select 1 from public.exercises x where x.owner_id = r.heir and lower(x.name) = lower(v_name)) then
      v_name := left(r.name, 40) || ' (traspasado)';
    end if;
    if exists (select 1 from public.exercises x where x.owner_id = r.heir and lower(x.name) = lower(v_name)) then
      v_name := left(r.name, 40) || ' (traspasado ' || substr(md5(r.id), 1, 4) || ')';
    end if;
    update public.exercises
    set owner_id = r.heir, visibility = 'personal', images = '{}', name = v_name
    where id = r.id;
  end loop;

  -- Orden explícito: las claves foráneas hacia exercises no tienen cascada, y en la cascada de auth.users la
  -- fila del ejercicio podría borrarse antes que las rutinas o series que lo usan. Se quita primero lo que
  -- referencia a mis ejercicios (rutinas, entrenamientos con sus series, calificaciones, preferencias)...
  delete from public.workout_logs where user_id = v_me;
  delete from public.exercise_ratings where user_id = v_me;
  delete from public.routines where user_id = v_me;
  delete from public.exercise_preferences where user_id = v_me;
  -- ...luego mis ejercicios propios que quedan (los que usa otra persona ya se traspasaron)...
  delete from public.exercises where owner_id = v_me;
  -- ...y la cascada de claves foráneas borra el resto (perfil, salud, mensajes, vínculo de pareja...).
  delete from auth.users where id = v_me;
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- invite_partner como en la 028 (my_partner no cambió; my_partner_v2 se quita)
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

revoke all on function public.invite_partner(text) from public, anon;
grant execute on function public.invite_partner(text) to authenticated;
drop function if exists public.my_partner_v2();
drop table if exists public.partner_invite_log;

-- publish_routine como en la 031
create or replace function public.publish_routine(
  p_routine_id uuid, p_fields text[], p_description text, p_alias text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  c_allowed constant text[] := array['edad', 'sexo', 'peso', 'estatura', 'nivel', 'objetivo', 'dias',
                                     'lesiones', 'condiciones', 'embarazo'];
  v_fields text[];
  v_r public.routines%rowtype;
  v_desc text;
  v_alias text;
  v_payload jsonb;
  v_snap jsonb;
  v_own text[];
  v_id uuid;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if not coalesce((select h.consent_health_data from public.health_profiles h where h.user_id = v_me), false) then
    raise exception 'Para publicar una rutina debes aceptar el consentimiento de datos de salud en tu perfil'
      using errcode = 'DG012';
  end if;
  if p_fields is not null and (
       cardinality(p_fields) > 20
       or exists (select 1 from unnest(p_fields) f where f is null or not (f = any (c_allowed)))) then
    raise exception 'Campo de datos del creador no permitido' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct f order by f), '{}'::text[]) into v_fields from unnest(coalesce(p_fields, '{}'::text[])) f;

  v_desc := btrim(coalesce(p_description, ''));
  if char_length(v_desc) > 500 or translate(v_desc, E'\n\r\t', '') ~ '[[:cntrl:]]'
     or v_desc ~ '[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]' then
    raise exception 'La descripción admite hasta 500 caracteres, sin caracteres invisibles' using errcode = '22023';
  end if;
  v_alias := coalesce(nullif(btrim(p_alias), ''), 'Anónimo');
  if char_length(v_alias) > 40 or v_alias ~ '[[:cntrl:]]'
     or v_alias ~ '[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]' then
    raise exception 'El nombre público admite hasta 40 caracteres, sin caracteres invisibles' using errcode = '22023';
  end if;
  if translate(lower(v_alias), 'áàâäãéèêëíìîïóòôöõúùûüñç', 'aaaaaeeeeiiiiooooouuuunc') ~ '(dinovance|oficial|admin|soporte)' then
    raise exception 'Ese nombre público no está permitido' using errcode = '22023';
  end if;

  select * into v_r from public.routines r where r.id = p_routine_id and r.user_id = v_me;
  if not found then
    raise exception 'Rutina no encontrada' using errcode = 'P0002';
  end if;
  -- Un ejercicio propio no existe para las demás cuentas: solo se publican rutinas con ejercicios del catálogo.
  select array_agg(distinct re.exercise_id order by re.exercise_id) into v_own
  from public.routine_days d
  join public.routine_exercises re on re.day_id = d.id
  join public.exercises e on e.id = re.exercise_id
  where d.routine_id = p_routine_id and e.owner_id is not null;
  if v_own is not null then
    raise exception 'La rutina tiene ejercicios propios: solo se pueden publicar rutinas con ejercicios del catálogo'
      using errcode = 'DG001', detail = to_json(v_own)::text;
  end if;
  if not exists (select 1 from public.routine_days d join public.routine_exercises re on re.day_id = d.id
                 where d.routine_id = p_routine_id) then
    raise exception 'La rutina no tiene ejercicios' using errcode = '22023';
  end if;
  v_payload := public._routine_structure(p_routine_id);

  -- Instantánea con SOLO los campos elegidos, leídos aquí de los datos reales de quien publica.
  select jsonb_strip_nulls(jsonb_build_object(
    'edad',      case when 'edad' = any (v_fields) then public._band(extract(year from age(current_date, p.birth_date)), 5) end,
    'sexo',      case when 'sexo' = any (v_fields) then p.gender end,
    'peso_kg',   case when 'peso' = any (v_fields) then public._band(p.weight_kg, 5) end,
    'estatura_cm', case when 'estatura' = any (v_fields) then public._band(p.height_cm, 5) end,
    'nivel',     case when 'nivel' = any (v_fields) then h.experience end,
    'objetivo',  case when 'objetivo' = any (v_fields) then h.goal end,
    'dias',      case when 'dias' = any (v_fields) then h.days_per_week end,
    'embarazo',  case when 'embarazo' = any (v_fields) then coalesce(h.pregnancy_status, 'no') end,
    'lesiones',  case when 'lesiones' = any (v_fields) then coalesce((
                   select jsonb_agg(jsonb_build_object('zona', i.body_area, 'tipo', i.kind, 'estado', i.status)
                                    order by i.body_area, i.kind, i.id)
                   from public.injury_records i where i.user_id = v_me and i.kind <> 'condicion'), '[]'::jsonb) end,
    'condiciones', case when 'condiciones' = any (v_fields) then jsonb_build_object(
                   'medica', coalesce(h.has_medical_condition, false),
                   'afectadas', coalesce((
                     select jsonb_agg(jsonb_build_object('zona', i.body_area, 'estado', i.status)
                                      order by i.body_area, i.id)
                     from public.injury_records i where i.user_id = v_me and i.kind = 'condicion'), '[]'::jsonb)) end
  )) into v_snap
  from (select 1) one
  left join public.profiles p on p.id = v_me
  left join public.health_profiles h on h.user_id = v_me;

  -- Volver a publicar la misma rutina actualiza su publicación; dos publicaciones simultáneas se serializan.
  perform pg_advisory_xact_lock(hashtextextended('publish:' || v_me::text, 0));
  select id into v_id from public.routine_publications where owner_id = v_me and routine_id = p_routine_id;
  if v_id is not null then
    -- Volver a publicar sin cambios no mueve la publicación al principio de la lista (updated_at).
    update public.routine_publications
       set alias = v_alias, name = left(v_r.name, 120), description = v_desc, payload = v_payload,
           creator_snapshot = coalesce(v_snap, '{}'::jsonb), require_effort = v_r.require_effort, updated_at = now()
     where id = v_id
       and (alias, name, description, payload, creator_snapshot, require_effort)
           is distinct from (v_alias, left(v_r.name, 120), v_desc, v_payload, coalesce(v_snap, '{}'::jsonb), v_r.require_effort);
  else
    insert into public.routine_publications
      (owner_id, routine_id, alias, name, description, payload, creator_snapshot, require_effort)
    values (v_me, p_routine_id, v_alias, left(v_r.name, 120), v_desc, v_payload,
            coalesce(v_snap, '{}'::jsonb), v_r.require_effort)
    returning id into v_id;
  end if;
  return v_id;
end;
$$;
revoke all on function public.publish_routine(uuid, text[], text, text) from public, anon;
grant execute on function public.publish_routine(uuid, text[], text, text) to authenticated;

-- Topes de longitud
alter table public.profiles drop constraint if exists profiles_country_len_check;
alter table public.health_profiles drop constraint if exists health_profiles_places_len_check;
alter table public.health_profiles drop constraint if exists health_profiles_past_activities_len_check;
alter table public.health_profiles drop constraint if exists health_profiles_sports_len_check;
alter table public.health_profiles drop constraint if exists health_profiles_place_equipment_size_check;
alter table public.injury_records drop constraint if exists injury_records_body_area_len_check;
alter table public.routines drop constraint if exists routines_goal_len_check;
alter table public.routines drop constraint if exists routines_place_len_check;
alter table public.fitness_goals drop constraint if exists fitness_goals_measure_kind_len_check;
alter table public.fitness_goals drop constraint if exists fitness_goals_exercise_id_len_check;
alter table public.adaptation_decisions drop constraint if exists adaptation_decisions_exercise_id_len_check;
alter table public.exercise_load_settings drop constraint if exists exercise_load_settings_exercise_id_len_check;
alter table public.exercise_one_rm drop constraint if exists exercise_one_rm_exercise_id_len_check;
alter table public.exercise_preferences drop constraint if exists exercise_preferences_exercise_id_len_check;
alter table public.exercise_ratings drop constraint if exists exercise_ratings_exercise_id_len_check;
alter table public.load_recommendations drop constraint if exists load_recommendations_exercise_id_len_check;
alter table public.routine_exercises drop constraint if exists routine_exercises_exercise_id_len_check;
alter table public.set_logs drop constraint if exists set_logs_exercise_id_len_check;
drop function if exists public._text_array_ok(text[], integer, integer);

-- Metadato del registro: handle_new_user como en la 025 y sin el disparador BEFORE
drop trigger if exists scrub_user_metadata on auth.users;
drop function if exists public.scrub_new_user_metadata();
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    insert into public.profiles (id, full_name, phone, birth_date, gender, weight_kg, height_cm, country)
    values (
      new.id,
      nullif(left(btrim(new.raw_user_meta_data ->> 'full_name'), 120), ''),
      nullif(left(btrim(new.raw_user_meta_data ->> 'phone'), 30), ''),
      nullif(new.raw_user_meta_data ->> 'birth_date', '')::date,
      nullif(new.raw_user_meta_data ->> 'gender', ''),
      nullif(new.raw_user_meta_data ->> 'weight_kg', '')::numeric,
      nullif(new.raw_user_meta_data ->> 'height_cm', '')::numeric,
      nullif(left(btrim(new.raw_user_meta_data ->> 'country'), 60), '')
    );
  exception when others then
    insert into public.profiles (id) values (new.id);
  end;
  return new;
end;
$$;
drop function if exists public.mask_email(text);
