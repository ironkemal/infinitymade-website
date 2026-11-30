-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles in einer Transaktion mit ROLLBACK. Angriffe laufen als echte Rolle.
\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA probe138;
GRANT USAGE ON SCHEMA probe138 TO PUBLIC;

CREATE FUNCTION probe138.ok(wert boolean, name text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF wert IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', name; END IF;
  RAISE NOTICE 'PASS: %', name;
END $$;

-- Erwartet genau diesen SQLSTATE. Keine Antwort darf den Inhalt der Zeile nennen. Gibt die Meldung zurueck.
CREATE FUNCTION probe138.abgewiesen(befehl text, sqlstate_soll text, name text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE m text; d text; h text; c text;
BEGIN
  BEGIN
    EXECUTE befehl;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS m = MESSAGE_TEXT, d = PG_EXCEPTION_DETAIL, h = PG_EXCEPTION_HINT, c = RETURNED_SQLSTATE;
    IF c <> sqlstate_soll THEN RAISE EXCEPTION 'FAIL: % — erwartet %, war % (%)', name, sqlstate_soll, c, m; END IF;
    IF concat(m, d, h) LIKE '%GEHEIM%' THEN RAISE EXCEPTION 'FAIL: % — Meldung nennt den Inhalt', name; END IF;
    RAISE NOTICE 'PASS: %', name;
    RETURN m;
  END;
  RAISE EXCEPTION 'FAIL: % — wurde angenommen', name;
END $$;

-- Ein INSERT als Text, mit einzelnen Abweichungen.
CREATE FUNCTION probe138.zeile(id text, abweichung jsonb DEFAULT '{}') RETURNS text LANGUAGE sql AS $$
  SELECT format('INSERT INTO public.anamnese_beschwerden (%s) SELECT %s FROM jsonb_populate_record(NULL::public.anamnese_beschwerden, %L::jsonb)',
    string_agg(quote_ident(k), ','), string_agg(quote_ident(k), ','), z)
  FROM (SELECT jsonb_build_object('id', id, 'owner_id', 'a1380000-0000-4000-8000-000000000001',
      'lead_id', 'a1380000-0000-4000-8000-000000000011', 'beschwerde_id', 'a1380000-0000-4000-8000-0000000000b1',
      'art', 'angaben', 'datum', '2026-01-10', 'daten', '{"hauptbeschwerde":"GEHEIM"}'::jsonb, 'quelle', 'praxis') || abweichung AS z) q,
    jsonb_object_keys(z) k GROUP BY z $$;

CREATE FUNCTION probe138.als(nutzer text, rolle text DEFAULT 'authenticated') RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', CASE WHEN nutzer IS NULL THEN '' ELSE json_build_object('sub', nutzer, 'role', rolle)::text END, true);
  PERFORM set_config('request.jwt.claim.sub', coalesce(nutzer, ''), true);
END $$;

-- Mandant A (Inhaber 01, Mitarbeiter 02, Patienten 11/12), Mandant B (Inhaber 05, Patient 15, Standort 25)
INSERT INTO auth.users(id) VALUES ('a1380000-0000-4000-8000-000000000001'), ('a1380000-0000-4000-8000-000000000002'), ('a1380000-0000-4000-8000-000000000005');
INSERT INTO public.profiles(id, is_active, role) VALUES
  ('a1380000-0000-4000-8000-000000000001', true, 'owner'), ('a1380000-0000-4000-8000-000000000002', true, 'owner'),
  ('a1380000-0000-4000-8000-000000000005', true, 'owner')
  ON CONFLICT (id) DO UPDATE SET is_active = EXCLUDED.is_active, role = EXCLUDED.role;
UPDATE public.profiles SET role = 'employee', owner_id = 'a1380000-0000-4000-8000-000000000001' WHERE id = 'a1380000-0000-4000-8000-000000000002';
INSERT INTO public.leads(id, owner_id, title) VALUES
  ('a1380000-0000-4000-8000-000000000011', 'a1380000-0000-4000-8000-000000000001', 'SYNTH A1'),
  ('a1380000-0000-4000-8000-000000000012', 'a1380000-0000-4000-8000-000000000001', 'SYNTH A2'),
  ('a1380000-0000-4000-8000-000000000015', 'a1380000-0000-4000-8000-000000000005', 'SYNTH B');
INSERT INTO public.businesses(id, owner_id, business_name) VALUES ('a1380000-0000-4000-8000-000000000025', 'a1380000-0000-4000-8000-000000000005', 'SYNTH B');

-- ── Mandant B legt eine eigene Zeile an (Ziel der Angriffe) ──
SELECT probe138.als('a1380000-0000-4000-8000-000000000005');
SET LOCAL ROLE authenticated;
SELECT probe138.zeile('a1380000-0000-4000-8000-0000000000f5', '{"owner_id":"a1380000-0000-4000-8000-000000000005","lead_id":"a1380000-0000-4000-8000-000000000015","quelle":"kiosk"}') AS sql \gset
:sql;
RESET ROLE;

-- ── Mitarbeiter von A: normaler Weg ──
SELECT probe138.als('a1380000-0000-4000-8000-000000000002');
SET LOCAL ROLE authenticated;
SELECT probe138.zeile('a1380000-0000-4000-8000-0000000000e1', '{"created_by":"a1380000-0000-4000-8000-000000000001","geprueft_von":"a1380000-0000-4000-8000-000000000005","geprueft_am":"2001-01-01T00:00:00Z","created_at":"2001-01-01T00:00:00Z"}') AS sql \gset
:sql;
SELECT probe138.ok(created_by = 'a1380000-0000-4000-8000-000000000002' AND geprueft_von = created_by
    AND created_at > now() - interval '1 hour' AND geprueft_am > now() - interval '1 hour', 'Praxis: Ersteller, Pruefer und Zeiten kommen vom Server')
  FROM public.anamnese_beschwerden WHERE id = 'a1380000-0000-4000-8000-0000000000e1';
SELECT probe138.zeile('a1380000-0000-4000-8000-0000000000e2', '{"quelle":"kiosk","geprueft_am":"2001-01-01T00:00:00Z","geprueft_von":"a1380000-0000-4000-8000-000000000002"}') AS sql \gset
:sql;
SELECT probe138.ok(geprueft_am IS NULL AND geprueft_von IS NULL, 'Kiosk: bleibt ungeprueft, auch mit mitgeschicktem Pruefvermerk')
  FROM public.anamnese_beschwerden WHERE id = 'a1380000-0000-4000-8000-0000000000e2';
SELECT probe138.zeile('a1380000-0000-4000-8000-0000000000e3', '{"datum":"2020-05-01","ersetzt":"a1380000-0000-4000-8000-0000000000e1","daten":{"schmerz_skala":0}}') AS sql \gset
:sql;
SELECT probe138.ok(count(*) = 3, 'Nachtrag, Berichtigung und bewusste 0 sind erlaubt; alle Zeilen bleiben') FROM public.anamnese_beschwerden;

-- Dublette und geaenderter Inhalt unter derselben id
SELECT probe138.abgewiesen(probe138.zeile('a1380000-0000-4000-8000-0000000000e1'), '23505', 'gleiche id erneut gesendet: keine Dublette');
SELECT probe138.abgewiesen(probe138.zeile('a1380000-0000-4000-8000-0000000000e1', '{"daten":{"hauptbeschwerde":"GEHEIM anders"}}'), '23505', 'gleiche id mit anderem Inhalt: nichts wird still ueberschrieben');
SELECT probe138.ok(daten ->> 'hauptbeschwerde' = 'GEHEIM', 'urspruenglicher Inhalt unveraendert') FROM public.anamnese_beschwerden WHERE id = 'a1380000-0000-4000-8000-0000000000e1';

-- Unveraenderlichkeit
SELECT probe138.abgewiesen(format('UPDATE public.anamnese_beschwerden SET %s', f), '42501', 'kein Recht: UPDATE ' || f)
  FROM unnest(ARRAY['daten=''{}''', 'datum=''2020-01-01''', 'quelle=''praxis''', 'created_by=NULL', 'lead_id=lead_id', 'ersetzt=NULL', 'owner_id=owner_id']) f;
SELECT probe138.abgewiesen('DELETE FROM public.anamnese_beschwerden', '42501', 'authenticated: kein DELETE');
SELECT probe138.abgewiesen('TRUNCATE public.anamnese_beschwerden', '42501', 'authenticated: kein TRUNCATE');

-- Pruefen: einmal, mit Server-Werten
SELECT probe138.abgewiesen('UPDATE public.anamnese_beschwerden SET geprueft_am = NULL WHERE id = ''a1380000-0000-4000-8000-0000000000e1''', '23514', 'Pruefvermerk laesst sich nicht entfernen');
UPDATE public.anamnese_beschwerden SET geprueft_am = '2001-01-01', geprueft_von = 'a1380000-0000-4000-8000-000000000005' WHERE id = 'a1380000-0000-4000-8000-0000000000e2';
SELECT probe138.ok(geprueft_von = 'a1380000-0000-4000-8000-000000000002' AND geprueft_am > now() - interval '1 hour', 'Pruefen: Person und Zeit kommen vom Server')
  FROM public.anamnese_beschwerden WHERE id = 'a1380000-0000-4000-8000-0000000000e2';
SELECT probe138.abgewiesen('UPDATE public.anamnese_beschwerden SET geprueft_am = now() WHERE id = ''a1380000-0000-4000-8000-0000000000e2''', '23514', 'zweites Pruefen abgewiesen');

-- Mandantengrenze
SELECT probe138.ok(count(*) = 0, 'A sieht keine Zeile von B') FROM public.anamnese_beschwerden WHERE owner_id = 'a1380000-0000-4000-8000-000000000005';
WITH u AS (UPDATE public.anamnese_beschwerden SET geprueft_am = now() WHERE id = 'a1380000-0000-4000-8000-0000000000f5' RETURNING 1)
  SELECT probe138.ok(count(*) = 0, 'A kann keine Zeile von B pruefen') FROM u;
SELECT probe138.abgewiesen(probe138.zeile('a1380000-0000-4000-8000-0000000000d1', '{"owner_id":"a1380000-0000-4000-8000-000000000005","lead_id":"a1380000-0000-4000-8000-000000000015"}'), '23514', 'A kann nicht fuer B schreiben (Patient von B nicht sichtbar)');
SELECT probe138.ok(
  probe138.abgewiesen(probe138.zeile('a1380000-0000-4000-8000-0000000000d2', '{"lead_id":"a1380000-0000-4000-8000-000000000015"}'), '23514', 'Patient von B abgewiesen')
  = probe138.abgewiesen(probe138.zeile('a1380000-0000-4000-8000-0000000000d2', '{"lead_id":"a1380000-0000-4000-8000-0000000000ff"}'), '23514', 'unbekannter Patient abgewiesen'), 'Patient: fremd und unbekannt gleich');
SELECT probe138.ok(
  probe138.abgewiesen(probe138.zeile('a1380000-0000-4000-8000-0000000000d3', '{"business_id":"a1380000-0000-4000-8000-000000000025"}'), '23514', 'Standort von B abgewiesen')
  = probe138.abgewiesen(probe138.zeile('a1380000-0000-4000-8000-0000000000d3', '{"business_id":"a1380000-0000-4000-8000-0000000000ff"}'), '23514', 'unbekannter Standort abgewiesen'), 'Standort: fremd und unbekannt gleich');
SELECT probe138.ok(
  probe138.abgewiesen(probe138.zeile('a1380000-0000-4000-8000-0000000000d4', '{"ersetzt":"a1380000-0000-4000-8000-0000000000f5"}'), '23514', 'Zeile von B (gleiche beschwerde_id) nicht berichtigbar')
  = probe138.abgewiesen(probe138.zeile('a1380000-0000-4000-8000-0000000000d4', '{"ersetzt":"a1380000-0000-4000-8000-0000000000ff"}'), '23514', 'unbekannte Zeile nicht berichtigbar'), 'Berichtigung: fremd und unbekannt gleich');
SELECT probe138.abgewiesen(probe138.zeile('a1380000-0000-4000-8000-0000000000d5', '{"beschwerde_id":"a1380000-0000-4000-8000-0000000000b2","ersetzt":"a1380000-0000-4000-8000-0000000000e1"}'), '23503', 'Berichtigung nur innerhalb derselben Beschwerde');
SELECT probe138.abgewiesen(probe138.zeile('a1380000-0000-4000-8000-0000000000d6', '{"lead_id":"a1380000-0000-4000-8000-000000000012"}'), '23514', 'Beschwerde wandert nicht zu einem anderen Patienten');

-- Berichtigung nur von etwas Vorhandenem: kein Kreis, keine spaetere Zuordnung, nicht sich selbst
SELECT probe138.abgewiesen(
  probe138.zeile('a1380000-0000-4000-8000-0000000000a1', '{"ersetzt":"a1380000-0000-4000-8000-0000000000a2"}')
  || ' UNION ALL ' || substring(probe138.zeile('a1380000-0000-4000-8000-0000000000a2', z) FROM 'SELECT .*'), '23514', 'in einem INSERT abgewiesen: ' || n)
  FROM (VALUES ('{"ersetzt":"a1380000-0000-4000-8000-0000000000a1"}'::jsonb, 'gegenseitig ersetzt'),
               ('{"ersetzt":null,"art":"zuordnung","daten":{"region":"Knie"}}'::jsonb, 'spaetere Zuordnung ersetzt')) v(z, n);
SELECT probe138.abgewiesen(probe138.zeile('a1380000-0000-4000-8000-0000000000a1', '{"ersetzt":"a1380000-0000-4000-8000-0000000000a1"}'), '23514', 'ersetzt nicht sich selbst');

-- Inhalte: abgewiesen, ohne dass die Meldung sie nennt
SELECT probe138.abgewiesen(probe138.zeile('a1380000-0000-4000-8000-0000000000d7', a), '23514', 'ungueltig: ' || left(a::text, 70))
  FROM unnest(ARRAY[
    jsonb_build_object('datum', ((now() AT TIME ZONE 'Europe/Berlin')::date + 1)::text),
    '{"datum":"-infinity"}', '{"datum":"infinity"}', '{"datum":"1899-12-31"}', '{"daten":{"hauptbeschwerde":" "}}',
    '{"art":"GEHEIM"}', '{"quelle":"GEHEIM"}', '{"daten":{}}', '{"daten":[]}', '{"daten":{"unbekannt":"GEHEIM"}}',
    '{"daten":{"hauptbeschwerde":7}}', '{"daten":{"hauptbeschwerde":null}}', '{"daten":{"schmerz_skala":"GEHEIM"}}',
    '{"daten":{"schmerz_skala":11}}', '{"daten":{"schmerz_skala":1.5}}', '{"daten":{"schmerz_skala":-1}}',
    '{"daten":{"rezept_sitzungen":1000}}', '{"daten":{"beschwerde_verlauf":"GEHEIM"}}',
    jsonb_build_object('daten', jsonb_build_object('hauptbeschwerde', 'GEHEIM' || repeat('x', 17000))),
    '{"art":"zuordnung","daten":{"region":" "}}', '{"art":"zuordnung","daten":{"region":"Knie","seite":"GEHEIM"}}',
    '{"art":"status","daten":{"status":"GEHEIM"}}', '{"art":"status","quelle":"kiosk","daten":{"status":"aktiv"}}',
    '{"art":"status","daten":{"status":"aktiv"},"ersetzt":"a1380000-0000-4000-8000-0000000000e1"}'
  ]::jsonb[]) a;
SELECT probe138.abgewiesen(probe138.zeile('a1380000-0000-4000-8000-0000000000d8', jsonb_build_object(f, NULL)), '23514', current_user || ': ' || f || ' NULL abgewiesen, ohne Zeileninhalt')
  FROM unnest(ARRAY['id', 'owner_id', 'lead_id', 'beschwerde_id', 'art', 'datum', 'daten', 'quelle', 'form_version']) f;
SELECT probe138.zeile('a1380000-0000-4000-8000-0000000000c1', jsonb_build_object('datum', (now() AT TIME ZONE 'Europe/Berlin')::date::text)) AS sql \gset
:sql;
SELECT probe138.ok(true, 'heutiges Datum (Berlin) ist erlaubt');
RESET ROLE;

-- ── B sieht und prueft nur Eigenes ──
SELECT probe138.als('a1380000-0000-4000-8000-000000000005');
SET LOCAL ROLE authenticated;
SELECT probe138.ok(count(*) = 1 AND bool_and(owner_id = 'a1380000-0000-4000-8000-000000000005'), 'B sieht nur die eigene Zeile') FROM public.anamnese_beschwerden;
RESET ROLE;

-- ── Nicht angemeldet ──
SELECT probe138.als(NULL);
SET LOCAL ROLE anon;
SELECT probe138.abgewiesen(b, '42501', 'anon: ' || split_part(b, ' ', 1)) FROM unnest(ARRAY[
  'SELECT 1 FROM public.anamnese_beschwerden', 'UPDATE public.anamnese_beschwerden SET geprueft_am = now()',
  'DELETE FROM public.anamnese_beschwerden', 'TRUNCATE public.anamnese_beschwerden',
  'INSERT INTO public.anamnese_beschwerden(id) VALUES (gen_random_uuid())']) b;
RESET ROLE;

-- ── Rollen ohne RLS: dort nennt Postgres bei NOT NULL und CHECK sonst die ganze Zeile ──
SET LOCAL ROLE service_role;
SELECT probe138.abgewiesen(probe138.zeile('a1380000-0000-4000-8000-0000000000d8', jsonb_build_object(f, NULL)), '23514', current_user || ': ' || f || ' NULL abgewiesen, ohne Zeileninhalt')
  FROM unnest(ARRAY['id', 'owner_id', 'lead_id', 'beschwerde_id', 'art', 'datum', 'daten', 'quelle', 'form_version']) f;
RESET ROLE;
SELECT probe138.abgewiesen(probe138.zeile('a1380000-0000-4000-8000-0000000000d8', jsonb_build_object(f, NULL)), '23514', current_user || ': ' || f || ' NULL abgewiesen, ohne Zeileninhalt')
  FROM unnest(ARRAY['id', 'owner_id', 'lead_id', 'beschwerde_id', 'art', 'datum', 'daten', 'quelle', 'form_version']) f;

-- ── Auch mit allen Rechten (postgres): kein Loeschen, kein Umschreiben ──
SELECT probe138.abgewiesen('DELETE FROM public.anamnese_beschwerden', '23514', 'postgres: DELETE gesperrt');
SELECT probe138.abgewiesen('TRUNCATE public.anamnese_beschwerden', '23514', 'postgres: TRUNCATE gesperrt');
SELECT probe138.abgewiesen('UPDATE public.anamnese_beschwerden SET daten = ''{"hauptbeschwerde":"GEHEIM"}'', datum = ''2019-01-01''', '23514', 'postgres: Inhalt unveraenderlich');
SELECT probe138.abgewiesen('DELETE FROM public.leads WHERE id = ''a1380000-0000-4000-8000-000000000011''', '23503', 'Patient mit Beschwerden laesst sich nicht loeschen');
-- ON DELETE SET NULL darf an der Unveraenderlichkeit nicht scheitern.
INSERT INTO public.businesses(id, owner_id, business_name) VALUES ('a1380000-0000-4000-8000-000000000021', 'a1380000-0000-4000-8000-000000000001', 'SYNTH A');
SELECT probe138.zeile('a1380000-0000-4000-8000-0000000000c2', '{"business_id":"a1380000-0000-4000-8000-000000000021"}') AS sql \gset
:sql;
DELETE FROM public.businesses WHERE id = 'a1380000-0000-4000-8000-000000000021';
SELECT probe138.ok(business_id IS NULL AND daten ->> 'hauptbeschwerde' = 'GEHEIM', 'Standort geloescht: Verweis leer, Inhalt bleibt')
  FROM public.anamnese_beschwerden WHERE id = 'a1380000-0000-4000-8000-0000000000c2';

SELECT probe138.ok(count(*) > 0, 'Vorbedingung: Mitarbeiter hat Zeilen angelegt und geprueft')
  FROM public.anamnese_beschwerden WHERE created_by = 'a1380000-0000-4000-8000-000000000002' AND geprueft_von = created_by;
SELECT count(*) AS vorher FROM public.anamnese_beschwerden \gset
DELETE FROM public.profiles WHERE id = 'a1380000-0000-4000-8000-000000000002';
SELECT probe138.ok(count(*) = :vorher AND bool_and(created_by IS DISTINCT FROM 'a1380000-0000-4000-8000-000000000002'
    AND geprueft_von IS DISTINCT FROM 'a1380000-0000-4000-8000-000000000002') AND bool_and(daten <> '{}'::jsonb),
  'Profil geloescht: Verweise leer, alle Zeilen und Inhalte bleiben') FROM public.anamnese_beschwerden;

SELECT probe138.ok(NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE tablename = 'anamnese_beschwerden'), 'nicht in einer Realtime-Publikation');
SELECT probe138.ok(relrowsecurity, 'RLS aktiv') FROM pg_class WHERE oid = 'public.anamnese_beschwerden'::regclass;
SELECT probe138.ok(bool_and(NOT prosecdef AND array_to_string(proconfig, ',') LIKE '%search_path%'
    AND NOT has_function_privilege('anon', oid, 'EXECUTE') AND NOT has_function_privilege('authenticated', oid, 'EXECUTE')) AND count(*) = 3,
  'Triggerfunktionen: kein SECURITY DEFINER, fester search_path, nicht aufrufbar')
  FROM pg_proc WHERE proname LIKE 'anamnese_beschwerden_%';
ROLLBACK;
