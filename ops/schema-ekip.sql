-- Ansicht „Ekip“ (interner Mail- und Büro-Assistent) — nur Ops-Projekt farkaejociddtgqkusvm. NIE nach api-backend/db/migrations/.
-- Wozu (Kemal 23.12.2026): im Cockpit sehen, was der Assistent tut, und von Hand eingreifen.
-- Der Assistent hat keinen offenen Port: er schreibt seinen Stand hierher und holt Knopfdrücke hier ab (Schema ekip, eigenes Repo).
-- Kein Text und kein Betreff eingehender E-Mails. Adresse, Kurzfassung und unsere eigenen Texte nur in ops_ekip_kayitlar, nur founder. Mehrfach ausführbar. Voraussetzung: schema-cockpit.sql (ops_has_role).

begin;

create table if not exists public.ops_ekip_durum (
  id boolean primary key default true check (id),
  kurulum uuid not null,
  nabiz timestamptz not null default now(),
  son_posta timestamptz,
  veri jsonb not null
);
create table if not exists public.ops_ekip_komutlar (
  id bigint generated always as identity primary key,
  kurulum uuid not null,
  komut text not null check (komut in ('kapat','ac','rol_dur','rol_ac','halloldu','yeniden_dene','unut','simdi_yap')),
  hedef text check (length(hedef) <= 30),
  veren uuid references public.ops_members(id) on delete set null,
  verildi_at timestamptz not null default now(),
  alindi_at timestamptz,
  bitti_at timestamptz,
  sonuc text check (length(sonuc) <= 40)
);
alter table public.ops_ekip_komutlar drop constraint if exists ops_ekip_komutlar_komut_check;
alter table public.ops_ekip_komutlar add constraint ops_ekip_komutlar_komut_check check (komut in ('kapat','ac','rol_dur','rol_ac','halloldu','yeniden_dene','unut','simdi_yap'));
create index if not exists ops_ekip_komutlar_offen on public.ops_ekip_komutlar(id) where alindi_at is null;
-- Eine Zeile je Vorgang (o…) und je Entwurf/Antwort (t…). Kopie: Beleg ist Outlook. Wird ein Kunde gelöscht, werden seine Vorgänge hier geleert (Trigger unten).
create table if not exists public.ops_ekip_kayitlar (
  kurulum uuid not null,
  ref text not null check (ref ~ '^[ot][0-9]{1,15}$'),
  olay bigint not null,
  cesit text not null check (cesit in ('gelen','ic','taslak','takip')),
  kaynak text, yol text, rol text, tur text, ad text, durum text not null, neden text,
  gizli boolean not null default true,
  at timestamptz not null,
  ilk_at timestamptz not null default now(),
  son_tarih date, gonderildi_at timestamptz, cevap_at timestamptz, benzerlik numeric, baglanti text, uyarilar jsonb,
  kunde uuid references public.ops_customers(id) on delete set null,
  adres text, baska_alici text, ozet text, konu text, metin text, gonderilen text, alan jsonb, eksik jsonb,
  primary key (kurulum, ref),
  check (not gizli or (kunde is null and adres is null and baska_alici is null and ozet is null and konu is null and metin is null and gonderilen is null and alan is null and eksik is null))
);
create index if not exists ops_ekip_kayitlar_at on public.ops_ekip_kayitlar(at desc);
create index if not exists ops_ekip_kayitlar_kunde on public.ops_ekip_kayitlar(kunde);
create index if not exists ops_ekip_kayitlar_olay on public.ops_ekip_kayitlar(kurulum, olay);
-- Gelöschter Kunde: alle seine Vorgänge bleiben nur als Nummer. „gizli“ verhindert, dass der Assistent sie wieder füllt; seine eigene Kopie löscht „Person vergessen“.
create or replace function public.ops_ekip_kunde_geloescht() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.ops_ekip_kayitlar k set gizli = true, kunde = null, adres = null, baska_alici = null, ozet = null, konu = null, metin = null, gonderilen = null, alan = null, eksik = null
   where exists (select 1 from public.ops_ekip_kayitlar x where x.kunde = old.id and x.kurulum = k.kurulum and x.olay = k.olay);
  return old;
