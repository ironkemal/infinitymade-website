-- Konsey 29.11.2026: Ausfall melden (additiv) + time_offs RLS-Schließung.
-- Läuft gegen Wegwerf-PostgreSQL 17 nach vollständiger Migrationskette (enthält 0143_ausfall_melden_additiv.sql)
-- + db/entwuerfe/ausfall_melden_haertung.sql + db/entwuerfe/0133_time_offs_rls_schliessen.sql.
-- Synthetische Testdaten; alles wird per ROLLBACK zurückgerollt.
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

-- ── 1. Rechteprüfung: authenticated & anon dürfen Funktion NIE ausführen ────────────────────
SET LOCAL ROLE authenticated;
SELECT pg_temp.als('10000000-0000-4000-8000-000000000002');
DO $$
DECLARE v_heute date := (now() AT TIME ZONE 'Europe/Berlin')::date;
BEGIN
  PERFORM public.ausfall_melden_speichern(
    '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003',
    v_heute, v_heute, v_heute + 1
  );
  RAISE EXCEPTION 'FAIL: authenticated durfte ausfall_melden_speichern aufrufen';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'PASS 1: authenticated blockiert';
END $$;
RESET ROLE;

SET LOCAL ROLE anon;
DO $$
DECLARE v_heute date := (now() AT TIME ZONE 'Europe/Berlin')::date;
BEGIN
  PERFORM public.ausfall_melden_speichern(
    '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003',
    v_heute, v_heute, v_heute + 1
  );
  RAISE EXCEPTION 'FAIL: anon durfte ausfall_melden_speichern aufrufen';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'PASS 2: anon blockiert';
END $$;
RESET ROLE;

-- ── 2. RLS auf time_offs: Inhaber vs. Mitarbeiter (eigen vs. Kollege) vs. Fremd-Mandant ─────
INSERT INTO public.time_offs(id, employee_id, owner_id, business_id, start_date, end_date, type, reason) VALUES
  ('d1000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001',
   'a1000000-0000-4000-8000-000000000001', now(), now() + interval '1 day', 'krank', 'Vertraulicher Grund'),
  ('d1000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
   'a1000000-0000-4000-8000-000000000001', now(), now() + interval '1 day', 'urlaub', 'Eigener Urlaub');

SET LOCAL ROLE authenticated;
-- Mitarbeiter A2 sieht NUR die eigene Zeile, KEINE Kollegenzeile, darf NICHT schreiben
SELECT pg_temp.als('10000000-0000-4000-8000-000000000002');
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.time_offs;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: Mitarbeiter sah % Zeilen statt 1', n; END IF;
  IF EXISTS (SELECT 1 FROM public.time_offs WHERE employee_id = '10000000-0000-4000-8000-000000000003') THEN
    RAISE EXCEPTION 'FAIL: Mitarbeiter sah Kollegenzeile';
  END IF;
  BEGIN
    INSERT INTO public.time_offs(employee_id, owner_id, start_date, end_date, type)
    VALUES ('10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', now(), now(), 'abwesend');
    RAISE EXCEPTION 'FAIL: Mitarbeiter durfte direkt in time_offs schreiben';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  DELETE FROM public.time_offs WHERE id = 'd1000000-0000-4000-8000-000000000002';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: Mitarbeiter durfte time_offs löschen'; END IF;
  RAISE NOTICE 'PASS 3: time_offs RLS sperrt Kollegen-Lesen und Mitarbeiter-Schreiben';
END $$;

-- Inhaber A darf fremden Standort/fremden owner_id NICHT einschleusen (WITH CHECK)
SELECT pg_temp.als('10000000-0000-4000-8000-000000000001');
DO $$
BEGIN
  IF (SELECT count(*) FROM public.time_offs) <> 2 THEN RAISE EXCEPTION 'FAIL: Inhaber sieht eigene Zeilen nicht'; END IF;
  BEGIN
    INSERT INTO public.time_offs(employee_id, owner_id, business_id, start_date, end_date, type)
    VALUES ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', NULL, now(), now(), 'urlaub');
    RAISE EXCEPTION 'FAIL: fremder owner_id erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.time_offs(employee_id, owner_id, business_id, start_date, end_date, type)
    VALUES ('10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', now(), now(), 'urlaub');
    RAISE EXCEPTION 'FAIL: fremde business_id erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS 4: time_offs_owner_all WITH CHECK schützt owner_id und business_id';
