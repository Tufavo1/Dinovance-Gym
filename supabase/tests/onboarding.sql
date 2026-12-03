-- Guardado ATÓMICO del cuestionario de salud: public.save_onboarding, con DATOS SINTÉTICOS.
--
-- Contrato (backend, migración 019):
--   save_onboarding(p_health jsonb, p_injuries jsonb default null) returns void, SECURITY INVOKER
--   - Dueño = auth.uid(); el user_id del payload se ignora.
--   - Claves ausentes de p_health: no se tocan.
--   - p_injuries null u omitido: no se tocan las lesiones. Una lista (aunque vacía) REEMPLAZA la
--     lista completa (máximo 30).
--   - Errores: 42501 sin sesión; 22023 tipos o tamaños; 23514 valores fuera de los CHECK;
--     23503 zona corporal inexistente.
--   - Atómico: si algo falla, no cambia nada (ni el perfil de salud ni las lesiones anteriores).
--
-- Cada comprobación anota su resultado; al final, si alguna falló, el script termina con error y
-- lista todas. Transacción con ROLLBACK: no deja nada en la base.
-- Uso:  scripts/test-db.sh   (contra una copia desechable de la base local en Docker)
\set VERBOSITY terse
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-4000-a000-0000000000a4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'ana.cuestionario@example.test', '{"full_name": "Ana Cuestionario"}'),
  ('00000000-0000-4000-a000-0000000000b4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'beto.cuestionario@example.test', '{"full_name": "Beto Cuestionario"}');

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
end;
$$;
create function pg_temp.ana() returns void language sql as $$ select pg_temp.login('00000000-0000-4000-a000-0000000000a4') $$;
create function pg_temp.beto() returns void language sql as $$ select pg_temp.login('00000000-0000-4000-a000-0000000000b4') $$;

create temp table results (n serial, id text not null, ok boolean not null, detail text);
grant all on results to authenticated, anon;
grant usage on sequence results_n_seq to authenticated, anon;
create function pg_temp.check(p_id text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (id, ok, detail) values (p_id, coalesce(p_ok, false), p_detail);
$$;
-- Llama a save_onboarding y devuelve 'ok' o el SQLSTATE del error (el error no aborta la prueba).
create function pg_temp.try_save(p_health jsonb, p_injuries jsonb default null) returns text language plpgsql as $$
begin
  if p_injuries is null then
    perform public.save_onboarding(p_health);
  else
    perform public.save_onboarding(p_health, p_injuries);
  end if;
  return 'ok';
exception when others then
  return sqlstate;
end;
$$;
-- Estado de Ana (perfil de salud + lesiones), para comprobar que un error no cambia nada.
create function pg_temp.ana_state() returns text language sql as $$
  select coalesce((select to_jsonb(h) - 'updated_at' - 'consent_at' - 'created_at' from public.health_profiles h
                   where user_id = '00000000-0000-4000-a000-0000000000a4')::text, 'sin perfil')
      || ' | ' || coalesce((select string_agg(format('%s/%s/%s/%s/%s', body_area, kind, status, year, description), ';'
                                              order by body_area, kind)
                            from public.injury_records where user_id = '00000000-0000-4000-a000-0000000000a4'), 'sin lesiones');
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- Cuestionario completo de partida.
create temp table base (health jsonb, injuries jsonb);
insert into base values (
  '{"experience": "intermedio", "days_per_week": 4, "session_minutes": 60, "places": ["smartfit"],
    "goal": "ganar_musculo", "secondary_goals": ["fuerza"], "focus_areas": ["gluteos"], "training_styles": ["musculacion"],
    "last_trained": "actualmente", "activity_level": "activo", "sleep_hours": "entre_7_y_8", "pregnancy_status": "no",
    "has_medical_condition": true, "medical_notes": "NOTA-MEDICA-SINTETICA", "consent_health_data": true,
    "place_equipment": {"smartfit": ["maquinas"]}, "strength_marks": {}, "muscle_frequency": {}}',
  '[{"body_area": "rodilla", "kind": "lesion", "status": "activa", "year": 2025, "description": "Lesión sintética"},
    {"body_area": "hombro", "kind": "cirugia", "status": "recuperada", "year": 2020, "description": null}]');
grant select on base to authenticated, anon;

-- ---------- 1. Sesión y permisos ----------
do $$
begin
  perform pg_temp.check('OB-00 save_onboarding existe con la firma acordada y es SECURITY INVOKER',
    exists (select 1 from pg_proc where oid = to_regprocedure('public.save_onboarding(jsonb,jsonb)') and not prosecdef));
  perform pg_temp.check('OB-00b anon no puede ejecutarla; authenticated sí',
    not has_function_privilege('anon', 'public.save_onboarding(jsonb,jsonb)', 'execute')
    and has_function_privilege('authenticated', 'public.save_onboarding(jsonb,jsonb)', 'execute'));
end;
$$;

do $$
declare v text;
begin
  -- Rol authenticated sin persona (token sin "sub").
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"role": "authenticated"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  v := pg_temp.try_save((select health from base), (select injuries from base));
  perform pg_temp.check('OB-01 sin sesión: 42501 y no guarda nada', v = '42501'
    and not exists (select 1 from public.injury_records where description = 'Lesión sintética'), v);

  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  v := pg_temp.try_save((select health from base), (select injuries from base));
  perform pg_temp.check('OB-01b rol anónimo: 42501', v = '42501', v);
end;
$$;
reset role;

-- ---------- 2. Guardado correcto ----------
select pg_temp.ana();
do $$
declare v text; h record;
begin
  v := pg_temp.try_save((select health from base), (select injuries from base));
  select * into h from public.health_profiles where user_id = '00000000-0000-4000-a000-0000000000a4';
  perform pg_temp.check('OB-02 guarda el perfil de salud y las lesiones de quien llama',
    v = 'ok' and h.experience = 'intermedio' and h.medical_notes = 'NOTA-MEDICA-SINTETICA' and h.consent_health_data
    and h.consent_at is not null and h.place_equipment = '{"smartfit": ["maquinas"]}'
    and (select count(*) from public.injury_records) = 2
    and exists (select 1 from public.injury_records where body_area = 'rodilla' and kind = 'lesion' and status = 'activa'
                and year = 2025 and description = 'Lesión sintética'),
    format('resultado %s; estado %s', v, pg_temp.ana_state()));

  -- Reemplazo completo de la lista de lesiones.
  v := pg_temp.try_save('{}', '[{"body_area": "tobillo", "kind": "dolor_cronico", "status": "activa", "year": null, "description": "  "}]');
  perform pg_temp.check('OB-03 p_injuries reemplaza la lista completa (descripción en blanco = null)',
    v = 'ok' and (select count(*) from public.injury_records) = 1
    and exists (select 1 from public.injury_records where body_area = 'tobillo' and description is null),
    format('resultado %s; estado %s', v, pg_temp.ana_state()));

  -- Claves ausentes no se tocan.
  v := pg_temp.try_save('{"goal": "fuerza"}',
    '[{"body_area": "tobillo", "kind": "dolor_cronico", "status": "activa", "year": null, "description": null}]');
  select * into h from public.health_profiles where user_id = '00000000-0000-4000-a000-0000000000a4';
  perform pg_temp.check('OB-04 las claves ausentes de p_health no se modifican',
    v = 'ok' and h.goal = 'fuerza' and h.experience = 'intermedio' and h.days_per_week = 4
    and h.medical_notes = 'NOTA-MEDICA-SINTETICA' and h.has_medical_condition and h.training_styles = array['musculacion'],
    format('resultado %s; estado %s', v, pg_temp.ana_state()));

  -- Una clave presente con null sí borra el valor (para retirar la nota médica).
  v := pg_temp.try_save('{"medical_notes": null, "has_medical_condition": false}',
    '[{"body_area": "tobillo", "kind": "dolor_cronico", "status": "activa", "year": null, "description": null}]');
  select * into h from public.health_profiles where user_id = '00000000-0000-4000-a000-0000000000a4';
  perform pg_temp.check('OB-04b una clave con null borra ese valor', v = 'ok' and h.medical_notes is null
    and not h.has_medical_condition and h.goal = 'fuerza', v);

  -- Contrato (decisión del agente principal, validación final de la Etapa 0): p_injuries null u
  -- omitido NO toca las lesiones; una lista, aunque esté vacía, las reemplaza. Un cliente que solo
  -- actualiza el perfil nunca puede borrar las lesiones (y con ellas las exclusiones de salud).
  v := pg_temp.try_save('{"goal": "ganar_musculo"}');
  perform pg_temp.check('OB-05 sin p_injuries las lesiones quedan intactas',
    v = 'ok' and (select count(*) from public.injury_records) = 1
    and exists (select 1 from public.injury_records where body_area = 'tobillo' and kind = 'dolor_cronico' and status = 'activa')
    and (select goal from public.health_profiles where user_id = '00000000-0000-4000-a000-0000000000a4') = 'ganar_musculo',
    format('resultado %s; estado %s', v, pg_temp.ana_state()));

  begin
    perform public.save_onboarding('{"goal": "fuerza"}'::jsonb, null);
    v := 'ok';
  exception when others then v := sqlstate;
  end;
  perform pg_temp.check('OB-05c p_injuries null explícito: las lesiones quedan intactas',
    v = 'ok' and (select count(*) from public.injury_records) = 1
    and (select goal from public.health_profiles where user_id = '00000000-0000-4000-a000-0000000000a4') = 'fuerza',
    format('resultado %s; estado %s', v, pg_temp.ana_state()));

  v := pg_temp.try_save('{"goal": "ganar_musculo"}', '[]');
  perform pg_temp.check('OB-05b p_injuries = [] vacía la lista de lesiones',
    v = 'ok' and not exists (select 1 from public.injury_records), format('resultado %s; estado %s', v, pg_temp.ana_state()));

  -- Vuelve al cuestionario completo para las pruebas de error.
  perform public.save_onboarding((select health from base), (select injuries from base));
end;
$$;

-- ---------- 3. Propiedad: el dueño es auth.uid() ----------
select pg_temp.beto();
do $$
declare v text;
begin
  v := pg_temp.try_save(
    '{"user_id": "00000000-0000-4000-a000-0000000000a4", "medical_notes": "ESCRITO-POR-BETO", "goal": "fuerza",
      "experience": "principiante", "last_trained": "actualmente", "training_styles": ["fuerza"], "consent_health_data": true}',
    '[{"user_id": "00000000-0000-4000-a000-0000000000a4", "body_area": "codo", "kind": "lesion", "status": "activa",
       "year": null, "description": "LESION-DE-BETO"}]');
  perform pg_temp.check('OB-06 el user_id del payload se ignora: se guarda para quien llama',
    v = 'ok'
    and exists (select 1 from public.health_profiles where user_id = '00000000-0000-4000-a000-0000000000b4'
                and medical_notes = 'ESCRITO-POR-BETO')
    and exists (select 1 from public.injury_records where user_id = '00000000-0000-4000-a000-0000000000b4'
                and description = 'LESION-DE-BETO'),
    v);
  perform pg_temp.check('OB-06b Beto no ve el cuestionario de Ana',
    not exists (select 1 from public.health_profiles where user_id = '00000000-0000-4000-a000-0000000000a4')
    and not exists (select 1 from public.injury_records where user_id = '00000000-0000-4000-a000-0000000000a4'));