end $$;
revoke all on function public.ops_ekip_kunde_geloescht() from public, anon, authenticated, service_role;
drop trigger if exists ops_ekip_kunde_geloescht on public.ops_customers;
create trigger ops_ekip_kunde_geloescht before delete on public.ops_customers for each row execute function public.ops_ekip_kunde_geloescht();
comment on table public.ops_ekip_durum is 'Ekip: aktueller Stand des Assistenten (eine Zeile, wird überschrieben). Nur Nummern, Arten, Zeiten, Outlook-Links.';
comment on table public.ops_ekip_kayitlar is 'Ekip: Kopie der Vorgänge und eigenen Texte je Rolle. Texte 30 Tage (offener Entwurf und eigene Berichte 90), Zeile 90 Tage; löscht der eigene Cron, auch wenn der Assistent steht.';
comment on table public.ops_ekip_komutlar is 'Ekip: Knopfdrücke aus dem Cockpit mit Ergebnis. 90 Tage, dann Löschjob.';

alter table public.ops_ekip_durum enable row level security;
alter table public.ops_ekip_kayitlar enable row level security;
alter table public.ops_ekip_komutlar enable row level security;
revoke all on public.ops_ekip_durum, public.ops_ekip_kayitlar, public.ops_ekip_komutlar from public, anon, authenticated, service_role;
grant select on public.ops_ekip_durum, public.ops_ekip_kayitlar, public.ops_ekip_komutlar to authenticated;
drop policy if exists ops_ekip_durum_lesen on public.ops_ekip_durum;
create policy ops_ekip_durum_lesen on public.ops_ekip_durum for select to authenticated using (public.ops_has_role(array['founder']));
drop policy if exists ops_ekip_kayitlar_lesen on public.ops_ekip_kayitlar;
create policy ops_ekip_kayitlar_lesen on public.ops_ekip_kayitlar for select to authenticated using (public.ops_has_role(array['founder']));
drop policy if exists ops_ekip_komutlar_lesen on public.ops_ekip_komutlar;
create policy ops_ekip_komutlar_lesen on public.ops_ekip_komutlar for select to authenticated using (public.ops_has_role(array['founder']));

-- Einziger Schreibweg aus dem Cockpit. Wer und wann kommt aus der Sitzung, nie als Parameter.
create or replace function public.ops_ekip_komut_ver(p_komut text, p_hedef text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_kurulum uuid; v_hedef text := nullif(btrim(p_hedef), '');
begin
  if not public.ops_has_role(array['founder']) then raise exception 'nicht erlaubt' using errcode = '42501'; end if;
  if not coalesce(case
      when p_komut in ('kapat','ac') then v_hedef is null
      when p_komut in ('rol_dur','rol_ac') then v_hedef ~ '^[a-z-]{2,30}$'
      when p_komut in ('halloldu','yeniden_dene','unut') then v_hedef ~ '^[0-9]{1,15}$'
      when p_komut = 'simdi_yap' then v_hedef ~ '^[a-z]{2,20}$' end, false) then raise exception 'ungueltig' using errcode = '22023'; end if;
  select kurulum into v_kurulum from public.ops_ekip_durum;
  if v_kurulum is null then raise exception 'kein Assistent verbunden' using errcode = '55000'; end if;
  -- Doppelklick: derselbe offene Befehl wird nicht zweimal angelegt.
  select id into v_id from public.ops_ekip_komutlar where kurulum = v_kurulum and komut = p_komut and hedef is not distinct from v_hedef
    and alindi_at is null and verildi_at > now() - interval '1 minute' order by id desc limit 1;
  if v_id is null then
    insert into public.ops_ekip_komutlar (kurulum, komut, hedef, veren) values (v_kurulum, p_komut, v_hedef, auth.uid()) returning id into v_id;
  end if;
  return v_id;
end $$;
revoke all on function public.ops_ekip_komut_ver(text, text) from public, anon, service_role;
grant execute on function public.ops_ekip_komut_ver(text, text) to authenticated;

select cron.schedule('ops-ekip-aufraeumen', '50 3 * * *', $$delete from public.ops_ekip_komutlar where verildi_at < now() - interval '90 days'$$);
-- Unabhängig vom Assistenten. least(): weder eine Aktualisierung noch ein falsches Datum verlängert die Frist.
select cron.schedule('ops-ekip-kayitlar-loeschen', '55 3 * * *', $$
  delete from public.ops_ekip_kayitlar where least(at, ilk_at) < now() - interval '90 days';
  update public.ops_ekip_kayitlar set metin = null, gonderilen = null, ozet = null
   where (metin is not null or gonderilen is not null or ozet is not null) and durum <> 'kondu' and cesit <> 'ic' and coalesce(gonderildi_at, least(at, ilk_at)) < now() - interval '30 days'$$);

commit;
