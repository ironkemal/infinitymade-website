-- Nachweis fuer 0165_dokumentation_630f_schutz.sql (DSGVO-Audit B-01/B-02, § 630f BGB).
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users(id) VALUES
  ('65000000-0000-4000-8000-000000000001'), ('65000000-0000-4000-8000-000000000002'),
  ('65000000-0000-4000-8000-000000000009');
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('65000000-0000-4000-8000-000000000001', 'owner', NULL, true),
  ('65000000-0000-4000-8000-000000000009', 'owner', NULL, true)
ON CONFLICT (id) DO UPDATE SET role = 'owner', owner_id = NULL, is_active = true;
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('65000000-0000-4000-8000-000000000002', 'employee', '65000000-0000-4000-8000-000000000001', true)
ON CONFLICT (id) DO UPDATE SET role = 'employee', owner_id = EXCLUDED.owner_id, is_active = true;

INSERT INTO public.leads(id, owner_id, title) VALUES
  ('65a00000-0000-4000-8000-000000000001', '65000000-0000-4000-8000-000000000001', 'QA 0165 mit Notiz'),
  ('65a00000-0000-4000-8000-000000000002', '65000000-0000-4000-8000-000000000001', 'QA 0165 mit Befund'),
  ('65a00000-0000-4000-8000-000000000003', '65000000-0000-4000-8000-000000000001', 'QA 0165 ohne Doku'),
  ('65a00000-0000-4000-8000-000000000004', '65000000-0000-4000-8000-000000000001', 'QA 0165 Ziel');

CREATE FUNCTION pg_temp.als(id uuid) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', id::text, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.als(uuid) TO authenticated, anon;

