-- =====================================================================
-- Dinovance Gym - Esquema Supabase
-- Pegar completo en: Supabase > SQL Editor > New query > Run
-- Es idempotente en lo posible, pero está pensado para una base nueva.
-- Incluye la estructura de las migraciones 001 a 019 (013 y 015-019 copiadas tal cual al final).
-- Los DATOS del catálogo avanzado (migración 014, generada) se cargan aparte, después de importar
-- los ejercicios: ver "Base de datos desde cero" en README.md.
-- =====================================================================

-- ---------- Utilidad: updated_at ----------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------- Catálogos de zonas corporales ----------
create table public.body_areas (
  code     text primary key,
  label_es text not null
);

insert into public.body_areas (code, label_es) values
  ('cuello',       'Cuello'),
  ('hombro',       'Hombro'),
  ('codo',         'Codo'),
  ('muneca',       'Muñeca'),
  ('pecho',        'Pecho'),
  ('espalda_alta', 'Espalda alta'),
  ('espalda_baja', 'Espalda baja / lumbar'),
  ('abdomen',      'Abdomen'),
  ('cadera',       'Cadera'),
  ('rodilla',      'Rodilla'),
  ('tobillo',      'Tobillo');

-- Qué músculos del dataset cargan cada zona (base para filtrar ejercicios).
create table public.area_muscles (
  area   text not null references public.body_areas(code) on delete cascade,
  muscle text not null,
  risk   text not null check (risk in ('alto', 'medio')),
  primary key (area, muscle)
);

insert into public.area_muscles (area, muscle, risk) values
  ('cuello',       'neck',        'alto'),
  ('cuello',       'traps',       'medio'),
  ('hombro',       'shoulders',   'alto'),
  ('hombro',       'chest',       'medio'),
  ('hombro',       'lats',        'medio'),
  ('hombro',       'traps',       'medio'),
  ('hombro',       'triceps',     'medio'),
  ('codo',         'biceps',      'alto'),
  ('codo',         'triceps',     'alto'),
  ('codo',         'forearms',    'medio'),
  ('muneca',       'forearms',    'alto'),
  ('muneca',       'biceps',      'medio'),
  ('muneca',       'triceps',     'medio'),
  ('pecho',        'chest',       'alto'),
  ('espalda_alta', 'middle back', 'alto'),
  ('espalda_alta', 'lats',        'alto'),
  ('espalda_alta', 'traps',       'medio'),
  ('espalda_baja', 'lower back',  'alto'),
  ('espalda_baja', 'hamstrings',  'medio'),
  ('espalda_baja', 'glutes',      'medio'),
  ('espalda_baja', 'abdominals',  'medio'),
  ('abdomen',      'abdominals',  'alto'),
  ('cadera',       'glutes',      'alto'),
  ('cadera',       'abductors',   'alto'),
  ('cadera',       'adductors',   'alto'),
  ('cadera',       'hamstrings',  'medio'),
  ('cadera',       'quadriceps',  'medio'),
  ('rodilla',      'quadriceps',  'alto'),
  ('rodilla',      'hamstrings',  'medio'),
  ('rodilla',      'calves',      'medio'),
  ('tobillo',      'calves',      'alto');

-- ---------- Ejercicios (importados de free-exercise-db) ----------
create table public.exercises (
  id                text primary key,
  name              text not null,
  name_es           text,
  category          text,
  level             text,
  force_type        text,
  mechanic          text,
  equipment         text,
  primary_muscles   text[] not null default '{}',
  secondary_muscles text[] not null default '{}',
  instructions      text[] not null default '{}',
  instructions_es   text[] not null default '{}',
  images            text[] not null default '{}',
  created_at        timestamptz not null default now()
);

create index exercises_level_idx     on public.exercises (level);
create index exercises_equipment_idx on public.exercises (equipment);
create index exercises_primary_gin   on public.exercises using gin (primary_muscles);

-- Ajustes manuales por ejercicio (más allá del mapeo por músculo).
create table public.exercise_contraindications (
  exercise_id text not null references public.exercises(id) on delete cascade,
  body_area   text not null references public.body_areas(code) on delete cascade,
  severity    text not null check (severity in ('evitar', 'precaucion')),
  reason      text,
  primary key (exercise_id, body_area)
);

-- ---------- Perfil del usuario ----------
create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  full_name  text,
  phone      text,
  birth_date date,
  gender     text check (gender in ('masculino', 'femenino', 'otro', 'prefiero_no_decir')),
  weight_kg  numeric(5,2) check (weight_kg between 20 and 400),
  height_cm  numeric(5,1) check (height_cm between 80 and 250),
  country    text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Crea el perfil al registrarse, leyendo los datos enviados en signUp(options.data).
-- Si algún dato viene mal formado, igualmente se crea el perfil (vacío) para no bloquear el registro.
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

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Datos de salud y objetivos (tabla separada, más sensible) ----------
create table public.health_profiles (
  user_id               uuid primary key references auth.users(id) on delete cascade,
  experience            text check (experience in ('nunca', 'principiante', 'intermedio', 'avanzado')),
  days_per_week         smallint check (days_per_week between 1 and 7),
  session_minutes       smallint check (session_minutes between 10 and 180),
  places                text[] not null default '{}',   -- smartfit, plaza, casa, otro_gimnasio
  goal                  text check (goal in ('perder_grasa', 'ganar_musculo', 'fuerza', 'tonificar', 'resistencia', 'salud_general', 'postura', 'movilidad', 'deporte', 'retomar')),
  secondary_goals       text[] not null default '{}'
    check (secondary_goals <@ array['perder_grasa', 'ganar_musculo', 'fuerza', 'tonificar', 'resistencia', 'salud_general', 'postura', 'movilidad', 'deporte', 'retomar']::text[]),
  focus_areas           text[] not null default '{}'
    check (focus_areas <@ array['pecho', 'espalda', 'hombros', 'brazos', 'abdomen', 'gluteos', 'piernas']::text[]),
  goal_detail           text,
  sports                text[] not null default '{}',   -- deportes que le gustaría practicar
  training_styles       text[] not null default '{}'    -- modalidad: musculacion, hipertrofia, halterofilia...
    check (training_styles <@ array['musculacion', 'hipertrofia', 'fuerza', 'halterofilia', 'gimnasia', 'funcional', 'cardio', 'movilidad', 'otro', 'no_se']::text[]),
  training_styles_other text,
  place_equipment       jsonb not null default '{}'::jsonb,   -- equipo por lugar: {"smartfit": ["barra", ...]}
  last_trained          text check (last_trained in ('actualmente', 'menos_1_mes', 'entre_1_y_6_meses', 'mas_6_meses', 'nunca')),
  past_activities       text[] not null default '{}',
  activity_level        text check (activity_level in ('sedentario', 'ligero', 'activo', 'muy_activo')),
  sleep_hours           text check (sleep_hours in ('menos_5', 'entre_5_y_6', 'entre_7_y_8', 'mas_8')),
  pregnancy_status      text not null default 'no' check (pregnancy_status in ('no', 'embarazada', 'posparto')),
  has_medical_condition boolean not null default false,
  medical_notes         text,
  consent_health_data   boolean not null default false,
  consent_at            timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create trigger health_profiles_updated_at
  before update on public.health_profiles
  for each row execute function public.set_updated_at();

create table public.injury_records (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body_area   text not null references public.body_areas(code),
  kind        text not null check (kind in ('cirugia', 'lesion', 'dolor_cronico', 'condicion')),
  description text,
  year        smallint check (year between 1950 and 2100),
  status      text not null default 'activa' check (status in ('activa', 'recuperada')),
  created_at  timestamptz not null default now()
);

create index injury_records_user_idx on public.injury_records (user_id);

-- ---------- Rutinas ----------
create table public.routines (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name          text not null,
  goal          text,
  days_per_week smallint check (days_per_week between 1 and 7),
  is_active     boolean not null default true,
  place         text,
  notes         text,
  created_at    timestamptz not null default now()
);

create index routines_user_idx on public.routines (user_id);

create table public.routine_days (
  id         uuid primary key default gen_random_uuid(),
  routine_id uuid not null references public.routines(id) on delete cascade,
  day_index  smallint not null check (day_index between 1 and 7),
  name       text not null,
  unique (routine_id, day_index)
);

create table public.routine_exercises (
  id           uuid primary key default gen_random_uuid(),
  day_id       uuid not null references public.routine_days(id) on delete cascade,
  exercise_id  text not null references public.exercises(id),
  position     smallint not null,
  sets         smallint not null default 3 check (sets between 1 and 20),
  reps_min     smallint not null default 8,
  reps_max     smallint not null default 12,
  rest_seconds smallint not null default 90,
  notes        text,
  unique (day_id, position)
);

-- ---------- Registro de entrenamientos (los ids los genera el cliente para sync offline) ----------
create table public.workout_logs (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  routine_day_id uuid references public.routine_days(id) on delete set null,
  started_at     timestamptz not null default now(),
  finished_at    timestamptz,
  notes          text
);

create index workout_logs_user_idx on public.workout_logs (user_id, started_at desc);

create table public.set_logs (
  id          uuid primary key default gen_random_uuid(),
  workout_id  uuid not null references public.workout_logs(id) on delete cascade,
  exercise_id text not null references public.exercises(id),
  set_number  smallint not null,
  reps        smallint check (reps >= 0),
  weight_kg   numeric(6,2) check (weight_kg >= 0),
  rpe         numeric(3,1) check (rpe between 1 and 10),
  created_at  timestamptz not null default now()
);

create index set_logs_workout_idx on public.set_logs (workout_id);

-- =====================================================================
-- Row Level Security
-- =====================================================================
alter table public.body_areas                enable row level security;
alter table public.area_muscles              enable row level security;
alter table public.exercises                 enable row level security;
alter table public.exercise_contraindications enable row level security;
alter table public.profiles                  enable row level security;
alter table public.health_profiles           enable row level security;
alter table public.injury_records            enable row level security;
alter table public.routines                  enable row level security;
alter table public.routine_days              enable row level security;
alter table public.routine_exercises         enable row level security;
alter table public.workout_logs              enable row level security;
alter table public.set_logs                  enable row level security;

-- Catálogos: solo lectura para usuarios con sesión (sin políticas de escritura).
create policy "catalogo_lectura" on public.body_areas
  for select to authenticated using (true);
create policy "catalogo_lectura" on public.area_muscles
  for select to authenticated using (true);
create policy "catalogo_lectura" on public.exercises
  for select to authenticated using (true);
create policy "catalogo_lectura" on public.exercise_contraindications
  for select to authenticated using (true);

-- Tablas del usuario: cada quien solo ve y modifica lo suyo.
create policy "propio" on public.profiles
  for all to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "propio" on public.health_profiles
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "propio" on public.injury_records
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "propio" on public.routines
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "propio" on public.workout_logs
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Tablas hijas: se valida contra el dueño del padre.
create policy "propio" on public.routine_days
  for all to authenticated
  using (exists (select 1 from public.routines r
                 where r.id = routine_id and r.user_id = (select auth.uid())))
  with check (exists (select 1 from public.routines r
                      where r.id = routine_id and r.user_id = (select auth.uid())));

create policy "propio" on public.routine_exercises
  for all to authenticated
  using (exists (select 1 from public.routine_days d
                 join public.routines r on r.id = d.routine_id
                 where d.id = day_id and r.user_id = (select auth.uid())))
  with check (exists (select 1 from public.routine_days d
                      join public.routines r on r.id = d.routine_id
                      where d.id = day_id and r.user_id = (select auth.uid())));

create policy "propio" on public.set_logs
  for all to authenticated
  using (exists (select 1 from public.workout_logs w
                 where w.id = workout_id and w.user_id = (select auth.uid())))
  with check (exists (select 1 from public.workout_logs w
                      where w.id = workout_id and w.user_id = (select auth.uid())));

-- =====================================================================
-- Rutinas: guardado atómico, una activa por usuario y límites (igual que migrations/005)
-- =====================================================================
-- Rutinas guardadas de forma atómica, una sola rutina activa por usuario, registro de días
-- entrenados y límites de tamaño en los textos libres.
-- Ejecutar en Supabase > SQL Editor. Es seguro ejecutarla más de una vez.

-- ---------- Una sola rutina activa por usuario ----------
with ranked as (
  select id, row_number() over (partition by user_id order by created_at desc) as rn
  from public.routines
  where is_active
)
update public.routines set is_active = false where id in (select id from ranked where rn > 1);

create unique index if not exists routines_one_active_per_user
  on public.routines (user_id) where is_active;

-- ---------- Duración estimada por día ----------
alter table public.routine_days
  add column if not exists estimated_minutes smallint
  check (estimated_minutes between 0 and 300);

-- ---------- Límites de tamaño (evita abusos y textos gigantes) ----------
do $$
declare
  c record;
begin
  for c in
    select * from (values
      ('routines',          'routines_name_len',            'char_length(name) <= 120'),
      ('routines',          'routines_notes_len',           'notes is null or char_length(notes) <= 4000'),
      ('routine_days',      'routine_days_name_len',        'char_length(name) <= 120'),
      ('routine_exercises', 'routine_exercises_notes_len',  'notes is null or char_length(notes) <= 300'),
      ('routine_exercises', 'routine_exercises_reps_check', 'reps_min between 1 and 100 and reps_max between reps_min and 100'),
      ('routine_exercises', 'routine_exercises_rest_check', 'rest_seconds between 0 and 600'),
      ('health_profiles',   'health_goal_detail_len',       'goal_detail is null or char_length(goal_detail) <= 500'),
      ('health_profiles',   'health_medical_notes_len',     'medical_notes is null or char_length(medical_notes) <= 1000'),
      ('health_profiles',   'health_styles_other_len',      'training_styles_other is null or char_length(training_styles_other) <= 100'),
      ('injury_records',    'injury_description_len',       'description is null or char_length(description) <= 300'),
      ('workout_logs',      'workout_notes_len',            'notes is null or char_length(notes) <= 500'),
      ('workout_logs',      'workout_dates_check',          'finished_at is null or finished_at >= started_at')
    ) as t(tbl, name, expr)
  loop
    execute format('alter table public.%I drop constraint if exists %I', c.tbl, c.name);
    execute format('alter table public.%I add constraint %I check (%s)', c.tbl, c.name, c.expr);
  end loop;
end;
$$;

create index if not exists workout_logs_day_idx on public.workout_logs (routine_day_id);

-- ---------- workout_logs: solo se puede registrar sobre días de rutinas propias ----------
drop policy if exists "propio" on public.workout_logs;
create policy "propio" on public.workout_logs
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (
      routine_day_id is null
      or exists (
        select 1 from public.routine_days d
        join public.routines r on r.id = d.routine_id
        where d.id = routine_day_id and r.user_id = (select auth.uid())
      )
    )
  );

-- ---------- Guardar una rutina generada (todo o nada) ----------
-- SECURITY INVOKER: corre con los permisos de quien llama, así que RLS sigue aplicando.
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

  -- Primero se desactiva la rutina actual (índice único: una activa por usuario).
  update public.routines set is_active = false where user_id = auth.uid() and is_active;

  insert into public.routines (name, goal, days_per_week, place, notes, is_active)
  values (
    left(p_routine ->> 'name', 120),
    p_routine ->> 'goal',
    (p_routine ->> 'days_per_week')::smallint,
    p_routine ->> 'place',
    left(p_routine ->> 'notes', 4000),
    true
  )
  returning id into v_routine_id;

  for v_day in select value from jsonb_array_elements(p_routine -> 'days') loop
    insert into public.routine_days (routine_id, day_index, name, estimated_minutes)
    values (
      v_routine_id,
      (v_day ->> 'day_index')::smallint,
      left(v_day ->> 'name', 120),
      nullif(v_day ->> 'estimated_minutes', '')::smallint
    )
    returning id into v_day_id;

    v_pos := 0;
    for v_ex in select value from jsonb_array_elements(v_day -> 'exercises') loop
      v_pos := v_pos + 1;
      insert into public.routine_exercises
        (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds, notes)
      values (
        v_day_id,
        v_ex ->> 'exercise_id',
        v_pos,
        (v_ex ->> 'sets')::smallint,
        (v_ex ->> 'reps_min')::smallint,
        (v_ex ->> 'reps_max')::smallint,
        (v_ex ->> 'rest_seconds')::smallint,
        left(v_ex ->> 'notes', 300)
      );
    end loop;
  end loop;

  return v_routine_id;
end;
$$;

-- ---------- Activar una rutina guardada ----------
create or replace function public.activate_routine(p_routine_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if not exists (select 1 from public.routines where id = p_routine_id and user_id = auth.uid()) then
    raise exception 'Rutina no encontrada' using errcode = 'P0002';
  end if;
  update public.routines set is_active = false
    where user_id = auth.uid() and is_active and id <> p_routine_id;
  update public.routines set is_active = true where id = p_routine_id;
end;
$$;

-- Solo usuarios con sesión pueden llamarlas (nunca anon).
revoke all on function public.save_routine(jsonb) from public, anon;
revoke all on function public.activate_routine(uuid) from public, anon;
grant execute on function public.save_routine(jsonb) to authenticated;
grant execute on function public.activate_routine(uuid) to authenticated;

notify pgrst, 'reload schema';

-- =====================================================================
-- Métricas del entrenamiento guiado (igual que migrations/006)
-- =====================================================================
-- Métricas del entrenamiento guiado: peso, repeticiones y RIR por serie, esfuerzo de la sesión
-- (sRPE) y opinión sobre la guía. Se usan para recomendar el peso y mejorar las rutinas.
-- Ejecutar en Supabase > SQL Editor. Es seguro ejecutarla más de una vez.

alter table public.set_logs
  add column if not exists rir smallint check (rir between 0 and 10);

alter table public.workout_logs
  add column if not exists session_rpe smallint check (session_rpe between 1 and 10),
  add column if not exists guide_rating smallint check (guide_rating between 1 and 5),
  -- Métricas de salida por entrenamiento (para gráficos de progreso):
  add column if not exists tonnage_kg numeric(10,1) check (tonnage_kg >= 0),       -- Σ reps × peso
  add column if not exists effective_sets smallint check (effective_sets >= 0),    -- series con RIR ≤ 3
  add column if not exists inol numeric(4,2) check (inol between 0 and 20);        -- INOL promedio por ejercicio

do $$
declare
  c record;
begin
  for c in
    select * from (values
      ('set_logs', 'set_logs_ranges_check',
       'set_number between 1 and 20 and (reps is null or reps <= 200) and (weight_kg is null or weight_kg <= 1000)')
    ) as t(tbl, name, expr)
  loop
    execute format('alter table public.%I drop constraint if exists %I', c.tbl, c.name);
    execute format('alter table public.%I add constraint %I check (%s)', c.tbl, c.name, c.expr);
  end loop;
end;
$$;

-- Historial por ejercicio (para recomendar el peso de la próxima vez).
create index if not exists set_logs_exercise_idx on public.set_logs (exercise_id, created_at desc);

-- ---------- Guardar un entrenamiento completo (todo o nada) ----------
-- SECURITY INVOKER: las políticas RLS validan que el día pertenezca a una rutina propia.
create or replace function public.log_workout(p_workout jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  v_set jsonb;
  v_started timestamptz := (p_workout ->> 'started_at')::timestamptz;
  v_finished timestamptz := coalesce((p_workout ->> 'finished_at')::timestamptz, now());
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if v_started is null or v_started > v_finished or v_finished - v_started > interval '12 hours' then
    raise exception 'Fechas no válidas' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_workout -> 'sets', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_workout -> 'sets', '[]'::jsonb)) > 300 then
    raise exception 'Series no válidas' using errcode = '22023';
  end if;

  insert into public.workout_logs (routine_day_id, started_at, finished_at, session_rpe, guide_rating, notes)
  values (
    (p_workout ->> 'routine_day_id')::uuid,
    v_started,
    v_finished,
    nullif(p_workout ->> 'session_rpe', '')::smallint,
    nullif(p_workout ->> 'guide_rating', '')::smallint,
    nullif(left(p_workout ->> 'notes', 500), '')
  )
  returning id into v_id;

  for v_set in select value from jsonb_array_elements(coalesce(p_workout -> 'sets', '[]'::jsonb)) loop
    insert into public.set_logs (workout_id, exercise_id, set_number, reps, weight_kg, rir, rpe)
    values (
      v_id,
      v_set ->> 'exercise_id',
      (v_set ->> 'set_number')::smallint,
      nullif(v_set ->> 'reps', '')::smallint,
      nullif(v_set ->> 'weight_kg', '')::numeric,
      nullif(v_set ->> 'rir', '')::smallint,
      -- Escala RPE basada en RIR (Zourdos et al., 2016): RPE = 10 - RIR.
      case when v_set ->> 'rir' is null then null
           else greatest(1, 10 - (v_set ->> 'rir')::smallint) end
    );
  end loop;

  -- Tonelaje y series efectivas se calculan aquí (fuente de verdad); el INOL lo envía la app,
  -- porque necesita el e1RM de cada ejercicio.
  update public.workout_logs w set
    tonnage_kg = coalesce((select sum(s.reps * s.weight_kg) from public.set_logs s where s.workout_id = v_id), 0),
    effective_sets = (select count(*) from public.set_logs s where s.workout_id = v_id and s.rir <= 3),
    inol = least(20, greatest(0, nullif(p_workout ->> 'inol', '')::numeric))
  where w.id = v_id;

  return v_id;
end;
$$;

revoke all on function public.log_workout(jsonb) from public, anon;
grant execute on function public.log_workout(jsonb) to authenticated;

notify pgrst, 'reload schema';

-- =====================================================================
-- Tiempos del entrenamiento (igual que migrations/007)
-- =====================================================================
-- Tiempos reales del entrenamiento: cuánto duró cada serie y cuánto descanso se tomó antes de ella.
-- Con esto se sabe cuánto demora cada ejercicio y se puede ajustar la duración de las rutinas.
-- Ejecutar en Supabase > SQL Editor (después de la 006). Es seguro ejecutarla más de una vez.

alter table public.set_logs
  add column if not exists duration_s smallint check (duration_s between 0 and 3600),  -- trabajo de la serie
  add column if not exists rest_s smallint check (rest_s between 0 and 3600);          -- descanso real antes de la serie

create or replace function public.log_workout(p_workout jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  v_set jsonb;
  v_started timestamptz := (p_workout ->> 'started_at')::timestamptz;
  v_finished timestamptz := coalesce((p_workout ->> 'finished_at')::timestamptz, now());
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if v_started is null or v_started > v_finished or v_finished - v_started > interval '12 hours' then
    raise exception 'Fechas no válidas' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_workout -> 'sets', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_workout -> 'sets', '[]'::jsonb)) > 300 then
    raise exception 'Series no válidas' using errcode = '22023';
  end if;

  insert into public.workout_logs (routine_day_id, started_at, finished_at, session_rpe, guide_rating, notes)
  values (
    (p_workout ->> 'routine_day_id')::uuid,
    v_started,
    v_finished,
    nullif(p_workout ->> 'session_rpe', '')::smallint,
    nullif(p_workout ->> 'guide_rating', '')::smallint,
    nullif(left(p_workout ->> 'notes', 500), '')
  )
  returning id into v_id;

  for v_set in select value from jsonb_array_elements(coalesce(p_workout -> 'sets', '[]'::jsonb)) loop
    insert into public.set_logs
      (workout_id, exercise_id, set_number, reps, weight_kg, rir, rpe, duration_s, rest_s)
    values (
      v_id,
      v_set ->> 'exercise_id',
      (v_set ->> 'set_number')::smallint,
      nullif(v_set ->> 'reps', '')::smallint,
      nullif(v_set ->> 'weight_kg', '')::numeric,
      nullif(v_set ->> 'rir', '')::smallint,
      -- Escala RPE basada en RIR (Zourdos et al., 2016): RPE = 10 - RIR.
      case when v_set ->> 'rir' is null then null
           else greatest(1, 10 - (v_set ->> 'rir')::smallint) end,
      least(3600, greatest(0, nullif(v_set ->> 'duration_s', '')::int))::smallint,
      least(3600, greatest(0, nullif(v_set ->> 'rest_s', '')::int))::smallint
    );
  end loop;

  -- Tonelaje y series efectivas se calculan aquí (fuente de verdad); el INOL lo envía la app,
  -- porque necesita el e1RM de cada ejercicio.
  update public.workout_logs w set
    tonnage_kg = coalesce((select sum(s.reps * s.weight_kg) from public.set_logs s where s.workout_id = v_id), 0),
    effective_sets = (select count(*) from public.set_logs s where s.workout_id = v_id and s.rir <= 3),
    inol = least(20, greatest(0, nullif(p_workout ->> 'inol', '')::numeric))
  where w.id = v_id;

  return v_id;
end;
$$;

revoke all on function public.log_workout(jsonb) from public, anon;
grant execute on function public.log_workout(jsonb) to authenticated;

-- Tiempo por ejercicio de cada entrenamiento (trabajo + descanso), solo del usuario que consulta:
-- security_invoker hace que la vista respete el RLS de set_logs y workout_logs.
create or replace view public.exercise_times
with (security_invoker = true) as
select
  s.workout_id,
  w.started_at::date as day,
  s.exercise_id,
  count(*) as sets,
  sum(coalesce(s.duration_s, 0)) as work_s,
  sum(coalesce(s.rest_s, 0)) as rest_s,
  sum(coalesce(s.duration_s, 0) + coalesce(s.rest_s, 0)) as total_s
from public.set_logs s
join public.workout_logs w on w.id = s.workout_id
group by s.workout_id, w.started_at, s.exercise_id;

revoke all on public.exercise_times from anon;
grant select on public.exercise_times to authenticated;

notify pgrst, 'reload schema';

-- =====================================================================
-- Calificaciones, cambios de ejercicio y pausa (igual que migrations/008)
-- =====================================================================
-- Calificación 1-10 de cada ejercicio, ejercicios que no le gustan a la persona (y por qué),
-- cambio de un ejercicio dentro de la rutina y tiempo en pausa del entrenamiento.
-- Ejecutar en Supabase > SQL Editor (después de la 007). Es seguro ejecutarla más de una vez.

-- ---------- Calificación de cada ejercicio en un entrenamiento ----------
create table if not exists public.exercise_ratings (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  workout_id  uuid not null references public.workout_logs(id) on delete cascade,
  exercise_id text not null references public.exercises(id),
  rating      smallint not null check (rating between 1 and 10),
  created_at  timestamptz not null default now(),
  unique (workout_id, exercise_id)
);
create index if not exists exercise_ratings_user_idx on public.exercise_ratings (user_id, exercise_id);

alter table public.exercise_ratings enable row level security;
drop policy if exists "propio" on public.exercise_ratings;
create policy "propio" on public.exercise_ratings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.workout_logs w where w.id = workout_id and w.user_id = (select auth.uid()))
  );

-- ---------- Ejercicios que no le gustan (el generador no los vuelve a proponer) ----------
create table if not exists public.exercise_preferences (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exercise_id text not null references public.exercises(id),
  reason      text not null default 'no_me_gusta'
    check (reason in ('no_me_gusta', 'molestia', 'no_hay_maquina', 'muy_dificil')),
  created_at  timestamptz not null default now(),
  primary key (user_id, exercise_id)
);

alter table public.exercise_preferences enable row level security;
drop policy if exists "propio" on public.exercise_preferences;
create policy "propio" on public.exercise_preferences
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------- Tiempo en pausa ----------
alter table public.workout_logs
  add column if not exists paused_s integer check (paused_s between 0 and 43200);

