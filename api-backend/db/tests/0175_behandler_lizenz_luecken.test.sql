-- Nachweis fuer 0175_behandler_lizenz_luecken.sql.
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
-- Die Trigger-Logik wird an einer Temp-Tabelle mit denselben Spalten geprueft (keine FK-Kette noetig);
-- dass die echten Tabellen genau diese Funktionen tragen, prueft Teil 1.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users(id) VALUES
  ('56000000-0000-4000-8000-000000000001'),  -- Inhaberin A
  ('56000000-0000-4000-8000-000000000002'),  -- Behandlerin A
  ('56000000-0000-4000-8000-000000000003'),  -- Empfang A
  ('56000000-0000-4000-8000-000000000004');  -- Inhaber B (fremde Praxis)
INSERT INTO public.profiles(id, role, owner_id, is_active, ist_behandler) VALUES
  ('56000000-0000-4000-8000-000000000001', 'owner',    NULL,                                   true, true),
  ('56000000-0000-4000-8000-000000000002', 'employee', '56000000-0000-4000-8000-000000000001', true, true),
  ('56000000-0000-4000-8000-000000000003', 'employee', '56000000-0000-4000-8000-000000000001', true, false),
  ('56000000-0000-4000-8000-000000000004', 'owner',    NULL,                                   true, true)
ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, owner_id = EXCLUDED.owner_id, ist_behandler = EXCLUDED.ist_behandler;

CREATE FUNCTION pg_temp.als(id uuid) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', COALESCE(id::text, ''), true) $$;

