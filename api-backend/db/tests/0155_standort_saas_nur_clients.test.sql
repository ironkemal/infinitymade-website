-- Nachweis fuer 0154_standort_grenze_saas.sql + 0155_standort_saas_nur_clients.sql.
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users(id) VALUES ('53000000-0000-4000-8000-000000000001'), ('53000000-0000-4000-8000-000000000002');
INSERT INTO public.profiles(id, role, owner_id, is_active, plan, plan_status) VALUES
  ('53000000-0000-4000-8000-000000000001', 'owner', NULL, true, 'professional', 'active'),
  ('53000000-0000-4000-8000-000000000002', 'owner', NULL, true, 'enterprise', 'active')
ON CONFLICT (id) DO UPDATE SET role = 'owner', plan = EXCLUDED.plan, plan_status = EXCLUDED.plan_status;

CREATE FUNCTION pg_temp.als(id uuid) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', id::text, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.als(uuid) TO authenticated, anon;

-- 1. Struktur: RLS an, keine Policy, Rechte nur service_role, Funktion nicht aufrufbar
DO $$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.praxura_betrieb'::regclass) THEN
    RAISE EXCEPTION 'FAIL: RLS nicht aktiv'; END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'praxura_betrieb') THEN
    RAISE EXCEPTION 'FAIL: unerwartete Policy'; END IF;
  IF has_table_privilege('anon', 'public.praxura_betrieb', 'SELECT')
     OR has_table_privilege('authenticated', 'public.praxura_betrieb', 'SELECT')
     OR has_table_privilege('authenticated', 'public.praxura_betrieb', 'INSERT') THEN
    RAISE EXCEPTION 'FAIL: anon/authenticated haben Rechte'; END IF;
  IF has_function_privilege('authenticated', 'public.businesses_standort_saas()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.businesses_standort_saas()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: Funktion fuer anon/authenticated aufrufbar'; END IF;
  RAISE NOTICE 'PASS: Struktur und Rechte';
END $$;

-- 2. Ohne Marker (Box): auch ein Client wird nicht gesperrt
SELECT pg_temp.als('53000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
INSERT INTO public.businesses(owner_id, business_name) VALUES ('53000000-0000-4000-8000-000000000001', 'A1');
INSERT INTO public.businesses(owner_id, business_name) VALUES ('53000000-0000-4000-8000-000000000001', 'A2');
RESET ROLE;
DO $$ BEGIN RAISE NOTICE 'PASS: ohne Marker keine Grenze (Box)'; END $$;

-- 3. Mit Marker: Client: erster frei, zweiter ohne Enterprise gesperrt
DELETE FROM public.businesses WHERE owner_id = '53000000-0000-4000-8000-000000000001';
INSERT INTO public.praxura_betrieb(betrieb) VALUES ('saas');
SELECT pg_temp.als('53000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
INSERT INTO public.businesses(owner_id, business_name) VALUES ('53000000-0000-4000-8000-000000000001', 'B1');
DO $$
BEGIN
  BEGIN
    INSERT INTO public.businesses(owner_id, business_name) VALUES ('53000000-0000-4000-8000-000000000001', 'B2');
    RAISE EXCEPTION 'FAIL: zweiter Standort ohne Enterprise erlaubt';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'STANDORT_PLAN' THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  RAISE NOTICE 'PASS: Client: erster frei, zweiter gesperrt (STANDORT_PLAN)';
END $$;
RESET ROLE;

-- 4. Serverseitiger Weg (Eigentuemer-/service_role-Verbindung) wird nicht vom Plan gesperrt
INSERT INTO public.businesses(owner_id, business_name) VALUES ('53000000-0000-4000-8000-000000000001', 'S2');
DELETE FROM public.businesses WHERE business_name = 'S2';
DO $$ BEGIN RAISE NOTICE 'PASS: serverseitiger Weg nicht vom Plan gesperrt'; END $$;

-- 5. Betreiber-Ausnahme gibt dem Client den Standort frei
INSERT INTO public.praxis_ueberschreibung(owner_id, mehrere_standorte, gesetzt_von) VALUES ('53000000-0000-4000-8000-000000000001', true, 'test');
SELECT pg_temp.als('53000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
INSERT INTO public.businesses(owner_id, business_name) VALUES ('53000000-0000-4000-8000-000000000001', 'B2');
RESET ROLE;
DO $$ BEGIN RAISE NOTICE 'PASS: Ausnahme gibt Standort frei'; END $$;

-- 6. Enterprise active: Client darf mehrere; canceled gesperrt
SELECT pg_temp.als('53000000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
INSERT INTO public.businesses(owner_id, business_name) VALUES ('53000000-0000-4000-8000-000000000002', 'E1');
INSERT INTO public.businesses(owner_id, business_name) VALUES ('53000000-0000-4000-8000-000000000002', 'E2');
RESET ROLE;
UPDATE public.profiles SET plan_status = 'canceled' WHERE id = '53000000-0000-4000-8000-000000000002';
SELECT pg_temp.als('53000000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN
    INSERT INTO public.businesses(owner_id, business_name) VALUES ('53000000-0000-4000-8000-000000000002', 'E3');
    RAISE EXCEPTION 'FAIL: Enterprise canceled darf nicht';
  EXCEPTION WHEN raise_exception THEN
    -- Seit 0170 greift bei gekündigten Praxen zuerst die Nur-Lesen-Sperre.
    IF SQLERRM NOT IN ('STANDORT_PLAN', 'PRAXIS_NUR_LESEN') THEN RAISE EXCEPTION 'FAIL: falscher Fehler %', SQLERRM; END IF;
  END;
  RAISE NOTICE 'PASS: Enterprise active frei, canceled gesperrt';
END $$;
RESET ROLE;

ROLLBACK;
