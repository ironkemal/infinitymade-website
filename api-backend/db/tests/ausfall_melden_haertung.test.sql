-- Härtung der atomaren Ausfallmeldung (Abgleich 16.12.2026), Entwurf db/entwuerfe/ausfall_melden_haertung.sql.
-- Aufruf: bash tools/db-vollkette/ausfall-melden-entwurf.sh (Kette + Entwurf). Läuft als Superuser (SECURITY DEFINER-Rumpf direkt prüfbar;
-- EXECUTE für Rollen wird separat geprüft). Synthetische Testdaten; alles per ROLLBACK zurückgerollt.
-- Grunddaten wie ausfall-melden-und-rls.test.sql (Mandant A mit zwei Standorten, Mandant B fremd).
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users(id) VALUES
  ('10000000-0000-4000-8000-000000000001'), -- Inhaber A
  ('10000000-0000-4000-8000-000000000002'), -- Melder A (aktiv, Recht an B1+B2)
  ('10000000-0000-4000-8000-000000000003'), -- Ziel A1 (aktiv, B1+B2)
  ('10000000-0000-4000-8000-000000000004'), -- Melder A2 (aktiv, Recht NUR an B1, nicht B2)
  ('10000000-0000-4000-8000-000000000005'), -- Ziel A2 (aktiv, ohne Standort)
  ('10000000-0000-4000-8000-000000000006'), -- Ziel A3 (inaktiv)
  ('10000000-0000-4000-8000-000000000007'), -- Ziel A4 (ausgetreten)
  ('10000000-0000-4000-8000-000000000008'), -- Melder A3 (nur Gruppenrecht, KEINE Einzelfreigabe)
  ('20000000-0000-4000-8000-000000000001'), -- Inhaber B (fremder Mandant)
  ('20000000-0000-4000-8000-000000000002'); -- Ziel B1 (fremder Mandant)

INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('10000000-0000-4000-8000-000000000001', 'owner',    NULL, true),
  ('10000000-0000-4000-8000-000000000002', 'employee', '10000000-0000-4000-8000-000000000001', true),
  ('10000000-0000-4000-8000-000000000003', 'employee', '10000000-0000-4000-8000-000000000001', true),
  ('10000000-0000-4000-8000-000000000004', 'employee', '10000000-0000-4000-8000-000000000001', true),
  ('10000000-0000-4000-8000-000000000005', 'employee', '10000000-0000-4000-8000-000000000001', true),
  ('10000000-0000-4000-8000-000000000006', 'employee', '10000000-0000-4000-8000-000000000001', false),
  ('10000000-0000-4000-8000-000000000007', 'employee', '10000000-0000-4000-8000-000000000001', true),
  ('10000000-0000-4000-8000-000000000008', 'employee', '10000000-0000-4000-8000-000000000001', true),
  ('20000000-0000-4000-8000-000000000001', 'owner',    NULL, true),
  ('20000000-0000-4000-8000-000000000002', 'employee', '20000000-0000-4000-8000-000000000001', true)
ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, owner_id = EXCLUDED.owner_id, is_active = EXCLUDED.is_active;

