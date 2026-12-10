-- Nachweis fuer 0177_anwesenheit_leistung_schreibrechte.sql (S-88, S-89).
-- Nur Wegwerf-PostgreSQL nach der vollen Kette; synthetische Daten; alles per ROLLBACK zurueck.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users(id) VALUES
 ('59000000-0000-4000-8000-000000000001'), ('59000000-0000-4000-8000-000000000002'),
 ('59000000-0000-4000-8000-000000000003'), ('59000000-0000-4000-8000-000000000004');
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
 ('59000000-0000-4000-8000-000000000001', 'owner', NULL, true),                                   -- Inhaber A
 ('59000000-0000-4000-8000-000000000002', 'employee', '59000000-0000-4000-8000-000000000001', true), -- Mitarbeit A1
 ('59000000-0000-4000-8000-000000000003', 'employee', '59000000-0000-4000-8000-000000000001', true), -- Mitarbeit A2
 ('59000000-0000-4000-8000-000000000004', 'owner', NULL, true)                                    -- Inhaber B (fremd)
ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, owner_id = EXCLUDED.owner_id, is_active = EXCLUDED.is_active;
INSERT INTO public.attendance(id, employee_id, owner_id, date, check_in_at, check_out_at) VALUES
 ('59100000-0000-4000-8000-000000000001', '59000000-0000-4000-8000-000000000002', '59000000-0000-4000-8000-000000000001',
  CURRENT_DATE, now() - interval '2 hours', NULL);
INSERT INTO public.services(id, title, owner_id, user_id) VALUES
 ('59200000-0000-4000-8000-000000000001', 'KG Test', '59000000-0000-4000-8000-000000000001', '59000000-0000-4000-8000-000000000001');
INSERT INTO public.employee_services(employee_id, service_id) VALUES
 ('59000000-0000-4000-8000-000000000003', '59200000-0000-4000-8000-000000000001');

CREATE FUNCTION pg_temp.als(id uuid) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', id::text, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.als(uuid) TO authenticated, anon;
CREATE FUNCTION pg_temp.versuche(stmt text, erwartet text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE stmt;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = erwartet THEN RETURN; END IF;
    RAISE EXCEPTION 'FAIL: % -> unerwartet %', stmt, SQLSTATE;
  END;
  RAISE EXCEPTION 'FAIL: unerwartet erlaubt: %', stmt;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.versuche(text, text) TO authenticated, anon;

-- 1. Struktur: keine Schreib-Policy fuer Angestellte auf attendance, owner_update_team mit WITH CHECK
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'attendance'
             AND policyname IN ('employee_insert_own', 'employee_update_own')) THEN
    RAISE EXCEPTION 'FAIL: Angestellten-Schreib-Policy auf attendance noch da'; END IF;
  IF (SELECT with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'attendance'
      AND policyname = 'owner_update_team') IS NULL THEN
    RAISE EXCEPTION 'FAIL: owner_update_team ohne WITH CHECK'; END IF;
  RAISE NOTICE 'PASS: Struktur';
END $$;

