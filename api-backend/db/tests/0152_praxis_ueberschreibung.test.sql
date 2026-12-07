-- Nachweis für api-backend/db/migrations/0152_praxis_ueberschreibung.sql (Betreiber-Ausnahme je Praxis).
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurückgerollt.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users(id) VALUES ('51000000-0000-4000-8000-000000000001');
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES ('51000000-0000-4000-8000-000000000001', 'owner', NULL, true)
ON CONFLICT (id) DO UPDATE SET role = 'owner';

-- 1. Struktur: RLS an, keine Policy, Rechte nur für service_role
DO $$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.praxis_ueberschreibung'::regclass) THEN
    RAISE EXCEPTION 'FAIL: RLS nicht aktiv'; END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'praxis_ueberschreibung') THEN
    RAISE EXCEPTION 'FAIL: unerwartete Policy'; END IF;
  IF has_table_privilege('anon', 'public.praxis_ueberschreibung', 'SELECT')
     OR has_table_privilege('authenticated', 'public.praxis_ueberschreibung', 'SELECT')
     OR has_table_privilege('authenticated', 'public.praxis_ueberschreibung', 'INSERT')
     OR has_table_privilege('authenticated', 'public.praxis_ueberschreibung', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.praxis_ueberschreibung', 'DELETE') THEN
    RAISE EXCEPTION 'FAIL: anon/authenticated haben Rechte'; END IF;
  IF NOT has_table_privilege('service_role', 'public.praxis_ueberschreibung', 'INSERT') THEN
    RAISE EXCEPTION 'FAIL: service_role ohne Recht'; END IF;
  RAISE NOTICE 'PASS: RLS an, keine Policy, nur service_role';
END $$;

-- 2. service_role schreibt und liest
SET LOCAL ROLE service_role;
INSERT INTO public.praxis_ueberschreibung(owner_id, max_mitarbeiter, mehrere_standorte, notiz)
VALUES ('51000000-0000-4000-8000-000000000001', 5, true, 'Test');
DO $$
BEGIN
  IF (SELECT max_mitarbeiter FROM public.praxis_ueberschreibung) IS DISTINCT FROM 5 THEN RAISE EXCEPTION 'FAIL: service_role liest falsch'; END IF;
  RAISE NOTICE 'PASS: service_role schreibt und liest';
END $$;
RESET ROLE;

-- 3. authenticated und anon werden abgewiesen (42501)
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['authenticated', 'anon'] LOOP
    EXECUTE format('SET LOCAL ROLE %I', r);
    BEGIN
      PERFORM 1 FROM public.praxis_ueberschreibung;
      RAISE EXCEPTION 'FAIL: % darf lesen', r;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'PASS: % abgewiesen (42501)', r;
    END;
    RESET ROLE;
  END LOOP;
END $$;

-- 4. Prüfregeln: negative Grenze, Obergrenze, zu lange Notiz, zweite Zeile je Praxis
DO $$
DECLARE o uuid := '51000000-0000-4000-8000-000000000001';
BEGIN
  BEGIN UPDATE public.praxis_ueberschreibung SET max_mitarbeiter = -1; RAISE EXCEPTION 'FAIL: -1 erlaubt';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS: negative Grenze abgewiesen'; END;
  BEGIN UPDATE public.praxis_ueberschreibung SET max_mitarbeiter = 1001; RAISE EXCEPTION 'FAIL: 1001 erlaubt';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS: Obergrenze 1000'; END;
  BEGIN UPDATE public.praxis_ueberschreibung SET notiz = repeat('x', 301); RAISE EXCEPTION 'FAIL: lange Notiz erlaubt';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS: Notiz max. 300'; END;
  BEGIN INSERT INTO public.praxis_ueberschreibung(owner_id) VALUES (o); RAISE EXCEPTION 'FAIL: zweite Zeile';
  EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'PASS: eine Zeile je Praxis'; END;
  BEGIN INSERT INTO public.praxis_ueberschreibung(owner_id) VALUES ('51000000-0000-4000-8000-0000000000ff'); RAISE EXCEPTION 'FAIL: fremde ID';
  EXCEPTION WHEN foreign_key_violation THEN RAISE NOTICE 'PASS: nur existierende Praxis'; END;
END $$;

ROLLBACK;
