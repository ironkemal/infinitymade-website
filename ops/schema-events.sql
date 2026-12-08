-- Praxura Cockpit — Eigene Termine im Kalender
-- Freie Termine ohne Kundenbezug (Programme, Messen, Fristen), die der
-- Kalender sonst nicht kennt: er zeigt nur Daten aus ops_customers + Website-Demos.
--
-- Ausführen im Ops-Projekt (farkaejociddtgqkusvm), SQL-Editor oder
--   node ops/tools/exec-ops-sql.mjs ops/schema-events.sql
-- Idempotent: mehrfach ausführbar.

create table if not exists ops_events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(trim(title)) > 0),
  event_date  date not null,
  start_time  time,
  end_time    time,
  -- fest = Zusage/Pflichttermin · option = buchbares Fenster, nur vorgemerkt · frist = Deadline
  kind        text not null default 'fest' check (kind in ('fest', 'option', 'frist')),
  location    text,
  notes       text,
  created_by  uuid references ops_members(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (end_time is null or start_time is null or end_time >= start_time)
);

create index if not exists ops_events_date_idx on ops_events (event_date);

alter table ops_events enable row level security;

drop policy if exists ops_events_member_all on ops_events;
create policy ops_events_member_all on ops_events
  for all to authenticated
  using (ops_is_member()) with check (ops_is_member());

create or replace function ops_events_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists ops_events_touch on ops_events;
create trigger ops_events_touch
  before update on ops_events
  for each row execute function ops_events_touch();
