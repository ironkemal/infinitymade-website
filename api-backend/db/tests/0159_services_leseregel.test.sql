-- Nachweis fuer 0159_services_leseregel.sql (S-78).
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
--
-- Praxis A: nimmt Termine an; Mitarbeiter A1; eine Leistung gehoert dem Mitarbeiterkonto (Live-Fall).
-- Praxis B: accepts_bookings = false; Mitarbeiter B1.
-- Praxis C: nimmt Termine an (fremde Praxis fuer A).
-- Konto X: Onboarding, Praxis noch nicht buchbar (accepts_bookings = false).
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users(id) VALUES
  ('59000000-0000-4000-8000-00000000000a'), ('59000000-0000-4000-8000-0000000000a1'),
  ('59000000-0000-4000-8000-00000000000b'), ('59000000-0000-4000-8000-0000000000b1'),
  ('59000000-0000-4000-8000-00000000000c'), ('59000000-0000-4000-8000-0000000000ff');
INSERT INTO public.profiles(id, role, owner_id, is_active, accepts_bookings) VALUES
  ('59000000-0000-4000-8000-00000000000a', 'owner', NULL, true, true),
  ('59000000-0000-4000-8000-00000000000b', 'owner', NULL, true, false),
  ('59000000-0000-4000-8000-00000000000c', 'owner', NULL, true, true)
ON CONFLICT (id) DO UPDATE SET role = 'owner', owner_id = NULL, accepts_bookings = EXCLUDED.accepts_bookings;
INSERT INTO public.profiles(id, role, owner_id, is_active, accepts_bookings) VALUES
  ('59000000-0000-4000-8000-0000000000a1', 'employee', '59000000-0000-4000-8000-00000000000a', true, true),
  ('59000000-0000-4000-8000-0000000000b1', 'employee', '59000000-0000-4000-8000-00000000000b', true, true)
ON CONFLICT (id) DO UPDATE SET role = 'employee', owner_id = EXCLUDED.owner_id;
-- Konto X: frisch im Onboarding (der auth.users-Trigger legt das Profil an), noch nicht buchbar.
UPDATE public.profiles SET accepts_bookings = false WHERE id = '59000000-0000-4000-8000-0000000000ff';

INSERT INTO public.services(id, owner_id, user_id, title, price, is_internal) VALUES
  ('59100000-0000-4000-8000-000000000001', '59000000-0000-4000-8000-00000000000a', '59000000-0000-4000-8000-00000000000a', 'A oeffentlich', '10', false),
  ('59100000-0000-4000-8000-000000000002', '59000000-0000-4000-8000-00000000000a', '59000000-0000-4000-8000-00000000000a', 'A intern', NULL, true),
  ('59100000-0000-4000-8000-000000000003', '59000000-0000-4000-8000-0000000000a1', '59000000-0000-4000-8000-0000000000a1', 'A Mitarbeiterzeile', '12', false),
  ('59100000-0000-4000-8000-000000000004', NULL, '59000000-0000-4000-8000-00000000000a', 'A Altbestand ohne owner_id', '9', NULL),
  ('59100000-0000-4000-8000-000000000005', '59000000-0000-4000-8000-00000000000b', '59000000-0000-4000-8000-00000000000b', 'B nicht buchbar', '20', false),
  ('59100000-0000-4000-8000-000000000006', '59000000-0000-4000-8000-00000000000c', '59000000-0000-4000-8000-00000000000c', 'C oeffentlich', '30', false),
  ('59100000-0000-4000-8000-000000000007', '59000000-0000-4000-8000-00000000000c', '59000000-0000-4000-8000-00000000000c', 'C intern', NULL, true);
INSERT INTO public.employee_services(employee_id, service_id) VALUES
  ('59000000-0000-4000-8000-0000000000a1', '59100000-0000-4000-8000-000000000001'),
  ('59000000-0000-4000-8000-0000000000a1', '59100000-0000-4000-8000-000000000002'),
  ('59000000-0000-4000-8000-0000000000b1', '59100000-0000-4000-8000-000000000005');

