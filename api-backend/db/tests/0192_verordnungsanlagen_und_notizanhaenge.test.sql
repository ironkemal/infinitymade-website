-- Nachweis fuer 0192_verordnungsanlagen_und_notizanhaenge.sql.
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL storage.allow_delete_query = 'true';   -- wie storage-api; im Stub ohne Wirkung

-- a = Inhaber, b = fremder Inhaber, c = Kollege mit 'notes', e = Kollege ohne 'notes', f = Kollege mit 'notes', deaktiviert.
CREATE FUNCTION pg_temp.k(kurz text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('92000000-0000-4000-8000-00000000000' || kurz)::uuid $$;
CREATE FUNCTION pg_temp.pfad(datei text, praxis text DEFAULT 'a') RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT pg_temp.k(praxis) || '/' || datei $$;
INSERT INTO auth.users(id) SELECT pg_temp.k(x) FROM unnest(ARRAY['a','b','c','e','f']) x;
INSERT INTO public.profiles(id, role, owner_id, is_active)
  SELECT pg_temp.k(x), CASE WHEN x IN ('a','b') THEN 'owner' ELSE 'employee' END, CASE WHEN x IN ('c','e','f') THEN pg_temp.k('a') END, x <> 'f'
    FROM unnest(ARRAY['a','b','c','e','f']) x
ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, owner_id = EXCLUDED.owner_id, is_active = EXCLUDED.is_active;
INSERT INTO public.businesses(id, owner_id, business_name, is_default) VALUES ('92100000-0000-4000-8000-000000000001', pg_temp.k('a'), 'T0192', true) ON CONFLICT DO NOTHING;
INSERT INTO public.employee_scope_overrides(employee_id, business_id, module, has_access)
  SELECT pg_temp.k(x), b.id, 'notes', x <> 'e' FROM unnest(ARRAY['c','e','f']) x, public.businesses b WHERE b.owner_id = pg_temp.k('a') AND b.is_default;
INSERT INTO public.leads(id, owner_id, title, last_name) VALUES ('92200000-0000-4000-8000-000000000001', pg_temp.k('a'), 'Eins', 'T0192');
INSERT INTO public.prescriptions(id, owner_id, patient_id, status, rezeptart, therapie_bereich, anzahl_einheiten, ausstellungsdatum)
  SELECT ('92500000-0000-4000-8000-00000000000' || n)::uuid, pg_temp.k('a'), '92200000-0000-4000-8000-000000000001', 'confirmed', 'kassen', 'podologie', 6, current_date FROM generate_series(1,2) n;

CREATE TEMP TABLE erg(fall text PRIMARY KEY, ok boolean NOT NULL, detail text);
GRANT ALL ON erg TO authenticated, service_role;
CREATE FUNCTION pg_temp.fall(p_fall text, p_ist text, p_soll text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO erg VALUES (p_fall, p_ist IS NOT DISTINCT FROM p_soll, p_ist);
  IF p_ist IS NOT DISTINCT FROM p_soll THEN RAISE NOTICE 'PASS: %', p_fall;
  ELSE RAISE NOTICE 'FAIL: % — ist %, soll %', p_fall, p_ist, p_soll; END IF;
END $$;
CREATE FUNCTION pg_temp.als(kurz text) RETURNS text LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', pg_temp.k(kurz)::text, true) $$;
CREATE FUNCTION pg_temp.tu(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN EXECUTE p_sql; GET DIAGNOSTICS n = ROW_COUNT; RETURN 'zeilen=' || n;
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || CASE WHEN SQLERRM ~ '^[A-Z_]+$' THEN ':' || SQLERRM ELSE '' END; END $$;
-- Welche Dateien sieht das Konto?
CREATE FUNCTION pg_temp.sicht(kurz text) RETURNS text LANGUAGE plpgsql VOLATILE AS $$
DECLARE t text; BEGIN PERFORM pg_temp.als(kurz);
  SELECT coalesce(string_agg(split_part(name,'/',2), ',' ORDER BY name COLLATE "C"), '') INTO t FROM storage.objects WHERE bucket_id = 'patient-documents'; RETURN t; END $$;

SELECT pg_temp.fall('01 Client ohne UPDATE/DELETE/TRUNCATE', (SELECT string_agg(has_table_privilege(r, 'public.prescription_documents', p)::text, ',') FROM unnest(ARRAY['anon','authenticated']) r, unnest(ARRAY['UPDATE','DELETE','TRUNCATE']) p), 'false,false,false,false,false,false');
SELECT pg_temp.fall('02 authenticated liest und legt an', concat_ws('/', has_table_privilege('authenticated','public.prescription_documents','SELECT'), has_table_privilege('authenticated','public.prescription_documents','INSERT')), 't/t');
SELECT pg_temp.fall('02b anon ohne Rechte an der Tabelle', (SELECT string_agg(has_table_privilege('anon', 'public.prescription_documents', p)::text, ',') FROM unnest(ARRAY['SELECT','INSERT']) p), 'false,false');
SELECT pg_temp.fall('03 anon darf die Funktion nicht', has_function_privilege('anon','public.patientendatei_lesbar(text)','EXECUTE')::text, 'false');
SELECT pg_temp.fall('04 SELECT-Riegel ist RESTRICTIVE', (SELECT permissive || '/' || cmd FROM pg_policies WHERE schemaname='storage' AND policyname='patientendatei_notizrecht_lesen'), 'RESTRICTIVE/SELECT');

-- Hochladen und Eintragen als Kollege mit Recht
SET LOCAL ROLE authenticated;
SELECT pg_temp.als('c');
INSERT INTO storage.objects(bucket_id, name) SELECT 'patient-documents', pg_temp.pfad(d) FROM unnest(ARRAY['akte.pdf','befreiung.pdf','einwilligung.png','formular.pdf','lose.pdf','nachweis.pdf','notiz.png','notiz-weg.png']) d;
INSERT INTO public.behandlungsnotizen(id, owner_id, lead_id, datum, text)
  VALUES ('92300000-0000-4000-8000-000000000001', pg_temp.k('a'), '92200000-0000-4000-8000-000000000001', DATE '2026-12-01', 'x');
INSERT INTO public.patient_dokumente(owner_id, lead_id, kategorie, storage_path, dateiname, mime_type, groesse_bytes, datei_sha256, notiz_id)
  SELECT pg_temp.k('a'), '92200000-0000-4000-8000-000000000001', 'foto', pg_temp.pfad(d), d, 'application/pdf', 5, repeat('a',64),
         CASE WHEN d LIKE 'notiz%' THEN '92300000-0000-4000-8000-000000000001'::uuid END FROM unnest(ARRAY['akte.pdf','notiz.png','notiz-weg.png']) d;
UPDATE public.patient_dokumente SET geloescht_at = now(), loeschgrund = 'Test' WHERE storage_path = pg_temp.pfad('notiz-weg.png');
INSERT INTO public.patient_consents(owner_id, patient_id, consent_type, text_version, text_sha256, text_snapshot, signature_path)
  VALUES (pg_temp.k('a'), '92200000-0000-4000-8000-000000000001', 'datenschutz', 'v1', repeat('a',64), 'x', pg_temp.pfad('einwilligung.png'));
INSERT INTO public.praxis_formulare(owner_id, titel, storage_path, pdf_sha256) VALUES (pg_temp.k('a'), 'T', pg_temp.pfad('formular.pdf'), repeat('a',64));
INSERT INTO public.zuzahlung_befreiung(owner_id, patient_id, jahr, befreit_ab, beleg_url)
  VALUES (pg_temp.k('a'), '92200000-0000-4000-8000-000000000001', 2026, DATE '2026-01-01', pg_temp.pfad('befreiung.pdf'));

-- (1) Anlagen zur Verordnung
SELECT pg_temp.als('e');
SELECT pg_temp.fall('10 Kollege ohne notes legt Anlage an', pg_temp.tu(format('INSERT INTO public.prescription_documents(owner_id,prescription_id,art,storage_path) VALUES (%L,%L,''lhb_genehmigung'',%L)', pg_temp.k('a'), '92500000-0000-4000-8000-000000000001', pg_temp.pfad('nachweis.pdf'))), 'zeilen=1');
SELECT pg_temp.fall('11 ' || w || ' liest Anlage', left(pg_temp.als(w),0) || pg_temp.tu('SELECT id FROM public.prescription_documents'), CASE w WHEN 'b' THEN 'zeilen=0' ELSE 'zeilen=1' END) FROM unnest(ARRAY['a','c','e','b']) w;
SELECT pg_temp.fall('12 ' || w || ' löscht Anlage nicht', left(pg_temp.als(w),0) || pg_temp.tu('DELETE FROM public.prescription_documents'), '42501') FROM unnest(ARRAY['a','c']) w;
SELECT pg_temp.fall('13 ' || w || ' ändert Pfad nicht', left(pg_temp.als(w),0) || pg_temp.tu('UPDATE public.prescription_documents SET storage_path = ''x'''), '42501') FROM unnest(ARRAY['a','c']) w;
SELECT pg_temp.fall('14 fremde Praxis legt nicht an', left(pg_temp.als('b'),0) || pg_temp.tu(format('INSERT INTO public.prescription_documents(owner_id,prescription_id,storage_path) VALUES (%L,%L,''x'')', pg_temp.k('a'), '92500000-0000-4000-8000-000000000001')), '42501');
-- b versucht, an die Verordnung von a eine eigene Zeile zu hängen (würde deren Löschen blockieren)
SELECT pg_temp.fall('14b eigene Zeile an fremder Verordnung', left(pg_temp.als('b'),0) || pg_temp.tu(format('INSERT INTO public.prescription_documents(owner_id,prescription_id,storage_path) VALUES (%L,%L,%L)', pg_temp.k('b'), '92500000-0000-4000-8000-000000000002', pg_temp.pfad('x.pdf','b'))), '42501');
SELECT pg_temp.fall('15 ' || w || ' löscht Verordnung mit Anlage nicht', left(pg_temp.als(w),0) || pg_temp.tu('DELETE FROM public.prescriptions WHERE id = ''92500000-0000-4000-8000-000000000001'''), '42501:BELEG_UNLOESCHBAR') FROM unnest(ARRAY['a','c']) w;
SELECT pg_temp.als('a');
SELECT pg_temp.fall('16 Verordnung ohne Anlage wie bisher löschbar', pg_temp.tu('DELETE FROM public.prescriptions WHERE id = ''92500000-0000-4000-8000-000000000002'''), 'zeilen=1');
SELECT pg_temp.fall('17 Datei der Anlage bleibt', pg_temp.tu(format('DELETE FROM storage.objects WHERE name=%L', pg_temp.pfad('nachweis.pdf'))), 'zeilen=0');
RESET ROLE;
-- Auch mit Tabellenrecht (z. B. späterer GRANT) hält der Trigger
GRANT UPDATE, DELETE ON public.prescription_documents TO authenticated;
CREATE POLICY t0192 ON public.prescription_documents FOR ALL TO authenticated USING (true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('18 Trigger hält auch mit Tabellenrecht', pg_temp.tu('DELETE FROM public.prescription_documents') || ' ' || pg_temp.tu('UPDATE public.prescription_documents SET art = ''sonstiges'''), '42501:BELEG_UNLOESCHBAR 42501:BELEG_UNVERAENDERBAR');
RESET ROLE;
DROP POLICY t0192 ON public.prescription_documents;
REVOKE UPDATE, DELETE ON public.prescription_documents FROM authenticated;

-- (2) Anhänge der Behandlungsdokumentation
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('20 Inhaber sieht alles', pg_temp.sicht('a'), 'akte.pdf,befreiung.pdf,einwilligung.png,formular.pdf,lose.pdf,nachweis.pdf,notiz-weg.png,notiz.png');
SELECT pg_temp.fall('21 mit notes: alles', pg_temp.sicht('c'), 'akte.pdf,befreiung.pdf,einwilligung.png,formular.pdf,lose.pdf,nachweis.pdf,notiz-weg.png,notiz.png');
SELECT pg_temp.fall('22 ohne notes: alles außer Notizanhängen', pg_temp.sicht('e'), 'akte.pdf,befreiung.pdf,einwilligung.png,formular.pdf,lose.pdf,nachweis.pdf');
SELECT pg_temp.fall('23 deaktiviert: keine Notizanhänge', pg_temp.sicht('f'), 'akte.pdf,befreiung.pdf,einwilligung.png,formular.pdf,lose.pdf,nachweis.pdf');
SELECT pg_temp.fall('24 fremde Praxis: nichts', pg_temp.sicht('b'), '');
SELECT pg_temp.fall('25 fremder Pfad verrät nichts', concat_ws('/', public.patientendatei_lesbar(pg_temp.pfad('notiz.png')), public.patientendatei_lesbar(pg_temp.pfad('gibt-es-nicht'))), 't/t');
SELECT pg_temp.als('e');
SELECT pg_temp.fall('26 ohne notes: Hochladen und Aufräumen', pg_temp.tu(format('INSERT INTO storage.objects(bucket_id,name) VALUES (''patient-documents'',%L)', pg_temp.pfad('neu.pdf'))) || pg_temp.tu(format('DELETE FROM storage.objects WHERE name=%L', pg_temp.pfad('neu.pdf'))), 'zeilen=1zeilen=1');
-- Ordner notizen/: schon vor dem Eintrag gesperrt
SELECT pg_temp.fall('28 Ordner notizen ohne Zeile: ' || w, left(pg_temp.als(w),0) || public.patientendatei_lesbar(pg_temp.pfad('p1/notizen/u.png'))::text, CASE w WHEN 'e' THEN 'false' ELSE 'true' END) FROM unnest(ARRAY['a','c','e','b']) w;
SELECT pg_temp.als('e');
SELECT pg_temp.fall('27 andere Buckets unverändert', pg_temp.tu(format('INSERT INTO storage.objects(bucket_id,name) VALUES (''avatars'',%L)', pg_temp.k('e') || '/av.png')) || pg_temp.tu(format('SELECT 1 FROM storage.objects WHERE name=%L', pg_temp.k('e') || '/av.png')), 'zeilen=1zeilen=1');
RESET ROLE;

-- Backend (Fristlöschung) bleibt unberührt
SET LOCAL ROLE service_role;
SELECT pg_temp.fall('30 service_role sieht und löscht', pg_temp.tu(format('SELECT 1 FROM storage.objects WHERE name=%L', pg_temp.pfad('notiz.png'))) || pg_temp.tu('UPDATE public.prescription_documents SET notiz = ''x'' WHERE owner_id = pg_temp.k(''a'')') || pg_temp.tu('DELETE FROM public.prescription_documents WHERE owner_id = pg_temp.k(''a'')'), 'zeilen=1zeilen=1zeilen=1');
RESET ROLE;

-- (3) Dateipfade
SELECT pg_temp.fall('40 sieben Pfad-CHECKs', (SELECT count(*)::text FROM pg_constraint WHERE conname LIKE '%\_ordner\_check' AND contype = 'c' AND connamespace = 'public'::regnamespace), '7');
SELECT pg_temp.fall('40b überall dieselbe Regel', (SELECT count(DISTINCT replace(pg_get_constraintdef(c.oid), a.attname, 'X'))::text FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey) AND a.attname <> 'owner_id' WHERE c.conname LIKE '%\_ordner\_check' AND c.connamespace = 'public'::regnamespace), '1');
INSERT INTO public.prescriptions(id, owner_id, patient_id, status, rezeptart, therapie_bereich, anzahl_einheiten, ausstellungsdatum)
  VALUES ('92500000-0000-4000-8000-000000000003', pg_temp.k('a'), '92200000-0000-4000-8000-000000000001', 'confirmed', 'kassen', 'podologie', 6, current_date);
SELECT pg_temp.fall('41 ' || n || ' abgelehnt', pg_temp.tu(format('UPDATE public.prescriptions SET image_storage_path = %L WHERE id = ''92500000-0000-4000-8000-000000000003''', w)), '23514')
  FROM (VALUES ('Punktpunkt', pg_temp.pfad('../x')), ('Punkt', pg_temp.pfad('./x')), ('kodiert', pg_temp.pfad('%2e%2e/x')), ('Backslash', pg_temp.pfad('..\x')), ('Fragezeichen', pg_temp.pfad('x?y')), ('Raute', pg_temp.pfad('x#y')),
               ('Zeilenumbruch', pg_temp.pfad(E'x\ny')), ('Doppelstrich', pg_temp.pfad('/x')), ('Ende', pg_temp.pfad('x/..')), ('fremde Praxis', pg_temp.pfad('x','b')), ('URL', 'https://x/y'), ('leer', '')) v(n, w);
SELECT pg_temp.fall('42 üblicher Pfad und NULL erlaubt', pg_temp.tu(format('UPDATE public.prescriptions SET image_storage_path = %L WHERE id = ''92500000-0000-4000-8000-000000000003''', pg_temp.pfad('p/17 Befund..(1)_ä.jpg'))) || pg_temp.tu('UPDATE public.prescriptions SET image_storage_path = NULL WHERE id = ''92500000-0000-4000-8000-000000000003'''), 'zeilen=1zeilen=1');
SET LOCAL ROLE authenticated;
SELECT pg_temp.als('a');
SELECT pg_temp.fall('43 Client: Befreiung', pg_temp.tu(format('UPDATE public.zuzahlung_befreiung SET beleg_url = %L', pg_temp.pfad('../x'))), '23514');
SELECT pg_temp.fall('44 Client: Anlage', pg_temp.tu(format('INSERT INTO public.prescription_documents(owner_id,prescription_id,storage_path) VALUES (%L,%L,%L)', pg_temp.k('a'), '92500000-0000-4000-8000-000000000003', pg_temp.pfad('../x'))), '23514');
RESET ROLE;

DO $$ DECLARE n int; BEGIN SELECT count(*) INTO n FROM erg WHERE NOT ok; IF n > 0 THEN RAISE EXCEPTION '% Fälle rot', n; END IF; END $$;
ROLLBACK;
