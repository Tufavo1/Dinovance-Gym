-- 034: endurecimiento tras la auditoría de seguridad (registro VULN del 2026-12-21).
-- Reemplaza funciones con la misma firma (my_partner no cambia: la versión con el correo enmascarado es my_partner_v2) y AGREGA una tabla, funciones, restricciones
-- y disparadores. Es seguro ejecutarla más de una vez. Reversa: migrations/down/034_hardening.down.sql
--
--  * VULN-002 handle_new_user: el metadato del registro (nombre, teléfono, nacimiento, sexo, peso, estatura, país) se
--    copiaba a profiles pero quedaba también en auth.users.raw_user_meta_data y, por tanto, en cada JWT. Un disparador
--    BEFORE INSERT en auth.users guarda ese metadato en una variable de la transacción (una por usuario) y lo quita de la fila;
--    el disparador AFTER existente (handle_new_user) lo lee de ahí y crea el perfil. (El perfil no se puede crear en el
--    BEFORE: su clave foránea exige que la fila de auth.users ya exista.) Sin la variable (otro origen) usa NEW como antes.
--    GoTrue hace después un UPDATE con el metadato completo: el disparador también actúa en UPDATE de ese campo y, si el
--    perfil ya existe, vuelve a quitar las claves. Las cuentas existentes se limpian con un UPDATE de esas claves (los datos
--    ya están en profiles); si el rol que migra no tiene permiso, solo avisa (hay SQL manual en la documentación).
--  * VULN-003 topes de longitud (NOT VALID + VALIDATE) en columnas de escritura directa: profiles.country, listas de
--    health_profiles, place_equipment, injury_records.body_area, routines.goal/place, fitness_goals.measure_kind y
--    exercise_id de las tablas con escritura directa. Si hay filas anteriores fuera de rango la restricción queda NOT VALID
--    (rige para lo nuevo) con un aviso.
--  * VULN-006 publish_routine: el alias solo admite letras latinas (con tildes y ñ), dígitos, espacio, punto y guion; la
--    lista de bloqueo (dinovance, oficial, admin, soporte) se aplica tras normalizar (tildes, separadores, 0/1/3/4/5).
--  * VULN-010 invitaciones de pareja: my_partner_v2() devuelve lo mismo que my_partner() más partner_email_masked (correo del emisor enmascarado, solo en la
--    invitación entrante pendiente) y invite_partner limita a 5 invitaciones por emisor y 24 h (DG010, tabla
--    partner_invite_log sin acceso directo). mask_email(text) es una función pura.
--  * VULN-011 delete_my_account: antes de borrar anonimiza routines.shared_by_name de lo que compartí.
--  * VULN-014 privilegios: se quitan INSERT/UPDATE de partner_links (nada los usa: la escritura es por RPC definer) y todo
--    lo de app_migrations para authenticated.
--  * Consentimiento (riesgo de la 033): los disparadores health_consent_guard (health_profiles) e injury_consent_guard
--    (injury_records) rechazan con DG012, a quien escribe como authenticated, datos de salud sin consentimiento vigente.
--    En una fila anterior que ya los traía solo se rechaza lo que se CAMBIA a un valor no vacío; vaciar siempre se puede.
-- Compatibilidad: la app anterior sigue funcionando (my_partner() no cambia; el alias normal pasa).

