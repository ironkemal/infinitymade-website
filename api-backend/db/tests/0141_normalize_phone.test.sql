-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Nummern, alles in einer Transaktion mit ROLLBACK.
-- Prüft 0141 (Befund B1): Verkehrsnull in internationaler Schreibweise, unveränderte Altfälle, Nachzug.
\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA probe141;
CREATE FUNCTION probe141.gleich(ist text, soll text, name text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF ist IS DISTINCT FROM soll THEN RAISE EXCEPTION 'FAIL: % (ist %, soll %)', name, ist, soll; END IF;
  RAISE NOTICE 'PASS: %', name;
END $$;
SELECT probe141.gleich(public.normalize_phone('+49 (0)170 1234567'), '+491701234567', 'Klammer-Null');
SELECT probe141.gleich(public.normalize_phone('+49 ( 0 ) 170 1234567'), '+491701234567', 'Klammer-Null mit Leerzeichen');
SELECT probe141.gleich(public.normalize_phone('+49 0170 1234567'), '+491701234567', 'Plus-49-Null');
SELECT probe141.gleich(public.normalize_phone('0049 0170 1234567'), '+491701234567', '0049-Null');
SELECT probe141.gleich(public.normalize_phone('0049 170 1234567'), '+491701234567', '0049 ohne Null');
SELECT probe141.gleich(public.normalize_phone('0170 1234567'), '+491701234567', 'national');
SELECT probe141.gleich(public.normalize_phone('0170/123 45 67'), '+491701234567', 'national mit Trennern');
SELECT probe141.gleich(public.normalize_phone('+49 170 1234567'), '+491701234567', 'schon richtig');
SELECT probe141.gleich(public.normalize_phone('491701234567'), '+491701234567', '49 ohne Plus');
SELECT probe141.gleich(public.normalize_phone('+43 660 1234567'), '+436601234567', 'anderes Land unverändert');
SELECT probe141.gleich(public.normalize_phone('+44 (0)20 7946 0000'), '+442079460000', 'UK Klammer-Null');
SELECT probe141.gleich(public.normalize_phone(NULL), NULL, 'NULL bleibt NULL');
SELECT probe141.gleich(public.normalize_phone('123'), '123', 'kurze Nummer unverändert');
-- Alle drei Schreibweisen derselben Nummer ergeben denselben Wert.
SELECT probe141.gleich(
  (SELECT count(DISTINCT public.normalize_phone(x))::text FROM unnest(ARRAY['+49 (0)170 1234567','0170 1234567','+49 170 1234567','0049 170 1234567']) x),
  '1', 'vier Schreibweisen, ein Wert');
ROLLBACK;
