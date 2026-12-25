-- Anfragen von praxura.de (Kontakt, Vormerkung, Terminbuchung) → Interessent im Cockpit. Nur Ops-Projekt farkaejociddtgqkusvm.
-- NIE nach api-backend/db/migrations/ (ginge an jede Kunden-Box). Warum (Kemal 25.12.2026): wer uns schreibt, steht genau einmal in
-- der Liste; gleiche E-Mail = derselbe Kontakt, ähnlicher Name = nur Vorschlag. Voraussetzung: schema-cockpit, -crm, -kundenbereich.
-- guvenlik S-107: das Netz legt nur NEUE Kontakte an und ändert nie einen bestehenden. Text aus dem Netz steht nur in ops_anfragen
-- (ops_activities.summary liest das KI-Ekip). Mehrfach ausführbar.

begin;

alter table public.ops_customers
  add column if not exists weitere_emails text[] not null default '{}',
  add column if not exists bisherige_software text,
  add column if not exists herkunft text;
comment on column public.ops_customers.weitere_emails is 'Weitere Adressen derselben Praxis (aus dem Zusammenführen), klein geschrieben.';
comment on column public.ops_customers.herkunft is 'Formular und Kampagne der ersten Anfrage, z. B. „Preise · google“.';
-- Unbekannt ist NULL, nicht „podologie“.
alter table public.ops_customers alter column fachbereich drop not null, alter column fachbereich drop default;

alter table public.ops_activities add column if not exists extern_ref text;
create unique index if not exists ops_activities_extern_ref on public.ops_activities (extern_ref) where extern_ref is not null;

create table if not exists public.ops_anfragen (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.ops_customers(id) on delete cascade,
  vorschlag_customer_id uuid references public.ops_customers(id) on delete set null,
  art text not null check (art in ('kontakt','vormerkung','termin','konto')),
  name text not null check (length(name) between 1 and 120),
  email text not null check (email = lower(btrim(email)) and length(email) between 5 and 254),
  praxis text check (length(praxis) <= 160),
  fachbereich text check (fachbereich in ('podologie','physiotherapie','ergotherapie','logopaedie','interdisziplinaer')),
  nachricht text check (length(nachricht) <= 5000),
  text_zurueckgehalten boolean not null default false,
  seite text check (seite ~ '^[a-z-]{1,40}$'),
  kampagne text check (kampagne ~ '^[a-z0-9 ._/-]{1,120}$'),
  gefunden_ueber text check (gefunden_ueber in ('google','ki','empfehlung','social','verband','sonstiges')),
  termin_am timestamptz,
  created_at timestamptz not null default now(),
  erledigt_at timestamptz,
  erledigt_von uuid references public.ops_members(id) on delete set null
);
comment on table public.ops_anfragen is 'Formular-Eingänge von praxura.de. Geht mit dem Kontakt: Löschung 24 Monate nach letztem Kontakt ohne Vertrag.';
create index if not exists ops_anfragen_kunde on public.ops_anfragen(customer_id, created_at desc);
create index if not exists ops_anfragen_offen on public.ops_anfragen(created_at desc) where erledigt_at is null;
create index if not exists ops_anfragen_zeit on public.ops_anfragen(created_at);

create table if not exists public.ops_pow_verbrauch (
  challenge text primary key check (length(challenge) = 64),
  laeuft_ab timestamptz not null
);
comment on table public.ops_pow_verbrauch is 'Einmaligkeit der Rechenaufgabe vor den Website-Formularen (wie anfrage_pow_verbrauch im Produkt).';

alter table public.ops_anfragen enable row level security;
alter table public.ops_pow_verbrauch enable row level security;
revoke all on public.ops_anfragen, public.ops_pow_verbrauch from public, anon, authenticated, service_role;
grant select on public.ops_anfragen to authenticated;
drop policy if exists ops_anfragen_lesen on public.ops_anfragen;
create policy ops_anfragen_lesen on public.ops_anfragen for select to authenticated using (public.ops_is_member());

