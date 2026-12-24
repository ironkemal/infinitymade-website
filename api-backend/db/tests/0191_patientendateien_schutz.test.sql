-- Nachweis fuer 0191_patientendateien_schutz.sql.
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
\set ON_ERROR_STOP on
BEGIN;
-- storage.protect_delete() sperrt direktes DELETE; storage-api setzt denselben Schalter. Im Stub ohne Wirkung.
SET LOCAL storage.allow_delete_query = 'true';

-- a = Inhaber, b = fremder Inhaber, c = Kollege mit 'notes', e = Kollege ohne 'notes'.
CREATE FUNCTION pg_temp.k(kurz text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('91000000-0000-4000-8000-00000000000' || kurz)::uuid $$;
INSERT INTO auth.users(id) SELECT pg_temp.k(x) FROM unnest(ARRAY['a','b','c','e']) x;
INSERT INTO public.profiles(id, role, owner_id, is_active)
  SELECT pg_temp.k(x), CASE WHEN x IN ('a','b') THEN 'owner' ELSE 'employee' END, CASE WHEN x IN ('c','e') THEN pg_temp.k('a') END, true
    FROM unnest(ARRAY['a','b','c','e']) x
ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, owner_id = EXCLUDED.owner_id, is_active = true;
INSERT INTO public.businesses(id, owner_id, business_name, is_default) VALUES ('91100000-0000-4000-8000-000000000001', pg_temp.k('a'), 'T0191', true) ON CONFLICT DO NOTHING;
INSERT INTO public.employee_scope_overrides(employee_id, business_id, module, has_access)
  SELECT pg_temp.k(x), b.id, 'notes', x = 'c' FROM unnest(ARRAY['c','e']) x, public.businesses b WHERE b.owner_id = pg_temp.k('a') AND b.is_default;
INSERT INTO public.leads(id, owner_id, title, last_name) VALUES ('91200000-0000-4000-8000-000000000001', pg_temp.k('a'), 'Eins', 'T0191'),
  ('91200000-0000-4000-8000-000000000002', pg_temp.k('b'), 'Zwei', 'T0191');
INSERT INTO public.prescriptions(id, owner_id, patient_id, status, rezeptart, therapie_bereich, anzahl_einheiten, ausstellungsdatum)
  VALUES ('91500000-0000-4000-8000-000000000001', pg_temp.k('a'), '91200000-0000-4000-8000-000000000001', 'confirmed', 'kassen', 'physio', 6, current_date);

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
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $$;
CREATE FUNCTION pg_temp.pfad(datei text, praxis text DEFAULT 'a') RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT pg_temp.k(praxis) || '/' || datei $$;
CREATE FUNCTION pg_temp.hoch(p_pfad text, p_bucket text DEFAULT 'patient-documents') RETURNS text LANGUAGE sql AS
  $$ SELECT pg_temp.tu(format('INSERT INTO storage.objects(bucket_id,name) VALUES (%L,%L)', p_bucket, p_pfad)) $$;
CREATE FUNCTION pg_temp.ersetzen(p_pfad text) RETURNS text LANGUAGE sql AS
  $$ SELECT pg_temp.tu(format('UPDATE storage.objects SET metadata=''{"size":1}'' WHERE name=%L', p_pfad)) $$;
CREATE FUNCTION pg_temp.weg(p_pfad text) RETURNS text LANGUAGE sql AS
  $$ SELECT pg_temp.tu(format('DELETE FROM storage.objects WHERE name=%L', p_pfad)) $$;
CREATE FUNCTION pg_temp.umbenennen(von text, nach text) RETURNS text LANGUAGE sql AS
  $$ SELECT pg_temp.tu(format('UPDATE storage.objects SET name=%L WHERE name=%L', nach, von)) $$;

SELECT pg_temp.fall('01 anon darf die Funktion nicht', has_function_privilege('anon','public.patientendatei_gesperrt(text)','EXECUTE')::text, 'false');
SELECT pg_temp.fall('02 authenticated darf sie', has_function_privilege('authenticated','public.patientendatei_gesperrt(text)','EXECUTE')::text, 'true');
SELECT pg_temp.fall('03 zwei RESTRICTIVE-Policies', (SELECT string_agg(cmd, ',' ORDER BY cmd) FROM pg_policies WHERE schemaname='storage' AND policyname LIKE 'patientendatei_schutz_%' AND permissive='RESTRICTIVE'), 'DELETE,UPDATE');

-- Hochladen und Eintragen als Kollege, wie im Browser
SET LOCAL ROLE authenticated;
SELECT pg_temp.als('c');
SELECT pg_temp.fall('10 Hochladen: ' || d, pg_temp.hoch(pg_temp.pfad(d)), 'zeilen=1')
  FROM unnest(ARRAY['akte.pdf','notiz.png','papierkorb.pdf','einwilligung.png','formular.pdf','nachweis.pdf','befreiung-alt.pdf','befreiung-neu.pdf','ohne-eintrag.pdf','ohne-eintrag2.pdf']) d;
INSERT INTO public.behandlungsnotizen(id, owner_id, lead_id, datum, text)
  VALUES ('91300000-0000-4000-8000-000000000001', pg_temp.k('a'), '91200000-0000-4000-8000-000000000001', DATE '2026-12-01', 'x');
INSERT INTO public.patient_dokumente(owner_id, lead_id, kategorie, storage_path, dateiname, mime_type, groesse_bytes, datei_sha256, notiz_id)
  SELECT pg_temp.k('a'), '91200000-0000-4000-8000-000000000001', 'foto', pg_temp.pfad(d), d, 'application/pdf', 5, repeat('a',64),
         CASE WHEN d = 'notiz.png' THEN '91300000-0000-4000-8000-000000000001'::uuid END
    FROM unnest(ARRAY['akte.pdf','notiz.png','papierkorb.pdf']) d;
UPDATE public.patient_dokumente SET geloescht_at = now(), loeschgrund = 'Test' WHERE storage_path = pg_temp.pfad('papierkorb.pdf');
INSERT INTO public.patient_consents(owner_id, patient_id, consent_type, text_version, text_sha256, text_snapshot, signature_path)
  VALUES (pg_temp.k('a'), '91200000-0000-4000-8000-000000000001', 'datenschutz', 'v1', repeat('a',64), 'x', pg_temp.pfad('einwilligung.png'));
INSERT INTO public.praxis_formulare(owner_id, titel, storage_path, pdf_sha256) VALUES (pg_temp.k('a'), 'T', pg_temp.pfad('formular.pdf'), repeat('a',64));
INSERT INTO public.prescription_documents(owner_id, prescription_id, storage_path) VALUES (pg_temp.k('a'), '91500000-0000-4000-8000-000000000001', pg_temp.pfad('nachweis.pdf'));
RESET ROLE;
INSERT INTO public.zuzahlung_befreiung(owner_id, patient_id, jahr, befreit_ab, beleg_url)
  VALUES (pg_temp.k('a'), '91200000-0000-4000-8000-000000000001', 2026, DATE '2026-01-01', pg_temp.pfad('befreiung-alt.pdf'));
UPDATE public.zuzahlung_befreiung SET beleg_url = pg_temp.pfad('befreiung-neu.pdf') WHERE owner_id = pg_temp.k('a');
SELECT pg_temp.fall('11 alter Beleg steht in der Historie', (SELECT count(*)::text FROM public.zuzahlung_befreiung_historie WHERE beleg_url = pg_temp.pfad('befreiung-alt.pdf')), '1');

-- Eingetragene Dateien: weder ersetzen noch löschen — Kollege mit Recht, Kollege ohne Recht, Inhaber
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('20 ' || w || ' ersetzt nicht: ' || d, left(pg_temp.als(w),0) || pg_temp.ersetzen(pg_temp.pfad(d)), 'zeilen=0'),
       pg_temp.fall('21 ' || w || ' löscht nicht: ' || d, left(pg_temp.als(w),0) || pg_temp.weg(pg_temp.pfad(d)), 'zeilen=0')
  FROM unnest(ARRAY['c','e','a']) w, unnest(ARRAY['akte.pdf','notiz.png','papierkorb.pdf','einwilligung.png','formular.pdf','nachweis.pdf','befreiung-alt.pdf','befreiung-neu.pdf']) d;
SELECT pg_temp.als('e');
SELECT pg_temp.fall('22 e sieht den Anhang nicht, gesperrt ist er trotzdem', (SELECT count(*) FROM public.patient_dokumente WHERE storage_path = pg_temp.pfad('notiz.png')) || '/' || public.patientendatei_gesperrt(pg_temp.pfad('notiz.png')), '0/true');
SELECT pg_temp.fall('23 nicht umbenennen', pg_temp.umbenennen(pg_temp.pfad('akte.pdf'), pg_temp.pfad('weg.pdf')), 'zeilen=0');
SELECT pg_temp.fall('24 nicht in anderen Bucket verschieben', pg_temp.tu(format('UPDATE storage.objects SET bucket_id=''avatars'' WHERE name=%L', pg_temp.pfad('akte.pdf'))), 'zeilen=0');
SELECT pg_temp.fall('25 fremder und leerer Pfad gelten als gesperrt', concat_ws('/', public.patientendatei_gesperrt(pg_temp.pfad('x.pdf','b')), public.patientendatei_gesperrt(NULL)), 't/t');

-- Weiter erlaubt: lesen, nicht eingetragene Datei ersetzen und aufräumen
-- e hat kein Recht 'notes': seit 0192 fehlt genau der Notizanhang
SELECT pg_temp.fall('30 Lesen', (SELECT count(*)::text FROM storage.objects WHERE bucket_id = 'patient-documents'), '9');
SELECT pg_temp.fall('31 ohne Eintrag: ersetzen', pg_temp.ersetzen(pg_temp.pfad('ohne-eintrag.pdf')), 'zeilen=1');
SELECT pg_temp.fall('32 ohne Eintrag: umbenennen', pg_temp.umbenennen(pg_temp.pfad('ohne-eintrag2.pdf'), pg_temp.pfad('neu.pdf')), 'zeilen=1');
SELECT pg_temp.fall('33 nicht auf eingetragenen Pfad umbenennen', pg_temp.umbenennen(pg_temp.pfad('neu.pdf'), pg_temp.pfad('akte.pdf')), '42501');
SELECT pg_temp.fall('34 Aufräumen nach gescheitertem Eintrag', pg_temp.weg(pg_temp.pfad('ohne-eintrag.pdf')), 'zeilen=1');

-- Fremde Praxis: unverändert kein Zugriff; ihr Eintrag auf einen fremden Pfad sperrt nichts
SELECT pg_temp.als('b');
SELECT pg_temp.fall('40 fremde Praxis löscht nichts', pg_temp.weg(pg_temp.pfad('neu.pdf')), 'zeilen=0');
SELECT pg_temp.fall('41 eigener Bereich geht', pg_temp.hoch(pg_temp.pfad('b.pdf','b')) || pg_temp.weg(pg_temp.pfad('b.pdf','b')), 'zeilen=1zeilen=1');
-- Seit 0192 lehnt schon der CHECK einen solchen Eintrag ab; ein Altbestand (NOT VALID) darf trotzdem nichts sperren.
RESET ROLE;
ALTER TABLE public.patient_consents DROP CONSTRAINT IF EXISTS patient_consents_signature_path_ordner_check;
SET LOCAL ROLE authenticated;
INSERT INTO public.patient_consents(owner_id, patient_id, consent_type, text_version, text_sha256, text_snapshot, signature_path)
  VALUES (pg_temp.k('b'), '91200000-0000-4000-8000-000000000002', 'datenschutz', 'v1', repeat('a',64), 'x', pg_temp.pfad('neu.pdf'));
SELECT pg_temp.als('c');
SELECT pg_temp.fall('42 fremder Eintrag sperrt nicht', pg_temp.weg(pg_temp.pfad('neu.pdf')), 'zeilen=1');

-- Andere Buckets unverändert
SELECT pg_temp.als('a');
SELECT pg_temp.fall('50 Avatar', pg_temp.hoch(pg_temp.pfad('av.png'),'avatars') || pg_temp.ersetzen(pg_temp.pfad('av.png')) || pg_temp.weg(pg_temp.pfad('av.png')), 'zeilen=1zeilen=1zeilen=1');
SELECT pg_temp.fall('51 Stempel', pg_temp.hoch(pg_temp.pfad('st.png'),'praxis-stempel') || pg_temp.ersetzen(pg_temp.pfad('st.png')) || pg_temp.weg(pg_temp.pfad('st.png')), 'zeilen=1zeilen=1zeilen=1');
RESET ROLE;

-- Backend (Fristlöschung) bleibt unberührt
SET LOCAL ROLE service_role;
SELECT pg_temp.fall('60 service_role löscht', pg_temp.weg(pg_temp.pfad('akte.pdf')), 'zeilen=1');
RESET ROLE;

DO $$ DECLARE n int; BEGIN SELECT count(*) INTO n FROM erg WHERE NOT ok; IF n > 0 THEN RAISE EXCEPTION '% Fälle rot', n; END IF; END $$;
ROLLBACK;
