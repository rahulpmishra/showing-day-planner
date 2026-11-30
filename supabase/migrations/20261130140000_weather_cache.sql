-- Weather cache: one row per city holding Open-Meteo's raw response. Apply with `npx supabase db push`.
-- City ids are also listed in lib/cities.ts; change both together.

create table public.weather_cache (
  city       text primary key
             check (city in ('brampton', 'mississauga', 'toronto', 'vaughan', 'oakville', 'milton')),
  fetched_at timestamptz not null,
  payload    jsonb not null
);

-- RLS on with no policies: the publishable key can read and write nothing.
-- The server uses the secret key (service_role), which bypasses RLS.
alter table public.weather_cache enable row level security;
revoke all on public.weather_cache from anon, authenticated;

-- Supabase no longer grants new tables to its API roles automatically, so grant exactly what the server needs.
grant select, insert, update on public.weather_cache to service_role;
