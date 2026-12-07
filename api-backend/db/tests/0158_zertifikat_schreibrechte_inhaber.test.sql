-- Nachweis fuer 0158_zertifikat_schreibrechte_inhaber.sql (S-79).
-- Nur Wegwerf-PostgreSQL nach der vollen Kette; synthetische Daten; alles per ROLLBACK zurueck.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users(id) VALUES
 ('58000000-0000-4000-8000-000000000001'), ('58000000-0000-4000-8000-000000000002'),
 ('58000000-0000-4000-8000-000000000003'), ('58000000-0000-4000-8000-000000000004');
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
 ('58000000-0000-4000-8000-000000000001', 'owner', NULL, true),                              -- Inhaber A
 ('58000000-0000-4000-8000-000000000002', 'employee', '58000000-0000-4000-8000-000000000001', true), -- Mitarbeit A
 ('58000000-0000-4000-8000-000000000003', 'owner', NULL, true),                              -- Inhaber B (fremd)
 ('58000000-0000-4000-8000-000000000004', 'employee', '58000000-0000-4000-8000-000000000003', true)  -- Mitarbeit B
ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, owner_id = EXCLUDED.owner_id, is_active = EXCLUDED.is_active;
INSERT INTO public.terapeut_zertifikat(owner_id, ik_nummer) VALUES ('58000000-0000-4000-8000-000000000001', '999999999');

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

-- 1. Inhaber A darf fuer sich und ihr Team vergeben (UI-Pfad unveraendert)
SELECT pg_temp.als('58000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
INSERT INTO public.therapist_certificates(owner_id, profile_id, certificate) VALUES ('58000000-0000-4000-8000-000000000001', '58000000-0000-4000-8000-000000000002', 'MLD');
INSERT INTO public.therapist_certificates(owner_id, profile_id, certificate) VALUES ('58000000-0000-4000-8000-000000000001', '58000000-0000-4000-8000-000000000001', 'MT');
RESET ROLE;
DO $$ BEGIN RAISE NOTICE 'PASS: Inhaber vergibt Zertifikate fuer sich und Team'; END $$;

-- 2. Inhaber A darf NICHT fuer fremdes Konto vergeben
SELECT pg_temp.als('58000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
SELECT pg_temp.versuche($q$INSERT INTO public.therapist_certificates(owner_id, profile_id, certificate) VALUES ('58000000-0000-4000-8000-000000000001', '58000000-0000-4000-8000-000000000004', 'MLD')$q$, '42501');
RESET ROLE;
DO $$ BEGIN RAISE NOTICE 'PASS: kein Zertifikat fuer fremdes Konto'; END $$;

-- 3. Mitarbeit A: darf sich nichts selbst vergeben (auch nicht mit eigenem owner_id-Zweig)
SELECT pg_temp.als('58000000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
SELECT pg_temp.versuche($q$INSERT INTO public.therapist_certificates(owner_id, profile_id, certificate) VALUES ('58000000-0000-4000-8000-000000000001', '58000000-0000-4000-8000-000000000002', 'KGG')$q$, '42501');
SELECT pg_temp.versuche($q$INSERT INTO public.therapist_certificates(owner_id, profile_id, certificate) VALUES ('58000000-0000-4000-8000-000000000002', '58000000-0000-4000-8000-000000000002', 'KGG')$q$, '42501');
-- 4. ... und nichts loeschen (0 Zeilen betroffen)
DO $$ DECLARE n int; BEGIN
  DELETE FROM public.therapist_certificates WHERE profile_id = '58000000-0000-4000-8000-000000000002';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: Mitarbeit hat % Zertifikate geloescht', n; END IF;
  RAISE NOTICE 'PASS: Mitarbeit kann weder vergeben noch loeschen';
END $$;
-- 5. Lesen bleibt fuers Team
DO $$ DECLARE n int; BEGIN
  SELECT count(*) INTO n FROM public.therapist_certificates WHERE owner_id = '58000000-0000-4000-8000-000000000001';
  IF n <> 2 THEN RAISE EXCEPTION 'FAIL: Team sieht % statt 2 Zertifikate', n; END IF;
  RAISE NOTICE 'PASS: Team liest Zertifikate';
END $$;
RESET ROLE;

-- 6. Fremder Mandant B sieht und loescht nichts von A
SELECT pg_temp.als('58000000-0000-4000-8000-000000000003');
SET LOCAL ROLE authenticated;
DO $$ DECLARE n int; BEGIN
  SELECT count(*) INTO n FROM public.therapist_certificates WHERE owner_id = '58000000-0000-4000-8000-000000000001';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: fremder Mandant sieht %', n; END IF;
  DELETE FROM public.therapist_certificates WHERE owner_id = '58000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: fremder Mandant loescht %', n; END IF;
  RAISE NOTICE 'PASS: Mandantengrenze bleibt';
END $$;
RESET ROLE;

-- 7. Inhaber A darf loeschen
SELECT pg_temp.als('58000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
DO $$ DECLARE n int; BEGIN
  DELETE FROM public.therapist_certificates WHERE profile_id = '58000000-0000-4000-8000-000000000002';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: Inhaber loescht % statt 1', n; END IF;
  RAISE NOTICE 'PASS: Inhaber loescht';
END $$;
RESET ROLE;

-- 8. terapeut_zertifikat: Team liest, aendert nicht (Betriebsart bleibt test)
SELECT pg_temp.als('58000000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
DO $$ DECLARE n int; b text; BEGIN
  SELECT count(*) INTO n FROM public.terapeut_zertifikat WHERE owner_id = '58000000-0000-4000-8000-000000000001';
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: Team sieht % statt 1', n; END IF;
  UPDATE public.terapeut_zertifikat SET betriebsart = 'echt' WHERE owner_id = '58000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: Mitarbeit stellt Betriebsart um (% Zeilen)', n; END IF;
  DELETE FROM public.terapeut_zertifikat WHERE owner_id = '58000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: Mitarbeit loescht Zertifikat'; END IF;
  RAISE NOTICE 'PASS: Team liest IK/Betriebsart, aendert nicht';
END $$;
RESET ROLE;
SELECT betriebsart FROM public.terapeut_zertifikat WHERE owner_id = '58000000-0000-4000-8000-000000000001';

-- 9. Inhaber A aendert Betriebsart
SELECT pg_temp.als('58000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
DO $$ DECLARE n int; BEGIN
  UPDATE public.terapeut_zertifikat SET cert_subject = 'synthetisch' WHERE owner_id = '58000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: Inhaber aendert % Zeilen', n; END IF;
  RAISE NOTICE 'PASS: Inhaber aendert Zertifikatsdaten';
END $$;
RESET ROLE;

ROLLBACK;