INSERT INTO public.businesses(id, owner_id, business_name, is_default) VALUES
  ('a1000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Standort Nord', true),
  ('a1000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'Standort Süd', false),
  ('b1000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Fremd Nord', true);

-- Ziel A4 ist gestern ausgetreten
INSERT INTO public.mitarbeiter_anstellung(employee_id, owner_id, austritt_am)
VALUES ('10000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000001', ((now() AT TIME ZONE 'Europe/Berlin')::date - 1));

-- Gruppe mit ausfall_melden (darf KEINE Freigabe erteilen — nur Einzelfreigabe!)
INSERT INTO public.employee_groups(id, business_id, name, is_default) VALUES
  ('c1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'Testgruppe', false),
  ('c1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000002', 'Testgruppe 2', false);

INSERT INTO public.group_scopes(group_id, module, has_access) VALUES
  ('c1000000-0000-4000-8000-000000000001', 'ausfall_melden', true),
  ('c1000000-0000-4000-8000-000000000002', 'ausfall_melden', true);

-- Standortzuordnungen (0130-Trigger kann Default-Standort bereits anlegen → UPSERT + Ziel A2 explizit ohne Standort)
DELETE FROM public.employee_business_assignments
 WHERE employee_id = '10000000-0000-4000-8000-000000000005';

INSERT INTO public.employee_business_assignments(employee_id, business_id, group_id) VALUES
  ('10000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000001', NULL),
  ('10000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000002', NULL),
  ('10000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000001', NULL),
  ('10000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000002', NULL),
  ('10000000-0000-4000-8000-000000000004', 'a1000000-0000-4000-8000-000000000001', NULL),
  ('10000000-0000-4000-8000-000000000006', 'a1000000-0000-4000-8000-000000000001', NULL),
  ('10000000-0000-4000-8000-000000000007', 'a1000000-0000-4000-8000-000000000001', NULL),
  ('10000000-0000-4000-8000-000000000008', 'a1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000008', 'a1000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000002'),
  ('20000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000001', NULL)
ON CONFLICT (employee_id, business_id) DO UPDATE SET group_id = EXCLUDED.group_id;

-- Einzelfreigaben
INSERT INTO public.employee_scope_overrides(employee_id, business_id, module, has_access) VALUES
  ('10000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000001', 'ausfall_melden', true),
  ('10000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000002', 'ausfall_melden', true),
  ('10000000-0000-4000-8000-000000000004', 'a1000000-0000-4000-8000-000000000001', 'ausfall_melden', true);

CREATE FUNCTION pg_temp.als(id uuid) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', id::text, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.als(uuid) TO authenticated, anon;

-- ── 1. Rechte: niemand außer dem Eigentümer darf die Funktion ausführen ──────────────────────
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.ausfall_melden_speichern(uuid,uuid,date,date,date)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.ausfall_melden_speichern(uuid,uuid,date,date,date)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.ausfall_melden_speichern(uuid,uuid,date,date,date)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: EXECUTE für anon/authenticated/service_role offen';
  END IF;
  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.ausfall_melden_speichern(uuid,uuid,date,date,date)'::regprocedure)
     OR (SELECT proconfig FROM pg_proc WHERE oid = 'public.ausfall_melden_speichern(uuid,uuid,date,date,date)'::regprocedure) IS DISTINCT FROM ARRAY['search_path=""'] THEN
    RAISE EXCEPTION 'FAIL: SECURITY DEFINER / search_path verändert';
  END IF;
  RAISE NOTICE 'PASS 1: EXECUTE gesperrt, SECURITY DEFINER mit leerem search_path';
END $$;

SET LOCAL ROLE service_role;
DO $$
BEGIN
  PERFORM public.ausfall_melden_speichern(NULL, NULL, NULL, NULL, NULL);
  RAISE EXCEPTION 'FAIL: service_role durfte die Probe aufrufen';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'PASS 2: service_role-Probe → permission denied (Backend: ausgeschaltet)';
END $$;
RESET ROLE;

-- ── 2. Probe ohne Wirkung ────────────────────────────────────────────────────────────────────
DO $$
DECLARE v_vor_t int; v_vor_l int; v_res jsonb;
BEGIN
  SELECT count(*) INTO v_vor_t FROM public.time_offs;
  SELECT count(*) INTO v_vor_l FROM public.data_access_log;
  v_res := public.ausfall_melden_speichern(NULL, NULL, NULL, NULL, NULL);
  IF v_res IS DISTINCT FROM '{"bereit": true}'::jsonb THEN RAISE EXCEPTION 'FAIL: Probe lieferte %', v_res; END IF;
  IF (SELECT count(*) FROM public.time_offs) <> v_vor_t OR (SELECT count(*) FROM public.data_access_log) <> v_vor_l THEN
    RAISE EXCEPTION 'FAIL: Probe hat geschrieben';
  END IF;
  -- Teilweise NULL bleibt ein Eingabefehler (keine Probe)
  BEGIN
    PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', NULL, NULL, NULL, NULL);
    RAISE EXCEPTION 'FAIL: teilweise NULL akzeptiert';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'AUSFALL_UNGUELTIGE_EINGABE' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS 3: Probe {bereit:true} ohne Schreiben; teilweise NULL → AUSFALL_UNGUELTIGE_EINGABE';
END $$;

-- ── 3. Negativfälle (unverändert gegenüber 0143) ─────────────────────────────────────────────
DO $$
DECLARE v_heute date := (now() AT TIME ZONE 'Europe/Berlin')::date;
BEGIN
  BEGIN PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: Selbstmeldung'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'AUSFALL_SELBSTMELDUNG' THEN RAISE; END IF; END;
  BEGIN PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: Inhaber als Ziel'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'AUSFALL_INHABER_KEIN_ZIEL' THEN RAISE; END IF; END;
  BEGIN PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: fremde Praxis'; EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM <> 'AUSFALL_FREMDE_PRAXIS' THEN RAISE; END IF; END;
  BEGIN PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000005', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: ohne Standort'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'AUSFALL_OHNE_STANDORT' THEN RAISE; END IF; END;
  BEGIN PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000006', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: inaktives Ziel'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'AUSFALL_ZIEL_INAKTIV' THEN RAISE; END IF; END;
  BEGIN PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000007', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: ausgetretenes Ziel'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'AUSFALL_ZIEL_AUSGETRETEN' THEN RAISE; END IF; END;
  BEGIN PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000003', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: Teil-Standortrecht'; EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM <> 'AUSFALL_RECHT_FEHLT' THEN RAISE; END IF; END;
  BEGIN PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000003', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: Gruppenfreigabe'; EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM <> 'AUSFALL_RECHT_FEHLT' THEN RAISE; END IF; END;
  BEGIN PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', v_heute + 3, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: falscher Tag'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'AUSFALL_TAG_UNGUELTIG' THEN RAISE; END IF; END;
  BEGIN PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', v_heute - 1, v_heute - 1, NULL);
    RAISE EXCEPTION 'FAIL: falsches heute'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'AUSFALL_TAG_UNGUELTIG' THEN RAISE; END IF; END;
  RAISE NOTICE 'PASS 4: 10 Negativfälle abgelehnt';
END $$;

-- ── 4. Positivfall: Speicherung 00:00 UTC wie die Oberfläche ─────────────────────────────────
DO $$
DECLARE
  v_heute date := (now() AT TIME ZONE 'Europe/Berlin')::date;
  v_res jsonb; v_row record; v_log record;
BEGIN
  v_res := public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', v_heute, v_heute, v_heute + 1);
  SELECT * INTO v_row FROM public.time_offs WHERE id = (v_res ->> 'id')::uuid;
  IF v_row.start_date <> (v_heute::timestamp AT TIME ZONE 'UTC') OR v_row.end_date <> v_row.start_date THEN
    RAISE EXCEPTION 'FAIL: nicht 00:00 UTC gespeichert: % / %', v_row.start_date, v_row.end_date;
  END IF;
  -- Kalender (UTC-Tag) und Buchungsprüfung (Berliner Tag) sehen beide genau den Zieltag, nicht den Vortag
  IF (v_row.start_date AT TIME ZONE 'UTC')::date <> v_heute OR (v_row.start_date AT TIME ZONE 'Europe/Berlin')::date <> v_heute
     OR (v_row.end_date AT TIME ZONE 'UTC')::date <> v_heute THEN
    RAISE EXCEPTION 'FAIL: Tag verschoben';
  END IF;
  IF v_row.type <> 'abwesend' OR v_row.reason IS NOT NULL OR v_row.note IS NOT NULL
     OR v_row.gemeldet_von <> '10000000-0000-4000-8000-000000000002' OR v_row.gemeldet_am IS NULL THEN
    RAISE EXCEPTION 'FAIL: time_offs-Zeile falsch befüllt';
  END IF;
  SELECT * INTO v_log FROM public.data_access_log WHERE resource = 'ausfall_melden' AND resource_id = v_row.id::text;
  IF NOT FOUND OR v_log.action <> 'INSERT' OR v_log.ip IS NOT NULL OR v_log.user_agent IS NOT NULL
     OR (v_log.metadata ? 'reason') OR (v_log.metadata ->> 'betroffener_id') <> '10000000-0000-4000-8000-000000000003'
     OR (v_log.metadata ->> 'zieltag') <> v_heute::text THEN
    RAISE EXCEPTION 'FAIL: Protokoll unvollständig oder datenreich';
  END IF;
  RAISE NOTICE 'PASS 5: Positivfall 00:00 UTC, gleicher Tag in UTC und Berlin, Protokoll datensparsam';

  -- Wiederholungssperre auch nach Löschen
  DELETE FROM public.time_offs WHERE id = v_row.id;
  BEGIN PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: Wiederholung nach Löschen'; EXCEPTION WHEN unique_violation THEN IF SQLERRM <> 'AUSFALL_WIEDERHOLUNG_GESPERRT' THEN RAISE; END IF; END;

  -- Aufhebung durch einen MITARBEITER zählt nicht (zeitlich NACH der Meldung, sonst prüft der Fall nichts)
  INSERT INTO public.data_access_log(occurred_at, user_id, owner_id, method, path, resource, action, metadata)
  VALUES (clock_timestamp(), '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'API', '/api/ausfall-melden/sperre-aufheben',
          'ausfall_melden', 'SPERRE_AUFGEHOBEN', jsonb_build_object('betroffener_id', '10000000-0000-4000-8000-000000000003', 'zieltag', v_heute::text));
  BEGIN PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: Aufhebung durch Mitarbeiter wirksam'; EXCEPTION WHEN unique_violation THEN IF SQLERRM <> 'AUSFALL_WIEDERHOLUNG_GESPERRT' THEN RAISE; END IF; END;
  RAISE NOTICE 'PASS 6: Sperre bleibt nach Löschen und gegen Mitarbeiter-Aufhebung';

  -- Aufhebung durch den INHABER wirkt
  INSERT INTO public.data_access_log(occurred_at, user_id, owner_id, method, path, resource, action, metadata)
  VALUES (clock_timestamp(), '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'API', '/api/ausfall-melden/sperre-aufheben',
          'ausfall_melden', 'SPERRE_AUFGEHOBEN', jsonb_build_object('betroffener_id', '10000000-0000-4000-8000-000000000003', 'zieltag', v_heute::text));
  v_res := public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', v_heute, v_heute, v_heute + 1);
  IF (v_res ->> 'id') IS NULL THEN RAISE EXCEPTION 'FAIL: Meldung nach Inhaber-Aufhebung'; END IF;
  RAISE NOTICE 'PASS 7: Inhaber-Aufhebung wirkt';
END $$;

-- ── 5. Schon abwesend (mehrtägiger Urlaub im Oberflächenformat), erst nach Rechteprüfung ─────
DO $$
DECLARE v_heute date := (now() AT TIME ZONE 'Europe/Berlin')::date;
BEGIN
  DELETE FROM public.time_offs WHERE employee_id = '10000000-0000-4000-8000-000000000003';
  DELETE FROM public.data_access_log WHERE resource = 'ausfall_melden';
  -- Urlaub von heute-1 bis morgen (start/end jeweils 00:00 UTC, wie dashboard.js)
  INSERT INTO public.time_offs(employee_id, owner_id, start_date, end_date, type)
  VALUES ('10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001',
          ((v_heute - 1)::timestamp AT TIME ZONE 'UTC'), ((v_heute + 1)::timestamp AT TIME ZONE 'UTC'), 'urlaub');
  -- Melder ohne Recht erfährt NICHT, dass die Person abwesend ist
  BEGIN PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000003', v_heute + 1, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: Teilrecht'; EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM <> 'AUSFALL_RECHT_FEHLT' THEN RAISE; END IF; END;
  -- Mit Recht: letzter Urlaubstag (Bereich einschließlich) → schon abwesend
  BEGIN PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', v_heute + 1, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: Überschneidung mit Urlaub erlaubt'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'AUSFALL_SCHON_ABWESEND' THEN RAISE; END IF; END;
  BEGIN PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: Überschneidung heute erlaubt'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'AUSFALL_SCHON_ABWESEND' THEN RAISE; END IF; END;
  IF EXISTS (SELECT 1 FROM public.data_access_log WHERE resource = 'ausfall_melden') THEN
    RAISE EXCEPTION 'FAIL: abgelehnte Meldung hat protokolliert';
  END IF;
  RAISE NOTICE 'PASS 8: Schon-abwesend greift einschließlich, erst nach der Rechteprüfung, ohne Protokoll';
  DELETE FROM public.time_offs WHERE employee_id = '10000000-0000-4000-8000-000000000003';
END $$;

-- ── 6. Melder-Limit (5 / 24 h) ───────────────────────────────────────────────────────────────
DO $$
DECLARE v_heute date := (now() AT TIME ZONE 'Europe/Berlin')::date;
BEGIN
  INSERT INTO public.data_access_log(occurred_at, user_id, owner_id, method, path, resource, action, metadata)
  SELECT clock_timestamp(), '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
         'DB', 'db://ausfall_melden', 'ausfall_melden', 'INSERT',
         jsonb_build_object('betroffener_id', '10000000-0000-4000-8000-000000000004', 'zieltag', (v_heute + g)::text)
    FROM generate_series(10, 14) g;
  BEGIN PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: Melder-Limit'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'AUSFALL_LIMIT_MELDER' THEN RAISE; END IF; END;
  RAISE NOTICE 'PASS 9: Melder-Limit (5) greift';
END $$;

ROLLBACK;