end;
$$;
reset role;
do $$
begin
  perform pg_temp.check('OB-07 los datos de Ana no cambiaron por la llamada de Beto',
    (select medical_notes from public.health_profiles where user_id = '00000000-0000-4000-a000-0000000000a4') = 'NOTA-MEDICA-SINTETICA'
    and (select count(*) from public.injury_records where user_id = '00000000-0000-4000-a000-0000000000a4') = 2
    and not exists (select 1 from public.injury_records where user_id = '00000000-0000-4000-a000-0000000000a4'
                    and description = 'LESION-DE-BETO'),
    pg_temp.ana_state());
end;
$$;

-- ---------- 4. Validación y atomicidad ----------
-- En todos los casos la llamada INTENTA además cambiar el objetivo y la nota médica: si algo falla,
-- ni eso ni la lista de lesiones puede cambiar. Así se prueba el escenario original: si fallaba el
-- insert de lesiones después del delete, la persona se quedaba sin lesiones y el generador dejaba
-- de excluir ejercicios.
select pg_temp.ana();
create temp table ana_before (state text);
grant all on ana_before to authenticated;
insert into ana_before select pg_temp.ana_state();

create temp table bad_cases (id text, expected text, health jsonb, injuries jsonb);
grant select on bad_cases to authenticated;
insert into bad_cases values
  ('OB-08 31 lesiones (máximo 30): 22023', '22023', '{"goal": "fuerza", "medical_notes": "CAMBIO"}',
   (select jsonb_agg(jsonb_build_object('body_area', 'rodilla', 'kind', 'lesion', 'status', 'activa', 'year', null,
                                        'description', 'L' || g)) from generate_series(1, 31) g)),
  ('OB-09 estado de lesión fuera de los permitidos: 23514 (falla el insert DESPUÉS del delete)', '23514',
   '{"goal": "fuerza", "medical_notes": "CAMBIO"}',
   '[{"body_area": "rodilla", "kind": "lesion", "status": "activa", "year": null, "description": "ok"},
     {"body_area": "hombro", "kind": "lesion", "status": "cronica", "year": null, "description": null}]'),
  ('OB-10 tipo de lesión fuera de los permitidos: 23514', '23514', '{"goal": "fuerza"}',
   '[{"body_area": "rodilla", "kind": "fractura", "status": "activa", "year": null, "description": null}]'),
  ('OB-11 zona corporal inexistente: 23503 (falla el insert DESPUÉS del delete)', '23503',
   '{"goal": "fuerza", "medical_notes": "CAMBIO"}',
   '[{"body_area": "zona_inventada", "kind": "lesion", "status": "activa", "year": null, "description": null}]'),
  ('OB-12 año de la lesión fuera de rango: 22023', '22023', '{"goal": "fuerza"}',
   '[{"body_area": "rodilla", "kind": "lesion", "status": "activa", "year": 1900, "description": null}]'),
  ('OB-13 descripción de lesión de más de 300 caracteres: 22023', '22023', '{"goal": "fuerza"}',
   jsonb_build_array(jsonb_build_object('body_area', 'rodilla', 'kind', 'lesion', 'status', 'activa', 'year', null,
                                        'description', repeat('x', 301)))),
  ('OB-14 lesión sin zona: 22023', '22023', '{"goal": "fuerza"}',
   '[{"kind": "lesion", "status": "activa", "year": null, "description": null}]'),
  ('OB-15 p_injuries que no es una lista: 22023', '22023', '{"goal": "fuerza"}', '{"body_area": "rodilla"}'),
  ('OB-16 p_health que no es un objeto: 22023', '22023', '[]', '[]'),
  ('OB-17 campo de salud con tipo incorrecto: 22023', '22023', '{"days_per_week": "cuatro"}',
   '[{"body_area": "rodilla", "kind": "lesion", "status": "activa", "year": null, "description": null}]'),
  ('OB-18 lista de salud con elementos que no son texto: 22023', '22023', '{"training_styles": [1, 2]}', '[]'),
  ('OB-19 valor de salud fuera de los permitidos (experiencia): 23514', '23514', '{"experience": "experto"}', '[]'),
  ('OB-20 días por semana fuera de rango: 23514', '23514', '{"days_per_week": 9}', '[]'),
  ('OB-21 embarazo con un valor no permitido: 23514', '23514', '{"pregnancy_status": "quizas"}', '[]'),
  ('OB-22 nota médica de más de 1000 caracteres: 23514', '23514',
   jsonb_build_object('medical_notes', repeat('x', 1001)), '[]');

