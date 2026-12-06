create index if not exists routines_user_idx on public.routines (user_id);
drop index if exists public.routines_user_created_idx;
