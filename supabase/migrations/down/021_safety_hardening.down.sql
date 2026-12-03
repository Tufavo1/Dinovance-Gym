-- Reversa de 021. Quita el trigger, las funciones nuevas y la tabla de ofertas, y restaura las
-- definiciones previas (017 y 020) de share_routine_with_partner y exercise_block_reasons.
-- AVISO: al borrar public.routine_share_offers SE PIERDEN las ofertas pendientes (y el historial de
-- ofertas aceptadas/rechazadas). Las rutinas ya aceptadas (copiadas) no se tocan. Antes de revertir
-- en producción conviene contar: select status, count(*) from public.routine_share_offers group by 1;
drop trigger if exists routine_exercises_safety on public.routine_exercises;
drop function if exists public.routine_exercises_safety();
drop function if exists public.accept_routine_share(uuid);
drop function if exists public.decline_routine_share(uuid);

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
  v_new uuid;
  v_day record;
  v_new_day uuid;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if not exists (select 1 from public.routines where id = p_routine_id and user_id = v_me) then
    raise exception 'Rutina no encontrada' using errcode = 'P0002';
  end if;
  select case when requester_id = v_me then partner_id else requester_id end into v_other
  from public.partner_links
  where v_me in (requester_id, partner_id) and status = 'aceptada';
  if v_other is null then
    raise exception 'No tienes un vínculo de pareja aceptado' using errcode = 'P0002';
  end if;
  if (select count(*) from public.routines where user_id = v_other) >= 50 then
    raise exception 'La otra persona ya tiene demasiadas rutinas guardadas' using errcode = '22023';
  end if;
  select coalesce(nullif(full_name, ''), 'tu pareja') into v_name from public.profiles where id = v_me;

  insert into public.routines (user_id, name, goal, days_per_week, is_active, place, notes, shared_from, shared_by_name)
  select v_other, left(r.name || ' (compartida)', 120), r.goal, r.days_per_week, false, r.place,
         'Rutina compartida. Las cargas son tuyas: salen de tu propio historial.', v_me, v_name
  from public.routines r where r.id = p_routine_id
  returning id into v_new;

  for v_day in select * from public.routine_days where routine_id = p_routine_id order by day_index loop
    insert into public.routine_days (routine_id, day_index, name, estimated_minutes, objective)
    values (v_new, v_day.day_index, v_day.name, v_day.estimated_minutes, v_day.objective)
    returning id into v_new_day;

    insert into public.routine_exercises
      (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds, notes, rir_min, rir_max, tempo, rationale)
    select v_new_day, e.exercise_id, e.position, e.sets, e.reps_min, e.reps_max, e.rest_seconds, e.notes,
           e.rir_min, e.rir_max, e.tempo, e.rationale
    from public.routine_exercises e where e.day_id = v_day.id;
  end loop;

  return v_new;
end;
$$;
revoke all on function public.share_routine_with_partner(uuid) from public, anon;
grant execute on function public.share_routine_with_partner(uuid) to authenticated;

create or replace function public.exercise_block_reasons(p_exercise_id text)
returns table (code text, message text)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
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
    raise exception 'Sin sesión' using errcode = '42501';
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
revoke all on function public.exercise_block_reasons(text) from public, anon;
grant execute on function public.exercise_block_reasons(text) to authenticated;

drop function if exists public._exercise_restrictions_for(uuid, text);
drop table if exists public.routine_share_offers;
notify pgrst, 'reload schema';
