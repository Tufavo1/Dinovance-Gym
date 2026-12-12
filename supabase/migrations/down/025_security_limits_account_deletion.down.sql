-- Reversa de 025. Quita las restricciones de longitud, delete_my_account y la purga programada, y
-- restaura handle_new_user (esquema base). log_workout, import_my_workouts y purge_audit_log vuelven a sus
-- definiciones previas al reaplicar 018, 019, 022 y 024 (las líneas "reapply" las ejecuta el script).
-- Sin pérdida de datos: solo se quitan reglas y funciones.
-- reapply: 018_audit_export.sql 019_sanitation.sql 022_adaptive_persistence.sql 024_own_exercises.sql

alter table public.profiles drop constraint if exists profiles_full_name_len_check;
alter table public.profiles drop constraint if exists profiles_phone_len_check;

drop function if exists public.delete_my_account();
drop trigger if exists profiles_birth_date_check on public.profiles;
drop function if exists public.profiles_birth_date_check();

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'dinovance-purge-audit-log';
  end if;
exception when others then
  raise notice 'No se pudo quitar la programación de pg_cron: %', sqlerrm;
end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    insert into public.profiles (id, full_name, phone, birth_date, gender, weight_kg, height_cm, country)
    values (
      new.id,
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(new.raw_user_meta_data ->> 'phone', ''),
      nullif(new.raw_user_meta_data ->> 'birth_date', '')::date,
      nullif(new.raw_user_meta_data ->> 'gender', ''),
      nullif(new.raw_user_meta_data ->> 'weight_kg', '')::numeric,
      nullif(new.raw_user_meta_data ->> 'height_cm', '')::numeric,
      nullif(new.raw_user_meta_data ->> 'country', '')
    );
  exception when others then
    insert into public.profiles (id) values (new.id);
  end;
  return new;
end;
$$;

notify pgrst, 'reload schema';