END $$;

-- Fremder Inhaber B sieht 0 Zeilen von A
SELECT pg_temp.als('20000000-0000-4000-8000-000000000001');
DO $$
BEGIN
  IF (SELECT count(*) FROM public.time_offs) <> 0 THEN RAISE EXCEPTION 'FAIL: fremder Mandant sieht time_offs'; END IF;
  RAISE NOTICE 'PASS 5: Mandantengrenze time_offs intakt';
END $$;
RESET ROLE;

-- Mit der Härtung (db/entwuerfe/ausfall_melden_haertung.sql) lehnt die Funktion einen schon abgedeckten Tag ab (AUSFALL_SCHON_ABWESEND, eigener Test in
-- ausfall_melden_haertung.test.sql). Die RLS-Fixture oben belegt Ziel A1 heute → für Teil 3 entfernen.
DELETE FROM public.time_offs WHERE id IN ('d1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000002');

-- ── 3. Atomare Funktion als service_role: alle Negativ- und Positivfälle ────────────────────
SET LOCAL ROLE service_role;
DO $$
DECLARE
  v_heute date := (now() AT TIME ZONE 'Europe/Berlin')::date;
  v_res   jsonb;
  v_row   record;
  v_log   record;
BEGIN
  -- 3a. Selbstmeldung abgelehnt
  BEGIN
    PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: Selbstmeldung erlaubt';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'AUSFALL_SELBSTMELDUNG' THEN RAISE; END IF;
  END;

  -- 3b. Inhaber ist kein Ziel (V1)
  BEGIN
    PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: Inhaber als Ziel erlaubt';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'AUSFALL_INHABER_KEIN_ZIEL' THEN RAISE; END IF;
  END;

  -- 3c. Fremder Mandant abgelehnt
  BEGIN
    PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: fremder Mandant erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'AUSFALL_FREMDE_PRAXIS' THEN RAISE; END IF;
  END;

  -- 3d. Ziel ohne Standort abgelehnt
  BEGIN
    PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000005', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: Ziel ohne Standort erlaubt';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'AUSFALL_OHNE_STANDORT' THEN RAISE; END IF;
  END;

  -- 3e. Ziel inaktiv abgelehnt
  BEGIN
    PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000006', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: inaktives Ziel erlaubt';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'AUSFALL_ZIEL_INAKTIV' THEN RAISE; END IF;
  END;

  -- 3f. Ziel ausgetreten abgelehnt
  BEGIN
    PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000007', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: ausgetretenes Ziel erlaubt';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'AUSFALL_ZIEL_AUSGETRETEN' THEN RAISE; END IF;
  END;

  -- 3g. Melder mit Recht nur an 1 von 2 Standorten abgelehnt
  BEGIN
    PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000003', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: Teil-Standortrecht erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'AUSFALL_RECHT_FEHLT' THEN RAISE; END IF;
  END;

  -- 3h. Gruppenrecht reicht NICHT (nur Einzelfreigabe in employee_scope_overrides!)
  BEGIN
    PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000003', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: Gruppenfreigabe erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'AUSFALL_RECHT_FEHLT' THEN RAISE; END IF;
  END;

  -- 3i. Falscher Tag (weder heute noch naechster_tag) abgelehnt
  BEGIN
    PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', v_heute + 3, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: unzulässiger Tag erlaubt';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'AUSFALL_TAG_UNGUELTIG' THEN RAISE; END IF;
  END;

  RAISE NOTICE 'PASS 6: Alle 9 Negativfälle der DB-Funktion abgelehnt';

  -- 3j. Positivfall: Melder A (Einzelfreigabe an beiden Standorten) meldet Ziel A1 für heute
  v_res := public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', v_heute, v_heute, v_heute + 1);

  SELECT * INTO v_row FROM public.time_offs WHERE id = (v_res ->> 'id')::uuid;
  IF v_row.type <> 'abwesend' OR v_row.reason IS NOT NULL OR v_row.note IS NOT NULL
     OR v_row.gemeldet_von <> '10000000-0000-4000-8000-000000000002' OR v_row.gemeldet_am IS NULL THEN
    RAISE EXCEPTION 'FAIL: time_offs-Zeile falsch befüllt';
  END IF;

  SELECT * INTO v_log FROM public.data_access_log WHERE resource = 'ausfall_melden' AND resource_id = v_row.id::text;
  IF NOT FOUND OR v_log.action <> 'INSERT' OR v_log.ip IS NOT NULL OR v_log.user_agent IS NOT NULL
     OR (v_log.metadata ? 'reason') OR (v_log.metadata ? 'type') OR (v_log.metadata ? 'name')
     OR (v_log.metadata ->> 'betroffener_id') <> '10000000-0000-4000-8000-000000000003'
     OR (v_log.metadata ->> 'zieltag') <> v_heute::text THEN
    RAISE EXCEPTION 'FAIL: data_access_log unvollständig oder datenreich';
  END IF;
  RAISE NOTICE 'PASS 7: Positivfall atomar + datensparsam in time_offs und data_access_log';

  -- 3k. Wiederholungssperre gilt AUCH nach Löschen des time_offs-Eintrags!
  DELETE FROM public.time_offs WHERE id = v_row.id;
  BEGIN
    PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', v_heute, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: Wiederholung nach Löschen erlaubt';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM <> 'AUSFALL_WIEDERHOLUNG_GESPERRT' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS 8: Wiederholungssperre aus Protokoll bleibt nach Löschen wirksam';

  -- 3l. Nach Inhaber-Freigabe (SPERRE_AUFGEHOBEN) wieder möglich. Zeitstempel clock_timestamp(): im Test liegt
  -- alles in EINER Transaktion, now() wäre älter als die Meldung (im Betrieb getrennte Anfragen).
  INSERT INTO public.data_access_log(occurred_at, user_id, owner_id, method, path, resource, action, metadata)
  VALUES (clock_timestamp(), '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'API', '/api/ausfall-melden/sperre-aufheben',
          'ausfall_melden', 'SPERRE_AUFGEHOBEN', jsonb_build_object('betroffener_id', '10000000-0000-4000-8000-000000000003', 'zieltag', v_heute::text));
  v_res := public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', v_heute, v_heute, v_heute + 1);
  IF (v_res ->> 'id') IS NULL THEN RAISE EXCEPTION 'FAIL: Meldung nach Sperre-Aufhebung fehlgeschlagen'; END IF;
  RAISE NOTICE 'PASS 9: Meldung nach Inhaber-Sperre-Aufhebung erfolgreich';

  -- 3m. 24h-Melder-Limit (5 Meldungen in 24h) greift beim 6. Versuch
  INSERT INTO public.data_access_log(user_id, owner_id, method, path, resource, action, metadata)
  SELECT '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
         'DB', 'db://ausfall_melden', 'ausfall_melden', 'INSERT',
         jsonb_build_object('betroffener_id', '10000000-0000-4000-8000-000000000004', 'zieltag', (v_heute + g)::text)
    FROM generate_series(10, 13) g;
  BEGIN
    PERFORM public.ausfall_melden_speichern('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003', v_heute + 1, v_heute, v_heute + 1);
    RAISE EXCEPTION 'FAIL: 24h-Melder-Limit überschritten erlaubt';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'AUSFALL_LIMIT_MELDER' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS 10: 24h-Melder-Limit (5) greift zuverlässig';
END $$;
RESET ROLE;

ROLLBACK;
