-- Pruebas de ENDURECIMIENTO de seguridad (migración 021), paso RED, con DATOS SINTÉTICOS.
-- Cubre:
--   H1  Trigger en public.routine_exercises: ningún INSERT/UPDATE directo (sin pasar por las RPC)
--       puede dejar un ejercicio contraindicado para el DUEÑO de la rutina (errcode 22023, mensaje
--       que empieza por CONTRA_LESION / CONTRA_EMBARAZO / CONTRA_CONDICION).
--   H2  share_routine_with_partner ya no escribe en la cuenta de la pareja: crea una oferta en
--       public.routine_share_offers; la pareja la acepta (accept_routine_share) o rechaza
--       (decline_routine_share). El resultado de compartir NO depende de las lesiones de la pareja.
-- Supuestos de contrato (a confirmar contra la 021):
--   * share_routine_with_partner(uuid) devuelve un valor que identifica la oferta (uuid o jsonb con
--     id / offer_id). La comparación "sin canal lateral" ignora solo ese identificador.
--   * routine_share_offers: id, from_user, to_user, routine_name, payload jsonb, status, created_at, decided_at.
--   * accept_routine_share(uuid) devuelve jsonb {routine_id, skipped:[{exercise_id, code}]}.
--   * decline_routine_share(uuid) devuelve void (o cualquier valor; no se usa).
--   * Un error de la oferta ajena / inexistente / ya decidida es una excepción (cualquier errcode).
-- Todo corre en una transacción que termina en ROLLBACK: no deja nada en la base.
--
-- Uso:  scripts/test-db.sh   (contra una copia desechable de la base local en Docker)
\set VERBOSITY terse
begin;

-- ---------- Personas sintéticas: A (lesión de hombro) y B vinculados; C y D vinculados (sin lesión); E ajena ----------
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
select ('00000000-0000-4000-a000-0000000000' || x.k)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'endurece.' || x.n || '@example.test',
       jsonb_build_object('full_name', 'Endurece ' || x.n)
from (values ('a7', 'ana'), ('b7', 'beto'), ('c7', 'caro'), ('d7', 'dani'), ('e7', 'eva')) as x(k, n);
insert into public.profiles (id, full_name)
select ('00000000-0000-4000-a000-0000000000' || x.k)::uuid, 'Endurece ' || x.n
from (values ('a7', 'ana'), ('b7', 'beto'), ('c7', 'caro'), ('d7', 'dani'), ('e7', 'eva')) as x(k, n)
on conflict (id) do update set full_name = excluded.full_name;

-- Hombro: 'shoulders' es músculo de riesgo ALTO para la zona 'hombro'; cuádriceps no lo es.
insert into public.exercises (id, name, category, level, mechanic, equipment, primary_muscles, secondary_muscles) values
  ('synthetic-hard-shoulder', 'Synthetic Shoulder Press', 'strength', 'beginner', 'compound', 'machine', '{shoulders}', '{triceps}'),
  ('synthetic-hard-safe', 'Synthetic Leg Extension', 'strength', 'beginner', 'isolation', 'machine', '{quadriceps}', '{}')
on conflict (id) do nothing;

-- Vínculos aceptados (insertados como administrador, igual que tras invite_partner + respond_partner).
insert into public.partner_links (requester_id, partner_id, status, accepted_at) values
  ('00000000-0000-4000-a000-0000000000b7', '00000000-0000-4000-a000-0000000000a7', 'aceptada', now()),
  ('00000000-0000-4000-a000-0000000000c7', '00000000-0000-4000-a000-0000000000d7', 'aceptada', now());

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
end;
$$;
create function pg_temp.u(p_k text) returns void language sql as $$
  select pg_temp.login(('00000000-0000-4000-a000-0000000000' || p_k)::uuid) $$;
