-- Reversa de 027. Quita solo la fila DV_Safety_Bar_Squat; sus músculos (exercise_muscles) y los ajustes derivados
-- (on delete cascade) se van con ella. Ninguna otra fila se toca.
-- Si alguien ya la usó (rutinas, series registradas, valoraciones, preferencias: claves foráneas sin cascade), NO se
-- borra y se avisa con un NOTICE: el historial del usuario manda sobre la limpieza del catálogo.
do $$
begin
  delete from public.exercises where id = 'DV_Safety_Bar_Squat';
exception when foreign_key_violation then
  raise notice 'DV_Safety_Bar_Squat está referenciado por datos de usuario: no se elimina.';
end $$;