-- ---------- Cambiar un ejercicio en la rutina (misma posición, todos sus días) ----------
create or replace function public.swap_exercise(
  p_routine_id uuid,
  p_old_exercise text,
  p_new jsonb,
  p_reason text default 'no_me_gusta'
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if not exists (select 1 from public.routines where id = p_routine_id and user_id = auth.uid()) then
    raise exception 'Rutina no encontrada' using errcode = 'P0002';
  end if;
  if (p_new ->> 'exercise_id') = p_old_exercise then
    raise exception 'Es el mismo ejercicio' using errcode = '22023';
  end if;

  update public.routine_exercises re set
    exercise_id  = p_new ->> 'exercise_id',
    sets         = (p_new ->> 'sets')::smallint,
    reps_min     = (p_new ->> 'reps_min')::smallint,
    reps_max     = (p_new ->> 'reps_max')::smallint,
    rest_seconds = (p_new ->> 'rest_seconds')::smallint,
    notes        = left(p_new ->> 'notes', 300)
  from public.routine_days d
  where re.day_id = d.id
    and d.routine_id = p_routine_id
    and re.exercise_id = p_old_exercise;
  get diagnostics v_count = row_count;

  if v_count = 0 then
    raise exception 'El ejercicio no está en la rutina' using errcode = 'P0002';
  end if;

  insert into public.exercise_preferences (exercise_id, reason)
  values (p_old_exercise, coalesce(p_reason, 'no_me_gusta'))
  on conflict (user_id, exercise_id) do update set reason = excluded.reason, created_at = now();

  return v_count;
end;
$$;

revoke all on function public.swap_exercise(uuid, text, jsonb, text) from public, anon;
grant execute on function public.swap_exercise(uuid, text, jsonb, text) to authenticated;

-- ---------- log_workout: ahora también guarda la pausa y las calificaciones ----------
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
  v_started timestamptz := (p_workout ->> 'started_at')::timestamptz;
  v_finished timestamptz := coalesce((p_workout ->> 'finished_at')::timestamptz, now());
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if v_started is null or v_started > v_finished or v_finished - v_started > interval '12 hours' then
    raise exception 'Fechas no válidas' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_workout -> 'sets', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_workout -> 'sets', '[]'::jsonb)) > 300
     or jsonb_array_length(coalesce(p_workout -> 'ratings', '[]'::jsonb)) > 50 then
    raise exception 'Datos no válidos' using errcode = '22023';
  end if;

  insert into public.workout_logs (routine_day_id, started_at, finished_at, session_rpe, guide_rating, notes, paused_s)
  values (
    (p_workout ->> 'routine_day_id')::uuid,
    v_started,
    v_finished,
    nullif(p_workout ->> 'session_rpe', '')::smallint,
    nullif(p_workout ->> 'guide_rating', '')::smallint,
    nullif(left(p_workout ->> 'notes', 500), ''),
    least(43200, greatest(0, coalesce(nullif(p_workout ->> 'paused_s', '')::int, 0)))
  )
  returning id into v_id;

  for v_set in select value from jsonb_array_elements(coalesce(p_workout -> 'sets', '[]'::jsonb)) loop
    insert into public.set_logs
      (workout_id, exercise_id, set_number, reps, weight_kg, rir, rpe, duration_s, rest_s)
    values (
      v_id,
      v_set ->> 'exercise_id',
      (v_set ->> 'set_number')::smallint,
      nullif(v_set ->> 'reps', '')::smallint,
      nullif(v_set ->> 'weight_kg', '')::numeric,
      nullif(v_set ->> 'rir', '')::smallint,
      -- Escala RPE basada en RIR (Zourdos et al., 2016): RPE = 10 - RIR.
      case when v_set ->> 'rir' is null then null
           else greatest(1, 10 - (v_set ->> 'rir')::smallint) end,
      least(3600, greatest(0, nullif(v_set ->> 'duration_s', '')::int))::smallint,
      least(3600, greatest(0, nullif(v_set ->> 'rest_s', '')::int))::smallint
    );
  end loop;

  for v_rating in select value from jsonb_array_elements(coalesce(p_workout -> 'ratings', '[]'::jsonb)) loop
    insert into public.exercise_ratings (workout_id, exercise_id, rating)
    values (v_id, v_rating ->> 'exercise_id', (v_rating ->> 'rating')::smallint)
    on conflict (workout_id, exercise_id) do update set rating = excluded.rating;
  end loop;

  update public.workout_logs w set
    tonnage_kg = coalesce((select sum(s.reps * s.weight_kg) from public.set_logs s where s.workout_id = v_id), 0),
    effective_sets = (select count(*) from public.set_logs s where s.workout_id = v_id and s.rir <= 3),
    inol = least(20, greatest(0, nullif(p_workout ->> 'inol', '')::numeric))
  where w.id = v_id;

  return v_id;
end;
$$;

revoke all on function public.log_workout(jsonb) from public, anon;
grant execute on function public.log_workout(jsonb) to authenticated;

notify pgrst, 'reload schema';

-- =====================================================================
-- Terminar el día antes: motivos (igual que migrations/009)
-- =====================================================================
-- Terminar el día antes de tiempo: motivos, avance real y ejercicios saltados.
-- Sirve para detectar qué mejorar (rutinas muy largas, ejercicios que molestan, falta de equipo...).
-- Ejecutar en Supabase > SQL Editor (después de la 008). Es seguro ejecutarla más de una vez.

alter table public.workout_logs
  add column if not exists ended_early boolean not null default false,
  add column if not exists end_reasons text[] not null default '{}',
  add column if not exists end_note text,
  add column if not exists exercises_planned smallint check (exercises_planned between 0 and 50),
  add column if not exists exercises_done smallint check (exercises_done between 0 and 50),
  add column if not exists skipped_exercises text[] not null default '{}';

alter table public.workout_logs drop constraint if exists workout_end_reasons_check;
alter table public.workout_logs add constraint workout_end_reasons_check
  check (
    end_reasons <@ array[
      'cansancio', 'sin_tiempo', 'dolor', 'sin_equipo', 'muy_dificil', 'muy_facil', 'no_entendi', 'otro'
    ]::text[]
    and (end_note is null or char_length(end_note) <= 300)
    and cardinality(skipped_exercises) <= 50
  );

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
  v_started timestamptz := (p_workout ->> 'started_at')::timestamptz;
  v_finished timestamptz := coalesce((p_workout ->> 'finished_at')::timestamptz, now());
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if v_started is null or v_started > v_finished or v_finished - v_started > interval '12 hours' then
    raise exception 'Fechas no válidas' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_workout -> 'sets', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_workout -> 'sets', '[]'::jsonb)) > 300
     or jsonb_array_length(coalesce(p_workout -> 'ratings', '[]'::jsonb)) > 50 then
    raise exception 'Datos no válidos' using errcode = '22023';
  end if;

  insert into public.workout_logs (
    routine_day_id, started_at, finished_at, session_rpe, guide_rating, notes, paused_s,
    ended_early, end_reasons, end_note, exercises_planned, exercises_done, skipped_exercises
  )
  values (
    (p_workout ->> 'routine_day_id')::uuid,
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
    coalesce(array(select jsonb_array_elements_text(p_workout -> 'skipped_exercises')), '{}')
  )
  returning id into v_id;

  for v_set in select value from jsonb_array_elements(coalesce(p_workout -> 'sets', '[]'::jsonb)) loop
    insert into public.set_logs
      (workout_id, exercise_id, set_number, reps, weight_kg, rir, rpe, duration_s, rest_s)
    values (
      v_id,
      v_set ->> 'exercise_id',
      (v_set ->> 'set_number')::smallint,
      nullif(v_set ->> 'reps', '')::smallint,
      nullif(v_set ->> 'weight_kg', '')::numeric,
      nullif(v_set ->> 'rir', '')::smallint,
      -- Escala RPE basada en RIR (Zourdos et al., 2016): RPE = 10 - RIR.
      case when v_set ->> 'rir' is null then null
           else greatest(1, 10 - (v_set ->> 'rir')::smallint) end,
      least(3600, greatest(0, nullif(v_set ->> 'duration_s', '')::int))::smallint,
      least(3600, greatest(0, nullif(v_set ->> 'rest_s', '')::int))::smallint
    );
  end loop;

  for v_rating in select value from jsonb_array_elements(coalesce(p_workout -> 'ratings', '[]'::jsonb)) loop
    insert into public.exercise_ratings (workout_id, exercise_id, rating)
    values (v_id, v_rating ->> 'exercise_id', (v_rating ->> 'rating')::smallint)
    on conflict (workout_id, exercise_id) do update set rating = excluded.rating;
  end loop;

  update public.workout_logs w set
    tonnage_kg = coalesce((select sum(s.reps * s.weight_kg) from public.set_logs s where s.workout_id = v_id), 0),
    effective_sets = (select count(*) from public.set_logs s where s.workout_id = v_id and s.rir <= 3),
    inol = least(20, greatest(0, nullif(p_workout ->> 'inol', '')::numeric))
  where w.id = v_id;

  return v_id;
end;
$$;

revoke all on function public.log_workout(jsonb) from public, anon;
grant execute on function public.log_workout(jsonb) to authenticated;

-- Motivos para terminar antes, por usuario (cada persona ve solo los suyos gracias a RLS).
-- Para analizar a todos los usuarios, consultar como administrador desde el SQL Editor.
create or replace view public.end_reason_stats
with (security_invoker = true) as
select
  w.user_id,
  r.reason,
  count(*) as times,
  round(avg(w.exercises_done::numeric / nullif(w.exercises_planned, 0)) * 100) as avg_completion_pct
from public.workout_logs w
cross join lateral unnest(w.end_reasons) as r(reason)
where w.ended_early
group by w.user_id, r.reason;

revoke all on public.end_reason_stats from anon;
grant select on public.end_reason_stats to authenticated;

notify pgrst, 'reload schema';

-- =====================================================================
-- Límites de la rutina (igual que migrations/010)
-- =====================================================================
-- Límites de una rutina también en el servidor (la app ya los aplica, pero así no se pueden saltar):
-- máximo 15 ejercicios por día (12 de fuerza + cardio y estiramientos de la rutina automática).
-- Ejecutar en Supabase > SQL Editor (después de la 009). Es seguro ejecutarla más de una vez.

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

  insert into public.routines (name, goal, days_per_week, place, notes, is_active)
  values (
    left(p_routine ->> 'name', 120),
    p_routine ->> 'goal',
    (p_routine ->> 'days_per_week')::smallint,
    p_routine ->> 'place',
    left(p_routine ->> 'notes', 4000),
    true
  )
  returning id into v_routine_id;

  for v_day in select value from jsonb_array_elements(p_routine -> 'days') loop
    insert into public.routine_days (routine_id, day_index, name, estimated_minutes)
    values (
      v_routine_id,
      (v_day ->> 'day_index')::smallint,
      left(v_day ->> 'name', 120),
      nullif(v_day ->> 'estimated_minutes', '')::smallint
    )
    returning id into v_day_id;

    v_pos := 0;
    for v_ex in select value from jsonb_array_elements(v_day -> 'exercises') loop
      v_pos := v_pos + 1;
      insert into public.routine_exercises
        (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds, notes)
      values (
        v_day_id,
        v_ex ->> 'exercise_id',
        v_pos,
        (v_ex ->> 'sets')::smallint,
        (v_ex ->> 'reps_min')::smallint,
        (v_ex ->> 'reps_max')::smallint,
        (v_ex ->> 'rest_seconds')::smallint,
        left(v_ex ->> 'notes', 300)
      );
    end loop;
  end loop;

  return v_routine_id;
end;
$$;

revoke all on function public.save_routine(jsonb) from public, anon;
grant execute on function public.save_routine(jsonb) to authenticated;

notify pgrst, 'reload schema';

-- ===== Migración 011: evidencia, edición y métricas =====

-- ---------- Preguntas nuevas del cuestionario ----------
alter table public.health_profiles
  add column if not exists training_approach text
    check (training_approach is null or training_approach in ('equilibrado', 'alta_intensidad', 'alto_volumen')),
  add column if not exists nutrition_phase text
    check (nutrition_phase is null or nutrition_phase in ('deficit', 'mantenimiento', 'superavit', 'no_se')),
  add column if not exists stress_level text
    check (stress_level is null or stress_level in ('bajo', 'medio', 'alto'));

-- ---------- Peso corporal (una medición por día) ----------
create table if not exists public.body_metrics (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  measured_on date not null default current_date,
  weight_kg   numeric(5,1) not null check (weight_kg between 20 and 400),
  created_at  timestamptz not null default now(),
  unique (user_id, measured_on)
);
create index if not exists body_metrics_user_idx on public.body_metrics (user_id, measured_on desc);

alter table public.body_metrics enable row level security;
drop policy if exists "propio" on public.body_metrics;
create policy "propio" on public.body_metrics
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------- Reemplazar los ejercicios de un día (agregar, quitar, reordenar, editar) ----------
-- SECURITY INVOKER: RLS valida que el día sea de una rutina propia.
create or replace function public.replace_day_exercises(
  p_day_id uuid,
  p_exercises jsonb,
  p_minutes integer default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ex jsonb;
  v_pos int := 0;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.routine_days d
    join public.routines r on r.id = d.routine_id
    where d.id = p_day_id and r.user_id = auth.uid()
  ) then
    raise exception 'Día no encontrado' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_exercises) <> 'array' or jsonb_array_length(p_exercises) > 15 then
    raise exception 'Cada día puede tener como máximo 15 ejercicios' using errcode = '22023';
  end if;

  delete from public.routine_exercises where day_id = p_day_id;

  for v_ex in select value from jsonb_array_elements(p_exercises) loop
    v_pos := v_pos + 1;
    insert into public.routine_exercises
      (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds, notes)
    values (
      p_day_id,
      v_ex ->> 'exercise_id',
      v_pos,
      (v_ex ->> 'sets')::smallint,
      (v_ex ->> 'reps_min')::smallint,
      (v_ex ->> 'reps_max')::smallint,
      (v_ex ->> 'rest_seconds')::smallint,
      nullif(left(v_ex ->> 'notes', 300), '')
    );
  end loop;

  if p_minutes is not null then
    update public.routine_days set estimated_minutes = least(300, greatest(0, p_minutes)) where id = p_day_id;
  end if;
end;
$$;

revoke all on function public.replace_day_exercises(uuid, jsonb, integer) from public, anon;
grant execute on function public.replace_day_exercises(uuid, jsonb, integer) to authenticated;

notify pgrst, 'reload schema';

-- ---------- Marcas de fuerza y frecuencia por grupo muscular (migración 012) ----------
alter table public.health_profiles
  add column if not exists strength_marks jsonb not null default '{}'::jsonb
    check (jsonb_typeof(strength_marks) = 'object' and pg_column_size(strength_marks) < 2000),
  add column if not exists muscle_frequency jsonb not null default '{}'::jsonb
    check (jsonb_typeof(muscle_frequency) = 'object' and pg_column_size(muscle_frequency) < 1000);

-- =====================================================================
-- Migración 013 (igual que migrations/013_anatomy_catalog.sql)
-- =====================================================================
-- Anatomía muscular y catálogo avanzado de ejercicios (estructura).
-- Los datos (músculos, patrones y fichas curadas) los carga la migración 014, generada desde
-- src/app/core/anatomy/muscles.ts y src/app/core/catalog/curated.ts.
-- Es seguro ejecutarla más de una vez. Reversa: migrations/down/013_anatomy_catalog.down.sql

-- ---------- Músculos: grupo -> músculo -> porción ----------
create table if not exists public.muscles (
  code       text primary key,
  name_es    text not null,
  name_en    text not null,
  region     text not null check (region in ('tren_superior', 'core', 'tren_inferior')),
  level      text not null check (level in ('grupo', 'musculo', 'porcion')),
  parent     text references public.muscles(code) on delete restrict,
  -- Clave gruesa para contar volumen semanal (coincide con los músculos del dataset).
  volume_key text not null
);
create index if not exists muscles_parent_idx on public.muscles (parent);

-- ---------- Patrones de movimiento ----------
create table if not exists public.movement_patterns (
  code    text primary key,
  name_es text not null,
  name_en text not null
);

-- ---------- Ficha avanzada de cada ejercicio ----------
alter table public.exercises
  add column if not exists movement_pattern text references public.movement_patterns(code),
  add column if not exists muscle_function  text,
  add column if not exists common_errors    text[] not null default '{}',
  add column if not exists variants         text[] not null default '{}',
  add column if not exists precautions      text[] not null default '{}',
  add column if not exists safety_notes     text[] not null default '{}',
  add column if not exists rep_range_min    smallint,
  add column if not exists rep_range_max    smallint,
  -- Equipo exigido cuando la regla general (columna equipment) no alcanza.
  add column if not exists required_gear    text[],
  -- 'verificado' = ficha curada a mano; 'pendiente_revision' = solo datos del dataset o deducidos.
  add column if not exists review_status    text not null default 'pendiente_revision',
  add column if not exists source           text not null default 'free-exercise-db',
  -- Copia de los músculos originales del dataset antes de corregirlos con la ficha curada.
  add column if not exists dataset_muscles  jsonb;

do $$
begin
  alter table public.exercises drop constraint if exists exercises_review_status_check;
  alter table public.exercises add constraint exercises_review_status_check
    check (review_status in ('verificado', 'pendiente_revision'));
  alter table public.exercises drop constraint if exists exercises_source_check;
  alter table public.exercises add constraint exercises_source_check
    check (source in ('free-exercise-db', 'dinovance'));
  alter table public.exercises drop constraint if exists exercises_rep_range_check;
  alter table public.exercises add constraint exercises_rep_range_check
    check (rep_range_min is null or (rep_range_min between 1 and 100 and rep_range_max between rep_range_min and 100));
end;
$$;

create index if not exists exercises_pattern_idx on public.exercises (movement_pattern);

-- ---------- Músculos de cada ejercicio (normalizado) ----------
create table if not exists public.exercise_muscles (
  exercise_id text not null references public.exercises(id) on delete cascade,
  muscle_code text not null references public.muscles(code) on delete restrict,
  role        text not null check (role in ('principal', 'secundario')),
  -- Orden dentro del rol: 1 = motor primario.
  position    smallint not null default 1 check (position between 1 and 20),
  -- 'dataset' = traducido del músculo grueso del dataset; 'curado' = revisado a mano.
  source      text not null default 'dataset' check (source in ('dataset', 'curado')),
  primary key (exercise_id, muscle_code)
);
create index if not exists exercise_muscles_muscle_idx on public.exercise_muscles (muscle_code, role);

-- ---------- Seguridad: catálogos de solo lectura ----------
alter table public.muscles           enable row level security;
alter table public.movement_patterns enable row level security;
alter table public.exercise_muscles  enable row level security;

drop policy if exists "catalogo_lectura" on public.muscles;
create policy "catalogo_lectura" on public.muscles for select to authenticated using (true);
drop policy if exists "catalogo_lectura" on public.movement_patterns;
create policy "catalogo_lectura" on public.movement_patterns for select to authenticated using (true);
drop policy if exists "catalogo_lectura" on public.exercise_muscles;
create policy "catalogo_lectura" on public.exercise_muscles for select to authenticated using (true);

-- Vista de consulta: ejercicios con su patrón y músculos por nombre (útil para exportar a CSV).
create or replace view public.exercise_catalog
with (security_invoker = true) as
select
  e.id,
  coalesce(e.name_es, e.name) as nombre_es,
  e.name as nombre_en,
  e.movement_pattern,
  e.mechanic,
  e.equipment,
  e.level,
  e.review_status,
  (select string_agg(m.name_es, ', ' order by em.position)
     from public.exercise_muscles em join public.muscles m on m.code = em.muscle_code
    where em.exercise_id = e.id and em.role = 'principal') as musculos_principales,
  (select string_agg(m.name_es, ', ' order by em.position)
     from public.exercise_muscles em join public.muscles m on m.code = em.muscle_code
    where em.exercise_id = e.id and em.role = 'secundario') as musculos_secundarios
from public.exercises e;

revoke all on public.exercise_catalog from anon;
grant select on public.exercise_catalog to authenticated;

notify pgrst, 'reload schema';

-- =====================================================================
-- Migración 015 (igual que migrations/015_flexible_loads.sql)
-- =====================================================================
-- Cargas flexibles: cualquier peso (con decimales), libras, niveles de máquina, placas numeradas
-- u otra unidad; peso por lado, peso corporal, lastre y asistencia. Configuración por persona y
-- ejercicio. También: recuperación/fatiga/molestias declaradas e idempotencia del guardado.
-- Regla: lo que la persona registra NUNCA se convierte ni se corrige. Solo kg y lb tienen
-- equivalencia real en kilos; niveles y placas se guardan tal cual, sin inventar kilos.
-- Es seguro ejecutarla más de una vez. Reversa: migrations/down/015_flexible_loads.down.sql

-- ---------- Configuración de carga por persona y ejercicio (máquina) ----------
create table if not exists public.exercise_load_settings (
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exercise_id   text not null references public.exercises(id) on delete cascade,
  load_unit     text not null default 'kg' check (load_unit in ('kg', 'lb', 'nivel', 'placas', 'otro')),
  unit_label    text check (unit_label is null or char_length(unit_label) between 1 and 20),
  load_kind     text not null default 'total' check (load_kind in ('total', 'por_lado', 'corporal', 'lastre', 'asistido')),
  -- Salto mínimo disponible (2,5 kg, 1 nivel, 1 placa…). Null = sin definir.
  min_increment numeric(6,2) check (min_increment is null or (min_increment > 0 and min_increment <= 100)),
  -- Tope inferior y superior de la máquina (por ejemplo niveles 1 a 8). Null = sin definir.
  scale_min     numeric(7,2) check (scale_min is null or scale_min >= 0),
  scale_max     numeric(7,2),
  -- Carga inicial elegida por la persona. Null = sin definir (la app no la inventa).
  start_load    numeric(7,2) check (start_load is null or (start_load >= 0 and start_load <= 2000)),
  machine_name  text check (machine_name is null or char_length(machine_name) <= 60),
  notes         text check (notes is null or char_length(notes) <= 300),
  updated_at    timestamptz not null default now(),
  primary key (user_id, exercise_id),
  constraint load_settings_scale_check check (scale_max is null or scale_min is null or scale_max > scale_min)
);

drop trigger if exists exercise_load_settings_updated_at on public.exercise_load_settings;
create trigger exercise_load_settings_updated_at
  before update on public.exercise_load_settings
  for each row execute function public.set_updated_at();

alter table public.exercise_load_settings enable row level security;
drop policy if exists "propio" on public.exercise_load_settings;
create policy "propio" on public.exercise_load_settings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------- Series: carga en su unidad original ----------
alter table public.set_logs
  add column if not exists load_value    numeric(7,2) check (load_value is null or (load_value >= 0 and load_value <= 2000)),
  add column if not exists load_unit     text not null default 'kg',
  add column if not exists unit_label    text check (unit_label is null or char_length(unit_label) <= 20),
  add column if not exists load_kind     text not null default 'total',
  add column if not exists bodyweight_kg numeric(5,1) check (bodyweight_kg is null or bodyweight_kg between 20 and 400),
  add column if not exists note          text check (note is null or char_length(note) <= 200);

do $$
begin
  alter table public.set_logs drop constraint if exists set_logs_load_unit_check;
  alter table public.set_logs add constraint set_logs_load_unit_check
    check (load_unit in ('kg', 'lb', 'nivel', 'placas', 'otro'));
  alter table public.set_logs drop constraint if exists set_logs_load_kind_check;
  alter table public.set_logs add constraint set_logs_load_kind_check
    check (load_kind in ('total', 'por_lado', 'corporal', 'lastre', 'asistido'));
  -- weight_kg solo existe cuando la unidad tiene equivalencia real en kilos.
  alter table public.set_logs drop constraint if exists set_logs_kg_equivalence_check;
  alter table public.set_logs add constraint set_logs_kg_equivalence_check
    check (weight_kg is null or load_unit in ('kg', 'lb'));
end;
$$;

-- Historial anterior: todo estaba en kg. Se copia tal cual, sin tocar weight_kg.
update public.set_logs set load_value = weight_kg where load_value is null and weight_kg is not null;

-- ---------- Entrenamientos: estado declarado e idempotencia ----------
alter table public.workout_logs
  add column if not exists client_id        uuid,
  add column if not exists readiness        smallint check (readiness is null or readiness between 1 and 5),
  add column if not exists fatigue          smallint check (fatigue is null or fatigue between 1 and 5),
  add column if not exists discomfort_areas text[] not null default '{}',
  add column if not exists discomfort_note  text check (discomfort_note is null or char_length(discomfort_note) <= 300),
  add column if not exists source           text not null default 'app';

do $$
begin
  alter table public.workout_logs drop constraint if exists workout_logs_source_check;
  alter table public.workout_logs add constraint workout_logs_source_check check (source in ('app', 'importado'));
  alter table public.workout_logs drop constraint if exists workout_logs_discomfort_check;
  alter table public.workout_logs add constraint workout_logs_discomfort_check
    check (cardinality(discomfort_areas) <= 11 and discomfort_areas <@ array[
      'cuello', 'hombro', 'codo', 'muneca', 'pecho', 'espalda_alta', 'espalda_baja', 'abdomen', 'cadera', 'rodilla', 'tobillo'
    ]::text[]);
end;
$$;

-- Un mismo entrenamiento (mismo client_id) no se guarda dos veces: reintentos sin conexión e importaciones.
create unique index if not exists workout_logs_client_idx
  on public.workout_logs (user_id, client_id) where client_id is not null;

-- ---------- log_workout: unidades, RPE, estado declarado e idempotencia ----------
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
  if jsonb_typeof(coalesce(p_workout -> 'sets', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_workout -> 'sets', '[]'::jsonb)) > 300
     or jsonb_array_length(coalesce(p_workout -> 'ratings', '[]'::jsonb)) > 50 then
    raise exception 'Datos no válidos' using errcode = '22023';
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
    client_id, readiness, fatigue, discomfort_areas, discomfort_note, source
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
    case when p_workout ->> 'source' = 'importado' then 'importado' else 'app' end
  )
  returning id into v_id;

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
    -- Solo kg y lb tienen equivalencia en kilos. Un nivel o una placa NO se convierte.
    v_kg := case v_unit when 'kg' then v_value when 'lb' then round(v_value * 0.45359237, 2) else null end;
    v_rir := nullif(v_set ->> 'rir', '')::smallint;
    -- Escala RPE basada en RIR (Zourdos et al., 2016): RPE = 10 - RIR. Si la persona dio RPE, se respeta.
    v_rpe := coalesce(nullif(v_set ->> 'rpe', '')::numeric, case when v_rir is null then null else greatest(1, 10 - v_rir) end);

    insert into public.set_logs
      (workout_id, exercise_id, set_number, reps, weight_kg, rir, rpe, duration_s, rest_s,
       load_value, load_unit, unit_label, load_kind, bodyweight_kg, note)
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
      nullif(left(v_set ->> 'note', 200), '')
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
    effective_sets = (select count(*) from public.set_logs s where s.workout_id = v_id and s.rir <= 3),
    inol = least(20, greatest(0, nullif(p_workout ->> 'inol', '')::numeric))
  where w.id = v_id;

  return v_id;
end;
$$;

revoke all on function public.log_workout(jsonb) from public, anon;
grant execute on function public.log_workout(jsonb) to authenticated;

-- ---------- Historial de series con la fecha REAL de la sesión ----------
-- set_logs.created_at es el momento en que se guardó la fila (en una importación, el día en que se
-- importó). Para ordenar la progresión se usa siempre la fecha del entrenamiento.
-- security_invoker: la vista respeta el RLS de set_logs y workout_logs (cada quien ve lo suyo).
create or replace view public.set_history
with (security_invoker = true) as
select
  s.id,
  s.workout_id,
  w.started_at,
  s.exercise_id,
  s.set_number,
  s.reps,
  s.load_value,
  s.load_unit,
  s.load_kind,
  s.weight_kg,
  s.rir
from public.set_logs s
join public.workout_logs w on w.id = s.workout_id
where w.finished_at is not null;

revoke all on public.set_history from anon;
grant select on public.set_history to authenticated;

notify pgrst, 'reload schema';

-- =====================================================================
-- Migración 016 (igual que migrations/016_progression_reports.sql)
-- =====================================================================
-- Progresión de cargas, informes semanales, metas y mediciones corporales.
-- Además: cada ejercicio de la rutina guarda su RIR objetivo, tempo y la justificación de por qué
-- se eligió; cada día guarda su objetivo.
-- Es seguro ejecutarla más de una vez. Reversa: migrations/down/016_progression_reports.down.sql

-- ---------- Rutinas: objetivo de la sesión y justificación de cada ejercicio ----------
alter table public.routine_days
  add column if not exists objective text check (objective is null or char_length(objective) <= 300);

alter table public.routine_exercises
  add column if not exists rir_min   smallint check (rir_min is null or rir_min between 0 and 6),
  add column if not exists rir_max   smallint,
  add column if not exists tempo     text check (tempo is null or char_length(tempo) <= 20),
  add column if not exists rationale text check (rationale is null or char_length(rationale) <= 600);

alter table public.routine_exercises drop constraint if exists routine_exercises_rir_check;
alter table public.routine_exercises add constraint routine_exercises_rir_check
  check (rir_max is null or (rir_min is not null and rir_max between rir_min and 6));

alter table public.routines
  add column if not exists shared_from    uuid references auth.users(id) on delete set null,
  add column if not exists shared_by_name text check (shared_by_name is null or char_length(shared_by_name) <= 120);

-- ---------- Recomendaciones de carga (la persona las acepta o rechaza; nunca se aplican solas) ----------
create table if not exists public.load_recommendations (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exercise_id     text not null references public.exercises(id) on delete cascade,
  week_start      date not null,
  action          text not null check (action in ('subir', 'mantener', 'bajar', 'progresar_reps', 'sin_datos')),
  current_value   numeric(7,2),
  suggested_value numeric(7,2),
  load_unit       text not null default 'kg' check (load_unit in ('kg', 'lb', 'nivel', 'placas', 'otro')),
  reason          text not null check (char_length(reason) <= 600),
  -- Datos concretos en los que se basó (series, repeticiones, RIR, regla aplicada).
  evidence        jsonb not null default '{}'::jsonb check (pg_column_size(evidence) < 8000),
  status          text not null default 'pendiente' check (status in ('pendiente', 'aceptada', 'rechazada')),
  decided_at      timestamptz,
  created_at      timestamptz not null default now(),
  unique (user_id, exercise_id, week_start)
);
create index if not exists load_recommendations_user_idx on public.load_recommendations (user_id, week_start desc);

