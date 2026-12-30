-- Nachweis fuer 0199_mandantengrenze_schreibrechte.sql
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, ROLLBACK. Praxis A (Inhaber a, Mitarbeiterin a1), Praxis C (Inhaber c).
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users(id) VALUES ('20700000-0000-4000-8000-00000000000a'), ('20700000-0000-4000-8000-0000000000a1'), ('20700000-0000-4000-8000-00000000000c');
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('20700000-0000-4000-8000-00000000000a', 'owner', NULL, true), ('20700000-0000-4000-8000-00000000000c', 'owner', NULL, true)
ON CONFLICT (id) DO UPDATE SET role = 'owner', owner_id = NULL;
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('20700000-0000-4000-8000-0000000000a1', 'employee', '20700000-0000-4000-8000-00000000000a', true)
ON CONFLICT (id) DO UPDATE SET role = 'employee', owner_id = EXCLUDED.owner_id;
CREATE TEMP TABLE erg(fall text PRIMARY KEY, ist text);
GRANT ALL ON erg TO authenticated;
CREATE FUNCTION pg_temp.als(id uuid) RETURNS void LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', COALESCE(id::text, ''), true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.als(uuid) TO authenticated;
CREATE FUNCTION pg_temp.versuch(p_fall text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  EXECUTE p_sql; GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO erg VALUES (p_fall, CASE WHEN n = 1 THEN 'durch' ELSE 'keine Zeile' END);
EXCEPTION WHEN insufficient_privilege THEN INSERT INTO erg VALUES (p_fall, 'abgewiesen');
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.versuch(text, text) TO authenticated;
CREATE FUNCTION pg_temp.leistung(p_nr text, p_owner text, p_user text) RETURNS text LANGUAGE sql AS $$
  SELECT format('INSERT INTO public.services(id, owner_id, user_id, title, duration_minutes, price) VALUES (%L, %s, %s, %L, 20, %L)',
    '20710000-0000-4000-8000-0000000000' || p_nr, COALESCE(quote_literal('20700000-0000-4000-8000-0000000000' || p_owner), 'NULL'),
    COALESCE(quote_literal('20700000-0000-4000-8000-0000000000' || p_user), 'NULL'), 'T0199', '0') $$;
GRANT EXECUTE ON FUNCTION pg_temp.leistung(text, text, text) TO authenticated;

INSERT INTO public.attendance(id, employee_id, owner_id, date, check_in_at) VALUES
  ('20720000-0000-4000-8000-000000000001', '20700000-0000-4000-8000-0000000000a1', '20700000-0000-4000-8000-00000000000a', '2026-12-10', '2026-12-10 08:00Z');
INSERT INTO public.bookings(id, owner_id, user_id, customer_name, start_time, end_time) VALUES
  ('20740000-0000-4000-8000-000000000001', '20700000-0000-4000-8000-00000000000a', '20700000-0000-4000-8000-0000000000a1', 'T0199', '2026-12-10 09:00Z', '2026-12-10 09:30Z'),
  ('20740000-0000-4000-8000-000000000002', '20700000-0000-4000-8000-00000000000a', '20700000-0000-4000-8000-00000000000a', 'T0199', '2026-12-10 09:00Z', '2026-12-10 09:30Z');
INSERT INTO public.fahrten(id, owner_id, user_id, booking_id) VALUES
  ('20730000-0000-4000-8000-000000000001', '20700000-0000-4000-8000-00000000000a', '20700000-0000-4000-8000-0000000000a1', '20740000-0000-4000-8000-000000000001'),
  ('20730000-0000-4000-8000-000000000002', '20700000-0000-4000-8000-00000000000a', '20700000-0000-4000-8000-00000000000a', '20740000-0000-4000-8000-000000000002');

-- Inhaber A
SELECT pg_temp.als('20700000-0000-4000-8000-00000000000a');
SET LOCAL ROLE authenticated;
SELECT pg_temp.versuch('stempel_umhaengen', $q$UPDATE public.attendance SET employee_id = '20700000-0000-4000-8000-00000000000c' WHERE id = '20720000-0000-4000-8000-000000000001'$q$);
INSERT INTO erg SELECT 'stempel_lesen', count(*)::text FROM public.attendance WHERE id = '20720000-0000-4000-8000-000000000001';
SELECT pg_temp.versuch('leistung_eigen', pg_temp.leistung('01', '0a', '0a'));
SELECT pg_temp.versuch('leistung_ohne_user', pg_temp.leistung('02', '0a', NULL));
SELECT pg_temp.versuch('leistung_ohne_owner', pg_temp.leistung('03', NULL, '0a'));
SELECT pg_temp.versuch('leistung_bei_c', pg_temp.leistung('04', '0c', '0a'));
SELECT pg_temp.versuch('leistung_mit_c_person', pg_temp.leistung('05', '0a', '0c'));
SELECT pg_temp.versuch('leistung_aendern', $q$UPDATE public.services SET title = 'T0199 neu' WHERE id = '20710000-0000-4000-8000-000000000001'$q$);
SELECT pg_temp.versuch('leistung_zu_c', $q$UPDATE public.services SET owner_id = '20700000-0000-4000-8000-00000000000c' WHERE id = '20710000-0000-4000-8000-000000000001'$q$);
SELECT pg_temp.versuch('fahrt_team_aendern', $q$UPDATE public.fahrten SET notes = 'x' WHERE id = '20730000-0000-4000-8000-000000000001'$q$);
SELECT pg_temp.versuch('fahrt_zu_c', $q$UPDATE public.fahrten SET owner_id = '20700000-0000-4000-8000-00000000000c' WHERE id = '20730000-0000-4000-8000-000000000002'$q$);
SELECT pg_temp.versuch('fahrt_an_c_person', $q$UPDATE public.fahrten SET user_id = '20700000-0000-4000-8000-00000000000c' WHERE id = '20730000-0000-4000-8000-000000000002'$q$);
RESET ROLE;
-- Mitarbeiterin A1
SELECT pg_temp.als('20700000-0000-4000-8000-0000000000a1');
SET LOCAL ROLE authenticated;
SELECT pg_temp.versuch('a1_leistung_neu', pg_temp.leistung('06', '0a', 'a1'));
SELECT pg_temp.versuch('a1_leistung_aendern', $q$UPDATE public.services SET title = 'T0199 a1' WHERE id = '20710000-0000-4000-8000-000000000001'$q$);
SELECT pg_temp.versuch('a1_fahrt_eigen', $q$UPDATE public.fahrten SET notes = 'y' WHERE id = '20730000-0000-4000-8000-000000000001'$q$);
SELECT pg_temp.versuch('a1_fahrt_zu_c', $q$UPDATE public.fahrten SET owner_id = '20700000-0000-4000-8000-00000000000c' WHERE id = '20730000-0000-4000-8000-000000000001'$q$);
RESET ROLE;
-- Gegenprobe: alte Regel zurueck, das Loch ist wieder da
ALTER POLICY "Kullanıcılar kendi hizmetlerini ekleyebilir" ON public.services WITH CHECK ((auth.uid() = user_id) OR (auth.uid() = owner_id));
SELECT pg_temp.als('20700000-0000-4000-8000-00000000000a');
SET LOCAL ROLE authenticated;
SELECT pg_temp.versuch('gegenprobe_leistung_bei_c', pg_temp.leistung('07', '0c', '0a'));
RESET ROLE;

DO $$
DECLARE
  soll jsonb := '{"stempel_umhaengen":"keine Zeile","stempel_lesen":"1","leistung_eigen":"durch","leistung_ohne_user":"durch",
    "leistung_ohne_owner":"durch","leistung_bei_c":"abgewiesen","leistung_mit_c_person":"abgewiesen","leistung_aendern":"durch",
    "leistung_zu_c":"abgewiesen","fahrt_team_aendern":"durch","fahrt_zu_c":"abgewiesen","fahrt_an_c_person":"abgewiesen",
    "a1_leistung_neu":"durch","a1_leistung_aendern":"durch","a1_fahrt_eigen":"durch","a1_fahrt_zu_c":"abgewiesen",
    "gegenprobe_leistung_bei_c":"durch"}';
  k text; ist text;
BEGIN
  FOR k IN SELECT jsonb_object_keys(soll) LOOP
    SELECT e.ist INTO ist FROM erg e WHERE e.fall = k;
    IF ist IS DISTINCT FROM soll->>k THEN RAISE EXCEPTION 'FAIL: % = %, erwartet %', k, coalesce(ist, '<fehlt>'), soll->>k; END IF;
    RAISE NOTICE 'PASS: % = %', k, ist;
  END LOOP;
END $$;
ROLLBACK;
