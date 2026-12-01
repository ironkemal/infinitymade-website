-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles in einer Transaktion mit ROLLBACK. Aufrufe laufen als echte Rolle.
-- Prüft 0139 termine_je_patient (Befund A1): Zuordnung über lead_id, Alttermine über Telefon,
-- gemeinsame Nummer, abgesagt, Standort, Mandantengrenze (RLS), anon, Obergrenze, keine PII-Spalten.
\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA probe139;
GRANT USAGE ON SCHEMA probe139 TO PUBLIC;

CREATE FUNCTION probe139.ok(wert boolean, name text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF wert IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', name; END IF;
  RAISE NOTICE 'PASS: %', name;
END $$;

CREATE FUNCTION probe139.als(nutzer text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', CASE WHEN nutzer IS NULL THEN '' ELSE json_build_object('sub', nutzer, 'role', 'authenticated')::text END, true);
  PERFORM set_config('request.jwt.claim.sub', coalesce(nutzer, ''), true);
END $$;

-- Mandant A: Inhaber 01, Mitarbeiter 02, Standorte 21/22. Mandant B: Inhaber 05.
INSERT INTO auth.users(id) VALUES ('a1390000-0000-4000-8000-000000000001'), ('a1390000-0000-4000-8000-000000000002'), ('a1390000-0000-4000-8000-000000000005');
INSERT INTO public.profiles(id, is_active, role) VALUES
  ('a1390000-0000-4000-8000-000000000001', true, 'owner'), ('a1390000-0000-4000-8000-000000000002', true, 'owner'),
  ('a1390000-0000-4000-8000-000000000005', true, 'owner')
  ON CONFLICT (id) DO UPDATE SET is_active = EXCLUDED.is_active, role = EXCLUDED.role;
UPDATE public.profiles SET role = 'employee', owner_id = 'a1390000-0000-4000-8000-000000000001' WHERE id = 'a1390000-0000-4000-8000-000000000002';
INSERT INTO public.businesses(id, owner_id, business_name) VALUES
  ('a1390000-0000-4000-8000-000000000021', 'a1390000-0000-4000-8000-000000000001', 'SYNTH A Nord'),
  ('a1390000-0000-4000-8000-000000000022', 'a1390000-0000-4000-8000-000000000001', 'SYNTH A Sued');

-- Patienten A: 11 und 12 teilen eine Nummer (Familie), 13 ohne Nummer. B: 15 mit derselben Nummer.
INSERT INTO public.leads(id, owner_id, title, phone) VALUES
  ('a1390000-0000-4000-8000-000000000011', 'a1390000-0000-4000-8000-000000000001', 'SYNTH A1', '0170 0000139'),
  ('a1390000-0000-4000-8000-000000000012', 'a1390000-0000-4000-8000-000000000001', 'SYNTH A2', '+49 170 0000139'),
  ('a1390000-0000-4000-8000-000000000013', 'a1390000-0000-4000-8000-000000000001', 'SYNTH A3', NULL),
  ('a1390000-0000-4000-8000-000000000015', 'a1390000-0000-4000-8000-000000000005', 'SYNTH B1', '0170 0000139');
SELECT probe139.ok(count(DISTINCT phone_normalized) = 1, 'Vorbedingung: gleiche normalisierte Nummer') FROM public.leads WHERE phone IS NOT NULL AND title LIKE 'SYNTH%';

-- Termine (als Superuser angelegt; Zeiten disjunkt)
INSERT INTO public.bookings(id, owner_id, user_id, business_id, lead_id, customer_name, customer_phone, start_time, end_time, status) VALUES
  ('a1390000-0000-4000-8000-0000000000b1', 'a1390000-0000-4000-8000-000000000001', 'a1390000-0000-4000-8000-000000000001', NULL, 'a1390000-0000-4000-8000-000000000011', 'SYNTH', '0170 0000139', '2030-01-07 08:00Z', '2030-01-07 08:30Z', 'confirmed'),
  -- Alttermin ohne lead_id: gehoert per Nummer zu 11 UND 12 (wie bisher)
  ('a1390000-0000-4000-8000-0000000000b2', 'a1390000-0000-4000-8000-000000000001', 'a1390000-0000-4000-8000-000000000001', NULL, NULL, 'SYNTH', '0170-0000139', '2030-01-07 09:00Z', '2030-01-07 09:30Z', 'completed'),
  -- Termin von 12 mit gemeinsamer Nummer: darf NICHT bei 11 erscheinen
  ('a1390000-0000-4000-8000-0000000000b3', 'a1390000-0000-4000-8000-000000000001', 'a1390000-0000-4000-8000-000000000001', NULL, 'a1390000-0000-4000-8000-000000000012', 'SYNTH', '0170 0000139', '2030-01-07 10:00Z', '2030-01-07 10:30Z', 'confirmed'),
  -- abgesagt: nie
  ('a1390000-0000-4000-8000-0000000000b4', 'a1390000-0000-4000-8000-000000000001', 'a1390000-0000-4000-8000-000000000001', NULL, 'a1390000-0000-4000-8000-000000000011', 'SYNTH', NULL, '2030-01-07 11:00Z', '2030-01-07 11:30Z', 'cancelled'),
  -- Standort Nord / Sued
  ('a1390000-0000-4000-8000-0000000000b5', 'a1390000-0000-4000-8000-000000000001', 'a1390000-0000-4000-8000-000000000001', 'a1390000-0000-4000-8000-000000000021', 'a1390000-0000-4000-8000-000000000013', 'SYNTH', NULL, '2030-01-07 12:00Z', '2030-01-07 12:30Z', 'pending'),
  ('a1390000-0000-4000-8000-0000000000b6', 'a1390000-0000-4000-8000-000000000001', 'a1390000-0000-4000-8000-000000000001', 'a1390000-0000-4000-8000-000000000022', 'a1390000-0000-4000-8000-000000000013', 'SYNTH', NULL, '2030-01-07 13:00Z', '2030-01-07 13:30Z', 'confirmed'),
  -- Mandant B: Alttermin mit derselben Nummer
  ('a1390000-0000-4000-8000-0000000000b9', 'a1390000-0000-4000-8000-000000000005', 'a1390000-0000-4000-8000-000000000005', NULL, NULL, 'SYNTH', '0170 0000139', '2030-01-07 08:00Z', '2030-01-07 08:30Z', 'confirmed');

-- ── Inhaber A ──
SELECT probe139.als('a1390000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
CREATE TEMP TABLE erg AS SELECT * FROM public.termine_je_patient('a1390000-0000-4000-8000-000000000001',
  ARRAY['a1390000-0000-4000-8000-000000000011','a1390000-0000-4000-8000-000000000012','a1390000-0000-4000-8000-000000000013','a1390000-0000-4000-8000-000000000015']::uuid[]);
SELECT probe139.ok((SELECT array_agg(booking_id::text ORDER BY start_time) FROM erg WHERE lead_id = 'a1390000-0000-4000-8000-000000000011')
  = ARRAY['a1390000-0000-4000-8000-0000000000b1','a1390000-0000-4000-8000-0000000000b2'], 'Patient 11: eigener Termin + Alttermin per Nummer, nicht der von 12, nicht abgesagt');
SELECT probe139.ok((SELECT array_agg(booking_id::text ORDER BY start_time) FROM erg WHERE lead_id = 'a1390000-0000-4000-8000-000000000012')
  = ARRAY['a1390000-0000-4000-8000-0000000000b2','a1390000-0000-4000-8000-0000000000b3'], 'Patient 12: Alttermin per Nummer + eigener Termin');
SELECT probe139.ok((SELECT bool_and(via_telefon = (booking_id = 'a1390000-0000-4000-8000-0000000000b2')) FROM erg), 'via_telefon nur beim Alttermin ohne lead_id');
SELECT probe139.ok((SELECT count(*) FROM erg WHERE lead_id = 'a1390000-0000-4000-8000-000000000013') = 2, 'Patient ohne Nummer: Termine ueber lead_id');
SELECT probe139.ok(NOT EXISTS (SELECT 1 FROM erg WHERE lead_id = 'a1390000-0000-4000-8000-000000000015' OR booking_id = 'a1390000-0000-4000-8000-0000000000b9'), 'Fremder Patient und fremder Termin mit gleicher Nummer erscheinen nicht');
SELECT probe139.ok((SELECT count(*) FROM public.termine_je_patient('a1390000-0000-4000-8000-000000000001',
  ARRAY['a1390000-0000-4000-8000-000000000013']::uuid[], 'a1390000-0000-4000-8000-000000000021')) = 1, 'Standortgrenze: nur Nord (und Termine ohne Standort)');
SELECT probe139.ok((SELECT count(*) FROM public.termine_je_patient('a1390000-0000-4000-8000-000000000001', ARRAY[]::uuid[])) = 0, 'Leere Liste: keine Zeilen');
SELECT probe139.ok((SELECT count(*) FROM public.termine_je_patient('a1390000-0000-4000-8000-000000000001', NULL)) = 0, 'NULL-Liste: keine Zeilen');
DO $$ BEGIN
  PERFORM public.termine_je_patient('a1390000-0000-4000-8000-000000000001', array_fill('a1390000-0000-4000-8000-000000000011'::uuid, ARRAY[1001]));
  RAISE EXCEPTION 'FAIL: 1001 IDs wurden angenommen';
EXCEPTION WHEN invalid_parameter_value THEN RAISE NOTICE 'PASS: Obergrenze 1000 IDs';
END $$;
SELECT probe139.ok((SELECT count(*) FROM public.termine_je_patient('a1390000-0000-4000-8000-000000000001', array_fill('a1390000-0000-4000-8000-000000000011'::uuid, ARRAY[1000]))) = 2, '1000 IDs sind erlaubt');
RESET ROLE;

-- ── Mitarbeiter A: sieht dasselbe wie heute per RLS ──
SELECT probe139.als('a1390000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
SELECT probe139.ok((SELECT count(*) FROM public.termine_je_patient('a1390000-0000-4000-8000-000000000001',
  ARRAY['a1390000-0000-4000-8000-000000000011']::uuid[])) = 2, 'Mitarbeiter: Termine des eigenen Mandanten');
RESET ROLE;

-- ── Inhaber B greift mit IDs und owner_id von A an: RLS liefert nichts ──
SELECT probe139.als('a1390000-0000-4000-8000-000000000005');
SET LOCAL ROLE authenticated;
SELECT probe139.ok((SELECT count(*) FROM public.termine_je_patient('a1390000-0000-4000-8000-000000000001',
  ARRAY['a1390000-0000-4000-8000-000000000011','a1390000-0000-4000-8000-000000000012','a1390000-0000-4000-8000-000000000013']::uuid[])) = 0, 'Fremder Mandant sieht keine Termine von A');
SELECT probe139.ok((SELECT count(*) FROM public.termine_je_patient('a1390000-0000-4000-8000-000000000005',
  ARRAY['a1390000-0000-4000-8000-000000000011']::uuid[])) = 0, 'Fremde Patienten-ID unter eigener owner_id: nichts');
RESET ROLE;

-- ── anon: keine Ausfuehrung ──
SELECT probe139.als(NULL);
SET LOCAL ROLE anon;
DO $$ BEGIN
  PERFORM public.termine_je_patient('a1390000-0000-4000-8000-000000000001', ARRAY['a1390000-0000-4000-8000-000000000011']::uuid[]);
  RAISE EXCEPTION 'FAIL: anon durfte ausfuehren';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS: anon darf nicht ausfuehren';
END $$;
RESET ROLE;

-- ── Struktur: INVOKER, leerer search_path, keine PII-Spalten, Rechte ──
SELECT probe139.ok(NOT p.prosecdef AND p.proconfig @> ARRAY['search_path=""'], 'SECURITY INVOKER und search_path leer')
  FROM pg_proc p WHERE p.oid = 'public.termine_je_patient(uuid, uuid[], uuid)'::regprocedure;
-- Genau diese Ausgabespalten, keine weitere (via_telefon ist nur ein Ja/Nein-Merkmal, keine Nummer)
SELECT probe139.ok((SELECT array_agg(n ORDER BY i) FROM unnest(p.proargnames, p.proargmodes) WITH ORDINALITY AS a(n, m, i) WHERE m = 't')
    = ARRAY['lead_id','booking_id','start_time','status','via_telefon'], 'Rueckgabe nur lead_id, booking_id, start_time, status, via_telefon')
  FROM pg_proc p WHERE p.oid = 'public.termine_je_patient(uuid, uuid[], uuid)'::regprocedure;
SELECT probe139.ok(NOT has_function_privilege('public', 'public.termine_je_patient(uuid, uuid[], uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.termine_je_patient(uuid, uuid[], uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.termine_je_patient(uuid, uuid[], uuid)', 'EXECUTE'), 'EXECUTE nur fuer authenticated');

ROLLBACK;
