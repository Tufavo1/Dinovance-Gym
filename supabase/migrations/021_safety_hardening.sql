-- Endurecimiento de seguridad (ADR-004). Es seguro ejecutarla más de una vez.
-- Reversa: migrations/down/021_safety_hardening.down.sql
--
-- H1  Trigger BEFORE INSERT OR UPDATE OF exercise_id en public.routine_exercises: ninguna escritura directa
--     (sin pasar por las RPC) puede dejar un ejercicio contraindicado para el DUEÑO de la rutina. El dueño
--     se resuelve por routine_days -> routines.user_id (nunca auth.uid()).
-- H2  Compartir una rutina ya no escribe en la cuenta de la otra persona: crea una OFERTA
--     (public.routine_share_offers). La otra persona la acepta (accept_routine_share, que copia solo lo
--     no bloqueado para ella) o la rechaza (decline_routine_share). Lo que recibe quien comparte no
--     depende de las lesiones, el embarazo ni la condición de la otra persona.
--
-- Compatibilidad: solo agrega objetos y cambia el efecto de share_routine_with_partner (mismo nombre, misma
-- firma, mismo tipo uuid de retorno: ahora es el id de la OFERTA, no el de una rutina). La app anterior
-- sigue llamándola sin error, pero la otra persona debe aceptar la oferta para recibir la copia (la app
-- anterior no tiene esa pantalla: hasta publicar la nueva, compartir queda en pendiente). No modifica ni
-- borra datos; las rutinas ya compartidas no se tocan. Sin pérdida de datos.

-- ---------- Núcleo de validación: motivos de bloqueo de un ejercicio para UNA persona ----------
-- Misma lógica que 020, parametrizada por la persona. Interna: sin EXECUTE para public, anon ni
-- authenticated; solo la llaman exercise_block_reasons (con auth.uid()) y el trigger (con el dueño).
-- Nunca devuelve descripciones privadas (solo código y un texto fijo con la zona).
create or replace function public._exercise_restrictions_for(p_user uuid, p_exercise_id text)
returns table (code text, message text)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := p_user;
  v_ex public.exercises%rowtype;
  v_preg text;
  v_cond boolean;
  v_age integer;
  v_areas text[];
  v_high boolean;
  v_preg_block boolean;
  v_post_block boolean;
begin
  if v_uid is null then
    raise exception 'Sin persona' using errcode = '22023';
  end if;
  select * into v_ex from public.exercises e where e.id = p_exercise_id;
  if not found then
    code := 'EJERCICIO_DESCONOCIDO';
    message := 'Un ejercicio del plan no existe en el catálogo.';
    return next;
    return;
  end if;

  select h.pregnancy_status, h.has_medical_condition into v_preg, v_cond
  from public.health_profiles h where h.user_id = v_uid;
  v_preg := coalesce(v_preg, 'no');
  v_cond := coalesce(v_cond, false);
  select extract(year from age(current_date, p.birth_date))::integer into v_age
  from public.profiles p where p.id = v_uid;

  -- Lesiones activas que cargan este ejercicio.
  select coalesce(array_agg(distinct i.body_area order by i.body_area), '{}'::text[]) into v_areas
  from public.injury_records i
  where i.user_id = v_uid and i.status = 'activa'
    and (
      -- Contraindicación manual de este ejercicio para la zona (catálogo public.exercise_contraindications).
      exists (select 1 from public.exercise_contraindications c where c.exercise_id = v_ex.id and c.body_area = i.body_area)
      or exists (
      select 1 from public.safety_rules r
      where r.rule = 'lesion' and r.area = i.body_area
        and (
          (r.kind = 'patron' and r.value = coalesce(v_ex.movement_pattern, ''))
          or (r.kind = 'categoria' and r.value = v_ex.category)
          or (r.kind = 'nombre_regex' and lower(v_ex.name) ~* r.value)
          or (v_ex.category is distinct from 'cardio' and v_ex.category is distinct from 'stretching' and (
                (r.kind = 'musculo' and (r.value = any (v_ex.primary_muscles) or r.value = any (v_ex.secondary_muscles)))
                or (r.kind = 'musculo_cirugia' and i.kind = 'cirugia' and r.value = any (v_ex.primary_muscles))))
        )
      )
    );
  if coalesce(array_length(v_areas, 1), 0) > 0 then
    code := 'CONTRA_LESION';
    message := 'Lesión activa (' || array_to_string(v_areas, ', ') || '): este ejercicio carga esa zona.';
    return next;
  end if;

  v_high := exists (
    select 1 from public.safety_rules r
    where r.rule = 'riesgo_alto' and r.kind = 'categoria' and r.value = v_ex.category
  );

  if v_preg = 'embarazada' then
    v_preg_block := exists (
      select 1 from public.safety_rules r
      where r.rule = 'embarazo' and (
        (r.kind = 'nombre_regex' and lower(v_ex.name) ~* r.value)
        or (r.kind = 'patron' and r.value = coalesce(v_ex.movement_pattern, ''))
        or (r.kind = 'musculo_primario' and r.value = any (v_ex.primary_muscles))
        or (r.kind = 'instruccion_regex'
            and (array_to_string(v_ex.instructions, E'\n') ~* r.value or array_to_string(v_ex.instructions_es, E'\n') ~* r.value))
        -- Peso libre con empuje horizontal / aperturas de pecho: se hace tumbada o reclinada.
        or (r.kind = 'equipo_pecho' and r.value = coalesce(v_ex.equipment, '')
            and (case when v_ex.movement_pattern is not null
                      then exists (select 1 from public.safety_rules h
                                   where h.rule = 'embarazo' and h.kind = 'patron_pecho' and h.value = v_ex.movement_pattern)
                      else v_ex.primary_muscles[1] = 'chest' end))
      )
    );
    if v_preg_block or v_high then
      code := 'CONTRA_EMBARAZO';
      message := 'Durante el embarazo se evita este ejercicio (impacto, posición o presión abdominal).';
      return next;
    end if;
  end if;

  v_post_block := v_preg = 'posparto' and (
    v_high or exists (
      select 1 from public.safety_rules r
      where r.rule = 'posparto' and (
        (r.kind = 'nombre_regex' and lower(v_ex.name) ~* r.value)
        or (r.kind = 'patron' and r.value = coalesce(v_ex.movement_pattern, ''))
      )
    )
  );
  if v_post_block or (v_high and (v_cond or coalesce(v_age, 0) >= 60)) then
    code := 'CONTRA_CONDICION';
    message := 'Por tu condición de salud, edad o posparto se evita este ejercicio (alto riesgo).';
    return next;
  end if;
