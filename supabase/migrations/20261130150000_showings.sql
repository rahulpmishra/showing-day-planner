-- Saved showings, with the slot's rating at booking time so "turned bad since booking" can be checked.
-- City and slot ids are also listed in lib/cities.ts and lib/slots.ts; change them together.
-- date + slot are Toronto local time.

create table public.showings (
  id            uuid primary key default gen_random_uuid(),
  city          text not null
                check (city in ('brampton', 'mississauga', 'toronto', 'vaughan', 'oakville', 'milton')),
  address       text not null check (char_length(btrim(address)) between 5 and 200),
  date          date not null,
  slot          text not null check (slot in ('10-12', '12-14', '14-16', '16-18')),
  agent_name    text not null check (char_length(btrim(agent_name)) between 1 and 100),
  booked_score  smallint not null check (booked_score between 0 and 100),
  booked_band   text not null check (booked_band in ('Great', 'Good', 'Fair', 'Poor', 'Avoid')),
  booked_reason text not null check (char_length(booked_reason) <= 300),
  created_at    timestamptz not null default now()
);

create index showings_date_slot_idx on public.showings (date, slot);

-- RLS on with no policies: the publishable key can read and write nothing.
alter table public.showings enable row level security;
revoke all on public.showings from anon, authenticated;

-- No update: a showing's booking rating is never rewritten. Delete is for test cleanup.
grant select, insert, delete on public.showings to service_role;
