-- ============================================================================
--  Praxura Cockpit — Faz 5: Sales, Angebotskalkulator, Preiskatalog & Infra
--
--  ⚠️ AUSSCHLIESSLICH im separaten Ops-Supabase-Projekt `farkaejociddtgqkusvm`
--     (`praxura-ops`) ausführen! NIEMALS im Produkt-Projekt ausführen!
--  Voraussetzung: `ops/schema-cockpit.sql` wurde bereits ausgeführt.
--  Idempotent: mehrfaches Ausführen ist sicher und verändert keine Bestandsdaten.
--  DSGVO / G1 / G2: KEIN PHI, KEINE Klartext-Passwörter, KEINE SSH-Private-Keys!
-- ============================================================================

BEGIN;

-- ── 0. Gemeinsamer updated_at-Trigger (falls noch nicht vorhanden) ───────────
create or replace function ops_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ── 1. ops_customers erweitern (Stammdaten, Variante, Infra-Meta, Flow, Demo)
--  Hinweis: `ops_customers_guard_update()` in `schema-cockpit.sql` nutzt die
--  Allowlist `(to_jsonb(NEW) - 'notes' - 'updated_at') IS NOT DISTINCT FROM
--  (to_jsonb(OLD) - 'notes' - 'updated_at')` — alle neuen Spalten sind damit
--  automatisch gegen `support`-Änderungen geschützt.
alter table ops_customers
  add column if not exists address_street text,
  add column if not exists address_zip text,
  add column if not exists address_city text,
  add column if not exists address_state text,
  add column if not exists staff_count integer check (staff_count is null or staff_count >= 1),
  add column if not exists location_count integer default 1 check (location_count is null or location_count >= 1),
  add column if not exists start_date date,
  add column if not exists billing_start_date date,
  add column if not exists trial_ends_at date,
  add column if not exists next_followup_at date,
  add column if not exists special_notes text not null default '',
  add column if not exists setup_variant text not null default 'kutu_cloud'
    check (setup_variant in ('saas','kutu_cloud','kutu_fiziksel','kutu_kendi_pc')),
  -- ONLY non-secret remote-maintenance metadata (e.g. provider, host_or_ip,
  -- ssh_user, vault_ref, hardware_serial, tracking_no, os_info, remote_tool_ref).
  -- NEVER store passwords or SSH private keys here!
  add column if not exists infra_meta jsonb not null default '{}'::jsonb,
  add column if not exists onboarding_flow jsonb not null default '{}'::jsonb,
  add column if not exists demo_booking_id uuid unique;

create index if not exists ops_customers_followup_idx
  on ops_customers (next_followup_at)
  where next_followup_at is not null;

-- ── 2. ops_customer_billing erweitern (Zyklus, USt-Modus, SEPA-Referenz) ────
alter table ops_customer_billing
  add column if not exists billing_cycle text not null default 'monthly'
    check (billing_cycle in ('monthly','annual')),
  add column if not exists vat_mode text not null default 'kleinunternehmer_19'
    check (vat_mode in ('kleinunternehmer_19','ust_19')),
  add column if not exists sepa_mandate_ref text,
  add column if not exists sepa_mandate_signed_at date,
  -- Nur die letzten 4 Zeichen / Bankbezeichnung — niemals vollständige IBANs wenn vermeidbar
  add column if not exists iban_hint text;

-- ── 3. ops_price_catalog (Lizenzen, Einrichtungspakete, Add-ons) ────────────
create table if not exists ops_price_catalog (
  id                  uuid primary key default gen_random_uuid(),
  code                text unique not null,
  name                text not null,
  category            text not null check (category in ('licence','setup','addon')),
  description         text not null default '',
  monthly_eur         numeric(10,2) not null default 0 check (monthly_eur >= 0),
  onetime_eur         numeric(10,2) not null default 0 check (onetime_eur >= 0),
  annual_discount_pct numeric(5,2) not null default 10 check (annual_discount_pct >= 0 and annual_discount_pct <= 100),
  min_staff           integer,
  max_staff           integer,
  sort_order          integer not null default 0,
  is_active           boolean not null default true,
  updated_at          timestamptz not null default now()
);

drop trigger if exists ops_price_catalog_touch on ops_price_catalog;
create trigger ops_price_catalog_touch
  before update on ops_price_catalog
  for each row execute function ops_touch_updated_at();

alter table ops_price_catalog enable row level security;

drop policy if exists ops_price_catalog_select on ops_price_catalog;
create policy ops_price_catalog_select on ops_price_catalog
  for select to authenticated
  using (ops_has_role(ARRAY['founder','sales']));

drop policy if exists ops_price_catalog_insert on ops_price_catalog;
create policy ops_price_catalog_insert on ops_price_catalog
  for insert to authenticated
  with check (ops_has_role(ARRAY['founder']));

drop policy if exists ops_price_catalog_update on ops_price_catalog;
create policy ops_price_catalog_update on ops_price_catalog
  for update to authenticated
  using (ops_has_role(ARRAY['founder']))
  with check (ops_has_role(ARRAY['founder']));

drop policy if exists ops_price_catalog_delete on ops_price_catalog;
create policy ops_price_catalog_delete on ops_price_catalog
  for delete to authenticated
  using (ops_has_role(ARRAY['founder']));

