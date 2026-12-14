-- Nachweis fuer 0184_invoice_client_grenzen.sql (Ops #419, Restfehler aus dem 0180-Abschlussreview).
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
--
-- Der Browser (Rolle authenticated/anon) darf keine Gegenbelege anlegen und den Gegenbeleg-Bezug nicht aendern: Gegenbelege kommen nur aus rechnung_stornieren / zu-beleg.js (service_role).
--   F1: Browser-INSERT mit storno_von verbrauchte eine INV-Nummer fuer einen nie abschliessbaren Entwurf.
--   F3: Browser-UPDATE setzte storno_von an einem Entwurf.
--   F2 ist Regression: Entwurf → zuzahlung lehnt invoice_festschreibung schon seit 0078 ab (23514), auch vor 0184.
-- Bis 0183 sind F1/F3 ROT (F2 schon gruen), nach 0184 alles gruen, nach 0184 gruen. Jeder Fall meldet PASS oder FAIL; am Ende
-- bricht der Test ab, wenn ein Fall FAIL ist.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users(id) VALUES ('84000000-0000-4000-8000-00000000000a');
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('84000000-0000-4000-8000-00000000000a', 'owner', NULL, true)
ON CONFLICT (id) DO UPDATE SET role = 'owner', owner_id = NULL;
INSERT INTO public.prescriptions(id, owner_id, status, rezeptart, therapie_bereich) VALUES
  ('84100000-0000-4000-8000-000000000001', '84000000-0000-4000-8000-00000000000a', 'confirmed', 'kassen', 'physio');

CREATE TEMP TABLE erg(fall text PRIMARY KEY, ok boolean NOT NULL, detail text);

CREATE FUNCTION pg_temp.fall(p_fall text, p_ok boolean, p_detail text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO erg VALUES (p_fall, COALESCE(p_ok, false), p_detail);
  IF COALESCE(p_ok, false) THEN RAISE NOTICE 'PASS: %', p_fall;
  ELSE RAISE NOTICE 'FAIL: % — %', p_fall, p_detail; END IF;
END $$;

-- Fuehrt SQL aus; Rueckgabe 'ok' oder der SQLSTATE (Aenderungen eines Fehlschlags werden zurueckgerollt).
CREATE FUNCTION pg_temp.state(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLSTATE;
END $$;

-- Fixture (Server-Rolle): festgeschriebene Rechnung R (Storno-Ziel) und zwei Browser-Entwuerfe E1 (mit Verordnung)/E2.
INSERT INTO public.invoices(id, owner_id, patient_name, invoice_type, status, payment_status, total_patient,
                            aussteller_snapshot, empfaenger_snapshot)
VALUES ('84800000-0000-4000-8000-000000000001', '84000000-0000-4000-8000-00000000000a', 'T0184 Synthetisch',
        'privat', 'draft', 'pending', 100, '{"name":"T0184 Praxis"}', '{"name":"T0184 Empfaenger"}'),
       ('84800000-0000-4000-8000-000000000002', '84000000-0000-4000-8000-00000000000a', 'T0184 Synthetisch',
        'privat', 'draft', 'pending', 50, '{"name":"T0184 Praxis"}', '{"name":"T0184 Empfaenger"}'),
       ('84800000-0000-4000-8000-000000000003', '84000000-0000-4000-8000-00000000000a', 'T0184 Synthetisch',
        'selbstzahler', 'draft', 'pending', 60, '{"name":"T0184 Praxis"}', '{"name":"T0184 Empfaenger"}'),
       ('84800000-0000-4000-8000-000000000004', '84000000-0000-4000-8000-00000000000a', 'T0184 Synthetisch',
        'privat', 'draft', 'pending', 40, '{"name":"T0184 Praxis"}', '{"name":"T0184 Empfaenger"}');
UPDATE public.invoices SET status = 'sent'
 WHERE id IN ('84800000-0000-4000-8000-000000000001', '84800000-0000-4000-8000-000000000004');
UPDATE public.invoices SET prescription_id = '84100000-0000-4000-8000-000000000001'
 WHERE id = '84800000-0000-4000-8000-000000000002';

CREATE TEMP TABLE browser(k text PRIMARY KEY, v text);
GRANT ALL ON browser TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.state(text) TO authenticated;
SELECT set_config('request.jwt.claim.sub', '84000000-0000-4000-8000-00000000000a', true);
SET LOCAL ROLE authenticated;

-- F1: Gegenbeleg-Entwurf aus dem Browser
INSERT INTO browser(k, v) VALUES ('f1', pg_temp.state($q$
  INSERT INTO public.invoices(id, owner_id, patient_name, invoice_type, status, payment_status, total_patient,
                              storno_von, aussteller_snapshot, empfaenger_snapshot)
  VALUES ('84800000-0000-4000-8000-000000000011', '84000000-0000-4000-8000-00000000000a', 'T0184 Synthetisch',
          'privat', 'draft', 'pending', -100, '84800000-0000-4000-8000-000000000001',
          '{"name":"T0184 Praxis"}', '{"name":"T0184 Empfaenger"}') $q$));

-- F2: Entwurf im Browser in einem Schritt zum festgeschriebenen ZU-Beleg machen
INSERT INTO browser(k, v) VALUES ('f2', pg_temp.state($q$
  UPDATE public.invoices SET invoice_type = 'zuzahlung', status = 'sent'
   WHERE id = '84800000-0000-4000-8000-000000000002' $q$));

-- F3: Gegenbeleg-Bezug nachtraeglich im Browser setzen
INSERT INTO browser(k, v) VALUES ('f3', pg_temp.state($q$
  UPDATE public.invoices SET storno_von = '84800000-0000-4000-8000-000000000004'
   WHERE id = '84800000-0000-4000-8000-000000000003' $q$));

-- R1: normaler Browser-Weg bleibt offen — Entwurf anlegen, bearbeiten (Typ privat→selbstzahler), abschliessen
INSERT INTO browser(k, v) VALUES ('r1a', pg_temp.state($q$
  INSERT INTO public.invoices(id, owner_id, patient_name, invoice_type, status, payment_status, total_patient,
                              aussteller_snapshot, empfaenger_snapshot)
  VALUES ('84800000-0000-4000-8000-000000000021', '84000000-0000-4000-8000-00000000000a', 'T0184 Synthetisch',
          'privat', 'draft', 'pending', 70, '{"name":"T0184 Praxis"}', '{"name":"T0184 Empfaenger"}') $q$));
INSERT INTO browser(k, v) VALUES ('r1b', pg_temp.state($q$
  UPDATE public.invoices SET invoice_type = 'selbstzahler', patient_name = 'T0184 Synthetisch 2', total_patient = 80
   WHERE id = '84800000-0000-4000-8000-000000000021' $q$));
INSERT INTO browser(k, v) VALUES ('r1c', pg_temp.state($q$
  UPDATE public.invoices SET status = 'sent' WHERE id = '84800000-0000-4000-8000-000000000021' $q$));
RESET ROLE;

DO $$
DECLARE s text; n int;
BEGIN
  SELECT v INTO s FROM browser WHERE k = 'f1';
  SELECT count(*) INTO n FROM public.invoices WHERE id = '84800000-0000-4000-8000-000000000011';
  PERFORM pg_temp.fall('F1 Browser-INSERT mit storno_von abgelehnt (42501), keine Nummer verbraucht',
    s = '42501' AND n = 0, format('sqlstate=%s zeilen=%s', s, n));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('F1 Browser-INSERT mit storno_von abgelehnt (42501), keine Nummer verbraucht', false, SQLSTATE || ' ' || SQLERRM);
END $$;

DO $$
DECLARE s text; r record;
BEGIN
  SELECT v INTO s FROM browser WHERE k = 'f2';
  SELECT invoice_type, status, invoice_number INTO r FROM public.invoices WHERE id = '84800000-0000-4000-8000-000000000002';
  PERFORM pg_temp.fall('F2 Browser-Typwechsel auf zuzahlung abgelehnt (23514, seit 0078)', s = '23514' AND r.invoice_type = 'privat',
    format('sqlstate=%s typ=%s status=%s nr=%s', s, r.invoice_type, r.status, r.invoice_number));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('F2 Browser-Typwechsel auf zuzahlung abgelehnt (23514, seit 0078)', false, SQLSTATE || ' ' || SQLERRM);
END $$;

DO $$
DECLARE s text; sv uuid;
BEGIN
  SELECT v INTO s FROM browser WHERE k = 'f3';
  SELECT storno_von INTO sv FROM public.invoices WHERE id = '84800000-0000-4000-8000-000000000003';
  PERFORM pg_temp.fall('F3 Browser-UPDATE von storno_von abgelehnt (42501)', s = '42501' AND sv IS NULL,
    format('sqlstate=%s storno_von=%s', s, sv));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('F3 Browser-UPDATE von storno_von abgelehnt (42501)', false, SQLSTATE || ' ' || SQLERRM);
END $$;

DO $$
DECLARE a text; b text; c text; r record;
BEGIN
  SELECT v INTO a FROM browser WHERE k = 'r1a';
  SELECT v INTO b FROM browser WHERE k = 'r1b';
  SELECT v INTO c FROM browser WHERE k = 'r1c';
  SELECT invoice_type, status, invoice_number INTO r FROM public.invoices WHERE id = '84800000-0000-4000-8000-000000000021';
  PERFORM pg_temp.fall('R1 Browser: Entwurf anlegen, bearbeiten, abschliessen bleibt erlaubt',
    a = 'ok' AND b = 'ok' AND c = 'ok' AND r.invoice_type = 'selbstzahler' AND r.status = 'sent'
      AND r.invoice_number ~ '^INV-[0-9]{4}-[0-9]{4,}$',
    format('insert=%s update=%s abschluss=%s typ=%s status=%s nr=%s', a, b, c, r.invoice_type, r.status, r.invoice_number));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('R1 Browser: Entwurf anlegen, bearbeiten, abschliessen bleibt erlaubt', false, SQLSTATE || ' ' || SQLERRM);
END $$;

-- R2: Server-Weg (rechnung_stornieren, service_role-RPC) legt den Gegenbeleg weiter an
DO $$
DECLARE res jsonb; g record;
BEGIN
  res := public.rechnung_stornieren('84800000-0000-4000-8000-000000000001', '84000000-0000-4000-8000-00000000000a',
                                    '84000000-0000-4000-8000-00000000000a', 'T0184 Regression');
  SELECT invoice_number, status INTO g FROM public.invoices WHERE storno_von = '84800000-0000-4000-8000-000000000001';
  PERFORM pg_temp.fall('R2 rechnung_stornieren legt Gegenbeleg mit INV-Nummer an',
    g.invoice_number ~ '^INV-[0-9]{4}-[0-9]{4,}$' AND res->>'gegenbeleg_nummer' = g.invoice_number,
    format('gegenbeleg=%s status=%s res=%s', g.invoice_number, g.status, res));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('R2 rechnung_stornieren legt Gegenbeleg mit INV-Nummer an', false, SQLSTATE || ' ' || SQLERRM);
END $$;

-- R3: Server-Rolle (service_role) darf den Typ weiter setzen (z. B. Korrektur durch Backend)
DO $$
DECLARE s text; t text;
BEGIN
  SET LOCAL ROLE service_role;
  s := pg_temp.state($q$ UPDATE public.invoices SET invoice_type = 'bg' WHERE id = '84800000-0000-4000-8000-000000000003' $q$);
  RESET ROLE;
  SELECT invoice_type INTO t FROM public.invoices WHERE id = '84800000-0000-4000-8000-000000000003';
  PERFORM pg_temp.fall('R3 service_role-UPDATE nicht betroffen', s = 'ok' AND t = 'bg', format('sqlstate=%s typ=%s', s, t));
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  PERFORM pg_temp.fall('R3 service_role-UPDATE nicht betroffen', false, SQLSTATE || ' ' || SQLERRM);
END $$;

-- Auswertung
DO $$
DECLARE n int; f int; liste text;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE NOT ok), string_agg(fall, '; ' ORDER BY fall) FILTER (WHERE NOT ok)
    INTO n, f, liste FROM erg;
  IF n <> 6 THEN RAISE EXCEPTION 'FAIL: % statt 6 Faelle gelaufen', n; END IF;
  IF f > 0 THEN RAISE EXCEPTION 'FAIL: % von % Faellen rot: %', f, n, liste; END IF;
  RAISE NOTICE 'PASS: 0184 alle % Faelle gruen', n;
END $$;

ROLLBACK;
