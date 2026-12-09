-- Nachweis fuer 0166_messreihen_befreiung_schutz.sql (DSGVO-Audit B-02b, Ops #391).
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users(id) VALUES
  ('66000000-0000-4000-8000-000000000001'), ('66000000-0000-4000-8000-000000000002'),
  ('66000000-0000-4000-8000-000000000009');
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('66000000-0000-4000-8000-000000000001', 'owner', NULL, true),
  ('66000000-0000-4000-8000-000000000009', 'owner', NULL, true)
ON CONFLICT (id) DO UPDATE SET role = 'owner', owner_id = NULL, is_active = true;
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('66000000-0000-4000-8000-000000000002', 'employee', '66000000-0000-4000-8000-000000000001', true)
ON CONFLICT (id) DO UPDATE SET role = 'employee', owner_id = EXCLUDED.owner_id, is_active = true;

INSERT INTO public.leads(id, owner_id, title) VALUES
  ('66a00000-0000-4000-8000-000000000001', '66000000-0000-4000-8000-000000000001', 'QA 0166 Patient');
INSERT INTO public.prescriptions(id, owner_id, patient_id) VALUES
  ('66c00000-0000-4000-8000-000000000001', '66000000-0000-4000-8000-000000000001',
   '66a00000-0000-4000-8000-000000000001');

CREATE FUNCTION pg_temp.als(id uuid) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', id::text, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.als(uuid) TO authenticated, anon;

-- 1. Rechte
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.messreihen_schutz()', 'public.zuzahlung_befreiung_schutz()',
                           'public.zuzahlung_befreiung_historie_schreiben()'] LOOP
    IF has_function_privilege('authenticated', f, 'EXECUTE') OR has_function_privilege('anon', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'FAIL: % fuer Clients aufrufbar', f; END IF;
  END LOOP;
  IF has_table_privilege('authenticated', 'public.zuzahlung_befreiung_historie', 'INSERT')
     OR has_table_privilege('authenticated', 'public.zuzahlung_befreiung_historie', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.zuzahlung_befreiung_historie', 'DELETE')
     OR has_table_privilege('authenticated', 'public.zuzahlung_befreiung_historie', 'TRUNCATE')
     OR has_table_privilege('anon', 'public.zuzahlung_befreiung_historie', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL: Historie fuer Clients schreibbar oder anon lesbar'; END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.zuzahlung_befreiung_historie'::regclass) THEN
    RAISE EXCEPTION 'FAIL: RLS auf Historie aus'; END IF;
  RAISE NOTICE 'PASS: Rechte';
END $$;

-- 2. messreihen als Inhaber:in (Client)
SELECT pg_temp.als('66000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
INSERT INTO public.messreihen(id, owner_id, lead_id, prescription_id, typ, koerperteil, wert, storniert_am, storno_grund) VALUES
  ('66b00000-0000-4000-8000-000000000001', '66000000-0000-4000-8000-000000000001',
   '66a00000-0000-4000-8000-000000000001', '66c00000-0000-4000-8000-000000000001', 'VAS', 'Knie', 4,
   now(), 'vorgetaeuscht'),
  ('66b00000-0000-4000-8000-000000000002', '66000000-0000-4000-8000-000000000001',
   '66a00000-0000-4000-8000-000000000001', NULL, 'VAS', 'Knie', 6, NULL, NULL);
DO $$
BEGIN
  IF (SELECT storniert_am FROM public.messreihen WHERE id = '66b00000-0000-4000-8000-000000000001') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: Storno beim Einfuegen vorgetaeuscht'; END IF;

  BEGIN
    DELETE FROM public.messreihen WHERE id = '66b00000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'FAIL: Messung geloescht';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'DOKUMENTATION_UNLOESCHBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  BEGIN
    UPDATE public.messreihen SET wert = 1 WHERE id = '66b00000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'FAIL: Messwert geaendert';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'DOKUMENTATION_UNVERAENDERBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  BEGIN
    UPDATE public.messreihen SET prescription_id = NULL WHERE id = '66b00000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL: Bezug direkt entfernt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'DOKUMENTATION_UNVERAENDERBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  BEGIN
    UPDATE public.messreihen SET storniert_am = now(), storno_grund = ' ' WHERE id = '66b00000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'FAIL: Storno ohne Grund';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'STORNO_GRUND_FEHLT' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  RAISE NOTICE 'PASS: Messung nicht loeschbar, nicht aenderbar, Storno nur mit Grund';
END $$;

UPDATE public.messreihen SET storniert_am = '2000-01-01', storniert_von = '66000000-0000-4000-8000-000000000009',
       storno_grund = '  Tippfehler  ' WHERE id = '66b00000-0000-4000-8000-000000000002';
DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.messreihen WHERE id = '66b00000-0000-4000-8000-000000000002';
  IF r.storniert_am < now() - interval '1 minute' OR r.storniert_von <> '66000000-0000-4000-8000-000000000001'
     OR r.storno_grund <> 'Tippfehler' OR r.wert <> 6 THEN
    RAISE EXCEPTION 'FAIL: Storno nicht von der Datenbank gesetzt'; END IF;
  BEGIN
    UPDATE public.messreihen SET storno_grund = 'anders' WHERE id = '66b00000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'FAIL: Storno nachtraeglich geaendert';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'DOKUMENTATION_UNVERAENDERBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  RAISE NOTICE 'PASS: Storno gesetzt und danach unveraenderlich';
END $$;

-- Verordnung (nicht abgerechnet) loeschen: FK SET NULL auf messreihen muss durchgehen.
DELETE FROM public.prescriptions WHERE id = '66c00000-0000-4000-8000-000000000001';
DO $$
BEGIN
  IF (SELECT prescription_id FROM public.messreihen WHERE id = '66b00000-0000-4000-8000-000000000001') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: FK SET NULL nicht ausgefuehrt'; END IF;
  RAISE NOTICE 'PASS: Verordnung loeschbar, Messung bleibt ohne Bezug';
END $$;

-- 3. zuzahlung_befreiung als Inhaber:in (Client)
INSERT INTO public.zuzahlung_befreiung(owner_id, patient_id, jahr, befreit_ab, aufgehoben_am, aufgehoben_grund) VALUES
  ('66000000-0000-4000-8000-000000000001', '66a00000-0000-4000-8000-000000000001', 2026, '2026-01-01',
   now(), 'vorgetaeuscht');
DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.zuzahlung_befreiung WHERE patient_id = '66a00000-0000-4000-8000-000000000001';
  IF r.aufgehoben_am IS NOT NULL OR r.geaendert_von <> '66000000-0000-4000-8000-000000000001' THEN
    RAISE EXCEPTION 'FAIL: Einfuegen setzt Aufhebung/Verfasser falsch'; END IF;
  IF NOT public.fn_is_patient_befreit('66a00000-0000-4000-8000-000000000001', '2026-06-01') THEN
    RAISE EXCEPTION 'FAIL: Befreiung zaehlt nicht'; END IF;

  BEGIN
    DELETE FROM public.zuzahlung_befreiung WHERE patient_id = '66a00000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL: Befreiung geloescht';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'BELEG_UNLOESCHBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  BEGIN
    UPDATE public.zuzahlung_befreiung SET owner_id = '66000000-0000-4000-8000-000000000009'
     WHERE patient_id = '66a00000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL: Beleg umgehaengt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'BELEG_UNVERAENDERBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  BEGIN
    UPDATE public.zuzahlung_befreiung SET aufgehoben_am = now() WHERE patient_id = '66a00000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL: Aufheben ohne Grund';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'AUFHEBUNG_GRUND_FEHLT' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  RAISE NOTICE 'PASS: Befreiung nicht loeschbar, nicht umhaengbar, Aufheben nur mit Grund';
END $$;

-- Korrektur durch Mitarbeiter:in schreibt Historie
SELECT pg_temp.als('66000000-0000-4000-8000-000000000002');
UPDATE public.zuzahlung_befreiung SET befreit_ab = '2026-02-01' WHERE patient_id = '66a00000-0000-4000-8000-000000000001';
UPDATE public.zuzahlung_befreiung SET aufgehoben_am = now(), aufgehoben_grund = 'Bescheid widerrufen'
 WHERE patient_id = '66a00000-0000-4000-8000-000000000001';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.zuzahlung_befreiung_historie
       WHERE patient_id = '66a00000-0000-4000-8000-000000000001') <> 2 THEN
    RAISE EXCEPTION 'FAIL: Historie fuer Team nicht lesbar oder unvollstaendig'; END IF;
  IF (SELECT befreit_ab FROM public.zuzahlung_befreiung_historie
       WHERE patient_id = '66a00000-0000-4000-8000-000000000001' ORDER BY ersetzt_am, befreit_ab LIMIT 1) <> '2026-01-01' THEN
    RAISE EXCEPTION 'FAIL: Ursprungsfassung fehlt'; END IF;
  IF (SELECT aufgehoben_von FROM public.zuzahlung_befreiung
       WHERE patient_id = '66a00000-0000-4000-8000-000000000001') <> '66000000-0000-4000-8000-000000000002' THEN
    RAISE EXCEPTION 'FAIL: Aufhebung ohne Verfasser'; END IF;
  IF public.fn_is_patient_befreit('66a00000-0000-4000-8000-000000000001', '2026-06-01') THEN
    RAISE EXCEPTION 'FAIL: aufgehobene Befreiung zaehlt noch'; END IF;
  RAISE NOTICE 'PASS: Korrektur und Aufheben mit Historie, aufgehoben zaehlt nicht';
END $$;

-- Erneutes Speichern (upsert wie die Oberflaeche) setzt die Befreiung wieder in Kraft
INSERT INTO public.zuzahlung_befreiung(owner_id, patient_id, jahr, befreit_ab, aufgehoben_am, aufgehoben_grund)
VALUES ('66000000-0000-4000-8000-000000000001', '66a00000-0000-4000-8000-000000000001', 2026, '2026-03-01', NULL, NULL)
ON CONFLICT (patient_id, jahr) DO UPDATE
  SET befreit_ab = EXCLUDED.befreit_ab, aufgehoben_am = EXCLUDED.aufgehoben_am, aufgehoben_grund = EXCLUDED.aufgehoben_grund;
DO $$
BEGIN
  IF NOT public.fn_is_patient_befreit('66a00000-0000-4000-8000-000000000001', '2026-06-01') THEN
    RAISE EXCEPTION 'FAIL: erneutes Speichern hebt Aufhebung nicht auf'; END IF;
  IF (SELECT aufgehoben_grund FROM public.zuzahlung_befreiung
       WHERE patient_id = '66a00000-0000-4000-8000-000000000001') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: alter Aufhebungsgrund bleibt stehen'; END IF;
  RAISE NOTICE 'PASS: erneutes Speichern wieder gueltig';
END $$;

-- 4. Fremde Praxis sieht keine Historie
SELECT pg_temp.als('66000000-0000-4000-8000-000000000009');
DO $$
BEGIN
  IF (SELECT count(*) FROM public.zuzahlung_befreiung_historie) <> 0 THEN
    RAISE EXCEPTION 'FAIL: fremde Praxis liest Historie'; END IF;
  RAISE NOTICE 'PASS: Mandantengrenze Historie';
END $$;

-- 5. Serverseitig (DSGVO-Loeschung nach Frist) bleibt Loeschen moeglich
RESET ROLE;
DELETE FROM public.messreihen WHERE lead_id = '66a00000-0000-4000-8000-000000000001';
DELETE FROM public.zuzahlung_befreiung WHERE patient_id = '66a00000-0000-4000-8000-000000000001';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.zuzahlung_befreiung_historie WHERE patient_id = '66a00000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'FAIL: Historie bleibt nach serverseitiger Loeschung'; END IF;
  RAISE NOTICE 'PASS: serverseitige Loeschung moeglich';
END $$;

ROLLBACK;