end;
$$;
revoke all on function public._exercise_restrictions_for(uuid, text) from public, anon, authenticated;

-- exercise_block_reasons(text): misma firma y resultado que en 020, para la persona autenticada.
-- Pasa a SECURITY DEFINER SOLO porque la función interna no es ejecutable por authenticated; sigue
-- leyendo únicamente los datos de auth.uid() (no recibe el id de nadie) y exige sesión.
create or replace function public.exercise_block_reasons(p_exercise_id text)
returns table (code text, message text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  return query select r.code, r.message from public._exercise_restrictions_for(auth.uid(), p_exercise_id) r;
end;
$$;
revoke all on function public.exercise_block_reasons(text) from public, anon;
grant execute on function public.exercise_block_reasons(text) to authenticated;

-- ---------- H1: trigger en routine_exercises ----------
-- SECURITY DEFINER imprescindible: el trigger corre con los privilegios de quien escribe y la función
-- interna no es ejecutable por authenticated. No es invocable por usuarios (devuelve trigger y se le
-- revoca EXECUTE). Valida contra el dueño de la rutina, no contra quien escribe.
create or replace function public.routine_exercises_safety()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_code text;
  v_msg text;
begin
  select r.user_id into v_owner
  from public.routine_days d
  join public.routines r on r.id = d.routine_id
  where d.id = new.day_id;
  -- Contexto de la API sin usuario (anon, o authenticated sin sub): nunca se valida ni se revela nada.
  if auth.uid() is null and auth.role() in ('authenticated', 'anon') then
    raise exception using errcode = '42501', message = 'permiso denegado';
  end if;
  if v_owner is null then
    -- Día inexistente: con usuario de la API se responde igual que si el día fuera ajeno (sin canal de existencia).
    if auth.uid() is not null then
      raise exception using errcode = '42501', message = 'permiso denegado';
    end if;
    return new; -- administración/migración: lo rechazan las claves foráneas
  end if;
  -- Quien escribe no es el dueño: este trigger corre ANTES de la WITH CHECK de RLS, así que no debe validar
  -- (el mensaje revelaría restricciones de salud del dueño). RLS rechazaría igual; lo anticipamos sin datos.
  -- Sin contexto de usuario de la API (service_role, administración, migraciones) se valida como dueño.
  if auth.uid() is not null and auth.uid() <> v_owner then
    raise exception using errcode = '42501', message = 'permiso denegado';
  end if;
  select b.code, b.message into v_code, v_msg
  from public._exercise_restrictions_for(v_owner, new.exercise_id) b
  order by b.code limit 1;
  if v_code is not null then
    raise exception '%: %', v_code, v_msg using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.routine_exercises_safety() from public, anon, authenticated;

drop trigger if exists routine_exercises_safety on public.routine_exercises;
create trigger routine_exercises_safety
  before insert or update of exercise_id on public.routine_exercises
  for each row execute function public.routine_exercises_safety();

-- ---------- H2: ofertas para compartir rutinas ----------
create table if not exists public.routine_share_offers (
  id                  uuid primary key default gen_random_uuid(),
  from_user           uuid not null references auth.users(id) on delete cascade,
  to_user             uuid not null references auth.users(id) on delete cascade,
  routine_name        text not null check (char_length(routine_name) between 1 and 120),
  -- Estructura de la rutina (días y ejercicios) SIN cargas y sin ids de rutina ni de día.
  payload             jsonb not null,
  status              text not null default 'pendiente' check (status in ('pendiente', 'aceptada', 'rechazada')),
  created_at          timestamptz not null default now(),
  decided_at          timestamptz,
  accepted_routine_id uuid references public.routines(id) on delete set null,
  constraint routine_share_offers_distinct check (from_user <> to_user)
);
create index if not exists routine_share_offers_to_idx on public.routine_share_offers (to_user, status);
create index if not exists routine_share_offers_from_idx on public.routine_share_offers (from_user, status);

alter table public.routine_share_offers enable row level security;
revoke all on public.routine_share_offers from public, anon, authenticated;
grant select on public.routine_share_offers to authenticated;
-- Solo lectura directa (remitente y destinatario). Crear y decidir pasa por las funciones de abajo.
drop policy if exists "oferta_lectura" on public.routine_share_offers;
create policy "oferta_lectura" on public.routine_share_offers
  for select to authenticated
  using ((select auth.uid()) in (from_user, to_user));

-- Compartir: crea la oferta y devuelve su id. SECURITY DEFINER como antes (escribe una fila que la
-- persona remitente no puede insertar directamente). No consulta ni revela nada de la otra persona
-- salvo el vínculo aceptado y el tope de ofertas/rutinas compartidas que ella misma envió.
create or replace function public.share_routine_with_partner(p_routine_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_other uuid;
  v_name text;
  v_goal text;
  v_days smallint;
  v_place text;
  v_payload jsonb;
  v_id uuid;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select r.name, r.goal, r.days_per_week, r.place into v_name, v_goal, v_days, v_place
  from public.routines r where r.id = p_routine_id and r.user_id = v_me;
  if not found then
    raise exception 'Rutina no encontrada' using errcode = 'P0002';
  end if;
  select case when requester_id = v_me then partner_id else requester_id end into v_other
  from public.partner_links
  where v_me in (requester_id, partner_id) and status = 'aceptada';
  if v_other is null then
    raise exception 'No tienes un vínculo de pareja aceptado' using errcode = 'P0002';
  end if;
  if (select count(*) from public.routine_share_offers o
        where o.from_user = v_me and o.to_user = v_other and o.status = 'pendiente')
     + (select count(*) from public.routines r where r.user_id = v_other and r.shared_from = v_me) >= 50 then
    raise exception 'La otra persona ya tiene demasiadas rutinas compartidas' using errcode = '22023';
  end if;

  select jsonb_build_object(
    'goal', v_goal, 'days_per_week', v_days, 'place', v_place,
    'days', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day_index', d.day_index, 'name', d.name, 'estimated_minutes', d.estimated_minutes,
        'objective', d.objective,
        'exercises', coalesce((
          select jsonb_agg(jsonb_build_object(
            'exercise_id', e.exercise_id, 'position', e.position, 'sets', e.sets,
            'reps_min', e.reps_min, 'reps_max', e.reps_max, 'rest_seconds', e.rest_seconds,
            'notes', e.notes, 'rir_min', e.rir_min, 'rir_max', e.rir_max,
            'tempo', e.tempo, 'rationale', e.rationale) order by e.position)
          from public.routine_exercises e where e.day_id = d.id), '[]'::jsonb)
      ) order by d.day_index)
      from public.routine_days d where d.routine_id = p_routine_id), '[]'::jsonb))
  into v_payload;

  insert into public.routine_share_offers (from_user, to_user, routine_name, payload)
  values (v_me, v_other, v_name, v_payload)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.share_routine_with_partner(uuid) from public, anon;
