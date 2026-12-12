-- Ejercicios propios (ADR pendiente). Es seguro ejecutarla más de una vez.
-- Reversa: migrations/down/024_own_exercises.down.sql
--
-- Cualquiera de las dos personas puede crear un ejercicio que no está en el catálogo. Se guarda en la
-- MISMA tabla public.exercises (así las claves foráneas, las rutinas, las cargas y la validación de
-- seguridad funcionan sin duplicar tablas):
--   owner_id    null = catálogo global; uuid = ejercicio propio de esa persona.
--   visibility  'personal' (solo quien lo creó) | 'pareja' (también su pareja vinculada y aceptada).
-- Un ejercicio propio siempre es source = 'propio' y review_status = 'pendiente_revision': nunca
-- alimenta el generador automático (lo aplica el cliente) ni se considera curado.
--
-- Escritura: solo por las RPC create_own_exercise / update_own_exercise / set_own_exercise_visibility /
-- delete_own_exercise (SECURITY DEFINER). La tabla sigue sin escritura directa para authenticated (019).
-- Lectura (RLS): catálogo global + lo propio + lo 'pareja' de la pareja aceptada.
--
-- Reglas de uso (decisiones):
--  * Borrar: se RECHAZA (DG002) si el ejercicio aparece en alguna rutina, serie, calificación o
--    preferencia de cualquiera de las dos personas. El historial no se reescribe.
--  * Pasar a 'personal': se RECHAZA (DG003) si la pareja ya lo usa (se le rompería su rutina).
--  * Editar nombre, categoría, equipo, instrucciones, músculos o patrón mientras esté en uso: se RECHAZA
--    (DG006). La validación de seguridad (reglas por nombre, instrucción, equipo, patrón y músculo) depende
--    de esos campos y solo corre al guardar la rutina. Siguen editables nivel, mecánica, imágenes y visibilidad.
--  * Compartir una rutina con un ejercicio 'personal' propio: share_routine_with_partner lo
--    RECHAZA (DG001, con los ids en DETAIL) para que se cambie a 'pareja'.
--  * Códigos propios: DG001 compartir con ejercicio personal, DG002 en uso, DG003 lo usa la pareja,
--    DG004 tope de ejercicios propios, DG006 campos bloqueados por uso. 22023 = dato no válido.
--
-- Compatibilidad: solo agrega columnas (nulas), funciones y una política; la app anterior sigue
-- leyendo el catálogo (owner_id is null para todo lo existente). Sin pérdida de datos.
--
-- Exportación: export_my_data incluye 'own_exercises' (mis ejercicios, sin owner_id). Las IMÁGENES de Storage
-- NO viajan en el JSON.
--
-- Limitaciones conocidas (limpieza manual si hace falta):
--  * Vínculo de pareja roto: la pareja conserva en sus rutinas ejercicios 'pareja' que ya no puede leer
--    (la app debe tolerar un id ausente del catálogo).
--  * Borrar la cuenta de quien creó un ejercicio falla mientras la pareja lo use (claves foráneas sin cascada
--    en rutinas, series, calificaciones y preferencias): hay que retirarlo antes de esas tablas.
--  * Imágenes huérfanas: Storage no se limpia por SQL ni al borrar una cuenta ni si el cliente se cierra a
--    mitad de una subida. Limpiar a mano desde el panel de Storage (bucket exercise-images).
--
-- Storage: crea el bucket PRIVADO 'exercise-images' y sus políticas SOLO si el esquema storage existe
-- (proyecto con Storage habilitado). Si no existe, o si el rol que migra no tiene privilegio sobre storage.*
-- (insufficient_privilege), emite un NOTICE y NO aborta la migración: en ese caso crear el bucket y las
-- políticas a mano (o volver a ejecutar esta migración con un rol que pueda). Es idempotente.

-- ---------- Columnas y restricciones ----------
alter table public.exercises
  add column if not exists owner_id   uuid references auth.users(id) on delete cascade,
  add column if not exists visibility text;

do $$
begin
  alter table public.exercises drop constraint if exists exercises_source_check;
  alter table public.exercises add constraint exercises_source_check
    check (source in ('free-exercise-db', 'dinovance', 'propio'));
  alter table public.exercises drop constraint if exists exercises_own_check;
  alter table public.exercises add constraint exercises_own_check check (
    (owner_id is null and visibility is null and source <> 'propio')
    or (owner_id is not null and coalesce(visibility in ('personal', 'pareja'), false) and source = 'propio'
        and review_status = 'pendiente_revision' and cardinality(images) <= 3)
  );