-- „Praxis für Podologie Müller GmbH“ und „Podologie Mueller“ → „mueller“. Leer, wenn nur Füllwörter übrig sind.
create or replace function public.ops_namens_schluessel(p text) returns text language sql immutable set search_path = '' as $$
  select coalesce(string_agg(w, ' ' order by w), '') from (
    select distinct w from regexp_split_to_table(
      regexp_replace(replace(replace(replace(replace(lower(coalesce(p, '')), 'ä', 'ae'), 'ö', 'oe'), 'ü', 'ue'), 'ß', 'ss'), '[^a-z0-9]+', ' ', 'g'), ' ') w
    where length(w) > 1 and w not in ('praxis','fuer','und','der','die','das','in','am','im','an','podologie','podologische','podologin','podologe','physiotherapie','physio',
      'ergotherapie','ergo','logopaedie','logo','heilmittel','therapie','therapiezentrum','zentrum','fusspflege','medizinische','gmbh','gbr','ug','ohg','inh','inhaber','inhaberin','dr','med','herr','frau')) t;
$$;

-- Kontakt finden oder anlegen und den Eingang festhalten. Aufrufer: Formulare (ops_anfrage_eingang) und bestätigtes Konto (ops_konto_bestaetigen,
-- schema-konto.sql). Beide prüfen vorher selbst Missbrauch und Mengen.
create or replace function public.ops_kontakt_aufnehmen(p jsonb, out kunde uuid, out neu boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_mail text := lower(btrim(p->>'email')); v_name text := btrim(p->>'name'); v_praxis text := nullif(btrim(p->>'praxis'), '');
  v_art text := p->>'art'; v_ids uuid[]; v_vorschlag uuid; v_id uuid; v_k1 text; v_k2 text;
begin
  neu := false;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('ekip:' || v_mail)); -- dieselbe Sperre wie ekip.aday_kaydet
  select array_agg(id order by created_at desc) into v_ids from public.ops_customers c
   where lower(btrim(c.contact_email)) = v_mail or v_mail = any (c.weitere_emails)
      or exists (select 1 from public.ops_kunden_zugaenge z where z.customer_id = c.id and z.email = v_mail);
  kunde := v_ids[1]; v_vorschlag := v_ids[2];
  if kunde is null then
    v_k1 := public.ops_namens_schluessel(v_praxis); v_k2 := public.ops_namens_schluessel(v_name);
    select c.id into v_vorschlag from public.ops_customers c
     where (v_k1 <> '' and public.ops_namens_schluessel(c.display_name) = v_k1)
        or (v_k2 like '% %' and v_k2 in (public.ops_namens_schluessel(c.contact_name), public.ops_namens_schluessel(c.display_name)))
     order by c.updated_at desc limit 1;
    insert into public.ops_customers (display_name, contact_name, contact_email, fachbereich, lifecycle_stage, deployment_mode, setup_variant, lead_source, herkunft, next_followup_at)
    values (coalesce(v_praxis, v_name), v_name, v_mail, p->>'fachbereich', case when v_art = 'termin' then 'demo' else 'lead' end, 'box', 'kutu_cloud', 'website',
            nullif(concat_ws(' · ', p->>'seite', p->>'kampagne'), ''), (now() at time zone 'Europe/Berlin')::date + 1)
    returning id into kunde;
    neu := true;
  end if;

  insert into public.ops_anfragen (customer_id, vorschlag_customer_id, art, name, email, praxis, fachbereich, nachricht, text_zurueckgehalten, seite, kampagne, gefunden_ueber, termin_am)
  values (kunde, v_vorschlag, v_art, v_name, v_mail, v_praxis, p->>'fachbereich', nullif(btrim(p->>'nachricht'), ''), coalesce((p->>'text_zurueckgehalten')::boolean, false),
          p->>'seite', p->>'kampagne', p->>'gefunden_ueber', (p->>'termin_am')::timestamptz)
  returning id into v_id;
  insert into public.ops_activities (customer_id, kind, direction, summary, extern_ref, created_by)
  values (kunde, case when v_art = 'termin' then 'demo' when v_art = 'konto' then 'notiz' else 'email' end, 'ein',
          case v_art when 'termin' then 'Termin auf praxura.de gebucht' when 'vormerkung' then 'Auf praxura.de vorgemerkt' when 'konto' then 'Kostenloses Konto angelegt' else 'Kontaktformular auf praxura.de' end,
          'web:' || v_id, null);
end $$;

