-- Kundenbereich (praxura.de/kundenbereich) — Ops-Projekt farkaejociddtgqkusvm. NIE nach api-backend/db/migrations/
-- (das ginge an jede Kunden-Box). Niye (Kemal 23.12.2026): Praxisinhaber sehen Vertrag, Rechnungen, Dokumente,
-- schreiben Support und kündigen selbst. Zugriff nur über den Server (api-backend/kundenbereich/, service_role).
-- Keine Patientendaten, keine IP, keine vollständige IBAN. Nur Ergänzungen, mehrfach ausführbar.

alter table public.ops_customers add column if not exists vertrag_uebergabe_am date;
comment on column public.ops_customers.vertrag_uebergabe_am is 'Tag der Übergabe des Zugangs (AGB §4, §6): Beginn 60-Tage-Regel und Mindestlaufzeit.';

create table if not exists public.ops_kunden_zugaenge (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.ops_customers(id) on delete cascade,
  email text not null unique check (email = lower(btrim(email)) and length(email) between 5 and 254),
  name text not null check (length(btrim(name)) between 1 and 120),
  passwort_hash text,
  status text not null default 'eingeladen' check (status in ('eingeladen','aktiv','gesperrt')),
  fehlversuche int not null default 0,
  gesperrt_bis timestamptz,
  letzter_login_at timestamptz,
  erstellt_von uuid references public.ops_members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'aktiv' or passwort_hash is not null)
);
-- Kostenloses Konto (Kemal 25.12.2026, schema-konto.sql): ohne Freigabe eines Gründers sieht ein Zugang weder Vertrag noch Rechnungen.
alter table public.ops_kunden_zugaenge
  add column if not exists vertrag_frei boolean not null default false,
  add column if not exists selbst_registriert_at timestamptz,
  add column if not exists bedingungen_version text,
  add column if not exists fragen_at timestamptz;
