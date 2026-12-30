-- Nachweis fuer 0200_patient_rufname_verstorben.sql. Nur Wegwerf-PostgreSQL nach der vollen Kette, nie live. Synthetische Daten, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE erg(fall text PRIMARY KEY, ok boolean NOT NULL);
CREATE FUNCTION pg_temp.fall(p text, ist text, soll text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO erg VALUES (p, ist IS NOT DISTINCT FROM soll);
RAISE NOTICE '%: % — ist %, soll %', CASE WHEN ist IS NOT DISTINCT FROM soll THEN 'PASS' ELSE 'FAIL' END, p, ist, soll; END $$;
CREATE FUNCTION pg_temp.versuch(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE p_sql; RETURN 'ok'; EXCEPTION WHEN check_violation THEN RETURN 'check'; WHEN not_null_violation THEN RETURN 'notnull'; END $$;
INSERT INTO auth.users(id) VALUES ('96000000-0000-4000-8000-00000000000a');
INSERT INTO public.profiles(id, role, is_active) VALUES ('96000000-0000-4000-8000-00000000000a','owner',true) ON CONFLICT (id) DO UPDATE SET role='owner', is_active=true;
INSERT INTO public.leads(id, owner_id, title, first_name, last_name) VALUES ('96000000-0000-4000-8000-000000000001','96000000-0000-4000-8000-00000000000a','Test Eins','Test','Eins');
\ir ../migrations/0200_patient_rufname_verstorben.sql
SELECT pg_temp.fall('01 Altbestand: nicht verstorben, Rest leer', (SELECT concat_ws('|', verstorben, rufname IS NULL, verstorben_am IS NULL) FROM public.leads WHERE id='96000000-0000-4000-8000-000000000001'), 'f|t|t');
CREATE FUNCTION pg_temp.setze(p text) RETURNS text LANGUAGE sql AS $$ SELECT pg_temp.versuch('UPDATE public.leads SET '||p||' WHERE id=''96000000-0000-4000-8000-000000000001''') $$;
SELECT pg_temp.fall('02 Rufname', pg_temp.setze($$rufname='Hannes'$$), 'ok');
SELECT pg_temp.fall('03 leerer Rufname abgelehnt', pg_temp.setze($$rufname=''$$), 'check');
SELECT pg_temp.fall('04 Rand-Leerzeichen abgelehnt', pg_temp.setze($$rufname=' Hannes'$$), 'check');
SELECT pg_temp.fall('05 80 Zeichen erlaubt', pg_temp.setze($$rufname=repeat('a',80)$$), 'ok');
SELECT pg_temp.fall('06 81 Zeichen abgelehnt', pg_temp.setze($$rufname=repeat('a',81)$$), 'check');
SELECT pg_temp.fall('07 Sterbetag ohne Kennzeichen abgelehnt', pg_temp.setze($$verstorben_am='2026-12-01'$$), 'check');
SELECT pg_temp.fall('08 verstorben ohne Datum', pg_temp.setze($$verstorben=true$$), 'ok');
SELECT pg_temp.fall('09 mit Datum', pg_temp.setze($$verstorben_am='2026-12-01'$$), 'ok');
SELECT pg_temp.fall('10 Kennzeichen weg, Datum bleibt: abgelehnt', pg_temp.setze($$verstorben=false$$), 'check');
SELECT pg_temp.fall('11 Rücknahme beider', pg_temp.setze($$verstorben=false, verstorben_am=NULL$$), 'ok');
SELECT pg_temp.fall('12 NULL im Kennzeichen abgelehnt', pg_temp.setze($$verstorben=NULL$$), 'notnull');
\ir ../migrations/0200_patient_rufname_verstorben.sql
SELECT pg_temp.fall('13 zweiter Lauf ändert nichts', (SELECT count(*)::text FROM pg_constraint WHERE conrelid='public.leads'::regclass AND conname IN ('leads_rufname_check','leads_verstorben_am_check')), '2');
DO $$ BEGIN IF EXISTS (SELECT 1 FROM erg WHERE NOT ok) THEN RAISE EXCEPTION 'FAIL'; END IF; END $$;
ROLLBACK;