CREATE FUNCTION pg_temp.als(id uuid) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', COALESCE(id::text, ''), true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.als(uuid) TO authenticated, anon;

-- Sichtbare Test-Leistungen als sortierte Kennziffern (letzte Stelle der id), z. B. '1,3,4,6'.
CREATE FUNCTION pg_temp.sicht() RETURNS text LANGUAGE sql AS
  $$ SELECT COALESCE(string_agg(right(id::text, 1), ',' ORDER BY id), '')
       FROM public.services WHERE id::text LIKE '59100000-%' $$;
GRANT EXECUTE ON FUNCTION pg_temp.sicht() TO authenticated, anon;
CREATE TEMP TABLE erg(fall text PRIMARY KEY, ist text);
GRANT ALL ON erg TO authenticated, anon;

-- 1. Struktur: alte Policy weg, zwei neue SELECT-Policies, Funktionsrechte
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'services' AND policyname = 'Public read services') THEN
    RAISE EXCEPTION 'FAIL: "Public read services" existiert noch'; END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'services' AND cmd = 'SELECT') <> 2 THEN
    RAISE EXCEPTION 'FAIL: erwartet genau 2 SELECT-Policies'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'services' AND policyname = 'services_mandant_lesen' AND roles = '{authenticated}') THEN
    RAISE EXCEPTION 'FAIL: services_mandant_lesen fehlt/falsche Rolle'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'services' AND policyname = 'services_oeffentlich_lesen' AND roles @> '{anon,authenticated}') THEN
    RAISE EXCEPTION 'FAIL: services_oeffentlich_lesen fehlt/falsche Rollen'; END IF;
  IF NOT has_function_privilege('anon', 'public.services_oeffentlich_buchbar(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.services_oeffentlich_buchbar(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: services_oeffentlich_buchbar nicht fuer anon/authenticated'; END IF;
  IF has_function_privilege('anon', 'public.services_konto_mandant(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.services_konto_mandant(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: services_konto_mandant Rechte falsch'; END IF;
  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.services_oeffentlich_buchbar(uuid)'::regprocedure)
     OR NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.services_konto_mandant(uuid)'::regprocedure) THEN
    RAISE EXCEPTION 'FAIL: Helfer nicht SECURITY DEFINER'; END IF;
  RAISE NOTICE 'PASS: Struktur und Rechte';
END $$;

-- 2. Sichten je Rolle sammeln (Schreiben in erg als jeweilige Rolle)
SELECT pg_temp.als(NULL);
SET LOCAL ROLE anon;
INSERT INTO erg VALUES ('anon', pg_temp.sicht());
INSERT INTO erg SELECT 'anon_embed_a1', COALESCE(string_agg(right(s.id::text, 1), ',' ORDER BY s.id), '')
  FROM public.employee_services es JOIN public.services s ON s.id = es.service_id
  WHERE es.employee_id = '59000000-0000-4000-8000-0000000000a1';
INSERT INTO erg SELECT 'anon_embed_b1', COALESCE(string_agg(right(s.id::text, 1), ',' ORDER BY s.id), '')
  FROM public.employee_services es JOIN public.services s ON s.id = es.service_id
  WHERE es.employee_id = '59000000-0000-4000-8000-0000000000b1';
RESET ROLE;

SELECT pg_temp.als('59000000-0000-4000-8000-00000000000a');
SET LOCAL ROLE authenticated;
INSERT INTO erg VALUES ('inhaber_a', pg_temp.sicht());
RESET ROLE;

SELECT pg_temp.als('59000000-0000-4000-8000-0000000000a1');
SET LOCAL ROLE authenticated;
INSERT INTO erg VALUES ('mitarbeiter_a1', pg_temp.sicht());
RESET ROLE;

SELECT pg_temp.als('59000000-0000-4000-8000-00000000000b');
SET LOCAL ROLE authenticated;
INSERT INTO erg VALUES ('inhaber_b', pg_temp.sicht());
RESET ROLE;

SELECT pg_temp.als('59000000-0000-4000-8000-0000000000b1');
SET LOCAL ROLE authenticated;
INSERT INTO erg VALUES ('mitarbeiter_b1', pg_temp.sicht());
RESET ROLE;

-- Onboarding: neues Konto legt an und liest per RETURNING zurueck (insert ... select, onboarding.js)
SELECT pg_temp.als('59000000-0000-4000-8000-0000000000ff');
SET LOCAL ROLE authenticated;
WITH neu AS (
  INSERT INTO public.services(id, owner_id, user_id, title)
  VALUES ('59100000-0000-4000-8000-000000000008', '59000000-0000-4000-8000-0000000000ff', '59000000-0000-4000-8000-0000000000ff', 'X Onboarding')
  RETURNING id)
INSERT INTO erg SELECT 'onboarding_returning', count(*)::text FROM neu;
INSERT INTO erg VALUES ('onboarding_sicht', pg_temp.sicht());
RESET ROLE;

-- 3. Erwartungen
--  1 A oeffentlich · 2 A intern · 3 A Mitarbeiterzeile · 4 A Altbestand (is_internal NULL)
--  5 B nicht buchbar · 6 C oeffentlich · 7 C intern · 8 X Onboarding (X nicht buchbar)
DO $$
DECLARE
  r record;
  soll jsonb := '{
    "anon": "1,3,4,6",
    "anon_embed_a1": "1",
    "anon_embed_b1": "",
    "inhaber_a": "1,2,3,4,6",
    "mitarbeiter_a1": "1,2,3,4,6",
    "inhaber_b": "1,3,4,5,6",
    "mitarbeiter_b1": "1,3,4,5,6",
    "onboarding_returning": "1",
    "onboarding_sicht": "1,3,4,6,8"
  }';
  fehler int := 0;
BEGIN
  FOR r IN SELECT k AS fall, soll ->> k AS erwartet, (SELECT ist FROM erg WHERE erg.fall = k) AS ist
           FROM jsonb_object_keys(soll) AS k ORDER BY k LOOP
    IF r.ist IS DISTINCT FROM r.erwartet THEN
      RAISE WARNING 'FAIL: % ist=% soll=%', r.fall, r.ist, r.erwartet; fehler := fehler + 1;
    ELSE
      RAISE NOTICE 'PASS: % = %', r.fall, r.ist;
    END IF;
  END LOOP;
  IF fehler > 0 THEN RAISE EXCEPTION 'FAIL: % Sichtfaelle falsch', fehler; END IF;
END $$;

-- 4. Helfer: Mitarbeiterkonto erbt den Schalter der Praxis; Konto ohne Profil -> false/NULL
DO $$
BEGIN
  IF NOT public.services_oeffentlich_buchbar('59000000-0000-4000-8000-0000000000a1') THEN
    RAISE EXCEPTION 'FAIL: Mitarbeiter A1 sollte buchbar erben'; END IF;
  IF public.services_oeffentlich_buchbar('59000000-0000-4000-8000-0000000000b1') THEN
    RAISE EXCEPTION 'FAIL: Mitarbeiter B1 sollte nicht buchbar sein (Praxis B aus)'; END IF;
  IF public.services_oeffentlich_buchbar('59000000-0000-4000-8000-0000000000ee') THEN
    RAISE EXCEPTION 'FAIL: Konto ohne Profil ist nicht buchbar'; END IF;
  IF public.services_konto_mandant('59000000-0000-4000-8000-0000000000a1') <> '59000000-0000-4000-8000-00000000000a' THEN
    RAISE EXCEPTION 'FAIL: Mandant von A1'; END IF;
  IF public.services_konto_mandant('59000000-0000-4000-8000-0000000000ee') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: Konto ohne Profil hat keinen Mandanten'; END IF;
  RAISE NOTICE 'PASS: Helfer';
END $$;

ROLLBACK;
