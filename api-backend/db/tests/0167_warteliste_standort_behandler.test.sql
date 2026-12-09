-- Nachweis fuer 0167_warteliste_standort_behandler.sql.
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users(id) VALUES
  ('67000000-0000-4000-8000-000000000001'), ('67000000-0000-4000-8000-000000000002'),
  ('67000000-0000-4000-8000-000000000009');
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('67000000-0000-4000-8000-000000000001', 'owner', NULL, true),
  ('67000000-0000-4000-8000-000000000009', 'owner', NULL, true)
ON CONFLICT (id) DO UPDATE SET role = 'owner', owner_id = NULL, is_active = true;
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('67000000-0000-4000-8000-000000000002', 'employee', '67000000-0000-4000-8000-000000000001', true)
ON CONFLICT (id) DO UPDATE SET role = 'employee', owner_id = EXCLUDED.owner_id, is_active = true;
INSERT INTO public.businesses(id, owner_id, business_name) VALUES
  ('67000000-0000-4000-8000-0000000000b1', '67000000-0000-4000-8000-000000000001', 'Synthetisch A'),
  ('67000000-0000-4000-8000-0000000000b9', '67000000-0000-4000-8000-000000000009', 'Synthetisch B');
INSERT INTO public.leads(id, owner_id, title) VALUES
  ('67000000-0000-4000-8000-0000000000c1', '67000000-0000-4000-8000-000000000001', 'Synthetisch 1'),
  ('67000000-0000-4000-8000-0000000000c2', '67000000-0000-4000-8000-000000000001', 'Synthetisch 2'),
  ('67000000-0000-4000-8000-0000000000c9', '67000000-0000-4000-8000-000000000009', 'Synthetisch 9');
INSERT INTO public.prescriptions(id, owner_id, patient_id) VALUES
  ('67000000-0000-4000-8000-0000000000d1', '67000000-0000-4000-8000-000000000001', '67000000-0000-4000-8000-0000000000c1'),
  ('67000000-0000-4000-8000-0000000000d9', '67000000-0000-4000-8000-000000000009', '67000000-0000-4000-8000-0000000000c9');

-- 1. Spalten da, Triggerfunktion nicht fuer Clients aufrufbar, Trigger reagiert auf die neuen Spalten
DO $$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'warteliste'
        AND column_name IN ('business_id', 'behandler_id', 'dauer_min', 'gueltig_bis', 'prescription_id')) <> 5 THEN
    RAISE EXCEPTION 'FAIL: Spalten fehlen'; END IF;
  IF has_function_privilege('authenticated', 'public.warteliste_referenzen_pruefen()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.warteliste_referenzen_pruefen()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: Triggerfunktion fuer Clients aufrufbar'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_warteliste_owner_business') THEN
    RAISE EXCEPTION 'FAIL: Index fehlt'; END IF;
  RAISE NOTICE 'PASS: Schema und Rechte';
END $$;

-- 2. Eigene Verweise werden angenommen
DO $$
BEGIN
  INSERT INTO public.warteliste(id, owner_id, lead_id, business_id, behandler_id, prescription_id, dauer_min, gueltig_bis) VALUES
    ('67000000-0000-4000-8000-0000000000e1', '67000000-0000-4000-8000-000000000001', '67000000-0000-4000-8000-0000000000c1',
     '67000000-0000-4000-8000-0000000000b1', '67000000-0000-4000-8000-000000000002', '67000000-0000-4000-8000-0000000000d1', 40, DATE '2027-01-31');
  -- Inhaber:in selbst als Behandler:in
  UPDATE public.warteliste SET behandler_id = '67000000-0000-4000-8000-000000000001' WHERE id = '67000000-0000-4000-8000-0000000000e1';
  RAISE NOTICE 'PASS: eigene Verweise';
END $$;

-- 3. Fremde Verweise und ungueltige Dauer werden abgewiesen (23514)
DO $$
DECLARE
  o uuid := '67000000-0000-4000-8000-000000000001';
  fall record;
BEGIN
  FOR fall IN SELECT * FROM (VALUES
    ('business_id',     '67000000-0000-4000-8000-0000000000b9', 'fremder Standort'),
    ('behandler_id',    '67000000-0000-4000-8000-000000000009', 'fremde Behandler:in'),
    ('prescription_id', '67000000-0000-4000-8000-0000000000d9', 'fremde Verordnung')
  ) AS t(spalte, wert, name) LOOP
    BEGIN
      EXECUTE format('INSERT INTO public.warteliste(owner_id, %I) VALUES (%L, %L)', fall.spalte, o, fall.wert);
      RAISE EXCEPTION 'FAIL: % angenommen', fall.name;
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      EXECUTE format('UPDATE public.warteliste SET %I = %L WHERE id = %L', fall.spalte, fall.wert, '67000000-0000-4000-8000-0000000000e1');
      RAISE EXCEPTION 'FAIL: % per UPDATE angenommen', fall.name;
    EXCEPTION WHEN check_violation THEN NULL;
    END;
  END LOOP;
  -- Verordnung der eigenen Praxis, aber eines anderen Patienten
  BEGIN
    INSERT INTO public.warteliste(owner_id, lead_id, prescription_id)
      VALUES (o, '67000000-0000-4000-8000-0000000000c2', '67000000-0000-4000-8000-0000000000d1');
    RAISE EXCEPTION 'FAIL: Verordnung eines anderen Patienten angenommen';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.warteliste(owner_id, dauer_min) VALUES (o, 4);
    RAISE EXCEPTION 'FAIL: Dauer 4 angenommen';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'PASS: fremde Verweise und Dauer abgewiesen';
END $$;

-- 4. Statuswechsel ohne Verweisaenderung bleibt frei (Trigger nur auf Verweisspalten)
DO $$
BEGIN
  UPDATE public.warteliste SET status = 'matched' WHERE id = '67000000-0000-4000-8000-0000000000e1';
  IF (SELECT status FROM public.warteliste WHERE id = '67000000-0000-4000-8000-0000000000e1') <> 'matched' THEN
    RAISE EXCEPTION 'FAIL: Status nicht gesetzt'; END IF;
  RAISE NOTICE 'PASS: Status frei';
END $$;

ROLLBACK;