-- ---------- 0. Funciones auxiliares ----------
-- Lista de textos acotada: como mucho p_max_n elementos de p_max_len caracteres (para CHECK; no admite subconsultas).
create or replace function public._text_array_ok(p_a text[], p_max_n integer, p_max_len integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_a is null or (cardinality(p_a) <= p_max_n and not exists (select 1 from unnest(p_a) e where char_length(e) > p_max_len));
$$;
revoke all on function public._text_array_ok(text[], integer, integer) from public, anon, authenticated;
grant execute on function public._text_array_ok(text[], integer, integer) to authenticated;

-- Correo enmascarado: 'jose@gmail.com' -> 'jo***@g***.com'. Parte local: 2 letras (1 si tiene menos de 3); dominio: la
-- inicial y el último tramo. Entradas que no son un correo (sin @, con varios, vacías) devuelven null.
create or replace function public.mask_email(p_email text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := lower(btrim(coalesce(p_email, '')));
  v_local text;
  v_domain text;
  v_tld text;
begin
  if v = '' or char_length(v) > 254 or char_length(v) - char_length(replace(v, '@', '')) <> 1 then
    return null;
  end if;
  v_local := split_part(v, '@', 1);
  v_domain := split_part(v, '@', 2);
  if v_local = '' or v_domain = '' then
    return null;
  end if;
  v_tld := case when position('.' in v_domain) > 0 then '.' || (regexp_match(v_domain, '([^.]*)$'))[1] else '' end;
  return left(v_local, case when char_length(v_local) >= 3 then 2 else 1 end) || '***@' || left(v_domain, 1) || '***' || v_tld;
end;
$$;
revoke all on function public.mask_email(text) from public, anon, authenticated;

-- ---------- 1. VULN-002: el metadato de registro no se queda en auth.users ----------
create or replace function public.scrub_new_user_metadata()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_keys constant text[] := array['full_name', 'phone', 'birth_date', 'gender', 'weight_kg', 'height_cm', 'country'];
begin
  if new.raw_user_meta_data is null or not (new.raw_user_meta_data ?| c_keys) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    -- Una variable por usuario (is_local = true: vive solo en esta transacción), porque una sentencia puede crear varios.
    perform set_config('dinovance.signup_' || replace(new.id::text, '-', ''), new.raw_user_meta_data::text, true);
    new.raw_user_meta_data := new.raw_user_meta_data - c_keys;
  elsif exists (select 1 from public.profiles p where p.id = new.id) then
    -- GoTrue, después del INSERT, hace un UPDATE con el metadato completo: si el perfil ya existe, los datos ya están
    -- copiados y se vuelven a quitar.
    new.raw_user_meta_data := new.raw_user_meta_data - c_keys;
  end if;
  return new;
end;
$$;
revoke all on function public.scrub_new_user_metadata() from public, anon, authenticated;
drop trigger if exists scrub_user_metadata on auth.users;
create trigger scrub_user_metadata before insert or update of raw_user_meta_data on auth.users
  for each row execute function public.scrub_new_user_metadata();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta jsonb;
begin
  begin
    v_meta := coalesce(
      nullif(current_setting('dinovance.signup_' || replace(new.id::text, '-', ''), true), '')::jsonb,
      new.raw_user_meta_data, '{}'::jsonb);
    insert into public.profiles (id, full_name, phone, birth_date, gender, weight_kg, height_cm, country)
    values (
      new.id,
      nullif(left(btrim(v_meta ->> 'full_name'), 120), ''),
      nullif(left(btrim(v_meta ->> 'phone'), 30), ''),
      nullif(v_meta ->> 'birth_date', '')::date,
      nullif(v_meta ->> 'gender', ''),
      nullif(v_meta ->> 'weight_kg', '')::numeric,
      nullif(v_meta ->> 'height_cm', '')::numeric,
      nullif(left(btrim(v_meta ->> 'country'), 60), '')
    );
  exception when others then
    insert into public.profiles (id) values (new.id);
  end;
  return new;
end;
$$;

-- Cuentas existentes: los datos ya están en profiles; se quitan del metadato (y de los JWT que se emitan desde ahora).
-- Si el rol que migra no puede escribir en auth.users (Supabase alojado), no se aborta el despliegue: se avisa y la
-- limpieza se hace a mano con el SQL de respaldo de docs/SEGURIDAD-Y-DATOS.md (sección 6.6).
do $$
begin
  update auth.users u
     set raw_user_meta_data = u.raw_user_meta_data - array['full_name', 'phone', 'birth_date', 'gender', 'weight_kg', 'height_cm', 'country']
   where u.raw_user_meta_data ?| array['full_name', 'phone', 'birth_date', 'gender', 'weight_kg', 'height_cm', 'country']
     and exists (select 1 from public.profiles p where p.id = u.id);
exception when insufficient_privilege then
  raise notice 'No se pudo limpiar auth.users.raw_user_meta_data de las cuentas existentes (permiso insuficiente): hazlo a mano, ver docs/SEGURIDAD-Y-DATOS.md 6.6';
end;
$$;

-- ---------- 2. VULN-003: topes de longitud (NOT VALID + intento de validar) ----------
do $$
declare
  c record;
begin
  for c in
    select * from (values
      ('profiles',            'profiles_country_len_check',               'country is null or char_length(country) <= 60'),
      ('health_profiles',     'health_profiles_places_len_check',         'public._text_array_ok(places, 30, 80)'),
      ('health_profiles',     'health_profiles_past_activities_len_check', 'public._text_array_ok(past_activities, 30, 80)'),
      ('health_profiles',     'health_profiles_sports_len_check',         'public._text_array_ok(sports, 30, 80)'),
      ('health_profiles',     'health_profiles_place_equipment_size_check', 'jsonb_typeof(place_equipment) = ''object'' and pg_column_size(place_equipment) < 8000'),
      ('injury_records',      'injury_records_body_area_len_check',       'char_length(body_area) <= 60'),
      ('routines',            'routines_goal_len_check',                  'goal is null or char_length(goal) <= 120'),
      ('routines',            'routines_place_len_check',                 'place is null or char_length(place) <= 120'),
      ('fitness_goals',       'fitness_goals_measure_kind_len_check',     'measure_kind is null or char_length(measure_kind) <= 60'),
      ('fitness_goals',       'fitness_goals_exercise_id_len_check',      'exercise_id is null or char_length(exercise_id) <= 80'),
      ('adaptation_decisions', 'adaptation_decisions_exercise_id_len_check', 'char_length(exercise_id) <= 80'),
      ('exercise_load_settings', 'exercise_load_settings_exercise_id_len_check', 'char_length(exercise_id) <= 80'),
      ('exercise_one_rm',     'exercise_one_rm_exercise_id_len_check',    'char_length(exercise_id) <= 80'),
      ('exercise_preferences', 'exercise_preferences_exercise_id_len_check', 'char_length(exercise_id) <= 80'),
      ('exercise_ratings',    'exercise_ratings_exercise_id_len_check',   'char_length(exercise_id) <= 80'),
      ('load_recommendations', 'load_recommendations_exercise_id_len_check', 'char_length(exercise_id) <= 80'),
      ('routine_exercises',   'routine_exercises_exercise_id_len_check',  'char_length(exercise_id) <= 80'),
      ('set_logs',            'set_logs_exercise_id_len_check',           'char_length(exercise_id) <= 80')
    ) as x(tbl, name, expr)
  loop
    if not exists (
      select 1 from pg_constraint where conname = c.name and conrelid = ('public.' || c.tbl)::regclass
    ) then
      execute format('alter table public.%I add constraint %I check (%s) not valid', c.tbl, c.name, c.expr);
    end if;
    if exists (
      select 1 from pg_constraint
      where conname = c.name and conrelid = ('public.' || c.tbl)::regclass and not convalidated
    ) then
      begin
        execute format('alter table public.%I validate constraint %I', c.tbl, c.name);
      exception when others then
        raise notice 'La restricción public.%.% queda NOT VALID: hay filas existentes fuera de rango (%). Corrígelas y ejecuta ALTER TABLE ... VALIDATE CONSTRAINT.', c.tbl, c.name, sqlerrm;
      end;
    end if;
  end loop;
end;
$$;

-- ---------- 3. VULN-006: alias de publicación ----------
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
  -- Solo letras latinas (con tildes y ñ), dígitos, espacio, punto y guion: sin homógrafos (cirílico, griego...), emojis,
  -- caracteres de control ni invisibles.
  if char_length(v_alias) > 40 or v_alias !~ '^[A-Za-z0-9ÁÀÂÄÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇáàâäãéèêëíìîïóòôöõúùûüñç .-]+$' then
    raise exception 'El nombre público admite hasta 40 caracteres: letras latinas, dígitos, espacio, punto y guion'
      using errcode = '22023';
  end if;
  -- Lista de bloqueo sobre el alias normalizado: minúsculas, sin tildes, sin separadores (espacio, punto, guion) y con los
  -- dígitos y letras que imitan a otras (0 o, 1 i, 3 e, 4 a, 5 s, 7 t, l i): se pliegan a una sola forma antes de comparar.
  if translate(lower(translate(v_alias, 'ÁÀÂÄÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇ', 'AAAAAEEEEIIIIOOOOOUUUUNC')),
               'áàâäãéèêëíìîïóòôöõúùûüñç013457l .-', 'aaaaaeeeeiiiiooooouuuuncoieasti')
       ~ '(dinovance|oficiai|admin|soporte)' then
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

-- ---------- 4. VULN-010: correo enmascarado y tope diario de invitaciones ----------
create table if not exists public.partner_invite_log (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists partner_invite_log_user_idx on public.partner_invite_log (user_id, created_at desc);
alter table public.partner_invite_log enable row level security;
-- Sin políticas ni privilegios: solo invite_partner (SECURITY DEFINER) lee y escribe.
revoke all on table public.partner_invite_log from public, anon, authenticated;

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
  -- Tope diario por emisor (VULN-010): 5 invitaciones que responden (incluidas las neutras) en 24 horas. Los intentos que
  -- fallan después revierten su fila del registro. Se serializa por emisor para que dos llamadas simultáneas no se pasen.
  perform pg_advisory_xact_lock(hashtextextended('invite:' || v_me::text, 0));
  delete from public.partner_invite_log where user_id = v_me and created_at < now() - interval '2 days';
  if (select count(*) from public.partner_invite_log
      where user_id = v_me and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'Llegaste al máximo de 5 invitaciones de pareja por día' using errcode = 'DG010', detail = 'partner_invite_log';
  end if;
  insert into public.partner_invite_log (user_id) values (v_me);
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

-- my_partner() NO cambia (la app anterior la sigue usando y las migraciones 017/019/028 se reaplican sin error: cambiar su
-- tipo de retorno lo impediría). La versión con el correo enmascarado es my_partner_v2().
create or replace function public.my_partner_v2()
returns table (
  link_id uuid,
  partner_user_id uuid,
  partner_name text,
  status text,
  i_invited boolean,
  i_share boolean,
  partner_shares boolean,
  partner_email_masked text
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
    case when l.requester_id = auth.uid() then l.partner_shares_stats else l.requester_shares_stats end,
    -- Solo en la invitación ENTRANTE pendiente: el correo de quien invita, enmascarado (nunca completo).
    case when l.status = 'pendiente' and l.requester_id <> auth.uid() then public.mask_email(u.email) end
  from public.partner_links l
  left join public.profiles p
    on p.id = case when l.requester_id = auth.uid() then l.partner_id else l.requester_id end
  left join auth.users u
    on u.id = l.requester_id
  where auth.uid() in (l.requester_id, l.partner_id)
    and (l.status = 'aceptada' or l.created_at > now() - interval '7 days')
  order by (l.status = 'aceptada') desc, l.created_at desc;
$$;

revoke all on function public.invite_partner(text) from public, anon;
revoke all on function public.my_partner_v2() from public, anon;
grant execute on function public.invite_partner(text) to authenticated;
grant execute on function public.my_partner_v2() to authenticated;

-- ---------- 5. VULN-011: borrar la cuenta anonimiza el nombre en lo compartido ----------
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

  -- VULN-011: las rutinas que compartí con mi pareja guardan mi nombre (shared_by_name) y la clave foránea shared_from
  -- pasa a null al borrar la cuenta: se anonimiza ANTES, mientras todavía se pueden identificar.
  update public.routines set shared_by_name = 'tu pareja' where shared_from = v_me and shared_by_name is distinct from 'tu pareja';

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

-- ---------- 6. VULN-014: privilegios mínimos ----------
-- partner_links: la escritura es por RPC definer y el cliente solo borra (política vinculo_borrar).
revoke insert, update on table public.partner_links from authenticated;
-- app_migrations: solo la gestiona el despliegue (service_role / postgres).
revoke all on table public.app_migrations from authenticated;

-- ---------- 7. Consentimiento de salud exigido por la base ----------
-- Solo actúa sobre escrituras hechas como authenticated (cliente o RPC SECURITY INVOKER como save_onboarding); las RPC
-- SECURITY DEFINER, service_role y las migraciones quedan fuera. Código DG012 (el mismo de publish_routine).
create or replace function public._health_consent_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Filas de otra persona: no es asunto de esta guarda; la política de RLS las rechaza (42501).
  if current_user <> 'authenticated' or new.user_id is distinct from auth.uid() then
    return new;
  end if;
  if tg_table_name = 'injury_records' then
    if not exists (select 1 from public.health_profiles h where h.user_id = new.user_id and h.consent_health_data) then
      raise exception 'Para guardar datos de salud debes aceptar el consentimiento de datos de salud' using errcode = 'DG012';
    end if;
    return new;
  end if;
  -- health_profiles. En un INSERT ... ON CONFLICT la fila nueva puede no traer la clave de consentimiento: si ya existe
  -- una fila con consentimiento, ese consentimiento sigue vigente (el UPDATE posterior vuelve a validar).
  if new.consent_health_data
     or (tg_op = 'INSERT' and exists (select 1 from public.health_profiles h where h.user_id = new.user_id and h.consent_health_data)) then
    return new;
  end if;
  if (new.pregnancy_status <> 'no' and (tg_op = 'INSERT' or new.pregnancy_status is distinct from old.pregnancy_status))
     or (new.has_medical_condition and (tg_op = 'INSERT' or new.has_medical_condition is distinct from old.has_medical_condition))
     or (nullif(btrim(new.medical_notes), '') is not null and (tg_op = 'INSERT' or new.medical_notes is distinct from old.medical_notes))
     or (new.sleep_hours is not null and (tg_op = 'INSERT' or new.sleep_hours is distinct from old.sleep_hours))
     or (new.stress_level is not null and (tg_op = 'INSERT' or new.stress_level is distinct from old.stress_level))
     or (new.nutrition_phase is not null and (tg_op = 'INSERT' or new.nutrition_phase is distinct from old.nutrition_phase)) then
    raise exception 'Para guardar datos de salud debes aceptar el consentimiento de datos de salud' using errcode = 'DG012';
  end if;
  return new;
end;
$$;
revoke all on function public._health_consent_guard() from public, anon, authenticated;

drop trigger if exists health_consent_guard on public.health_profiles;
create trigger health_consent_guard before insert or update on public.health_profiles
  for each row execute function public._health_consent_guard();
drop trigger if exists injury_consent_guard on public.injury_records;
create trigger injury_consent_guard before insert or update on public.injury_records
  for each row execute function public._health_consent_guard();
