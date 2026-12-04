-- ============================================================================
--  Praxura Cockpit — Faz 6: Vertrieb (Pipeline + Kontaktverlauf) & Marketing
--
--  ⚠️ AUSSCHLIESSLICH im Ops-Supabase-Projekt `farkaejociddtgqkusvm` (praxura-ops)!
--     NIEMALS im Produkt-Projekt. Kein PHI, keine Patientendaten — nur Praxis-
--     Ansprechpartner (B2B) und eigene Marketing-Planung.
--  Voraussetzung: schema-cockpit.sql (ops_is_member / ops_has_role, ops_customers).
--  Idempotent: mehrfaches Ausführen ist sicher, Bestandsdaten bleiben.
-- ============================================================================

begin;

-- ── 1. ops_customers: Vertriebsfelder ───────────────────────────────────────
alter table ops_customers
  add column if not exists lead_source     text,          -- website | empfehlung | kaltakquise | messe | linkedin | instagram | google | sonstiges
  add column if not exists deal_value_eur  numeric(10,2), -- geschätzter Monatswert (netto), frei geschätzt
  add column if not exists owner_member_id uuid references ops_members(id) on delete set null,
  add column if not exists lost_reason     text,
  add column if not exists stage_changed_at timestamptz default now(),
  add column if not exists pipeline_sort   double precision;

-- Stufen erweitern: 'angebot' (Angebot raus) und 'verloren' (kein Abschluss).
-- Bestehende Werte bleiben gültig.
alter table ops_customers drop constraint if exists ops_customers_lifecycle_stage_check;
alter table ops_customers add constraint ops_customers_lifecycle_stage_check
  check (lifecycle_stage in ('lead','demo','angebot','onboarding','aktiv','risiko','gekuendigt','verloren'));

create or replace function ops_customers_stage_stamp()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.lifecycle_stage is distinct from old.lifecycle_stage then
    new.stage_changed_at = now();
  end if;
  return new;
end $$;
drop trigger if exists ops_customers_stage_stamp on ops_customers;
create trigger ops_customers_stage_stamp before update on ops_customers
  for each row execute function ops_customers_stage_stamp();

create index if not exists ops_customers_followup_idx on ops_customers (next_followup_at) where next_followup_at is not null;

-- ── 2. ops_activities: jeder Kontakt mit einer Praxis ──────────────────────
create table if not exists ops_activities (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null references ops_customers(id) on delete cascade,
  kind          text not null default 'notiz'
                  check (kind in ('anruf','email','termin','demo','angebot','notiz','stufe')),
  direction     text check (direction in ('ein','aus')),
  summary       text not null check (char_length(summary) between 1 and 300),
  body          text,
  occurred_at   timestamptz not null default now(),
  created_by    uuid references ops_members(id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists ops_activities_customer_idx on ops_activities (customer_id, occurred_at desc);
create index if not exists ops_activities_recent_idx on ops_activities (occurred_at desc);

alter table ops_activities enable row level security;
drop policy if exists ops_activities_select on ops_activities;
create policy ops_activities_select on ops_activities for select to authenticated using (ops_is_member());
drop policy if exists ops_activities_insert on ops_activities;
create policy ops_activities_insert on ops_activities for insert to authenticated
  with check (ops_has_role(ARRAY['founder','sales','tech','support']));
drop policy if exists ops_activities_update on ops_activities;
create policy ops_activities_update on ops_activities for update to authenticated
  using (created_by = auth.uid() or ops_has_role(ARRAY['founder']))
  with check (created_by = auth.uid() or ops_has_role(ARRAY['founder']));
drop policy if exists ops_activities_delete on ops_activities;
create policy ops_activities_delete on ops_activities for delete to authenticated
  using (created_by = auth.uid() or ops_has_role(ARRAY['founder']));

-- ── 3. ops_content: Marketing-Plan (Beiträge, Videos, Artikel, Kampagnen) ──
create table if not exists ops_content (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null default 'beitrag'
                 check (kind in ('beitrag','video','artikel','kampagne','newsletter','sonstiges')),
  channel      text not null default 'linkedin'
                 check (channel in ('linkedin','instagram','facebook','youtube','tiktok','blog','geo','google_ads','meta_ads','newsletter','sonstiges')),
  title        text not null check (char_length(title) between 1 and 200),
  status       text not null default 'idee'
                 check (status in ('idee','in_arbeit','geplant','live','beendet')),
  publish_at   date,
  end_at       date,
  url          text,
  notes        text,
  budget_eur   numeric(10,2),
  spend_eur    numeric(10,2),
  impressions  integer,
  clicks       integer,
  leads        integer,
  owner_member_id uuid references ops_members(id) on delete set null,
  created_by   uuid references ops_members(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists ops_content_publish_idx on ops_content (publish_at);
drop trigger if exists ops_content_touch on ops_content;
create trigger ops_content_touch before update on ops_content
  for each row execute function ops_touch_updated_at();

alter table ops_content enable row level security;
drop policy if exists ops_content_select on ops_content;
create policy ops_content_select on ops_content for select to authenticated using (ops_is_member());
drop policy if exists ops_content_write on ops_content;
create policy ops_content_write on ops_content for all to authenticated
  using (ops_has_role(ARRAY['founder','sales']))
  with check (ops_has_role(ARRAY['founder','sales']));

-- Realtime (beide Gründer sehen Änderungen sofort)
do $$ begin
  begin execute 'alter publication supabase_realtime add table ops_activities'; exception when others then null; end;
  begin execute 'alter publication supabase_realtime add table ops_content';    exception when others then null; end;
  begin execute 'alter publication supabase_realtime add table ops_customers';  exception when others then null; end;
end $$;

-- Stufenwechsel IMMER im Verlauf festhalten — egal aus welcher Ansicht (Pipeline,
-- 360°, Kalender, Radar, Angebot) oder per SQL. Codes statt Text; die Oberfläche übersetzt.
create or replace function ops_customers_stage_log()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.lifecycle_stage is distinct from old.lifecycle_stage then
    insert into ops_activities (customer_id, kind, summary, created_by)
    values (new.id, 'stufe',
            old.lifecycle_stage || ' → ' || new.lifecycle_stage
              || case when new.lifecycle_stage = 'verloren' and coalesce(new.lost_reason, '') <> ''
                      then ' · ' || left(new.lost_reason, 200) else '' end,
            auth.uid());
  end if;
  return null;
end $$;
drop trigger if exists ops_customers_stage_log on ops_customers;
create trigger ops_customers_stage_log after update of lifecycle_stage on ops_customers
  for each row execute function ops_customers_stage_log();

commit;
