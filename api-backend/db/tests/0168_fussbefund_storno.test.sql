-- Nachweis fuer 0168_fussbefund_storno.sql (Phase F: Fussbefund stornieren mit Grund statt Loeschen).
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users(id) VALUES
  ('68000000-0000-4000-8000-000000000001'), ('68000000-0000-4000-8000-000000000002');
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('68000000-0000-4000-8000-000000000001', 'owner', NULL, true)
ON CONFLICT (id) DO UPDATE SET role = 'owner', owner_id = NULL, is_active = true;
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('68000000-0000-4000-8000-000000000002', 'employee', '68000000-0000-4000-8000-000000000001', true)
ON CONFLICT (id) DO UPDATE SET role = 'employee', owner_id = EXCLUDED.owner_id, is_active = true;
INSERT INTO public.leads(id, owner_id, title) VALUES
  ('68a00000-0000-4000-8000-000000000001', '68000000-0000-4000-8000-000000000001', 'QA 0168 Befund');

CREATE FUNCTION pg_temp.als(id uuid) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', id::text, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.als(uuid) TO authenticated, anon;

-- 1. Schema + Rechte
DO $$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'pat_fussbefund'
       AND column_name IN ('storniert_am', 'storniert_von', 'storno_grund')) <> 3 THEN
    RAISE EXCEPTION 'FAIL: Storno-Spalten fehlen'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pat_fussbefund_storno_check') THEN
    RAISE EXCEPTION 'FAIL: CHECK fehlt'; END IF;
  IF has_function_privilege('authenticated', 'public.pat_fussbefund_schutz()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.pat_fussbefund_schutz()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: Schutzfunktion fuer Clients aufrufbar'; END IF;
  IF (SELECT indexdef FROM pg_indexes WHERE indexname = 'pat_fussbefund_booking_aktuell_uidx') NOT LIKE '%storniert_am IS NULL%' THEN
    RAISE EXCEPTION 'FAIL: Termin-Index ohne Storno-Ausnahme'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'pat_fussbefund_schutz_trg' AND (tgtype & 4) = 4) THEN
    RAISE EXCEPTION 'FAIL: Schutztrigger nicht bei INSERT'; END IF;
  RAISE NOTICE 'PASS: Schema und Rechte';
END $$;

-- 2. Mitarbeiter:in legt zwei Fassungen an und storniert die aktuelle (Client)
SELECT pg_temp.als('68000000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
INSERT INTO public.pat_fussbefund(id, owner_id, lead_id, notiz) VALUES
  ('68f00000-0000-4000-8000-000000000001', '68000000-0000-4000-8000-000000000001',
   '68a00000-0000-4000-8000-000000000001', 'Version 1');
INSERT INTO public.pat_fussbefund(id, owner_id, lead_id, eintrag_id, notiz) VALUES
  ('68f00000-0000-4000-8000-000000000002', '68000000-0000-4000-8000-000000000001',
   '68a00000-0000-4000-8000-000000000001', '68f00000-0000-4000-8000-000000000001', 'Version 2');
INSERT INTO public.pat_fussbefund(id, owner_id, lead_id, notiz, storniert_am, storniert_von, storno_grund) VALUES
  ('68f00000-0000-4000-8000-000000000003', '68000000-0000-4000-8000-000000000001',
   '68a00000-0000-4000-8000-000000000001', 'gleich storniert?', now(), '68000000-0000-4000-8000-000000000001', 'vorab storniert');
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.pat_fussbefund WHERE id = '68f00000-0000-4000-8000-000000000003'
       AND (storniert_am IS NOT NULL OR storniert_von IS NOT NULL OR storno_grund IS NOT NULL)) THEN
    RAISE EXCEPTION 'FAIL: Client legt stornierten Befund an'; END IF;
  RAISE NOTICE 'PASS: Storno-Felder beim Anlegen leer';
  BEGIN  -- Vorversion (nicht aktuell) stornieren: nein
    UPDATE public.pat_fussbefund SET storno_grund = 'falscher Patient' WHERE id = '68f00000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL: Vorversion storniert';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'DOKUMENTATION_UNVERAENDERBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  BEGIN  -- Storno plus Inhaltsaenderung: nein
    UPDATE public.pat_fussbefund SET storno_grund = 'falscher Patient', notiz = 'anders'
     WHERE id = '68f00000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'FAIL: Storno mit Inhaltsaenderung';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'DOKUMENTATION_UNVERAENDERBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  BEGIN  -- Grund zu kurz: CHECK
    UPDATE public.pat_fussbefund SET storno_grund = '  x ' WHERE id = '68f00000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'FAIL: zu kurzer Grund angenommen';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  -- Gueltiges Storno; Client versucht Zeitpunkt/Person zu faelschen, Trigger ueberschreibt
  UPDATE public.pat_fussbefund
     SET storno_grund = '  beim falschen Patienten erfasst ', storniert_am = '2000-01-01', storniert_von = gen_random_uuid()
   WHERE id = '68f00000-0000-4000-8000-000000000002';
  IF NOT EXISTS (SELECT 1 FROM public.pat_fussbefund WHERE id = '68f00000-0000-4000-8000-000000000002'
       AND storno_grund = 'beim falschen Patienten erfasst'
       AND storniert_von = '68000000-0000-4000-8000-000000000002'
       AND storniert_am > now() - interval '1 minute' AND notiz = 'Version 2' AND ist_aktuell) THEN
    RAISE EXCEPTION 'FAIL: Storno nicht korrekt gesetzt'; END IF;
  RAISE NOTICE 'PASS: Storno der aktuellen Fassung (Zeit/Person vom Trigger)';

  BEGIN  -- zweites Storno / Grund aendern: nein
    UPDATE public.pat_fussbefund SET storno_grund = 'anderer Grund' WHERE id = '68f00000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'FAIL: Storno geaendert';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'DOKUMENTATION_UNVERAENDERBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  BEGIN  -- Storno zuruecknehmen: nein
    UPDATE public.pat_fussbefund SET storno_grund = NULL, storniert_am = NULL, storniert_von = NULL
     WHERE id = '68f00000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'FAIL: Storno zurueckgenommen';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'DOKUMENTATION_UNVERAENDERBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  BEGIN  -- neue Fassung auf storniertem Eintrag: nein (Storno sonst still aufgehoben)
    INSERT INTO public.pat_fussbefund(owner_id, lead_id, eintrag_id, notiz) VALUES
      ('68000000-0000-4000-8000-000000000001', '68a00000-0000-4000-8000-000000000001',
       '68f00000-0000-4000-8000-000000000001', 'Version 3');
    RAISE EXCEPTION 'FAIL: Nachfolgeversion auf storniertem Befund';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'DOKUMENTATION_STORNIERT' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  BEGIN
    DELETE FROM public.pat_fussbefund WHERE id = '68f00000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'FAIL: stornierter Befund geloescht';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'DOKUMENTATION_UNLOESCHBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  RAISE NOTICE 'PASS: Storno endgueltig, kein Loeschen, keine Nachfolgeversion';
END $$;
RESET ROLE;

-- 3. Server (service_role/Superuser) bleibt frei (Aufbewahrungsjob, Betreiberpfad)
DO $$
BEGIN
  UPDATE public.pat_fussbefund SET notiz = 'Server' WHERE id = '68f00000-0000-4000-8000-000000000001';
  RAISE NOTICE 'PASS: Serverpfad unveraendert';
END $$;

ROLLBACK;
