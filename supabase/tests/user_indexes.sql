-- El listado de rutinas filtra por el dueño vía RLS y ordena por fecha.
do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_index
    where indexrelid = to_regclass('public.routines_user_created_idx')
      and indrelid = 'public.routines'::regclass
      and indisvalid
      and indpred is null
      and pg_get_indexdef(indexrelid) like '%(user_id, created_at DESC)'
  ) then
    raise exception 'Falta el índice válido de rutinas por usuario y fecha descendente';
  end if;
  if to_regclass('public.routines_user_idx') is not null then
    raise exception 'El índice original de rutinas quedó duplicado';
  end if;
end;
$$;

select 'OK: rutinas indexadas por usuario y fecha descendente';