create or replace function public.ops_anfrage_eingang(p jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare v_mail text := lower(btrim(p->>'email')); v_neu boolean;
begin
  if v_mail !~ '^[a-z0-9._+''-]+@[a-z0-9.-]+\.[a-z]{2,}$' then raise exception 'email'; end if;
  delete from public.ops_pow_verbrauch where laeuft_ab < now();
  insert into public.ops_pow_verbrauch values (p->>'challenge', (p->>'laeuft_ab')::timestamptz) on conflict do nothing;
  if not found then return 'verbraucht'; end if;
  -- Erst die Gesamtmenge, dann die Adresse: gleiche Reihenfolge überall, sonst Verklemmung.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('web:anfragen'));
  if (select count(*) from public.ops_anfragen where created_at > now() - interval '1 hour') >= 60 then return 'voll'; end if;
  if (select count(*) from public.ops_anfragen where email = v_mail and created_at > now() - interval '1 hour') >= 3 then return 'voll'; end if;
  select a.neu into v_neu from public.ops_kontakt_aufnehmen(p) a;
  return case when v_neu then 'neu' else 'bekannt' end;
end $$;

create or replace function public.ops_anfrage_erledigt(p_id uuid, p_offen boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.ops_has_role(array['founder','sales','support','tech']) then raise exception 'ROLLE' using errcode = '42501'; end if;
  update public.ops_anfragen set erledigt_at = case when p_offen then null else now() end, erledigt_von = case when p_offen then null else auth.uid() end where id = p_id;
end $$;

create or replace function public.ops_anfrage_vorschlag_verwerfen(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.ops_has_role(array['founder','sales']) then raise exception 'ROLLE' using errcode = '42501'; end if;
  update public.ops_anfragen set vorschlag_customer_id = null where id = p_id;
end $$;

-- Quelle geht in Ziel auf und wird gelöscht. Wer Vertrag, Rechnung, Box oder freigegebenen Zugang hat, ist nie Quelle: dann andersherum zusammenführen.
create or replace function public.ops_kontakte_zusammenfuehren(p_ziel uuid, p_quelle uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare z public.ops_customers; q public.ops_customers; v_mails text[];
begin
  if not public.ops_has_role(array['founder','sales']) then raise exception 'ROLLE' using errcode = '42501'; end if;
  if p_ziel is null or p_quelle is null or p_ziel = p_quelle then raise exception 'GLEICHER_KONTAKT' using errcode = '22023'; end if;
  perform 1 from public.ops_customers where id in (p_ziel, p_quelle) order by id for update;
  select * into z from public.ops_customers where id = p_ziel;
  select * into q from public.ops_customers where id = p_quelle;
  if z.id is null or q.id is null then raise exception 'NICHT_GEFUNDEN' using errcode = 'P0002'; end if;
  if q.lifecycle_stage in ('onboarding','aktiv','risiko','gekuendigt') or q.avv_signed or q.vertrag_uebergabe_am is not null or q.box_name is not null or q.box_id is not null or q.tenant_id is not null
     or exists (select 1 from public.ops_kunden_rechnungen where customer_id = q.id) or exists (select 1 from public.ops_kunden_dokumente where customer_id = q.id)
     or exists (select 1 from public.ops_kunden_kuendigungen where customer_id = q.id) or exists (select 1 from public.ops_customer_billing where customer_id = q.id)
     or exists (select 1 from public.ops_kunden_zugaenge where customer_id = q.id and vertrag_frei)
     or exists (select 1 from public.ops_customer_quotes where customer_id = q.id and status not in ('entwurf','gesendet','abgelehnt','verfallen'))
  then raise exception 'QUELLE_HAT_VERTRAG' using errcode = '22023'; end if;

  update public.ops_activities set customer_id = z.id where customer_id = q.id;
  update public.ops_anfragen set customer_id = z.id where customer_id = q.id;
  update public.ops_anfragen set vorschlag_customer_id = null where vorschlag_customer_id in (z.id, q.id) and customer_id = z.id;
  update public.ops_anfragen set vorschlag_customer_id = z.id where vorschlag_customer_id = q.id;
  update public.ops_tickets set customer_id = z.id where customer_id = q.id;
  update public.ops_customer_quotes set customer_id = z.id where customer_id = q.id;
  update public.ops_ekip_kayitlar set kunde = z.id where kunde = q.id;
  update public.ops_kunden_log set customer_id = z.id where customer_id = q.id;
  -- Ein kostenloses Konto zieht mit um, sieht beim neuen Kontakt aber nichts, bis ein Gründer den Vertrag freigibt (guvenlik).
  delete from public.ops_kunden_sitzungen where zugang_id in (select id from public.ops_kunden_zugaenge where customer_id = q.id);
  update public.ops_kunden_zugaenge set customer_id = z.id, vertrag_frei = false where customer_id = q.id;
  delete from public.ops_customers where id = q.id;

  select coalesce(array_agg(distinct m), '{}') into v_mails
    from unnest(z.weitere_emails || q.weitere_emails || lower(btrim(q.contact_email))) m where m is not null and m <> '' and m is distinct from lower(btrim(coalesce(z.contact_email, q.contact_email)));
  update public.ops_customers set
    contact_email = coalesce(nullif(z.contact_email, ''), q.contact_email), weitere_emails = v_mails,
    contact_name = coalesce(nullif(z.contact_name, ''), q.contact_name), contact_phone = coalesce(nullif(z.contact_phone, ''), q.contact_phone),
    address_street = coalesce(z.address_street, q.address_street), address_zip = coalesce(z.address_zip, q.address_zip), address_city = coalesce(z.address_city, q.address_city),
    fachbereich = coalesce(z.fachbereich, q.fachbereich), staff_count = coalesce(z.staff_count, q.staff_count), bisherige_software = coalesce(z.bisherige_software, q.bisherige_software),
    lead_source = coalesce(z.lead_source, q.lead_source), herkunft = coalesce(z.herkunft, q.herkunft), owner_member_id = coalesce(z.owner_member_id, q.owner_member_id),
    deal_value_eur = coalesce(z.deal_value_eur, q.deal_value_eur), next_followup_at = least(z.next_followup_at, q.next_followup_at), demo_booking_id = coalesce(z.demo_booking_id, q.demo_booking_id),
    notes = concat_ws(E'\n\n', nullif(z.notes, ''), nullif(q.notes, '')), special_notes = concat_ws(E'\n\n', nullif(z.special_notes, ''), nullif(q.special_notes, '')),
    lifecycle_stage = case when z.lifecycle_stage in ('lead','demo') and q.lifecycle_stage in ('demo','angebot') and q.lifecycle_stage <> z.lifecycle_stage then q.lifecycle_stage else z.lifecycle_stage end
   where id = z.id;
  insert into public.ops_activities (customer_id, kind, summary) values (z.id, 'notiz', 'Zwei Kontakte zusammengeführt');
end $$;

revoke execute on function public.ops_kontakt_aufnehmen(jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.ops_anfrage_eingang(jsonb), public.ops_anfrage_erledigt(uuid, boolean), public.ops_anfrage_vorschlag_verwerfen(uuid),
  public.ops_kontakte_zusammenfuehren(uuid, uuid), public.ops_namens_schluessel(text) from public, anon, authenticated;
grant execute on function public.ops_anfrage_eingang(jsonb) to service_role;
grant execute on function public.ops_anfrage_erledigt(uuid, boolean), public.ops_anfrage_vorschlag_verwerfen(uuid), public.ops_kontakte_zusammenfuehren(uuid, uuid) to authenticated;

do $$ begin alter publication supabase_realtime add table public.ops_anfragen; exception when duplicate_object then null; end $$;

commit;

-- legal-de 25.12.2026: Interessent ohne Vertrag und ohne Konto → 24 Monate nach letztem Kontakt. Automatische Einträge zählen nicht.
select cron.schedule('ops-interessenten-aufraeumen', '50 3 * * *', $$
  delete from public.ops_customers c where c.lifecycle_stage in ('lead','demo','angebot','verloren') and c.created_at < now() - interval '24 months'
    and not c.avv_signed and c.vertrag_uebergabe_am is null and c.tenant_id is null and c.box_name is null
    and not exists (select 1 from public.ops_kunden_zugaenge x where x.customer_id = c.id) and not exists (select 1 from public.ops_customer_billing x where x.customer_id = c.id)
    and not exists (select 1 from public.ops_kunden_rechnungen x where x.customer_id = c.id) and not exists (select 1 from public.ops_kunden_dokumente x where x.customer_id = c.id)
    and not exists (select 1 from public.ops_kunden_kuendigungen x where x.customer_id = c.id)
    and not exists (select 1 from public.ops_anfragen x where x.customer_id = c.id and x.created_at > now() - interval '24 months')
    and not exists (select 1 from public.ops_tickets x where x.customer_id = c.id and x.updated_at > now() - interval '24 months')
    and not exists (select 1 from public.ops_activities x where x.customer_id = c.id and x.occurred_at > now() - interval '24 months' and (x.created_by is not null or x.direction is not null));
$$);