-- 1. Struktur
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'podologie_behandlungen_behandler'
                 AND tgrelid = 'public.podologie_behandlungen'::regclass
                 AND tgfoid = 'public.podologie_behandlungen_behandler()'::regprocedure) THEN
    RAISE EXCEPTION 'FAIL: Trigger podologie_behandlungen_behandler fehlt'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'physio_befunde_behandler'
                 AND tgrelid = 'public.physio_befunde'::regclass
                 AND tgfoid = 'public.physio_befunde_behandler()'::regprocedure) THEN
    RAISE EXCEPTION 'FAIL: Trigger physio_befunde_behandler fehlt'; END IF;
  IF NOT (SELECT proconfig @> ARRAY['search_path=""'] FROM pg_proc WHERE oid = 'public.podologie_behandlungen_behandler()'::regprocedure)
     OR NOT (SELECT proconfig @> ARRAY['search_path=""'] FROM pg_proc WHERE oid = 'public.physio_befunde_behandler()'::regprocedure) THEN
    RAISE EXCEPTION 'FAIL: search_path der Triggerfunktionen nicht leer'; END IF;
  IF has_function_privilege('authenticated', 'public.behandler_merkmal_setzen(uuid,uuid,boolean,integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.behandler_merkmal_setzen(uuid,uuid,boolean,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: behandler_merkmal_setzen fuer Clients aufrufbar'; END IF;
  IF NOT has_column_privilege('anon', 'public.profiles', 'ist_behandler', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL: anon fehlt Spaltenrecht ist_behandler (Folgeregel 0072)'; END IF;
  IF has_column_privilege('anon', 'public.profiles', 'email', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL: anon darf email lesen (S-56 zurueckgedreht)'; END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                 AND table_name = 'profiles_public' AND column_name = 'ist_behandler') THEN
    RAISE EXCEPTION 'FAIL: profiles_public ohne ist_behandler'; END IF;
  RAISE NOTICE 'PASS 1 Struktur';
END $$;

-- Temp-Tabellen mit den Spalten, die die Triggerfunktionen lesen
CREATE TEMP TABLE t_podo (id serial PRIMARY KEY, owner_id uuid, employee_id uuid, herkunft text);
CREATE TRIGGER t_podo_b BEFORE INSERT OR UPDATE OF employee_id ON t_podo
  FOR EACH ROW EXECUTE FUNCTION public.podologie_behandlungen_behandler();
CREATE TEMP TABLE t_physio (id serial PRIMARY KEY, owner_id uuid, therapeut_id uuid);
CREATE TRIGGER t_physio_b BEFORE INSERT OR UPDATE OF therapeut_id ON t_physio
  FOR EACH ROW EXECUTE FUNCTION public.physio_befunde_behandler();

CREATE FUNCTION pg_temp.fehler(sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE sql;
  RETURN 'OK';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLERRM;
END $$;

DO $$
DECLARE
  A  constant uuid := '56000000-0000-4000-8000-000000000001';
  BH constant uuid := '56000000-0000-4000-8000-000000000002';
  EM constant uuid := '56000000-0000-4000-8000-000000000003';
  B  constant uuid := '56000000-0000-4000-8000-000000000004';
  r text;
  zeile int;
BEGIN
  -- 2. Empfang ohne Person: abgelehnt, auch als Altsystem-Nachtrag
  PERFORM pg_temp.als(EM);
  r := pg_temp.fehler(format('INSERT INTO t_podo(owner_id, employee_id) VALUES (%L, NULL)', A));
  IF r <> 'BEHANDELT_VON_FEHLT' THEN RAISE EXCEPTION 'FAIL 2a Podo Empfang ohne Person: %', r; END IF;
  r := pg_temp.fehler(format('INSERT INTO t_podo(owner_id, employee_id, herkunft) VALUES (%L, NULL, %L)', A, 'altsystem'));
  IF r <> 'BEHANDELT_VON_FEHLT' THEN RAISE EXCEPTION 'FAIL 2b Altsystem-Umweg offen: %', r; END IF;
  r := pg_temp.fehler(format('INSERT INTO t_physio(owner_id, therapeut_id) VALUES (%L, NULL)', A));
  IF r <> 'BEHANDELT_VON_FEHLT' THEN RAISE EXCEPTION 'FAIL 2c Physio Empfang ohne Person: %', r; END IF;
  -- Empfang mit Behandlerin der eigenen Praxis: erlaubt
  r := pg_temp.fehler(format('INSERT INTO t_podo(owner_id, employee_id) VALUES (%L, %L)', A, BH));
  IF r <> 'OK' THEN RAISE EXCEPTION 'FAIL 2d Empfang waehlt Behandlerin: %', r; END IF;
  r := pg_temp.fehler(format('INSERT INTO t_physio(owner_id, therapeut_id) VALUES (%L, %L)', A, BH));
  IF r <> 'OK' THEN RAISE EXCEPTION 'FAIL 2e Physio Empfang waehlt Behandlerin: %', r; END IF;
  -- Empfang setzt vorhandene Person auf NULL: abgelehnt
  SELECT id INTO zeile FROM t_podo WHERE employee_id = BH LIMIT 1;
  r := pg_temp.fehler(format('UPDATE t_podo SET employee_id = NULL WHERE id = %s', zeile));
  IF r <> 'BEHANDELT_VON_FEHLT' THEN RAISE EXCEPTION 'FAIL 2f Empfang setzt Person auf NULL: %', r; END IF;
  RAISE NOTICE 'PASS 2 Empfang muss behandelnde Person nennen (auch Altsystem)';

  -- 3. Behandler-Sitzung und Backend duerfen ohne Person nachtragen (Altbestand)
  PERFORM pg_temp.als(BH);
  r := pg_temp.fehler(format('INSERT INTO t_podo(owner_id, employee_id, herkunft) VALUES (%L, NULL, %L)', A, 'altsystem'));
  IF r <> 'OK' THEN RAISE EXCEPTION 'FAIL 3a Behandlerin Altsystem ohne Person: %', r; END IF;
  PERFORM pg_temp.als(NULL);
  r := pg_temp.fehler(format('INSERT INTO t_physio(owner_id, therapeut_id) VALUES (%L, NULL)', A));
  IF r <> 'OK' THEN RAISE EXCEPTION 'FAIL 3b Backend ohne Person: %', r; END IF;
  -- Zeile mit NULL bleibt fuer Empfang aenderbar (NULL -> NULL ist keine Aenderung)
  PERFORM pg_temp.als(EM);
  SELECT id INTO zeile FROM t_podo WHERE employee_id IS NULL LIMIT 1;
  r := pg_temp.fehler(format('UPDATE t_podo SET employee_id = NULL, herkunft = herkunft WHERE id = %s', zeile));
  IF r <> 'OK' THEN RAISE EXCEPTION 'FAIL 3c Altzeile fuer Empfang aenderbar: %', r; END IF;
  RAISE NOTICE 'PASS 3 Behandler/Backend-Nachtrag ohne Person bleibt moeglich';

  -- 4. Unveraendert aus 0150: Empfangskonto nie als Person; NEU: fremde Praxis abgelehnt
  PERFORM pg_temp.als(A);
  r := pg_temp.fehler(format('INSERT INTO t_podo(owner_id, employee_id) VALUES (%L, %L)', A, EM));
  IF r <> 'TRAEGER_KEIN_BEHANDLER' THEN RAISE EXCEPTION 'FAIL 4a Empfang als Person: %', r; END IF;
  r := pg_temp.fehler(format('INSERT INTO t_podo(owner_id, employee_id) VALUES (%L, %L)', A, B));
  IF r <> 'TRAEGER_FREMD' THEN RAISE EXCEPTION 'FAIL 4b fremde Praxis Podo: %', r; END IF;
  r := pg_temp.fehler(format('INSERT INTO t_physio(owner_id, therapeut_id) VALUES (%L, %L)', A, B));
  IF r <> 'TRAEGER_FREMD' THEN RAISE EXCEPTION 'FAIL 4c fremde Praxis Physio: %', r; END IF;
  r := pg_temp.fehler(format('INSERT INTO t_podo(owner_id, employee_id) VALUES (%L, %L)', A, A));
  IF r <> 'OK' THEN RAISE EXCEPTION 'FAIL 4d Inhaberin selbst: %', r; END IF;
  RAISE NOTICE 'PASS 4 Mandantengrenze und Empfangsverbot';

  -- 5. Inhaberin darf auf "keine Behandlung" (ohne Aktivitaet, ohne kuenftige Termine) und zurueck
  PERFORM public.behandler_merkmal_setzen(A, A, false, NULL);
  IF (SELECT ist_behandler FROM public.profiles WHERE id = A) IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL 5a Inhaberin nicht umgestellt'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.data_access_log WHERE path = 'behandler_merkmal_setzen'
                 AND resource_id = A::text AND action = 'behandler_nein') THEN
    RAISE EXCEPTION 'FAIL 5b kein Audit-Eintrag'; END IF;
  -- Letzte aktive Behandlerin (BH) darf nicht auch noch umschalten
  r := pg_temp.fehler(format('SELECT public.behandler_merkmal_setzen(%L, %L, false, NULL)', A, BH));
  IF r <> 'LETZTE_BEHANDLER' THEN RAISE EXCEPTION 'FAIL 5e letzte Behandlerin: %', r; END IF;
  -- Zurueck zaehlt gegen die Grenze: 1 Behandlerin aktiv, Grenze 1 -> PLAN_LIMIT
  r := pg_temp.fehler(format('SELECT public.behandler_merkmal_setzen(%L, %L, true, 1)', A, A));
  IF r <> 'PLAN_LIMIT' THEN RAISE EXCEPTION 'FAIL 5c Rueckweg ignoriert Grenze: %', r; END IF;
  PERFORM public.behandler_merkmal_setzen(A, A, true, 2);
  IF (SELECT ist_behandler FROM public.profiles WHERE id = A) IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL 5d Rueckweg'; END IF;
  RAISE NOTICE 'PASS 5 Inhaberin ohne Behandlung moeglich, letzte Behandlerin bleibt, Rueckweg zaehlt';

  -- 6. Online-Buchung: anon sieht ist_behandler ueber die Sicht
  PERFORM pg_temp.als(NULL);
  IF (SELECT ist_behandler FROM public.profiles_public WHERE id = EM) IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL 6 profiles_public liefert ist_behandler nicht'; END IF;
  RAISE NOTICE 'PASS 6 profiles_public.ist_behandler';
END $$;

ROLLBACK;
