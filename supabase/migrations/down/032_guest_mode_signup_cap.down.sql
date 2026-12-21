-- Reversa de 032. Quita el trigger y las funciones nuevas y las dos tablas de configuración/contador (no hay datos de
-- personas en ellas). No toca cuentas ni datos existentes.
drop trigger if exists signup_cap on auth.users;
drop function if exists public.enforce_signup_cap();
drop function if exists public._register_signup(date);
drop table if exists public.signup_counters;
drop table if exists public.app_limits;
drop function if exists public.guest_get_publication(uuid);
drop function if exists public.guest_list_publications(integer, integer);
drop function if exists public._guest_payload(jsonb);
drop function if exists public.guest_area_muscles();
drop function if exists public.guest_catalog_contraindications(integer, integer);
drop function if exists public.guest_catalog_exercises(integer, integer);
notify pgrst, 'reload schema';