comment on column public.ops_kunden_zugaenge.vertrag_frei is 'Darf Vertrag, Rechnungen, Dokumente, Kündigung, Tickets sehen. Setzt nur ein Gründer.';
create table if not exists public.ops_kunden_tokens (
  token_hash text primary key check (length(token_hash) = 64),
  zugang_id uuid not null references public.ops_kunden_zugaenge(id) on delete cascade,
  art text not null check (art in ('einladung','reset')),
  gueltig_bis timestamptz not null,
  benutzt_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.ops_kunden_sitzungen (
  token_hash text primary key check (length(token_hash) = 64),
  zugang_id uuid not null references public.ops_kunden_zugaenge(id) on delete cascade,
  gueltig_bis timestamptz not null,
  zuletzt_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create table if not exists public.ops_kunden_rechnungen (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.ops_customers(id) on delete restrict,
  art text not null default 'rechnung' check (art in ('rechnung','storno')),
  storno_zu uuid references public.ops_kunden_rechnungen(id) on delete restrict,
  rechnungs_nr text not null unique check (length(btrim(rechnungs_nr)) between 1 and 60),
  rechnungsdatum date not null,
  faellig_am date,
  betrag_cent bigint not null check (betrag_cent >= 0),
  zeitraum text check (length(zeitraum) <= 120),
  status text not null default 'offen' check (status in ('offen','bezahlt','storniert')),
  bezahlt_am date,
  storage_path text not null unique,
  sha256 text not null check (length(sha256) = 64),
  ausgeblendet_am timestamptz,
  erstellt_von uuid references public.ops_members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'bezahlt') = (bezahlt_am is not null) or status = 'storniert'),
  check ((art = 'storno') = (storno_zu is not null))
);
create table if not exists public.ops_kunden_dokumente (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.ops_customers(id) on delete restrict,
  art text not null check (art in ('avv','vertrag','sonstiges')),
  titel text not null check (length(btrim(titel)) between 1 and 160),
  storage_path text not null unique,
  sha256 text not null check (length(sha256) = 64),
  ausgeblendet_am timestamptz,
  erstellt_von uuid references public.ops_members(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.ops_kunden_kuendigungen (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.ops_customers(id) on delete restrict,
  zugang_id uuid references public.ops_kunden_zugaenge(id) on delete set null,
  absender_name text not null,
  absender_email text not null,
  art text not null check (art in ('ordentlich','ordentlich_spaeter','geld_zurueck','umsatzsteuer','ausserordentlich')),
  grund text check (length(grund) <= 2000),
  wunsch_ende date,
  berechnetes_ende date,
  eingegangen_at timestamptz not null default now(),
  mail_gesendet_at timestamptz,
  status text not null default 'eingegangen' check (status in ('eingegangen','bearbeitet','einvernehmlich_fortgesetzt')),
  bearbeitet_von uuid references public.ops_members(id) on delete set null,
  bearbeitet_at timestamptz
);
create table if not exists public.ops_kunden_log (
  id bigint generated always as identity primary key,
  customer_id uuid,
  zugang_id uuid,
  aktion text not null check (length(aktion) <= 60),
  zeit timestamptz not null default now()
);

comment on table public.ops_kunden_zugaenge is 'Kundenbereich: Anmeldung einer Person einer Praxis. Löschung spätestens 6 Monate nach Vertragsende.';
comment on table public.ops_kunden_tokens is 'Kundenbereich: Einmal-Links (Einladung 7 Tage, Reset 60 Min), nur sha256. +30 Tage, dann Löschjob.';
comment on table public.ops_kunden_sitzungen is 'Kundenbereich: Sitzungen (12 h, 60 Min Leerlauf), nur sha256. +7 Tage, dann Löschjob.';
comment on table public.ops_kunden_rechnungen is 'Kundenbereich: von uns ausgestellte Rechnungen (PDF-Ablage + Zahlungsstatus). 8 Jahre (§147 AO, §14b UStG).';
comment on table public.ops_kunden_dokumente is 'Kundenbereich: Vertrag/AVV als PDF. 6 Jahre. Kein SEPA-Mandat (enthält volle IBAN).';
comment on table public.ops_kunden_kuendigungen is 'Kundenbereich: zugegangene Kündigungen. Wirkt ohne unsere Bestätigung (§130 BGB). 6 Jahre.';
comment on table public.ops_kunden_log is 'Kundenbereich: Aktionsprotokoll ohne IP und Inhalte, nur Anhängen. 12 Monate.';

create index if not exists ops_kunden_zugaenge_kunde on public.ops_kunden_zugaenge(customer_id);
create index if not exists ops_kunden_tokens_zugang on public.ops_kunden_tokens(zugang_id);
create index if not exists ops_kunden_sitzungen_zugang on public.ops_kunden_sitzungen(zugang_id);
create index if not exists ops_kunden_rechnungen_kunde on public.ops_kunden_rechnungen(customer_id, rechnungsdatum desc);
create index if not exists ops_kunden_dokumente_kunde on public.ops_kunden_dokumente(customer_id);
create index if not exists ops_kunden_kuendigungen_kunde on public.ops_kunden_kuendigungen(customer_id, eingegangen_at desc);
create unique index if not exists ops_kunden_kuendigungen_doppelklick on public.ops_kunden_kuendigungen(customer_id, art) where status = 'eingegangen';
create index if not exists ops_kunden_log_kunde on public.ops_kunden_log(customer_id, zeit desc);
create index if not exists ops_tickets_kunde on public.ops_tickets(customer_id, created_at desc);

create or replace trigger ops_kunden_zugaenge_touch before update on public.ops_kunden_zugaenge for each row execute function public.ops_touch_updated_at();
create or replace trigger ops_kunden_rechnungen_touch before update on public.ops_kunden_rechnungen for each row execute function public.ops_touch_updated_at();

-- Fehlversuch atomar zählen (Backend läuft in mehreren Prozessen): ab 5 → 15 Minuten Sperre.
create or replace function public.ops_kunden_fehlversuch(p_zugang uuid) returns void
language sql security invoker set search_path = '' as $$
  update public.ops_kunden_zugaenge
     set gesperrt_bis = case when fehlversuche + 1 >= 5 then now() + interval '15 minutes' else gesperrt_bis end,
         fehlversuche = case when fehlversuche + 1 >= 5 then 0 else fehlversuche + 1 end
   where id = p_zugang;
$$;
revoke execute on function public.ops_kunden_fehlversuch(uuid) from public, anon, authenticated;
grant execute on function public.ops_kunden_fehlversuch(uuid) to service_role;

alter table public.ops_kunden_zugaenge enable row level security;
alter table public.ops_kunden_tokens enable row level security;
alter table public.ops_kunden_sitzungen enable row level security;
alter table public.ops_kunden_rechnungen enable row level security;
alter table public.ops_kunden_dokumente enable row level security;
alter table public.ops_kunden_kuendigungen enable row level security;
alter table public.ops_kunden_log enable row level security;

revoke all on public.ops_kunden_zugaenge, public.ops_kunden_tokens, public.ops_kunden_sitzungen, public.ops_kunden_rechnungen,
  public.ops_kunden_dokumente, public.ops_kunden_kuendigungen, public.ops_kunden_log from anon, authenticated;
revoke all on public.ops_kunden_rechnungen, public.ops_kunden_kuendigungen, public.ops_kunden_dokumente, public.ops_kunden_log from service_role;
grant all on public.ops_kunden_zugaenge, public.ops_kunden_tokens, public.ops_kunden_sitzungen to service_role;
grant select, insert on public.ops_kunden_rechnungen, public.ops_kunden_kuendigungen, public.ops_kunden_dokumente, public.ops_kunden_log to service_role;
grant update (status, bezahlt_am, ausgeblendet_am, updated_at) on public.ops_kunden_rechnungen to service_role;
grant update (ausgeblendet_am) on public.ops_kunden_dokumente to service_role;
grant update (status, bearbeitet_von, bearbeitet_at, mail_gesendet_at) on public.ops_kunden_kuendigungen to service_role;

grant select on public.ops_kunden_rechnungen, public.ops_kunden_dokumente, public.ops_kunden_kuendigungen to authenticated;
drop policy if exists ops_kunden_rechnungen_lesen on public.ops_kunden_rechnungen;
create policy ops_kunden_rechnungen_lesen on public.ops_kunden_rechnungen for select to authenticated using (public.ops_has_role(array['founder','sales']));
drop policy if exists ops_kunden_dokumente_lesen on public.ops_kunden_dokumente;
create policy ops_kunden_dokumente_lesen on public.ops_kunden_dokumente for select to authenticated using (public.ops_has_role(array['founder','sales']));
drop policy if exists ops_kunden_kuendigungen_lesen on public.ops_kunden_kuendigungen;
create policy ops_kunden_kuendigungen_lesen on public.ops_kunden_kuendigungen for select to authenticated using (public.ops_has_role(array['founder','sales']));

alter table public.ops_tickets drop constraint if exists ops_tickets_source_check;
alter table public.ops_tickets add constraint ops_tickets_source_check check (source in ('saas','box','manual','portal'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kunden-dokumente', 'kunden-dokumente', false, 5242880, array['application/pdf'])
on conflict (id) do nothing;

-- Löschfristen (legal-de 23.12.2026). Rechnungen/Kündigungen/Dokumente: 8/6/6 Jahre, erste Fälligkeit 2033+, bewusst noch kein Job.
select cron.schedule('ops-kundenbereich-aufraeumen', '40 3 * * *', $$
  delete from public.ops_kunden_sitzungen where gueltig_bis < now() - interval '7 days';
  delete from public.ops_kunden_tokens where gueltig_bis < now() - interval '30 days';
  delete from public.ops_kunden_log where zeit < now() - interval '12 months';
$$);
