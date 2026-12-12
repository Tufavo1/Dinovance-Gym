-- Reversa de 024. scripts/migrate-down.sh vuelve a aplicar después 021_safety_hardening.sql, que
-- restaura _exercise_restrictions_for y share_routine_with_partner (021) y export_my_data (022).
--
-- AVISO: BORRA todos los ejercicios propios (y, por cascada, sus cargas y metas). Falla, sin cambiar nada,
-- si alguno aparece en una rutina, serie, calificación o preferencia (claves foráneas sin cascada): en ese
-- caso hay que quitarlo antes. Las IMÁGENES de Storage no se borran (Storage no permite borrar objetos por
-- SQL): se quitan las políticas, así que nadie puede leerlas; el bucket se elimina solo si está vacío.
-- Antes de revertir en producción conviene contar: select count(*) from public.exercises where owner_id is not null;
--
-- reapply: 021_safety_hardening.sql 022_adaptive_persistence.sql
do $$
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists "ejercicio_img_lectura" on storage.objects;
    drop policy if exists "ejercicio_img_insertar" on storage.objects;
    drop policy if exists "ejercicio_img_actualizar" on storage.objects; -- (ya no se crea; por si quedó de una versión previa)
    drop policy if exists "ejercicio_img_borrar" on storage.objects;
    begin
      if not exists (select 1 from storage.objects where bucket_id = 'exercise-images') then
        delete from storage.buckets where id = 'exercise-images';
      end if;
    exception when others then
      raise notice 'No se pudo borrar el bucket exercise-images (%): bórralo desde el panel de Storage.', sqlerrm;
    end;
  end if;
end;
$$;

drop function if exists public.create_own_exercise(jsonb);
drop function if exists public.update_own_exercise(text, jsonb);
drop function if exists public.set_own_exercise_visibility(text, text);
drop function if exists public.delete_own_exercise(text);

delete from public.exercises where owner_id is not null;

drop policy if exists "ejercicios_lectura" on public.exercises;
create policy "catalogo_lectura" on public.exercises for select to authenticated using (true);

drop function if exists public._own_exercise_clean(uuid, jsonb);
drop function if exists public._exercise_usage(text);
drop function if exists public.exercise_is_visible(uuid, text);
drop function if exists public._are_partners(uuid, uuid);

alter table public.exercises drop constraint if exists exercises_own_check;
alter table public.exercises drop constraint if exists exercises_source_check;
alter table public.exercises add constraint exercises_source_check check (source in ('free-exercise-db', 'dinovance'));
drop index if exists public.exercises_owner_name_uidx;
drop index if exists public.exercises_owner_idx;
alter table public.exercises drop column if exists visibility, drop column if exists owner_id;

delete from public.app_migrations where name = '024_own_exercises.sql';
notify pgrst, 'reload schema';