-- 1. Rechte
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.pat_fussbefund_schutz()', 'public.patient_notes_schutz()',
                           'public.patient_notes_historie_schreiben()', 'public.leads_dokumentation_schutz()'] LOOP
    IF has_function_privilege('authenticated', f, 'EXECUTE') OR has_function_privilege('anon', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'FAIL: % fuer Clients aufrufbar', f; END IF;
  END LOOP;
  IF has_table_privilege('authenticated', 'public.patient_notes_historie', 'INSERT')
     OR has_table_privilege('authenticated', 'public.patient_notes_historie', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.patient_notes_historie', 'DELETE')
     OR has_table_privilege('authenticated', 'public.patient_notes_historie', 'TRUNCATE')
     OR has_table_privilege('anon', 'public.patient_notes_historie', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL: Historie fuer Clients schreibbar oder anon lesbar'; END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.patient_notes_historie'::regclass) THEN
    RAISE EXCEPTION 'FAIL: RLS auf Historie aus'; END IF;
  RAISE NOTICE 'PASS: Rechte';
END $$;

-- 2. Fussbefund als Inhaber:in (Client)
SELECT pg_temp.als('65000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
INSERT INTO public.pat_fussbefund(id, owner_id, lead_id, notiz) VALUES
  ('65f00000-0000-4000-8000-000000000001', '65000000-0000-4000-8000-000000000001',
   '65a00000-0000-4000-8000-000000000002', 'Version 1');
INSERT INTO public.pat_fussbefund(id, owner_id, lead_id, eintrag_id, notiz) VALUES
  ('65f00000-0000-4000-8000-000000000002', '65000000-0000-4000-8000-000000000001',
   '65a00000-0000-4000-8000-000000000002', '65f00000-0000-4000-8000-000000000001', 'Version 2');
DO $$
BEGIN
  IF (SELECT ist_aktuell FROM public.pat_fussbefund WHERE id = '65f00000-0000-4000-8000-000000000001')
     OR NOT (SELECT ist_aktuell FROM public.pat_fussbefund WHERE id = '65f00000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'FAIL: Versionierung unter dem Schutz kaputt'; END IF;
  RAISE NOTICE 'PASS: Korrektur als neue Version funktioniert';

  BEGIN
    UPDATE public.pat_fussbefund SET notiz = 'manipuliert' WHERE id = '65f00000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'FAIL: Befund direkt geaendert';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'DOKUMENTATION_UNVERAENDERBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  BEGIN  -- aktuelle Version direkt abwaehlen (ausblenden) ist keine Versionierung
    UPDATE public.pat_fussbefund SET ist_aktuell = false WHERE id = '65f00000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'FAIL: Befund direkt ausgeblendet';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'DOKUMENTATION_UNVERAENDERBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  BEGIN
    DELETE FROM public.pat_fussbefund WHERE eintrag_id = '65f00000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL: Befund geloescht';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'DOKUMENTATION_UNLOESCHBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  IF (SELECT count(*) FROM public.pat_fussbefund WHERE lead_id = '65a00000-0000-4000-8000-000000000002') <> 2 THEN
    RAISE EXCEPTION 'FAIL: Versionen fehlen'; END IF;
  RAISE NOTICE 'PASS: Fussbefund weder aenderbar noch loeschbar';
END $$;

-- 3. Notiz: Verfasser, Zeitstempel, Historie, Sperren
INSERT INTO public.patient_notes(owner_id, lead_id, therapist_notes, created_at, updated_at, geaendert_von) VALUES
  ('65000000-0000-4000-8000-000000000001', '65a00000-0000-4000-8000-000000000001', 'Fassung A',
   '2020-01-01', '2020-01-01', '65000000-0000-4000-8000-000000000009');
DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM public.patient_notes WHERE lead_id = '65a00000-0000-4000-8000-000000000001';
  IF r.geaendert_von IS DISTINCT FROM '65000000-0000-4000-8000-000000000001'::uuid THEN
    RAISE EXCEPTION 'FAIL: Verfasser vom Browser uebernommen: %', r.geaendert_von; END IF;
  IF r.created_at < now() - interval '1 minute' OR r.updated_at < now() - interval '1 minute' THEN
    RAISE EXCEPTION 'FAIL: Zeitstempel vom Browser uebernommen'; END IF;

  UPDATE public.patient_notes SET therapist_notes = 'Fassung B', created_at = '2020-01-01'
   WHERE lead_id = '65a00000-0000-4000-8000-000000000001';
  UPDATE public.patient_notes SET status = 'final'
   WHERE lead_id = '65a00000-0000-4000-8000-000000000001';
  IF (SELECT count(*) FROM public.patient_notes_historie WHERE lead_id = '65a00000-0000-4000-8000-000000000001') <> 1 THEN
    RAISE EXCEPTION 'FAIL: Historie zaehlt falsch (Statuswechsel ohne Text darf keine Fassung anlegen)'; END IF;
  SELECT * INTO r FROM public.patient_notes_historie WHERE lead_id = '65a00000-0000-4000-8000-000000000001';
  IF r.therapist_notes <> 'Fassung A'
     OR r.geaendert_von IS DISTINCT FROM '65000000-0000-4000-8000-000000000001'::uuid
     OR r.ersetzt_von IS DISTINCT FROM '65000000-0000-4000-8000-000000000001'::uuid THEN
    RAISE EXCEPTION 'FAIL: Historie-Inhalt falsch'; END IF;
  IF (SELECT created_at FROM public.patient_notes WHERE lead_id = '65a00000-0000-4000-8000-000000000001') < now() - interval '1 minute' THEN
    RAISE EXCEPTION 'FAIL: created_at rueckdatiert'; END IF;
  RAISE NOTICE 'PASS: alte Fassung mit Verfasser und Zeitpunkt erhalten';

  BEGIN
    UPDATE public.patient_notes SET lead_id = '65a00000-0000-4000-8000-000000000004'
     WHERE lead_id = '65a00000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL: Notiz auf anderen Patienten umgehaengt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'DOKUMENTATION_UNVERAENDERBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  BEGIN
    DELETE FROM public.patient_notes WHERE lead_id = '65a00000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL: Notiz geloescht';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'DOKUMENTATION_UNLOESCHBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  BEGIN
    INSERT INTO public.patient_notes_historie(note_id, owner_id, lead_id, therapist_notes)
    SELECT id, owner_id, lead_id, 'gefaelscht' FROM public.patient_notes
     WHERE lead_id = '65a00000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL: Historie vom Client beschrieben';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'PASS: Notiz nicht loeschbar, nicht umhaengbar, Historie nicht schreibbar';
END $$;

-- 4. Lesekreis der Historie: Team ja, fremde Praxis nein
SELECT pg_temp.als('65000000-0000-4000-8000-000000000002');
DO $$
BEGIN
  IF (SELECT count(*) FROM public.patient_notes_historie) <> 1 THEN
    RAISE EXCEPTION 'FAIL: Mitarbeiter:in sieht Historie der eigenen Praxis nicht'; END IF;
END $$;
SELECT pg_temp.als('65000000-0000-4000-8000-000000000009');
DO $$
BEGIN
  IF (SELECT count(*) FROM public.patient_notes_historie) <> 0 THEN
    RAISE EXCEPTION 'FAIL: fremde Praxis sieht Historie'; END IF;
  RAISE NOTICE 'PASS: Historie nur im Kreis der Praxis lesbar';
END $$;

-- 5. Patient loeschen: mit Dokumentation gesperrt, ohne erlaubt
SELECT pg_temp.als('65000000-0000-4000-8000-000000000001');
DO $$
BEGIN
  BEGIN
    DELETE FROM public.leads WHERE id = '65a00000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL: Patient mit Notiz geloescht';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'PATIENT_HAT_DOKUMENTATION' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  BEGIN
    DELETE FROM public.leads WHERE id = '65a00000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'FAIL: Patient mit Fussbefund geloescht';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'PATIENT_HAT_DOKUMENTATION' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  RAISE NOTICE 'PASS: Patient mit Dokumentation nicht loeschbar';
END $$;
SELECT pg_temp.als('65000000-0000-4000-8000-000000000002');
DELETE FROM public.leads WHERE id = '65a00000-0000-4000-8000-000000000003';
RESET ROLE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.leads WHERE id = '65a00000-0000-4000-8000-000000000003') THEN
    RAISE EXCEPTION 'FAIL: Patient ohne Dokumentation nicht loeschbar'; END IF;
  RAISE NOTICE 'PASS: Patient ohne Dokumentation loeschbar (Team)';
END $$;

-- 6. Serverseitiger Weg (DSGVO-Loeschung nach Fristablauf) bleibt moeglich
DELETE FROM public.leads WHERE id IN ('65a00000-0000-4000-8000-000000000001', '65a00000-0000-4000-8000-000000000002');
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.patient_notes WHERE lead_id = '65a00000-0000-4000-8000-000000000001')
     OR EXISTS (SELECT 1 FROM public.patient_notes_historie WHERE lead_id = '65a00000-0000-4000-8000-000000000001')
     OR EXISTS (SELECT 1 FROM public.pat_fussbefund WHERE lead_id = '65a00000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'FAIL: serverseitige Loeschung unvollstaendig'; END IF;
  RAISE NOTICE 'PASS: serverseitiger Weg unveraendert';
END $$;

ROLLBACK;