grant execute on function public.share_routine_with_partner(uuid) to authenticated;

-- Aceptar: solo la persona destinataria. SECURITY DEFINER porque la oferta no admite UPDATE directo
-- (cambiar su estado exige privilegios que authenticated no tiene); todo se acota a auth.uid() = to_user
-- y la copia queda a su nombre. Copia solo los ejercicios NO bloqueados para ella; lo omitido se
-- informa con código (sin descripciones privadas). Idempotente: si ya la aceptó, devuelve la misma rutina.
create or replace function public.accept_routine_share(p_offer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_o public.routine_share_offers%rowtype;
  v_name text;
  v_new uuid;
  v_day jsonb;
  v_new_day uuid;
  v_ex jsonb;
  v_code text;
  v_skipped jsonb := '[]'::jsonb;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select * into v_o from public.routine_share_offers where id = p_offer_id and to_user = v_me for update;
  if not found then
    raise exception 'Oferta no encontrada' using errcode = 'P0002';
  end if;
  if v_o.status = 'aceptada' then
    return jsonb_build_object('routine_id', v_o.accepted_routine_id, 'skipped', '[]'::jsonb);
  end if;
  if v_o.status <> 'pendiente' then
    raise exception 'La oferta ya fue decidida' using errcode = '22023';
  end if;
  if not exists (select 1 from public.partner_links
                 where status = 'aceptada' and v_me in (requester_id, partner_id)
                   and v_o.from_user in (requester_id, partner_id)) then
    raise exception 'No tienes un vínculo de pareja aceptado' using errcode = 'P0002';
  end if;
  if (select count(*) from public.routines where user_id = v_me) >= 50 then
    raise exception 'Ya tienes demasiadas rutinas guardadas' using errcode = '22023';
  end if;
  select coalesce(nullif(full_name, ''), 'tu pareja') into v_name from public.profiles where id = v_o.from_user;

  insert into public.routines (user_id, name, goal, days_per_week, is_active, place, notes, shared_from, shared_by_name)
  values (v_me, left(v_o.routine_name || ' (compartida)', 120), v_o.payload ->> 'goal',
          (v_o.payload ->> 'days_per_week')::smallint, false, v_o.payload ->> 'place',
          'Rutina compartida. Las cargas son tuyas: salen de tu propio historial.', v_o.from_user,
          coalesce(v_name, 'tu pareja'))
  returning id into v_new;

  for v_day in select d from jsonb_array_elements(v_o.payload -> 'days') d loop
    insert into public.routine_days (routine_id, day_index, name, estimated_minutes, objective)
    values (v_new, (v_day ->> 'day_index')::smallint, v_day ->> 'name',
            nullif(v_day ->> 'estimated_minutes', '')::smallint, v_day ->> 'objective')
    returning id into v_new_day;

    for v_ex in select e from jsonb_array_elements(v_day -> 'exercises') e loop
      select b.code into v_code
      from public._exercise_restrictions_for(v_me, v_ex ->> 'exercise_id') b
      order by b.code limit 1;
      if v_code is not null then
        v_skipped := v_skipped || jsonb_build_object('exercise_id', v_ex ->> 'exercise_id', 'code', v_code);
      else
        insert into public.routine_exercises
          (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds, notes, rir_min, rir_max, tempo, rationale)
        values (v_new_day, v_ex ->> 'exercise_id', (v_ex ->> 'position')::smallint, (v_ex ->> 'sets')::smallint,
                (v_ex ->> 'reps_min')::smallint, (v_ex ->> 'reps_max')::smallint,
                (v_ex ->> 'rest_seconds')::smallint, v_ex ->> 'notes',
                nullif(v_ex ->> 'rir_min', '')::smallint, nullif(v_ex ->> 'rir_max', '')::smallint,
                v_ex ->> 'tempo', v_ex ->> 'rationale');
      end if;
    end loop;
  end loop;

  update public.routine_share_offers
     set status = 'aceptada', decided_at = now(), accepted_routine_id = v_new
   where id = v_o.id;
  return jsonb_build_object('routine_id', v_new, 'skipped', v_skipped);
end;
$$;
revoke all on function public.accept_routine_share(uuid) from public, anon;
grant execute on function public.accept_routine_share(uuid) to authenticated;

create or replace function public.decline_routine_share(p_offer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select status into v_status from public.routine_share_offers
   where id = p_offer_id and to_user = auth.uid() for update;
  if not found then
    raise exception 'Oferta no encontrada' using errcode = 'P0002';
  end if;
  if v_status <> 'pendiente' then
    raise exception 'La oferta ya fue decidida' using errcode = '22023';
  end if;
  update public.routine_share_offers set status = 'rechazada', decided_at = now() where id = p_offer_id;
end;
$$;
revoke all on function public.decline_routine_share(uuid) from public, anon;
grant execute on function public.decline_routine_share(uuid) to authenticated;

notify pgrst, 'reload schema';