create function pg_temp.anonimo() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
end;
$$;
-- Rutina de un día con los ejercicios indicados (posiciones 1..n).
create function pg_temp.rutina(p_name text, p_exercises text[]) returns jsonb language sql as $$
  select jsonb_build_object(
    'name', p_name, 'goal', 'ganar_musculo', 'days_per_week', 1, 'place', 'otro_gimnasio', 'notes', null,
    'days', jsonb_build_array(jsonb_build_object(
      'day_index', 1, 'name', 'Día 1', 'estimated_minutes', 30, 'objective', null,
      'exercises', (select jsonb_agg(jsonb_build_object(
          'exercise_id', e, 'sets', 3, 'reps_min', 8, 'reps_max', 12, 'rest_seconds', 90))
        from unnest(p_exercises) as e))));
$$;
-- Ejecuta una sentencia y devuelve 'sin error' o 'sqlstate mensaje' (no aborta la prueba).
create function pg_temp.intenta(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'sin error';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- Lesión ACTIVA de hombro de A.
select pg_temp.u('a7');
-- Desde la 034 la base exige el consentimiento de salud para guardar lesiones.
insert into public.health_profiles (user_id, consent_health_data) values ('00000000-0000-4000-a000-0000000000a7', true)
  on conflict (user_id) do update set consent_health_data = true;
insert into public.injury_records (body_area, kind, description, status)
values ('hombro', 'lesion', 'LESION-PRIVADA-SINTETICA-DE-ANA', 'activa');
reset role;

-- Rutina activa de A con un ejercicio seguro (cubre 7: save_routine legítimo sigue funcionando).
create temp table ctx (k text primary key, v text);
grant all on ctx to authenticated, anon;
do $$
declare v_id uuid; v_day uuid;
begin
  perform pg_temp.u('a7');
  v_id := public.save_routine(pg_temp.rutina('Base de Ana', array['synthetic-hard-safe']));
  assert v_id is not null, '7: save_routine con ejercicio seguro dejó de funcionar con el trigger';
  select id into v_day from public.routine_days where routine_id = v_id and day_index = 1;
  assert v_day is not null, '7: la rutina de Ana no tiene día 1';
  insert into ctx values ('a_day', v_day::text);
end;
$$;
reset role;

-- ---------- 1. H1: escritura DIRECTA en routine_exercises ----------
do $$
declare v_day uuid := (select v::uuid from ctx where k = 'a_day'); v_err text; v_row uuid;
begin
  perform pg_temp.u('a7');

  -- INSERT directo de un ejercicio contraindicado: rechazado con CONTRA_LESION, errcode 22023.
  v_err := pg_temp.intenta(format(
    $q$insert into public.routine_exercises (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds)
       values (%L, 'synthetic-hard-shoulder', 20, 3, 8, 12, 90)$q$, v_day));
  assert v_err like '22023 CONTRA_LESION%',
    format('1a: INSERT directo contraindicado debía fallar con 22023 CONTRA_LESION...; resultado: %s', v_err);
  assert not exists (select 1 from public.routine_exercises where day_id = v_day and exercise_id = 'synthetic-hard-shoulder'),
    '1a: el ejercicio contraindicado quedó guardado';

  -- INSERT directo de uno seguro: OK.
  insert into public.routine_exercises (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds)
  values (v_day, 'synthetic-hard-safe', 21, 3, 8, 12, 90) returning id into v_row;
  assert v_row is not null, '1c: INSERT directo de un ejercicio seguro debía funcionar';

  -- UPDATE directo de exercise_id a uno contraindicado: rechazado, y la fila queda intacta.
  v_err := pg_temp.intenta(format(
    $q$update public.routine_exercises set exercise_id = 'synthetic-hard-shoulder' where id = %L$q$, v_row));
  assert v_err like '22023 CONTRA_LESION%',
    format('1b: UPDATE directo a contraindicado debía fallar con 22023 CONTRA_LESION...; resultado: %s', v_err);
  assert (select exercise_id from public.routine_exercises where id = v_row) = 'synthetic-hard-safe',
    '1b: el UPDATE rechazado modificó la fila';

  -- UPDATE de otras columnas (sets) sigue permitido: el trigger solo vigila exercise_id.
  update public.routine_exercises set sets = 4 where id = v_row;
  assert (select sets from public.routine_exercises where id = v_row) = 4, '1d: UPDATE de sets debía funcionar';
end;
$$;
reset role;

-- B (sin lesión) SÍ puede guardar el mismo ejercicio directamente: el trigger valida al dueño, no es un bloqueo global.
do $$
declare v_id uuid; v_day uuid; v_err text;
begin
  perform pg_temp.u('b7');
  v_id := public.save_routine(pg_temp.rutina('Base de Beto', array['synthetic-hard-safe']));
  select id into v_day from public.routine_days where routine_id = v_id;
  v_err := pg_temp.intenta(format(
    $q$insert into public.routine_exercises (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds)
       values (%L, 'synthetic-hard-shoulder', 20, 3, 8, 12, 90)$q$, v_day));
  assert v_err = 'sin error', format('1e: Beto, sin lesión, debía poder insertar un ejercicio de hombro; resultado: %s', v_err);
end;
$$;
reset role;

-- ---------- 7. Inserciones legítimas existentes siguen funcionando ----------
do $$
declare v_day uuid := (select v::uuid from ctx where k = 'a_day'); v_err text;
begin
  perform pg_temp.u('a7');
  perform public.insert_routine_exercise(v_day, 30, jsonb_build_object(
    'exercise_id', 'synthetic-hard-safe', 'sets', 3, 'reps_min', 8, 'reps_max', 12, 'rest_seconds', 90));
  -- y la RPC sigue rechazando el contraindicado (la validación de la RPC y la del trigger coexisten)
  v_err := pg_temp.intenta(format($q$select public.insert_routine_exercise(%L, 31, jsonb_build_object(
    'exercise_id', 'synthetic-hard-shoulder', 'sets', 3, 'reps_min', 8, 'reps_max', 12, 'rest_seconds', 90))$q$, v_day));
  assert v_err like '%CONTRA_LESION%', format('7: insert_routine_exercise debía seguir rechazando con CONTRA_LESION; resultado: %s', v_err);
end;
$$;
reset role;

-- ---------- 2. H2: compartir crea una OFERTA, no una rutina en la cuenta de la pareja ----------
-- Rutina de B con un ejercicio contraindicado PARA A y uno seguro; rutina idéntica de C (pareja D, sin lesión).
do $$
declare
  v_b uuid; v_c uuid; v_ra jsonb; v_rd jsonb; v_pa jsonb; v_pd jsonb;
  v_n_before int; v_offer_a uuid; v_offer_d uuid;
  v_names text[] := array['synthetic-hard-shoulder', 'synthetic-hard-safe'];
begin
  perform pg_temp.u('b7');
  v_b := public.save_routine(pg_temp.rutina('Compartida', v_names));
  perform pg_temp.u('c7');
  v_c := public.save_routine(pg_temp.rutina('Compartida', v_names));
  insert into ctx values ('b_routine', v_b::text), ('c_routine', v_c::text);

  reset role;
  select count(*) into v_n_before from public.routines where user_id = '00000000-0000-4000-a000-0000000000a7';

  perform pg_temp.u('b7');
  v_ra := to_jsonb(public.share_routine_with_partner(v_b));
  perform pg_temp.u('c7');
  v_rd := to_jsonb(public.share_routine_with_partner(v_c));
  reset role;

  -- 2a. No se creó ninguna rutina en la cuenta de A ni en la de D.
  assert (select count(*) from public.routines where user_id = '00000000-0000-4000-a000-0000000000a7') = v_n_before,
    '2a: compartir creó una rutina directamente en la cuenta de A';
  assert not exists (select 1 from public.routines where user_id = '00000000-0000-4000-a000-0000000000d7'
                       and shared_from is not null),
    '2a: compartir creó una rutina directamente en la cuenta de D';

  -- 2b. Existe una oferta 'pendiente' para A (y para D), sin cargas en el payload.
  select id into v_offer_a from public.routine_share_offers
   where from_user = '00000000-0000-4000-a000-0000000000b7' and to_user = '00000000-0000-4000-a000-0000000000a7';
  select id into v_offer_d from public.routine_share_offers
   where from_user = '00000000-0000-4000-a000-0000000000c7' and to_user = '00000000-0000-4000-a000-0000000000d7';
  assert v_offer_a is not null and v_offer_d is not null, '2b: no se creó la oferta';
  assert (select status from public.routine_share_offers where id = v_offer_a) = 'pendiente', '2b: la oferta a A no está pendiente';
  assert (select decided_at from public.routine_share_offers where id = v_offer_a) is null, '2b: decided_at debía ser null';
  assert (select routine_name from public.routine_share_offers where id = v_offer_a) like 'Compartida%', '2b: routine_name inesperado';
  v_pa := (select payload from public.routine_share_offers where id = v_offer_a);
  v_pd := (select payload from public.routine_share_offers where id = v_offer_d);
  assert v_pa::text !~* '(weight|load|carga|peso)', '2b: el payload contiene cargas';
  assert v_pa::text like '%synthetic-hard-shoulder%' and v_pa::text like '%synthetic-hard-safe%',
    '2b: la oferta debe llevar TODOS los ejercicios (el filtrado ocurre al aceptar)';

  -- 2c. Sin canal lateral: lo que recibe quien comparte es idéntico con o sin lesión en la pareja
  --     (se ignora solo el identificador de la oferta) y el payload no depende de la lesión.
  v_ra := case when jsonb_typeof(v_ra) = 'object' then v_ra - 'id' - 'offer_id' else '"id"'::jsonb end;
  v_rd := case when jsonb_typeof(v_rd) = 'object' then v_rd - 'id' - 'offer_id' else '"id"'::jsonb end;
  assert v_ra = v_rd,
    format('2c: canal lateral: el resultado difiere según las lesiones de la pareja (%s vs %s)', v_ra, v_rd);
  assert v_pa = v_pd, '2c: el payload de la oferta difiere según las lesiones de la pareja';
  assert v_ra::text !~* '(CONTRA_|skipped|lesion|bloque)', format('2c: el resultado revela restricciones de la pareja: %s', v_ra);

  insert into ctx values ('offer_a', v_offer_a::text), ('offer_d', v_offer_d::text);
end;
$$;
reset role;

-- ---------- 3. A acepta: rutina inactiva solo con lo seguro; skipped con CONTRA_LESION ----------
do $$
declare
  v_offer uuid := (select v::uuid from ctx where k = 'offer_a'); v_res jsonb; v_rid uuid;
begin
  perform pg_temp.u('a7');
  v_res := public.accept_routine_share(v_offer);
  v_rid := (v_res ->> 'routine_id')::uuid;
  assert v_rid is not null, '3: accept_routine_share no devolvió routine_id';
  insert into ctx values ('a_accepted_routine', v_rid::text);

  assert exists (select 1 from public.routines where id = v_rid and user_id = auth.uid() and not is_active),
    '3: la rutina aceptada debía ser de A e inactiva';
  assert (select shared_from from public.routines where id = v_rid) = '00000000-0000-4000-a000-0000000000b7',
    '3: shared_from debía apuntar a B';
  assert not exists (select 1 from public.routine_exercises re join public.routine_days d on d.id = re.day_id
                     where d.routine_id = v_rid and re.exercise_id = 'synthetic-hard-shoulder'),
    '3: la rutina aceptada contiene el ejercicio contraindicado';
  assert (select count(*) from public.routine_exercises re join public.routine_days d on d.id = re.day_id
          where d.routine_id = v_rid and re.exercise_id = 'synthetic-hard-safe') = 1,
    '3: la rutina aceptada debía conservar el ejercicio seguro';
  assert jsonb_typeof(v_res -> 'skipped') = 'array' and jsonb_array_length(v_res -> 'skipped') = 1,
    format('3: skipped debía tener exactamente 1 elemento; resultado: %s', v_res);
  assert v_res -> 'skipped' -> 0 ->> 'exercise_id' = 'synthetic-hard-shoulder'
     and v_res -> 'skipped' -> 0 ->> 'code' = 'CONTRA_LESION',
    format('3: skipped debía listar synthetic-hard-shoulder con CONTRA_LESION; resultado: %s', v_res);
  assert v_res::text not like '%LESION-PRIVADA%', '3: el resultado filtra la descripción privada de la lesión';

  reset role;
  assert (select status from public.routine_share_offers where id = v_offer) = 'aceptada', '3: la oferta debía quedar aceptada';
  assert (select decided_at from public.routine_share_offers where id = v_offer) is not null, '3: decided_at sin fijar';
end;
$$;
reset role;

-- ---------- 6. Aceptar dos veces no duplica la rutina ----------
do $$
declare
  v_offer uuid := (select v::uuid from ctx where k = 'offer_a'); v_n int; v_after int; v_err text;
begin
  perform pg_temp.u('a7');
  select count(*) into v_n from public.routines where user_id = auth.uid();
  v_err := pg_temp.intenta(format('select public.accept_routine_share(%L)', v_offer));
  -- Idempotente (sin error y mismo routine_id) o error claro: ambas valen; lo que no vale es duplicar.
  select count(*) into v_after from public.routines where user_id = auth.uid();
  assert v_after = v_n, format('6: aceptar dos veces duplicó la rutina (%s -> %s); resultado: %s', v_n, v_after, v_err);
  if v_err <> 'sin error' then
    assert v_err <> '', '6: error sin mensaje';
  else
    assert (public.accept_routine_share(v_offer) ->> 'routine_id') = (select v from ctx where k = 'a_accepted_routine'),
      '6: la segunda aceptación idempotente debía devolver la misma rutina';
  end if;
  reset role;
  assert (select status from public.routine_share_offers where id = v_offer) = 'aceptada', '6: la oferta cambió de estado';
end;
$$;
reset role;

-- ---------- 4. A rechaza otra oferta: 'rechazada' y ninguna rutina creada ----------
do $$
declare v_b uuid; v_offer uuid; v_n int;
begin
  perform pg_temp.u('b7');
  v_b := public.save_routine(pg_temp.rutina('Segunda', array['synthetic-hard-safe']));
  perform public.share_routine_with_partner(v_b);
  reset role;
  select id into v_offer from public.routine_share_offers
   where from_user = '00000000-0000-4000-a000-0000000000b7' and to_user = '00000000-0000-4000-a000-0000000000a7'
     and status = 'pendiente' and routine_name like 'Segunda%';
  assert v_offer is not null, '4: no se creó la segunda oferta';
  insert into ctx values ('offer_a2', v_offer::text);

  perform pg_temp.u('a7');
  select count(*) into v_n from public.routines where user_id = auth.uid();
  perform public.decline_routine_share(v_offer);
  assert (select count(*) from public.routines where user_id = auth.uid()) = v_n, '4: rechazar creó una rutina';
  reset role;
  assert (select status from public.routine_share_offers where id = v_offer) = 'rechazada', '4: la oferta debía quedar rechazada';
  assert (select decided_at from public.routine_share_offers where id = v_offer) is not null, '4: decided_at sin fijar';
  -- Una oferta ya decidida no se puede aceptar después.
  perform pg_temp.u('a7');
  assert pg_temp.intenta(format('select public.accept_routine_share(%L)', v_offer)) <> 'sin error',
    '4: aceptar una oferta rechazada debía fallar';
  assert (select count(*) from public.routines where user_id = auth.uid()) = v_n, '4: aceptar una oferta rechazada creó rutina';
end;
$$;
reset role;

-- ---------- 5. Permisos: destinatario único, aislamiento, escritura solo por funciones, anon ----------
do $$
declare
  v_pend uuid; v_b uuid; v_err text; v_n int;
begin
  -- Oferta nueva y pendiente de B hacia A.
  perform pg_temp.u('b7');
  v_b := public.save_routine(pg_temp.rutina('Tercera', array['synthetic-hard-safe']));
  perform public.share_routine_with_partner(v_b);
  reset role;
  select id into v_pend from public.routine_share_offers
   where to_user = '00000000-0000-4000-a000-0000000000a7' and status = 'pendiente' and routine_name like 'Tercera%';
  assert v_pend is not null, '5: no se creó la oferta pendiente';

  -- 5a. B (quien ofrece) no puede aceptar ni rechazar una oferta dirigida a A.
  perform pg_temp.u('b7');
  assert pg_temp.intenta(format('select public.accept_routine_share(%L)', v_pend)) <> 'sin error',
    '5a: B pudo aceptar una oferta dirigida a A';
  assert pg_temp.intenta(format('select public.decline_routine_share(%L)', v_pend)) <> 'sin error',
    '5a: B pudo rechazar una oferta dirigida a A';
  assert not exists (select 1 from public.routines where user_id = auth.uid() and name like 'Tercera%compartida%'),
    '5a: B recibió una copia de su propia oferta';
  -- Una tercera persona (E) tampoco.
  perform pg_temp.u('e7');
  assert pg_temp.intenta(format('select public.accept_routine_share(%L)', v_pend)) <> 'sin error', '5a: E pudo aceptar una oferta ajena';
  assert pg_temp.intenta(format('select public.decline_routine_share(%L)', v_pend)) <> 'sin error', '5a: E pudo rechazar una oferta ajena';
  reset role;
  assert (select status from public.routine_share_offers where id = v_pend) = 'pendiente', '5a: la oferta cambió de estado';

  -- 5b. Lectura: remitente y destinatario ven la oferta; un tercero no ve ninguna ajena.
  perform pg_temp.u('b7');
  assert (select count(*) from public.routine_share_offers where id = v_pend) = 1, '5b: B no ve su oferta';
  perform pg_temp.u('a7');
  assert (select count(*) from public.routine_share_offers where id = v_pend) = 1, '5b: A no ve su oferta';
  perform pg_temp.u('e7');
  select count(*) into v_n from public.routine_share_offers;
  assert v_n = 0, format('5b: E (ajena) ve %s ofertas ajenas', v_n);
  perform pg_temp.u('c7');
  select count(*) into v_n from public.routine_share_offers where from_user <> auth.uid() and to_user <> auth.uid();
  assert v_n = 0, format('5b: C ve %s ofertas que no son suyas', v_n);

  -- 5c. Nadie escribe directamente (ni remitente ni destinatario ni tercero).
  foreach v_err in array array['a7', 'b7', 'e7'] loop
    perform pg_temp.u(v_err);
    assert pg_temp.intenta(format(
      $q$insert into public.routine_share_offers (from_user, to_user, routine_name, payload, status)
         values (%L, '00000000-0000-4000-a000-0000000000a7', 'Falsa', '{}'::jsonb, 'pendiente')$q$,
      ('00000000-0000-4000-a000-0000000000' || v_err)::uuid)) <> 'sin error', format('5c: %s pudo INSERT directo en routine_share_offers', v_err);
    -- UPDATE/DELETE: o falla por permisos, o RLS lo deja en 0 filas; en ambos casos la oferta no cambia.
    perform pg_temp.intenta(format($q$update public.routine_share_offers set status = 'aceptada' where id = %L$q$, v_pend));
    perform pg_temp.intenta(format($q$delete from public.routine_share_offers where id = %L$q$, v_pend));
  end loop;
  reset role;
  assert (select status from public.routine_share_offers where id = v_pend) = 'pendiente',
    '5c: un UPDATE directo cambió el estado de la oferta';
  assert exists (select 1 from public.routine_share_offers where id = v_pend), '5c: un DELETE directo borró la oferta';
  assert not exists (select 1 from public.routine_share_offers where routine_name = 'Falsa'), '5c: se coló una oferta falsa';

  -- 5d. anon: ni ejecuta las funciones ni lee la tabla.
  perform pg_temp.anonimo();
  assert pg_temp.intenta(format('select public.accept_routine_share(%L)', v_pend)) like '42501%',
    '5d: anon pudo ejecutar accept_routine_share';
  assert pg_temp.intenta(format('select public.decline_routine_share(%L)', v_pend)) like '42501%',
    '5d: anon pudo ejecutar decline_routine_share';
  assert pg_temp.intenta(format('select public.share_routine_with_partner(%L)', v_b)) like '42501%',
    '5d: anon pudo ejecutar share_routine_with_partner';
  assert pg_temp.intenta('select count(*) from public.routine_share_offers') like '42501%',
    '5d: anon pudo leer routine_share_offers';
  reset role;
end;
$$;
reset role;

-- ---------- 8. L1 / L2: sin identidad o sin día no hay validación que revele nada ----------
do $$
declare
  v_day uuid := (select v::uuid from ctx where k = 'a_day'); v_err text; v_msg text; v_state text;
begin
  -- L2: rol authenticated con claims SIN 'sub' (auth.uid() nulo) escribiendo en el día de otra persona.
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    insert into public.routine_exercises (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds)
    values (v_day, 'synthetic-hard-shoulder', 90, 3, 8, 12, 90);
    v_state := 'sin error'; v_msg := '';
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
  end;
  assert v_state = '42501', format('L2: sin sub, el INSERT en el día ajeno debía dar 42501; dio %s: %s', v_state, v_msg);
  assert v_msg !~* 'CONTRA_|lesi|hombro|rodilla|embarazo|condici|zona|restric',
    format('L2: el rechazo sin identidad revela restricciones del dueño: %s', v_msg);
  reset role;
  assert not exists (select 1 from public.routine_exercises where day_id = v_day and position = 90), 'L2: se coló una fila';

  -- L1: día inexistente con una persona autenticada: permiso denegado (no un error de clave foránea que distinga).
  perform pg_temp.u('a7');
  begin
    insert into public.routine_exercises (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds)
    values (gen_random_uuid(), 'synthetic-hard-shoulder', 1, 3, 8, 12, 90);
    v_state := 'sin error'; v_msg := '';
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
  end;
  assert v_state = '42501', format('L1: día inexistente debía dar 42501; dio %s: %s', v_state, v_msg);
  assert v_msg ilike '%permiso denegado%' and v_msg !~* 'CONTRA_|lesi|hombro|rodilla',
    format('L1: el mensaje debía ser "permiso denegado" sin detalles; fue: %s', v_msg);
  reset role;
end;
$$;
reset role;

-- ---------- Integridad final: lo rechazado no dejó basura en la cuenta de A ----------
do $$
begin
  assert not exists (
    select 1 from public.routine_exercises re
      join public.routine_days d on d.id = re.day_id
      join public.routines r on r.id = d.routine_id
    where r.user_id = '00000000-0000-4000-a000-0000000000a7' and re.exercise_id = 'synthetic-hard-shoulder'),
    'A terminó con un ejercicio de hombro contraindicado en alguna de sus rutinas';
end;
$$;

select 'OK: pruebas de endurecimiento de seguridad (021) superadas' as resultado;
rollback;
