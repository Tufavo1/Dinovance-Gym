-- Pruebas de EJERCICIOS PROPIOS (migración 024), con DATOS SINTÉTICOS.
--   1. Escritura solo por RPC (sin INSERT/UPDATE/DELETE directo; anon sin acceso).
--   2. Validaciones de create_own_exercise / update_own_exercise.
--   3. Aislamiento y visibilidad (personal vs pareja; ajena sin vínculo; vínculo pendiente).
--   4. Uso en rutinas: el ejercicio personal de otra persona no se puede usar; borrar y editar en uso.
--   5. share_routine_with_partner rechaza ejercicios personales (DG001) y acepta los de 'pareja'.
--   6. Políticas de storage (esquema stub de supabase/tests/fixtures/storage_stub.pre.sql).
-- Todo corre en una transacción que termina en ROLLBACK: no deja nada en la base.
\set VERBOSITY terse
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
select ('00000000-0000-4000-a000-0000000000' || x.k)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'propios.' || x.n || '@example.test',
       jsonb_build_object('full_name', 'Propios ' || x.n)
from (values ('a8', 'ana'), ('b8', 'beto'), ('c8', 'caro'), ('d8', 'dani')) as x(k, n);
insert into public.profiles (id, full_name)
select ('00000000-0000-4000-a000-0000000000' || x.k)::uuid, 'Propios ' || x.n
from (values ('a8', 'ana'), ('b8', 'beto'), ('c8', 'caro'), ('d8', 'dani')) as x(k, n)
on conflict (id) do update set full_name = excluded.full_name;

-- Ana y Beto: pareja aceptada. Caro y Dani: invitación PENDIENTE (no cuenta como pareja).
insert into public.partner_links (requester_id, partner_id, status, accepted_at) values
  ('00000000-0000-4000-a000-0000000000b8', '00000000-0000-4000-a000-0000000000a8', 'aceptada', now()),
  ('00000000-0000-4000-a000-0000000000c8', '00000000-0000-4000-a000-0000000000d8', 'pendiente', null);

insert into public.exercises (id, name, category, level, mechanic, equipment, primary_muscles, secondary_muscles)
values ('synthetic-own-catalog', 'Synthetic Catalog Press', 'strength', 'beginner', 'compound', 'machine', '{chest}', '{}')
on conflict (id) do nothing;

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
end;
$$;
create function pg_temp.uid(p_k text) returns text language sql as $$
  select '00000000-0000-4000-a000-0000000000' || p_k $$;
create function pg_temp.u(p_k text) returns void language sql as $$
  select pg_temp.login(pg_temp.uid(p_k)::uuid) $$;
