-- Nachweis fuer 0164_reaktivieren_und_standort_loeschschutz.sql.
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users(id) VALUES
  ('64000000-0000-4000-8000-000000000001'), ('64000000-0000-4000-8000-000000000002'),
  ('64000000-0000-4000-8000-000000000003'), ('64000000-0000-4000-8000-000000000004'),
  ('64000000-0000-4000-8000-000000000009');
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('64000000-0000-4000-8000-000000000001', 'owner', NULL, true),
  ('64000000-0000-4000-8000-000000000009', 'owner', NULL, true)
ON CONFLICT (id) DO UPDATE SET role = 'owner', owner_id = NULL, is_active = true;
INSERT INTO public.profiles(id, role, owner_id, is_active, ist_behandler) VALUES
  ('64000000-0000-4000-8000-000000000002', 'employee', '64000000-0000-4000-8000-000000000001', true, false),
  ('64000000-0000-4000-8000-000000000003', 'employee', '64000000-0000-4000-8000-000000000001', false, false),
  ('64000000-0000-4000-8000-000000000004', 'employee', '64000000-0000-4000-8000-000000000001', false, false)
ON CONFLICT (id) DO UPDATE SET role = 'employee', owner_id = EXCLUDED.owner_id, is_active = EXCLUDED.is_active, ist_behandler = false;

CREATE FUNCTION pg_temp.als(id uuid) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', id::text, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.als(uuid) TO authenticated, anon;

-- 1. Rechte: beide Funktionen nicht fuer anon/authenticated aufrufbar, RPC nur service_role
DO $$
BEGIN
  IF has_function_privilege('authenticated', 'public.mitarbeiter_reaktivieren(uuid, uuid, integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.mitarbeiter_reaktivieren(uuid, uuid, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: mitarbeiter_reaktivieren fuer Clients aufrufbar'; END IF;
  IF NOT has_function_privilege('service_role', 'public.mitarbeiter_reaktivieren(uuid, uuid, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: service_role darf mitarbeiter_reaktivieren nicht'; END IF;
  IF has_function_privilege('authenticated', 'public.businesses_loeschschutz()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.businesses_loeschschutz()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: businesses_loeschschutz fuer Clients aufrufbar'; END IF;
  RAISE NOTICE 'PASS: Rechte';
END $$;

-- 2. Reaktivieren: Grenze zaehlt aktive Mitarbeitende ohne das Zielkonto
DO $$
DECLARE o uuid := '64000000-0000-4000-8000-000000000001';
BEGIN
  -- 1 aktiv (…02), Grenze 1 → …03 darf nicht dazu
  BEGIN
    PERFORM public.mitarbeiter_reaktivieren(o, '64000000-0000-4000-8000-000000000003', 1);
    RAISE EXCEPTION 'FAIL: Grenze ueberschritten';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'MITARBEITER_LIMIT' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  IF (SELECT is_active FROM public.profiles WHERE id = '64000000-0000-4000-8000-000000000003') IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL: trotz Fehler aktiviert'; END IF;
  -- Grenze 2 → erlaubt, danach ist die Grenze voll
  PERFORM public.mitarbeiter_reaktivieren(o, '64000000-0000-4000-8000-000000000003', 2);
  IF (SELECT is_active FROM public.profiles WHERE id = '64000000-0000-4000-8000-000000000003') IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL: nicht aktiviert'; END IF;
  BEGIN
    PERFORM public.mitarbeiter_reaktivieren(o, '64000000-0000-4000-8000-000000000004', 2);
    RAISE EXCEPTION 'FAIL: dritte Person trotz Grenze 2';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'MITARBEITER_LIMIT' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  -- ohne Grenze (NULL) erlaubt
  PERFORM public.mitarbeiter_reaktivieren(o, '64000000-0000-4000-8000-000000000004', NULL);
  RAISE NOTICE 'PASS: Mitarbeitergrenze bei Reaktivierung';
END $$;

-- 3. Reaktivieren: nur eigene, gesperrte Employee-Konten
DO $$
BEGIN
  BEGIN  -- bereits aktiv
    PERFORM public.mitarbeiter_reaktivieren('64000000-0000-4000-8000-000000000001', '64000000-0000-4000-8000-000000000002', NULL);
    RAISE EXCEPTION 'FAIL: aktives Konto reaktiviert';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'MITARBEITER_NICHT_REAKTIVIERBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  UPDATE public.profiles SET is_active = false WHERE id = '64000000-0000-4000-8000-000000000004';
  BEGIN  -- fremder Inhaber
    PERFORM public.mitarbeiter_reaktivieren('64000000-0000-4000-8000-000000000009', '64000000-0000-4000-8000-000000000004', NULL);
    RAISE EXCEPTION 'FAIL: fremdes Konto reaktiviert';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'MITARBEITER_NICHT_REAKTIVIERBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  BEGIN  -- Inhaberkonto selbst
    PERFORM public.mitarbeiter_reaktivieren('64000000-0000-4000-8000-000000000001', '64000000-0000-4000-8000-000000000001', NULL);
    RAISE EXCEPTION 'FAIL: Inhaber ueber RPC veraendert';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'MITARBEITER_NICHT_REAKTIVIERBAR' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  RAISE NOTICE 'PASS: nur eigene, gesperrte Mitarbeiterkonten';
END $$;

-- 4. Standort mit Daten: Client darf nicht loeschen (unabhaengig von Schaltern/Markern)
INSERT INTO public.businesses(id, owner_id, business_name) VALUES
  ('64b00000-0000-4000-8000-000000000001', '64000000-0000-4000-8000-000000000001', 'Mit Daten'),
  ('64b00000-0000-4000-8000-000000000002', '64000000-0000-4000-8000-000000000001', 'Leer');
INSERT INTO public.leads(owner_id, business_id, title) VALUES
  ('64000000-0000-4000-8000-000000000001', '64b00000-0000-4000-8000-000000000001', 'QA Patient 0164');

SELECT pg_temp.als('64000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN
    DELETE FROM public.businesses WHERE id = '64b00000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL: Standort mit Patientendaten geloescht';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'STANDORT_HAT_DATEN' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  RAISE NOTICE 'PASS: Client kann Standort mit Daten nicht loeschen';
END $$;
-- leerer Standort bleibt loeschbar (Fehlanlage korrigieren)
DELETE FROM public.businesses WHERE id = '64b00000-0000-4000-8000-000000000002';
RESET ROLE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.businesses WHERE id = '64b00000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'FAIL: leerer Standort nicht geloescht (RLS-Delete-Policy?)'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.leads WHERE title = 'QA Patient 0164') THEN
    RAISE EXCEPTION 'FAIL: Patientendaten verloren'; END IF;
  RAISE NOTICE 'PASS: leerer Standort loeschbar, Daten erhalten';
END $$;

-- 5. Serverseitiger Weg (service_role/Eigentuemer) bleibt moeglich
DELETE FROM public.businesses WHERE id = '64b00000-0000-4000-8000-000000000001';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.businesses WHERE id = '64b00000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'FAIL: serverseitiges Loeschen blockiert'; END IF;
  RAISE NOTICE 'PASS: serverseitiger Weg unveraendert';
END $$;

ROLLBACK;