alter table public.load_recommendations enable row level security;
drop policy if exists "propio" on public.load_recommendations;
create policy "propio" on public.load_recommendations
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------- Informe semanal (uno por persona y semana; calculado solo con registros reales) ----------
create table if not exists public.weekly_reports (
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  week_start   date not null,
  report       jsonb not null check (jsonb_typeof(report) = 'object' and pg_column_size(report) < 60000),
  generated_at timestamptz not null default now(),
  primary key (user_id, week_start),
  -- Las semanas empiezan en lunes.
  constraint weekly_reports_monday_check check (extract(isodow from week_start) = 1)
);

alter table public.weekly_reports enable row level security;
drop policy if exists "propio" on public.weekly_reports;
create policy "propio" on public.weekly_reports
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------- Metas con seguimiento ----------
create table if not exists public.fitness_goals (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind         text not null check (kind in ('peso_corporal', 'carga_ejercicio', 'repeticiones_ejercicio', 'entrenos_semana', 'medida')),
  exercise_id  text references public.exercises(id) on delete cascade,
  measure_kind text,
  title        text not null check (char_length(title) between 1 and 120),
  start_value  numeric(8,2),
  target_value numeric(8,2) not null,
  unit         text not null default 'kg' check (char_length(unit) <= 20),
  start_date   date not null default current_date,
  target_date  date,
  status       text not null default 'en_curso' check (status in ('en_curso', 'lograda', 'abandonada')),
  achieved_at  timestamptz,
  created_at   timestamptz not null default now(),
  constraint fitness_goals_exercise_check
    check ((kind in ('carga_ejercicio', 'repeticiones_ejercicio')) = (exercise_id is not null)),
  constraint fitness_goals_dates_check check (target_date is null or target_date >= start_date)
);
create index if not exists fitness_goals_user_idx on public.fitness_goals (user_id, status);

alter table public.fitness_goals enable row level security;
drop policy if exists "propio" on public.fitness_goals;
create policy "propio" on public.fitness_goals
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------- Mediciones corporales (una por día y tipo) ----------
create table if not exists public.body_measurements (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  measured_on date not null default current_date,
  kind        text not null check (kind in ('cintura', 'cadera', 'pecho', 'brazo', 'muslo', 'pantorrilla', 'cuello', 'grasa_pct', 'masa_muscular_kg')),
  value       numeric(6,2) not null check (value > 0 and value <= 400),
  created_at  timestamptz not null default now(),
  unique (user_id, measured_on, kind),
  constraint body_measurements_pct_check check (kind <> 'grasa_pct' or value <= 75)
);
create index if not exists body_measurements_user_idx on public.body_measurements (user_id, kind, measured_on desc);

alter table public.body_measurements enable row level security;
drop policy if exists "propio" on public.body_measurements;
create policy "propio" on public.body_measurements
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------- Rutinas: las funciones guardan también objetivo, RIR, tempo y justificación ----------
create or replace function public.insert_routine_exercise(p_day_id uuid, p_pos int, p_ex jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.routine_exercises
    (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds, notes, rir_min, rir_max, tempo, rationale)
  values (
    p_day_id,
    p_ex ->> 'exercise_id',
    p_pos,
    (p_ex ->> 'sets')::smallint,
    (p_ex ->> 'reps_min')::smallint,
    (p_ex ->> 'reps_max')::smallint,
    (p_ex ->> 'rest_seconds')::smallint,
    nullif(left(p_ex ->> 'notes', 300), ''),
    nullif(p_ex ->> 'rir_min', '')::smallint,
    nullif(p_ex ->> 'rir_max', '')::smallint,
    nullif(left(p_ex ->> 'tempo', 20), ''),
    nullif(left(p_ex ->> 'rationale', 600), '')
  );
end;
$$;
revoke all on function public.insert_routine_exercise(uuid, int, jsonb) from public, anon;
grant execute on function public.insert_routine_exercise(uuid, int, jsonb) to authenticated;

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

  insert into public.routines (name, goal, days_per_week, place, notes, is_active)
  values (
    left(p_routine ->> 'name', 120),
    p_routine ->> 'goal',
    (p_routine ->> 'days_per_week')::smallint,
    p_routine ->> 'place',
    left(p_routine ->> 'notes', 4000),
    true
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

create or replace function public.replace_day_exercises(
  p_day_id uuid,
  p_exercises jsonb,
  p_minutes integer default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ex jsonb;
  v_pos int := 0;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.routine_days d
    join public.routines r on r.id = d.routine_id
    where d.id = p_day_id and r.user_id = auth.uid()
  ) then
    raise exception 'Día no encontrado' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_exercises) <> 'array' or jsonb_array_length(p_exercises) > 15 then
    raise exception 'Cada día puede tener como máximo 15 ejercicios' using errcode = '22023';
  end if;

  delete from public.routine_exercises where day_id = p_day_id;

  for v_ex in select value from jsonb_array_elements(p_exercises) loop
    v_pos := v_pos + 1;
    perform public.insert_routine_exercise(p_day_id, v_pos, v_ex);
  end loop;

  if p_minutes is not null then
    update public.routine_days set estimated_minutes = least(300, greatest(0, p_minutes)) where id = p_day_id;
  end if;
end;
$$;

create or replace function public.swap_exercise(
  p_routine_id uuid,
  p_old_exercise text,
  p_new jsonb,
  p_reason text default 'no_me_gusta'
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if not exists (select 1 from public.routines where id = p_routine_id and user_id = auth.uid()) then
    raise exception 'Rutina no encontrada' using errcode = 'P0002';
  end if;
  if (p_new ->> 'exercise_id') = p_old_exercise then
    raise exception 'Es el mismo ejercicio' using errcode = '22023';
  end if;

  update public.routine_exercises re set
    exercise_id  = p_new ->> 'exercise_id',
    sets         = (p_new ->> 'sets')::smallint,
    reps_min     = (p_new ->> 'reps_min')::smallint,
    reps_max     = (p_new ->> 'reps_max')::smallint,
    rest_seconds = (p_new ->> 'rest_seconds')::smallint,
    notes        = nullif(left(p_new ->> 'notes', 300), ''),
    rir_min      = nullif(p_new ->> 'rir_min', '')::smallint,
    rir_max      = nullif(p_new ->> 'rir_max', '')::smallint,
    tempo        = nullif(left(p_new ->> 'tempo', 20), ''),
    rationale    = nullif(left(p_new ->> 'rationale', 600), '')
  from public.routine_days d
  where re.day_id = d.id
    and d.routine_id = p_routine_id
    and re.exercise_id = p_old_exercise;
  get diagnostics v_count = row_count;

  if v_count = 0 then
    raise exception 'El ejercicio no está en la rutina' using errcode = 'P0002';
  end if;

  insert into public.exercise_preferences (exercise_id, reason)
  values (p_old_exercise, coalesce(p_reason, 'no_me_gusta'))
  on conflict (user_id, exercise_id) do update set reason = excluded.reason, created_at = now();

  return v_count;
end;
$$;

revoke all on function public.save_routine(jsonb) from public, anon;
grant execute on function public.save_routine(jsonb) to authenticated;
revoke all on function public.replace_day_exercises(uuid, jsonb, integer) from public, anon;
grant execute on function public.replace_day_exercises(uuid, jsonb, integer) to authenticated;
revoke all on function public.swap_exercise(uuid, text, jsonb, text) from public, anon;
grant execute on function public.swap_exercise(uuid, text, jsonb, text) to authenticated;

notify pgrst, 'reload schema';

-- =====================================================================
-- Migración 017 (igual que migrations/017_partner.sql)
-- =====================================================================
-- Dos personas, dos perfiles independientes. Vínculo de pareja OPCIONAL para:
--   1. compartir una rutina (se copia la estructura; las cargas de cada quien salen de SU historial);
--   2. comparar un resumen semanal (solo si la otra persona activó compartirlo).
-- Nunca se exponen pesos, repeticiones ni series de la otra persona: RLS sigue siendo "cada quien lo
-- suyo" y estas funciones solo devuelven conteos agregados.
-- Es seguro ejecutarla más de una vez. Reversa: migrations/down/017_partner.down.sql

create table if not exists public.partner_links (
  id                     uuid primary key default gen_random_uuid(),
  requester_id           uuid not null references auth.users(id) on delete cascade,
  partner_id             uuid not null references auth.users(id) on delete cascade,
  status                 text not null default 'pendiente' check (status in ('pendiente', 'aceptada')),
  requester_shares_stats boolean not null default false,
  partner_shares_stats   boolean not null default false,
  created_at             timestamptz not null default now(),
  accepted_at            timestamptz,
  constraint partner_links_distinct check (requester_id <> partner_id)
);
-- Un solo vínculo por par, sin importar quién invitó.
create unique index if not exists partner_links_pair_idx
  on public.partner_links (least(requester_id, partner_id), greatest(requester_id, partner_id));
create index if not exists partner_links_partner_idx on public.partner_links (partner_id);

alter table public.partner_links enable row level security;
-- Solo lectura y borrado directos; crear y aceptar pasa por las funciones de abajo.
drop policy if exists "vinculo_lectura" on public.partner_links;
create policy "vinculo_lectura" on public.partner_links
  for select to authenticated
  using ((select auth.uid()) in (requester_id, partner_id));
drop policy if exists "vinculo_borrar" on public.partner_links;
create policy "vinculo_borrar" on public.partner_links
  for delete to authenticated
  using ((select auth.uid()) in (requester_id, partner_id));

-- ---------- Invitar por correo ----------
create or replace function public.invite_partner(p_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_other uuid;
  v_id uuid;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select id into v_other from auth.users where lower(email) = lower(trim(p_email)) limit 1;
  if v_other is null then
    raise exception 'No hay una cuenta con ese correo' using errcode = 'P0002';
  end if;
  if v_other = v_me then
    raise exception 'No puedes vincularte contigo' using errcode = '22023';
  end if;
  if exists (select 1 from public.partner_links where v_me in (requester_id, partner_id))
     or exists (select 1 from public.partner_links where v_other in (requester_id, partner_id)) then
    raise exception 'Ya existe un vínculo de pareja para alguna de las dos cuentas' using errcode = '23505';
  end if;
  insert into public.partner_links (requester_id, partner_id) values (v_me, v_other) returning id into v_id;
  return v_id;
end;
$$;

-- ---------- Aceptar o rechazar ----------
create or replace function public.respond_partner(p_link_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.partner_links where id = p_link_id and partner_id = auth.uid() and status = 'pendiente'
  ) then
    raise exception 'Invitación no encontrada' using errcode = 'P0002';
  end if;
  if p_accept then
    update public.partner_links set status = 'aceptada', accepted_at = now() where id = p_link_id;
  else
    delete from public.partner_links where id = p_link_id;
  end if;
end;
$$;

-- ---------- Activar o desactivar que la pareja vea MI resumen ----------
create or replace function public.set_partner_sharing(p_share boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  update public.partner_links set requester_shares_stats = p_share where requester_id = auth.uid();
  update public.partner_links set partner_shares_stats = p_share where partner_id = auth.uid();
end;
$$;

-- ---------- Mi vínculo (con el nombre de la otra persona) ----------
create or replace function public.my_partner()
returns table (
  link_id uuid,
  partner_user_id uuid,
  partner_name text,
  status text,
  i_invited boolean,
  i_share boolean,
  partner_shares boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    l.id,
    case when l.requester_id = auth.uid() then l.partner_id else l.requester_id end,
    coalesce(nullif(p.full_name, ''), 'Tu pareja'),
    l.status,
    l.requester_id = auth.uid(),
    case when l.requester_id = auth.uid() then l.requester_shares_stats else l.partner_shares_stats end,
    case when l.requester_id = auth.uid() then l.partner_shares_stats else l.requester_shares_stats end
  from public.partner_links l
  left join public.profiles p
    on p.id = case when l.requester_id = auth.uid() then l.partner_id else l.requester_id end
  where auth.uid() in (l.requester_id, l.partner_id);
$$;

-- ---------- Compartir una rutina: la otra persona recibe una COPIA inactiva ----------
-- Se copian ejercicios, series, repeticiones y descansos. No se copia ninguna carga: cada persona
-- parte de su propio historial y ajusta su copia libremente.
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
  v_new uuid;
  v_day record;
  v_new_day uuid;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if not exists (select 1 from public.routines where id = p_routine_id and user_id = v_me) then
    raise exception 'Rutina no encontrada' using errcode = 'P0002';
  end if;
  select case when requester_id = v_me then partner_id else requester_id end into v_other
  from public.partner_links
  where v_me in (requester_id, partner_id) and status = 'aceptada';
  if v_other is null then
    raise exception 'No tienes un vínculo de pareja aceptado' using errcode = 'P0002';
  end if;
  if (select count(*) from public.routines where user_id = v_other) >= 50 then
    raise exception 'La otra persona ya tiene demasiadas rutinas guardadas' using errcode = '22023';
  end if;
  select coalesce(nullif(full_name, ''), 'tu pareja') into v_name from public.profiles where id = v_me;

  insert into public.routines (user_id, name, goal, days_per_week, is_active, place, notes, shared_from, shared_by_name)
  select v_other, left(r.name || ' (compartida)', 120), r.goal, r.days_per_week, false, r.place,
         'Rutina compartida. Las cargas son tuyas: salen de tu propio historial.', v_me, v_name
  from public.routines r where r.id = p_routine_id
  returning id into v_new;

  for v_day in select * from public.routine_days where routine_id = p_routine_id order by day_index loop
    insert into public.routine_days (routine_id, day_index, name, estimated_minutes, objective)
    values (v_new, v_day.day_index, v_day.name, v_day.estimated_minutes, v_day.objective)
    returning id into v_new_day;

    insert into public.routine_exercises
      (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds, notes, rir_min, rir_max, tempo, rationale)
    select v_new_day, e.exercise_id, e.position, e.sets, e.reps_min, e.reps_max, e.rest_seconds, e.notes,
           e.rir_min, e.rir_max, e.tempo, e.rationale
    from public.routine_exercises e where e.day_id = v_day.id;
  end loop;

  return v_new;
end;
$$;

-- ---------- Resumen semanal de la pareja (solo agregados, solo si lo comparte) ----------
create or replace function public.partner_weekly_summary(p_weeks integer default 8)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_other uuid;
  v_shares boolean;
  v_from timestamptz;
  v_result jsonb;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select
    case when requester_id = v_me then partner_id else requester_id end,
    case when requester_id = v_me then partner_shares_stats else requester_shares_stats end
  into v_other, v_shares
  from public.partner_links
  where v_me in (requester_id, partner_id) and status = 'aceptada';

  if v_other is null then
    return jsonb_build_object('available', false, 'reason', 'sin_vinculo');
  end if;
  if not coalesce(v_shares, false) then
    return jsonb_build_object('available', false, 'reason', 'no_comparte');
  end if;

  v_from := date_trunc('week', now()) - make_interval(weeks => least(26, greatest(1, p_weeks)) - 1);

  select jsonb_build_object(
    'available', true,
    'weeks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'week_start', wk::date,
        'sessions', sessions,
        'minutes', minutes,
        'effective_sets', effective_sets
      ) order by wk)
      from (
        select date_trunc('week', w.started_at) as wk,
               count(*) as sessions,
               round(sum(extract(epoch from (w.finished_at - w.started_at)) - coalesce(w.paused_s, 0)) / 60) as minutes,
               coalesce(sum(w.effective_sets), 0) as effective_sets
        from public.workout_logs w
        where w.user_id = v_other and w.finished_at is not null and w.started_at >= v_from
        group by 1
      ) t
    ), '[]'::jsonb),
    'muscle_sets', coalesce((
      select jsonb_object_agg(muscle, sets)
      from (
        select e.primary_muscles[1] as muscle, count(*) as sets
        from public.set_logs s
        join public.workout_logs w on w.id = s.workout_id
        join public.exercises e on e.id = s.exercise_id
        where w.user_id = v_other and w.started_at >= date_trunc('week', now())
          and s.reps is not null and e.category not in ('stretching', 'cardio')
          and e.primary_muscles[1] is not null
        group by 1
      ) m
    ), '{}'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.invite_partner(text) from public, anon;
revoke all on function public.respond_partner(uuid, boolean) from public, anon;
revoke all on function public.set_partner_sharing(boolean) from public, anon;
revoke all on function public.my_partner() from public, anon;
revoke all on function public.share_routine_with_partner(uuid) from public, anon;
revoke all on function public.partner_weekly_summary(integer) from public, anon;
grant execute on function public.invite_partner(text) to authenticated;
grant execute on function public.respond_partner(uuid, boolean) to authenticated;
grant execute on function public.set_partner_sharing(boolean) to authenticated;
grant execute on function public.my_partner() to authenticated;
grant execute on function public.share_routine_with_partner(uuid) to authenticated;
grant execute on function public.partner_weekly_summary(integer) to authenticated;

notify pgrst, 'reload schema';

-- =====================================================================
-- Migración 018 (igual que migrations/018_audit_export.sql)
-- =====================================================================
-- Historial de modificaciones (auditoría), exportación e importación de los datos propios.
-- Es seguro ejecutarla más de una vez. Reversa: migrations/down/018_audit_export.down.sql

-- ---------- Historial de modificaciones ----------
-- Cada cambio o borrado de un registro ya guardado deja el valor anterior. Así nunca se pierde
-- qué se registró originalmente (ni se puede "reescribir" el historial sin dejar rastro).
create table if not exists public.audit_log (
  id         bigint generated always as identity primary key,
  owner_id   uuid,
  changed_by uuid,
  table_name text not null,
  row_id     text not null,
  action     text not null check (action in ('UPDATE', 'DELETE')),
  old_data   jsonb not null,
  new_data   jsonb,
  changed_at timestamptz not null default now()
);
create index if not exists audit_log_owner_idx on public.audit_log (owner_id, changed_at desc);
create index if not exists audit_log_row_idx on public.audit_log (table_name, row_id);

alter table public.audit_log enable row level security;
-- Solo lectura de lo propio. Nadie escribe directamente: solo el disparador.
drop policy if exists "propio_lectura" on public.audit_log;
create policy "propio_lectura" on public.audit_log
  for select to authenticated
  using (owner_id = (select auth.uid()));

-- TG_ARGV[0] = columna con el dueño ('user_id', 'id') o 'workout' para series (dueño del entrenamiento).
-- TG_ARGV[1] = columna que identifica la fila.
create or replace function public.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := case when tg_op = 'UPDATE' then to_jsonb(new) else null end;
  v_owner uuid;
begin
  if tg_op = 'UPDATE' and v_old = v_new then
    return new;
  end if;
  if tg_argv[0] = 'workout' then
    select user_id into v_owner from public.workout_logs where id = (v_old ->> 'workout_id')::uuid;
  else
    v_owner := (v_old ->> tg_argv[0])::uuid;
  end if;
  insert into public.audit_log (owner_id, changed_by, table_name, row_id, action, old_data, new_data)
  values (coalesce(v_owner, auth.uid()), auth.uid(), tg_table_name, v_old ->> tg_argv[1], tg_op, v_old, v_new);
  return coalesce(new, old);
end;
$$;
revoke all on function public.audit_row() from public, anon, authenticated;

do $$
declare
  t record;
begin
  for t in
    select * from (values
      ('set_logs',               'workout', 'id'),
      ('workout_logs',           'user_id', 'id'),
      ('body_metrics',           'user_id', 'id'),
      ('body_measurements',      'user_id', 'id'),
      ('exercise_load_settings', 'user_id', 'exercise_id'),
      ('fitness_goals',          'user_id', 'id'),
      ('load_recommendations',   'user_id', 'id'),
      ('health_profiles',        'user_id', 'user_id'),
      ('profiles',               'id',      'id')
    ) as x(tbl, owner_col, id_col)
  loop
    execute format('drop trigger if exists audit_%I on public.%I', t.tbl, t.tbl);
    execute format(
      'create trigger audit_%I after update or delete on public.%I for each row execute function public.audit_row(%L, %L)',
      t.tbl, t.tbl, t.owner_col, t.id_col
    );
  end loop;
end;
$$;

-- ---------- Exportar todos mis datos (JSON) ----------
-- SECURITY INVOKER: RLS garantiza que solo salen los datos de quien llama.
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
  return jsonb_build_object(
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
    'weekly_reports', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.week_start) from public.weekly_reports x where x.user_id = v_me), '[]'::jsonb)
  );
end;
$$;

-- ---------- Importar entrenamientos (de un respaldo JSON o de un CSV ya convertido) ----------
-- Cada entrenamiento se guarda con log_workout: mismas validaciones, y si ya existía (mismo
-- client_id) no se duplica. Los que traen ejercicios desconocidos o datos inválidos se rechazan
-- completos y se informa el motivo: nunca se guarda un entrenamiento "a medias".
create or replace function public.import_my_workouts(p_workouts jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_w jsonb;
  v_client uuid;
  v_day uuid;
  v_imported int := 0;
  v_skipped int := 0;
  v_rejected jsonb := '[]'::jsonb;
  v_n int := 0;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if jsonb_typeof(p_workouts) <> 'array' or jsonb_array_length(p_workouts) > 2000 then
    raise exception 'Se esperaba una lista de hasta 2000 entrenamientos' using errcode = '22023';
  end if;

  for v_w in select value from jsonb_array_elements(p_workouts) loop
    v_n := v_n + 1;
    begin
      -- Sin client_id se deriva uno estable de la fecha de inicio: importar dos veces no duplica.
      v_client := coalesce(
        nullif(v_w ->> 'client_id', '')::uuid,
        md5('dinovance-import:' || (v_w ->> 'started_at'))::uuid
      );
      if exists (select 1 from public.workout_logs where user_id = auth.uid() and (client_id = v_client or id = v_client)) then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      -- El día de rutina solo se conserva si es de una rutina propia que aún existe.
      v_day := nullif(v_w ->> 'routine_day_id', '')::uuid;
      if v_day is not null and not exists (
        select 1 from public.routine_days d join public.routines r on r.id = d.routine_id
        where d.id = v_day and r.user_id = auth.uid()
      ) then
        v_day := null;
      end if;
      perform public.log_workout(
        v_w || jsonb_build_object('client_id', v_client, 'routine_day_id', v_day, 'source', 'importado')
      );
      v_imported := v_imported + 1;
    exception when others then
      v_rejected := v_rejected || jsonb_build_object('index', v_n, 'started_at', v_w ->> 'started_at', 'error', sqlerrm);
    end;
  end loop;

  return jsonb_build_object('imported', v_imported, 'skipped_existing', v_skipped, 'rejected', v_rejected);
end;
$$;

revoke all on function public.export_my_data() from public, anon;
revoke all on function public.import_my_workouts(jsonb) from public, anon;
grant execute on function public.export_my_data() to authenticated;
grant execute on function public.import_my_workouts(jsonb) to authenticated;

notify pgrst, 'reload schema';

-- =====================================================================
-- Migración 019 (igual que migrations/019_sanitation.sql)
-- =====================================================================
-- Etapa 0 · Saneamiento: privilegios, auditoría sin datos sensibles, idempotencia de log_workout,
-- pareja sin enumeración de correos y guardado atómico del cuestionario.
-- Es seguro ejecutarla más de una vez. Reversa: migrations/down/019_sanitation.down.sql
--
-- Compatibilidad: solo agrega o reemplaza funciones con la MISMA firma; ninguna tabla ni columna
-- cambia. La app desplegada sigue funcionando: anon no tenía filas visibles (todas las políticas son
-- "to authenticated"), y log_workout, invite_partner y my_partner devuelven los mismos tipos.
--
-- ATENCIÓN · modifica datos existentes: la sección 2 anonimiza en audit_log los valores ya copiados
-- de health_profiles, injury_records, body_metrics, body_measurements y profiles (UPDATE, sin
-- DELETE). En producción eso altera filas reales del historial y no se puede revertir.

-- =====================================================================================
-- 1. Privilegios mínimos de los roles de la API
-- =====================================================================================
-- La protección de las filas es RLS, pero:
--  - anon no necesita NINGÚN privilegio en public: la app no lee nada sin sesión (login y registro
--    usan Supabase Auth; el perfil lo crea el disparador handle_new_user, SECURITY DEFINER).
--  - TRUNCATE no respeta RLS (vaciaría la tabla de todas las personas); REFERENCES y TRIGGER no los
--    usa la app.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all functions in schema public from anon;
-- EXECUTE por defecto a PUBLIC: las RPC tienen su GRANT explícito a authenticated; los disparadores
-- no necesitan EXECUTE para dispararse.
revoke execute on all functions in schema public from public;
revoke truncate, references, trigger on all tables in schema public from authenticated;
-- Catálogos (política "catalogo_lectura"), historial y registro de migraciones: solo lectura (o
-- nada) para la app. El historial lo escribe únicamente el disparador (SECURITY DEFINER).
do $$
declare
  t text;
begin
  for t in
    select distinct tablename from pg_policies where schemaname = 'public' and policyname = 'catalogo_lectura'
    union select 'audit_log' union select 'app_migrations'
  loop
    if to_regclass('public.' || quote_ident(t)) is not null then
      execute format('revoke insert, update, delete on public.%I from authenticated', t);
    end if;
  end loop;
end;
$$;
-- Las vistas son de solo lectura para la app.
revoke insert, update, delete on public.set_history, public.exercise_times, public.end_reason_stats,
  public.exercise_catalog from authenticated;

-- Objetos que se creen después (las migraciones corren como postgres).
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke all on functions from anon;
alter default privileges for role postgres in schema public revoke truncate, references, trigger on tables from authenticated;
-- EXECUTE a PUBLIC es un privilegio por defecto GLOBAL de Postgres: solo se puede quitar en global.
-- Efecto (comprobado): las funciones que postgres cree en CUALQUIER esquema (también pg_temp) ya no
-- son ejecutables por PUBLIC; en public, authenticated sigue recibiendo EXECUTE por el privilegio
-- por defecto del esquema. Las migraciones siguen haciendo "revoke ... from public, anon" y su
-- "grant ... to authenticated" explícitos.
alter default privileges for role postgres revoke execute on functions from public;
-- Los privilegios por defecto de supabase_admin (rol de la plataforma) no los puede cambiar
-- postgres; ninguna migración crea objetos con ese rol.

-- =====================================================================================
-- 2. Historial de modificaciones (audit_log) sin copias de datos sensibles
-- =====================================================================================
-- En salud, lesiones, peso, medidas y datos personales del perfil solo se registran METADATOS:
-- operación, tabla, fila, fecha, quién y NOMBRES de las columnas cambiadas; nunca los valores.
-- En el resto (series, entrenamientos, cargas, metas) se conserva el valor anterior y el nuevo.
-- TG_ARGV[0] = columna con el dueño ('user_id', 'id') o 'workout' (dueño del entrenamiento).
-- TG_ARGV[1] = columna que identifica la fila.
-- TG_ARGV[2] (opcional) = 'meta' (solo metadatos) o lista de columnas sensibles separadas por comas:
--   esas columnas se quitan de old_data y new_data y sus NOMBRES (si cambiaron) quedan en
--   old_data.redacted_columns. El resto de columnas conserva su valor (corregir un registro).
create or replace function public.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := case when tg_op = 'UPDATE' then to_jsonb(new) else null end;
  v_meta boolean := tg_nargs > 2 and tg_argv[2] = 'meta';
  v_cols text[] := case when tg_nargs > 2 and tg_argv[2] <> 'meta' then string_to_array(tg_argv[2], ',') end;
  v_owner uuid;
  v_changed jsonb;
begin
  if tg_op = 'UPDATE' and v_old = v_new then
    return new;
  end if;
  if tg_argv[0] = 'workout' then
    select user_id into v_owner from public.workout_logs where id = (v_old ->> 'workout_id')::uuid;
    -- El entrenamiento padre se borró en la misma sentencia (cascada). Por la API solo puede
    -- hacerlo su dueña (RLS), así que se atribuye a quien llama SOLO si es una petición de la app.
    if v_owner is null and current_setting('role', true) = 'authenticated' then
      v_owner := auth.uid();
    end if;
  else
    v_owner := (v_old ->> tg_argv[0])::uuid;
  end if;
  -- Sin una dueña que exista no se registra nada. Así, al borrar una cuenta, la cascada no vuelve
  -- a escribir su historial (que se borra por la clave foránea audit_log_owner_fkey) ni se atribuye
  -- a otra persona.
  if v_owner is null or not exists (select 1 from auth.users u where u.id = v_owner) then
    return coalesce(new, old);
  end if;
  if v_meta then
    select coalesce(jsonb_agg(k order by k), '[]'::jsonb) into v_changed
    from jsonb_object_keys(v_old) as k
    where tg_op = 'DELETE' or (v_old -> k) is distinct from (v_new -> k);
    v_old := jsonb_build_object('redacted', true, 'changed_columns', v_changed);
    v_new := null;
  elsif v_cols is not null then
    select coalesce(jsonb_agg(k order by k), '[]'::jsonb) into v_changed
    from unnest(v_cols) as k
    where v_old ? k and (tg_op = 'DELETE' or (v_old -> k) is distinct from (v_new -> k));
    v_old := (v_old - v_cols) || jsonb_build_object('redacted_columns', v_changed);
    v_new := v_new - v_cols;
  end if;
  insert into public.audit_log (owner_id, changed_by, table_name, row_id, action, old_data, new_data)
  values (v_owner, auth.uid(), tg_table_name, (to_jsonb(old)) ->> tg_argv[1], tg_op, v_old, v_new);
  return coalesce(new, old);
end;
$$;
revoke all on function public.audit_row() from public, anon, authenticated;

-- Disparadores de las tablas sensibles: solo metadatos (las lesiones se auditan desde ahora).
do $$
declare
  t record;
begin
  for t in
    select * from (values
      ('health_profiles',   'user_id', 'user_id'),
      ('injury_records',    'user_id', 'id'),
      ('body_metrics',      'user_id', 'id'),
      ('body_measurements', 'user_id', 'id'),
      ('profiles',          'id',      'id')
    ) as x(tbl, owner_col, id_col)
  loop
    execute format('drop trigger if exists audit_%I on public.%I', t.tbl, t.tbl);
    execute format(
      'create trigger audit_%I after update or delete on public.%I for each row execute function public.audit_row(%L, %L, %L)',
      t.tbl, t.tbl, t.owner_col, t.id_col, 'meta'
    );
  end loop;
end;
$$;

-- Disparadores con ocultación POR COLUMNA: se conserva lo que sirve para corregir un registro
-- (repeticiones, cargas, fechas) y se quitan peso corporal, notas, estado declarado y molestias, y
-- los valores de las metas (pueden ser peso o medidas corporales).
do $$
declare
  t record;
begin
  for t in
    select * from (values
      ('set_logs',      'workout', 'id', 'bodyweight_kg,note'),
      ('workout_logs',  'user_id', 'id', 'readiness,fatigue,discomfort_areas,discomfort_note,notes'),
      ('fitness_goals', 'user_id', 'id', 'start_value,target_value')
    ) as x(tbl, owner_col, id_col, cols)
  loop
    execute format('drop trigger if exists audit_%I on public.%I', t.tbl, t.tbl);
    execute format(
      'create trigger audit_%I after update or delete on public.%I for each row execute function public.audit_row(%L, %L, %L)',
      t.tbl, t.tbl, t.owner_col, t.id_col, t.cols
    );
  end loop;
end;
$$;

-- Al borrar una cuenta se borra su historial (clave foránea con cascada, declarativa: no depende de
-- ningún disparador en el esquema auth). NOT VALID: no se comprueban filas antiguas de cuentas ya
-- borradas; ver "Retención del historial" en README.md para revisarlas y validar la restricción.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'audit_log_owner_fkey' and conrelid = 'public.audit_log'::regclass
  ) then
    alter table public.audit_log
      add constraint audit_log_owner_fkey foreign key (owner_id) references auth.users(id) on delete cascade not valid;
  end if;
