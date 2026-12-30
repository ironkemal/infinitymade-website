-- Nachweis fuer 0198_termin_behandler_mandant.sql
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
-- Praxis A (Inhaber a, Mitarbeiterin a1), Praxis C (Inhaber c). Gegenprobe am Ende ohne Trigger.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users(id) VALUES
  ('20600000-0000-4000-8000-00000000000a'), ('20600000-0000-4000-8000-0000000000a1'),
  ('20600000-0000-4000-8000-00000000000c'), ('20600000-0000-4000-8000-0000000000ee');
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('20600000-0000-4000-8000-00000000000a', 'owner', NULL, true),
  ('20600000-0000-4000-8000-00000000000c', 'owner', NULL, true)
ON CONFLICT (id) DO UPDATE SET role = 'owner', owner_id = NULL;
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('20600000-0000-4000-8000-0000000000a1', 'employee', '20600000-0000-4000-8000-00000000000a', true)
ON CONFLICT (id) DO UPDATE SET role = 'employee', owner_id = EXCLUDED.owner_id;
DELETE FROM public.profiles WHERE id = '20600000-0000-4000-8000-0000000000ee';

CREATE TEMP TABLE erg(fall text PRIMARY KEY, ist text);
GRANT ALL ON erg TO authenticated;
CREATE FUNCTION pg_temp.als(id uuid) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', COALESCE(id::text, ''), true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.als(uuid) TO authenticated;
-- Fuehrt einen Befehl aus und merkt sich 'durch' oder SQLSTATE und Meldung.
CREATE FUNCTION pg_temp.versuch(p_fall text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  EXECUTE p_sql;
  GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO erg VALUES (p_fall, CASE WHEN n = 1 THEN 'durch' ELSE 'keine Zeile' END);
EXCEPTION WHEN insufficient_privilege OR exclusion_violation OR raise_exception THEN
  INSERT INTO erg VALUES (p_fall, SQLSTATE || CASE WHEN SQLERRM LIKE 'BEHANDLER_FREMDE_PRAXIS%' THEN ' fremd' ELSE '' END);
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.versuch(text, text) TO authenticated;
CREATE FUNCTION pg_temp.termin(p_nr text, p_owner text, p_user text, p_std integer) RETURNS text LANGUAGE sql AS $$
  SELECT format('INSERT INTO public.bookings(id, owner_id, user_id, customer_name, start_time, end_time) VALUES (%L, %L, %L, %L, %L, %L)',
    '20610000-0000-4000-8000-0000000000' || p_nr, '20600000-0000-4000-8000-0000000000' || p_owner,
    '20600000-0000-4000-8000-0000000000' || p_user, 'T0198', '2026-12-10 00:00Z'::timestamptz + make_interval(hours => p_std),
    '2026-12-10 00:30Z'::timestamptz + make_interval(hours => p_std)) $$;
GRANT EXECUTE ON FUNCTION pg_temp.termin(text, text, text, integer) TO authenticated;

-- 1. Struktur: Reihenfolge und Rechte
DO $$
BEGIN
  IF (SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.bookings'::regclass AND NOT tgisinternal
        AND tgname IN ('bookings_behandler_mandant', 'bookings_traeger_behandler') ORDER BY tgname LIMIT 1)
     IS DISTINCT FROM 'bookings_behandler_mandant' THEN
    RAISE EXCEPTION 'FAIL: Mandantenpruefung laeuft nicht vor der Behandlerpruefung'; END IF;
  IF has_function_privilege('anon', 'public.booking_behandler_mandant()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.booking_behandler_mandant()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: Funktion fuer Clients ausfuehrbar'; END IF;
  RAISE NOTICE 'PASS: Reihenfolge und Rechte';
END $$;

-- 2. Inhaber A
SELECT pg_temp.als('20600000-0000-4000-8000-00000000000a');
SET LOCAL ROLE authenticated;
SELECT pg_temp.versuch('a_selbst', pg_temp.termin('01', '0a', '0a', 8));
SELECT pg_temp.versuch('a_fuer_a1', pg_temp.termin('02', '0a', 'a1', 8));
SELECT pg_temp.versuch('a_fuer_c', pg_temp.termin('03', '0a', '0c', 9));
SELECT pg_temp.versuch('a_unbekannt', pg_temp.termin('04', '0a', 'ee', 9));
SELECT pg_temp.versuch('a_wechsel_zu_a1', $q$UPDATE public.bookings SET user_id = '20600000-0000-4000-8000-0000000000a1', start_time = '2026-12-10 11:00Z', end_time = '2026-12-10 11:30Z' WHERE id = '20610000-0000-4000-8000-000000000001'$q$);
SELECT pg_temp.versuch('a_wechsel_zu_c', $q$UPDATE public.bookings SET user_id = '20600000-0000-4000-8000-00000000000c' WHERE id = '20610000-0000-4000-8000-000000000001'$q$);
RESET ROLE;

-- 3. Mitarbeiterin A1
SELECT pg_temp.als('20600000-0000-4000-8000-0000000000a1');
SET LOCAL ROLE authenticated;
SELECT pg_temp.versuch('a1_fuer_a', pg_temp.termin('05', '0a', '0a', 12));
SELECT pg_temp.versuch('a1_fuer_c', pg_temp.termin('06', '0a', '0c', 9));
RESET ROLE;

-- 3b. Gruppentermin mit Teilnehmer; ein Teilnehmer bei fremder Person wird abgelehnt
SELECT pg_temp.als('20600000-0000-4000-8000-00000000000a');
SET LOCAL ROLE authenticated;
SELECT pg_temp.versuch('gruppe', $q$INSERT INTO public.bookings(id, owner_id, user_id, customer_name, start_time, end_time, is_group, group_capacity) VALUES ('20610000-0000-4000-8000-000000000020', '20600000-0000-4000-8000-00000000000a', '20600000-0000-4000-8000-0000000000a1', 'T0198', '2026-12-10 13:00Z', '2026-12-10 13:30Z', true, 5)$q$);
SELECT pg_temp.versuch('gruppe_teilnehmer', $q$INSERT INTO public.bookings(id, owner_id, user_id, customer_name, start_time, end_time, group_parent_id) VALUES ('20610000-0000-4000-8000-000000000021', '20600000-0000-4000-8000-00000000000a', '20600000-0000-4000-8000-0000000000a1', 'T0198', '2026-12-10 13:00Z', '2026-12-10 13:30Z', '20610000-0000-4000-8000-000000000020')$q$);
SELECT pg_temp.versuch('gruppe_fremd', $q$INSERT INTO public.bookings(id, owner_id, user_id, customer_name, start_time, end_time, group_parent_id) VALUES ('20610000-0000-4000-8000-000000000022', '20600000-0000-4000-8000-00000000000a', '20600000-0000-4000-8000-00000000000c', 'T0198', '2026-12-10 13:00Z', '2026-12-10 13:30Z', '20610000-0000-4000-8000-000000000020')$q$);
RESET ROLE;

-- 4. C kann den angegriffenen Slot weiter buchen
SELECT pg_temp.als('20600000-0000-4000-8000-00000000000c');
SET LOCAL ROLE authenticated;
SELECT pg_temp.versuch('c_eigener_slot', pg_temp.termin('07', '0c', '0c', 9));
RESET ROLE;

-- 4b. Fremde owner_id: gleiche Meldung, egal ob die Person zu C gehoert, unbekannt ist oder keinen Kalender fuehrt
UPDATE public.profiles SET ist_behandler = false WHERE id = '20600000-0000-4000-8000-00000000000c';
SELECT pg_temp.als('20600000-0000-4000-8000-00000000000a');
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.versuch('orakel_c_person', pg_temp.termin('12', '0c', '0c', 18));
SELECT pg_temp.versuch('orakel_unbekannt', pg_temp.termin('13', '0c', 'ee', 18));
SELECT pg_temp.versuch('mit_rolle_eigen', pg_temp.termin('14', '0a', 'a1', 18));
RESET ROLE;
SELECT set_config('request.jwt.claim.role', '', true);
UPDATE public.profiles SET ist_behandler = true WHERE id = '20600000-0000-4000-8000-00000000000c';
UPDATE public.profiles SET is_active = false WHERE id = '20600000-0000-4000-8000-0000000000a1';
SELECT pg_temp.versuch('ausgeschieden_a1', pg_temp.termin('15', '0a', 'a1', 20));

-- 5. Server-Weg (ohne RLS): gleiche Regel, auch ohne owner_id
SELECT pg_temp.versuch('server_fremd', pg_temp.termin('08', '0a', '0c', 14));
SELECT pg_temp.versuch('server_ohne_owner', $q$INSERT INTO public.bookings(id, user_id, customer_name, start_time, end_time) VALUES ('20610000-0000-4000-8000-000000000009', '20600000-0000-4000-8000-00000000000a', 'T0198', '2026-12-10 15:00Z', '2026-12-10 15:30Z')$q$);

-- 6. Gegenprobe ohne Trigger: das Loch ist wieder da und blockiert C. Danach bleibt die Altzeile aenderbar.
ALTER TABLE public.bookings DISABLE TRIGGER bookings_behandler_mandant;
SELECT pg_temp.als('20600000-0000-4000-8000-00000000000a');
SET LOCAL ROLE authenticated;
SELECT pg_temp.versuch('gegenprobe_a_fuer_c', pg_temp.termin('10', '0a', '0c', 16));
RESET ROLE;
SELECT pg_temp.als('20600000-0000-4000-8000-00000000000c');
SET LOCAL ROLE authenticated;
SELECT pg_temp.versuch('gegenprobe_c_blockiert', pg_temp.termin('11', '0c', '0c', 16));
RESET ROLE;
ALTER TABLE public.bookings ENABLE TRIGGER bookings_behandler_mandant;
SELECT pg_temp.als('20600000-0000-4000-8000-00000000000a');
SET LOCAL ROLE authenticated;
SELECT pg_temp.versuch('altzeile_absagen', $q$UPDATE public.bookings SET status = 'cancelled' WHERE id = '20610000-0000-4000-8000-000000000010'$q$);
RESET ROLE;

-- 7. Auswertung
DO $$
DECLARE
  soll jsonb := '{"a_selbst":"durch","a_fuer_a1":"durch","a_fuer_c":"42501 fremd","a_unbekannt":"42501 fremd",
    "a_wechsel_zu_a1":"durch","a_wechsel_zu_c":"42501 fremd","a1_fuer_a":"durch","a1_fuer_c":"42501 fremd",
    "c_eigener_slot":"durch","orakel_c_person":"42501 fremd","orakel_unbekannt":"42501 fremd",
    "mit_rolle_eigen":"durch","gruppe":"durch","gruppe_teilnehmer":"durch","gruppe_fremd":"42501 fremd","ausgeschieden_a1":"durch","server_fremd":"42501 fremd","server_ohne_owner":"42501 fremd",
    "gegenprobe_a_fuer_c":"durch","gegenprobe_c_blockiert":"23P01","altzeile_absagen":"durch"}';
  k text; ist text;
BEGIN
  FOR k IN SELECT jsonb_object_keys(soll) LOOP
    SELECT e.ist INTO ist FROM erg e WHERE e.fall = k;
    IF ist IS DISTINCT FROM soll->>k THEN
      RAISE EXCEPTION 'FAIL: % = %, erwartet %', k, coalesce(ist, '<fehlt>'), soll->>k; END IF;
    RAISE NOTICE 'PASS: % = %', k, ist;
  END LOOP;
END $$;

ROLLBACK;