do $$
declare c record; v text; v_after text;
begin
  for c in select * from bad_cases loop
    v := pg_temp.try_save(c.health, c.injuries);
    v_after := pg_temp.ana_state();
    perform pg_temp.check(c.id, v = c.expected and v_after = (select state from ana_before),
      case when v_after = (select state from ana_before) then format('SQLSTATE %s', v)
           else format('SQLSTATE %s y CAMBIÓ el estado: %s', v, v_after) end);
  end loop;
end;
$$;

-- ---------- 5. El historial no copia el cuestionario ----------
reset role;
do $$
begin
  perform pg_temp.check('OB-23 los cambios del cuestionario no dejan la nota médica ni lesiones en audit_log',
    not exists (select 1 from public.audit_log
                where owner_id in ('00000000-0000-4000-a000-0000000000a4', '00000000-0000-4000-a000-0000000000b4')
                  and (old_data::text ~ 'NOTA-MEDICA|ESCRITO-POR-BETO|Lesión sintética|LESION-DE-BETO'
                       or coalesce(new_data::text, '') ~ 'NOTA-MEDICA|ESCRITO-POR-BETO|Lesión sintética|LESION-DE-BETO')));
end;
$$;

-- =====================================================================================
\echo '--- Resultados (id | ok | detalle) ---'
select id, case when ok then 'PASA' else 'FALLA' end, coalesce(detail, '') from results order by n;
do $$
declare v text;
begin
  select string_agg(id, E'\n  ' order by n) into v from results where not ok;
  if v is not null then
    raise exception E'Pruebas de save_onboarding que fallan:\n  %', v;
  end if;
end;
$$;
select 'OK: pruebas del cuestionario superadas' as resultado;
rollback;
