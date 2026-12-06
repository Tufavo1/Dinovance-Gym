-- El listado filtra por dueño vía RLS y devuelve primero las rutinas recientes.
-- El prefijo user_id cubre también los filtros del índice original.
create index if not exists routines_user_created_idx on public.routines (user_id, created_at desc);
drop index if exists public.routines_user_idx;
