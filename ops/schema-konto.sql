-- Kostenloses Konto im Kundenbereich (praxura.de/kundenbereich). Nur Ops-Projekt farkaejociddtgqkusvm.
-- NIE nach api-backend/db/migrations/ (ginge an jede Kunden-Box). Warum (Kemal 25.12.2026): wer Praxura kennenlernen will, legt sich
-- ein Konto an und steht als Interessent im Cockpit, nicht als Kunde. Voraussetzung: schema-kundenbereich, schema-anfragen.
-- guvenlik 25.12.2026: ein Zugang entsteht erst, wenn Link UND Passwort stimmen. Wer nur eine fremde Adresse einträgt, bekommt nichts;
-- wer nur den Link hat, auch nicht. Mehrfach ausführbar.

begin;

create table if not exists public.ops_kunden_registrierungen (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(btrim(email)) and length(email) between 5 and 254),
  name text not null check (length(btrim(name)) between 1 and 120),
  praxis text not null check (length(btrim(praxis)) between 1 and 160),
  token_hash text not null unique check (length(token_hash) = 64),
  passwort_hash text,
  gueltig_bis timestamptz not null,
  versuche int not null default 0,
  kampagne text check (kampagne ~ '^[a-z0-9 ._/-]{1,120}$'),
  bedingungen_version text not null,
  created_at timestamptz not null default now()
);
comment on table public.ops_kunden_registrierungen is 'Kundenbereich: noch nicht bestätigte Konten. Verschwindet beim Bestätigen, sonst nach 7 Tagen.';
create index if not exists ops_kunden_registrierungen_mail on public.ops_kunden_registrierungen(email, created_at);
create index if not exists ops_kunden_registrierungen_zeit on public.ops_kunden_registrierungen(created_at);
alter table public.ops_kunden_registrierungen enable row level security;
revoke all on public.ops_kunden_registrierungen from public, anon, authenticated, service_role;
grant select, update, delete on public.ops_kunden_registrierungen to service_role; -- einfügen nur über ops_konto_beginnen

-- Rechenaufgabe verbrauchen, Mengen prüfen, Zeile vormerken. Gibt die ID nur zurück, wenn eine Mail rausgehen darf.
create or replace function public.ops_konto_beginnen(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_mail text := lower(btrim(p->>'email')); v_id uuid;
begin
  if v_mail !~ '^[a-z0-9._+''-]+@[a-z0-9.-]+\.[a-z]{2,}$' then raise exception 'email'; end if;
  delete from public.ops_pow_verbrauch where laeuft_ab < now();
  insert into public.ops_pow_verbrauch values (p->>'challenge', (p->>'laeuft_ab')::timestamptz) on conflict do nothing;
  if not found then return null; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('web:konten'));
  if (select count(*) from public.ops_kunden_registrierungen where created_at > now() - interval '1 hour') >= 30 then return null; end if;
  if (select count(*) from public.ops_kunden_registrierungen where email = v_mail and created_at > now() - interval '24 hours') >= 2 then return null; end if;
  if exists (select 1 from public.ops_kunden_zugaenge where email = v_mail) then return null; end if;
  insert into public.ops_kunden_registrierungen (email, name, praxis, token_hash, gueltig_bis, kampagne, bedingungen_version)
  values (v_mail, btrim(p->>'name'), btrim(p->>'praxis'), p->>'token_hash', (p->>'gueltig_bis')::timestamptz, p->>'kampagne', p->>'bedingungen')
  returning id into v_id;
  return v_id;
end $$;

-- Ein Versuch, das Passwort zum Link zu prüfen: zählt vor der Prüfung, höchstens fünf je Link.
create or replace function public.ops_konto_versuch(p_token_hash text) returns text
language sql security definer set search_path = '' as $$
  update public.ops_kunden_registrierungen set versuche = versuche + 1
   where token_hash = p_token_hash and gueltig_bis > now() and versuche < 5 and passwort_hash is not null
  returning passwort_hash;