end;
$$;

-- Limpieza de lo ya registrado: se reemplazan los VALORES por los nombres de las columnas
-- cambiadas. Solo esas cinco tablas y solo las filas aún sin anonimizar (idempotente).
update public.audit_log a
set old_data = jsonb_build_object(
      'redacted', true,
      'changed_columns', coalesce((
        select jsonb_agg(k order by k)
        from jsonb_object_keys(a.old_data) as k
        where a.action = 'DELETE' or (a.old_data -> k) is distinct from (a.new_data -> k)
      ), '[]'::jsonb)
    ),
    new_data = null
where a.table_name in ('health_profiles', 'injury_records', 'body_metrics', 'body_measurements', 'profiles')
  and not (a.old_data ? 'redacted');

-- Lo mismo por columna en series, entrenamientos y metas ya registrados (también filas sin dueño).
with cfg(tbl, cols) as (values
  ('set_logs',      array['bodyweight_kg', 'note']),
  ('workout_logs',  array['readiness', 'fatigue', 'discomfort_areas', 'discomfort_note', 'notes']),
  ('fitness_goals', array['start_value', 'target_value'])
)
update public.audit_log a
set old_data = (a.old_data - cfg.cols) || jsonb_build_object(
      'redacted_columns', coalesce(a.old_data -> 'redacted_columns', '[]'::jsonb) || coalesce((
        select jsonb_agg(k order by k) from unnest(cfg.cols) as k
        where a.old_data ? k and (a.action = 'DELETE' or (a.old_data -> k) is distinct from (a.new_data -> k))
      ), '[]'::jsonb)),
    new_data = case when a.new_data is null then null else a.new_data - cfg.cols end
from cfg
where a.table_name = cfg.tbl
  and (a.old_data ?| cfg.cols or coalesce(a.new_data ?| cfg.cols, false));

-- Retención: borra las entradas más antiguas que p_keep (por defecto 13 meses). NO está
-- programada: la ejecuta a mano un administrador (ver "Retención del historial" en README.md). Nunca la app.
create or replace function public.purge_audit_log(p_keep interval default interval '13 months')
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_deleted bigint;
begin
  if p_keep is null or p_keep < interval '30 days' then
    raise exception 'La retención mínima es de 30 días' using errcode = '22023';
  end if;
  delete from public.audit_log where changed_at < now() - p_keep;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
revoke all on function public.purge_audit_log(interval) from public, anon, authenticated;

-- =====================================================================================
-- 3. log_workout: idempotente también ante dos envíos simultáneos del mismo client_id
-- =====================================================================================
-- Igual que en la 015, salvo el insert: ON CONFLICT sobre (user_id, client_id) devuelve el id del
-- entrenamiento que ya se guardó en lugar de fallar con 23505.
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
  if jsonb_typeof(coalesce(p_workout -> 'sets', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_workout -> 'sets', '[]'::jsonb)) > 300
     or jsonb_array_length(coalesce(p_workout -> 'ratings', '[]'::jsonb)) > 50 then
    raise exception 'Datos no válidos' using errcode = '22023';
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
    client_id, readiness, fatigue, discomfort_areas, discomfort_note, source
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
    case when p_workout ->> 'source' = 'importado' then 'importado' else 'app' end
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
    -- Solo kg y lb tienen equivalencia en kilos. Un nivel o una placa NO se convierte.
    v_kg := case v_unit when 'kg' then v_value when 'lb' then round(v_value * 0.45359237, 2) else null end;
    v_rir := nullif(v_set ->> 'rir', '')::smallint;
    -- Escala RPE basada en RIR (Zourdos et al., 2016): RPE = 10 - RIR. Si la persona dio RPE, se respeta.
    v_rpe := coalesce(nullif(v_set ->> 'rpe', '')::numeric, case when v_rir is null then null else greatest(1, 10 - v_rir) end);

    insert into public.set_logs
      (workout_id, exercise_id, set_number, reps, weight_kg, rir, rpe, duration_s, rest_s,
       load_value, load_unit, unit_label, load_kind, bodyweight_kg, note)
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
      nullif(left(v_set ->> 'note', 200), '')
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
    effective_sets = (select count(*) from public.set_logs s where s.workout_id = v_id and s.rir <= 3),
    inol = least(20, greatest(0, nullif(p_workout ->> 'inol', '')::numeric))
  where w.id = v_id;

  return v_id;
end;
$$;
revoke all on function public.log_workout(jsonb) from public, anon;
grant execute on function public.log_workout(jsonb) to authenticated;

-- =====================================================================================
-- 4. Pareja: sin enumeración de correos ni datos antes de aceptar
-- =====================================================================================
-- Misma respuesta (un id) exista o no una cuenta libre con ese correo: la invitación solo se crea
-- si existe y ninguna de las dos tiene vínculo. Los únicos errores dependen de quien invita (sin
-- sesión, su propio correo, ya tiene un vínculo). Firma sin cambios.
create or replace function public.invite_partner(p_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email, '')));
  v_other uuid;
  v_id uuid;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if v_email = '' or char_length(v_email) > 254 then
    raise exception 'Correo no válido' using errcode = '22023';
  end if;
  if exists (select 1 from auth.users where id = v_me and lower(email) = v_email) then
    raise exception 'No puedes vincularte contigo' using errcode = '22023';
  end if;
  if exists (select 1 from public.partner_links where v_me in (requester_id, partner_id)) then
    raise exception 'Ya tienes un vínculo de pareja' using errcode = '23505';
  end if;
  select id into v_other from auth.users where lower(email) = v_email limit 1;
  if v_other is null or exists (select 1 from public.partner_links where v_other in (requester_id, partner_id)) then
    return gen_random_uuid();
  end if;
  insert into public.partner_links (requester_id, partner_id) values (v_me, v_other) returning id into v_id;
  return v_id;
end;
$$;

