-- =========================================================
-- Mis Rutas: tabla de rutas + reglas de seguridad
-- Pégalo entero en Supabase > SQL Editor y pulsa "Run".
-- =========================================================

create table if not exists public.rutas (
  id         text primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null,
  type       text not null,
  points     jsonb not null,          -- [[lat, lon, altitud, tiempo], ...]
  source     text,                    -- rec / draw / gpx
  created    bigint not null,         -- fecha de creación (ms)
  deleted    boolean not null default false,
  updated_at timestamptz not null default now()
);

create index if not exists rutas_user_updated on public.rutas (user_id, updated_at);

-- updated_at se actualiza solo en cada cambio
create or replace function public.rutas_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists rutas_touch on public.rutas;
create trigger rutas_touch before update on public.rutas
for each row execute function public.rutas_touch();

-- Seguridad: cada usuario solo ve y toca SUS rutas
alter table public.rutas enable row level security;

drop policy if exists "rutas: ver las mias" on public.rutas;
drop policy if exists "rutas: crear las mias" on public.rutas;
drop policy if exists "rutas: editar las mias" on public.rutas;
drop policy if exists "rutas: borrar las mias" on public.rutas;

create policy "rutas: ver las mias" on public.rutas
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "rutas: crear las mias" on public.rutas
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "rutas: editar las mias" on public.rutas
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "rutas: borrar las mias" on public.rutas
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.rutas from anon;
grant select, insert, update, delete on public.rutas to authenticated;
