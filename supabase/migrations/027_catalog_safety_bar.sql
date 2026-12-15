-- 027: ficha curada de DV_Safety_Bar_Squat (sentadilla con barra safety squat).
-- Por qué existe: scripts/migrate.sh registra las migraciones por NOMBRE en public.app_migrations. La 014 se
-- regeneró (commit 79931e8) para agregar este ejercicio, pero en producción ya figuraba como aplicada y no se
-- volvió a ejecutar. Esta migración aplica solo lo nuevo, con el mismo SQL que genera build-catalog-sql.mjs.
-- Es idempotente (upsert + update + delete/insert de músculos del propio ejercicio). Solo agrega datos de catálogo.

insert into public.exercises (id, name, name_es, category, level, force_type, mechanic, equipment, instructions_es, source)
values ('DV_Safety_Bar_Squat', 'Safety Bar Squat', 'Sentadilla con barra safety squat', 'strength', 'intermediate', 'push', 'compound', 'barbell', array['Ajusta el rack con la barra safety a la altura de los hombros y los seguros por debajo del punto más bajo de la sentadilla.', 'Métete bajo la barra, apoya las almohadillas sobre los hombros y sujeta los mangos sin tirar de ellos.', 'Saca la barra del rack, da dos pasos atrás y separa los pies al ancho de los hombros.', 'Baja con la espalda neutra y las rodillas siguiendo la línea de los pies, hasta donde mantengas los talones apoyados.', 'Empuja el suelo para subir manteniendo el pecho alto y vuelve a dejar la barra en el rack.']::text[], 'dinovance')
on conflict (id) do update set name = excluded.name, name_es = excluded.name_es, level = excluded.level, force_type = excluded.force_type,
  mechanic = excluded.mechanic, equipment = excluded.equipment, instructions_es = excluded.instructions_es, source = 'dinovance';
update public.exercises set movement_pattern = 'dominante_rodilla', muscle_function = 'Extensión de rodilla y cadera con carga axial; la barra con mango y almohadillas reparte el peso sobre los hombros y mantiene el tronco más vertical.',
  common_errors = array['Rodillas hacia dentro', 'Dejar caer el pecho hacia delante', 'Levantar los talones', 'Recorrido parcial']::text[], variants = array['Sentadilla con barra', 'Sentadilla en Smith', 'Sentadilla goblet']::text[], precautions = array['Usa rack con seguros', 'Con molestia de hombro la barra se tolera mejor que la recta, pero no la fuerces', 'No recomendado con dolor lumbar o de rodilla activo']::text[], safety_notes = array['Mantén la columna neutra durante todo el recorrido', 'Usa los seguros del rack a la altura correcta', 'Sujeta los mangos sin tirar de ellos hacia abajo']::text[],
  rep_range_min = 5, rep_range_max = 10, required_gear = array['barra_seguridad', 'rack']::text[],
  primary_muscles = array['quadriceps', 'glutes']::text[], secondary_muscles = array['adductors', 'hamstrings', 'lower back']::text[], review_status = 'verificado'
where id = 'DV_Safety_Bar_Squat';
delete from public.exercise_muscles where exercise_id = 'DV_Safety_Bar_Squat';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'DV_Safety_Bar_Squat', v.code, v.role, v.pos, 'curado'
from (values ('cuadriceps', 'principal', 1::smallint), ('gluteo_mayor', 'principal', 2::smallint), ('aductor_mayor', 'secundario', 1::smallint), ('isquiotibiales', 'secundario', 2::smallint), ('erectores_espinales', 'secundario', 3::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'DV_Safety_Bar_Squat');
