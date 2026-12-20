-- 031: biblioteca de rutinas compartidas, 1RM manual, escala de esfuerzo (RIR/RPE), movilidad previa y tiempo
-- disponible. Solo AGREGA (tablas, columnas con valor por defecto, funciones, 3 ejercicios del catálogo) y
-- redefine funciones conservando su firma. Es seguro ejecutarla más de una vez.
-- Reversa: migrations/down/031_biblioteca_1rm_esfuerzo.down.sql
--
--  1. Catálogo: DV_Wall_Ball_Thruster, DV_Football_Bar_Overhead_Press y DV_Football_Bar_Row (sin imágenes, fichas
--     curadas y verificadas; el mismo SQL que generaría scripts/build-catalog-sql.mjs desde curated.ts). La
--     sentadilla con barra de seguridad ya existe desde la 027 (DV_Safety_Bar_Squat): no se duplica. Además quedan
--     curados y verificados 16 ejercicios del dataset (antes pendiente_revision) con contraindicaciones manuales.
--  2. exercise_one_rm: historial de 1RM manual por ejercicio (varias filas por ejercicio). RLS por dueño, cuota
--     de 2.000 por persona (DG010), sin UPDATE (se corrige agregando otra marca o borrando).
--  3. Esfuerzo: health_profiles.effort_scale ('rir' | 'rpe') y routines.require_effort (la rutina exige registrar el
--     esfuerzo en cada serie). save_routine, update_routine, share_routine_with_partner y accept_routine_share
--     lo conservan.
--  4. Registro: workout_logs.mobility_status ('hecha' | 'omitida') y available_minutes (10-240). log_workout los
--     guarda (import_my_workouts los hereda: pasa cada entrenamiento por log_workout).
--  5. Biblioteca: routine_publications (visible a TODAS las cuentas autenticadas, solo por RPC) con instantánea
--     OPT-IN de datos del creador. La tabla solo permite leer las filas propias (RLS) y sin escribir: nadie lee
--     owner_id ni routine_id de otra persona. publish_routine arma payload y snapshot en el servidor desde los datos reales del dueño y solo
--     con campos de una lista blanca; list_routine_publications devuelve alias y la marca "mine"; unpublish_routine
--     y copy_published_routine completan el ciclo. Cuota: 20 publicaciones por persona (DG010).
--  5b. exercise_clearances: autorización de un profesional por ejercicio (RLS dueño, cuota 300, auditada). grant_/
--     revoke_exercise_clearance; _exercise_restrictions_for (024) la respeta para la persona evaluada.
--  6. export_my_data incluye exercise_one_rm, routine_publications y exercise_clearances propias.
--  7. Auditoría de la 031: publicar exige consentimiento de salud (DG012) y publica edad, peso y estatura en rangos
--     de 5; alias y descripción sin caracteres Unicode de formato y sin alias que imiten a la app; las altas de
--     publicaciones y autorizaciones quedan en audit_log (audit_insert); list_routine_publications pagina; republicar
--     sin cambios no mueve la publicación; reglas de embarazo/posparto para ejercicios con carga balística o colgados;
--     contraindicaciones manuales que evitan que curar una ficha relaje una restricción.
-- Compatibilidad: la app anterior no usa nada de esto; las columnas nuevas tienen valor por defecto y las RPC
-- redefinidas aceptan los mismos parámetros que antes.

-- ---------- 1. Catálogo ----------
insert into public.exercises (id, name, name_es, category, level, force_type, mechanic, equipment, instructions_es, source)
values ('DV_Wall_Ball_Thruster', 'Wall Ball Thruster', 'Thruster con balón medicinal (wall ball)', 'strength', 'intermediate', 'push', 'compound', 'medicine ball', array['Sujeta el balón medicinal frente al pecho con ambas manos y los pies al ancho de los hombros, a un paso de la pared.', 'Baja en sentadilla con la espalda neutra y las rodillas siguiendo la línea de los pies, con el balón pegado al pecho.', 'Sube con fuerza extendiendo cadera y rodillas y, sin pausa, lanza el balón hacia arriba contra la pared con los brazos extendidos.', 'Recibe el balón con los codos flexionados y amortigua la bajada hacia la siguiente sentadilla.', 'Mantén el abdomen firme y respira de forma ordenada durante toda la serie.']::text[], 'dinovance')
on conflict (id) do update set name = excluded.name, name_es = excluded.name_es, level = excluded.level, force_type = excluded.force_type,
  mechanic = excluded.mechanic, equipment = excluded.equipment, instructions_es = excluded.instructions_es, source = 'dinovance';
