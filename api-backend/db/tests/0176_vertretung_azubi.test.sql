-- Nachweis fuer 0176_vertretung_azubi.sql.
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users(id) VALUES
  ('57000000-0000-4000-8000-000000000001'),  -- Inhaberin
  ('57000000-0000-4000-8000-000000000002'),  -- Behandlerin
  ('57000000-0000-4000-8000-000000000003'),  -- Empfang 1
  ('57000000-0000-4000-8000-000000000004'),  -- Empfang 2
  ('57000000-0000-4000-8000-000000000005');  -- Empfang 3
INSERT INTO public.profiles(id, role, owner_id, is_active, ist_behandler) VALUES
  ('57000000-0000-4000-8000-000000000001', 'owner',    NULL,                                   true, true),
  ('57000000-0000-4000-8000-000000000002', 'employee', '57000000-0000-4000-8000-000000000001', true, true),
  ('57000000-0000-4000-8000-000000000003', 'employee', '57000000-0000-4000-8000-000000000001', true, false),
  ('57000000-0000-4000-8000-000000000004', 'employee', '57000000-0000-4000-8000-000000000001', true, false),
  ('57000000-0000-4000-8000-000000000005', 'employee', '57000000-0000-4000-8000-000000000001', true, false)
ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, owner_id = EXCLUDED.owner_id, ist_behandler = EXCLUDED.ist_behandler;

