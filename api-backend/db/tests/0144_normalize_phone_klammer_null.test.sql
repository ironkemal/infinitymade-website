-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Nummern, in einer Transaktion mit ROLLBACK. Prüft 0144 (Befund B1, Nachtest): "(0)" hinter jeder Landesvorwahl.
\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA probe144;
CREATE FUNCTION probe144.gleich(ist text, soll text, name text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF ist IS DISTINCT FROM soll THEN RAISE EXCEPTION 'FAIL: % (ist %, soll %)', name, ist, soll; END IF;
  RAISE NOTICE 'PASS: %', name;
END $$;
SELECT probe144.gleich(public.normalize_phone('+44 (0)20 7946 0000'), '+442079460000', 'UK Klammer-Null');
SELECT probe144.gleich(public.normalize_phone('+43 (0) 660 1234567'), '+436601234567', 'Österreich Klammer-Null');
SELECT probe144.gleich(public.normalize_phone('0043 (0)660 1234567'), '+436601234567', '0043 Klammer-Null');
SELECT probe144.gleich(public.normalize_phone('+49 (0)170 1234567'), '+491701234567', 'Deutschland Klammer-Null');
SELECT probe144.gleich(public.normalize_phone('+49 ( 0 ) 170 1234567'), '+491701234567', 'Klammer-Null mit Leerzeichen');
SELECT probe144.gleich(public.normalize_phone('0049 (0)170 1234567'), '+491701234567', '0049 Klammer-Null');
SELECT probe144.gleich(public.normalize_phone('(0)170 1234567'), '+491701234567', 'national mit Klammer-Null');
SELECT probe144.gleich(public.normalize_phone('+39 06 1234567'), '+39061234567', 'Italien: echte Null bleibt');
SELECT probe144.gleich(public.normalize_phone('0170 1234567'), '+491701234567', 'national');
SELECT probe144.gleich(public.normalize_phone('+49 0170 1234567'), '+491701234567', 'Plus-49-Null');
SELECT probe144.gleich(public.normalize_phone('(030) 123 45-67'), '+49301234567', 'Ortsvorwahl in Klammern');
SELECT probe144.gleich(public.normalize_phone(''), NULL, 'leer');
ROLLBACK;
