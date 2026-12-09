-- Nachweis fuer 0173_anfrage_pow_verbrauch.sql (Ops #394, S-06).
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Werte, alles wird per ROLLBACK zurueckgerollt.
--
-- Prueft: RLS an und ohne Policy; anon/authenticated haben KEIN Tabellenrecht (Supabase-Default-Privileges
-- sind ausdruecklich entzogen); service_role darf; jede Aufgabe nur einmal (PK); Format-CHECK greift.
\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  r text;
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.anfrage_pow_verbrauch'::regclass) THEN
    RAISE EXCEPTION 'FAIL: RLS ist aus'; END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'anfrage_pow_verbrauch') THEN
    RAISE EXCEPTION 'FAIL: Policy vorhanden'; END IF;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_table_privilege(r, 'public.anfrage_pow_verbrauch', 'SELECT')
       OR has_table_privilege(r, 'public.anfrage_pow_verbrauch', 'INSERT')
       OR has_table_privilege(r, 'public.anfrage_pow_verbrauch', 'UPDATE')
       OR has_table_privilege(r, 'public.anfrage_pow_verbrauch', 'DELETE') THEN
      RAISE EXCEPTION 'FAIL: % hat ein Tabellenrecht', r; END IF;
  END LOOP;
  RAISE NOTICE 'PASS: RLS an, keine Policy, keine Rechte fuer anon/authenticated';
END $$;

-- Als angemeldete Rolle: schon das Lesen scheitert (kein Recht).
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN
    PERFORM count(*) FROM public.anfrage_pow_verbrauch;
    RAISE EXCEPTION 'FAIL: authenticated konnte lesen';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: authenticated abgewiesen';
  END;
END $$;
RESET ROLE;

SET LOCAL ROLE service_role;
DO $$
BEGIN
  INSERT INTO public.anfrage_pow_verbrauch(challenge, laeuft_ab) VALUES (repeat('a', 64), now() + interval '10 minutes');
  BEGIN
    INSERT INTO public.anfrage_pow_verbrauch(challenge, laeuft_ab) VALUES (repeat('a', 64), now() + interval '10 minutes');
    RAISE EXCEPTION 'FAIL: gleiche Aufgabe zweimal angenommen';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.anfrage_pow_verbrauch(challenge, laeuft_ab) VALUES ('kein-hex', now());
    RAISE EXCEPTION 'FAIL: Format-CHECK greift nicht';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO public.anfrage_pow_verbrauch(challenge, laeuft_ab) VALUES (repeat('b', 64), now() - interval '1 minute');
  DELETE FROM public.anfrage_pow_verbrauch WHERE laeuft_ab < now();
  IF (SELECT count(*) FROM public.anfrage_pow_verbrauch WHERE challenge IN (repeat('a', 64), repeat('b', 64))) <> 1 THEN
    RAISE EXCEPTION 'FAIL: Aufraeumen trifft nicht nur Abgelaufenes'; END IF;
  RAISE NOTICE 'PASS: service_role schreibt, Einmaligkeit (23505), Format-CHECK, Aufraeumen';
END $$;
RESET ROLE;

ROLLBACK;