end;
$$;

create index if not exists exercises_owner_idx on public.exercises (owner_id) where owner_id is not null;
-- Un nombre por persona (sin distinguir mayúsculas).
create unique index if not exists exercises_owner_name_uidx
  on public.exercises (owner_id, lower(name)) where owner_id is not null;

-- ---------- Ayudantes internos ----------
-- ¿Son pareja aceptada? Interna: sin EXECUTE para nadie salvo las funciones SECURITY DEFINER que la
-- llaman (partner_links no expone partner_id a authenticated desde 019).
create or replace function public._are_partners(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.partner_links l
    where l.status = 'aceptada'
      and ((l.requester_id = p_a and l.partner_id = p_b) or (l.requester_id = p_b and l.partner_id = p_a))
  );
$$;
revoke all on function public._are_partners(uuid, uuid) from public, anon, authenticated;

-- ¿Puede la persona autenticada ver un ejercicio con ese dueño y visibilidad? Solo habla de auth.uid():
-- no revela vínculos de otras personas. La usa la política RLS de exercises.
create or replace function public.exercise_is_visible(p_owner uuid, p_visibility text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_owner is null
      or p_owner = auth.uid()
      or (p_visibility = 'pareja' and auth.uid() is not null and public._are_partners(auth.uid(), p_owner));
$$;
revoke all on function public.exercise_is_visible(uuid, text) from public, anon;
grant execute on function public.exercise_is_visible(uuid, text) to authenticated;

-- Quién usa un ejercicio y si el uso impide borrarlo (restrictivo = la fila quedaría huérfana o bloquearía
-- la baja: rutinas, series, calificaciones y preferencias). Interna.
create or replace function public._exercise_usage(p_id text)
returns table (user_id uuid, restrictive boolean)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.user_id, true from public.routine_exercises re
    join public.routine_days d on d.id = re.day_id
    join public.routines r on r.id = d.routine_id where re.exercise_id = p_id
  union all
  select w.user_id, true from public.set_logs s
    join public.workout_logs w on w.id = s.workout_id where s.exercise_id = p_id
  union all select x.user_id, true from public.exercise_ratings x where x.exercise_id = p_id
  union all select x.user_id, true from public.exercise_preferences x where x.exercise_id = p_id
  union all select x.user_id, false from public.exercise_load_settings x where x.exercise_id = p_id
  union all select x.user_id, false from public.load_recommendations x where x.exercise_id = p_id
  union all select x.user_id, false from public.fitness_goals x where x.exercise_id = p_id;
$$;
revoke all on function public._exercise_usage(text) from public, anon, authenticated;

-- ---------- RLS de lectura ----------
drop policy if exists "catalogo_lectura" on public.exercises;
drop policy if exists "ejercicios_lectura" on public.exercises;
create policy "ejercicios_lectura" on public.exercises
  for select to authenticated
  using (owner_id is null or public.exercise_is_visible(owner_id, visibility));

-- ---------- Validación y normalización (interna) ----------
-- Devuelve la fila ya limpia (sin id). p_ex es el objeto completo del ejercicio.
create or replace function public._own_exercise_clean(p_uid uuid, p_ex jsonb)
returns public.exercises
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  c_categories text[] := array['cardio', 'olympic weightlifting', 'strongman', 'plyometrics',
                               'powerlifting', 'strength', 'stretching'];
  c_equipment  text[] := array['bands', 'barbell', 'body only', 'cable', 'dumbbell', 'e-z curl bar',
                               'exercise ball', 'foam roll', 'kettlebells', 'machine', 'medicine ball'];
  c_muscles    text[] := array['abdominals', 'abductors', 'adductors', 'biceps', 'calves', 'chest', 'forearms',
                               'glutes', 'hamstrings', 'lats', 'lower back', 'middle back', 'neck',
                               'quadriceps', 'shoulders', 'traps', 'triceps'];
  r public.exercises;
  v_name text;
  v_primary text;
  v_sec text[];
  v_instr text[];
  v_images text[];
  v_item text;
begin
  if jsonb_typeof(p_ex) is distinct from 'object' then
    raise exception 'Datos del ejercicio no válidos' using errcode = '22023';
  end if;

  v_name := btrim(coalesce(p_ex ->> 'name', ''));
  if char_length(v_name) not between 2 and 60 or v_name ~ '[[:cntrl:]]' then
    raise exception 'El nombre debe tener entre 2 y 60 caracteres' using errcode = '22023';
  end if;

  r.category := p_ex ->> 'category';
  if r.category is null or not (r.category = any (c_categories)) then
    raise exception 'La categoría no es válida' using errcode = '22023';
  end if;
  r.equipment := p_ex ->> 'equipment';
  if r.equipment is null or not (r.equipment = any (c_equipment)) then
    raise exception 'El equipo no es válido' using errcode = '22023';
  end if;
  v_primary := p_ex ->> 'primary_muscle';
  if v_primary is null or not (v_primary = any (c_muscles)) then
    raise exception 'El músculo principal no es válido' using errcode = '22023';
  end if;

  if jsonb_typeof(coalesce(p_ex -> 'secondary_muscles', '[]'::jsonb)) <> 'array' then
    raise exception 'Los músculos secundarios no son válidos' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct m order by m), '{}'::text[]) into v_sec
  from jsonb_array_elements_text(coalesce(p_ex -> 'secondary_muscles', '[]'::jsonb)) m;
  if cardinality(v_sec) > 5 or not (v_sec <@ c_muscles) or v_primary = any (v_sec) then
    raise exception 'Los músculos secundarios no son válidos' using errcode = '22023';
  end if;

  r.movement_pattern := p_ex ->> 'movement_pattern';
  if r.movement_pattern is null
     or not exists (select 1 from public.movement_patterns mp where mp.code = r.movement_pattern) then
    raise exception 'El patrón de movimiento no es válido' using errcode = '22023';
  end if;

  r.level := coalesce(nullif(p_ex ->> 'level', ''), 'beginner');
  if r.level not in ('beginner', 'intermediate', 'expert') then
    raise exception 'El nivel no es válido' using errcode = '22023';
  end if;
  r.mechanic := nullif(p_ex ->> 'mechanic', '');
  if r.mechanic is not null and r.mechanic not in ('compound', 'isolation') then
    raise exception 'La mecánica no es válida' using errcode = '22023';
  end if;
  r.force_type := nullif(p_ex ->> 'force_type', '');
  if r.force_type is not null and r.force_type not in ('push', 'pull', 'static') then
    raise exception 'El tipo de fuerza no es válido' using errcode = '22023';
  end if;

  if jsonb_typeof(coalesce(p_ex -> 'instructions', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_ex -> 'instructions', '[]'::jsonb)) > 8 then
    raise exception 'Las instrucciones admiten hasta 8 pasos' using errcode = '22023';
  end if;
  v_instr := '{}';
  for v_item in select btrim(x) from jsonb_array_elements_text(coalesce(p_ex -> 'instructions', '[]'::jsonb)) x loop
    if v_item is null or char_length(v_item) not between 1 and 300 or v_item ~ '[[:cntrl:]]' then
      raise exception 'Cada paso debe tener entre 1 y 300 caracteres' using errcode = '22023';
    end if;
    v_instr := v_instr || v_item;
  end loop;

  if jsonb_typeof(coalesce(p_ex -> 'images', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_ex -> 'images', '[]'::jsonb)) > 3 then
    raise exception 'Se admiten hasta 3 imágenes' using errcode = '22023';
  end if;
  v_images := '{}';
  for v_item in select x from jsonb_array_elements_text(coalesce(p_ex -> 'images', '[]'::jsonb)) x loop
    -- Solo rutas del propio bucket: '<uid>/<nombre>.webp|jpg', sin subcarpetas ni '..'.
    if v_item is null or v_item !~ ('^' || p_uid::text || '/[A-Za-z0-9_-]{8,64}\.(webp|jpg)$') or v_item = any (v_images) then
      raise exception 'La ruta de una imagen no es válida' using errcode = '22023';
    end if;
    v_images := v_images || v_item;
  end loop;

  r.visibility := coalesce(p_ex ->> 'visibility', 'personal');
  if r.visibility not in ('personal', 'pareja') then
    raise exception 'La visibilidad no es válida' using errcode = '22023';
  end if;

  r.name := v_name;
  r.name_es := v_name;
  r.primary_muscles := array[v_primary];
  r.secondary_muscles := v_sec;
  r.instructions := v_instr;
  r.instructions_es := v_instr;
  r.images := v_images;
  r.owner_id := p_uid;
  r.source := 'propio';
  r.review_status := 'pendiente_revision';
  return r;
