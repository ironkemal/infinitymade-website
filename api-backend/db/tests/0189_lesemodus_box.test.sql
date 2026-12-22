-- Nachweis fuer 0189_lesemodus_box.sql (Konsey 21.12.2026, Kutu Vertragsende).
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
--
-- Box (kein SaaS-Marker): Praxis B mit Mitarbeiter B1. Lizenzzeile box_lizenz_status nacheinander
-- fehlend → 'voll' → 'ohne_neue' → 'nur_lesen'. Danach SaaS-Gegenprobe: Box-Zeile ist dort wirkungslos.
\set ON_ERROR_STOP on
BEGIN;

DELETE FROM public.praxura_betrieb;
DELETE FROM public.box_lizenz_status;

INSERT INTO auth.users(id) VALUES
  ('61890000-0000-4000-8000-00000000000b'), ('61890000-0000-4000-8000-0000000000b1');
INSERT INTO public.profiles(id, role, owner_id, is_active, accepts_bookings, plan_status) VALUES
  ('61890000-0000-4000-8000-00000000000b', 'owner', NULL, true, true, 'active')
ON CONFLICT (id) DO UPDATE SET role = 'owner', owner_id = NULL, is_active = true, accepts_bookings = true, plan_status = 'active';
INSERT INTO public.profiles(id, role, owner_id, is_active, plan_status) VALUES
  ('61890000-0000-4000-8000-0000000000b1', 'employee', '61890000-0000-4000-8000-00000000000b', true, 'active')
ON CONFLICT (id) DO UPDATE SET role = 'employee', owner_id = EXCLUDED.owner_id, is_active = true, plan_status = 'active';
INSERT INTO public.leads(id, owner_id, title) VALUES
  ('61890000-0000-4000-8000-0000000000c0', '61890000-0000-4000-8000-00000000000b', 'Synthetisch B');
INSERT INTO public.services(id, owner_id, user_id, title) VALUES
  ('61890000-0000-4000-8000-0000000000d0', '61890000-0000-4000-8000-00000000000b', '61890000-0000-4000-8000-00000000000b', 'Leistung B');

CREATE FUNCTION pg_temp.als(id uuid) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', COALESCE(id::text, ''), true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.als(uuid) TO authenticated, anon, service_role;
CREATE TEMP TABLE erg(fall text PRIMARY KEY, ist text);
GRANT ALL ON erg TO authenticated, anon, service_role;

CREATE FUNCTION pg_temp.versuch(sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  EXECUTE sql;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN 'ok:' || n;
EXCEPTION WHEN OTHERS THEN
  RETURN CASE WHEN SQLERRM = 'PRAXIS_NUR_LESEN' THEN 'nur_lesen' ELSE SQLSTATE END;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.versuch(text) TO authenticated, anon, service_role;

-- Schreibprobe als Inhaber:in und als Mitarbeiter:in, Lesen, Buchbarkeit. $1 = Praefix fuer die Faelle.
CREATE FUNCTION pg_temp.probe(p text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.als('61890000-0000-4000-8000-00000000000b');
  SET LOCAL ROLE authenticated;
  INSERT INTO erg VALUES (p || '_insert_lead', pg_temp.versuch($q$INSERT INTO public.leads(owner_id, title) VALUES ('61890000-0000-4000-8000-00000000000b', 'neu')$q$));
  INSERT INTO erg VALUES (p || '_update_service', pg_temp.versuch($q$UPDATE public.services SET title = 'x' WHERE id = '61890000-0000-4000-8000-0000000000d0'$q$));
  INSERT INTO erg VALUES (p || '_lesen', (SELECT count(*)::text FROM public.leads WHERE id = '61890000-0000-4000-8000-0000000000c0'));
  INSERT INTO erg VALUES (p || '_profil', pg_temp.versuch($q$UPDATE public.profiles SET deletion_consent_at = now() WHERE id = '61890000-0000-4000-8000-00000000000b'$q$));
  RESET ROLE;
  PERFORM pg_temp.als('61890000-0000-4000-8000-0000000000b1');
  SET LOCAL ROLE authenticated;
  INSERT INTO erg VALUES (p || '_ma_delete_lead', pg_temp.versuch($q$DELETE FROM public.leads WHERE title = 'gibt-es-nicht'$q$));
  RESET ROLE;
  PERFORM pg_temp.als('61890000-0000-4000-8000-00000000000b');
  SET LOCAL ROLE service_role;
  INSERT INTO erg VALUES (p || '_service_role', pg_temp.versuch($q$UPDATE public.leads SET title = 'z' WHERE id = '61890000-0000-4000-8000-0000000000c0'$q$));
  RESET ROLE;
  INSERT INTO erg VALUES (p || '_buchbar', public.services_oeffentlich_buchbar('61890000-0000-4000-8000-0000000000b1')::text);
END $$;

-- 1. Box ohne Lizenzzeile
SELECT pg_temp.probe('ohne');
-- 2. Box 'voll'
INSERT INTO public.box_lizenz_status(id, paket, max_behandler, modus) VALUES (true, 'praxis', 5, 'voll');
SELECT pg_temp.probe('voll');
-- 3. Box 'ohne_neue' (nur Hinzufuegen von Behandler:innen gesperrt, nicht die Daten)
UPDATE public.box_lizenz_status SET modus = 'ohne_neue';
SELECT pg_temp.probe('ohnn');
-- 4. Box 'nur_lesen'
UPDATE public.box_lizenz_status SET modus = 'nur_lesen';
SELECT pg_temp.probe('nl');
-- 5. SaaS-Gegenprobe: Marker gesetzt, Box-Zeile 'nur_lesen' darf nichts sperren
INSERT INTO public.praxura_betrieb(betrieb) VALUES ('saas');
SELECT pg_temp.probe('saas');

-- 6. Erwartungen
DO $$
DECLARE
  r record; fehler int := 0;
  soll jsonb := '{}'::jsonb;
  p text;
BEGIN
  FOREACH p IN ARRAY ARRAY['ohne', 'voll', 'ohnn', 'saas'] LOOP
    soll := soll || jsonb_build_object(p || '_insert_lead', 'ok:1', p || '_update_service', 'ok:1', p || '_lesen', '1',
      p || '_profil', 'ok:1', p || '_ma_delete_lead', 'ok:0', p || '_service_role', 'ok:1', p || '_buchbar', 'true');
  END LOOP;
  soll := soll || jsonb_build_object('nl_insert_lead', 'nur_lesen', 'nl_update_service', 'nur_lesen', 'nl_lesen', '1',
    'nl_profil', 'ok:1', 'nl_ma_delete_lead', 'nur_lesen', 'nl_service_role', 'ok:1', 'nl_buchbar', 'false');
  FOR r IN SELECT key, value #>> '{}' AS soll, e.ist FROM jsonb_each(soll) LEFT JOIN erg e ON e.fall = key ORDER BY key LOOP
    IF r.ist IS DISTINCT FROM r.soll THEN
      RAISE WARNING 'FAIL: % ist=% soll=%', r.key, r.ist, r.soll; fehler := fehler + 1;
    ELSE
      RAISE NOTICE 'PASS: % = %', r.key, r.ist;
    END IF;
  END LOOP;
  IF fehler > 0 THEN RAISE EXCEPTION 'FAIL: % Abweichungen', fehler; END IF;
END $$;

ROLLBACK;
