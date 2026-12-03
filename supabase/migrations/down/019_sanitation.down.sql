-- Reversa de 019. scripts/migrate-down.sh vuelve a aplicar después las migraciones de la línea
-- "reapply" para dejar log_workout (015) e invite_partner y my_partner (017) como estaban.
--
-- NO se revierte, a propósito (N-06):
--  - La ocultación del historial: audit_row y sus disparadores siguen siendo los de la 019, así
--    que tras la reversa audit_log TAMPOCO copia valores sensibles. Por eso no se reaplica la 018.
--    Se quita solo el disparador nuevo de injury_records (la reversa de la 018 no lo conoce).
--  - La anonimización de las filas existentes (los valores borrados no se pueden recuperar).
--  - La clave foránea audit_log_owner_fkey (al borrar una cuenta se sigue borrando su historial).
--  - El endurecimiento de privilegios (anon sin acceso; catálogos, historial y app_migrations sin
--    escritura; partner_links sin la columna partner_id). Si hiciera falta, al final están los
--    comandos.
--
-- reapply: 015_flexible_loads.sql 017_partner.sql
drop function if exists public.save_onboarding(jsonb, jsonb);
drop function if exists public.purge_audit_log(interval);
drop trigger if exists audit_injury_records on public.injury_records;
delete from public.app_migrations where name = '019_sanitation.sql';
notify pgrst, 'reload schema';

-- Restaurar los privilegios anteriores (NO recomendado; solo con decisión expresa):
--   grant all on all tables in schema public to anon;
--   grant all on all sequences in schema public to anon;
--   grant insert, update, delete, truncate, references, trigger on all tables in schema public to authenticated;
--   grant select on public.partner_links to authenticated;
--   grant execute on all functions in schema public to public;
--   alter default privileges for role postgres in schema public grant all on tables to anon;
--   alter default privileges for role postgres in schema public grant all on sequences to anon;
--   alter default privileges for role postgres in schema public grant all on functions to anon;
--   alter default privileges for role postgres in schema public grant truncate, references, trigger on tables to authenticated;
--   alter default privileges for role postgres grant execute on functions to public;