end;
$$;
revoke all on function public._own_exercise_clean(uuid, jsonb) from public, anon, authenticated;

-- ---------- Crear ----------
-- p_exercise: { name, category, equipment, primary_muscle, secondary_muscles?, movement_pattern,
--   level?, mechanic?, force_type?, instructions?, images?, visibility? }. Devuelve el id nuevo.
create or replace function public.create_own_exercise(p_exercise jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  r public.exercises;
  v_id text;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  r := public._own_exercise_clean(v_me, p_exercise);
  -- Serializa las altas de la misma persona para respetar el tope sin carreras.
  perform pg_advisory_xact_lock(hashtextextended('own_exercise:' || v_me::text, 0));
  if (select count(*) from public.exercises e where e.owner_id = v_me) >= 200 then
    raise exception 'Llegaste al máximo de 200 ejercicios propios' using errcode = 'DG004';
  end if;
  if exists (select 1 from public.exercises e where e.owner_id = v_me and lower(e.name) = lower(r.name)) then
    raise exception 'Ya tienes un ejercicio con ese nombre' using errcode = '23505';
  end if;
  v_id := 'own_' || gen_random_uuid()::text;
  insert into public.exercises
    (id, name, name_es, category, level, force_type, mechanic, equipment, primary_muscles, secondary_muscles,
     instructions, instructions_es, images, movement_pattern, review_status, source, owner_id, visibility)
  values
    (v_id, r.name, r.name_es, r.category, r.level, r.force_type, r.mechanic, r.equipment, r.primary_muscles,
     r.secondary_muscles, r.instructions, r.instructions_es, r.images, r.movement_pattern,
     'pendiente_revision', 'propio', v_me, r.visibility);
  return v_id;
end;
$$;
revoke all on function public.create_own_exercise(jsonb) from public, anon;
grant execute on function public.create_own_exercise(jsonb) to authenticated;

-- ---------- Editar (reemplaza todos los campos editables) ----------
create or replace function public.update_own_exercise(p_id text, p_exercise jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  o public.exercises;
  r public.exercises;
  v_in_use boolean;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select * into o from public.exercises e where e.id = p_id and e.owner_id = v_me for update;
  if not found then
    raise exception 'Ejercicio no encontrado' using errcode = 'P0002';
  end if;
  r := public._own_exercise_clean(v_me, p_exercise);
  if exists (select 1 from public.exercises e
             where e.owner_id = v_me and lower(e.name) = lower(r.name) and e.id <> p_id) then
    raise exception 'Ya tienes un ejercicio con ese nombre' using errcode = '23505';
  end if;
  select exists (select 1 from public._exercise_usage(p_id)) into v_in_use;
  if v_in_use and (r.name is distinct from o.name or r.category is distinct from o.category
                   or r.equipment is distinct from o.equipment
                   or r.instructions is distinct from o.instructions
                   or r.instructions_es is distinct from o.instructions_es
                   or r.primary_muscles is distinct from o.primary_muscles
                   or r.secondary_muscles is distinct from o.secondary_muscles
                   or r.movement_pattern is distinct from o.movement_pattern) then
    raise exception 'El ejercicio está en uso: no se pueden cambiar nombre, categoría, equipo, instrucciones, músculos ni patrón. Crea uno nuevo.'
      using errcode = 'DG006';
  end if;
  if r.visibility = 'personal' and o.visibility = 'pareja'
     and exists (select 1 from public._exercise_usage(p_id) u where u.user_id <> v_me) then
    raise exception 'Tu pareja ya usa este ejercicio: no puede pasar a personal' using errcode = 'DG003';
  end if;
  update public.exercises set
    name = r.name, name_es = r.name_es, category = r.category, level = r.level, force_type = r.force_type,
    mechanic = r.mechanic, equipment = r.equipment, primary_muscles = r.primary_muscles,
    secondary_muscles = r.secondary_muscles, instructions = r.instructions, instructions_es = r.instructions_es,
    images = r.images, movement_pattern = r.movement_pattern, visibility = r.visibility
  where id = p_id;
end;
$$;
revoke all on function public.update_own_exercise(text, jsonb) from public, anon;
grant execute on function public.update_own_exercise(text, jsonb) to authenticated;

-- ---------- Cambiar solo la visibilidad ----------
create or replace function public.set_own_exercise_visibility(p_id text, p_visibility text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_current text;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if p_visibility is null or p_visibility not in ('personal', 'pareja') then
    raise exception 'La visibilidad no es válida' using errcode = '22023';
  end if;
  select e.visibility into v_current from public.exercises e where e.id = p_id and e.owner_id = v_me for update;
  if not found then
    raise exception 'Ejercicio no encontrado' using errcode = 'P0002';
  end if;
  if p_visibility = 'personal' and v_current = 'pareja'
     and exists (select 1 from public._exercise_usage(p_id) u where u.user_id <> v_me) then
    raise exception 'Tu pareja ya usa este ejercicio: no puede pasar a personal' using errcode = 'DG003';
  end if;
  update public.exercises set visibility = p_visibility where id = p_id;
end;
$$;
revoke all on function public.set_own_exercise_visibility(text, text) from public, anon;
grant execute on function public.set_own_exercise_visibility(text, text) to authenticated;

-- ---------- Borrar ----------
-- Devuelve las rutas de imagen del ejercicio para que el cliente borre los objetos de Storage.
create or replace function public.delete_own_exercise(p_id text)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_images text[];
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select e.images into v_images from public.exercises e where e.id = p_id and e.owner_id = v_me for update;
  if not found then
    raise exception 'Ejercicio no encontrado' using errcode = 'P0002';
  end if;
  if exists (select 1 from public._exercise_usage(p_id) u where u.restrictive or u.user_id <> v_me) then
    raise exception 'El ejercicio está en uso (rutinas, series o preferencias): no se puede borrar'
      using errcode = 'DG002';
  end if;
  delete from public.exercises where id = p_id;
  return v_images;
end;
$$;
revoke all on function public.delete_own_exercise(text) from public, anon;
grant execute on function public.delete_own_exercise(text) to authenticated;

-- ---------- Seguridad: un ejercicio que la persona no puede ver se trata como inexistente ----------
-- Misma lógica que 021, con una sola diferencia: el ejercicio debe ser visible para ESA persona
-- (catálogo, propio o de su pareja con visibilidad 'pareja'). Así el trigger de routine_exercises, la
-- aceptación de rutinas compartidas y exercise_block_reasons nunca aceptan el ejercicio personal de otro.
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
  select * into v_ex from public.exercises e
  where e.id = p_exercise_id
    and (e.owner_id is null or e.owner_id = v_uid
         or (e.visibility = 'pareja' and public._are_partners(v_uid, e.owner_id)));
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

-- share_routine_with_partner: igual que en 021 más el rechazo DG001.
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
  v_personal text[];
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
  -- Un ejercicio propio 'personal' no puede viajar en una oferta: la pareja no lo vería.
  select array_agg(distinct re.exercise_id order by re.exercise_id) into v_personal
  from public.routine_days d
  join public.routine_exercises re on re.day_id = d.id
  join public.exercises e on e.id = re.exercise_id
  where d.routine_id = p_routine_id and e.owner_id = v_me and e.visibility = 'personal';
  if v_personal is not null then
    raise exception 'La rutina tiene ejercicios propios personales: cámbialos a visibles para tu pareja'
      using errcode = 'DG001', detail = to_json(v_personal)::text;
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

-- ---------- export_my_data: igual que 022 más 'own_exercises' ----------
create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'format', 'dinovance-gym',
    'version', 1,
    'exported_at', now(),
    'profile', (select to_jsonb(p) - 'id' from public.profiles p where p.id = v_me),
    'health_profile', (select to_jsonb(h) - 'user_id' from public.health_profiles h where h.user_id = v_me),
    'injuries', coalesce((select jsonb_agg(to_jsonb(i) - 'user_id') from public.injury_records i where i.user_id = v_me), '[]'::jsonb),
    'routines', coalesce((
      select jsonb_agg(to_jsonb(r) - 'user_id' || jsonb_build_object('days', coalesce((
        select jsonb_agg(to_jsonb(d) - 'routine_id' || jsonb_build_object('exercises', coalesce((
          select jsonb_agg(to_jsonb(e) - 'day_id' order by e.position) from public.routine_exercises e where e.day_id = d.id
        ), '[]'::jsonb)) order by d.day_index)
        from public.routine_days d where d.routine_id = r.id
      ), '[]'::jsonb)) order by r.created_at)
      from public.routines r where r.user_id = v_me
    ), '[]'::jsonb),
    'workouts', coalesce((
      select jsonb_agg(to_jsonb(w) - 'user_id' || jsonb_build_object(
        'client_id', coalesce(w.client_id, w.id),
        'sets', coalesce((
          select jsonb_agg(to_jsonb(s) - 'workout_id' order by s.created_at, s.set_number) from public.set_logs s where s.workout_id = w.id
        ), '[]'::jsonb),
        'ratings', coalesce((
          select jsonb_agg(jsonb_build_object('exercise_id', x.exercise_id, 'rating', x.rating)) from public.exercise_ratings x where x.workout_id = w.id
        ), '[]'::jsonb)
      ) order by w.started_at)
      from public.workout_logs w where w.user_id = v_me
    ), '[]'::jsonb),
    'body_metrics', coalesce((select jsonb_agg(to_jsonb(b) - 'user_id' order by b.measured_on) from public.body_metrics b where b.user_id = v_me), '[]'::jsonb),
    'body_measurements', coalesce((select jsonb_agg(to_jsonb(b) - 'user_id' order by b.measured_on) from public.body_measurements b where b.user_id = v_me), '[]'::jsonb),
    'fitness_goals', coalesce((select jsonb_agg(to_jsonb(g) - 'user_id') from public.fitness_goals g where g.user_id = v_me), '[]'::jsonb),
    'load_settings', coalesce((select jsonb_agg(to_jsonb(l) - 'user_id') from public.exercise_load_settings l where l.user_id = v_me), '[]'::jsonb),
    'exercise_preferences', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id') from public.exercise_preferences x where x.user_id = v_me), '[]'::jsonb),
    'load_recommendations', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id') from public.load_recommendations x where x.user_id = v_me), '[]'::jsonb),
    'weekly_reports', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.week_start) from public.weekly_reports x where x.user_id = v_me), '[]'::jsonb),
    'adaptation_decisions', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.created_at) from public.adaptation_decisions x where x.user_id = v_me), '[]'::jsonb),
    'own_exercises', coalesce((select jsonb_agg(to_jsonb(x) - 'owner_id' order by x.created_at, x.id) from public.exercises x where x.owner_id = v_me), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

-- ---------- Storage: bucket privado 'exercise-images' ----------
-- Rutas: '<auth.uid()>/<nombre>.webp|jpg'. Lectura: la persona dueña y, si el ejercicio que referencia la
-- imagen tiene visibilidad 'pareja', su pareja (la subconsulta a public.exercises pasa por su RLS, que ya
-- limita a lo visible). Escritura y borrado: solo en la carpeta propia.
do $$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'El esquema storage no existe: se omite el bucket exercise-images. Habilita Storage y vuelve a ejecutar esta migración.';
    return;
  end if;

  begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('exercise-images', 'exercise-images', false, 1048576, array['image/webp', 'image/jpeg'])
  on conflict (id) do update
    set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/webp', 'image/jpeg'];

  drop policy if exists "ejercicio_img_lectura" on storage.objects;
  create policy "ejercicio_img_lectura" on storage.objects
    for select to authenticated
    using (
      bucket_id = 'exercise-images'
      and (
        split_part(name, '/', 1) = (select auth.uid())::text
        or exists (
          select 1 from public.exercises e
          where e.owner_id::text = split_part(storage.objects.name, '/', 1)
            and e.visibility = 'pareja'
            and storage.objects.name = any (e.images)
        )
      )
    );

  drop policy if exists "ejercicio_img_insertar" on storage.objects;
  create policy "ejercicio_img_insertar" on storage.objects
    for insert to authenticated
    with check (
      bucket_id = 'exercise-images'
      and split_part(name, '/', 1) = (select auth.uid())::text
      and name ~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]{8,64}\.(webp|jpg)$'
    );

  -- Sin política de UPDATE a propósito: el cliente sube con upsert:false y nunca renombra ni reemplaza.
  drop policy if exists "ejercicio_img_actualizar" on storage.objects;

  drop policy if exists "ejercicio_img_borrar" on storage.objects;
  create policy "ejercicio_img_borrar" on storage.objects
    for delete to authenticated
    using (bucket_id = 'exercise-images' and split_part(name, '/', 1) = (select auth.uid())::text);
  exception when insufficient_privilege then
    raise notice 'Sin privilegio sobre storage.* (%): crea el bucket exercise-images y sus políticas a mano.', sqlerrm;
  end;
end;
$$;

notify pgrst, 'reload schema';