-- Mientras la invitación que YO envié está pendiente no se revela quién es la otra persona (ni su
-- nombre ni su id). Quien recibe la invitación sí ve el nombre de quien invita. Firma sin cambios.
create or replace function public.my_partner()
returns table (
  link_id uuid,
  partner_user_id uuid,
  partner_name text,
  status text,
  i_invited boolean,
  i_share boolean,
  partner_shares boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    l.id,
    case
      when l.status = 'pendiente' and l.requester_id = auth.uid() then null
      when l.requester_id = auth.uid() then l.partner_id
      else l.requester_id
    end,
    case
      when l.status = 'pendiente' and l.requester_id = auth.uid() then 'Invitación pendiente'
      else coalesce(nullif(p.full_name, ''), 'Tu pareja')
    end,
    l.status,
    l.requester_id = auth.uid(),
    case when l.requester_id = auth.uid() then l.requester_shares_stats else l.partner_shares_stats end,
    case when l.requester_id = auth.uid() then l.partner_shares_stats else l.requester_shares_stats end
  from public.partner_links l
  left join public.profiles p
    on p.id = case when l.requester_id = auth.uid() then l.partner_id else l.requester_id end
  where auth.uid() in (l.requester_id, l.partner_id);
$$;

-- Lectura directa de la tabla (API REST): sin la columna partner_id. Quien invita no puede saber
-- por la tabla a quién invitó mientras no acepte; nombres e ids salen solo de my_partner(). La
-- cancelación sigue siendo un DELETE por id (RLS "vinculo_borrar").
revoke select on public.partner_links from authenticated;
grant select (id, requester_id, status, requester_shares_stats, partner_shares_stats, created_at, accepted_at)
  on public.partner_links to authenticated;

revoke all on function public.invite_partner(text) from public, anon;
revoke all on function public.my_partner() from public, anon;
grant execute on function public.invite_partner(text) to authenticated;
grant execute on function public.my_partner() to authenticated;

-- =====================================================================================
-- 5. Cuestionario de salud: guardado atómico (perfil de salud + lesiones en una transacción)
-- =====================================================================================
-- SECURITY INVOKER: RLS sigue aplicando ("propio"). El dueño es SIEMPRE auth.uid(); cualquier
-- user_id del payload se ignora. Las claves ausentes de p_health no se tocan al actualizar (igual
-- que el upsert de PostgREST que reemplaza).
--
-- Contrato:
--   save_onboarding(p_health jsonb, p_injuries jsonb default null) returns void
--   p_health   objeto con columnas de health_profiles (salvo user_id y consent_at, que fija el
--              servidor). Tipos: texto o null; listas de textos (máx. 30, cada uno <= 100);
--              place_equipment, strength_marks y muscle_frequency objetos; days_per_week y
--              session_minutes números; booleanos para has_medical_condition y consent_health_data.
--   p_injuries null u omitido: NO toca las lesiones guardadas. Una lista (aunque sea vacía)
--              REEMPLAZA la lista completa: máx. 30 de {body_area, kind, status, year, description};
--              year entero entre 1950 y el año actual o null; description <= 300.
--   Errores: 42501 sin sesión; 22023 tipos o tamaños no válidos; 22P02 número mal formado;
--            23514 valores fuera de los permitidos (CHECK); 23503 zona corporal inexistente.
--   consent_health_data: se guarda lo que envía la app (hoy siempre true). Decisión pendiente del
--   propietario: exigir true para guardar datos de salud.
create or replace function public.save_onboarding(p_health jsonb, p_injuries jsonb default null)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_key text;
  v_type text;
  v_inj jsonb;
  v_year numeric;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if p_health is null or jsonb_typeof(p_health) <> 'object' or pg_column_size(p_health) > 20000 then
    raise exception 'Cuestionario no válido' using errcode = '22023';
  end if;
  if p_injuries is not null and (jsonb_typeof(p_injuries) <> 'array' or jsonb_array_length(p_injuries) > 30) then
    raise exception 'Lista de lesiones no válida' using errcode = '22023';
  end if;

  -- Tipos de cada campo (null siempre se acepta; los CHECK de la tabla validan los valores).
  for v_key, v_type in
    select * from (values
      ('experience', 'string'), ('days_per_week', 'number'), ('session_minutes', 'number'),
      ('places', 'array'), ('goal', 'string'), ('secondary_goals', 'array'), ('focus_areas', 'array'),
      ('goal_detail', 'string'), ('sports', 'array'), ('training_styles', 'array'),
      ('training_styles_other', 'string'), ('place_equipment', 'object'), ('last_trained', 'string'),
      ('past_activities', 'array'), ('activity_level', 'string'), ('sleep_hours', 'string'),
      ('pregnancy_status', 'string'), ('training_approach', 'string'), ('nutrition_phase', 'string'),
      ('stress_level', 'string'), ('strength_marks', 'object'), ('muscle_frequency', 'object'),
      ('has_medical_condition', 'boolean'), ('medical_notes', 'string'), ('consent_health_data', 'boolean')
    ) as x(k, t)
  loop
    if jsonb_typeof(p_health -> v_key) not in (v_type, 'null') then
      raise exception 'Campo no válido: %', v_key using errcode = '22023';
    end if;
    if v_type = 'array' and jsonb_typeof(p_health -> v_key) = 'array' and (
      jsonb_array_length(p_health -> v_key) > 30
      or exists (
        select 1 from jsonb_array_elements(p_health -> v_key) as e
        where jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') > 100
      )
    ) then
      raise exception 'Lista no válida: %', v_key using errcode = '22023';
    end if;
  end loop;
  if pg_column_size(p_health -> 'place_equipment') > 8000 then
    raise exception 'Equipamiento no válido' using errcode = '22023';
  end if;

  insert into public.health_profiles as h (
    user_id, experience, days_per_week, session_minutes, places, goal, secondary_goals, focus_areas,
    goal_detail, sports, training_styles, training_styles_other, place_equipment, last_trained,
    past_activities, activity_level, sleep_hours, pregnancy_status, training_approach, nutrition_phase,
    stress_level, strength_marks, muscle_frequency, has_medical_condition, medical_notes,
    consent_health_data, consent_at
  )
  values (
    v_me,
    p_health ->> 'experience',
    (p_health ->> 'days_per_week')::smallint,
    (p_health ->> 'session_minutes')::smallint,
    array(select jsonb_array_elements_text(coalesce(p_health -> 'places', '[]'))),
    p_health ->> 'goal',
    array(select jsonb_array_elements_text(coalesce(p_health -> 'secondary_goals', '[]'))),
    array(select jsonb_array_elements_text(coalesce(p_health -> 'focus_areas', '[]'))),
    p_health ->> 'goal_detail',
    array(select jsonb_array_elements_text(coalesce(p_health -> 'sports', '[]'))),
    array(select jsonb_array_elements_text(coalesce(p_health -> 'training_styles', '[]'))),
    p_health ->> 'training_styles_other',
    coalesce(nullif(p_health -> 'place_equipment', 'null'), '{}'::jsonb),
    p_health ->> 'last_trained',
    array(select jsonb_array_elements_text(coalesce(p_health -> 'past_activities', '[]'))),
    p_health ->> 'activity_level',
    p_health ->> 'sleep_hours',
    coalesce(p_health ->> 'pregnancy_status', 'no'),
    p_health ->> 'training_approach',
    p_health ->> 'nutrition_phase',
    p_health ->> 'stress_level',
    coalesce(nullif(p_health -> 'strength_marks', 'null'), '{}'::jsonb),
    coalesce(nullif(p_health -> 'muscle_frequency', 'null'), '{}'::jsonb),
    coalesce((p_health ->> 'has_medical_condition')::boolean, false),
    p_health ->> 'medical_notes',
    coalesce((p_health ->> 'consent_health_data')::boolean, false),
    now()
  )
  on conflict (user_id) do update set
    experience            = case when p_health ? 'experience' then excluded.experience else h.experience end,
    days_per_week         = case when p_health ? 'days_per_week' then excluded.days_per_week else h.days_per_week end,
    session_minutes       = case when p_health ? 'session_minutes' then excluded.session_minutes else h.session_minutes end,
    places                = case when p_health ? 'places' then excluded.places else h.places end,
    goal                  = case when p_health ? 'goal' then excluded.goal else h.goal end,
    secondary_goals       = case when p_health ? 'secondary_goals' then excluded.secondary_goals else h.secondary_goals end,
    focus_areas           = case when p_health ? 'focus_areas' then excluded.focus_areas else h.focus_areas end,
    goal_detail           = case when p_health ? 'goal_detail' then excluded.goal_detail else h.goal_detail end,
    sports                = case when p_health ? 'sports' then excluded.sports else h.sports end,
    training_styles       = case when p_health ? 'training_styles' then excluded.training_styles else h.training_styles end,
    training_styles_other = case when p_health ? 'training_styles_other' then excluded.training_styles_other else h.training_styles_other end,
    place_equipment       = case when p_health ? 'place_equipment' then excluded.place_equipment else h.place_equipment end,
    last_trained          = case when p_health ? 'last_trained' then excluded.last_trained else h.last_trained end,
    past_activities       = case when p_health ? 'past_activities' then excluded.past_activities else h.past_activities end,
    activity_level        = case when p_health ? 'activity_level' then excluded.activity_level else h.activity_level end,
    sleep_hours           = case when p_health ? 'sleep_hours' then excluded.sleep_hours else h.sleep_hours end,
    pregnancy_status      = case when p_health ? 'pregnancy_status' then excluded.pregnancy_status else h.pregnancy_status end,
    training_approach     = case when p_health ? 'training_approach' then excluded.training_approach else h.training_approach end,
    nutrition_phase       = case when p_health ? 'nutrition_phase' then excluded.nutrition_phase else h.nutrition_phase end,
    stress_level          = case when p_health ? 'stress_level' then excluded.stress_level else h.stress_level end,
    strength_marks        = case when p_health ? 'strength_marks' then excluded.strength_marks else h.strength_marks end,
    muscle_frequency      = case when p_health ? 'muscle_frequency' then excluded.muscle_frequency else h.muscle_frequency end,
    has_medical_condition = case when p_health ? 'has_medical_condition' then excluded.has_medical_condition else h.has_medical_condition end,
    medical_notes         = case when p_health ? 'medical_notes' then excluded.medical_notes else h.medical_notes end,
    consent_health_data   = case when p_health ? 'consent_health_data' then excluded.consent_health_data else h.consent_health_data end,
    consent_at            = excluded.consent_at;

  -- Lesiones y cirugías: sin lista no se tocan; con lista se reemplaza completa.
  if p_injuries is null then
    return;
  end if;
  for v_inj in select value from jsonb_array_elements(p_injuries) loop
    if jsonb_typeof(v_inj) <> 'object'
       or jsonb_typeof(v_inj -> 'body_area') is distinct from 'string'
       or jsonb_typeof(v_inj -> 'kind') is distinct from 'string'
       or jsonb_typeof(v_inj -> 'status') not in ('string', 'null')
       or jsonb_typeof(v_inj -> 'year') not in ('number', 'null')
       or jsonb_typeof(v_inj -> 'description') not in ('string', 'null')
       or char_length(v_inj ->> 'description') > 300 then
      raise exception 'Lesión no válida' using errcode = '22023';
    end if;
    v_year := (v_inj ->> 'year')::numeric;
    if v_year is not null and (v_year <> trunc(v_year) or v_year < 1950 or v_year > extract(year from now())) then
      raise exception 'Año de la lesión no válido' using errcode = '22023';
    end if;
  end loop;
  delete from public.injury_records where user_id = v_me;
  insert into public.injury_records (user_id, body_area, kind, status, year, description)
  select v_me, i ->> 'body_area', i ->> 'kind', coalesce(i ->> 'status', 'activa'),
         (i ->> 'year')::smallint, nullif(trim(i ->> 'description'), '')
  from jsonb_array_elements(p_injuries) as i;
end;
$$;

revoke all on function public.save_onboarding(jsonb, jsonb) from public, anon;
grant execute on function public.save_onboarding(jsonb, jsonb) to authenticated;

notify pgrst, 'reload schema';

-- ========== 020_safety_validation.sql (núcleo de seguridad) ==========
-- Núcleo de seguridad en la base (ADR-002). Es seguro ejecutarla más de una vez.
-- Reversa: migrations/down/020_safety_validation.down.sql
--
-- Agrega: tabla public.safety_rules (catálogo de contraindicaciones, GENERADO desde
-- src/app/core/safety/contraindications.ts), función public.exercise_block_reasons(text) y la
-- comprobación en insert_routine_exercise (la usan save_routine y replace_day_exercises) y en
-- swap_exercise. Mismas firmas, mismo modo (SECURITY INVOKER) y mismas validaciones previas.
--
-- Compatibilidad: solo agrega objetos y endurece dos funciones existentes; la app desplegada sigue
-- funcionando, salvo que intente guardar un ejercicio contraindicado para la persona (antes pasaba, ahora
-- falla con 'CONTRA_LESION: ...'). No modifica ni borra datos. Sin pérdida de datos.
-- (La tabla se llama safety_rules y no exercise_contraindications porque esa ya existe, con otro uso.)

-- ---------- Catálogo de reglas ----------
create table if not exists public.safety_rules (
  rule  text not null check (rule in ('lesion', 'embarazo', 'posparto', 'riesgo_alto')),
  area  text not null default '',
  kind  text not null check (kind in ('musculo', 'musculo_cirugia', 'musculo_primario', 'categoria', 'patron',
                                      'nombre_regex', 'instruccion_regex', 'equipo_pecho', 'patron_pecho')),
  value text not null,
  primary key (rule, area, kind, value)
);
alter table public.safety_rules enable row level security;
drop policy if exists "catalogo_lectura" on public.safety_rules;
create policy "catalogo_lectura" on public.safety_rules for select to authenticated using (true);
revoke all on public.safety_rules from public, anon;
revoke insert, update, delete, truncate, references, trigger on public.safety_rules from authenticated;
grant select on public.safety_rules to authenticated;

-- BEGIN GENERATED safety_rules (scripts/build-safety-sql.mjs; no editar a mano)
insert into public.safety_rules (rule, area, kind, value) values
  ('lesion', 'abdomen', 'musculo', 'abdominals'),
  ('lesion', 'abdomen', 'patron', 'flexion_columna'),
  ('lesion', 'abdomen', 'patron', 'core_estabilidad'),
  ('lesion', 'abdomen', 'patron', 'flexion_cadera'),
  ('lesion', 'abdomen', 'nombre_regex', 'sit-up|situp|crunch|plank|leg raise|twist|woodchop'),
  ('lesion', 'cadera', 'musculo', 'glutes'),
  ('lesion', 'cadera', 'musculo', 'abductors'),
  ('lesion', 'cadera', 'musculo', 'adductors'),
  ('lesion', 'cadera', 'musculo_cirugia', 'hamstrings'),
  ('lesion', 'cadera', 'musculo_cirugia', 'quadriceps'),
  ('lesion', 'cadera', 'categoria', 'plyometrics'),
  ('lesion', 'cadera', 'categoria', 'olympic weightlifting'),
  ('lesion', 'cadera', 'categoria', 'strongman'),
  ('lesion', 'cadera', 'patron', 'dominante_cadera'),
  ('lesion', 'cadera', 'patron', 'dominante_rodilla'),
  ('lesion', 'cadera', 'patron', 'aduccion_cadera'),
  ('lesion', 'cadera', 'patron', 'abduccion_cadera'),
  ('lesion', 'cadera', 'patron', 'flexion_cadera'),
  ('lesion', 'cadera', 'nombre_regex', 'squat|lunge|deadlift|hip|jump|sprint|abduct|adduct|good morning'),
  ('lesion', 'codo', 'musculo', 'biceps'),
  ('lesion', 'codo', 'musculo', 'triceps'),
  ('lesion', 'codo', 'musculo_cirugia', 'forearms'),
  ('lesion', 'codo', 'categoria', 'strongman'),
  ('lesion', 'codo', 'patron', 'flexion_codo'),
  ('lesion', 'codo', 'patron', 'extension_codo'),
  ('lesion', 'codo', 'nombre_regex', 'skull|french|extension|\ydips?\y|chin|close-grip|preacher'),
  ('lesion', 'cuello', 'musculo', 'neck'),
  ('lesion', 'cuello', 'musculo_cirugia', 'traps'),
  ('lesion', 'cuello', 'categoria', 'olympic weightlifting'),
  ('lesion', 'cuello', 'categoria', 'strongman'),
  ('lesion', 'cuello', 'patron', 'elevacion_escapular'),
  ('lesion', 'cuello', 'nombre_regex', 'neck|shrug|behind the neck|bridge|headstand'),
  ('lesion', 'espalda_alta', 'musculo', 'middle back'),
  ('lesion', 'espalda_alta', 'musculo', 'lats'),
  ('lesion', 'espalda_alta', 'musculo_cirugia', 'traps'),
  ('lesion', 'espalda_baja', 'musculo', 'lower back'),
  ('lesion', 'espalda_baja', 'musculo_cirugia', 'hamstrings'),
  ('lesion', 'espalda_baja', 'musculo_cirugia', 'glutes'),
  ('lesion', 'espalda_baja', 'musculo_cirugia', 'abdominals'),
  ('lesion', 'espalda_baja', 'categoria', 'olympic weightlifting'),
  ('lesion', 'espalda_baja', 'categoria', 'powerlifting'),
  ('lesion', 'espalda_baja', 'categoria', 'strongman'),
  ('lesion', 'espalda_baja', 'patron', 'dominante_cadera'),
  ('lesion', 'espalda_baja', 'patron', 'extension_columna'),
  ('lesion', 'espalda_baja', 'patron', 'flexion_columna'),
  ('lesion', 'espalda_baja', 'nombre_regex', 'deadlift|good morning|bent over|bent-over|t-bar|long bar|hyperextension|back extension|clean|snatch|superman|stiff|romanian|sit-up|situp|barbell.*(row|lunge|squat)|walking lunge|hip thrust|glute bridge'),
  ('lesion', 'hombro', 'musculo', 'shoulders'),
  ('lesion', 'hombro', 'musculo_cirugia', 'chest'),
  ('lesion', 'hombro', 'musculo_cirugia', 'lats'),
  ('lesion', 'hombro', 'musculo_cirugia', 'traps'),
  ('lesion', 'hombro', 'musculo_cirugia', 'triceps'),
  ('lesion', 'hombro', 'categoria', 'olympic weightlifting'),
  ('lesion', 'hombro', 'categoria', 'strongman'),
  ('lesion', 'hombro', 'patron', 'empuje_vertical'),
  ('lesion', 'hombro', 'nombre_regex', 'overhead|behind the neck|snatch|jerk|military|arnold|upright row|push press|handstand|\ydips?\y|plank|push-?up'),
  ('lesion', 'muneca', 'musculo', 'forearms'),
  ('lesion', 'muneca', 'musculo_cirugia', 'biceps'),
  ('lesion', 'muneca', 'musculo_cirugia', 'triceps'),
  ('lesion', 'muneca', 'categoria', 'olympic weightlifting'),
  ('lesion', 'muneca', 'categoria', 'strongman'),
  ('lesion', 'muneca', 'patron', 'antebrazo_agarre'),
  ('lesion', 'muneca', 'nombre_regex', 'push-up|pushup|handstand|clean|snatch|wrist|plank|front squat'),
  ('lesion', 'pecho', 'musculo', 'chest'),
  ('lesion', 'rodilla', 'musculo', 'quadriceps'),
  ('lesion', 'rodilla', 'musculo_cirugia', 'hamstrings'),
  ('lesion', 'rodilla', 'musculo_cirugia', 'calves'),
  ('lesion', 'rodilla', 'categoria', 'plyometrics'),
  ('lesion', 'rodilla', 'categoria', 'olympic weightlifting'),
  ('lesion', 'rodilla', 'categoria', 'strongman'),
  ('lesion', 'rodilla', 'patron', 'dominante_rodilla'),
  ('lesion', 'rodilla', 'patron', 'extension_rodilla'),
  ('lesion', 'rodilla', 'nombre_regex', 'squat|lunge|jump|leg extension|leg press|hack|step-up|step ups|sprint|pistol|box|hop|jogging|running|stairmaster|step mill'),
  ('lesion', 'tobillo', 'musculo', 'calves'),
  ('lesion', 'tobillo', 'categoria', 'plyometrics'),
  ('lesion', 'tobillo', 'categoria', 'olympic weightlifting'),
  ('lesion', 'tobillo', 'categoria', 'strongman'),
  ('lesion', 'tobillo', 'patron', 'flexion_plantar'),
  ('lesion', 'tobillo', 'patron', 'flexion_dorsal'),
  ('lesion', 'tobillo', 'patron', 'eversion_tobillo'),
  ('lesion', 'tobillo', 'nombre_regex', 'jump|sprint|calf|hop|skip|run|jog|box|lunge|stairmaster|step mill'),
  ('embarazo', '', 'nombre_regex', 'crunch|sit-up|situp|leg raise|twist|plank|jump|hop|sprint|running|jogging|bench press|prone|lying|superman|bridge|hip thrust|woodchop|mountain|burpee|push-up|pushup|dead bug|air bike|bicycle|inchworm|locust|lower back curl|cobra|olympic|snatch|clean|jerk|deadlift'),
  ('embarazo', '', 'patron', 'flexion_columna'),
  ('embarazo', '', 'patron', 'extension_columna'),
  ('embarazo', '', 'patron', 'core_estabilidad'),
  ('embarazo', '', 'patron', 'flexion_cadera'),
  ('embarazo', '', 'musculo_primario', 'abdominals'),
  ('embarazo', '', 'musculo_primario', 'lower back'),
  ('embarazo', '', 'instruccion_regex', '\y(lie|lies|lying|lay|laying|supine|prone|decline)\y|face ?down|face ?up|on your back|on your stomach'),
  ('embarazo', '', 'instruccion_regex', 't[uú]mbate|tumbad[oa]|ac[uú]estate|acostad[oa]|boca arriba|boca abajo|dec[uú]bito|declinad[oa]'),
  ('embarazo', '', 'equipo_pecho', 'barbell'),
  ('embarazo', '', 'equipo_pecho', 'dumbbell'),
  ('embarazo', '', 'equipo_pecho', 'kettlebells'),
  ('embarazo', '', 'equipo_pecho', 'e-z curl bar'),
  ('embarazo', '', 'patron_pecho', 'empuje_horizontal'),
  ('embarazo', '', 'patron_pecho', 'aduccion_horizontal_hombro'),
  ('posparto', '', 'nombre_regex', 'crunch|sit-up|situp|leg raise|twist|plank|woodchop|mountain|burpee|jump|hop|running|jogging'),
  ('posparto', '', 'patron', 'flexion_columna'),
  ('riesgo_alto', '', 'categoria', 'plyometrics'),
  ('riesgo_alto', '', 'categoria', 'olympic weightlifting'),
  ('riesgo_alto', '', 'categoria', 'powerlifting'),
  ('riesgo_alto', '', 'categoria', 'strongman')
on conflict do nothing;
-- END GENERATED safety_rules

-- ---------- Motivos de bloqueo de un ejercicio para la persona autenticada ----------
-- Solo mira los datos de auth.uid(): lesiones ACTIVAS, embarazo, condición médica y edad. No recibe el
-- id de nadie y nunca devuelve descripciones privadas (solo código y un texto fijo con la zona).
create or replace function public.exercise_block_reasons(p_exercise_id text)
returns table (code text, message text)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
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
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select * into v_ex from public.exercises e where e.id = p_exercise_id;
  if not found then
    code := 'EJERCICIO_DESCONOCIDO';
    message := 'Un ejercicio del plan no existe en el catálogo.';
    return next;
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
revoke all on function public.exercise_block_reasons(text) from public, anon;
grant execute on function public.exercise_block_reasons(text) to authenticated;

-- ---------- Las RPC de rutinas comprueban cada ejercicio ----------
-- insert_routine_exercise la usan save_routine y replace_day_exercises (una sola transacción: si
-- falla, no queda nada escrito).
create or replace function public.insert_routine_exercise(p_day_id uuid, p_pos int, p_ex jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_code text;
  v_msg text;
begin
  select r.code, r.message into v_code, v_msg
  from public.exercise_block_reasons(p_ex ->> 'exercise_id') r
  order by r.code limit 1;
  if v_code is not null then
    raise exception '%: %', v_code, v_msg using errcode = '22023';
  end if;

  insert into public.routine_exercises
    (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds, notes, rir_min, rir_max, tempo, rationale)
  values (
    p_day_id,
    p_ex ->> 'exercise_id',
    p_pos,
    (p_ex ->> 'sets')::smallint,
    (p_ex ->> 'reps_min')::smallint,
    (p_ex ->> 'reps_max')::smallint,
    (p_ex ->> 'rest_seconds')::smallint,
    nullif(left(p_ex ->> 'notes', 300), ''),
    nullif(p_ex ->> 'rir_min', '')::smallint,
    nullif(p_ex ->> 'rir_max', '')::smallint,
    nullif(left(p_ex ->> 'tempo', 20), ''),
    nullif(left(p_ex ->> 'rationale', 600), '')
  );
end;
$$;
revoke all on function public.insert_routine_exercise(uuid, int, jsonb) from public, anon;
grant execute on function public.insert_routine_exercise(uuid, int, jsonb) to authenticated;

create or replace function public.swap_exercise(
  p_routine_id uuid,
  p_old_exercise text,
  p_new jsonb,
  p_reason text default 'no_me_gusta'
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
  v_code text;
  v_msg text;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if not exists (select 1 from public.routines where id = p_routine_id and user_id = auth.uid()) then
    raise exception 'Rutina no encontrada' using errcode = 'P0002';
  end if;
  if (p_new ->> 'exercise_id') = p_old_exercise then
    raise exception 'Es el mismo ejercicio' using errcode = '22023';
  end if;

  select r.code, r.message into v_code, v_msg
  from public.exercise_block_reasons(p_new ->> 'exercise_id') r
  order by r.code limit 1;
  if v_code is not null then
    raise exception '%: %', v_code, v_msg using errcode = '22023';
  end if;

  update public.routine_exercises re set
    exercise_id  = p_new ->> 'exercise_id',
    sets         = (p_new ->> 'sets')::smallint,
    reps_min     = (p_new ->> 'reps_min')::smallint,
    reps_max     = (p_new ->> 'reps_max')::smallint,
    rest_seconds = (p_new ->> 'rest_seconds')::smallint,
    notes        = nullif(left(p_new ->> 'notes', 300), ''),
    rir_min      = nullif(p_new ->> 'rir_min', '')::smallint,
    rir_max      = nullif(p_new ->> 'rir_max', '')::smallint,
    tempo        = nullif(left(p_new ->> 'tempo', 20), ''),
    rationale    = nullif(left(p_new ->> 'rationale', 600), '')
  from public.routine_days d
  where re.day_id = d.id
    and d.routine_id = p_routine_id
    and re.exercise_id = p_old_exercise;
  get diagnostics v_count = row_count;

  if v_count = 0 then
    raise exception 'El ejercicio no está en la rutina' using errcode = 'P0002';
  end if;

  insert into public.exercise_preferences (exercise_id, reason)
  values (p_old_exercise, coalesce(p_reason, 'no_me_gusta'))
  on conflict (user_id, exercise_id) do update set reason = excluded.reason, created_at = now();

  return v_count;
end;
$$;
revoke all on function public.swap_exercise(uuid, text, jsonb, text) from public, anon;
grant execute on function public.swap_exercise(uuid, text, jsonb, text) to authenticated;

notify pgrst, 'reload schema';

-- Endurecimiento de seguridad (ADR-004). Es seguro ejecutarla más de una vez.
-- Reversa: migrations/down/021_safety_hardening.down.sql
--
-- H1  Trigger BEFORE INSERT OR UPDATE OF exercise_id en public.routine_exercises: ninguna escritura directa
--     (sin pasar por las RPC) puede dejar un ejercicio contraindicado para el DUEÑO de la rutina. El dueño
--     se resuelve por routine_days -> routines.user_id (nunca auth.uid()).
-- H2  Compartir una rutina ya no escribe en la cuenta de la otra persona: crea una OFERTA
--     (public.routine_share_offers). La otra persona la acepta (accept_routine_share, que copia solo lo
--     no bloqueado para ella) o la rechaza (decline_routine_share). Lo que recibe quien comparte no
--     depende de las lesiones, el embarazo ni la condición de la otra persona.
--
-- Compatibilidad: solo agrega objetos y cambia el efecto de share_routine_with_partner (mismo nombre, misma
-- firma, mismo tipo uuid de retorno: ahora es el id de la OFERTA, no el de una rutina). La app anterior
-- sigue llamándola sin error, pero la otra persona debe aceptar la oferta para recibir la copia (la app
-- anterior no tiene esa pantalla: hasta publicar la nueva, compartir queda en pendiente). No modifica ni
-- borra datos; las rutinas ya compartidas no se tocan. Sin pérdida de datos.

-- ---------- Núcleo de validación: motivos de bloqueo de un ejercicio para UNA persona ----------
-- Misma lógica que 020, parametrizada por la persona. Interna: sin EXECUTE para public, anon ni
-- authenticated; solo la llaman exercise_block_reasons (con auth.uid()) y el trigger (con el dueño).
-- Nunca devuelve descripciones privadas (solo código y un texto fijo con la zona).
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
  select * into v_ex from public.exercises e where e.id = p_exercise_id;
  if not found then
    code := 'EJERCICIO_DESCONOCIDO';
    message := 'Un ejercicio del plan no existe en el catálogo.';
    return next;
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
revoke all on function public._exercise_restrictions_for(uuid, text) from public, anon, authenticated;

-- exercise_block_reasons(text): misma firma y resultado que en 020, para la persona autenticada.
-- Pasa a SECURITY DEFINER SOLO porque la función interna no es ejecutable por authenticated; sigue
-- leyendo únicamente los datos de auth.uid() (no recibe el id de nadie) y exige sesión.
create or replace function public.exercise_block_reasons(p_exercise_id text)
returns table (code text, message text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  return query select r.code, r.message from public._exercise_restrictions_for(auth.uid(), p_exercise_id) r;
end;
$$;
revoke all on function public.exercise_block_reasons(text) from public, anon;
grant execute on function public.exercise_block_reasons(text) to authenticated;

-- ---------- H1: trigger en routine_exercises ----------
-- SECURITY DEFINER imprescindible: el trigger corre con los privilegios de quien escribe y la función
-- interna no es ejecutable por authenticated. No es invocable por usuarios (devuelve trigger y se le
-- revoca EXECUTE). Valida contra el dueño de la rutina, no contra quien escribe.
create or replace function public.routine_exercises_safety()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_code text;
  v_msg text;
begin
  select r.user_id into v_owner
  from public.routine_days d
  join public.routines r on r.id = d.routine_id
  where d.id = new.day_id;
  -- Contexto de la API sin usuario (anon, o authenticated sin sub): nunca se valida ni se revela nada.
  if auth.uid() is null and auth.role() in ('authenticated', 'anon') then
    raise exception using errcode = '42501', message = 'permiso denegado';
  end if;
  if v_owner is null then
    -- Día inexistente: con usuario de la API se responde igual que si el día fuera ajeno (sin canal de existencia).
    if auth.uid() is not null then
      raise exception using errcode = '42501', message = 'permiso denegado';
    end if;
    return new; -- administración/migración: lo rechazan las claves foráneas
  end if;
  -- Quien escribe no es el dueño: este trigger corre ANTES de la WITH CHECK de RLS, así que no debe validar
  -- (el mensaje revelaría restricciones de salud del dueño). RLS rechazaría igual; lo anticipamos sin datos.
  -- Sin contexto de usuario de la API (service_role, administración, migraciones) se valida como dueño.
  if auth.uid() is not null and auth.uid() <> v_owner then
    raise exception using errcode = '42501', message = 'permiso denegado';
  end if;
  select b.code, b.message into v_code, v_msg
  from public._exercise_restrictions_for(v_owner, new.exercise_id) b
  order by b.code limit 1;
  if v_code is not null then
    raise exception '%: %', v_code, v_msg using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.routine_exercises_safety() from public, anon, authenticated;

drop trigger if exists routine_exercises_safety on public.routine_exercises;
create trigger routine_exercises_safety
  before insert or update of exercise_id on public.routine_exercises
  for each row execute function public.routine_exercises_safety();

-- ---------- H2: ofertas para compartir rutinas ----------
create table if not exists public.routine_share_offers (
  id                  uuid primary key default gen_random_uuid(),
  from_user           uuid not null references auth.users(id) on delete cascade,
  to_user             uuid not null references auth.users(id) on delete cascade,
  routine_name        text not null check (char_length(routine_name) between 1 and 120),
  -- Estructura de la rutina (días y ejercicios) SIN cargas y sin ids de rutina ni de día.
  payload             jsonb not null,
  status              text not null default 'pendiente' check (status in ('pendiente', 'aceptada', 'rechazada')),
  created_at          timestamptz not null default now(),
  decided_at          timestamptz,
  accepted_routine_id uuid references public.routines(id) on delete set null,
  constraint routine_share_offers_distinct check (from_user <> to_user)
);
create index if not exists routine_share_offers_to_idx on public.routine_share_offers (to_user, status);
create index if not exists routine_share_offers_from_idx on public.routine_share_offers (from_user, status);

alter table public.routine_share_offers enable row level security;
revoke all on public.routine_share_offers from public, anon, authenticated;
grant select on public.routine_share_offers to authenticated;
-- Solo lectura directa (remitente y destinatario). Crear y decidir pasa por las funciones de abajo.
drop policy if exists "oferta_lectura" on public.routine_share_offers;
create policy "oferta_lectura" on public.routine_share_offers
  for select to authenticated
  using ((select auth.uid()) in (from_user, to_user));

-- Compartir: crea la oferta y devuelve su id. SECURITY DEFINER como antes (escribe una fila que la
-- persona remitente no puede insertar directamente). No consulta ni revela nada de la otra persona
-- salvo el vínculo aceptado y el tope de ofertas/rutinas compartidas que ella misma envió.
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
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select r.name, r.goal, r.days_per_week, r.place into v_name, v_goal, v_days, v_place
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
  if (select count(*) from public.routine_share_offers o
        where o.from_user = v_me and o.to_user = v_other and o.status = 'pendiente')
     + (select count(*) from public.routines r where r.user_id = v_other and r.shared_from = v_me) >= 50 then
    raise exception 'La otra persona ya tiene demasiadas rutinas compartidas' using errcode = '22023';
  end if;

  select jsonb_build_object(
    'goal', v_goal, 'days_per_week', v_days, 'place', v_place,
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
revoke all on function public.share_routine_with_partner(uuid) from public, anon;
grant execute on function public.share_routine_with_partner(uuid) to authenticated;

-- Aceptar: solo la persona destinataria. SECURITY DEFINER porque la oferta no admite UPDATE directo
-- (cambiar su estado exige privilegios que authenticated no tiene); todo se acota a auth.uid() = to_user
-- y la copia queda a su nombre. Copia solo los ejercicios NO bloqueados para ella; lo omitido se
-- informa con código (sin descripciones privadas). Idempotente: si ya la aceptó, devuelve la misma rutina.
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

  insert into public.routines (user_id, name, goal, days_per_week, is_active, place, notes, shared_from, shared_by_name)
  values (v_me, left(v_o.routine_name || ' (compartida)', 120), v_o.payload ->> 'goal',
          (v_o.payload ->> 'days_per_week')::smallint, false, v_o.payload ->> 'place',
          'Rutina compartida. Las cargas son tuyas: salen de tu propio historial.', v_o.from_user,
          coalesce(v_name, 'tu pareja'))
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
revoke all on function public.accept_routine_share(uuid) from public, anon;
grant execute on function public.accept_routine_share(uuid) to authenticated;

create or replace function public.decline_routine_share(p_offer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select status into v_status from public.routine_share_offers
   where id = p_offer_id and to_user = auth.uid() for update;
  if not found then
    raise exception 'Oferta no encontrada' using errcode = 'P0002';
  end if;
  if v_status <> 'pendiente' then
    raise exception 'La oferta ya fue decidida' using errcode = '22023';
  end if;
  update public.routine_share_offers set status = 'rechazada', decided_at = now() where id = p_offer_id;
end;
$$;
revoke all on function public.decline_routine_share(uuid) from public, anon;
grant execute on function public.decline_routine_share(uuid) to authenticated;

notify pgrst, 'reload schema';

-- ========== 022_adaptive_persistence.sql (motor adaptativo: persistencia) ==========
-- Fase 6b: persistencia del motor adaptativo.
--  * routine_exercises.prescription: la prescripción del motor (rol, plan de series, RIR objetivo,
--    reglas, versión) junto a cada ejercicio. save_routine / replace_day_exercises la guardan a
--    través de insert_routine_exercise; sin la clave todo sigue igual (compatible con la app anterior).
--  * set_logs.set_kind / shortfall_reason y workout_logs.discomfort_score; log_workout los lee.
--    effective_sets cuenta solo efectiva/top/backoff con RIR <= 3.
--  * public.adaptation_decisions: decisiones del motor (propuesta/aplicada/rechazada) con RLS propia.
--  * export_my_data incluye las decisiones.
-- Solo agrega. Todas las funciones son SECURITY INVOKER. Reversa: migrations/down/022_adaptive_persistence.down.sql
-- Es seguro ejecutarla más de una vez.

-- ---------- Columnas nuevas ----------
alter table public.routine_exercises add column if not exists prescription jsonb;
alter table public.routine_exercises drop constraint if exists routine_exercises_prescription_check;
alter table public.routine_exercises add constraint routine_exercises_prescription_check
  check (prescription is null or (jsonb_typeof(prescription) = 'object' and pg_column_size(prescription) < 8000));

alter table public.set_logs add column if not exists set_kind text not null default 'efectiva';
alter table public.set_logs drop constraint if exists set_logs_set_kind_check;
alter table public.set_logs add constraint set_logs_set_kind_check
  check (set_kind in ('aproximacion', 'efectiva', 'top', 'backoff', 'drop'));
alter table public.set_logs add column if not exists shortfall_reason text;
alter table public.set_logs drop constraint if exists set_logs_shortfall_reason_check;
alter table public.set_logs add constraint set_logs_shortfall_reason_check
  check (shortfall_reason is null or shortfall_reason in ('fuerza', 'fatiga', 'tecnica', 'dolor', 'descanso', 'tiempo'));

alter table public.workout_logs add column if not exists discomfort_score smallint;
alter table public.workout_logs drop constraint if exists workout_logs_discomfort_score_check;
alter table public.workout_logs add constraint workout_logs_discomfort_score_check
  check (discomfort_score is null or discomfort_score between 0 and 10);

-- ---------- Decisiones del motor adaptativo ----------
-- Nunca se aplican solas: nacen 'propuesta' y la persona las acepta o rechaza (solo status y decided_at).
create table if not exists public.adaptation_decisions (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exercise_id    text not null references public.exercises(id) on delete cascade,
  workout_id     uuid references public.workout_logs(id) on delete cascade,
  kind           text not null check (kind in ('mantener', 'subir_carga', 'bajar_carga', 'ajustar_reps', 'ajustar_descanso',
                                               'reducir_volumen', 'cambiar_ejercicio', 'recuperacion', 'bloquear_progresion', 'pedir_info')),
  rule           text not null check (char_length(rule) between 1 and 10),
  scope          text not null check (scope in ('proxima', 'sesion')),
  data_used      jsonb not null check (jsonb_typeof(data_used) = 'object' and pg_column_size(data_used) < 8000),
  previous       jsonb not null check (jsonb_typeof(previous) = 'object' and pg_column_size(previous) < 8000),
  change         jsonb not null check (jsonb_typeof(change) = 'object' and pg_column_size(change) < 8000),
  justification  text not null check (char_length(justification) between 1 and 600),
  engine_version text not null check (char_length(engine_version) between 1 and 20),
  status         text not null default 'propuesta' check (status in ('propuesta', 'aplicada', 'rechazada', 'obsoleta')),
  decided_at     timestamptz,
  created_at     timestamptz not null default now()
);
create index if not exists adaptation_decisions_user_idx
  on public.adaptation_decisions (user_id, exercise_id, created_at desc);
create index if not exists adaptation_decisions_workout_idx on public.adaptation_decisions (workout_id);
-- Una decisión por entrenamiento, ejercicio, regla y tipo: reintentos y sincronizaciones no duplican.
create unique index if not exists adaptation_decisions_unique_idx
  on public.adaptation_decisions (workout_id, exercise_id, rule, kind) where workout_id is not null;

alter table public.adaptation_decisions enable row level security;
drop policy if exists "decisiones_leer" on public.adaptation_decisions;
create policy "decisiones_leer" on public.adaptation_decisions
  for select to authenticated using (user_id = (select auth.uid()));
-- workout_id debe ser null o un entrenamiento propio: sin esto la FK revelaría si un id ajeno existe.
drop policy if exists "decisiones_insertar" on public.adaptation_decisions;
create policy "decisiones_insertar" on public.adaptation_decisions
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (workout_id is null or exists (
      select 1 from public.workout_logs w where w.id = workout_id and w.user_id = (select auth.uid())))
  );
drop policy if exists "decisiones_actualizar" on public.adaptation_decisions;
create policy "decisiones_actualizar" on public.adaptation_decisions
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "decisiones_borrar" on public.adaptation_decisions;
create policy "decisiones_borrar" on public.adaptation_decisions
  for delete to authenticated using (user_id = (select auth.uid()));

-- Privilegios mínimos: UPDATE solo de las columnas de la decisión de la persona.
revoke all on table public.adaptation_decisions from public, anon, authenticated;
grant select, insert, delete on public.adaptation_decisions to authenticated;
grant update (status, decided_at) on public.adaptation_decisions to authenticated;

-- ---------- insert_routine_exercise: guarda la prescripción (opcional) ----------
create or replace function public.insert_routine_exercise(p_day_id uuid, p_pos int, p_ex jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_code text;
  v_msg text;
begin
  select r.code, r.message into v_code, v_msg
  from public.exercise_block_reasons(p_ex ->> 'exercise_id') r
  order by r.code limit 1;
  if v_code is not null then
    raise exception '%: %', v_code, v_msg using errcode = '22023';
  end if;

  insert into public.routine_exercises
    (day_id, exercise_id, position, sets, reps_min, reps_max, rest_seconds, notes, rir_min, rir_max, tempo, rationale, prescription)
  values (
    p_day_id,
    p_ex ->> 'exercise_id',
    p_pos,
    (p_ex ->> 'sets')::smallint,
    (p_ex ->> 'reps_min')::smallint,
    (p_ex ->> 'reps_max')::smallint,
    (p_ex ->> 'rest_seconds')::smallint,
    nullif(left(p_ex ->> 'notes', 300), ''),
    nullif(p_ex ->> 'rir_min', '')::smallint,
    nullif(p_ex ->> 'rir_max', '')::smallint,
    nullif(left(p_ex ->> 'tempo', 20), ''),
    nullif(left(p_ex ->> 'rationale', 600), ''),
    case when jsonb_typeof(p_ex -> 'prescription') = 'null' then null else p_ex -> 'prescription' end
  );
end;
$$;
revoke all on function public.insert_routine_exercise(uuid, int, jsonb) from public, anon;
grant execute on function public.insert_routine_exercise(uuid, int, jsonb) to authenticated;

-- ---------- log_workout: tipo de serie, motivo de serie incompleta y molestia de la sesión ----------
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
    client_id, readiness, fatigue, discomfort_areas, discomfort_note, source, discomfort_score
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
    v_discomfort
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
revoke all on function public.log_workout(jsonb) from public, anon;
grant execute on function public.log_workout(jsonb) to authenticated;

-- ---------- export_my_data: incluye las decisiones del motor ----------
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
  return jsonb_build_object(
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
    'adaptation_decisions', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id' order by x.created_at) from public.adaptation_decisions x where x.user_id = v_me), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

notify pgrst, 'reload schema';

-- ========== 023_routines_by_user.sql ==========
-- El listado filtra por dueño vía RLS y devuelve primero las rutinas recientes.
-- El prefijo user_id cubre también los filtros del índice original.
create index if not exists routines_user_created_idx on public.routines (user_id, created_at desc);
drop index if exists public.routines_user_idx;

-- ========== 024_own_exercises.sql (ejercicios propios y bucket de imágenes) ==========
-- Ejercicios propios (ADR pendiente). Es seguro ejecutarla más de una vez.
-- Reversa: migrations/down/024_own_exercises.down.sql
--
-- Cualquiera de las dos personas puede crear un ejercicio que no está en el catálogo. Se guarda en la
-- MISMA tabla public.exercises (así las claves foráneas, las rutinas, las cargas y la validación de
-- seguridad funcionan sin duplicar tablas):
--   owner_id    null = catálogo global; uuid = ejercicio propio de esa persona.
--   visibility  'personal' (solo quien lo creó) | 'pareja' (también su pareja vinculada y aceptada).
-- Un ejercicio propio siempre es source = 'propio' y review_status = 'pendiente_revision': nunca
-- alimenta el generador automático (lo aplica el cliente) ni se considera curado.
--
-- Escritura: solo por las RPC create_own_exercise / update_own_exercise / set_own_exercise_visibility /
-- delete_own_exercise (SECURITY DEFINER). La tabla sigue sin escritura directa para authenticated (019).
-- Lectura (RLS): catálogo global + lo propio + lo 'pareja' de la pareja aceptada.
--
-- Reglas de uso (decisiones):
--  * Borrar: se RECHAZA (DG002) si el ejercicio aparece en alguna rutina, serie, calificación o
--    preferencia de cualquiera de las dos personas. El historial no se reescribe.
--  * Pasar a 'personal': se RECHAZA (DG003) si la pareja ya lo usa (se le rompería su rutina).
--  * Editar nombre, categoría, equipo, instrucciones, músculos o patrón mientras esté en uso: se RECHAZA
--    (DG006). La validación de seguridad (reglas por nombre, instrucción, equipo, patrón y músculo) depende
--    de esos campos y solo corre al guardar la rutina. Siguen editables nivel, mecánica, imágenes y visibilidad.
--  * Compartir una rutina con un ejercicio 'personal' propio: share_routine_with_partner lo
--    RECHAZA (DG001, con los ids en DETAIL) para que se cambie a 'pareja'.
--  * Códigos propios: DG001 compartir con ejercicio personal, DG002 en uso, DG003 lo usa la pareja,
--    DG004 tope de ejercicios propios, DG006 campos bloqueados por uso. 22023 = dato no válido.
--
-- Compatibilidad: solo agrega columnas (nulas), funciones y una política; la app anterior sigue
-- leyendo el catálogo (owner_id is null para todo lo existente). Sin pérdida de datos.
--
-- Exportación: export_my_data incluye 'own_exercises' (mis ejercicios, sin owner_id). Las IMÁGENES de Storage
-- NO viajan en el JSON.
--
-- Limitaciones conocidas (limpieza manual si hace falta):
--  * Vínculo de pareja roto: la pareja conserva en sus rutinas ejercicios 'pareja' que ya no puede leer
--    (la app debe tolerar un id ausente del catálogo).
--  * Borrar la cuenta de quien creó un ejercicio falla mientras la pareja lo use (claves foráneas sin cascada
--    en rutinas, series, calificaciones y preferencias): hay que retirarlo antes de esas tablas.
--  * Imágenes huérfanas: Storage no se limpia por SQL ni al borrar una cuenta ni si el cliente se cierra a
--    mitad de una subida. Limpiar a mano desde el panel de Storage (bucket exercise-images).
--
-- Storage: crea el bucket PRIVADO 'exercise-images' y sus políticas SOLO si el esquema storage existe
-- (proyecto con Storage habilitado). Si no existe, o si el rol que migra no tiene privilegio sobre storage.*
-- (insufficient_privilege), emite un NOTICE y NO aborta la migración: en ese caso crear el bucket y las
-- políticas a mano (o volver a ejecutar esta migración con un rol que pueda). Es idempotente.

-- ---------- Columnas y restricciones ----------
alter table public.exercises
  add column if not exists owner_id   uuid references auth.users(id) on delete cascade,
  add column if not exists visibility text;

do $$
begin
  alter table public.exercises drop constraint if exists exercises_source_check;
  alter table public.exercises add constraint exercises_source_check
    check (source in ('free-exercise-db', 'dinovance', 'propio'));
  alter table public.exercises drop constraint if exists exercises_own_check;
  alter table public.exercises add constraint exercises_own_check check (
    (owner_id is null and visibility is null and source <> 'propio')
    or (owner_id is not null and coalesce(visibility in ('personal', 'pareja'), false) and source = 'propio'
        and review_status = 'pendiente_revision' and cardinality(images) <= 3)
  );
end;
$$;

create index if not exists exercises_owner_idx on public.exercises (owner_id) where owner_id is not null;
-- Un nombre por persona (sin distinguir mayúsculas).
create unique index if not exists exercises_owner_name_uidx
  on public.exercises (owner_id, lower(name)) where owner_id is not null;

-- ---------- Ayudantes internos ----------
-- ¿Son pareja aceptada? Interna: sin EXECUTE para nadie salvo las funciones SECURITY DEFINER que la
-- llaman (partner_links no expone partner_id a authenticated desde 019).
create or replace function public._are_partners(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.partner_links l
    where l.status = 'aceptada'
      and ((l.requester_id = p_a and l.partner_id = p_b) or (l.requester_id = p_b and l.partner_id = p_a))
  );
$$;
revoke all on function public._are_partners(uuid, uuid) from public, anon, authenticated;

-- ¿Puede la persona autenticada ver un ejercicio con ese dueño y visibilidad? Solo habla de auth.uid():
-- no revela vínculos de otras personas. La usa la política RLS de exercises.
create or replace function public.exercise_is_visible(p_owner uuid, p_visibility text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_owner is null
      or p_owner = auth.uid()
      or (p_visibility = 'pareja' and auth.uid() is not null and public._are_partners(auth.uid(), p_owner));
$$;
revoke all on function public.exercise_is_visible(uuid, text) from public, anon;
grant execute on function public.exercise_is_visible(uuid, text) to authenticated;

-- Quién usa un ejercicio y si el uso impide borrarlo (restrictivo = la fila quedaría huérfana o bloquearía
-- la baja: rutinas, series, calificaciones y preferencias). Interna.
create or replace function public._exercise_usage(p_id text)
returns table (user_id uuid, restrictive boolean)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.user_id, true from public.routine_exercises re
    join public.routine_days d on d.id = re.day_id
    join public.routines r on r.id = d.routine_id where re.exercise_id = p_id
  union all
  select w.user_id, true from public.set_logs s
    join public.workout_logs w on w.id = s.workout_id where s.exercise_id = p_id
  union all select x.user_id, true from public.exercise_ratings x where x.exercise_id = p_id
  union all select x.user_id, true from public.exercise_preferences x where x.exercise_id = p_id
  union all select x.user_id, false from public.exercise_load_settings x where x.exercise_id = p_id
  union all select x.user_id, false from public.load_recommendations x where x.exercise_id = p_id
  union all select x.user_id, false from public.fitness_goals x where x.exercise_id = p_id;
$$;
revoke all on function public._exercise_usage(text) from public, anon, authenticated;

-- ---------- RLS de lectura ----------
drop policy if exists "catalogo_lectura" on public.exercises;
drop policy if exists "ejercicios_lectura" on public.exercises;
create policy "ejercicios_lectura" on public.exercises
  for select to authenticated
  using (owner_id is null or public.exercise_is_visible(owner_id, visibility));

-- ---------- Validación y normalización (interna) ----------
-- Devuelve la fila ya limpia (sin id). p_ex es el objeto completo del ejercicio.
create or replace function public._own_exercise_clean(p_uid uuid, p_ex jsonb)
returns public.exercises
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  c_categories text[] := array['cardio', 'olympic weightlifting', 'strongman', 'plyometrics',
                               'powerlifting', 'strength', 'stretching'];
  c_equipment  text[] := array['bands', 'barbell', 'body only', 'cable', 'dumbbell', 'e-z curl bar',
                               'exercise ball', 'foam roll', 'kettlebells', 'machine', 'medicine ball'];
  c_muscles    text[] := array['abdominals', 'abductors', 'adductors', 'biceps', 'calves', 'chest', 'forearms',
                               'glutes', 'hamstrings', 'lats', 'lower back', 'middle back', 'neck',
                               'quadriceps', 'shoulders', 'traps', 'triceps'];
  r public.exercises;
  v_name text;
  v_primary text;
  v_sec text[];
  v_instr text[];
  v_images text[];
  v_item text;
begin
  if jsonb_typeof(p_ex) is distinct from 'object' then
    raise exception 'Datos del ejercicio no válidos' using errcode = '22023';
  end if;

  v_name := btrim(coalesce(p_ex ->> 'name', ''));
  if char_length(v_name) not between 2 and 60 or v_name ~ '[[:cntrl:]]' then
    raise exception 'El nombre debe tener entre 2 y 60 caracteres' using errcode = '22023';
  end if;

  r.category := p_ex ->> 'category';
  if r.category is null or not (r.category = any (c_categories)) then
    raise exception 'La categoría no es válida' using errcode = '22023';
  end if;
  r.equipment := p_ex ->> 'equipment';
  if r.equipment is null or not (r.equipment = any (c_equipment)) then
    raise exception 'El equipo no es válido' using errcode = '22023';
  end if;
  v_primary := p_ex ->> 'primary_muscle';
  if v_primary is null or not (v_primary = any (c_muscles)) then
    raise exception 'El músculo principal no es válido' using errcode = '22023';
  end if;

  if jsonb_typeof(coalesce(p_ex -> 'secondary_muscles', '[]'::jsonb)) <> 'array' then
    raise exception 'Los músculos secundarios no son válidos' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct m order by m), '{}'::text[]) into v_sec
  from jsonb_array_elements_text(coalesce(p_ex -> 'secondary_muscles', '[]'::jsonb)) m;
  if cardinality(v_sec) > 5 or not (v_sec <@ c_muscles) or v_primary = any (v_sec) then
    raise exception 'Los músculos secundarios no son válidos' using errcode = '22023';
  end if;

  r.movement_pattern := p_ex ->> 'movement_pattern';
  if r.movement_pattern is null
     or not exists (select 1 from public.movement_patterns mp where mp.code = r.movement_pattern) then
    raise exception 'El patrón de movimiento no es válido' using errcode = '22023';
  end if;

  r.level := coalesce(nullif(p_ex ->> 'level', ''), 'beginner');
  if r.level not in ('beginner', 'intermediate', 'expert') then
    raise exception 'El nivel no es válido' using errcode = '22023';
  end if;
  r.mechanic := nullif(p_ex ->> 'mechanic', '');
  if r.mechanic is not null and r.mechanic not in ('compound', 'isolation') then
    raise exception 'La mecánica no es válida' using errcode = '22023';
  end if;
  r.force_type := nullif(p_ex ->> 'force_type', '');
  if r.force_type is not null and r.force_type not in ('push', 'pull', 'static') then
    raise exception 'El tipo de fuerza no es válido' using errcode = '22023';
  end if;

  if jsonb_typeof(coalesce(p_ex -> 'instructions', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_ex -> 'instructions', '[]'::jsonb)) > 8 then
    raise exception 'Las instrucciones admiten hasta 8 pasos' using errcode = '22023';
  end if;
  v_instr := '{}';
  for v_item in select btrim(x) from jsonb_array_elements_text(coalesce(p_ex -> 'instructions', '[]'::jsonb)) x loop
    if v_item is null or char_length(v_item) not between 1 and 300 or v_item ~ '[[:cntrl:]]' then
      raise exception 'Cada paso debe tener entre 1 y 300 caracteres' using errcode = '22023';
    end if;
    v_instr := v_instr || v_item;
  end loop;

  if jsonb_typeof(coalesce(p_ex -> 'images', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_ex -> 'images', '[]'::jsonb)) > 3 then
    raise exception 'Se admiten hasta 3 imágenes' using errcode = '22023';
  end if;
  v_images := '{}';
  for v_item in select x from jsonb_array_elements_text(coalesce(p_ex -> 'images', '[]'::jsonb)) x loop
    -- Solo rutas del propio bucket: '<uid>/<nombre>.webp|jpg', sin subcarpetas ni '..'.
    if v_item is null or v_item !~ ('^' || p_uid::text || '/[A-Za-z0-9_-]{8,64}\.(webp|jpg)$') or v_item = any (v_images) then
      raise exception 'La ruta de una imagen no es válida' using errcode = '22023';
    end if;
    v_images := v_images || v_item;
  end loop;

  r.visibility := coalesce(p_ex ->> 'visibility', 'personal');
  if r.visibility not in ('personal', 'pareja') then
    raise exception 'La visibilidad no es válida' using errcode = '22023';
  end if;

  r.name := v_name;
  r.name_es := v_name;
  r.primary_muscles := array[v_primary];
  r.secondary_muscles := v_sec;
  r.instructions := v_instr;
  r.instructions_es := v_instr;
  r.images := v_images;
  r.owner_id := p_uid;
  r.source := 'propio';
  r.review_status := 'pendiente_revision';
  return r;
end;
$$;
revoke all on function public._own_exercise_clean(uuid, jsonb) from public, anon, authenticated;

-- ---------- Crear ----------
-- p_exercise: { name, category, equipment, primary_muscle, secondary_muscles?, movement_pattern,
--   level?, mechanic?, force_type?, instructions?, images?, visibility? }. Devuelve el id nuevo.
create or replace function public.create_own_exercise(p_exercise jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  r public.exercises;
  v_id text;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  r := public._own_exercise_clean(v_me, p_exercise);
  -- Serializa las altas de la misma persona para respetar el tope sin carreras.
  perform pg_advisory_xact_lock(hashtextextended('own_exercise:' || v_me::text, 0));
  if (select count(*) from public.exercises e where e.owner_id = v_me) >= 200 then
    raise exception 'Llegaste al máximo de 200 ejercicios propios' using errcode = 'DG004';
  end if;
  if exists (select 1 from public.exercises e where e.owner_id = v_me and lower(e.name) = lower(r.name)) then
    raise exception 'Ya tienes un ejercicio con ese nombre' using errcode = '23505';
  end if;
  v_id := 'own_' || gen_random_uuid()::text;
  insert into public.exercises
    (id, name, name_es, category, level, force_type, mechanic, equipment, primary_muscles, secondary_muscles,
     instructions, instructions_es, images, movement_pattern, review_status, source, owner_id, visibility)
  values
    (v_id, r.name, r.name_es, r.category, r.level, r.force_type, r.mechanic, r.equipment, r.primary_muscles,
     r.secondary_muscles, r.instructions, r.instructions_es, r.images, r.movement_pattern,
     'pendiente_revision', 'propio', v_me, r.visibility);
  return v_id;
end;
$$;
revoke all on function public.create_own_exercise(jsonb) from public, anon;
grant execute on function public.create_own_exercise(jsonb) to authenticated;

-- ---------- Editar (reemplaza todos los campos editables) ----------
create or replace function public.update_own_exercise(p_id text, p_exercise jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  o public.exercises;
  r public.exercises;
  v_in_use boolean;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select * into o from public.exercises e where e.id = p_id and e.owner_id = v_me for update;
  if not found then
    raise exception 'Ejercicio no encontrado' using errcode = 'P0002';
  end if;
  r := public._own_exercise_clean(v_me, p_exercise);
  if exists (select 1 from public.exercises e
             where e.owner_id = v_me and lower(e.name) = lower(r.name) and e.id <> p_id) then
    raise exception 'Ya tienes un ejercicio con ese nombre' using errcode = '23505';
  end if;
  select exists (select 1 from public._exercise_usage(p_id)) into v_in_use;
  if v_in_use and (r.name is distinct from o.name or r.category is distinct from o.category
                   or r.equipment is distinct from o.equipment
                   or r.instructions is distinct from o.instructions
                   or r.instructions_es is distinct from o.instructions_es
                   or r.primary_muscles is distinct from o.primary_muscles
                   or r.secondary_muscles is distinct from o.secondary_muscles
                   or r.movement_pattern is distinct from o.movement_pattern) then
    raise exception 'El ejercicio está en uso: no se pueden cambiar nombre, categoría, equipo, instrucciones, músculos ni patrón. Crea uno nuevo.'
      using errcode = 'DG006';
  end if;
  if r.visibility = 'personal' and o.visibility = 'pareja'
     and exists (select 1 from public._exercise_usage(p_id) u where u.user_id <> v_me) then
    raise exception 'Tu pareja ya usa este ejercicio: no puede pasar a personal' using errcode = 'DG003';
  end if;
  update public.exercises set
    name = r.name, name_es = r.name_es, category = r.category, level = r.level, force_type = r.force_type,
    mechanic = r.mechanic, equipment = r.equipment, primary_muscles = r.primary_muscles,
    secondary_muscles = r.secondary_muscles, instructions = r.instructions, instructions_es = r.instructions_es,
    images = r.images, movement_pattern = r.movement_pattern, visibility = r.visibility
  where id = p_id;
end;
$$;
revoke all on function public.update_own_exercise(text, jsonb) from public, anon;
grant execute on function public.update_own_exercise(text, jsonb) to authenticated;

-- ---------- Cambiar solo la visibilidad ----------
create or replace function public.set_own_exercise_visibility(p_id text, p_visibility text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_current text;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if p_visibility is null or p_visibility not in ('personal', 'pareja') then
    raise exception 'La visibilidad no es válida' using errcode = '22023';
  end if;
  select e.visibility into v_current from public.exercises e where e.id = p_id and e.owner_id = v_me for update;
  if not found then
    raise exception 'Ejercicio no encontrado' using errcode = 'P0002';
  end if;
  if p_visibility = 'personal' and v_current = 'pareja'
     and exists (select 1 from public._exercise_usage(p_id) u where u.user_id <> v_me) then
    raise exception 'Tu pareja ya usa este ejercicio: no puede pasar a personal' using errcode = 'DG003';
  end if;
  update public.exercises set visibility = p_visibility where id = p_id;
end;
$$;
revoke all on function public.set_own_exercise_visibility(text, text) from public, anon;
grant execute on function public.set_own_exercise_visibility(text, text) to authenticated;

-- ---------- Borrar ----------
-- Devuelve las rutas de imagen del ejercicio para que el cliente borre los objetos de Storage.
create or replace function public.delete_own_exercise(p_id text)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_images text[];
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select e.images into v_images from public.exercises e where e.id = p_id and e.owner_id = v_me for update;
  if not found then
    raise exception 'Ejercicio no encontrado' using errcode = 'P0002';
  end if;
  if exists (select 1 from public._exercise_usage(p_id) u where u.restrictive or u.user_id <> v_me) then
    raise exception 'El ejercicio está en uso (rutinas, series o preferencias): no se puede borrar'
      using errcode = 'DG002';
  end if;
  delete from public.exercises where id = p_id;
  return v_images;
end;
$$;
revoke all on function public.delete_own_exercise(text) from public, anon;
grant execute on function public.delete_own_exercise(text) to authenticated;

-- ---------- Seguridad: un ejercicio que la persona no puede ver se trata como inexistente ----------
-- Misma lógica que 021, con una sola diferencia: el ejercicio debe ser visible para ESA persona
-- (catálogo, propio o de su pareja con visibilidad 'pareja'). Así el trigger de routine_exercises, la
-- aceptación de rutinas compartidas y exercise_block_reasons nunca aceptan el ejercicio personal de otro.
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
revoke all on function public._exercise_restrictions_for(uuid, text) from public, anon, authenticated;

-- share_routine_with_partner: igual que en 021 más el rechazo DG001.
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
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select r.name, r.goal, r.days_per_week, r.place into v_name, v_goal, v_days, v_place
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
    'goal', v_goal, 'days_per_week', v_days, 'place', v_place,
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
revoke all on function public.share_routine_with_partner(uuid) from public, anon;
grant execute on function public.share_routine_with_partner(uuid) to authenticated;

-- ---------- export_my_data: igual que 022 más 'own_exercises' ----------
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
  return jsonb_build_object(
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
    'own_exercises', coalesce((select jsonb_agg(to_jsonb(x) - 'owner_id' order by x.created_at, x.id) from public.exercises x where x.owner_id = v_me), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

-- ---------- Storage: bucket privado 'exercise-images' ----------
-- Rutas: '<auth.uid()>/<nombre>.webp|jpg'. Lectura: la persona dueña y, si el ejercicio que referencia la
-- imagen tiene visibilidad 'pareja', su pareja (la subconsulta a public.exercises pasa por su RLS, que ya
-- limita a lo visible). Escritura y borrado: solo en la carpeta propia.
do $$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'El esquema storage no existe: se omite el bucket exercise-images. Habilita Storage y vuelve a ejecutar esta migración.';
    return;
  end if;

  begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('exercise-images', 'exercise-images', false, 1048576, array['image/webp', 'image/jpeg'])
  on conflict (id) do update
    set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/webp', 'image/jpeg'];

  drop policy if exists "ejercicio_img_lectura" on storage.objects;
  create policy "ejercicio_img_lectura" on storage.objects
    for select to authenticated
    using (
      bucket_id = 'exercise-images'
      and (
        split_part(name, '/', 1) = (select auth.uid())::text
        or exists (
          select 1 from public.exercises e
          where e.owner_id::text = split_part(storage.objects.name, '/', 1)
            and e.visibility = 'pareja'
            and storage.objects.name = any (e.images)
        )
      )
    );

  drop policy if exists "ejercicio_img_insertar" on storage.objects;
  create policy "ejercicio_img_insertar" on storage.objects
    for insert to authenticated
    with check (
      bucket_id = 'exercise-images'
      and split_part(name, '/', 1) = (select auth.uid())::text
      and name ~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]{8,64}\.(webp|jpg)$'
    );

  -- Sin política de UPDATE a propósito: el cliente sube con upsert:false y nunca renombra ni reemplaza.
  drop policy if exists "ejercicio_img_actualizar" on storage.objects;

  drop policy if exists "ejercicio_img_borrar" on storage.objects;
  create policy "ejercicio_img_borrar" on storage.objects
    for delete to authenticated
    using (bucket_id = 'exercise-images' and split_part(name, '/', 1) = (select auth.uid())::text);
  exception when insufficient_privilege then
    raise notice 'Sin privilegio sobre storage.* (%): crea el bucket exercise-images y sus políticas a mano.', sqlerrm;
  end;
end;
$$;

notify pgrst, 'reload schema';

-- ========== 025_security_limits_account_deletion.sql (límites, borrado de cuenta, purga programada) ==========
-- Seguridad y datos (auditoría): límites de tamaño, ventana de fechas, tope de importación, borrado de
-- cuenta y purga programada del historial. Es seguro ejecutarla más de una vez.
-- Reversa: migrations/down/025_security_limits_account_deletion.down.sql
--
--  1. CHECK de longitud en profiles.full_name (<= 120) y phone (<= 30). (set_logs.reps y weight_kg ya tienen
--     un tope MÁS estricto desde la 006, set_logs_ranges_check: reps <= 200 y weight_kg <= 1000; no se
--     agrega otro.) Se agregan como NOT VALID (no tocan filas existentes, así no se rompe
--     producción si hubiera alguna fuera de rango) y luego se intenta VALIDATE: si hay filas fuera de rango,
--     la migración NO falla, emite un NOTICE con el nombre de la restricción y queda NOT VALID (se aplica a
--     toda fila nueva o modificada). Para limpiar y validar: corregir esas filas y
--     `alter table <tabla> validate constraint <nombre>;`.
--  2. handle_new_user trunca la metadata del registro (nombre 120, teléfono 30) en vez de fallar.
--     Fecha de nacimiento: la edad (14 a 100 años, igual que el cliente) depende de la fecha actual, así que
--     no puede ser un CHECK (no es inmutable). La valida el disparador profiles_birth_date_check al insertar
--     o cambiar birth_date (22023, mensaje claro). No toca filas existentes ni otras actualizaciones del
--     perfil. Si un registro trae una fecha fuera de rango, handle_new_user crea el perfil vacío (ya lo hacía
--     ante cualquier dato mal formado).
--  3. log_workout rechaza started_at de hace más de 180 días (la importación queda exenta mediante la
--     bandera local 'dinovance.importing', que fija import_my_workouts dentro de su transacción).
--     Si falta finished_at ya se usaba now() del servidor (se conserva).
--  4. import_my_workouts rechaza cargas de más de 5 MB.
--  5. delete_my_account(): derecho de supresión. Borra auth.users de quien llama (la cascada existente
--     borra perfil, salud, rutinas, entrenamientos, mensajes, vínculo de pareja, ejercicios propios...).
--     DECISIÓN sobre ejercicios propios que usa la pareja (la FK sin cascada los bloquearía): se TRASPASAN a
--     la persona que los usa: owner_id = esa persona, visibilidad 'personal', SIN imágenes (las fotos están
--     bajo el prefijo del uid que se borra), y se renombran con " (traspasado)" si chocan de nombre. Así a la
--     pareja no se le rompe ninguna rutina ni historial, y no queda ningún dato del usuario borrado salvo el
--     nombre/instrucciones del ejercicio, que ya compartió. Los ejercicios que nadie más usa se borran.
--     El traspaso IGNORA a propósito el tope de 200 ejercicios propios de la persona que hereda: conservar
--     los datos de la pareja (rutinas e historial que usan el ejercicio) prima sobre el tope.
--     Las FOTOS de Storage no se pueden borrar de forma fiable desde SQL: las borra el cliente
--     (AccountService.deleteAccount) ANTES de llamar a esta función.
--  6. purge_audit_log: si la extensión pg_cron está disponible, se programa la purga mensual
--     (día 1, 04:00 UTC); si no, NOTICE y hay que habilitar pg_cron o ejecutarla a mano
--     (select public.purge_audit_log();). Nunca hace fallar la migración.

-- ---------- 1. Restricciones (NOT VALID + intento de validar) ----------
do $$
declare
  c record;
begin
  for c in
    select * from (values
      ('profiles', 'profiles_full_name_len_check', 'full_name is null or char_length(full_name) <= 120'),
      ('profiles', 'profiles_phone_len_check',     'phone is null or char_length(phone) <= 30')
    ) as x(tbl, name, expr)
  loop
    if not exists (
      select 1 from pg_constraint where conname = c.name and conrelid = ('public.' || c.tbl)::regclass
    ) then
      execute format('alter table public.%I add constraint %I check (%s) not valid', c.tbl, c.name, c.expr);
    end if;
    if exists (
      select 1 from pg_constraint
      where conname = c.name and conrelid = ('public.' || c.tbl)::regclass and not convalidated
    ) then
      begin
        execute format('alter table public.%I validate constraint %I', c.tbl, c.name);
      exception when others then
        raise notice 'La restricción public.%.% queda NOT VALID: hay filas existentes fuera de rango (%). Corrígelas y ejecuta ALTER TABLE ... VALIDATE CONSTRAINT.', c.tbl, c.name, sqlerrm;
      end;
    end if;
  end loop;
end;
$$;

-- ---------- 2. handle_new_user: acota la metadata del registro ----------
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
      nullif(left(btrim(new.raw_user_meta_data ->> 'full_name'), 120), ''),
      nullif(left(btrim(new.raw_user_meta_data ->> 'phone'), 30), ''),
      nullif(new.raw_user_meta_data ->> 'birth_date', '')::date,
      nullif(new.raw_user_meta_data ->> 'gender', ''),
      nullif(new.raw_user_meta_data ->> 'weight_kg', '')::numeric,
      nullif(new.raw_user_meta_data ->> 'height_cm', '')::numeric,
      nullif(left(btrim(new.raw_user_meta_data ->> 'country'), 60), '')
    );
  exception when others then
    insert into public.profiles (id) values (new.id);
  end;
  return new;
end;
$$;

-- Edad de 14 a 100 años en profiles.birth_date (validada al guardar, no con CHECK).
create or replace function public.profiles_birth_date_check()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_age integer;
begin
  if new.birth_date is not null and (tg_op = 'INSERT' or new.birth_date is distinct from old.birth_date) then
    v_age := extract(year from age(current_date, new.birth_date))::integer;
    if new.birth_date > current_date or v_age < 14 or v_age > 100 then
      raise exception 'La fecha de nacimiento no es válida: la edad debe estar entre 14 y 100 años'
        using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.profiles_birth_date_check() from public, anon, authenticated;
drop trigger if exists profiles_birth_date_check on public.profiles;
create trigger profiles_birth_date_check
  before insert or update of birth_date on public.profiles
  for each row execute function public.profiles_birth_date_check();

-- ---------- 3. log_workout: ventana de 180 días ----------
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
    client_id, readiness, fatigue, discomfort_areas, discomfort_note, source, discomfort_score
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
    v_discomfort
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
revoke all on function public.log_workout(jsonb) from public, anon;
grant execute on function public.log_workout(jsonb) to authenticated;

-- ---------- 4. import_my_workouts: tope de tamaño ----------
create or replace function public.import_my_workouts(p_workouts jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_w jsonb;
  v_client uuid;
  v_day uuid;
  v_imported int := 0;
  v_skipped int := 0;
  v_rejected jsonb := '[]'::jsonb;
  v_n int := 0;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if jsonb_typeof(p_workouts) <> 'array' or jsonb_array_length(p_workouts) > 2000 then
    raise exception 'Se esperaba una lista de hasta 2000 entrenamientos' using errcode = '22023';
  end if;
  if octet_length(p_workouts::text) > 5 * 1024 * 1024 then
    raise exception 'El archivo de importación supera el máximo de 5 MB' using errcode = '22023';
  end if;

  -- Bandera local de la transacción: log_workout no aplica aquí la ventana de 180 días.
  perform set_config('dinovance.importing', 'on', true);

  for v_w in select value from jsonb_array_elements(p_workouts) loop
    v_n := v_n + 1;
    begin
      -- Sin client_id se deriva uno estable de la fecha de inicio: importar dos veces no duplica.
      v_client := coalesce(
        nullif(v_w ->> 'client_id', '')::uuid,
        md5('dinovance-import:' || (v_w ->> 'started_at'))::uuid
      );
      if exists (select 1 from public.workout_logs where user_id = auth.uid() and (client_id = v_client or id = v_client)) then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      -- El día de rutina solo se conserva si es de una rutina propia que aún existe.
      v_day := nullif(v_w ->> 'routine_day_id', '')::uuid;
      if v_day is not null and not exists (
        select 1 from public.routine_days d join public.routines r on r.id = d.routine_id
        where d.id = v_day and r.user_id = auth.uid()
      ) then
        v_day := null;
      end if;
      perform public.log_workout(
        v_w || jsonb_build_object('client_id', v_client, 'routine_day_id', v_day, 'source', 'importado')
      );
      v_imported := v_imported + 1;
    exception when others then
      v_rejected := v_rejected || jsonb_build_object('index', v_n, 'started_at', v_w ->> 'started_at', 'error', sqlerrm);
    end;
  end loop;

  perform set_config('dinovance.importing', 'off', true);
  return jsonb_build_object('imported', v_imported, 'skipped_existing', v_skipped, 'rejected', v_rejected);
end;
$$;
revoke all on function public.import_my_workouts(jsonb) from public, anon;
grant execute on function public.import_my_workouts(jsonb) to authenticated;

-- ---------- 5. Borrado de cuenta ----------
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  r record;
  v_name text;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;

  -- Ejercicios propios que usa otra persona (la pareja): se traspasan a quien los usa.
  for r in
    select e.id, e.name, h.user_id as heir
    from public.exercises e
    cross join lateral (
      select u.user_id from public._exercise_usage(e.id) u
      where u.user_id <> v_me
      order by u.user_id::text
      limit 1
    ) h
    where e.owner_id = v_me
  loop
    v_name := r.name;
    if exists (select 1 from public.exercises x where x.owner_id = r.heir and lower(x.name) = lower(v_name)) then
      v_name := left(r.name, 40) || ' (traspasado)';
    end if;
    if exists (select 1 from public.exercises x where x.owner_id = r.heir and lower(x.name) = lower(v_name)) then
      v_name := left(r.name, 40) || ' (traspasado ' || substr(md5(r.id), 1, 4) || ')';
    end if;
    update public.exercises
    set owner_id = r.heir, visibility = 'personal', images = '{}', name = v_name
    where id = r.id;
  end loop;

  -- Orden explícito: las claves foráneas hacia exercises no tienen cascada, y en la cascada de auth.users la
  -- fila del ejercicio podría borrarse antes que las rutinas o series que lo usan. Se quita primero lo que
  -- referencia a mis ejercicios (rutinas, entrenamientos con sus series, calificaciones, preferencias)...
  delete from public.workout_logs where user_id = v_me;
  delete from public.exercise_ratings where user_id = v_me;
  delete from public.routines where user_id = v_me;
  delete from public.exercise_preferences where user_id = v_me;
  -- ...luego mis ejercicios propios que quedan (los que usa otra persona ya se traspasaron)...
  delete from public.exercises where owner_id = v_me;
  -- ...y la cascada de claves foráneas borra el resto (perfil, salud, mensajes, vínculo de pareja...).
  delete from auth.users where id = v_me;
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ---------- 6. Purga mensual del historial (pg_cron, si existe) ----------
do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron no está disponible: la purga del historial NO está programada. Habilítala (Dashboard > Database > Extensions) y vuelve a ejecutar esta migración, o ejecuta a mano: select public.purge_audit_log();';
    return;
  end if;
  begin
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'dinovance-purge-audit-log';
    perform cron.schedule('dinovance-purge-audit-log', '0 4 1 * *', 'select public.purge_audit_log()');
  exception when others then
    raise notice 'No se pudo programar la purga con pg_cron (%): habilítalo y vuelve a ejecutar esta migración, o ejecuta a mano: select public.purge_audit_log();', sqlerrm;
  end;
end;
$$;

notify pgrst, 'reload schema';

-- ========== 026_training_mode.sql (modos de entrenamiento básico y avanzado) ==========
-- Modos de entrenamiento "básico" y "avanzado" (Parte C, etapa 1). Es seguro ejecutarla más de una vez.
-- Reversa: migrations/down/026_training_mode.down.sql
--
-- health_profiles.training_mode ('basico' | 'avanzado'): solo cambia la interfaz y qué se puede editar; el
-- motor, las validaciones y los límites son los mismos en ambos modos.
--  * Filas existentes -> 'avanzado' (ya veían todo); filas nuevas -> 'basico' (default).
--  * RLS: sin cambios. health_profiles solo tiene la política "propio" (user_id = auth.uid()); ninguna
--    función ni vista expone esta tabla a la pareja (la pareja solo ve lo que entregan share_routine_with_partner
--    y my_partner, que no leen health_profiles). Por tanto cada persona lee y cambia solo su modo, y el de
--    cada miembro de la pareja es independiente.
--  * export_my_data (to_jsonb(h)) lo incluye sin cambios; delete_my_account lo borra por la cascada del
--    usuario; handle_new_user no toca health_profiles.
--  * save_onboarding: acepta 'training_mode' (texto) y lo guarda SOLO al crear el perfil (por defecto 'basico');
--    al reeditar un perfil existente se ignora, para no pisar el modo elegido. Cambiar de modo después es una
--    actualización directa de la columna (ProfileService.setTrainingMode), que no toca nada más.

-- ---------- 1. Columna ----------
-- add column con default 'avanzado' rellena las filas existentes; luego el default de las nuevas pasa a 'basico'.
alter table public.health_profiles add column if not exists training_mode text not null default 'avanzado';
alter table public.health_profiles alter column training_mode set default 'basico';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'health_profiles_training_mode_check'
                 and conrelid = 'public.health_profiles'::regclass) then
    alter table public.health_profiles
      add constraint health_profiles_training_mode_check check (training_mode in ('basico', 'avanzado'));
  end if;
end;
$$;

-- ---------- 2. save_onboarding: igual que en 019 más training_mode (solo al crear) ----------
create or replace function public.save_onboarding(p_health jsonb, p_injuries jsonb default null)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_key text;
  v_type text;
  v_inj jsonb;
  v_year numeric;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if p_health is null or jsonb_typeof(p_health) <> 'object' or pg_column_size(p_health) > 20000 then
    raise exception 'Cuestionario no válido' using errcode = '22023';
  end if;
  if p_injuries is not null and (jsonb_typeof(p_injuries) <> 'array' or jsonb_array_length(p_injuries) > 30) then
    raise exception 'Lista de lesiones no válida' using errcode = '22023';
  end if;

  -- Tipos de cada campo (null siempre se acepta; los CHECK de la tabla validan los valores).
  for v_key, v_type in
    select * from (values
      ('experience', 'string'), ('days_per_week', 'number'), ('session_minutes', 'number'),
      ('places', 'array'), ('goal', 'string'), ('secondary_goals', 'array'), ('focus_areas', 'array'),
      ('goal_detail', 'string'), ('sports', 'array'), ('training_styles', 'array'),
      ('training_styles_other', 'string'), ('place_equipment', 'object'), ('last_trained', 'string'),
      ('past_activities', 'array'), ('activity_level', 'string'), ('sleep_hours', 'string'),
      ('pregnancy_status', 'string'), ('training_approach', 'string'), ('nutrition_phase', 'string'),
      ('stress_level', 'string'), ('training_mode', 'string'), ('strength_marks', 'object'), ('muscle_frequency', 'object'),
      ('has_medical_condition', 'boolean'), ('medical_notes', 'string'), ('consent_health_data', 'boolean')
    ) as x(k, t)
  loop
    if jsonb_typeof(p_health -> v_key) not in (v_type, 'null') then
      raise exception 'Campo no válido: %', v_key using errcode = '22023';
    end if;
    if v_type = 'array' and jsonb_typeof(p_health -> v_key) = 'array' and (
      jsonb_array_length(p_health -> v_key) > 30
      or exists (
        select 1 from jsonb_array_elements(p_health -> v_key) as e
        where jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') > 100
      )
    ) then
      raise exception 'Lista no válida: %', v_key using errcode = '22023';
    end if;
  end loop;
  if pg_column_size(p_health -> 'place_equipment') > 8000 then
    raise exception 'Equipamiento no válido' using errcode = '22023';
  end if;

  insert into public.health_profiles as h (
    user_id, experience, days_per_week, session_minutes, places, goal, secondary_goals, focus_areas,
    goal_detail, sports, training_styles, training_styles_other, place_equipment, last_trained,
    past_activities, activity_level, sleep_hours, pregnancy_status, training_approach, nutrition_phase,
    stress_level, training_mode, strength_marks, muscle_frequency, has_medical_condition, medical_notes,
    consent_health_data, consent_at
  )
  values (
    v_me,
    p_health ->> 'experience',
    (p_health ->> 'days_per_week')::smallint,
    (p_health ->> 'session_minutes')::smallint,
    array(select jsonb_array_elements_text(coalesce(p_health -> 'places', '[]'))),
    p_health ->> 'goal',
    array(select jsonb_array_elements_text(coalesce(p_health -> 'secondary_goals', '[]'))),
    array(select jsonb_array_elements_text(coalesce(p_health -> 'focus_areas', '[]'))),
    p_health ->> 'goal_detail',
    array(select jsonb_array_elements_text(coalesce(p_health -> 'sports', '[]'))),
    array(select jsonb_array_elements_text(coalesce(p_health -> 'training_styles', '[]'))),
    p_health ->> 'training_styles_other',
    coalesce(nullif(p_health -> 'place_equipment', 'null'), '{}'::jsonb),
    p_health ->> 'last_trained',
    array(select jsonb_array_elements_text(coalesce(p_health -> 'past_activities', '[]'))),
    p_health ->> 'activity_level',
    p_health ->> 'sleep_hours',
    coalesce(p_health ->> 'pregnancy_status', 'no'),
    p_health ->> 'training_approach',
    p_health ->> 'nutrition_phase',
    p_health ->> 'stress_level',
    coalesce(p_health ->> 'training_mode', 'basico'),
    coalesce(nullif(p_health -> 'strength_marks', 'null'), '{}'::jsonb),
    coalesce(nullif(p_health -> 'muscle_frequency', 'null'), '{}'::jsonb),
    coalesce((p_health ->> 'has_medical_condition')::boolean, false),
    p_health ->> 'medical_notes',
    coalesce((p_health ->> 'consent_health_data')::boolean, false),
    now()
  )
  on conflict (user_id) do update set
    experience            = case when p_health ? 'experience' then excluded.experience else h.experience end,
    days_per_week         = case when p_health ? 'days_per_week' then excluded.days_per_week else h.days_per_week end,
    session_minutes       = case when p_health ? 'session_minutes' then excluded.session_minutes else h.session_minutes end,
    places                = case when p_health ? 'places' then excluded.places else h.places end,
    goal                  = case when p_health ? 'goal' then excluded.goal else h.goal end,
    secondary_goals       = case when p_health ? 'secondary_goals' then excluded.secondary_goals else h.secondary_goals end,
    focus_areas           = case when p_health ? 'focus_areas' then excluded.focus_areas else h.focus_areas end,
    goal_detail           = case when p_health ? 'goal_detail' then excluded.goal_detail else h.goal_detail end,
    sports                = case when p_health ? 'sports' then excluded.sports else h.sports end,
    training_styles       = case when p_health ? 'training_styles' then excluded.training_styles else h.training_styles end,
    training_styles_other = case when p_health ? 'training_styles_other' then excluded.training_styles_other else h.training_styles_other end,
    place_equipment       = case when p_health ? 'place_equipment' then excluded.place_equipment else h.place_equipment end,
    last_trained          = case when p_health ? 'last_trained' then excluded.last_trained else h.last_trained end,
    past_activities       = case when p_health ? 'past_activities' then excluded.past_activities else h.past_activities end,
    activity_level        = case when p_health ? 'activity_level' then excluded.activity_level else h.activity_level end,
    sleep_hours           = case when p_health ? 'sleep_hours' then excluded.sleep_hours else h.sleep_hours end,
    pregnancy_status      = case when p_health ? 'pregnancy_status' then excluded.pregnancy_status else h.pregnancy_status end,
    training_approach     = case when p_health ? 'training_approach' then excluded.training_approach else h.training_approach end,
    nutrition_phase       = case when p_health ? 'nutrition_phase' then excluded.nutrition_phase else h.nutrition_phase end,
    stress_level          = case when p_health ? 'stress_level' then excluded.stress_level else h.stress_level end,
    strength_marks        = case when p_health ? 'strength_marks' then excluded.strength_marks else h.strength_marks end,
    muscle_frequency      = case when p_health ? 'muscle_frequency' then excluded.muscle_frequency else h.muscle_frequency end,
    has_medical_condition = case when p_health ? 'has_medical_condition' then excluded.has_medical_condition else h.has_medical_condition end,
    medical_notes         = case when p_health ? 'medical_notes' then excluded.medical_notes else h.medical_notes end,
    consent_health_data   = case when p_health ? 'consent_health_data' then excluded.consent_health_data else h.consent_health_data end,
    consent_at            = excluded.consent_at;

  -- Lesiones y cirugías: sin lista no se tocan; con lista se reemplaza completa.
  if p_injuries is null then
    return;
  end if;
  for v_inj in select value from jsonb_array_elements(p_injuries) loop
    if jsonb_typeof(v_inj) <> 'object'
       or jsonb_typeof(v_inj -> 'body_area') is distinct from 'string'
       or jsonb_typeof(v_inj -> 'kind') is distinct from 'string'
       or jsonb_typeof(v_inj -> 'status') not in ('string', 'null')
       or jsonb_typeof(v_inj -> 'year') not in ('number', 'null')
       or jsonb_typeof(v_inj -> 'description') not in ('string', 'null')
       or char_length(v_inj ->> 'description') > 300 then
      raise exception 'Lesión no válida' using errcode = '22023';
    end if;
    v_year := (v_inj ->> 'year')::numeric;
    if v_year is not null and (v_year <> trunc(v_year) or v_year < 1950 or v_year > extract(year from now())) then
      raise exception 'Año de la lesión no válido' using errcode = '22023';
    end if;
  end loop;
  delete from public.injury_records where user_id = v_me;
  insert into public.injury_records (user_id, body_area, kind, status, year, description)
  select v_me, i ->> 'body_area', i ->> 'kind', coalesce(i ->> 'status', 'activa'),
         (i ->> 'year')::smallint, nullif(trim(i ->> 'description'), '')
  from jsonb_array_elements(p_injuries) as i;
end;
$$;

revoke all on function public.save_onboarding(jsonb, jsonb) from public, anon;
grant execute on function public.save_onboarding(jsonb, jsonb) to authenticated;

notify pgrst, 'reload schema';

-- ========== 028_user_quotas_partner.sql (cuotas por persona, invitaciones de pareja verificadas, cuota de Storage) ==========
-- Lote 2 de la auditoría de seguridad: cuotas de filas por persona, invitaciones de pareja verificadas y con
-- caducidad, cuota de Storage y menos amplificación del historial. Es seguro ejecutarla más de una vez.
-- Reversa: migrations/down/028_user_quotas_partner.down.sql
--
--  1. H-1 Cuotas por persona. Las tablas con política "propio ALL" aceptan inserciones directas desde la API
--     (supabase-js con la clave pública), así que sin tope una cuenta podía crear cientos de miles de filas en
--     segundos. Un disparador BEFORE INSERT (enforce_row_quota) cuenta con el índice existente y rechaza con
--     SQLSTATE DG010 y mensaje en español. Los topes son holgados para dos personas durante muchos años:
--       workout_logs           20.000 por persona  (2 sesiones al día durante ~27 años)
--       set_logs                  300 por entrenamiento (igual que log_workout; 20.000 x 300 acota el total)
--       exercise_ratings           50 por entrenamiento (igual que log_workout)
--       body_metrics           10.000 por persona  (un peso al día durante ~27 años; hay un registro por fecha)
--       body_measurements      20.000 por persona  (hasta ~10 medidas por fecha durante ~5 años o más)
--       injury_records            200 por persona  (el cuestionario acepta 30)
--       routines                  100 por persona  (la app ya limita a 50 al aceptar y compartir)
--       routine_exercises          60 por día      (save_routine acepta 15; margen para el creador manual)
--       fitness_goals             200 por persona
--       weekly_reports          2.000 por persona  (uno por semana: ~38 años)
--       load_recommendations   30.000 por persona  (ejercicio x semana: ~30 ejercicios x 52 x 19 años)
--       adaptation_decisions   20.000 por persona  (las genera cada entrenamiento)
--     Sin disparador porque ya están acotadas: routine_days (día 1 a 7, único por rutina), exercise_preferences
--     y exercise_load_settings (clave primaria persona+ejercicio, con clave foránea al catálogo), exercises
--     propios (200, DG004, create_own_exercise), profiles y health_profiles (una fila por persona).
--     El conteo se detiene en el tope (limit), así cuesta lo mismo a volumen alto (ver EXPLAIN en la prueba).
--     Es una cuota blanda: dos inserciones simultáneas justo en el límite pueden pasarse por una fila.
--     Un upsert que termina en UPDATE también pasa por el BEFORE INSERT: en el tope exacto se rechaza.
--  2. H-1 import_my_workouts: máximo 2.000 por llamada (ya existía) y 2.000 importados por persona y día,
--     con un contador propio (import_usage). Lo que excede se informa como rechazado; no se pierde lo
--     importado. Un reintento del mismo archivo no consume cupo (los ya guardados se omiten).
--  3. H-1 audit_log: ya no se audita un UPDATE sin cambios (sigue igual), y las modificaciones (UPDATE) de una
--     persona se limitan a 10.000 entradas por 24 h (1.000 en tablas con solo metadatos: salud, lesiones,
--     peso, perfil). Pasado el tope no se escribe más y se deja UNA marca por día (table_name '_audit_cap').
--     DELETE se audita siempre (cada borrado necesita una fila que insertar antes, así que no amplifica).
--  4. H-2 invite_partner solo vincula con cuentas de correo CONFIRMADO (auth.users.email_confirmed_at);
--     la respuesta sigue siendo neutra (un id) exista o no la cuenta.
--  5. H-3 Invitaciones: las pendientes caducan a los 7 días (las caducadas se ignoran y se borran al invitar,
--     responder o consultar). Máximo 1 invitación pendiente enviada por persona. Una invitación de un tercero
--     ya no bloquea a quien invita al mismo destino: el destino puede tener hasta 5 pendientes recibidas
--     (la sexta recibe la respuesta neutra). Al aceptar una, se borran las demás pendientes de ambas personas.
--     my_partner devuelve primero el vínculo aceptado y luego las invitaciones recibidas, la más nueva primero.
--  6. H-4 Storage: la política de INSERT del bucket exercise-images limita a 600 objetos por carpeta de
--     persona (3 fotos x 200 ejercicios propios). Lo que SQL no puede hacer: cuota en bytes (el límite por
--     archivo de 1 MB lo impone el bucket) ni borrar objetos huérfanos (storage.delete solo existe por la API).
--  7. H-11 Se intenta quitar los privilegios por defecto amplios de supabase_admin en public; si el rol que
--     migra no puede (Supabase alojado), solo emite un NOTICE.

-- ---------- 1. Cuotas por persona ----------
create or replace function public.enforce_row_quota()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  -- TG_ARGV: [0] columna que identifica a quien cuenta, [1] tope, [2] nombre en plural para el mensaje.
  v_key uuid := (to_jsonb(new) ->> tg_argv[0])::uuid;
  v_limit integer := tg_argv[1]::integer;
  v_n integer;
begin
  if v_key is null then
    return new;
  end if;
  execute format('select count(*) from (select 1 from public.%I where %I = $1 limit %s) q',
                 tg_table_name, tg_argv[0], v_limit)
    into v_n using v_key;
  if v_n >= v_limit then
    raise exception 'Llegaste al máximo de % % guardados', v_limit, tg_argv[2]
      using errcode = 'DG010', detail = tg_table_name;
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_row_quota() from public, anon, authenticated;

do $$
declare
  t record;
begin
  for t in
    select * from (values
      ('workout_logs',          'user_id',    20000, 'entrenamientos'),
      ('set_logs',              'workout_id',   300, 'series por entrenamiento'),
      ('exercise_ratings',      'workout_id',    50, 'calificaciones por entrenamiento'),
      ('body_metrics',          'user_id',    10000, 'registros de peso'),
      ('body_measurements',     'user_id',    20000, 'medidas corporales'),
      ('injury_records',        'user_id',      200, 'lesiones'),
      ('routines',              'user_id',      100, 'rutinas'),
      ('routine_exercises',     'day_id',        60, 'ejercicios por día'),
      ('fitness_goals',         'user_id',      200, 'metas'),
      ('weekly_reports',        'user_id',     2000, 'informes semanales'),
      ('load_recommendations',  'user_id',    30000, 'recomendaciones de carga'),
      ('adaptation_decisions',  'user_id',    20000, 'decisiones de adaptación')
    ) as x(tbl, col, lim, label)
  loop
    if to_regclass('public.' || quote_ident(t.tbl)) is not null then
      execute format('drop trigger if exists quota_%I on public.%I', t.tbl, t.tbl);
      execute format(
        'create trigger quota_%I before insert on public.%I for each row execute function public.enforce_row_quota(%L, %L, %L)',
        t.tbl, t.tbl, t.col, t.lim::text, t.label);
    end if;
  end loop;
end;
$$;

-- ---------- 2. Cupo diario de importación ----------
create table if not exists public.import_usage (
  user_id   uuid not null references auth.users(id) on delete cascade,
  day       date not null,
  imported  integer not null default 0 check (imported >= 0),
  primary key (user_id, day)
);
alter table public.import_usage enable row level security;
drop policy if exists "importacion_lectura" on public.import_usage;
create policy "importacion_lectura" on public.import_usage
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on table public.import_usage from public, anon, authenticated;
grant select on public.import_usage to authenticated;

-- Suma lo importado hoy por quien llama. Solo la usa import_my_workouts; si alguien la invoca a mano solo
-- consume su propio cupo.
create or replace function public.record_import_usage(p_n integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if p_n is null or p_n < 0 or p_n > 2000 then
    raise exception 'Cantidad no válida' using errcode = '22023';
  end if;
  insert into public.import_usage (user_id, day, imported)
  values (auth.uid(), current_date, p_n)
  on conflict (user_id, day) do update set imported = public.import_usage.imported + excluded.imported;
  -- Solo se conservan unos días: lo antiguo no sirve para nada.
  delete from public.import_usage where user_id = auth.uid() and day < current_date - 7;
end;
$$;
revoke all on function public.record_import_usage(integer) from public, anon;
grant execute on function public.record_import_usage(integer) to authenticated;

create or replace function public.import_my_workouts(p_workouts jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_w jsonb;
  v_client uuid;
  v_day uuid;
  v_imported int := 0;
  v_skipped int := 0;
  v_rejected jsonb := '[]'::jsonb;
  v_n int := 0;
  v_budget int;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if jsonb_typeof(p_workouts) <> 'array' or jsonb_array_length(p_workouts) > 2000 then
    raise exception 'Se esperaba una lista de hasta 2000 entrenamientos' using errcode = '22023';
  end if;
  if octet_length(p_workouts::text) > 5 * 1024 * 1024 then
    raise exception 'El archivo de importación supera el máximo de 5 MB' using errcode = '22023';
  end if;

  -- Cupo diario: 2.000 entrenamientos importados por persona y día (dos importaciones simultáneas se
  -- serializan para no pasarse).
  perform pg_advisory_xact_lock(hashtextextended('import:' || auth.uid()::text, 0));
  v_budget := 2000 - coalesce((select u.imported from public.import_usage u
                               where u.user_id = auth.uid() and u.day = current_date), 0);

  -- Bandera local de la transacción: log_workout no aplica aquí la ventana de 180 días.
  perform set_config('dinovance.importing', 'on', true);

  for v_w in select value from jsonb_array_elements(p_workouts) loop
    v_n := v_n + 1;
    begin
      -- Sin client_id se deriva uno estable de la fecha de inicio: importar dos veces no duplica.
      v_client := coalesce(
        nullif(v_w ->> 'client_id', '')::uuid,
        md5('dinovance-import:' || (v_w ->> 'started_at'))::uuid
      );
      if exists (select 1 from public.workout_logs where user_id = auth.uid() and (client_id = v_client or id = v_client)) then
        v_skipped := v_skipped + 1;
        continue;
      end if;
      if v_imported >= v_budget then
        v_rejected := v_rejected || jsonb_build_object('index', v_n, 'started_at', v_w ->> 'started_at',
          'error', 'Llegaste al máximo de 2000 entrenamientos importados por día: vuelve a importar mañana');
        continue;
      end if;
      -- El día de rutina solo se conserva si es de una rutina propia que aún existe.
      v_day := nullif(v_w ->> 'routine_day_id', '')::uuid;
      if v_day is not null and not exists (
        select 1 from public.routine_days d join public.routines r on r.id = d.routine_id
        where d.id = v_day and r.user_id = auth.uid()
      ) then
        v_day := null;
      end if;
      perform public.log_workout(
        v_w || jsonb_build_object('client_id', v_client, 'routine_day_id', v_day, 'source', 'importado')
      );
      v_imported := v_imported + 1;
    exception when others then
      v_rejected := v_rejected || jsonb_build_object('index', v_n, 'started_at', v_w ->> 'started_at', 'error', sqlerrm);
    end;
  end loop;

  perform set_config('dinovance.importing', 'off', true);
  if v_imported > 0 then
    perform public.record_import_usage(v_imported);
  end if;
  return jsonb_build_object('imported', v_imported, 'skipped_existing', v_skipped, 'rejected', v_rejected);
end;
$$;
revoke all on function public.import_my_workouts(jsonb) from public, anon;
grant execute on function public.import_my_workouts(jsonb) to authenticated;

-- ---------- 3. audit_log: tope de modificaciones por día ----------
-- Igual que en 019, más el tope de UPDATE por persona y 24 h (ver arriba). Firma y privilegios sin cambios.
create or replace function public.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := case when tg_op = 'UPDATE' then to_jsonb(new) else null end;
  v_meta boolean := tg_nargs > 2 and tg_argv[2] = 'meta';
  v_cols text[] := case when tg_nargs > 2 and tg_argv[2] <> 'meta' then string_to_array(tg_argv[2], ',') end;
  v_owner uuid;
  v_changed jsonb;
  v_cap integer := case when tg_nargs > 2 and tg_argv[2] = 'meta' then 1000 else 10000 end;
  v_n integer;
begin
  if tg_op = 'UPDATE' and v_old = v_new then
    return new;
  end if;
  if tg_argv[0] = 'workout' then
    select user_id into v_owner from public.workout_logs where id = (v_old ->> 'workout_id')::uuid;
    -- El entrenamiento padre se borró en la misma sentencia (cascada). Por la API solo puede
    -- hacerlo su dueña (RLS), así que se atribuye a quien llama SOLO si es una petición de la app.
    if v_owner is null and current_setting('role', true) = 'authenticated' then
      v_owner := auth.uid();
    end if;
  else
    v_owner := (v_old ->> tg_argv[0])::uuid;
  end if;
  -- Sin una dueña que exista no se registra nada. Así, al borrar una cuenta, la cascada no vuelve
  -- a escribir su historial (que se borra por la clave foránea audit_log_owner_fkey) ni se atribuye
  -- a otra persona.
  if v_owner is null or not exists (select 1 from auth.users u where u.id = v_owner) then
    return coalesce(new, old);
  end if;
  -- Tope de modificaciones por persona y 24 h: pasado el tope solo queda una marca por día.
  if tg_op = 'UPDATE' then
    select count(*) into v_n from (
      select 1 from public.audit_log a
      where a.owner_id = v_owner and a.changed_at > now() - interval '1 day' and a.action = 'UPDATE'
        and a.table_name <> '_audit_cap'
      limit v_cap
    ) q;
    if v_n >= v_cap then
      if not exists (select 1 from public.audit_log a
                     where a.owner_id = v_owner and a.table_name = '_audit_cap'
                       and a.changed_at > now() - interval '1 day') then
        insert into public.audit_log (owner_id, changed_by, table_name, row_id, action, old_data, new_data)
        values (v_owner, auth.uid(), '_audit_cap', '-', 'UPDATE',
                jsonb_build_object('capped', true, 'cap', v_cap, 'first_table', tg_table_name), null);
      end if;
      return new;
    end if;
  end if;
  if v_meta then
    select coalesce(jsonb_agg(k order by k), '[]'::jsonb) into v_changed
    from jsonb_object_keys(v_old) as k
    where tg_op = 'DELETE' or (v_old -> k) is distinct from (v_new -> k);
    v_old := jsonb_build_object('redacted', true, 'changed_columns', v_changed);
    v_new := null;
  elsif v_cols is not null then
    select coalesce(jsonb_agg(k order by k), '[]'::jsonb) into v_changed
    from unnest(v_cols) as k
    where v_old ? k and (tg_op = 'DELETE' or (v_old -> k) is distinct from (v_new -> k));
    v_old := (v_old - v_cols) || jsonb_build_object('redacted_columns', v_changed);
    v_new := v_new - v_cols;
  end if;
  insert into public.audit_log (owner_id, changed_by, table_name, row_id, action, old_data, new_data)
  values (v_owner, auth.uid(), tg_table_name, (to_jsonb(old)) ->> tg_argv[1], tg_op, v_old, v_new);
  return coalesce(new, old);
end;
$$;
revoke all on function public.audit_row() from public, anon, authenticated;

-- ---------- 4 y 5. Invitaciones de pareja: correo confirmado, caducidad y sin bloqueo por terceros ----------
create or replace function public.invite_partner(p_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email, '')));
  v_other uuid;
  v_id uuid;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if v_email = '' or char_length(v_email) > 254 then
    raise exception 'Correo no válido' using errcode = '22023';
  end if;
  if exists (select 1 from auth.users where id = v_me and lower(email) = v_email) then
    raise exception 'No puedes vincularte contigo' using errcode = '22023';
  end if;
  -- Solo cuentas con el correo confirmado: nadie puede vincularse con un correo ajeno sin demostrar que es suyo.
  select u.id into v_other from auth.users u
  where lower(u.email) = v_email and u.email_confirmed_at is not null limit 1;
  -- Las invitaciones pendientes caducadas (7 días) no bloquean a nadie: se borran.
  delete from public.partner_links l
  where l.status = 'pendiente' and l.created_at < now() - interval '7 days'
    and (v_me in (l.requester_id, l.partner_id) or (v_other is not null and v_other in (l.requester_id, l.partner_id)));
  -- Errores que solo dependen de quien invita: vínculo aceptado, o ya tiene una invitación enviada pendiente.
  if exists (select 1 from public.partner_links
             where requester_id = v_me or (status = 'aceptada' and partner_id = v_me)) then
    raise exception 'Ya tienes un vínculo de pareja' using errcode = '23505';
  end if;
  -- Respuesta neutra (un id cualquiera) si no existe, no está confirmada, ya tiene pareja o ya recibió 5
  -- invitaciones pendientes. Una invitación pendiente de un tercero NO impide invitarla.
  if v_other is null
     or exists (select 1 from public.partner_links where status = 'aceptada' and v_other in (requester_id, partner_id))
     or (select count(*) from public.partner_links where status = 'pendiente' and partner_id = v_other) >= 5 then
    return gen_random_uuid();
  end if;
  insert into public.partner_links (requester_id, partner_id) values (v_me, v_other)
  on conflict do nothing
  returning id into v_id;
  return coalesce(v_id, gen_random_uuid());
end;
$$;

create or replace function public.respond_partner(p_link_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_req uuid;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  delete from public.partner_links l
  where l.status = 'pendiente' and l.created_at < now() - interval '7 days' and v_me in (l.requester_id, l.partner_id);
  select requester_id into v_req from public.partner_links
  where id = p_link_id and partner_id = v_me and status = 'pendiente';
  if v_req is null then
    raise exception 'Invitación no encontrada' using errcode = 'P0002';
  end if;
  if p_accept then
    if exists (select 1 from public.partner_links
               where status = 'aceptada' and (v_me in (requester_id, partner_id) or v_req in (requester_id, partner_id))) then
      raise exception 'Alguna de las dos cuentas ya tiene un vínculo de pareja' using errcode = '23505';
    end if;
    update public.partner_links set status = 'aceptada', accepted_at = now() where id = p_link_id;
    -- Las demás invitaciones pendientes de ambas personas ya no tienen sentido.
    delete from public.partner_links
    where status = 'pendiente' and id <> p_link_id
      and (requester_id in (v_me, v_req) or partner_id in (v_me, v_req));
  else
    delete from public.partner_links where id = p_link_id;
  end if;
end;
$$;

create or replace function public.my_partner()
returns table (
  link_id uuid,
  partner_user_id uuid,
  partner_name text,
  status text,
  i_invited boolean,
  i_share boolean,
  partner_shares boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    l.id,
    case
      when l.status = 'pendiente' and l.requester_id = auth.uid() then null
      when l.requester_id = auth.uid() then l.partner_id
      else l.requester_id
    end,
    case
      when l.status = 'pendiente' and l.requester_id = auth.uid() then 'Invitación pendiente'
      else coalesce(nullif(p.full_name, ''), 'Tu pareja')
    end,
    l.status,
    l.requester_id = auth.uid(),
    case when l.requester_id = auth.uid() then l.requester_shares_stats else l.partner_shares_stats end,
    case when l.requester_id = auth.uid() then l.partner_shares_stats else l.requester_shares_stats end
  from public.partner_links l
  left join public.profiles p
    on p.id = case when l.requester_id = auth.uid() then l.partner_id else l.requester_id end
  where auth.uid() in (l.requester_id, l.partner_id)
    and (l.status = 'aceptada' or l.created_at > now() - interval '7 days')
  order by (l.status = 'aceptada') desc, l.created_at desc;
$$;

revoke all on function public.invite_partner(text) from public, anon;
revoke all on function public.respond_partner(uuid, boolean) from public, anon;
revoke all on function public.my_partner() from public, anon;
grant execute on function public.invite_partner(text) to authenticated;
grant execute on function public.respond_partner(uuid, boolean) to authenticated;
grant execute on function public.my_partner() to authenticated;

-- ---------- 6. Storage: tope de objetos por carpeta ----------
-- La política de INSERT no puede consultar storage.objects directamente (Postgres detecta recursión entre sus
-- propias políticas), así que cuenta una función SECURITY DEFINER que solo mira la carpeta de quien llama.
create or replace function public.own_exercise_image_count()
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_n integer := 0;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if to_regclass('storage.objects') is not null then
    -- Rango de nombres con la ordenación "C" del índice (bucket_id, name) de Storage.
    execute 'select count(*)::integer from storage.objects o where o.bucket_id = ''exercise-images''
             and o.name collate "C" >= ($1 || ''/'') collate "C" and o.name collate "C" < ($1 || ''0'') collate "C"'
      into v_n using v_me::text;
  end if;
  return v_n;
end;
$$;
revoke all on function public.own_exercise_image_count() from public, anon;
grant execute on function public.own_exercise_image_count() to authenticated;

do $$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise notice 'El esquema storage no existe: se omite la cuota del bucket exercise-images.';
    return;
  end if;
  begin
    drop policy if exists "ejercicio_img_insertar" on storage.objects;
    -- Igual que en 024 (carpeta propia y nombre <uid>/<nombre>.webp|jpg) más un máximo de 600 objetos por carpeta.
    create policy "ejercicio_img_insertar" on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'exercise-images'
        and split_part(name, '/', 1) = (select auth.uid())::text
        and name ~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]{8,64}\.(webp|jpg)$'
        and (select public.own_exercise_image_count()) < 600
      );
  exception when insufficient_privilege then
    raise notice 'Sin privilegio sobre storage.* (%): aplica a mano la política ejercicio_img_insertar con el tope de 600 objetos (ver 028).', sqlerrm;
  end;
end;
$$;

-- ---------- 7. Privilegios por defecto de supabase_admin ----------
do $$
begin
  alter default privileges for role supabase_admin in schema public revoke all on tables from anon;
  alter default privileges for role supabase_admin in schema public revoke all on sequences from anon;
  alter default privileges for role supabase_admin in schema public revoke all on functions from anon;
  alter default privileges for role supabase_admin in schema public revoke truncate, references, trigger on tables from authenticated;
exception when insufficient_privilege then
  raise notice 'No se pueden cambiar los privilegios por defecto de supabase_admin (%): es lo esperado en Supabase alojado; las migraciones ya revocan de forma explícita en cada tabla.', sqlerrm;
end;
$$;

notify pgrst, 'reload schema';

-- ========== 029_perf_rpcs.sql (rendimiento de datos: RPC agregadas, huella del catálogo, índices) ==========
-- Reversa: migrations/down/029_perf_rpcs.down.sql
-- 029: rendimiento de datos (Lote 3a de la auditoría 0.0.6). Solo AGREGA funciones e índices.
--
--  * catalog_fingerprint(): huella md5 del catálogo global (ejercicios sin dueño, músculos, áreas y
--    contraindicaciones). El cliente guarda el catálogo en IndexedDB y solo lo vuelve a descargar si la huella cambia.
--  * exercise_recent_sessions(ids, n): las últimas n sesiones de cada ejercicio (series incluidas, con tipo y motivo
--    de serie corta) en una sola consulta, en vez de bajar todo el historial y quedarse con unas pocas.
--  * performed_exercise_ids(desde): ejercicios con repeticiones registradas, sin descargar una fila por serie.
--  * store_recommendations(jsonb): guarda en lote las recomendaciones de carga (antes, una consulta + una escritura
--    por ejercicio y semana). Una ya aceptada o rechazada no se reescribe.
--  * export_my_data(): igual que 024, pero sin claves nulas (jsonb_strip_nulls): respaldos mucho más pequeños.
--    La importación trata "clave ausente" igual que "null" (->> devuelve null en ambos casos).
--  * Índices en claves foráneas que no lo tenían.
-- Todas las funciones son SECURITY INVOKER: respetan el RLS de quien llama. Sin sesión fallan con 42501.
-- Compatibilidad: la app anterior no las usa; no cambia ninguna firma existente.

-- ---------- Huella del catálogo ----------
create or replace function public.catalog_fingerprint()
returns text
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  return md5(concat_ws('|',
    (select coalesce(md5(string_agg(md5(t::text), '' order by md5(t::text))), '') from public.exercises t where t.owner_id is null),
    (select coalesce(md5(string_agg(md5(t::text), '' order by md5(t::text))), '') from public.exercise_muscles t),
    (select coalesce(md5(string_agg(md5(t::text), '' order by md5(t::text))), '') from public.area_muscles t),
    (select coalesce(md5(string_agg(md5(t::text), '' order by md5(t::text))), '') from public.exercise_contraindications t)
  ));
end;
$$;
revoke all on function public.catalog_fingerprint() from public, anon;
grant execute on function public.catalog_fingerprint() to authenticated;

-- ---------- Últimas sesiones por ejercicio ----------
create or replace function public.exercise_recent_sessions(p_exercise_ids text[], p_sessions integer default 8)
returns table (
  id uuid,
  workout_id uuid,
  exercise_id text,
  set_number smallint,
  reps smallint,
  load_value numeric,
  load_unit text,
  rir smallint,
  started_at timestamptz,
  set_kind text,
  shortfall_reason text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_n integer := greatest(1, least(coalesce(p_sessions, 8), 500));
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if p_exercise_ids is null or cardinality(p_exercise_ids) > 1000 then
    raise exception 'Se esperaba una lista de hasta 1000 ejercicios' using errcode = '22023';
  end if;
  return query
  with ranked as (
    select s.id, s.workout_id, s.exercise_id, s.set_number, s.reps, s.load_value, s.load_unit, s.rir,
           w.started_at, s.set_kind, s.shortfall_reason,
           dense_rank() over (partition by s.exercise_id order by w.started_at desc, w.id desc) as rk
    from public.set_logs s
    join public.workout_logs w on w.id = s.workout_id
    where w.finished_at is not null
      and s.exercise_id = any (p_exercise_ids)
  )
  select r.id, r.workout_id, r.exercise_id, r.set_number, r.reps, r.load_value, r.load_unit, r.rir,
         r.started_at, r.set_kind, r.shortfall_reason
  from ranked r
  where r.rk <= v_n
  order by r.exercise_id, r.started_at, r.workout_id, r.set_number, r.id;
end;
$$;
revoke all on function public.exercise_recent_sessions(text[], integer) from public, anon;
grant execute on function public.exercise_recent_sessions(text[], integer) to authenticated;

-- ---------- Ejercicios realizados ----------
create or replace function public.performed_exercise_ids(p_since timestamptz default null)
returns setof text
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  return query
  select distinct h.exercise_id
  from public.set_history h
  where h.started_at >= coalesce(p_since, now() - interval '365 days')
    and h.reps is not null
  order by 1;
end;
$$;
revoke all on function public.performed_exercise_ids(timestamptz) from public, anon;
grant execute on function public.performed_exercise_ids(timestamptz) to authenticated;

-- ---------- Recomendaciones de carga en lote ----------
create or replace function public.store_recommendations(p_rows jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_n integer;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 400 then
    raise exception 'Se esperaba una lista de hasta 400 recomendaciones' using errcode = '22023';
  end if;
  -- El dueño siempre es quien llama (auth.uid()); un user_id enviado por el cliente se ignora. Una fila repetida
  -- (mismo ejercicio y semana) en el mismo lote se reduce a una sola (ON CONFLICT no admite dos veces la misma clave).
  insert into public.load_recommendations
    (user_id, exercise_id, week_start, action, current_value, suggested_value, load_unit, reason, evidence)
  select auth.uid(), x.exercise_id, x.week_start, x.action, x.current_value, x.suggested_value,
         coalesce(x.load_unit, 'kg'), left(x.reason, 600), coalesce(x.evidence, '{}'::jsonb)
  from (
    select distinct on (r.exercise_id, r.week_start) r.*
    from jsonb_to_recordset(p_rows) as r(
      exercise_id text, week_start date, action text, current_value numeric, suggested_value numeric,
      load_unit text, reason text, evidence jsonb
    )
    order by r.exercise_id, r.week_start
  ) x
  on conflict (user_id, exercise_id, week_start) do update
    set action = excluded.action,
        current_value = excluded.current_value,
        suggested_value = excluded.suggested_value,
        load_unit = excluded.load_unit,
        reason = excluded.reason,
        evidence = excluded.evidence
    where public.load_recommendations.status = 'pendiente';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.store_recommendations(jsonb) from public, anon;
grant execute on function public.store_recommendations(jsonb) to authenticated;

-- ---------- Índices en claves foráneas ----------
create index if not exists set_logs_workout_exercise_idx on public.set_logs (workout_id, exercise_id);
create index if not exists routine_exercises_exercise_idx on public.routine_exercises (exercise_id);
create index if not exists exercise_preferences_exercise_idx on public.exercise_preferences (exercise_id);
create index if not exists exercise_ratings_exercise_idx on public.exercise_ratings (exercise_id);

-- ---------- export_my_data: sin claves nulas ----------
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
    'own_exercises', coalesce((select jsonb_agg(to_jsonb(x) - 'owner_id' order by x.created_at, x.id) from public.exercises x where x.owner_id = v_me), '[]'::jsonb)
  ));
end;
$$;
revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

notify pgrst, 'reload schema';

-- ========== 030_own_gear_update_routine.sql (implementos propios y edición completa de rutinas) ==========
-- Reversa: migrations/down/030_own_gear_update_routine.down.sql
-- 030: implementos propios, edición completa de rutinas. Solo AGREGA tablas y funciones; no cambia ninguna firma.
-- Es seguro ejecutarla más de una vez. Reversa: migrations/down/030_own_gear_update_routine.down.sql
--
--  1. own_gear: implementos que crea cada persona ("Máquina de aductores del gym"). Su código es 'propio:<uuid>'.
--     RLS por dueño; máximo 50 por persona (cuota DG010); nombre de 1 a 40 caracteres, sin controles, único por
--     persona sin distinguir mayúsculas. El borrado va SOLO por delete_own_gear (el DELETE directo está revocado).
--  2. Los códigos 'propio:<uuid>' guardados en health_profiles.place_equipment deben ser implementos de la propia
--     persona (disparador). Un ejercicio propio puede exigir implementos propios en exercises.required_gear
--     (hasta 3; solo del dueño del ejercicio): create/update_own_exercise y _own_exercise_clean lo validan.
--  3. delete_own_gear: bloquea (DG011) si algún ejercicio propio del dueño lo exige; si no, lo quita de
--     place_equipment y lo borra.
--  4. update_routine(p_routine_id, p_routine): edición completa y ATÓMICA de una rutina (activa o no) sin cambiar
--     cuál está activa. Los días que llegan con "id" se ACTUALIZAN (el historial de entrenamientos
--     workout_logs.routine_day_id se conserva); los sin id se crean; los que ya no vienen se borran. Para poder
--     reordenar días (intercambiar day_index) el UNIQUE (routine_id, day_index) pasa a ser DEFERRABLE (mismos
--     datos y misma garantía al terminar la transacción).
-- Compatibilidad: la app anterior no usa nada de esto y sigue funcionando.

-- ---------- 1. Implementos propios ----------
create table if not exists public.own_gear (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 40 and name = btrim(name) and name !~ '[[:cntrl:]]'),
  created_at timestamptz not null default now()
);
create unique index if not exists own_gear_user_name_uniq on public.own_gear (user_id, lower(name));

alter table public.own_gear enable row level security;
drop policy if exists "propio_lectura" on public.own_gear;
drop policy if exists "propio_alta" on public.own_gear;
drop policy if exists "propio_cambio" on public.own_gear;
create policy "propio_lectura" on public.own_gear
  for select to authenticated using (user_id = (select auth.uid()));
create policy "propio_alta" on public.own_gear
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "propio_cambio" on public.own_gear
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on table public.own_gear from public, anon, authenticated;
grant select, insert on public.own_gear to authenticated;
grant update (name) on public.own_gear to authenticated;

drop trigger if exists quota_own_gear on public.own_gear;
create trigger quota_own_gear before insert on public.own_gear
  for each row execute function public.enforce_row_quota('user_id', '50', 'implementos propios');

-- ---------- 2. Los códigos 'propio:' deben ser de la propia persona ----------
-- Interna. Lanza 22023 si algún código 'propio:<uuid>' no es un implemento de p_uid (o no tiene ese formato).
-- VOLATILE a propósito: toma FOR SHARE sobre el implemento (un STABLE no puede bloquear filas).
create or replace function public._assert_own_gear(p_uid uuid, p_codes text[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_code text;
begin
  foreach v_code in array coalesce(p_codes, '{}'::text[]) loop
    if v_code is null or v_code !~ '^propio:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not exists (select 1 from public.own_gear g
                      where g.user_id = p_uid and g.id = substr(v_code, 8)::uuid for share) then
      raise exception 'Un implemento propio no existe o no es tuyo' using errcode = '22023';
    end if;
  end loop;
end;
$$;
revoke all on function public._assert_own_gear(uuid, text[]) from public, anon, authenticated;

create or replace function public.check_place_equipment_own_gear()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_codes text[];
begin
  if tg_op = 'UPDATE' and new.place_equipment is not distinct from old.place_equipment then
    return new;
  end if;
  if jsonb_typeof(new.place_equipment) is distinct from 'object' then
    return new;
  end if;
  select coalesce(array_agg(distinct x #>> '{}'), '{}'::text[]) into v_codes
  from jsonb_each(new.place_equipment) as e(k, v),
       lateral jsonb_array_elements(case when jsonb_typeof(e.v) = 'array' then e.v else '[]'::jsonb end) as x
  where jsonb_typeof(x) = 'string' and (x #>> '{}') like 'propio:%';
  -- Inline (no llama a _assert_own_gear: el disparador corre con los privilegios de quien escribe).
  if exists (select 1 from unnest(v_codes) c
             where c !~ '^propio:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                or not exists (select 1 from public.own_gear g
                               where g.user_id = new.user_id and g.id = substr(c, 8)::uuid for share)) then
    raise exception 'Un implemento propio no existe o no es tuyo' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.check_place_equipment_own_gear() from public, anon, authenticated;
drop trigger if exists check_place_equipment_own_gear on public.health_profiles;
create trigger check_place_equipment_own_gear
  before insert or update of place_equipment on public.health_profiles
  for each row execute function public.check_place_equipment_own_gear();

-- ---------- 3. Borrar un implemento propio ----------
-- SECURITY DEFINER: el DELETE directo de la tabla está revocado, así que el borrado pasa solo por aquí. Todo se
-- limita a auth.uid() (dueño del implemento, sus ejercicios y su perfil).
create or replace function public.delete_own_gear(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_code text;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  -- FOR UPDATE: serializa con quien lo esté usando (los disparadores toman FOR SHARE) y evita la carrera borrar/usar.
  perform 1 from public.own_gear g where g.id = p_id and g.user_id = v_me for update;
  if not found then
    raise exception 'Implemento no encontrado' using errcode = 'P0002';
  end if;
  v_code := 'propio:' || p_id::text;
  if exists (select 1 from public.exercises e where e.owner_id = v_me and e.required_gear @> array[v_code]) then
    raise exception 'Hay ejercicios tuyos que usan este implemento. Cámbialos o bórralos antes.'
      using errcode = 'DG011';
  end if;
  update public.health_profiles h
     set place_equipment = (
       select coalesce(jsonb_object_agg(e.k,
                case when jsonb_typeof(e.v) = 'array'
                     then (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(e.v) x
                           where x is distinct from to_jsonb(v_code))
                     else e.v end), '{}'::jsonb)
       from jsonb_each(h.place_equipment) as e(k, v))
   where h.user_id = v_me and jsonb_typeof(h.place_equipment) = 'object' and h.place_equipment::text like '%' || v_code || '%';
  delete from public.own_gear where id = p_id and user_id = v_me;
end;
$$;
revoke all on function public.delete_own_gear(uuid) from public, anon;
grant execute on function public.delete_own_gear(uuid) to authenticated;

-- ---------- 4. Ejercicios propios con implementos propios (required_gear) ----------
create or replace function public._own_exercise_clean(p_uid uuid, p_ex jsonb)
returns public.exercises
language plpgsql
security invoker
set search_path = ''
as $$
declare
  c_categories text[] := array['cardio', 'olympic weightlifting', 'strongman', 'plyometrics',
                               'powerlifting', 'strength', 'stretching'];
  c_equipment  text[] := array['bands', 'barbell', 'body only', 'cable', 'dumbbell', 'e-z curl bar',
                               'exercise ball', 'foam roll', 'kettlebells', 'machine', 'medicine ball'];
  c_muscles    text[] := array['abdominals', 'abductors', 'adductors', 'biceps', 'calves', 'chest', 'forearms',
                               'glutes', 'hamstrings', 'lats', 'lower back', 'middle back', 'neck',
                               'quadriceps', 'shoulders', 'traps', 'triceps'];
  r public.exercises;
  v_name text;
  v_primary text;
  v_sec text[];
  v_instr text[];
  v_images text[];
  v_gear text[];
  v_item text;
begin
  if jsonb_typeof(p_ex) is distinct from 'object' then
    raise exception 'Datos del ejercicio no válidos' using errcode = '22023';
  end if;

  v_name := btrim(coalesce(p_ex ->> 'name', ''));
  if char_length(v_name) not between 2 and 60 or v_name ~ '[[:cntrl:]]' then
    raise exception 'El nombre debe tener entre 2 y 60 caracteres' using errcode = '22023';
  end if;

  r.category := p_ex ->> 'category';
  if r.category is null or not (r.category = any (c_categories)) then
    raise exception 'La categoría no es válida' using errcode = '22023';
  end if;
  r.equipment := p_ex ->> 'equipment';
  if r.equipment is null or not (r.equipment = any (c_equipment)) then
    raise exception 'El equipo no es válido' using errcode = '22023';
  end if;
  v_primary := p_ex ->> 'primary_muscle';
  if v_primary is null or not (v_primary = any (c_muscles)) then
    raise exception 'El músculo principal no es válido' using errcode = '22023';
  end if;

  if jsonb_typeof(coalesce(p_ex -> 'secondary_muscles', '[]'::jsonb)) <> 'array' then
    raise exception 'Los músculos secundarios no son válidos' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct m order by m), '{}'::text[]) into v_sec
  from jsonb_array_elements_text(coalesce(p_ex -> 'secondary_muscles', '[]'::jsonb)) m;
  if cardinality(v_sec) > 5 or not (v_sec <@ c_muscles) or v_primary = any (v_sec) then
    raise exception 'Los músculos secundarios no son válidos' using errcode = '22023';
  end if;

  r.movement_pattern := p_ex ->> 'movement_pattern';
  if r.movement_pattern is null
     or not exists (select 1 from public.movement_patterns mp where mp.code = r.movement_pattern) then
    raise exception 'El patrón de movimiento no es válido' using errcode = '22023';
  end if;

  r.level := coalesce(nullif(p_ex ->> 'level', ''), 'beginner');
  if r.level not in ('beginner', 'intermediate', 'expert') then
    raise exception 'El nivel no es válido' using errcode = '22023';
  end if;
  r.mechanic := nullif(p_ex ->> 'mechanic', '');
  if r.mechanic is not null and r.mechanic not in ('compound', 'isolation') then
    raise exception 'La mecánica no es válida' using errcode = '22023';
  end if;
  r.force_type := nullif(p_ex ->> 'force_type', '');
  if r.force_type is not null and r.force_type not in ('push', 'pull', 'static') then
    raise exception 'El tipo de fuerza no es válido' using errcode = '22023';
  end if;

  if jsonb_typeof(coalesce(p_ex -> 'instructions', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_ex -> 'instructions', '[]'::jsonb)) > 8 then
    raise exception 'Las instrucciones admiten hasta 8 pasos' using errcode = '22023';
  end if;
  v_instr := '{}';
  for v_item in select btrim(x) from jsonb_array_elements_text(coalesce(p_ex -> 'instructions', '[]'::jsonb)) x loop
    if v_item is null or char_length(v_item) not between 1 and 300 or v_item ~ '[[:cntrl:]]' then
      raise exception 'Cada paso debe tener entre 1 y 300 caracteres' using errcode = '22023';
    end if;
    v_instr := v_instr || v_item;
  end loop;

  if jsonb_typeof(coalesce(p_ex -> 'images', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_ex -> 'images', '[]'::jsonb)) > 3 then
    raise exception 'Se admiten hasta 3 imágenes' using errcode = '22023';
  end if;
  v_images := '{}';
  for v_item in select x from jsonb_array_elements_text(coalesce(p_ex -> 'images', '[]'::jsonb)) x loop
    -- Solo rutas del propio bucket: '<uid>/<nombre>.webp|jpg', sin subcarpetas ni '..'.
    if v_item is null or v_item !~ ('^' || p_uid::text || '/[A-Za-z0-9_-]{8,64}\.(webp|jpg)$') or v_item = any (v_images) then
      raise exception 'La ruta de una imagen no es válida' using errcode = '22023';
    end if;
    v_images := v_images || v_item;
  end loop;

  -- Implementos propios que exige el ejercicio ('propio:<uuid>', hasta 3, solo los del dueño). Sin ellos: null.
  if jsonb_typeof(coalesce(p_ex -> 'required_gear', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_ex -> 'required_gear', '[]'::jsonb)) > 3 then
    raise exception 'Los implementos del ejercicio no son válidos' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct x), '{}'::text[]) into v_gear
  from jsonb_array_elements_text(coalesce(p_ex -> 'required_gear', '[]'::jsonb)) x;
  perform public._assert_own_gear(p_uid, v_gear);
  r.required_gear := case when cardinality(v_gear) = 0 then null else v_gear end;

  r.visibility := coalesce(p_ex ->> 'visibility', 'personal');
  if r.visibility not in ('personal', 'pareja') then
    raise exception 'La visibilidad no es válida' using errcode = '22023';
  end if;

  r.name := v_name;
  r.name_es := v_name;
  r.primary_muscles := array[v_primary];
  r.secondary_muscles := v_sec;
  r.instructions := v_instr;
  r.instructions_es := v_instr;
  r.images := v_images;
  r.owner_id := p_uid;
  r.source := 'propio';
  r.review_status := 'pendiente_revision';
  return r;
end;
$$;
revoke all on function public._own_exercise_clean(uuid, jsonb) from public, anon, authenticated;

-- ---------- Crear ----------
-- p_exercise: { name, category, equipment, primary_muscle, secondary_muscles?, movement_pattern,
--   level?, mechanic?, force_type?, instructions?, images?, visibility?, required_gear? }. Devuelve el id nuevo.
create or replace function public.create_own_exercise(p_exercise jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  r public.exercises;
  v_id text;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  r := public._own_exercise_clean(v_me, p_exercise);
  -- Serializa las altas de la misma persona para respetar el tope sin carreras.
  perform pg_advisory_xact_lock(hashtextextended('own_exercise:' || v_me::text, 0));
  if (select count(*) from public.exercises e where e.owner_id = v_me) >= 200 then
    raise exception 'Llegaste al máximo de 200 ejercicios propios' using errcode = 'DG004';
  end if;
  if exists (select 1 from public.exercises e where e.owner_id = v_me and lower(e.name) = lower(r.name)) then
    raise exception 'Ya tienes un ejercicio con ese nombre' using errcode = '23505';
  end if;
  v_id := 'own_' || gen_random_uuid()::text;
  insert into public.exercises
    (id, name, name_es, category, level, force_type, mechanic, equipment, primary_muscles, secondary_muscles,
     instructions, instructions_es, images, movement_pattern, review_status, source, owner_id, visibility, required_gear)
  values
    (v_id, r.name, r.name_es, r.category, r.level, r.force_type, r.mechanic, r.equipment, r.primary_muscles,
     r.secondary_muscles, r.instructions, r.instructions_es, r.images, r.movement_pattern,
     'pendiente_revision', 'propio', v_me, r.visibility, r.required_gear);
  return v_id;
end;
$$;
revoke all on function public.create_own_exercise(jsonb) from public, anon;
grant execute on function public.create_own_exercise(jsonb) to authenticated;

-- ---------- Editar (reemplaza todos los campos editables) ----------
create or replace function public.update_own_exercise(p_id text, p_exercise jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  o public.exercises;
  r public.exercises;
  v_in_use boolean;
begin
  if v_me is null then
    raise exception 'Sin sesión' using errcode = '42501';
  end if;
  select * into o from public.exercises e where e.id = p_id and e.owner_id = v_me for update;
  if not found then
    raise exception 'Ejercicio no encontrado' using errcode = 'P0002';
  end if;
  r := public._own_exercise_clean(v_me, p_exercise);
  if exists (select 1 from public.exercises e
             where e.owner_id = v_me and lower(e.name) = lower(r.name) and e.id <> p_id) then
    raise exception 'Ya tienes un ejercicio con ese nombre' using errcode = '23505';
  end if;
  select exists (select 1 from public._exercise_usage(p_id)) into v_in_use;
  if v_in_use and (r.name is distinct from o.name or r.category is distinct from o.category
                   or r.equipment is distinct from o.equipment
                   or r.instructions is distinct from o.instructions
                   or r.instructions_es is distinct from o.instructions_es
                   or r.primary_muscles is distinct from o.primary_muscles
                   or r.secondary_muscles is distinct from o.secondary_muscles
                   or r.movement_pattern is distinct from o.movement_pattern) then
    raise exception 'El ejercicio está en uso: no se pueden cambiar nombre, categoría, equipo, instrucciones, músculos ni patrón. Crea uno nuevo.'
      using errcode = 'DG006';
  end if;
  if r.visibility = 'personal' and o.visibility = 'pareja'
     and exists (select 1 from public._exercise_usage(p_id) u where u.user_id <> v_me) then
    raise exception 'Tu pareja ya usa este ejercicio: no puede pasar a personal' using errcode = 'DG003';
  end if;
  update public.exercises set
    name = r.name, name_es = r.name_es, category = r.category, level = r.level, force_type = r.force_type,
    mechanic = r.mechanic, equipment = r.equipment, primary_muscles = r.primary_muscles,
    secondary_muscles = r.secondary_muscles, instructions = r.instructions, instructions_es = r.instructions_es,
    images = r.images, movement_pattern = r.movement_pattern, visibility = r.visibility,
    required_gear = r.required_gear
  where id = p_id;
end;
$$;
revoke all on function public.update_own_exercise(text, jsonb) from public, anon;
grant execute on function public.update_own_exercise(text, jsonb) to authenticated;

-- ---------- 5. Edición completa de una rutina ----------
-- UNIQUE (routine_id, day_index) deferrable: permite intercambiar días de lugar dentro de la transacción.
-- Mismas filas y misma garantía (se comprueba al final); solo cambia CUÁNDO. Idempotente.
do $$
begin
  if exists (select 1 from pg_constraint
             where conname = 'routine_days_routine_id_day_index_key'
               and conrelid = 'public.routine_days'::regclass and not condeferrable) then
    alter table public.routine_days drop constraint routine_days_routine_id_day_index_key;
    alter table public.routine_days add constraint routine_days_routine_id_day_index_key
      unique (routine_id, day_index) deferrable initially immediate;
  end if;
end;
$$;

-- p_routine: { name, goal?, place?, notes?, days: [{ id?, day_index, name, estimated_minutes?, objective?,
--   exercises: [...] }] } con el mismo formato que save_routine; "id" opcional por día. Reemplaza el contenido
-- de la rutina (no cambia cuál está activa). Los ejercicios pasan por insert_routine_exercise (seguridad en el
-- servidor).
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
    notes = nullif(left(p_routine ->> 'notes', 4000), '')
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
revoke all on function public.update_routine(uuid, jsonb) from public, anon;
grant execute on function public.update_routine(uuid, jsonb) to authenticated;

-- ---------- 6. Exportación: incluye los implementos propios ----------
-- Igual que en la 029 (con jsonb_strip_nulls) más 'own_gear' (id, name, created_at): sin ellos los códigos
-- 'propio:<uuid>' de place_equipment y de los ejercicios propios no tendrían significado en un respaldo.
-- La IMPORTACIÓN (DataService -> import_my_workouts) solo lee entrenamientos: ignora 'own_gear' a propósito;
-- no se importa en este lote.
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
    'own_gear', coalesce((select jsonb_agg(to_jsonb(g) - 'user_id' order by g.created_at, g.id) from public.own_gear g where g.user_id = v_me), '[]'::jsonb)
  ));
end;
$$;
revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

notify pgrst, 'reload schema';
