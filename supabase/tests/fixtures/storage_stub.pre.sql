-- Esquema storage MÍNIMO para la copia desechable de pruebas: la base local no tiene Storage habilitado y
-- test-db.sh solo copia public/auth/extensions. Replica lo que usa la migración 024 (buckets, objects con
-- RLS y los privilegios de authenticated). NO se aplica a ninguna base real.
create schema if not exists storage;
create table if not exists storage.buckets (
  id                 text primary key,
  name               text not null,
  public             boolean default false,
  file_size_limit    bigint,
  allowed_mime_types text[],
  created_at         timestamptz default now()
);
create table if not exists storage.objects (
  id         uuid primary key default gen_random_uuid(),
  bucket_id  text references storage.buckets(id),
  name       text,
  owner      uuid,
  created_at timestamptz default now(),
  metadata   jsonb
);
alter table storage.objects enable row level security;
alter table storage.buckets enable row level security;
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