update public.exercises set movement_pattern = 'dominante_rodilla', muscle_function = 'Sentadilla frontal seguida de empuje vertical: la fuerza de las piernas se transfiere al lanzamiento del balón sobre la cabeza.',
  common_errors = array['Dejar caer el pecho en la sentadilla', 'Rodillas hacia dentro', 'Lanzar sin extender cadera y rodillas', 'Arquear la zona lumbar al lanzar']::text[], variants = array['Thruster con kettlebell', 'Sentadilla goblet', 'Press de hombro con mancuernas']::text[], precautions = array['Evita el impacto del balón sobre la cabeza si hay dolor de hombro o de cuello', 'No recomendado con dolor de rodilla o lumbar activo']::text[], safety_notes = array['Mantén la columna neutra durante todo el recorrido', 'Elige un balón que puedas controlar en todas las repeticiones', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 8, rep_range_max = 15, required_gear = array['balon_medicinal']::text[],
  primary_muscles = array['quadriceps', 'glutes', 'shoulders']::text[], secondary_muscles = array['triceps', 'traps', 'lower back']::text[], review_status = 'verificado'
where id = 'DV_Wall_Ball_Thruster';
delete from public.exercise_muscles where exercise_id = 'DV_Wall_Ball_Thruster';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'DV_Wall_Ball_Thruster', v.code, v.role, v.pos, 'curado'
from (values ('cuadriceps', 'principal', 1::smallint), ('gluteo_mayor', 'principal', 2::smallint), ('deltoides_anterior', 'principal', 3::smallint), ('triceps', 'secundario', 1::smallint), ('trapecio_superior', 'secundario', 2::smallint), ('erectores_espinales', 'secundario', 3::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'DV_Wall_Ball_Thruster');

insert into public.exercises (id, name, name_es, category, level, force_type, mechanic, equipment, instructions_es, source)
values ('DV_Football_Bar_Overhead_Press', 'Football Bar Overhead Press', 'Press militar con barra romana (agarre neutro)', 'strength', 'beginner', 'push', 'compound', 'barbell', array['Carga la barra romana y sujeta los mangos con agarre neutro (las palmas enfrentadas) a la altura de los hombros.', 'Separa los pies al ancho de las caderas, aprieta glúteos y abdomen y mantén las costillas abajo.', 'Empuja la barra hacia arriba en línea recta, llevando la cabeza ligeramente hacia delante cuando la barra pase la frente.', 'Termina con los codos extendidos y la barra sobre la línea de las orejas, sin arquear la zona lumbar.', 'Baja con control hasta los hombros y repite.']::text[], 'dinovance')
on conflict (id) do update set name = excluded.name, name_es = excluded.name_es, level = excluded.level, force_type = excluded.force_type,
  mechanic = excluded.mechanic, equipment = excluded.equipment, instructions_es = excluded.instructions_es, source = 'dinovance';
update public.exercises set movement_pattern = 'empuje_vertical', muscle_function = 'Empuje vertical con agarre neutro: la barra romana (multiagarre) deja las muñecas y los hombros en una posición más cómoda.',
  common_errors = array['Arquear la zona lumbar', 'Empujar la barra hacia delante', 'Usar las piernas']::text[], variants = array['Press militar con barra', 'Press de hombro con mancuernas']::text[], precautions = array['El agarre neutro suele tolerarse mejor que la barra recta con molestia de hombro, pero no lo fuerces', 'No recomendado con dolor de hombro al elevar el brazo']::text[], safety_notes = array['Aprieta glúteos y abdomen', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 5, rep_range_max = 10, required_gear = array['barra_romana']::text[],
  primary_muscles = array['shoulders']::text[], secondary_muscles = array['triceps', 'traps', 'chest']::text[], review_status = 'verificado'
where id = 'DV_Football_Bar_Overhead_Press';
delete from public.exercise_muscles where exercise_id = 'DV_Football_Bar_Overhead_Press';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'DV_Football_Bar_Overhead_Press', v.code, v.role, v.pos, 'curado'
from (values ('deltoides_anterior', 'principal', 1::smallint), ('deltoides_lateral', 'principal', 2::smallint), ('triceps', 'secundario', 1::smallint), ('trapecio_superior', 'secundario', 2::smallint), ('pectoral_clavicular', 'secundario', 3::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'DV_Football_Bar_Overhead_Press');

insert into public.exercises (id, name, name_es, category, level, force_type, mechanic, equipment, instructions_es, source)
values ('DV_Football_Bar_Row', 'Football Bar Row', 'Remo con barra romana (agarre neutro)', 'strength', 'beginner', 'pull', 'compound', 'barbell', array['Sitúate sobre la barra romana con los pies al ancho de las caderas y toma los mangos con agarre neutro.', 'Inclina el tronco con la espalda neutra y las rodillas ligeramente flexionadas, con la barra colgando bajo los hombros.', 'Tira de la barra hacia el abdomen llevando los codos cerca del cuerpo y juntando los omóplatos.', 'Pausa un instante arriba, sin impulsarte con el tronco.', 'Baja la barra con control hasta estirar los brazos y repite.']::text[], 'dinovance')
on conflict (id) do update set name = excluded.name, name_es = excluded.name_es, level = excluded.level, force_type = excluded.force_type,
  mechanic = excluded.mechanic, equipment = excluded.equipment, instructions_es = excluded.instructions_es, source = 'dinovance';
update public.exercises set movement_pattern = 'traccion_horizontal', muscle_function = 'Tracción horizontal con agarre neutro y el tronco inclinado: la zona lumbar trabaja de forma isométrica.',
  common_errors = array['Redondear la espalda', 'Usar impulso con el tronco', 'Tirar con los brazos']::text[], variants = array['Remo con barra', 'Remo con mancuerna', 'Remo en polea']::text[], precautions = array['No recomendado con dolor lumbar activo', 'El agarre neutro es más amable con el hombro y el codo']::text[], safety_notes = array['Mantén la columna neutra durante todo el recorrido', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 6, rep_range_max = 12, required_gear = array['barra_romana']::text[],
  primary_muscles = array['middle back', 'lats']::text[], secondary_muscles = array['shoulders', 'biceps', 'lower back', 'hamstrings']::text[], review_status = 'verificado'
where id = 'DV_Football_Bar_Row';
delete from public.exercise_muscles where exercise_id = 'DV_Football_Bar_Row';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'DV_Football_Bar_Row', v.code, v.role, v.pos, 'curado'
from (values ('romboides', 'principal', 1::smallint), ('trapecio_medio', 'principal', 2::smallint), ('dorsal_ancho', 'principal', 3::smallint), ('deltoides_posterior', 'secundario', 1::smallint), ('biceps_braquial', 'secundario', 2::smallint), ('erectores_espinales', 'secundario', 3::smallint), ('isquiotibiales', 'secundario', 4::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'DV_Football_Bar_Row');

-- Fichas curadas (verificadas, músculos y patrón) de 16 ejercicios del dataset que usa la rutina "Vuelta al Primer".
-- Mismo SQL que genera build-catalog-sql.mjs desde curated.ts. El nivel no cambia: queda como lo trae el dataset.
update public.exercises set movement_pattern = 'traccion_vertical', muscle_function = 'Aducción y extensión de hombro con flexión de codo, colgado de la barra y con lastre.',
  common_errors = array['Balancearse', 'Recorrido parcial', 'Encoger los hombros arriba', 'Sumar lastre antes de dominar la dominada']::text[], variants = array['Dominadas', 'Dominada asistida', 'Jalón al pecho']::text[], precautions = array['Domina primero las dominadas con peso corporal en todo el recorrido', 'No recomendado con dolor de hombro o de codo']::text[], safety_notes = array['Baja con control hasta casi estirar', 'Sube el lastre de a poco', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 3, rep_range_max = 8, required_gear = null,
  primary_muscles = array['lats']::text[], secondary_muscles = array['biceps', 'middle back', 'forearms']::text[], review_status = 'verificado'
where id = 'Weighted_Pull_Ups';
delete from public.exercise_muscles where exercise_id = 'Weighted_Pull_Ups';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'Weighted_Pull_Ups', v.code, v.role, v.pos, 'curado'
from (values ('dorsal_ancho', 'principal', 1::smallint), ('redondo_mayor', 'principal', 2::smallint), ('biceps_braquial', 'secundario', 1::smallint), ('braquial', 'secundario', 2::smallint), ('trapecio_inferior', 'secundario', 3::smallint), ('romboides', 'secundario', 4::smallint), ('flexores_antebrazo', 'secundario', 5::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'Weighted_Pull_Ups');

update public.exercises set movement_pattern = 'empuje_horizontal', muscle_function = 'Empuje hacia abajo en anillas inestables: pectoral inferior y tríceps, con mucho trabajo estabilizador del hombro.',
  common_errors = array['Bajar más de lo que el hombro tolera', 'Dejar que las anillas se abran', 'Encoger los hombros', 'Balancearse']::text[], variants = array['Fondos en paralelas', 'Fondos asistidos', 'Flexiones en anillas']::text[], precautions = array['No recomendado con dolor de hombro, de codo o de pecho', 'Domina antes los fondos en paralelas: las anillas son mucho más exigentes para el hombro']::text[], safety_notes = array['Baja hasta que el brazo quede paralelo al suelo, no más', 'Mantén las anillas pegadas al cuerpo', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 4, rep_range_max = 10, required_gear = null,
  primary_muscles = array['chest', 'triceps']::text[], secondary_muscles = array['shoulders']::text[], review_status = 'verificado'
where id = 'Ring_Dips';
delete from public.exercise_muscles where exercise_id = 'Ring_Dips';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'Ring_Dips', v.code, v.role, v.pos, 'curado'
from (values ('pectoral_esternal', 'principal', 1::smallint), ('pectoral_abdominal', 'principal', 2::smallint), ('triceps', 'principal', 3::smallint), ('deltoides_anterior', 'secundario', 1::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'Ring_Dips');

update public.exercises set movement_pattern = 'traccion_vertical', muscle_function = 'Extensión de hombro con flexión de codo en polea alta, con agarre neutro cerrado (barra en V).',
  common_errors = array['Usar impulso', 'Echarse muy atrás', 'Recorrido parcial']::text[], variants = array['Jalón con agarre cerrado', 'Jalón abierto', 'Dominada supina']::text[], precautions = array['Lleva la barra al pecho, no a la nuca']::text[], safety_notes = array['Controla la bajada: sin rebotes ni impulso', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 8, rep_range_max = 15, required_gear = null,
  primary_muscles = array['lats']::text[], secondary_muscles = array['biceps', 'middle back']::text[], review_status = 'verificado'
where id = 'V-Bar_Pulldown';
delete from public.exercise_muscles where exercise_id = 'V-Bar_Pulldown';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'V-Bar_Pulldown', v.code, v.role, v.pos, 'curado'
from (values ('dorsal_ancho', 'principal', 1::smallint), ('redondo_mayor', 'principal', 2::smallint), ('biceps_braquial', 'secundario', 1::smallint), ('braquial', 'secundario', 2::smallint), ('romboides', 'secundario', 3::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'V-Bar_Pulldown');

update public.exercises set movement_pattern = 'dominante_rodilla', muscle_function = 'Extensión de rodilla y cadera con la barra sobre los hombros por delante: tronco más vertical y más cuádriceps.',
  common_errors = array['Dejar caer los codos', 'Redondear la zona torácica', 'Levantar los talones', 'Rodillas hacia dentro']::text[], variants = array['Sentadilla con barra', 'Sentadilla goblet', 'Sentadilla en Smith']::text[], precautions = array['Exige buena movilidad de muñeca, hombro y tobillo para sostener la barra al frente', 'Usa rack con seguros', 'No recomendado con dolor de rodilla, de muñeca o lumbar activo']::text[], safety_notes = array['Mantén la columna neutra durante todo el recorrido', 'Usa los seguros del rack a la altura correcta', 'Si la barra se cae, suéltala hacia delante', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 5, rep_range_max = 10, required_gear = null,
  primary_muscles = array['quadriceps', 'glutes']::text[], secondary_muscles = array['adductors', 'hamstrings', 'lower back']::text[], review_status = 'verificado'
where id = 'Front_Barbell_Squat';
delete from public.exercise_muscles where exercise_id = 'Front_Barbell_Squat';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'Front_Barbell_Squat', v.code, v.role, v.pos, 'curado'
from (values ('cuadriceps', 'principal', 1::smallint), ('gluteo_mayor', 'principal', 2::smallint), ('aductor_mayor', 'secundario', 1::smallint), ('isquiotibiales', 'secundario', 2::smallint), ('erectores_espinales', 'secundario', 3::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'Front_Barbell_Squat');

update public.exercises set movement_pattern = 'flexion_plantar', muscle_function = 'Flexión plantar con la rodilla extendida y la barra sobre los hombros.',
  common_errors = array['Rebotar abajo', 'Recorrido corto', 'Doblar las rodillas para ayudarse']::text[], variants = array['Elevación de talones de pie', 'Elevación de talones con mancuerna']::text[], precautions = array['Con molestia en el tendón de Aquiles, reduce carga y rebote', 'La carga axial exige columna neutra']::text[], safety_notes = array['Pausa de un segundo abajo y arriba', 'Usa rack con seguros si la carga es alta', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 8, rep_range_max = 15, required_gear = null,
  primary_muscles = array['calves']::text[], secondary_muscles = '{}'::text[], review_status = 'verificado'
where id = 'Standing_Barbell_Calf_Raise';
delete from public.exercise_muscles where exercise_id = 'Standing_Barbell_Calf_Raise';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'Standing_Barbell_Calf_Raise', v.code, v.role, v.pos, 'curado'
from (values ('gastrocnemio', 'principal', 1::smallint), ('soleo', 'secundario', 1::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'Standing_Barbell_Calf_Raise');

update public.exercises set movement_pattern = 'extension_codo', muscle_function = 'Extensión de codo tumbado con el hombro flexionado: la cabeza larga trabaja alargada.',
  common_errors = array['Abrir los codos', 'Bajar la barra hacia la cara con descontrol', 'Usar impulso del hombro']::text[], variants = array['Extensión en polea', 'Extensión sobre la cabeza con mancuerna']::text[], precautions = array['No recomendado con dolor de codo', 'Con carga alta usa un ayudante o mancuernas']::text[], safety_notes = array['Controla la bajada: sin rebotes ni impulso', 'Baja la barra hacia la frente o por detrás de la cabeza, nunca sobre la cara', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 8, rep_range_max = 12, required_gear = null,
  primary_muscles = array['triceps']::text[], secondary_muscles = '{}'::text[], review_status = 'verificado'
where id = 'EZ-Bar_Skullcrusher';
delete from public.exercise_muscles where exercise_id = 'EZ-Bar_Skullcrusher';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'EZ-Bar_Skullcrusher', v.code, v.role, v.pos, 'curado'
from (values ('triceps_cabeza_larga', 'principal', 1::smallint), ('triceps_cabeza_lateral', 'principal', 2::smallint), ('triceps_cabeza_medial', 'secundario', 1::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'EZ-Bar_Skullcrusher');

update public.exercises set movement_pattern = 'extension_codo', muscle_function = 'Extensión de codo en polea con barra en V.',
  common_errors = array['Separar los codos', 'Usar impulso', 'Inclinar el tronco para empujar']::text[], variants = array['Extensión con cuerda', 'Extensión con barra recta']::text[], precautions = '{}'::text[], safety_notes = array['Controla la bajada: sin rebotes ni impulso', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 10, rep_range_max = 15, required_gear = null,
  primary_muscles = array['triceps']::text[], secondary_muscles = '{}'::text[], review_status = 'verificado'
where id = 'Triceps_Pushdown_-_V-Bar_Attachment';
delete from public.exercise_muscles where exercise_id = 'Triceps_Pushdown_-_V-Bar_Attachment';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'Triceps_Pushdown_-_V-Bar_Attachment', v.code, v.role, v.pos, 'curado'
from (values ('triceps_cabeza_lateral', 'principal', 1::smallint), ('triceps_cabeza_medial', 'principal', 2::smallint), ('triceps_cabeza_larga', 'secundario', 1::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'Triceps_Pushdown_-_V-Bar_Attachment');

update public.exercises set movement_pattern = 'flexion_codo', muscle_function = 'Flexión de codo de pie en polea baja: tensión constante durante todo el recorrido.',
  common_errors = array['Balancear el tronco', 'Adelantar los codos', 'Estirar de golpe abajo']::text[], variants = array['Curl con barra', 'Curl con mancuernas', 'Curl predicador']::text[], precautions = array['No estires con brusquedad: abajo el tendón del bíceps queda exigido']::text[], safety_notes = array['Controla la bajada: sin rebotes ni impulso', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 8, rep_range_max = 15, required_gear = null,
  primary_muscles = array['biceps']::text[], secondary_muscles = array['forearms']::text[], review_status = 'verificado'
where id = 'Standing_Biceps_Cable_Curl';
delete from public.exercise_muscles where exercise_id = 'Standing_Biceps_Cable_Curl';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'Standing_Biceps_Cable_Curl', v.code, v.role, v.pos, 'curado'
from (values ('biceps_braquial', 'principal', 1::smallint), ('braquial', 'principal', 2::smallint), ('braquiorradial', 'secundario', 1::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'Standing_Biceps_Cable_Curl');

update public.exercises set movement_pattern = 'traccion_horizontal', muscle_function = 'Tracción horizontal con el peso corporal en suspensión (anillas o TRX): cuanto más horizontal, más difícil.',
  common_errors = array['Cadera caída', 'Recorrido parcial', 'Encoger los hombros']::text[], variants = array['Remo invertido', 'Remo en polea']::text[], precautions = array['Comprueba el anclaje de las correas antes de cada serie']::text[], safety_notes = array['Mantén la columna neutra durante todo el recorrido', 'Asegura el anclaje antes de colgarte', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 6, rep_range_max = 15, required_gear = null,
  primary_muscles = array['middle back', 'lats']::text[], secondary_muscles = array['shoulders', 'biceps']::text[], review_status = 'verificado'
where id = 'Suspended_Row';
delete from public.exercise_muscles where exercise_id = 'Suspended_Row';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'Suspended_Row', v.code, v.role, v.pos, 'curado'
from (values ('romboides', 'principal', 1::smallint), ('trapecio_medio', 'principal', 2::smallint), ('dorsal_ancho', 'principal', 3::smallint), ('deltoides_posterior', 'secundario', 1::smallint), ('biceps_braquial', 'secundario', 2::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'Suspended_Row');

update public.exercises set movement_pattern = 'extension_hombro', muscle_function = 'Extensión de hombro desde la elevación, tumbado en banco y con los codos flexionados: pectoral y dorsal.',
  common_errors = array['Bajar la mancuerna más de lo que el hombro tolera', 'Arquear la zona lumbar', 'Estirar los codos del todo']::text[], variants = array['Pullover en polea', 'Jalón con brazos rectos']::text[], precautions = array['No recomendado con dolor de hombro', 'Sujeta la mancuerna con las dos manos y carga ligera al empezar']::text[], safety_notes = array['Controla la bajada: sin rebotes ni impulso', 'Baja solo hasta donde el hombro no moleste', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 8, rep_range_max = 15, required_gear = null,
  primary_muscles = array['chest', 'lats']::text[], secondary_muscles = array['triceps', 'shoulders']::text[], review_status = 'verificado'
where id = 'Bent-Arm_Dumbbell_Pullover';
delete from public.exercise_muscles where exercise_id = 'Bent-Arm_Dumbbell_Pullover';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'Bent-Arm_Dumbbell_Pullover', v.code, v.role, v.pos, 'curado'
from (values ('pectoral_esternal', 'principal', 1::smallint), ('dorsal_ancho', 'principal', 2::smallint), ('triceps_cabeza_larga', 'secundario', 1::smallint), ('redondo_mayor', 'secundario', 2::smallint), ('deltoides_posterior', 'secundario', 3::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'Bent-Arm_Dumbbell_Pullover');

update public.exercises set movement_pattern = 'traccion_vertical', muscle_function = 'Tracción vertical alterna colgado de una cuerda: espalda, bíceps y mucho agarre.',
  common_errors = array['Soltar de golpe al bajar', 'Sin control del agarre', 'Subir sin dominar antes las dominadas']::text[], variants = array['Dominadas', 'Remo invertido', 'Suspensión con toalla']::text[], precautions = array['Exige dominadas con peso corporal y buen agarre', 'No recomendado con dolor de hombro, de codo o de muñeca', 'Baja siempre con control: las quemaduras por fricción son frecuentes']::text[], safety_notes = array['Baja con las manos y los pies, nunca dejándote caer', 'Pon una colchoneta bajo la cuerda', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 2, rep_range_max = 6, required_gear = null,
  primary_muscles = array['lats', 'biceps']::text[], secondary_muscles = array['forearms', 'middle back']::text[], review_status = 'verificado'
where id = 'Rope_Climb';
delete from public.exercise_muscles where exercise_id = 'Rope_Climb';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'Rope_Climb', v.code, v.role, v.pos, 'curado'
from (values ('dorsal_ancho', 'principal', 1::smallint), ('redondo_mayor', 'principal', 2::smallint), ('biceps_braquial', 'principal', 3::smallint), ('braquial', 'secundario', 1::smallint), ('flexores_antebrazo', 'secundario', 2::smallint), ('romboides', 'secundario', 3::smallint), ('trapecio_inferior', 'secundario', 4::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'Rope_Climb');

update public.exercises set movement_pattern = 'flexion_rodilla', muscle_function = 'Flexión de rodilla con extensión de cadera contra el peso corporal: la fase de bajada es muy exigente para los isquiotibiales.',
  common_errors = array['Doblar la cadera en vez de mantener el cuerpo recto', 'Soltarse en la bajada', 'Arquear la zona lumbar']::text[], variants = array['Curl femoral', 'Curl nórdico asistido', 'Puente de glúteo']::text[], precautions = array['Exige mucha fuerza excéntrica: empieza con ayuda de una banda o con el recorrido corto', 'No recomendado con dolor de rodilla o lumbar activo, ni con una lesión reciente de isquiotibiales']::text[], safety_notes = array['Mantén la columna neutra durante todo el recorrido', 'Baja lento y vuelve a subir con ayuda de las manos si hace falta', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 5, rep_range_max = 10, required_gear = null,
  primary_muscles = array['hamstrings', 'glutes']::text[], secondary_muscles = array['lower back', 'calves']::text[], review_status = 'verificado'
where id = 'Natural_Glute_Ham_Raise';
delete from public.exercise_muscles where exercise_id = 'Natural_Glute_Ham_Raise';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'Natural_Glute_Ham_Raise', v.code, v.role, v.pos, 'curado'
from (values ('isquiotibiales', 'principal', 1::smallint), ('gluteo_mayor', 'principal', 2::smallint), ('erectores_espinales', 'secundario', 1::smallint), ('gastrocnemio', 'secundario', 2::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'Natural_Glute_Ham_Raise');

update public.exercises set movement_pattern = 'dominante_cadera', muscle_function = 'Extensión explosiva de cadera que lanza la pesa rusa: el brazo solo guía, la potencia sale de la cadera.',
  common_errors = array['Levantar la pesa con el brazo', 'Redondear la espalda', 'Convertirlo en sentadilla', 'Hiperextender la zona lumbar arriba']::text[], variants = array['Swing con dos manos', 'Peso muerto rumano', 'Puente de glúteo']::text[], precautions = array['Aprende primero el movimiento de bisagra de cadera con carga ligera', 'No recomendado con dolor lumbar activo']::text[], safety_notes = array['Mantén la columna neutra durante todo el recorrido', 'Deja que la pesa se detenga sola delante del cuerpo, sin sujetarla con el hombro', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 10, rep_range_max = 20, required_gear = null,
  primary_muscles = array['glutes', 'hamstrings']::text[], secondary_muscles = array['lower back', 'shoulders', 'calves', 'forearms']::text[], review_status = 'verificado'
where id = 'One-Arm_Kettlebell_Swings';
delete from public.exercise_muscles where exercise_id = 'One-Arm_Kettlebell_Swings';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'One-Arm_Kettlebell_Swings', v.code, v.role, v.pos, 'curado'
from (values ('gluteo_mayor', 'principal', 1::smallint), ('isquiotibiales', 'principal', 2::smallint), ('erectores_espinales', 'secundario', 1::smallint), ('deltoides_anterior', 'secundario', 2::smallint), ('gastrocnemio', 'secundario', 3::smallint), ('flexores_antebrazo', 'secundario', 4::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'One-Arm_Kettlebell_Swings');

update public.exercises set movement_pattern = 'empuje_vertical', muscle_function = 'Empuje vertical con rotación del antebrazo durante el recorrido: más tiempo bajo tensión en el deltoides.',
  common_errors = array['Arquear la zona lumbar', 'Rotar con impulso', 'Recorrido parcial']::text[], variants = array['Press de hombro con mancuernas', 'Press militar con barra']::text[], precautions = array['No recomendado con dolor de hombro al elevar el brazo', 'Empieza con poco peso: la rotación suma exigencia al hombro']::text[], safety_notes = array['Aprieta glúteos y abdomen', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 6, rep_range_max = 12, required_gear = null,
  primary_muscles = array['shoulders']::text[], secondary_muscles = array['triceps', 'traps', 'chest']::text[], review_status = 'verificado'
where id = 'Arnold_Dumbbell_Press';
delete from public.exercise_muscles where exercise_id = 'Arnold_Dumbbell_Press';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'Arnold_Dumbbell_Press', v.code, v.role, v.pos, 'curado'
from (values ('deltoides_anterior', 'principal', 1::smallint), ('deltoides_lateral', 'principal', 2::smallint), ('triceps', 'secundario', 1::smallint), ('trapecio_superior', 'secundario', 2::smallint), ('pectoral_clavicular', 'secundario', 3::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'Arnold_Dumbbell_Press');

update public.exercises set movement_pattern = 'extension_codo', muscle_function = 'Extensión de codo con el hombro flexionado, de pie y con una mancuerna: cabeza larga alargada.',
  common_errors = array['Abrir los codos', 'Arquear la espalda', 'Dejar caer la mancuerna con descontrol']::text[], variants = array['Extensión en polea sobre la cabeza', 'Extensión en polea con cuerda']::text[], precautions = array['Con dolor de hombro al elevar el brazo, usa la extensión en polea con el brazo abajo', 'No recomendado con dolor de codo']::text[], safety_notes = array['Controla la bajada: sin rebotes ni impulso', 'Sujeta la mancuerna con las dos manos si pesa', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 8, rep_range_max = 15, required_gear = null,
  primary_muscles = array['triceps']::text[], secondary_muscles = '{}'::text[], review_status = 'verificado'
where id = 'Standing_Dumbbell_Triceps_Extension';
delete from public.exercise_muscles where exercise_id = 'Standing_Dumbbell_Triceps_Extension';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'Standing_Dumbbell_Triceps_Extension', v.code, v.role, v.pos, 'curado'
from (values ('triceps_cabeza_larga', 'principal', 1::smallint), ('triceps_cabeza_lateral', 'secundario', 1::smallint), ('triceps_cabeza_medial', 'secundario', 2::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'Standing_Dumbbell_Triceps_Extension');

update public.exercises set movement_pattern = 'core_estabilidad', muscle_function = 'Anti-extensión de columna: el abdomen evita que la zona lumbar se arquee mientras la barra rueda hacia delante.',
  common_errors = array['Arquear la zona lumbar', 'Ir más lejos de lo que el abdomen controla', 'Dejar caer la cadera']::text[], variants = array['Rueda abdominal', 'Plancha', 'Pallof press']::text[], precautions = array['Empieza con recorrido corto y apoyo en las rodillas', 'No recomendado con dolor lumbar, de hombro o abdominal activo']::text[], safety_notes = array['Mantén la columna neutra durante todo el recorrido', 'Vuelve antes de que la zona lumbar se arquee', 'Detén el ejercicio si aparece dolor articular (no confundir con fatiga muscular)']::text[],
  rep_range_min = 6, rep_range_max = 12, required_gear = null,
  primary_muscles = array['abdominals']::text[], secondary_muscles = array['lats', 'shoulders', 'lower back']::text[], review_status = 'verificado'
where id = 'Barbell_Ab_Rollout';
delete from public.exercise_muscles where exercise_id = 'Barbell_Ab_Rollout';
insert into public.exercise_muscles (exercise_id, muscle_code, role, position, source)
select 'Barbell_Ab_Rollout', v.code, v.role, v.pos, 'curado'
from (values ('recto_abdominal', 'principal', 1::smallint), ('transverso_abdominal', 'principal', 2::smallint), ('dorsal_ancho', 'secundario', 1::smallint), ('deltoides_anterior', 'secundario', 2::smallint), ('erectores_espinales', 'secundario', 3::smallint)) as v(code, role, pos)
where exists (select 1 from public.exercises where id = 'Barbell_Ab_Rollout');

-- Contraindicaciones manuales (conservadoras) por zona: se aplican con una lesión ACTIVA en esa zona, además de las
-- reglas generales por patrón, músculo y nombre.
insert into public.exercise_contraindications (exercise_id, body_area, severity, reason)
values
  ('Ring_Dips', 'hombro', 'evitar', 'Las anillas inestables cargan mucho el hombro.'),
  ('Ring_Dips', 'codo', 'evitar', 'Fondo profundo con carga en el codo.'),
  ('Ring_Dips', 'muneca', 'precaucion', 'La muñeca se carga en una posición inestable.'),
  ('Rope_Climb', 'hombro', 'evitar', 'Tracción vertical repetida con el cuerpo entero colgando.'),
  ('Rope_Climb', 'codo', 'evitar', 'Flexión de codo con todo el peso corporal.'),
  ('Rope_Climb', 'muneca', 'evitar', 'Agarre sostenido con el peso del cuerpo.'),
  ('Natural_Glute_Ham_Raise', 'rodilla', 'evitar', 'Fase excéntrica muy exigente para la rodilla y los isquiotibiales.'),
  ('Natural_Glute_Ham_Raise', 'espalda_baja', 'evitar', 'La zona lumbar trabaja en isométrico con el cuerpo extendido.'),
  ('Front_Barbell_Squat', 'rodilla', 'evitar', 'Sentadilla con carga axial y flexión profunda de rodilla.'),
  ('Front_Barbell_Squat', 'espalda_baja', 'evitar', 'Carga axial sobre la columna.'),
  ('Front_Barbell_Squat', 'muneca', 'evitar', 'La barra al frente exige mucha extensión de muñeca.'),
  ('Front_Barbell_Squat', 'hombro', 'precaucion', 'La posición de la barra al frente exige movilidad de hombro.'),
  ('Barbell_Ab_Rollout', 'espalda_baja', 'evitar', 'Anti-extensión con palanca larga: la zona lumbar se carga si se arquea.'),
  ('Barbell_Ab_Rollout', 'hombro', 'evitar', 'El hombro trabaja en flexión máxima con carga.'),
  ('Barbell_Ab_Rollout', 'abdomen', 'evitar', 'Presión abdominal alta.'),
  -- Curar NO relaja: estas zonas ya las bloqueaban los datos gruesos del dataset (músculos secundarios) antes de
  -- curar la ficha, y la ficha curada los pierde. Se reponen como contraindicación manual (comparación antes/después
  -- hecha con las mismas reglas de contraindications.ts).
  ('V-Bar_Pulldown', 'hombro', 'precaucion', 'El hombro trabaja en tracción vertical con carga.'),
  ('EZ-Bar_Skullcrusher', 'muneca', 'precaucion', 'El agarre de la barra Z carga la muñeca en extensión.'),
  ('Front_Barbell_Squat', 'tobillo', 'precaucion', 'La sentadilla profunda exige mucha dorsiflexión de tobillo.'),
  -- Los 3 ejercicios nuevos se igualan a sus equivalentes ya vigentes: el press de barra romana con el press militar
  -- de barra (muñeca, cuello y zona lumbar además de lo que ya bloquean sus músculos y su patrón); el remo con
  -- Bent_Over_Barbell_Row (hombro, codo, espalda alta y baja: ya lo bloquean sus datos) y la thruster de balón con
  -- Kettlebell_Thruster (hombro, codo, rodilla: ya lo bloquean sus datos, más lumbar y cadera por la sentadilla).
  ('DV_Football_Bar_Overhead_Press', 'muneca', 'precaucion', 'El empuje sobre la cabeza carga la muñeca.'),
  ('DV_Football_Bar_Overhead_Press', 'cuello', 'precaucion', 'La cabeza se adelanta bajo la barra y el cuello trabaja.'),
  ('DV_Football_Bar_Overhead_Press', 'espalda_baja', 'precaucion', 'De pie y con carga sobre la cabeza, la zona lumbar se arquea con facilidad.')
on conflict (exercise_id, body_area) do nothing;

-- Embarazo y posparto: colgarse con carga, balísticos/balanceos, trepar cuerda y lanzamientos (auditoría M-3). Se suman a las
-- reglas de la 020 (public.safety_rules) y las aplica _exercise_restrictions_for sin cambiarla. Sección GENERADA desde
-- src/app/core/safety/contraindications.ts por scripts/build-safety-sql.mjs (no editar a mano).
-- BEGIN GENERATED safety_rules 031 (scripts/build-safety-sql.mjs; no editar a mano)
insert into public.safety_rules (rule, area, kind, value) values
  ('embarazo', '', 'nombre_regex', 'rope climb|weighted (pull|chin)|ring dips?|glute.?ham raise|kettlebell swing|wall ball|thruster'),
  ('posparto', '', 'nombre_regex', 'rope climb|kettlebell swing|wall ball|thruster')
on conflict do nothing;
-- END GENERATED safety_rules 031

-- ---------- 2. 1RM manual ----------
create table if not exists public.exercise_one_rm (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exercise_id text not null references public.exercises(id) on delete cascade,
  -- kg en pasos de 0,25 (la menor placa habitual): el cliente redondea y la base lo exige.
  kg          numeric(6,2) not null check (kg >= 1 and kg <= 1000 and kg * 4 = trunc(kg * 4)),
  measured_on date not null default current_date
              check (measured_on >= date '2000-01-01' and measured_on <= current_date + 1),
  created_at  timestamptz not null default now()
);
create index if not exists exercise_one_rm_lookup_idx
  on public.exercise_one_rm (user_id, exercise_id, measured_on desc, created_at desc);

alter table public.exercise_one_rm enable row level security;
revoke all on table public.exercise_one_rm from public, anon, authenticated;
grant select, insert, delete on table public.exercise_one_rm to authenticated;
drop policy if exists "propio" on public.exercise_one_rm;
create policy "propio" on public.exercise_one_rm
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    -- El ejercicio debe ser visible para quien lo registra (RLS del catálogo y de los ejercicios propios).
    and exists (select 1 from public.exercises e where e.id = exercise_id)
  );

drop trigger if exists quota_exercise_one_rm on public.exercise_one_rm;
create trigger quota_exercise_one_rm before insert on public.exercise_one_rm
  for each row execute function public.enforce_row_quota('user_id', '2000', 'marcas de 1RM');

-- ---------- 3. Esfuerzo, movilidad y tiempo disponible ----------
alter table public.health_profiles add column if not exists effort_scale text not null default 'rir';
alter table public.routines add column if not exists require_effort boolean not null default false;
alter table public.workout_logs add column if not exists mobility_status text;
alter table public.workout_logs add column if not exists available_minutes smallint;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'health_profiles_effort_scale_check'
                 and conrelid = 'public.health_profiles'::regclass) then
    alter table public.health_profiles
      add constraint health_profiles_effort_scale_check check (effort_scale in ('rir', 'rpe'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'workout_logs_mobility_status_check'
                 and conrelid = 'public.workout_logs'::regclass) then
    alter table public.workout_logs
      add constraint workout_logs_mobility_status_check check (mobility_status is null or mobility_status in ('hecha', 'omitida'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'workout_logs_available_minutes_check'
                 and conrelid = 'public.workout_logs'::regclass) then
    alter table public.workout_logs
      add constraint workout_logs_available_minutes_check check (available_minutes is null or available_minutes between 10 and 240);
  end if;
end;
$$;

-- save_routine / update_routine: igual que antes más require_effort.
create or replace function public.save_routine(p_routine jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_routine_id uuid;
  v_day jsonb;
  v_day_id uuid;
  v_ex jsonb;
  v_pos int;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if jsonb_typeof(p_routine -> 'days') <> 'array'
     or jsonb_array_length(p_routine -> 'days') not between 1 and 7 then
    raise exception 'La rutina debe tener entre 1 y 7 días' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_routine -> 'days') d
    where jsonb_typeof(d -> 'exercises') <> 'array' or jsonb_array_length(d -> 'exercises') > 15
  ) then
    raise exception 'Cada día puede tener como máximo 15 ejercicios' using errcode = '22023';
  end if;

  -- Primero se desactiva la rutina actual (índice único: una activa por usuario).
  update public.routines set is_active = false where user_id = auth.uid() and is_active;

  insert into public.routines (name, goal, days_per_week, place, notes, is_active, require_effort)
  values (
    left(p_routine ->> 'name', 120),
    p_routine ->> 'goal',
    (p_routine ->> 'days_per_week')::smallint,
    p_routine ->> 'place',
    left(p_routine ->> 'notes', 4000),
    true,
    coalesce((p_routine ->> 'require_effort')::boolean, false)
  )
  returning id into v_routine_id;

  for v_day in select value from jsonb_array_elements(p_routine -> 'days') loop
    insert into public.routine_days (routine_id, day_index, name, estimated_minutes, objective)
    values (
      v_routine_id,
      (v_day ->> 'day_index')::smallint,
      left(v_day ->> 'name', 120),
      nullif(v_day ->> 'estimated_minutes', '')::smallint,
      nullif(left(v_day ->> 'objective', 300), '')
    )
    returning id into v_day_id;

    v_pos := 0;
    for v_ex in select value from jsonb_array_elements(v_day -> 'exercises') loop
      v_pos := v_pos + 1;
      perform public.insert_routine_exercise(v_day_id, v_pos, v_ex);
    end loop;
  end loop;

  return v_routine_id;
end;
$$;

create or replace function public.update_routine(p_routine_id uuid, p_routine jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_day jsonb;
  v_day_id uuid;
  v_ex jsonb;
  v_pos int;
  v_ids uuid[];
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  perform 1 from public.routines where id = p_routine_id and user_id = auth.uid() for update;
  if not found then
    raise exception 'Rutina no encontrada' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_routine) is distinct from 'object' or jsonb_typeof(p_routine -> 'days') is distinct from 'array'
     or jsonb_array_length(p_routine -> 'days') not between 1 and 7 then
    raise exception 'La rutina debe tener entre 1 y 7 días' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_routine -> 'days') d
    where jsonb_typeof(d) is distinct from 'object' or jsonb_typeof(d -> 'exercises') is distinct from 'array'
       or jsonb_array_length(d -> 'exercises') > 15
  ) then
    raise exception 'Cada día puede tener como máximo 15 ejercicios' using errcode = '22023';
  end if;
  if (select count(distinct (d ->> 'day_index')::smallint) from jsonb_array_elements(p_routine -> 'days') d)
     <> jsonb_array_length(p_routine -> 'days') then
    raise exception 'Cada día necesita un número distinto' using errcode = '22023';
  end if;
  v_name := btrim(coalesce(p_routine ->> 'name', ''));
  if v_name = '' then
    raise exception 'La rutina necesita un nombre' using errcode = '22023';
  end if;

  select coalesce(array_agg((d ->> 'id')::uuid), '{}'::uuid[]) into v_ids
  from jsonb_array_elements(p_routine -> 'days') d
  where nullif(d ->> 'id', '') is not null;
  if cardinality(v_ids) <> (select count(distinct x) from unnest(v_ids) x) then
    raise exception 'Un día está repetido' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_ids) x
             where not exists (select 1 from public.routine_days rd where rd.id = x and rd.routine_id = p_routine_id)) then
    raise exception 'Día no encontrado' using errcode = 'P0002';
  end if;

  update public.routines set
    name = left(v_name, 120),
    goal = left(coalesce(p_routine ->> 'goal', goal), 120),
    days_per_week = coalesce((p_routine ->> 'days_per_week')::smallint, jsonb_array_length(p_routine -> 'days')::smallint),
    place = left(coalesce(p_routine ->> 'place', place), 120),
    notes = nullif(left(p_routine ->> 'notes', 4000), ''),
    require_effort = coalesce((p_routine ->> 'require_effort')::boolean, require_effort)
  where id = p_routine_id;

  -- Solo se borran los días que ya no vienen (sus entrenamientos quedan con routine_day_id nulo).
  delete from public.routine_days where routine_id = p_routine_id and not (id = any (v_ids));

  set constraints public.routine_days_routine_id_day_index_key deferred;
  for v_day in select value from jsonb_array_elements(p_routine -> 'days') loop
    if nullif(v_day ->> 'id', '') is not null then
      v_day_id := (v_day ->> 'id')::uuid;
      update public.routine_days set
        day_index = (v_day ->> 'day_index')::smallint,
        name = left(v_day ->> 'name', 120),
        estimated_minutes = nullif(v_day ->> 'estimated_minutes', '')::smallint,
        objective = nullif(left(v_day ->> 'objective', 300), '')
      where id = v_day_id and routine_id = p_routine_id;
      delete from public.routine_exercises where day_id = v_day_id;
    else
      insert into public.routine_days (routine_id, day_index, name, estimated_minutes, objective)
      values (
        p_routine_id,
        (v_day ->> 'day_index')::smallint,
        left(v_day ->> 'name', 120),
        nullif(v_day ->> 'estimated_minutes', '')::smallint,
        nullif(left(v_day ->> 'objective', 300), '')
      )
      returning id into v_day_id;
    end if;

    v_pos := 0;
    for v_ex in select value from jsonb_array_elements(v_day -> 'exercises') loop
      v_pos := v_pos + 1;
      perform public.insert_routine_exercise(v_day_id, v_pos, v_ex);
    end loop;
  end loop;
  set constraints public.routine_days_routine_id_day_index_key immediate;
end;
$$;

-- log_workout: igual que en la 025 más mobility_status y available_minutes.
create or replace function public.log_workout(p_workout jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  v_set jsonb;
  v_rating jsonb;
  v_client uuid := nullif(p_workout ->> 'client_id', '')::uuid;
  v_started timestamptz := (p_workout ->> 'started_at')::timestamptz;
  v_finished timestamptz := coalesce((p_workout ->> 'finished_at')::timestamptz, now());
  v_unit text;
  v_kind text;
  v_value numeric;
  v_kg numeric;
  v_rir smallint;
  v_rpe numeric;
  v_set_kind text;
  v_shortfall text;
  v_discomfort smallint;
  v_mobility text := nullif(p_workout ->> 'mobility_status', '');
  v_minutes smallint;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if v_started is null or v_started > v_finished or v_finished - v_started > interval '12 hours' then
    raise exception 'Fechas no válidas' using errcode = '22023';
  end if;
  if v_started > now() + interval '1 day' then
    raise exception 'La fecha del entrenamiento está en el futuro' using errcode = '22023';
  end if;
  -- Entrenamientos de más de 180 días no se registran desde la app (suelen ser un reloj mal puesto o datos
  -- corruptos). La importación de respaldos (import_my_workouts) activa la bandera local de transacción
  -- 'dinovance.importing' y queda exenta; un cliente no puede fijarla.
  if v_started < now() - interval '180 days'
     and coalesce(current_setting('dinovance.importing', true), '') <> 'on' then
    raise exception 'El entrenamiento es de hace más de 180 días: usa la importación de respaldos'
      using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_workout -> 'sets', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_workout -> 'sets', '[]'::jsonb)) > 300
     or jsonb_array_length(coalesce(p_workout -> 'ratings', '[]'::jsonb)) > 50 then
    raise exception 'Datos no válidos' using errcode = '22023';
  end if;

  -- discomfort_score (0-10): se valida antes de escribir nada.
  v_discomfort := nullif(p_workout ->> 'discomfort_score', '')::smallint;
  if v_discomfort is not null and v_discomfort not between 0 and 10 then
    raise exception 'Molestia no válida (0-10)' using errcode = '22023';
  end if;
  -- Movilidad previa y tiempo disponible (031): se validan antes de escribir nada.
  if v_mobility is not null and v_mobility not in ('hecha', 'omitida') then
    raise exception 'Estado de movilidad no válido' using errcode = '22023';
  end if;
  v_minutes := nullif(p_workout ->> 'available_minutes', '')::smallint;
  if v_minutes is not null and v_minutes not between 10 and 240 then
    raise exception 'Tiempo disponible no válido (10-240 min)' using errcode = '22023';
  end if;

  -- Idempotencia: si este entrenamiento ya se guardó, se devuelve el mismo id sin duplicar nada.
  if v_client is not null then
    select id into v_id from public.workout_logs where user_id = auth.uid() and client_id = v_client;
    if v_id is not null then
      return v_id;
    end if;
  end if;

  insert into public.workout_logs (
    routine_day_id, started_at, finished_at, session_rpe, guide_rating, notes, paused_s,
    ended_early, end_reasons, end_note, exercises_planned, exercises_done, skipped_exercises,
    client_id, readiness, fatigue, discomfort_areas, discomfort_note, source, discomfort_score,
    mobility_status, available_minutes
  )
  values (
    nullif(p_workout ->> 'routine_day_id', '')::uuid,
    v_started,
    v_finished,
    nullif(p_workout ->> 'session_rpe', '')::smallint,
    nullif(p_workout ->> 'guide_rating', '')::smallint,
    nullif(left(p_workout ->> 'notes', 500), ''),
    least(43200, greatest(0, coalesce(nullif(p_workout ->> 'paused_s', '')::int, 0))),
    coalesce((p_workout ->> 'ended_early')::boolean, false),
    coalesce(array(select jsonb_array_elements_text(p_workout -> 'end_reasons')), '{}'),
    nullif(left(p_workout ->> 'end_note', 300), ''),
    nullif(p_workout ->> 'exercises_planned', '')::smallint,
    nullif(p_workout ->> 'exercises_done', '')::smallint,
    coalesce(array(select jsonb_array_elements_text(p_workout -> 'skipped_exercises')), '{}'),
    v_client,
    nullif(p_workout ->> 'readiness', '')::smallint,
    nullif(p_workout ->> 'fatigue', '')::smallint,
    coalesce(array(select jsonb_array_elements_text(p_workout -> 'discomfort_areas')), '{}'),
    nullif(left(p_workout ->> 'discomfort_note', 300), ''),
    case when p_workout ->> 'source' = 'importado' then 'importado' else 'app' end,
    v_discomfort,
    v_mobility,
    v_minutes
  )
  -- Colisión: otro envío del MISMO entrenamiento ganó la carrera después de la comprobación previa.
  -- No se inserta nada y se devuelve el id del que ya está guardado (sin error 23505).
  on conflict (user_id, client_id) where client_id is not null do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id from public.workout_logs where user_id = auth.uid() and client_id = v_client;
    if v_id is null then
      raise exception 'No se pudo registrar el entrenamiento' using errcode = '40001';
    end if;
    return v_id;
  end if;

  for v_set in select value from jsonb_array_elements(coalesce(p_workout -> 'sets', '[]'::jsonb)) loop
    v_unit := coalesce(nullif(v_set ->> 'load_unit', ''), 'kg');
    v_kind := coalesce(nullif(v_set ->> 'load_kind', ''), 'total');
    -- Compatibilidad: las versiones anteriores de la app solo envían weight_kg.
    v_value := coalesce(nullif(v_set ->> 'load_value', '')::numeric, nullif(v_set ->> 'weight_kg', '')::numeric);
    if v_unit not in ('kg', 'lb', 'nivel', 'placas', 'otro') then
      raise exception 'Unidad de carga no válida: %', v_unit using errcode = '22023';
    end if;
    if v_kind not in ('total', 'por_lado', 'corporal', 'lastre', 'asistido') then
      raise exception 'Tipo de carga no válido: %', v_kind using errcode = '22023';
    end if;
    v_set_kind := coalesce(nullif(v_set ->> 'set_kind', ''), 'efectiva');
    v_shortfall := nullif(v_set ->> 'shortfall_reason', '');
    if v_set_kind not in ('aproximacion', 'efectiva', 'top', 'backoff', 'drop') then
      raise exception 'Tipo de serie no válido: %', v_set_kind using errcode = '22023';
    end if;
    if v_shortfall is not null and v_shortfall not in ('fuerza', 'fatiga', 'tecnica', 'dolor', 'descanso', 'tiempo') then
      raise exception 'Motivo de serie incompleta no válido: %', v_shortfall using errcode = '22023';
    end if;
    -- Solo kg y lb tienen equivalencia en kilos. Un nivel o una placa NO se convierte.
    v_kg := case v_unit when 'kg' then v_value when 'lb' then round(v_value * 0.45359237, 2) else null end;
    v_rir := nullif(v_set ->> 'rir', '')::smallint;
    -- Escala RPE basada en RIR (Zourdos et al., 2016): RPE = 10 - RIR. Si la persona dio RPE, se respeta.
    v_rpe := coalesce(nullif(v_set ->> 'rpe', '')::numeric, case when v_rir is null then null else greatest(1, 10 - v_rir) end);

    insert into public.set_logs
      (workout_id, exercise_id, set_number, reps, weight_kg, rir, rpe, duration_s, rest_s,
       load_value, load_unit, unit_label, load_kind, bodyweight_kg, note, set_kind, shortfall_reason)
    values (
      v_id,
      v_set ->> 'exercise_id',
      (v_set ->> 'set_number')::smallint,
      nullif(v_set ->> 'reps', '')::smallint,
      v_kg,
      v_rir,
      v_rpe,
      least(3600, greatest(0, nullif(v_set ->> 'duration_s', '')::int))::smallint,
      least(3600, greatest(0, nullif(v_set ->> 'rest_s', '')::int))::smallint,
      v_value,
      v_unit,
      nullif(left(v_set ->> 'unit_label', 20), ''),
      v_kind,
      nullif(v_set ->> 'bodyweight_kg', '')::numeric,
      nullif(left(v_set ->> 'note', 200), ''),
      v_set_kind,
      v_shortfall
    );
  end loop;

  for v_rating in select value from jsonb_array_elements(coalesce(p_workout -> 'ratings', '[]'::jsonb)) loop
    insert into public.exercise_ratings (workout_id, exercise_id, rating)
    values (v_id, v_rating ->> 'exercise_id', (v_rating ->> 'rating')::smallint)
    on conflict (workout_id, exercise_id) do update set rating = excluded.rating;
  end loop;

  -- Tonelaje: solo series con equivalencia real en kilos (kg o lb). Las de nivel/placa no suman.
  update public.workout_logs w set
    tonnage_kg = coalesce((select sum(s.reps * s.weight_kg) from public.set_logs s where s.workout_id = v_id), 0),
    effective_sets = (select count(*) from public.set_logs s where s.workout_id = v_id and s.rir <= 3
                      and s.set_kind in ('efectiva', 'top', 'backoff')),
    inol = least(20, greatest(0, nullif(p_workout ->> 'inol', '')::numeric))
  where w.id = v_id;

  return v_id;
end;
$$;

-- Compartir con la pareja: la oferta y la copia conservan require_effort.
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
  v_effort boolean;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select r.name, r.goal, r.days_per_week, r.place, r.require_effort into v_name, v_goal, v_days, v_place, v_effort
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
    'goal', v_goal, 'days_per_week', v_days, 'place', v_place, 'require_effort', v_effort,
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

  insert into public.routines (user_id, name, goal, days_per_week, is_active, place, notes, shared_from, shared_by_name, require_effort)
  values (v_me, left(v_o.routine_name || ' (compartida)', 120), v_o.payload ->> 'goal',
          (v_o.payload ->> 'days_per_week')::smallint, false, v_o.payload ->> 'place',
          'Rutina compartida. Las cargas son tuyas: salen de tu propio historial.', v_o.from_user,
          coalesce(v_name, 'tu pareja'), coalesce((v_o.payload ->> 'require_effort')::boolean, false))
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

-- ---------- 5. Biblioteca de rutinas ----------
-- Auditoría de ALTAS (INSERT): audit_row (019/028) solo sirve para UPDATE y DELETE. audit_log admite también 'INSERT'
-- (se ensancha el CHECK: la app anterior solo escribe UPDATE/DELETE y no cambia). audit_insert guarda lo mínimo y
-- NUNCA el contenido de salud: las columnas listadas en el 3.er argumento se omiten (nota, payload, descripción,
-- instantánea). Tope como el de la 028: pasadas 1.000 altas auditadas por persona y 24 h solo queda una marca por día.
alter table public.audit_log drop constraint if exists audit_log_action_check;
alter table public.audit_log add constraint audit_log_action_check check (action in ('UPDATE', 'DELETE', 'INSERT'));

create or replace function public.audit_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new jsonb := to_jsonb(new);
  v_owner uuid := (to_jsonb(new) ->> tg_argv[0])::uuid;
  v_skip text[] := case when tg_nargs > 2 then string_to_array(tg_argv[2], ',') else '{}'::text[] end;
  v_n integer;
begin
  if v_owner is null or not exists (select 1 from auth.users u where u.id = v_owner) then
    return new;
  end if;
  select count(*) into v_n from (
    select 1 from public.audit_log a
    where a.owner_id = v_owner and a.changed_at > now() - interval '1 day' and a.action = 'INSERT'
      and a.table_name <> '_audit_cap_insert'
    limit 1000
  ) q;
  if v_n >= 1000 then
    if not exists (select 1 from public.audit_log a
                   where a.owner_id = v_owner and a.table_name = '_audit_cap_insert'
                     and a.changed_at > now() - interval '1 day') then
      insert into public.audit_log (owner_id, changed_by, table_name, row_id, action, old_data, new_data)
      values (v_owner, auth.uid(), '_audit_cap_insert', '-', 'INSERT',
              jsonb_build_object('capped', true, 'cap', 1000, 'first_table', tg_table_name), null);
    end if;
    return new;
  end if;
  insert into public.audit_log (owner_id, changed_by, table_name, row_id, action, old_data, new_data)
  values (v_owner, auth.uid(), tg_table_name, v_new ->> tg_argv[1], 'INSERT', '{}'::jsonb,
          (v_new - v_skip) || jsonb_build_object('redacted_columns', to_jsonb(v_skip)));
  return new;
end;
$$;
revoke all on function public.audit_insert() from public, anon, authenticated;

-- Rango de 5 en 5 como texto ("30-34") para no publicar el dato exacto de edad, peso o estatura.
create or replace function public._band(p_value numeric, p_step integer default 5)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_value is null or p_step < 1 then null
              else (floor(p_value / p_step) * p_step)::bigint::text || '-'
                   || (floor(p_value / p_step) * p_step + p_step - 1)::bigint::text end
$$;
revoke all on function public._band(numeric, integer) from public, anon, authenticated;

create table if not exists public.routine_publications (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null references auth.users(id) on delete cascade,
  -- Rutina de origen: solo sirve para que volver a publicar actualice la misma publicación. Nunca se expone.
  routine_id       uuid references public.routines(id) on delete set null,
  alias            text not null default 'Anónimo' check (char_length(alias) between 1 and 40),
  name             text not null check (char_length(name) between 1 and 120),
  description      text not null default '' check (char_length(description) <= 500),
  -- Estructura de la rutina SIN cargas ni ids de rutina o de día (mismo formato que routine_share_offers.payload).
  payload          jsonb not null check (jsonb_typeof(payload) = 'object'),
  -- Datos del creador que ELIGIÓ mostrar (lista blanca en publish_routine). Nunca nombre, correo ni ids.
  creator_snapshot jsonb not null default '{}'::jsonb check (jsonb_typeof(creator_snapshot) = 'object'),
  require_effort   boolean not null default false,
  published_at     timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index if not exists routine_publications_owner_routine_key
  on public.routine_publications (owner_id, routine_id) where routine_id is not null;
create index if not exists routine_publications_recent_idx on public.routine_publications (updated_at desc);

alter table public.routine_publications enable row level security;
-- authenticated solo LEE (SELECT) y la política limita la lectura a las filas PROPIAS: así export_my_data (SECURITY
-- INVOKER) exporta las publicaciones de quien llama y nadie ve el owner_id de otra persona. Escribir y leer las de
-- todas las cuentas pasa por las funciones de abajo (SECURITY DEFINER), que nunca devuelven owner_id ni routine_id.
revoke all on table public.routine_publications from public, anon, authenticated;
grant select on table public.routine_publications to authenticated;
drop policy if exists "propia_lectura" on public.routine_publications;
create policy "propia_lectura" on public.routine_publications
  for select to authenticated using (owner_id = (select auth.uid()));

drop trigger if exists quota_routine_publications on public.routine_publications;
create trigger quota_routine_publications before insert on public.routine_publications
  for each row execute function public.enforce_row_quota('owner_id', '20', 'rutinas publicadas');
drop trigger if exists audit_insert_routine_publications on public.routine_publications;
create trigger audit_insert_routine_publications after insert on public.routine_publications
  for each row execute function public.audit_insert('owner_id', 'id', 'description,payload,creator_snapshot');

-- Estructura de una rutina sin cargas ni ids de rutina/día (la misma que arma share_routine_with_partner).
-- Interna: no ejecutable por authenticated.
create or replace function public._routine_structure(p_routine_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'goal', r.goal, 'days_per_week', r.days_per_week, 'place', r.place, 'require_effort', r.require_effort,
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
      from public.routine_days d where d.routine_id = r.id), '[]'::jsonb))
  from public.routines r where r.id = p_routine_id
$$;
revoke all on function public._routine_structure(uuid) from public, anon, authenticated;

-- Publica (o actualiza) una rutina propia. p_fields: campos del creador que se muestran (lista blanca):
-- edad (en RANGOS de 5 años, "30-34"; no la fecha de nacimiento), sexo, peso (clave peso_kg, rango de 5 kg "80-84"),
-- estatura (estatura_cm, rango de 5 cm), nivel, objetivo, dias, lesiones (zona, tipo y estado, sin notas), condiciones
-- ({medica, afectadas[zona, estado]}, sin notas) y embarazo. Cualquier otro valor: 22023.
-- Exige haber aceptado el consentimiento de datos de salud (health_profiles.consent_health_data): si no, DG012.
-- p_alias: nombre público ("Creada por"); vacío = 'Anónimo'. Nunca se guarda el nombre real, el correo ni ids. No admite
-- caracteres Unicode de formato (invisibles, de dirección) ni nombres que se hagan pasar por la app (dinovance, oficial,
-- admin, soporte): 22023.
-- SECURITY DEFINER porque la tabla no concede privilegios; todo se acota a auth.uid() y a rutinas propias.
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

-- Quita una publicación propia. Una ajena responde igual que una inexistente.
create or replace function public.unpublish_routine(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  delete from public.routine_publications where id = p_id and owner_id = auth.uid();
  if not found then
    raise exception 'Publicación no encontrada' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.unpublish_routine(uuid) from public, anon;
grant execute on function public.unpublish_routine(uuid) to authenticated;

-- Lista las publicaciones de TODAS las cuentas (más recientes primero), paginadas: p_limit 1-100 (50 por defecto) y
-- p_offset >= 0; fuera de rango: 22023. Nunca devuelve owner_id ni routine_id; "mine" marca las propias.
create or replace function public.list_routine_publications(p_limit integer default 50, p_offset integer default 0)
returns table (
  id uuid, name text, description text, alias text, payload jsonb, creator_snapshot jsonb,
  require_effort boolean, published_at timestamptz, mine boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 or p_offset is null or p_offset < 0 then
    raise exception 'La página pedida no es válida (1 a 100 filas, desde 0)' using errcode = '22023';
  end if;
  return query
    select p.id, p.name, p.description, p.alias, p.payload, p.creator_snapshot, p.require_effort,
           p.published_at, p.owner_id = auth.uid()
    from public.routine_publications p
    order by p.updated_at desc, p.id
    limit p_limit offset p_offset;
end;
$$;
revoke all on function public.list_routine_publications(integer, integer) from public, anon;
grant execute on function public.list_routine_publications(integer, integer) to authenticated;

-- Copia una publicación como rutina NUEVA de quien llama (no la activa). Copia solo los ejercicios que NO están
-- bloqueados para esa persona (mismo núcleo de seguridad que accept_routine_share: lesiones, embarazo, condición).
-- Devuelve {routine_id, omitted: [exercise_id], omitted_codes: [{exercise_id, code}]}.
create or replace function public.copy_published_routine(p_publication_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_p public.routine_publications%rowtype;
  v_new uuid;
  v_day jsonb;
  v_new_day uuid;
  v_ex jsonb;
  v_code text;
  v_omitted text[] := '{}';
  v_codes jsonb := '[]'::jsonb;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select * into v_p from public.routine_publications where id = p_publication_id;
  if not found then
    raise exception 'Publicación no encontrada' using errcode = 'P0002';
  end if;
  if (select count(*) from public.routines where user_id = v_me) >= 50 then
    raise exception 'Ya tienes demasiadas rutinas guardadas' using errcode = '22023';
  end if;

  insert into public.routines (user_id, name, goal, days_per_week, is_active, place, notes, require_effort)
  values (v_me, left(v_p.name, 120), v_p.payload ->> 'goal', (v_p.payload ->> 'days_per_week')::smallint, false,
          v_p.payload ->> 'place', 'Rutina de la biblioteca. Las cargas son tuyas: salen de tu propio historial.',
          v_p.require_effort)
  returning id into v_new;

  for v_day in select d from jsonb_array_elements(v_p.payload -> 'days') d loop
    insert into public.routine_days (routine_id, day_index, name, estimated_minutes, objective)
    values (v_new, (v_day ->> 'day_index')::smallint, v_day ->> 'name',
            nullif(v_day ->> 'estimated_minutes', '')::smallint, v_day ->> 'objective')
    returning id into v_new_day;

    for v_ex in select e from jsonb_array_elements(v_day -> 'exercises') e loop
      v_code := null;
      select b.code into v_code
      from public._exercise_restrictions_for(v_me, v_ex ->> 'exercise_id') b
      order by b.code limit 1;
      if v_code is not null then
        if not ((v_ex ->> 'exercise_id') = any (v_omitted)) then
          v_omitted := v_omitted || (v_ex ->> 'exercise_id');
        end if;
        v_codes := v_codes || jsonb_build_object('exercise_id', v_ex ->> 'exercise_id', 'code', v_code);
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
  return jsonb_build_object('routine_id', v_new, 'omitted', to_jsonb(v_omitted), 'omitted_codes', v_codes);
end;
$$;
revoke all on function public.copy_published_routine(uuid) from public, anon;
grant execute on function public.copy_published_routine(uuid) to authenticated;

-- ---------- 5b. Autorización de un profesional para un ejercicio ----------
-- La persona puede tener el visto bueno de su entrenador o kinesiólogo para un ejercicio que su salud (lesión, condición,
-- embarazo) hace bloquear. Con una autorización ACTIVA, el creador manual y la base lo aceptan para ESA persona. El
-- generador automático no cambia: sigue sin proponer ejercicios bloqueados. Solo se escribe por las funciones de abajo.
create table if not exists public.exercise_clearances (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exercise_id text not null references public.exercises(id) on delete cascade,
  reason      text not null default 'profesional' check (reason in ('profesional')),
  note        text check (note is null or char_length(note) <= 200),
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz
);
create unique index if not exists exercise_clearances_active_key
  on public.exercise_clearances (user_id, exercise_id) where revoked_at is null;

alter table public.exercise_clearances enable row level security;
revoke all on table public.exercise_clearances from public, anon, authenticated;
grant select on table public.exercise_clearances to authenticated;
drop policy if exists "propio_lectura" on public.exercise_clearances;
create policy "propio_lectura" on public.exercise_clearances
  for select to authenticated using (user_id = (select auth.uid()));

drop trigger if exists quota_exercise_clearances on public.exercise_clearances;
create trigger quota_exercise_clearances before insert on public.exercise_clearances
  for each row execute function public.enforce_row_quota('user_id', '300', 'autorizaciones de ejercicios');
-- Alta (INSERT, audit_insert), revocar (UPDATE) y borrar quedan en audit_log como el resto de los datos de salud.
drop trigger if exists audit_exercise_clearances on public.exercise_clearances;
create trigger audit_exercise_clearances after update or delete on public.exercise_clearances
  for each row execute function public.audit_row('user_id', 'id');
-- Alta de una autorización (sin la nota, que puede contener datos de salud).
drop trigger if exists audit_insert_exercise_clearances on public.exercise_clearances;
create trigger audit_insert_exercise_clearances after insert on public.exercise_clearances
  for each row execute function public.audit_insert('user_id', 'id', 'note');

-- Declara (o actualiza la nota de) una autorización. Idempotente: si ya hay una activa, solo cambia la nota; si hubo una
-- revocada, se reactiva. El ejercicio debe ser visible para quien llama (catálogo, propio o de su pareja).
create or replace function public.grant_exercise_clearance(p_exercise_id text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_id uuid;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if v_note is not null and (char_length(v_note) > 200 or v_note ~ '[[:cntrl:]]'
                              or v_note ~ '[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]') then
    raise exception 'La nota admite hasta 200 caracteres' using errcode = '22023';
  end if;
  if not exists (select 1 from public.exercises e
                 where e.id = p_exercise_id
                   and (e.owner_id is null or e.owner_id = v_me
                        or (e.visibility = 'pareja' and public._are_partners(v_me, e.owner_id)))) then
    raise exception 'Ejercicio no encontrado' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('clearance:' || v_me::text, 0));
  update public.exercise_clearances set note = v_note
   where user_id = v_me and exercise_id = p_exercise_id and revoked_at is null;
  if found then
    return;
  end if;
  select id into v_id from public.exercise_clearances
   where user_id = v_me and exercise_id = p_exercise_id order by created_at desc limit 1;
  if v_id is not null then
    update public.exercise_clearances set revoked_at = null, note = v_note, created_at = now() where id = v_id;
  else
    insert into public.exercise_clearances (user_id, exercise_id, note) values (v_me, p_exercise_id, v_note);
  end if;
end;
$$;
revoke all on function public.grant_exercise_clearance(text, text) from public, anon;
grant execute on function public.grant_exercise_clearance(text, text) to authenticated;

-- Revoca la autorización activa. Idempotente: sin autorización activa no hace nada.
create or replace function public.revoke_exercise_clearance(p_exercise_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  update public.exercise_clearances set revoked_at = now()
   where user_id = auth.uid() and exercise_id = p_exercise_id and revoked_at is null;
end;
$$;
revoke all on function public.revoke_exercise_clearance(text) from public, anon;
grant execute on function public.revoke_exercise_clearance(text) to authenticated;

-- Núcleo de seguridad por persona: igual que en la 024 más la autorización activa de la propia persona.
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

  -- Autorización de un profesional (031): si la persona declaró que puede hacer este ejercicio pese a su salud, no hay
  -- restricciones. Es SOLO de quien se evalúa (p_user): una rutina compartida o copiada se evalúa con las de quien la recibe.
  if exists (select 1 from public.exercise_clearances c
             where c.user_id = v_uid and c.exercise_id = p_exercise_id and c.revoked_at is null) then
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

-- ---------- 6. Exportación: incluye el 1RM manual y las publicaciones propias ----------
-- Igual que en la 030 más 'exercise_one_rm' y 'routine_publications'. La importación (import_my_workouts) solo lee
-- entrenamientos: ignora estas claves a propósito.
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
  return jsonb_strip_nulls(jsonb_build_object(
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
    'own_exercises', coalesce((select jsonb_agg(to_jsonb(x) - 'owner_id' order by x.created_at, x.id) from public.exercises x where x.owner_id = v_me), '[]'::jsonb),
    'own_gear', coalesce((select jsonb_agg(to_jsonb(g) - 'user_id' order by g.created_at, g.id) from public.own_gear g where g.user_id = v_me), '[]'::jsonb),
    'exercise_one_rm', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.measured_on, x.created_at, x.id) from public.exercise_one_rm x where x.user_id = v_me), '[]'::jsonb),
    'routine_publications', coalesce((select jsonb_agg(to_jsonb(x) - 'owner_id' order by x.published_at, x.id) from public.routine_publications x where x.owner_id = v_me), '[]'::jsonb),
    'exercise_clearances', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.created_at, x.id) from public.exercise_clearances x where x.user_id = v_me), '[]'::jsonb)
  ));
end;
$$;

notify pgrst, 'reload schema';