-- 2. S-88: Mitarbeit A1 aendert eigene Stempelzeit nicht und legt keine Zeile an
SELECT pg_temp.als('59000000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
DO $$ DECLARE n int; BEGIN
  UPDATE public.attendance SET check_in_at = now() - interval '9 hours' WHERE id = '59100000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: Mitarbeit aendert eigene Stempelzeit (% Zeilen)', n; END IF;
  SELECT count(*) INTO n FROM public.attendance WHERE id = '59100000-0000-4000-8000-000000000001';
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: Mitarbeit liest eigene Zeile nicht mehr'; END IF;
  RAISE NOTICE 'PASS: Mitarbeit liest, aendert aber nicht';
END $$;
SELECT pg_temp.versuche($q$INSERT INTO public.attendance(employee_id, owner_id, date) VALUES ('59000000-0000-4000-8000-000000000002', '59000000-0000-4000-8000-000000000004', CURRENT_DATE + 1)$q$, '42501');
SELECT pg_temp.versuche($q$INSERT INTO public.attendance(employee_id, owner_id, date) VALUES ('59000000-0000-4000-8000-000000000002', '59000000-0000-4000-8000-000000000001', CURRENT_DATE + 1)$q$, '42501');
RESET ROLE;
DO $$ BEGIN RAISE NOTICE 'PASS: Mitarbeit legt keine Anwesenheit an (auch nicht mit fremder owner_id)'; END $$;

-- 3. Inhaber A darf korrigieren, aber nicht in fremden Mandanten verschieben
SELECT pg_temp.als('59000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
DO $$ DECLARE n int; BEGIN
  UPDATE public.attendance SET check_out_at = now() WHERE id = '59100000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: Inhaber korrigiert nicht (% Zeilen)', n; END IF;
  RAISE NOTICE 'PASS: Inhaber korrigiert eigenes Team';
END $$;
SELECT pg_temp.versuche($q$UPDATE public.attendance SET owner_id = '59000000-0000-4000-8000-000000000004' WHERE id = '59100000-0000-4000-8000-000000000001'$q$, '42501');
RESET ROLE;
DO $$ BEGIN RAISE NOTICE 'PASS: Zeile bleibt im Mandanten'; END $$;

-- 4. S-89: Mitarbeit A1 aendert Zuordnung von A2 nicht, die eigene schon
SELECT pg_temp.als('59000000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
DO $$ DECLARE n int; BEGIN
  DELETE FROM public.employee_services WHERE employee_id = '59000000-0000-4000-8000-000000000003';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: Mitarbeit loescht Zuordnung der Kollegin (% Zeilen)', n; END IF;
  SELECT count(*) INTO n FROM public.employee_services WHERE employee_id = '59000000-0000-4000-8000-000000000003';
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: Mitarbeit sieht Zuordnung der Kollegin nicht (%)', n; END IF;
  INSERT INTO public.employee_services(employee_id, service_id) VALUES ('59000000-0000-4000-8000-000000000002', '59200000-0000-4000-8000-000000000001');
  DELETE FROM public.employee_services WHERE employee_id = '59000000-0000-4000-8000-000000000002';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: Mitarbeit aendert eigene Zuordnung nicht (% Zeilen)', n; END IF;
  RAISE NOTICE 'PASS: Mitarbeit nur eigene Zuordnung';
END $$;
SELECT pg_temp.versuche($q$INSERT INTO public.employee_services(employee_id, service_id) VALUES ('59000000-0000-4000-8000-000000000003', '59200000-0000-4000-8000-000000000001')$q$, '42501');
RESET ROLE;

-- 5. Inhaber A setzt Zuordnung fuers Team; Inhaber B nicht
SELECT pg_temp.als('59000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
INSERT INTO public.employee_services(employee_id, service_id) VALUES ('59000000-0000-4000-8000-000000000002', '59200000-0000-4000-8000-000000000001');
DO $$ DECLARE n int; BEGIN
  DELETE FROM public.employee_services WHERE employee_id = '59000000-0000-4000-8000-000000000003';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: Inhaber loescht Teamzuordnung nicht (% Zeilen)', n; END IF;
  RAISE NOTICE 'PASS: Inhaber setzt Teamzuordnung';
END $$;
RESET ROLE;
SELECT pg_temp.als('59000000-0000-4000-8000-000000000004');
SET LOCAL ROLE authenticated;
SELECT pg_temp.versuche($q$INSERT INTO public.employee_services(employee_id, service_id) VALUES ('59000000-0000-4000-8000-000000000004', '59200000-0000-4000-8000-000000000001')$q$, '42501');
DO $$ DECLARE n int; BEGIN
  DELETE FROM public.employee_services WHERE employee_id = '59000000-0000-4000-8000-000000000002';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: fremder Mandant loescht %', n; END IF;
  RAISE NOTICE 'PASS: Mandantengrenze bleibt';
END $$;
RESET ROLE;

ROLLBACK;
