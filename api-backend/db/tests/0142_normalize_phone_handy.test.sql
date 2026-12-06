-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Nummern, alles in einer Transaktion mit ROLLBACK.
-- Prüft 0142 (Befund B1): Gleichlauf mit api-backend/lib/telefon.js, NULL statt Leerstring, handy_normalized per Trigger.
\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA probe142;
CREATE FUNCTION probe142.gleich(ist text, soll text, name text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF ist IS DISTINCT FROM soll THEN RAISE EXCEPTION 'FAIL: % (ist %, soll %)', name, ist, soll; END IF;
  RAISE NOTICE 'PASS: %', name;
END $$;
SELECT probe142.gleich(public.normalize_phone('+49 (0)170 1234567'), '+491701234567', 'Klammer-Null');
SELECT probe142.gleich(public.normalize_phone('+49 0170 1234567'), '+491701234567', 'Plus-49-Null');
SELECT probe142.gleich(public.normalize_phone('0049 (0)170 1234567'), '+491701234567', '0049 Klammer-Null');
SELECT probe142.gleich(public.normalize_phone('0170 1234567'), '+491701234567', 'national');
SELECT probe142.gleich(public.normalize_phone('491701234567'), '+491701234567', '49 ohne Plus');
SELECT probe142.gleich(public.normalize_phone('4901701234567'), '+491701234567', '490 ohne Plus');
SELECT probe142.gleich(public.normalize_phone('1701234567'), '1701234567', 'zehn Ziffern ohne Präfix: keine erfundene Vorwahl');
SELECT probe142.gleich(public.normalize_phone('+43 660 1234567'), '+436601234567', 'Österreich');
SELECT probe142.gleich(public.normalize_phone(''), NULL, 'leer -> NULL');
SELECT probe142.gleich(public.normalize_phone('---'), NULL, 'Satzzeichen -> NULL');
SELECT probe142.gleich(public.normalize_phone('+'), NULL, 'nur Plus -> NULL');
SELECT probe142.gleich(public.normalize_phone('0'), NULL, 'nur Null -> NULL');
SELECT probe142.gleich(public.normalize_phone(NULL), NULL, 'NULL');
-- Trigger setzt beide Spalten
INSERT INTO auth.users(id) VALUES ('b1420000-0000-4000-8000-000000000001');
INSERT INTO public.profiles(id,is_active,role) VALUES ('b1420000-0000-4000-8000-000000000001',true,'owner') ON CONFLICT (id) DO UPDATE SET role='owner';
INSERT INTO public.leads(id,owner_id,title,first_name,last_name,phone,handy)
  VALUES ('b1420000-0000-4000-8000-0000000000a1','b1420000-0000-4000-8000-000000000001','SYNTH','SYNTH','Test','030 1234567','+49 (0)171 7654321');
SELECT probe142.gleich((SELECT phone_normalized FROM public.leads WHERE id='b1420000-0000-4000-8000-0000000000a1'), '+49301234567', 'Trigger: phone_normalized');
SELECT probe142.gleich((SELECT handy_normalized FROM public.leads WHERE id='b1420000-0000-4000-8000-0000000000a1'), '+491717654321', 'Trigger: handy_normalized');
UPDATE public.leads SET handy = NULL WHERE id='b1420000-0000-4000-8000-0000000000a1';
SELECT probe142.gleich((SELECT handy_normalized FROM public.leads WHERE id='b1420000-0000-4000-8000-0000000000a1'), NULL, 'Trigger: Handy gelöscht -> NULL');
ROLLBACK;