insert into ops_price_catalog (
  code, name, category, description, monthly_eur, onetime_eur, annual_discount_pct, min_staff, max_staff, sort_order
) values
  ('solo', 'Solo (1 Behandler:in)', 'licence', 'Einzelpraxis / 1 Behandler:in', 59.00, 0.00, 10.00, 1, 1, 10),
  ('praxis', 'Praxis (2–5 Behandler:innen)', 'licence', 'Praxis mit 2 bis 5 Behandler:innen', 149.00, 0.00, 10.00, 2, 5, 20),
  ('team', 'Team (6–10 Behandler:innen)', 'licence', 'Team mit 6 bis 10 Behandler:innen', 249.00, 0.00, 10.00, 6, 10, 30),
  ('gross', 'Groß / Verbund (11+ / Standorte)', 'licence', 'Verbund / ab 11 Behandler:innen (individuell)', 0.00, 0.00, 10.00, 11, null, 40),
  ('setup_solo', 'Einrichtungspaket Solo', 'setup', 'Einmalige Ersteinrichtung Solo', 0.00, 290.00, 10.00, null, null, 110),
  ('setup_praxis', 'Einrichtungspaket Praxis', 'setup', 'Einmalige Ersteinrichtung Praxis', 0.00, 490.00, 10.00, null, null, 120),
  ('setup_team', 'Einrichtungspaket Team', 'setup', 'Einmalige Ersteinrichtung Team', 0.00, 790.00, 10.00, null, null, 130),
  ('setup_custom', 'Einrichtung Individuell', 'setup', 'Individuelle Einrichtung nach Aufwand', 0.00, 0.00, 10.00, null, null, 140),
  ('addon_standort', 'Zusätzlicher Standort', 'addon', 'Weiterer Praxisstandort pro Monat', 49.00, 0.00, 10.00, null, null, 210),
  ('addon_schulung', 'Zusatz-Online-Schulung', 'addon', 'Zusätzliche Online-Teamschulung (einmalig)', 0.00, 120.00, 10.00, null, null, 220),
  ('addon_migration', 'Erweiterte Datenübernahme', 'addon', 'Erweiterte Bestandsdaten-Migration (einmalig)', 0.00, 190.00, 10.00, null, null, 230)
on conflict (code) do nothing;

-- ── 4. ops_customer_quotes (Angebote, Rabatte, Stripe-Link, E-Mail-Versand) ─
create table if not exists ops_customer_quotes (
  id                    uuid primary key default gen_random_uuid(),
  quote_no              integer generated by default as identity (start with 2001) unique not null,
  customer_id           uuid not null references ops_customers(id) on delete cascade,
  status                text not null default 'entwurf'
                          check (status in ('entwurf','gesendet','angenommen','bezahlt','abgelehnt','verfallen')),
  payment_method        text not null default 'rechnung_sepa'
                          check (payment_method in ('rechnung_sepa','sepa_lastschrift','stripe_link')),
  billing_cycle         text not null default 'monthly'
                          check (billing_cycle in ('monthly','annual')),
  vat_mode              text not null default 'kleinunternehmer_19'
                          check (vat_mode in ('kleinunternehmer_19','ust_19')),
  items                 jsonb not null default '[]'::jsonb,
  annual_discount_pct   numeric(5,2) not null default 10,
  promo_discount_pct    numeric(5,2) not null default 0,
  promo_discount_months integer not null default 0,
  custom_discount_pct   numeric(5,2) not null default 0,
  custom_discount_eur   numeric(10,2) not null default 0,
  totals                jsonb not null default '{}'::jsonb,
  payment_start_date    date,
  valid_until           date,
  notes                 text not null default '',
  stripe_session_id     text,
  stripe_payment_url    text,
  emailed_at            timestamptz,
  emailed_to            text,
  created_by            uuid references ops_members(id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index if not exists ops_customer_quotes_cust_idx
  on ops_customer_quotes (customer_id, created_at desc);

create index if not exists ops_customer_quotes_status_idx
  on ops_customer_quotes (status);

drop trigger if exists ops_customer_quotes_touch on ops_customer_quotes;
create trigger ops_customer_quotes_touch
  before update on ops_customer_quotes
  for each row execute function ops_touch_updated_at();

alter table ops_customer_quotes enable row level security;

drop policy if exists ops_customer_quotes_select on ops_customer_quotes;
create policy ops_customer_quotes_select on ops_customer_quotes
  for select to authenticated
  using (ops_has_role(ARRAY['founder','sales']));

drop policy if exists ops_customer_quotes_insert on ops_customer_quotes;
create policy ops_customer_quotes_insert on ops_customer_quotes
  for insert to authenticated
  with check (ops_has_role(ARRAY['founder','sales']));

drop policy if exists ops_customer_quotes_update on ops_customer_quotes;
create policy ops_customer_quotes_update on ops_customer_quotes
  for update to authenticated
  using (ops_has_role(ARRAY['founder','sales']))
  with check (ops_has_role(ARRAY['founder','sales']));

drop policy if exists ops_customer_quotes_delete on ops_customer_quotes;
create policy ops_customer_quotes_delete on ops_customer_quotes
  for delete to authenticated
  using (ops_has_role(ARRAY['founder']));

COMMIT;