create function pg_temp.anonimo() returns void language plpgsql as $$
begin
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
end;
$$;
create function pg_temp.intenta(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'sin error';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;
-- Ejercicio válido de la persona p_k (uid en el prefijo de la imagen); p_over sobrescribe campos.
create function pg_temp.ej(p_k text, p_over jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object(
    'name', 'Remo propio', 'category', 'strength', 'equipment', 'dumbbell', 'primary_muscle', 'lats',
    'secondary_muscles', jsonb_build_array('biceps'), 'movement_pattern', 'traccion_horizontal',
    'instructions', jsonb_build_array('Apoya la rodilla.', 'Tira del codo hacia la cadera.'),
    'images', jsonb_build_array(pg_temp.uid(p_k) || '/abcdefgh1.webp'),
    'visibility', 'personal') || p_over $$;
create function pg_temp.rutina(p_name text, p_exercises text[]) returns jsonb language sql as $$
  select jsonb_build_object(
    'name', p_name, 'goal', 'ganar_musculo', 'days_per_week', 1, 'place', 'otro_gimnasio', 'notes', null,
    'days', jsonb_build_array(jsonb_build_object(
      'day_index', 1, 'name', 'Día 1', 'estimated_minutes', 30, 'objective', null,
      'exercises', (select jsonb_agg(jsonb_build_object(
          'exercise_id', e, 'sets', 3, 'reps_min', 8, 'reps_max', 12, 'rest_seconds', 90))
        from unnest(p_exercises) as e))));
$$;
-- Intenta crear / editar con campos sobrescritos y devuelve 'sin error' o 'sqlstate mensaje'.
create function pg_temp.crea(p_k text, p_over jsonb default '{}') returns text language plpgsql as $$
begin
  perform public.create_own_exercise(pg_temp.ej(p_k, p_over));
  return 'sin error';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;
create function pg_temp.edita(p_id text, p_k text, p_over jsonb default '{}') returns text language plpgsql as $$
begin
  perform public.update_own_exercise(p_id, pg_temp.ej(p_k, p_over));
  return 'sin error';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;
create temp table ctx (k text primary key, val text);
grant all on ctx to authenticated, anon;
reset role;

-- =====================================================================================
-- 1. Escritura solo por RPC; anon sin acceso
-- =====================================================================================
do $$
declare v text; v_id text;
begin
  perform pg_temp.u('a8');
  v := pg_temp.intenta($q$insert into public.exercises (id, name, category, owner_id, visibility, source)
        values ('hack', 'Hack', 'strength', auth.uid(), 'personal', 'propio')$q$);
  assert v like '42501%', format('1a: INSERT directo en exercises debía dar 42501; dio %s', v);
  v := pg_temp.intenta($q$update public.exercises set name = 'x' where id = 'synthetic-own-catalog'$q$);
  assert v like '42501%', format('1b: UPDATE directo debía dar 42501; dio %s', v);
  v := pg_temp.intenta($q$delete from public.exercises where id = 'synthetic-own-catalog'$q$);
  assert v like '42501%', format('1c: DELETE directo debía dar 42501; dio %s', v);

  -- Las funciones internas no son ejecutables por authenticated.
  v := pg_temp.intenta('select public._are_partners(auth.uid(), auth.uid())');
  assert v like '42501%', format('1d: _are_partners debía ser inaccesible; dio %s', v);
  v := pg_temp.intenta($q$select public._own_exercise_clean(auth.uid(), '{}'::jsonb)$q$);
  assert v like '42501%', format('1e: _own_exercise_clean debía ser inaccesible; dio %s', v);
  v := pg_temp.intenta($q$select * from public._exercise_usage('x')$q$);
  assert v like '42501%', format('1f: _exercise_usage debía ser inaccesible; dio %s', v);

  perform pg_temp.anonimo();
  v := pg_temp.intenta($q$select public.create_own_exercise('{}'::jsonb)$q$);
  assert v like '42501%', format('1g: anon no debía ejecutar create_own_exercise; dio %s', v);
  v := pg_temp.intenta($q$select count(*) from public.exercises$q$);
  assert v like '42501%', format('1h: anon no debía leer exercises; dio %s', v);
  reset role;

  -- Sin sesión (authenticated sin sub): 42501 del propio RPC.
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"role": "authenticated"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  v := pg_temp.intenta($q$select public.create_own_exercise('{}'::jsonb)$q$);
  assert v like '42501%', format('1i: sin sesión debía dar 42501; dio %s', v);
  reset role;
end;
$$;

-- =====================================================================================
-- 2. Validaciones y creación
-- =====================================================================================
do $$
declare v text; v_id text; r public.exercises; k int; x text;
begin
  perform pg_temp.u('a8');
  v_id := public.create_own_exercise(pg_temp.ej('a8'));
  assert v_id like 'own\_%', format('2a: id inesperado %s', v_id);
  insert into ctx values ('a_personal', v_id);
  select * into r from public.exercises where id = v_id;
  assert r.owner_id = pg_temp.uid('a8')::uuid and r.visibility = 'personal' and r.source = 'propio'
     and r.review_status = 'pendiente_revision' and r.primary_muscles = '{lats}' and r.secondary_muscles = '{biceps}'
     and r.movement_pattern = 'traccion_horizontal' and r.level = 'beginner' and r.name = 'Remo propio'
     and cardinality(r.instructions) = 2 and cardinality(r.images) = 1,
    format('2b: fila creada incorrecta: %s', to_jsonb(r));

  foreach x in array array['', ' ', 'a', repeat('x', 61), E'Remo\nraro'] loop
    assert pg_temp.crea('a8', jsonb_build_object('name', x)) like '22023%', format('2c: nombre inválido aceptado: %L', x);
  end loop;
  assert pg_temp.crea('a8', jsonb_build_object('name', 'ab')) = 'sin error', '2d: nombre de 2 caracteres debía valer';
  assert pg_temp.crea('a8', jsonb_build_object('name', repeat('y', 60))) = 'sin error', '2d: nombre de 60 caracteres debía valer';
  assert pg_temp.crea('a8') like '23505%', '2e: el nombre repetido (misma persona) debía dar 23505';
  assert pg_temp.crea('a8', jsonb_build_object('name', 'REMO PROPIO')) like '23505%', '2e: el nombre repetido sin distinguir mayúsculas';

  -- Campos obligatorios y listas válidas.
  assert pg_temp.crea('a8', '{"name": "n1", "category": "nope"}') like '22023%', '2f: categoría inválida';
  assert pg_temp.crea('a8', '{"name": "n2", "equipment": "other"}') like '22023%', '2f: equipo "other" no se admite';
  assert pg_temp.crea('a8', '{"name": "n3", "equipment": "laser"}') like '22023%', '2f: equipo inválido';
  assert pg_temp.crea('a8', '{"name": "n4", "primary_muscle": "alas"}') like '22023%', '2f: músculo inválido';
  assert pg_temp.crea('a8', '{"name": "n5", "movement_pattern": "volar"}') like '22023%', '2f: patrón inválido';
  assert pg_temp.crea('a8', '{"name": "n6", "visibility": "publica"}') like '22023%', '2f: visibilidad inválida';
  assert pg_temp.crea('a8', '{"name": "n7", "level": "dios"}') like '22023%', '2f: nivel inválido';
  assert pg_temp.crea('a8', '{"name": "n8", "secondary_muscles": ["lats"]}') like '22023%', '2f: el primario no va en secundarios';
  assert pg_temp.crea('a8', '{"name": "n9", "secondary_muscles": ["alas"]}') like '22023%', '2f: secundario inválido';
  assert pg_temp.crea('a8', '{"name": "n10", "primary_muscle": null}') like '22023%', '2f: sin músculo primario';
  assert pg_temp.crea('a8', '{"name": "n11", "movement_pattern": null}') like '22023%', '2f: sin patrón';
  assert pg_temp.crea('a8', '{"name": "n12", "equipment": null}') like '22023%', '2f: sin equipo';
  assert pg_temp.crea('a8', '{"name": "n13", "category": null}') like '22023%', '2f: sin categoría';
  v := pg_temp.intenta('select public.create_own_exercise(''[]''::jsonb)');
  assert v like '22023%', format('2f: JSON que no es objeto; %s', v);

  -- Instrucciones: 8 pasos de 300 caracteres valen; 9 pasos o 301 caracteres no.
  assert pg_temp.crea('a8', jsonb_build_object('name', 'i8', 'instructions',
           (select jsonb_agg(repeat('p', 300)) from generate_series(1, 8)))) = 'sin error', '2g: 8 pasos de 300';
  assert pg_temp.crea('a8', jsonb_build_object('name', 'i9', 'instructions',
           (select jsonb_agg('paso'::text) from generate_series(1, 9)))) like '22023%', '2g: 9 pasos';
  assert pg_temp.crea('a8', jsonb_build_object('name', 'i301', 'instructions', jsonb_build_array(repeat('p', 301)))) like '22023%', '2g: paso de 301';
  assert pg_temp.crea('a8', jsonb_build_object('name', 'ivac', 'instructions', jsonb_build_array('  '))) like '22023%', '2g: paso vacío';

  -- Imágenes: máx. 3, solo rutas '<mi uid>/<nombre>.webp|jpg'.
  assert pg_temp.crea('a8', jsonb_build_object('name', 'm3', 'images', jsonb_build_array(
           pg_temp.uid('a8') || '/aaaaaaaa1.webp', pg_temp.uid('a8') || '/aaaaaaaa2.jpg', pg_temp.uid('a8') || '/aaaaaaaa3.webp'))) = 'sin error', '2h: 3 imágenes';
  assert pg_temp.crea('a8', jsonb_build_object('name', 'm4', 'images', jsonb_build_array(
           pg_temp.uid('a8') || '/aaaaaaaa1.webp', pg_temp.uid('a8') || '/aaaaaaaa2.jpg', pg_temp.uid('a8') || '/aaaaaaaa3.webp',
           pg_temp.uid('a8') || '/aaaaaaaa4.webp'))) like '22023%', '2h: 4 imágenes';
  assert pg_temp.crea('a8', jsonb_build_object('name', 'ajena', 'images', jsonb_build_array(pg_temp.uid('b8') || '/abcdefgh1.webp'))) like '22023%',
    '2h: imagen de la carpeta de otra persona';
  assert pg_temp.crea('a8', jsonb_build_object('name', 'trav', 'images', jsonb_build_array(pg_temp.uid('a8') || '/../x/abcdefgh1.webp'))) like '22023%', '2h: travesía de ruta';
  assert pg_temp.crea('a8', jsonb_build_object('name', 'sub', 'images', jsonb_build_array(pg_temp.uid('a8') || '/sub/abcdefgh1.webp'))) like '22023%', '2h: subcarpeta';
  assert pg_temp.crea('a8', jsonb_build_object('name', 'ext', 'images', jsonb_build_array(pg_temp.uid('a8') || '/abcdefgh1.png'))) like '22023%', '2h: extensión no admitida';
  assert pg_temp.crea('a8', jsonb_build_object('name', 'dup', 'images', jsonb_build_array(pg_temp.uid('a8') || '/abcdefgh1.webp', pg_temp.uid('a8') || '/abcdefgh1.webp'))) like '22023%', '2h: imagen repetida';
  assert pg_temp.crea('a8', jsonb_build_object('name', 'url', 'images', jsonb_build_array('https://evil.example/x.webp'))) like '22023%', '2h: URL externa';

  -- Elementos null dentro de images e instrucciones.
  assert pg_temp.crea('a8', '{"name": "nul1", "images": [null]}') like '22023%', '2l: null en images';
  assert pg_temp.crea('a8', '{"name": "nul2", "instructions": [null]}') like '22023%', '2l: null en instructions';
  assert pg_temp.crea('a8', '{"name": "nul3", "instructions": ["ok", null]}') like '22023%', '2l: null entre pasos';

  -- Un campo manipulado (owner_id, source, review_status) en el JSON se ignora.
  v_id := public.create_own_exercise(pg_temp.ej('a8', jsonb_build_object('name', 'manip',
          'owner_id', pg_temp.uid('b8'), 'source', 'dinovance', 'review_status', 'verificado', 'id', 'chest_press')));
  select * into r from public.exercises where id = v_id;
  assert r.owner_id = pg_temp.uid('a8')::uuid and r.source = 'propio' and r.review_status = 'pendiente_revision' and v_id like 'own\_%',
    '2i: el JSON no debe poder fijar owner_id, source, review_status ni id';
  reset role;

  -- La base rechaza una fila propia incoherente aunque se escriba como administrador.
  assert pg_temp.intenta($q$insert into public.exercises (id, name, owner_id, visibility, source, review_status)
    values ('bad1', 'x', null, 'personal', 'propio', 'pendiente_revision')$q$) like '23514%', '2j: visibility sin dueño';
  assert pg_temp.intenta($q$insert into public.exercises (id, name, owner_id, visibility, source, review_status)
    values ('bad2', 'x', '00000000-0000-4000-a000-0000000000a8', 'personal', 'free-exercise-db', 'pendiente_revision')$q$) like '23514%', '2j: dueño con source de catálogo';
  assert pg_temp.intenta($q$insert into public.exercises (id, name, owner_id, visibility, source, review_status)
    values ('bad3', 'x', '00000000-0000-4000-a000-0000000000a8', null, 'propio', 'pendiente_revision')$q$) like '23514%', '2j: dueño sin visibilidad';
  assert pg_temp.intenta($q$insert into public.exercises (id, name, owner_id, visibility, source, review_status)
    values ('bad4', 'x', '00000000-0000-4000-a000-0000000000a8', 'personal', 'propio', 'verificado')$q$) like '23514%', '2j: propio verificado';
end;
$$;

-- Tope de 200 por persona.
do $$
declare v text; n int;
begin
  perform pg_temp.u('c8');
  for n in 1..200 loop
    perform public.create_own_exercise(pg_temp.ej('c8', jsonb_build_object('name', 'tope ' || n, 'images', '[]'::jsonb)));
  end loop;
  v := pg_temp.crea('c8', '{"name": "tope 201", "images": []}');
  assert v like 'DG004%', format('2k: el ejercicio 201 debía dar DG004; dio %s', v);
  reset role;
  delete from public.exercises where owner_id = pg_temp.uid('c8')::uuid;
end;
$$;

-- =====================================================================================
-- 3. Visibilidad y aislamiento
-- =====================================================================================
do $$
declare v_pers text := (select val from ctx where k = 'a_personal'); v_par text; n int;
begin
  perform pg_temp.u('a8');
  v_par := public.create_own_exercise(pg_temp.ej('a8', '{"name": "Remo pareja", "visibility": "pareja", "images": []}'));
  insert into ctx values ('a_pareja', v_par);

  -- Ana ve ambos y el catálogo global.
  assert (select count(*) from public.exercises where id in (v_pers, v_par)) = 2, '3a: Ana no ve sus propios ejercicios';
  assert exists (select 1 from public.exercises where id = 'synthetic-own-catalog'), '3a: Ana no ve el catálogo global';
  reset role;

  -- Beto (pareja aceptada): solo el de visibilidad pareja y el catálogo.
  perform pg_temp.u('b8');
  assert (select count(*) from public.exercises where id = v_pers) = 0, '3b: Beto ve un ejercicio PERSONAL de Ana';
  assert (select count(*) from public.exercises where id = v_par) = 1, '3b: Beto no ve el ejercicio de pareja de Ana';
  assert exists (select 1 from public.exercises where id = 'synthetic-own-catalog'), '3b: Beto no ve el catálogo global';
  assert (select count(*) from public.exercises where owner_id is not null and owner_id <> auth.uid()) = 1,
    '3b: Beto ve más ejercicios ajenos de los que debe';
  -- Beto no puede tocarlos ni por RPC.
  assert pg_temp.edita(v_par, 'b8') like 'P0002%', '3c: Beto editó el ejercicio de Ana';
  assert pg_temp.intenta(format('select public.delete_own_exercise(%L)', v_par)) like 'P0002%', '3c: Beto borró el ejercicio de Ana';
  assert pg_temp.intenta(format('select public.set_own_exercise_visibility(%L, ''personal'')', v_par)) like 'P0002%', '3c: Beto cambió la visibilidad';
  assert pg_temp.intenta(format('select public.delete_own_exercise(%L)', v_pers)) like 'P0002%', '3c: Beto borró el personal (ni siquiera lo ve)';
  reset role;

  -- Caro y Dani (vínculo pendiente) y gente sin vínculo no ven nada de Ana.
  perform pg_temp.u('d8');
  assert (select count(*) from public.exercises where owner_id is not null) = 0, '3d: persona sin pareja aceptada ve ejercicios propios ajenos';
  reset role;

  -- Ana pasa el de pareja a personal: Beto deja de verlo. Y a pareja otra vez: lo ve.
  perform pg_temp.u('a8');
  perform public.set_own_exercise_visibility(v_par, 'personal');
  reset role;
  perform pg_temp.u('b8');
  assert (select count(*) from public.exercises where id = v_par) = 0, '3e: Beto sigue viendo un ejercicio que pasó a personal';
  reset role;
  perform pg_temp.u('a8');
  perform public.set_own_exercise_visibility(v_par, 'pareja');
  reset role;
  perform pg_temp.u('b8');
  assert (select count(*) from public.exercises where id = v_par) = 1, '3e: Beto no ve el ejercicio vuelto a pareja';
  reset role;

  -- Si el vínculo se rompe, la pareja deja de verlo.
  delete from public.partner_links where requester_id = pg_temp.uid('b8')::uuid;
  perform pg_temp.u('b8');
  assert (select count(*) from public.exercises where id = v_par) = 0, '3f: sin vínculo, Beto aún ve el ejercicio de pareja';
  reset role;
  insert into public.partner_links (requester_id, partner_id, status, accepted_at)
  values (pg_temp.uid('b8')::uuid, pg_temp.uid('a8')::uuid, 'aceptada', now());

  -- Ejercicios propios no entran al "catálogo" visible para quien no tiene sesión.
  perform pg_temp.anonimo();
  assert pg_temp.intenta('select count(*) from public.exercises') like '42501%', '3g: anon lee exercises';
  reset role;
end;
$$;

-- =====================================================================================
-- 4. Uso en rutinas, borrado y edición
-- =====================================================================================
do $$
declare v_pers text := (select val from ctx where k = 'a_personal'); v_par text := (select val from ctx where k = 'a_pareja');
        v_rid uuid; v text; v_imgs text[];
begin
  -- Beto no puede meter en su rutina un ejercicio personal de Ana (ni conociendo el id).
  perform pg_temp.u('b8');
  v := pg_temp.intenta(format('select public.save_routine(pg_temp.rutina(''Beto con ajeno'', array[%L]))', v_pers));
  assert v like '22023 EJERCICIO_DESCONOCIDO%' or v like '22023%', format('4a: Beto usó el ejercicio personal de Ana; %s', v);
  assert not exists (select 1 from public.routine_exercises where exercise_id = v_pers), '4a: quedó guardado el ejercicio ajeno';
  -- Sí puede usar el de visibilidad pareja.
  v_rid := public.save_routine(pg_temp.rutina('Beto con pareja', array[v_par]));
  assert v_rid is not null, '4b: Beto no pudo usar el ejercicio de pareja';
  insert into ctx values ('b_rut', v_rid::text);
  reset role;

  -- Ana no puede volver el ejercicio a personal: Beto ya lo usa (DG003). Tampoco por update_own_exercise.
  perform pg_temp.u('a8');
  v := pg_temp.intenta(format('select public.set_own_exercise_visibility(%L, ''personal'')', v_par));
  assert v like 'DG003%', format('4c: debía dar DG003; dio %s', v);
  v := pg_temp.edita(v_par, 'a8', '{"name": "Remo pareja", "visibility": "personal", "images": []}');
  assert v like 'DG003%', format('4c: update a personal debía dar DG003; dio %s', v);
  -- Ni borrarlo.
  v := pg_temp.intenta(format('select public.delete_own_exercise(%L)', v_par));
  assert v like 'DG002%', format('4d: borrar en uso debía dar DG002; dio %s', v);
  -- Editar nombre, músculos, patrón o categoría estando en uso: DG006. Instrucciones sí.
  v := pg_temp.edita(v_par, 'a8', '{"name": "Otro nombre", "visibility": "pareja", "images": []}');
  assert v like 'DG006%', format('4e: renombrar en uso debía dar DG006; dio %s', v);
  v := pg_temp.edita(v_par, 'a8', '{"name": "Remo pareja", "visibility": "pareja", "images": [], "primary_muscle": "chest"}');
  assert v like 'DG006%', format('4e: cambiar músculo en uso debía dar DG006; dio %s', v);
  v := pg_temp.edita(v_par, 'a8', '{"name": "Remo pareja", "visibility": "pareja", "images": [], "movement_pattern": "empuje_horizontal"}');
  assert v like 'DG006%', format('4e: cambiar patrón en uso debía dar DG006; dio %s', v);
  v := pg_temp.edita(v_par, 'a8', '{"name": "Remo pareja", "visibility": "pareja", "images": [], "instructions": ["Nuevo paso."]}');
  assert v like 'DG006%', format('4e: cambiar instrucciones en uso debía dar DG006; dio %s', v);
  v := pg_temp.edita(v_par, 'a8', '{"name": "Remo pareja", "visibility": "pareja", "images": [], "equipment": "cable"}');
  assert v like 'DG006%', format('4e: cambiar equipo en uso debía dar DG006; dio %s', v);
  v := pg_temp.edita(v_par, 'a8', '{"name": "Remo pareja", "visibility": "pareja", "images": [], "level": "intermediate", "mechanic": "compound"}');
  assert v = 'sin error', format('4f: cambiar nivel y mecánica en uso debía valer; dio %s', v);
  assert (select level from public.exercises where id = v_par) = 'intermediate', '4f: no se guardó la edición';

  -- El personal de Ana (sin uso) se edita, se borra y devuelve sus imágenes.
  v := pg_temp.edita(v_pers, 'a8', '{"name": "Remo renombrado"}');
  assert v = 'sin error', format('4g: editar sin uso; %s', v);
  assert (select name from public.exercises where id = v_pers) = 'Remo renombrado', '4g: no se renombró';
  v_imgs := public.delete_own_exercise(v_pers);
  assert v_imgs = array[pg_temp.uid('a8') || '/abcdefgh1.webp'], format('4h: delete debía devolver las imágenes; devolvió %s', v_imgs);
  assert not exists (select 1 from public.exercises where id = v_pers), '4h: no se borró';
  reset role;

  -- Una vez que Beto quita el ejercicio de su rutina, Ana puede volver a personal.
  delete from public.routines where id = v_rid;
  perform pg_temp.u('a8');
  perform public.set_own_exercise_visibility(v_par, 'personal');
  assert (select visibility from public.exercises where id = v_par) = 'personal', '4i: no cambió a personal';
  perform public.set_own_exercise_visibility(v_par, 'pareja');
  v := pg_temp.intenta(format('select public.set_own_exercise_visibility(%L, ''secreta'')', v_par));
  assert v like '22023%', format('4j: visibilidad inválida; %s', v);
  reset role;

  -- Uso por la propia persona (series/rutinas) también bloquea el borrado.
  perform pg_temp.u('a8');
  v_rid := public.save_routine(pg_temp.rutina('Ana propia', array[v_par]));
  v := pg_temp.intenta(format('select public.delete_own_exercise(%L)', v_par));
  assert v like 'DG002%', format('4k: borrar un propio en la rutina de su dueña debía dar DG002; dio %s', v);
  insert into ctx values ('a_rut', v_rid::text);
  reset role;
end;
$$;

-- =====================================================================================
-- 5. Compartir rutinas
-- =====================================================================================
do $$
declare v_par text := (select val from ctx where k = 'a_pareja'); v_rid uuid := (select val::uuid from ctx where k = 'a_rut');
        v_pers text; v_rid2 uuid; v text; v_off uuid; v_detail text; res jsonb;
begin
  perform pg_temp.u('a8');
  -- Con un ejercicio 'pareja' y uno de catálogo: se comparte.
  v_rid2 := public.save_routine(pg_temp.rutina('Compartible', array[v_par, 'synthetic-own-catalog']));
  v_off := public.share_routine_with_partner(v_rid2);
  assert v_off is not null, '5a: no se pudo compartir una rutina con un ejercicio de pareja';

  -- Con uno personal: DG001 con los ids en DETAIL.
  v_pers := public.create_own_exercise(pg_temp.ej('a8', '{"name": "Solo mío", "images": []}'));
  v_rid2 := public.save_routine(pg_temp.rutina('No compartible', array[v_pers, 'synthetic-own-catalog']));
  begin
    perform public.share_routine_with_partner(v_rid2);
    raise exception 'INTRUSION: se compartió una rutina con un ejercicio personal';
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail;
    assert sqlstate = 'DG001', format('5b: debía dar DG001; dio %s %s', sqlstate, sqlerrm);
    assert v_detail like '%' || v_pers || '%', format('5b: el DETAIL debía traer el id; trae %s', v_detail);
  end;
  assert (select count(*) from public.routine_share_offers where from_user = pg_temp.uid('a8')::uuid) = 1, '5c: el rechazo dejó una oferta';

  -- Si la dueña pasa a personal un ejercicio ofertado y luego Beto acepta, el ejercicio se omite (no se filtra).
  reset role;
  -- Beto acepta la primera oferta (con el ejercicio de pareja): llega completo.
  perform pg_temp.u('b8');
  res := public.accept_routine_share(v_off);
  assert jsonb_array_length(res -> 'skipped') = 0, format('5d: aceptar una oferta válida omitió ejercicios: %s', res);
  assert exists (select 1 from public.routine_exercises re join public.routine_days d on d.id = re.day_id
                 where d.routine_id = (res ->> 'routine_id')::uuid and re.exercise_id = v_par), '5d: Beto no recibió el ejercicio de pareja';
  reset role;

  -- Oferta nueva con un ejercicio de pareja que luego se vuelve personal (Beto aún no usa el ejercicio en rutinas propias:
  -- borra primero la copia aceptada).
  delete from public.routines where id = (res ->> 'routine_id')::uuid;
  perform pg_temp.u('a8');
  v_rid2 := public.save_routine(pg_temp.rutina('Oferta que cambia', array[v_par, 'synthetic-own-catalog']));
  v_off := public.share_routine_with_partner(v_rid2);
  perform public.set_own_exercise_visibility(v_par, 'personal');
  reset role;
  perform pg_temp.u('b8');
  res := public.accept_routine_share(v_off);
  assert jsonb_array_length(res -> 'skipped') = 1 and res -> 'skipped' -> 0 ->> 'exercise_id' = v_par,
    format('5e: el ejercicio que pasó a personal debía omitirse; resultado %s', res);
  assert not exists (select 1 from public.routine_exercises re join public.routine_days d on d.id = re.day_id
                     where d.routine_id = (res ->> 'routine_id')::uuid and re.exercise_id = v_par), '5e: Beto recibió un ejercicio personal';
  -- Y las pruebas de bloqueo no filtran el motivo: exercise_block_reasons dice solo que no existe para Beto.
  assert exists (select 1 from public.exercise_block_reasons(v_par) where code = 'EJERCICIO_DESCONOCIDO'), '5f: block_reasons debía tratarlo como desconocido';
  reset role;
end;
$$;

-- =====================================================================================
-- 6. Storage (esquema stub en la copia de pruebas)
-- =====================================================================================
do $$
declare v text; v_par text := (select val from ctx where k = 'a_pareja'); v_path text := pg_temp.uid('a8') || '/abcdefgh1.webp';
        v_pers text; n int;
begin
  assert to_regclass('storage.objects') is not null, '6: falta el esquema storage (fixture storage_stub.pre.sql)';
  assert exists (select 1 from storage.buckets where id = 'exercise-images' and public = false
                 and file_size_limit = 1048576 and allowed_mime_types = array['image/webp', 'image/jpeg']),
    '6a: el bucket exercise-images debe ser privado, de 1 MiB y solo webp/jpeg';

  perform pg_temp.u('a8');
  -- Ana sube a su carpeta; no a la de otra persona ni con nombre/extensión raros.
  insert into storage.objects (bucket_id, name, owner) values ('exercise-images', v_path, auth.uid());
  v := pg_temp.intenta(format('insert into storage.objects (bucket_id, name) values (''exercise-images'', %L)', pg_temp.uid('b8') || '/abcdefgh1.webp'));
  assert v like '42501%', format('6b: Ana subió a la carpeta de Beto; %s', v);
  v := pg_temp.intenta(format('insert into storage.objects (bucket_id, name) values (''exercise-images'', %L)', pg_temp.uid('a8') || '/a/../abcdefgh9.webp'));
  assert v like '42501%', format('6c: nombre con subcarpeta; %s', v);
  v := pg_temp.intenta(format('insert into storage.objects (bucket_id, name) values (''otro-bucket'', %L)', pg_temp.uid('a8') || '/abcdefgh1.webp'));
  assert v like '42501%', format('6d: otro bucket; %s', v);
  insert into storage.objects (bucket_id, name, owner) values ('exercise-images', pg_temp.uid('a8') || '/abcdefgh2.webp', auth.uid());
  reset role;
  -- Objeto de Beto, para comprobar que Ana no lo ve ni lo toca.
  insert into storage.objects (bucket_id, name, owner) values ('exercise-images', pg_temp.uid('b8') || '/zzzzzzzz1.webp', pg_temp.uid('b8')::uuid);

  -- Lectura: la dueña ve lo suyo; Beto ve solo lo que referencia un ejercicio 'pareja' de Ana.
  perform pg_temp.u('a8');
  assert (select count(*) from storage.objects where bucket_id = 'exercise-images') = 2, '6e: Ana debía ver exactamente sus 2 objetos';
  reset role;
  -- v_par (pareja) no tiene imágenes: se le asigna una (como administrador) y se comprueba la visibilidad.
  update public.exercises set images = array[v_path], visibility = 'pareja' where id = v_par;
  perform pg_temp.u('b8');
  assert (select count(*) from storage.objects where name = v_path) = 1, '6f: Beto no ve la imagen de un ejercicio de pareja';
  assert (select count(*) from storage.objects where name = pg_temp.uid('a8') || '/abcdefgh2.webp') = 0,
    '6f: Beto ve una imagen que ningún ejercicio de pareja referencia';
  v := pg_temp.intenta(format('update storage.objects set name = %L where name = %L', pg_temp.uid('b8') || '/abcdefgh1.webp', v_path));
  assert v = 'sin error' and not exists (select 1 from storage.objects where name = pg_temp.uid('b8') || '/abcdefgh1.webp'),
    '6g: Beto movió la imagen de Ana (UPDATE debía afectar 0 filas)';
  delete from storage.objects where name = v_path;
  reset role;
  assert exists (select 1 from storage.objects where name = v_path), '6h: Beto borró la imagen de Ana';

  -- Pasa a personal: Beto deja de verla.
  update public.exercises set visibility = 'personal' where id = v_par;
  perform pg_temp.u('b8');
  assert (select count(*) from storage.objects where name = v_path) = 0, '6i: Beto sigue viendo la imagen de un ejercicio que pasó a personal';
  reset role;

  -- Una persona sin vínculo no ve nada de Ana, ni con visibilidad 'pareja'.
  update public.exercises set visibility = 'pareja' where id = v_par;
  perform pg_temp.u('d8');
  assert (select count(*) from storage.objects) = 0, '6j: persona sin vínculo ve objetos ajenos';
  reset role;

  -- anon no ve ni sube.
  perform pg_temp.anonimo();
  assert pg_temp.intenta('select count(*) from storage.objects') like '42501%', '6k: anon lee storage.objects';
  reset role;

  -- Sin política de UPDATE: ni la dueña puede actualizar objetos (0 filas); sí borrar los suyos.
  perform pg_temp.u('a8');
  update storage.objects set metadata = '{"x": 1}'::jsonb where name = pg_temp.uid('a8') || '/abcdefgh2.webp';
  get diagnostics n = row_count;
  assert n = 0, '6l: no debería existir política de UPDATE en storage.objects';
  assert not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd = 'UPDATE'),
    '6l: hay una política UPDATE en storage.objects';
  delete from storage.objects where name = pg_temp.uid('a8') || '/abcdefgh2.webp';
  get diagnostics n = row_count;
  assert n = 1, '6m: Ana no pudo borrar su objeto';
  reset role;
end;
$$;

-- =====================================================================================
-- 7. Exportación
-- =====================================================================================
do $$
declare v_exp jsonb;
begin
  perform pg_temp.u('a8');
  v_exp := public.export_my_data();
  assert jsonb_typeof(v_exp -> 'own_exercises') = 'array' and jsonb_array_length(v_exp -> 'own_exercises') >= 1,
    '7a: la exportación no trae own_exercises';
  assert not exists (select 1 from jsonb_array_elements(v_exp -> 'own_exercises') e where e ? 'owner_id'), '7b: trae owner_id';
  assert not exists (select 1 from jsonb_array_elements(v_exp -> 'own_exercises') e
                     where e ->> 'name' not in (select name from public.exercises where owner_id = auth.uid())), '7c: trae ejercicios ajenos';
  assert jsonb_array_length(v_exp -> 'workouts') = 0 and v_exp ->> 'format' = 'dinovance-gym', '7d: formato alterado';
  reset role;
  -- Beto no ve los de Ana en su exportación (pareja aceptada y visibilidad pareja incluidas).
  perform pg_temp.u('b8');
  v_exp := public.export_my_data();
  assert jsonb_array_length(v_exp -> 'own_exercises') = 0, '7e: Beto exporta ejercicios de Ana';
  reset role;
end;
$$;

select 'OK: pruebas de ejercicios propios (024) superadas' as resultado;
rollback;
