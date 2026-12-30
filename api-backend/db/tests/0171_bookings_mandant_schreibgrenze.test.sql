-- Nachweis fuer 0171_bookings_mandant_schreibgrenze.sql (Ops #414).
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
--
-- Praxis A mit Mitarbeiterin A1; Praxis C (fremd); Konto X: angemeldet, gehoert zu keiner der beiden Praxen.
-- Gegenprobe am Ende: Mit der alten Policy kommt X wieder in den Kalender von C (zeigt, dass der Test das Loch sieht).
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users(id) VALUES
  ('71000000-0000-4000-8000-00000000000a'), ('71000000-0000-4000-8000-0000000000a1'),
  ('71000000-0000-4000-8000-00000000000c'), ('71000000-0000-4000-8000-0000000000ff');
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('71000000-0000-4000-8000-00000000000a', 'owner', NULL, true),
  ('71000000-0000-4000-8000-00000000000c', 'owner', NULL, true)
ON CONFLICT (id) DO UPDATE SET role = 'owner', owner_id = NULL;
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('71000000-0000-4000-8000-0000000000a1', 'employee', '71000000-0000-4000-8000-00000000000a', true)
ON CONFLICT (id) DO UPDATE SET role = 'employee', owner_id = EXCLUDED.owner_id;

-- Bestand: ein Termin in A (getragen von A1), einer in C.
INSERT INTO public.bookings(id, owner_id, user_id, customer_name, start_time, end_time) VALUES
  ('71100000-0000-4000-8000-000000000001', '71000000-0000-4000-8000-00000000000a', '71000000-0000-4000-8000-0000000000a1',
   'T0171 A', '2026-12-10 09:00Z', '2026-12-10 09:30Z'),
  ('71100000-0000-4000-8000-000000000002', '71000000-0000-4000-8000-00000000000c', '71000000-0000-4000-8000-00000000000c',
   'T0171 C', '2026-12-10 09:00Z', '2026-12-10 09:30Z');

CREATE FUNCTION pg_temp.als(id uuid) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', COALESCE(id::text, ''), true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.als(uuid) TO authenticated;
-- Sichtbare Test-Termine als sortierte Kennziffern (letzte Stelle der id), z. B. '1,3'.
CREATE FUNCTION pg_temp.sicht() RETURNS text LANGUAGE sql AS
  $$ SELECT COALESCE(string_agg(right(id::text, 1), ',' ORDER BY id), '')
       FROM public.bookings WHERE id::text LIKE '71100000-%' $$;
GRANT EXECUTE ON FUNCTION pg_temp.sicht() TO authenticated;
-- X legt einen Termin mit fremder owner_id (C) an; Ergebnis 'durch' oder 'abgewiesen'.
CREATE FUNCTION pg_temp.x_bucht_bei_c(p_id uuid) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.bookings(id, owner_id, user_id, customer_name, start_time, end_time)
  VALUES (p_id, '71000000-0000-4000-8000-00000000000c', '71000000-0000-4000-8000-0000000000ff',
          'T0171 fremd', '2026-12-11 09:00Z', '2026-12-11 09:30Z');
  RETURN 'durch';
EXCEPTION WHEN insufficient_privilege THEN
  RETURN 'abgewiesen';
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.x_bucht_bei_c(uuid) TO authenticated;
CREATE TEMP TABLE erg(fall text PRIMARY KEY, ist text);
GRANT ALL ON erg TO authenticated;

-- 1. Struktur: Altpolicy weg, Mandanten-Policy bleibt
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bookings'
              AND policyname = 'Kullanıcılar kendi aldıkları randevuları görebilir') THEN
    RAISE EXCEPTION 'FAIL: Altpolicy existiert noch'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bookings'
                  AND policyname = 'bookings_owner_read' AND cmd = 'ALL') THEN
    RAISE EXCEPTION 'FAIL: bookings_owner_read fehlt'; END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bookings'
              AND permissive = 'PERMISSIVE' AND cmd IN ('ALL', 'INSERT', 'UPDATE')
              AND coalesce(with_check, qual) NOT LIKE '%owner_id%') THEN
    RAISE EXCEPTION 'FAIL: schreibende bookings-Policy ohne owner_id-Bezug'; END IF;
  RAISE NOTICE 'PASS: Struktur';
END $$;