$$;

-- Link und Passwort stimmen: Zugang anlegen, Kontakt finden oder anlegen. NULL = Link verbraucht oder Adresse hat schon einen Zugang.
create or replace function public.ops_konto_bestaetigen(p_token_hash text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.ops_kunden_registrierungen; v_kunde uuid; v_zugang uuid;
begin
  select * into r from public.ops_kunden_registrierungen where token_hash = p_token_hash and gueltig_bis > now() and passwort_hash is not null for update;
  if r.id is null then return null; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('ekip:' || r.email));
  if exists (select 1 from public.ops_kunden_zugaenge where email = r.email) then return null; end if;
  select a.kunde into v_kunde from public.ops_kontakt_aufnehmen(jsonb_build_object('art', 'konto', 'name', r.name, 'email', r.email, 'praxis', r.praxis, 'seite', 'kundenbereich', 'kampagne', r.kampagne)) a;
  insert into public.ops_kunden_zugaenge (customer_id, email, name, passwort_hash, status, selbst_registriert_at, bedingungen_version)
  values (v_kunde, r.email, r.name, r.passwort_hash, 'aktiv', now(), r.bedingungen_version) returning id into v_zugang;
  -- Andere offene Links dieser Adresse verfallen; die Zeilen bleiben für die Mengengrenze, ohne Passwort.
  update public.ops_kunden_registrierungen set gueltig_bis = now(), passwort_hash = null where email = r.email;
  insert into public.ops_kunden_log (customer_id, zugang_id, aktion) values (v_kunde, v_zugang, 'konto_bestaetigt');
  return v_zugang;
end $$;

-- Antworten auf die drei Fragen. Füllt am Kontakt nur leere Felder: was wir eingetragen haben, überschreibt niemand von außen.
create or replace function public.ops_konto_fragen(p_zugang uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_kunde uuid; v_mail text;
begin
  update public.ops_kunden_zugaenge set fragen_at = now() where id = p_zugang and selbst_registriert_at is not null and fragen_at is null
  returning customer_id, email into v_kunde, v_mail;
  if v_kunde is null then return; end if;
  update public.ops_customers set fachbereich = coalesce(fachbereich, p->>'fachbereich'), staff_count = coalesce(staff_count, (p->>'personen')::int),
    bisherige_software = coalesce(nullif(bisherige_software, ''), p->>'software'), contact_phone = coalesce(nullif(contact_phone, ''), p->>'telefon')
   where id = v_kunde;
  update public.ops_anfragen set nachricht = left(p->>'text', 5000), fachbereich = coalesce(p->>'fachbereich', fachbereich)
   where customer_id = v_kunde and art = 'konto' and email = v_mail;
end $$;

revoke execute on function public.ops_konto_beginnen(jsonb), public.ops_konto_versuch(text), public.ops_konto_bestaetigen(text), public.ops_konto_fragen(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ops_konto_beginnen(jsonb), public.ops_konto_versuch(text), public.ops_konto_bestaetigen(text), public.ops_konto_fragen(uuid, jsonb) to service_role;

commit;

-- legal-de 25.12.2026: unbestätigt 7 Tage, ungenutzt 12 Monate nach der letzten Anmeldung (nur selbst angelegt und nie für einen Vertrag freigegeben).
select cron.schedule('ops-konten-aufraeumen', '45 3 * * *', $$
  delete from public.ops_kunden_registrierungen where created_at < now() - interval '7 days';
  delete from public.ops_kunden_zugaenge z where z.selbst_registriert_at is not null and not z.vertrag_frei
    and coalesce(z.letzter_login_at, z.created_at) < now() - interval '12 months'
    and not exists (select 1 from public.ops_kunden_tokens k where k.zugang_id = z.id and k.benutzt_at is null and k.gueltig_bis > now());
$$);