CREATE FUNCTION pg_temp.fehler(sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE sql;
  RETURN 'OK';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLERRM;
END $$;
CREATE FUNCTION pg_temp.soll(fall text, sql text, erwartet text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r text := pg_temp.fehler(sql);
BEGIN
  IF r NOT LIKE erwartet THEN RAISE EXCEPTION 'FAIL %: erwartet %, bekommen %', fall, erwartet, r; END IF;
END $$;

CREATE TEMP TABLE t_book (id serial PRIMARY KEY, user_id uuid);
CREATE TRIGGER t_book_b BEFORE INSERT OR UPDATE OF user_id ON t_book
  FOR EACH ROW EXECUTE FUNCTION public.bookings_traeger_behandler();

DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.azubi_setzen(uuid,uuid,boolean)', 'public.vertretung_aktivieren(uuid)',
                           'public.behandler_zahl(uuid,uuid)', 'public.lizenz_jetzt()'] LOOP
    IF has_function_privilege('authenticated', f, 'EXECUTE') OR has_function_privilege('anon', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'FAIL 1 % fuer Clients aufrufbar', f; END IF;
    IF NOT has_function_privilege('service_role', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'FAIL 1 % fehlt service_role', f; END IF;
  END LOOP;
  RAISE NOTICE 'PASS 1 Rechte';
END $$;

-- 2. Ohne Lizenzzeile (SaaS): keine Funktion greift
DO $$
DECLARE A constant uuid := '57000000-0000-4000-8000-000000000001';
BEGIN
  DELETE FROM public.box_lizenz_status;
  PERFORM pg_temp.soll('2a', format('SELECT public.azubi_setzen(%L, %L, true)', A, '57000000-0000-4000-8000-000000000003'), 'AZUBI_NICHT_MOEGLICH');
  PERFORM pg_temp.soll('2b', format('SELECT public.vertretung_aktivieren(%L)', A), 'VERTRETUNG_NICHT_MOEGLICH');
  RAISE NOTICE 'PASS 2 ohne Lizenzzeile';
END $$;

-- 3. Azubi (Grenze 2: Inhaberin + Behandlerin belegen beide Plaetze)
INSERT INTO public.box_lizenz_status(id, paket, max_behandler, modus, lizenz_nr) VALUES (true, 'praxis', 2, 'voll', 1);
DO $$
DECLARE
  A  constant uuid := '57000000-0000-4000-8000-000000000001';
  E1 constant uuid := '57000000-0000-4000-8000-000000000003';
  E2 constant uuid := '57000000-0000-4000-8000-000000000004';
  bis timestamptz;
BEGIN
  PERFORM pg_temp.soll('3a voll', format('UPDATE public.profiles SET ist_behandler = true WHERE id = %L', E1), 'PLAN_LIMIT');
  bis := public.azubi_setzen(A, E1, true);
  IF bis NOT BETWEEN now() + interval '89 days' AND now() + interval '91 days' THEN RAISE EXCEPTION 'FAIL 3b Frist %', bis; END IF;
  IF public.behandler_zahl(A) <> 2 THEN RAISE EXCEPTION 'FAIL 3c Azubi zaehlt mit'; END IF;
  PERFORM pg_temp.soll('3d zweiter Azubi', format('SELECT public.azubi_setzen(%L, %L, true)', A, E2), 'AZUBI_BELEGT');
  PERFORM pg_temp.soll('3e Azubi-Ende bei voller Praxis', format('SELECT public.azubi_setzen(%L, %L, false)', A, E1), 'PLAN_LIMIT');
  PERFORM pg_temp.soll('3f Inhaberin', format('SELECT public.azubi_setzen(%L, %L, true)', A, A), 'KONTO_NICHT_ZUORDENBAR');
  -- Box-Uhr zurueckgestellt hilft nicht: der Hochwasserstand zaehlt
  UPDATE public.box_lizenz_status SET uhr_stand = now() + interval '91 days';
  IF public.behandler_zahl(A) <> 3 THEN RAISE EXCEPTION 'FAIL 3g abgelaufener Azubi zaehlt nicht'; END IF;
  -- abgelaufener Azubi bei voller Praxis: keine neuen Termine (Rotation bringt keinen Dauerplatz)
  PERFORM pg_temp.soll('3j Azubi abgelaufen, Termin', format('INSERT INTO t_book(user_id) VALUES (%L)', E1), 'VERTRETUNG_ABGELAUFEN%');
  PERFORM pg_temp.soll('3k Markierung nach Ablauf bleibt', format('SELECT public.azubi_setzen(%L, %L, false)', A, E1), 'AZUBI_ABGELAUFEN');
  UPDATE public.box_lizenz_status SET max_behandler = 3;
  PERFORM pg_temp.soll('3l Platz frei, Termin', format('INSERT INTO t_book(user_id) VALUES (%L)', E1), 'OK');
  UPDATE public.box_lizenz_status SET max_behandler = 2;
  PERFORM pg_temp.soll('3h keine neue Frist', format('SELECT public.azubi_setzen(%L, %L, true)', A, E1), 'AZUBI_ABGELAUFEN');
  IF (SELECT azubi_bis FROM public.profiles WHERE id = E1) IS DISTINCT FROM bis THEN RAISE EXCEPTION 'FAIL 3i Frist veraendert'; END IF;
  -- gesperrte Lizenz: auch kein neues Azubi-Konto
  UPDATE public.box_lizenz_status SET modus = 'ohne_neue';
  PERFORM pg_temp.soll('3m gesperrt', format('SELECT public.azubi_setzen(%L, %L, true)', A, E2), 'LIZENZ_GESPERRT');
  UPDATE public.box_lizenz_status SET modus = 'voll';
  RAISE NOTICE 'PASS 3 Azubi';
END $$;

-- 4. Vertretung
DO $$
DECLARE
  A  constant uuid := '57000000-0000-4000-8000-000000000001';
  BH constant uuid := '57000000-0000-4000-8000-000000000002';
  E1 constant uuid := '57000000-0000-4000-8000-000000000003';
  E2 constant uuid := '57000000-0000-4000-8000-000000000004';
  E3 constant uuid := '57000000-0000-4000-8000-000000000005';
BEGIN
  UPDATE public.profiles SET ist_behandler = false WHERE id = E1;
  UPDATE public.box_lizenz_status SET uhr_stand = NULL, paket = 'vorlaeufig';
  PERFORM pg_temp.soll('4a vorlaeufig', format('SELECT public.vertretung_aktivieren(%L)', A), 'VERTRETUNG_NICHT_MOEGLICH');
  UPDATE public.box_lizenz_status SET paket = 'praxis';
  PERFORM public.vertretung_aktivieren(A);
  PERFORM pg_temp.soll('4b laeuft schon', format('SELECT public.vertretung_aktivieren(%L)', A), 'VERTRETUNG_LAEUFT');
  UPDATE public.profiles SET ist_behandler = true WHERE id = E2;
  IF (SELECT vertretung_seit FROM public.profiles WHERE id = E2) IS NULL THEN RAISE EXCEPTION 'FAIL 4c nicht markiert'; END IF;
  PERFORM pg_temp.soll('4d nur ein Zusatzplatz', format('UPDATE public.profiles SET ist_behandler = true WHERE id = %L', E3), 'PLAN_LIMIT');
  PERFORM pg_temp.soll('4e Termin waehrend Vertretung', format('INSERT INTO t_book(user_id) VALUES (%L)', E2), 'OK');
  UPDATE public.box_lizenz_status SET uhr_stand = now() + interval '15 days';
  PERFORM pg_temp.soll('4f Termin nach Ablauf', format('INSERT INTO t_book(user_id) VALUES (%L)', E2), 'VERTRETUNG_ABGELAUFEN%');
  PERFORM pg_temp.soll('4g andere unberuehrt', format('INSERT INTO t_book(user_id) VALUES (%L)', BH), 'OK');
  UPDATE public.box_lizenz_status SET max_behandler = 3;
  PERFORM pg_temp.soll('4h Platz frei', format('INSERT INTO t_book(user_id) VALUES (%L)', E2), 'OK');
  PERFORM public.vertretung_aktivieren(A);
  UPDATE public.box_lizenz_status SET vertretung_bis = NULL,
    vertretung_jahr = extract(year FROM public.lizenz_jetzt() AT TIME ZONE 'Europe/Berlin')::int;
  IF (SELECT vertretung_anzahl FROM public.box_lizenz_status) <> 2 THEN
    UPDATE public.box_lizenz_status SET vertretung_anzahl = 2;  -- Jahreswechsel zwischen beiden Laeufen
  END IF;
  PERFORM pg_temp.soll('4i dritte im Jahr', format('SELECT public.vertretung_aktivieren(%L)', A), 'VERTRETUNG_VERBRAUCHT');
  UPDATE public.box_lizenz_status SET vertretung_jahr = vertretung_jahr - 1;
  PERFORM pg_temp.soll('4j neues Jahr', format('SELECT public.vertretung_aktivieren(%L)', A), 'OK');
  RAISE NOTICE 'PASS 4 Vertretung';
END $$;

-- 5. Nutzer koennen die Spalten nicht selbst setzen (Sperrtrigger)
SELECT set_config('request.jwt.claim.sub', '57000000-0000-4000-8000-000000000001', true);
CREATE TEMP TABLE t_schutz (LIKE public.profiles);
INSERT INTO t_schutz SELECT * FROM public.profiles WHERE id = '57000000-0000-4000-8000-000000000001';
CREATE TRIGGER t_schutz_b BEFORE UPDATE ON t_schutz
  FOR EACH ROW EXECUTE FUNCTION public.profiles_privilegierte_spalten_schuetzen();
GRANT ALL ON t_schutz TO authenticated;
SET LOCAL ROLE authenticated;
DO $$
DECLARE s text;
BEGIN
  FOREACH s IN ARRAY ARRAY['azubi = true', 'azubi_bis = now() + interval ''10 years''', 'vertretung_seit = now()'] LOOP
    BEGIN
      EXECUTE 'UPDATE t_schutz SET ' || s;
      RAISE EXCEPTION 'FAIL 5 Nutzer konnte setzen: %', s;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  RAISE NOTICE 'PASS 5 Spaltenschutz';
END $$;
RESET ROLE;

ROLLBACK;