-- 2. Konto X: fremder Kalender bleibt zu (anlegen und lesen)
SELECT pg_temp.als('71000000-0000-4000-8000-0000000000ff');
SET LOCAL ROLE authenticated;
INSERT INTO erg VALUES ('x_bucht_bei_c', pg_temp.x_bucht_bei_c('71100000-0000-4000-8000-000000000009'));
INSERT INTO erg VALUES ('x_sicht', pg_temp.sicht());
RESET ROLE;

-- 3. Mitarbeiterin A1: im eigenen Mandanten anlegen geht, Verschieben zu C nicht
SELECT pg_temp.als('71000000-0000-4000-8000-0000000000a1');
SET LOCAL ROLE authenticated;
INSERT INTO public.bookings(id, owner_id, user_id, customer_name, start_time, end_time)
VALUES ('71100000-0000-4000-8000-000000000003', '71000000-0000-4000-8000-00000000000a',
        '71000000-0000-4000-8000-0000000000a1', 'T0171 A1 neu', '2026-12-11 10:00Z', '2026-12-11 10:30Z');
INSERT INTO erg VALUES ('a1_sicht', pg_temp.sicht());
DO $$
BEGIN
  UPDATE public.bookings SET owner_id = '71000000-0000-4000-8000-00000000000c'
   WHERE id = '71100000-0000-4000-8000-000000000003';
  INSERT INTO erg VALUES ('a1_verschiebt_zu_c', CASE WHEN FOUND THEN 'durch' ELSE 'keine Zeile' END);
EXCEPTION WHEN insufficient_privilege THEN
  INSERT INTO erg VALUES ('a1_verschiebt_zu_c', 'abgewiesen');
END $$;
RESET ROLE;

-- 4. Inhaber:innen sehen ihren Mandanten unverändert
SELECT pg_temp.als('71000000-0000-4000-8000-00000000000a');
SET LOCAL ROLE authenticated;
INSERT INTO erg VALUES ('a_sicht', pg_temp.sicht());
UPDATE public.bookings SET customer_name = 'T0171 A geaendert' WHERE id = '71100000-0000-4000-8000-000000000003';
RESET ROLE;
SELECT pg_temp.als('71000000-0000-4000-8000-00000000000c');
SET LOCAL ROLE authenticated;
INSERT INTO erg VALUES ('c_sicht', pg_temp.sicht());
RESET ROLE;

-- 5. Gegenprobe: alte Policy zurück → X kommt wieder durch (Test erkennt das Loch)
-- Seit 0198 faengt zusaetzlich ein Trigger diesen Fall ab; fuer die Gegenprobe der Policy ausgeschaltet.
ALTER TABLE public.bookings DISABLE TRIGGER bookings_behandler_mandant;
CREATE POLICY "Kullanıcılar kendi aldıkları randevuları görebilir" ON public.bookings
  AS PERMISSIVE FOR ALL TO PUBLIC USING ((auth.uid() = user_id));
SELECT pg_temp.als('71000000-0000-4000-8000-0000000000ff');
SET LOCAL ROLE authenticated;
INSERT INTO erg VALUES ('gegenprobe_alt', pg_temp.x_bucht_bei_c('71100000-0000-4000-8000-000000000008'));
RESET ROLE;

-- 6. Auswertung
DO $$
DECLARE
  soll jsonb := '{"x_bucht_bei_c":"abgewiesen","x_sicht":"","a1_sicht":"1,3","a1_verschiebt_zu_c":"abgewiesen",
                  "a_sicht":"1,3","c_sicht":"2","gegenprobe_alt":"durch"}';
  k text;
  ist text;
BEGIN
  FOR k IN SELECT jsonb_object_keys(soll) LOOP
    SELECT e.ist INTO ist FROM erg e WHERE e.fall = k;
    IF ist IS DISTINCT FROM soll->>k THEN
      RAISE EXCEPTION 'FAIL: % = %, erwartet %', k, coalesce(ist, '<fehlt>'), soll->>k;
    END IF;
  END LOOP;
  IF (SELECT customer_name FROM public.bookings WHERE id = '71100000-0000-4000-8000-000000000003') <> 'T0171 A geaendert' THEN
    RAISE EXCEPTION 'FAIL: Inhaberin A konnte Termin von A1 nicht aendern'; END IF;
  RAISE NOTICE 'PASS: X abgewiesen (anlegen/lesen), A1 nur im Mandanten, Inhaber unveraendert, Gegenprobe erkennt Loch';
END $$;

ROLLBACK;
