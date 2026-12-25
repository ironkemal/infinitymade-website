-- Nachweis fuer 0193_verordnung_scan.sql.
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL storage.allow_delete_query = 'true';   -- wie storage-api; im Stub ohne Wirkung

-- a = Inhaber, b = fremder Inhaber, c = Kollege von a
CREATE FUNCTION pg_temp.k(kurz text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('93000000-0000-4000-8000-00000000000' || kurz)::uuid $$;
CREATE FUNCTION pg_temp.pfad(datei text, praxis text DEFAULT 'a') RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT pg_temp.k(praxis) || '/93200000-0000-4000-8000-000000000001/rezept/93500000-0000-4000-8000-000000000001/' || datei $$;
INSERT INTO auth.users(id) SELECT pg_temp.k(x) FROM unnest(ARRAY['a','b','c']) x;
INSERT INTO public.profiles(id, role, owner_id, is_active)
  SELECT pg_temp.k(x), CASE WHEN x = 'c' THEN 'employee' ELSE 'owner' END, CASE WHEN x = 'c' THEN pg_temp.k('a') END, true FROM unnest(ARRAY['a','b','c']) x
ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, owner_id = EXCLUDED.owner_id, is_active = EXCLUDED.is_active;
INSERT INTO public.leads(id, owner_id, title, last_name) VALUES ('93200000-0000-4000-8000-000000000001', pg_temp.k('a'), 'Eins', 'T0193');
INSERT INTO public.prescriptions(id, owner_id, patient_id, status, rezeptart, therapie_bereich, anzahl_einheiten, ausstellungsdatum)
  VALUES ('93500000-0000-4000-8000-000000000001', pg_temp.k('a'), '93200000-0000-4000-8000-000000000001', 'confirmed', 'kassen', 'podologie', 6, current_date);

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
CREATE FUNCTION pg_temp.anlegen(p_art text, p_datei text, p_praxis text DEFAULT 'a') RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.tu(format('INSERT INTO public.prescription_documents(owner_id,prescription_id,patient_id,art,storage_path) VALUES (%L,%L,%L,%L,%L)',
    pg_temp.k(p_praxis), '93500000-0000-4000-8000-000000000001', '93200000-0000-4000-8000-000000000001', p_art, pg_temp.pfad(p_datei, p_praxis))) $$;

SET LOCAL ROLE authenticated;
SELECT pg_temp.als('c');
INSERT INTO storage.objects(bucket_id, name) SELECT 'patient-documents', pg_temp.pfad(d) FROM unnest(ARRAY['scan.jpg','rest.jpg']) d;
SELECT pg_temp.fall('01 Kollege legt den Scan an', pg_temp.anlegen('verordnung_scan', 'scan.jpg'), 'zeilen=1');
SELECT pg_temp.fall('02 unbekannte Art abgelehnt', pg_temp.anlegen('irgendwas', 'x.jpg'), '23514');
SELECT pg_temp.fall('03 bisherige Art ' || a || ' gilt weiter', pg_temp.anlegen(a, a || '.pdf'), 'zeilen=1')
  FROM unnest(ARRAY['befreiungsausweis','lhb_genehmigung','korrigierte_verordnung','therapiebericht','sonstiges','berichtsanforderung']) a;
SELECT pg_temp.fall('04 Scan nicht änderbar', pg_temp.tu('UPDATE public.prescription_documents SET art = ''sonstiges'' WHERE art = ''verordnung_scan'''), '42501');
SELECT pg_temp.fall('05 Scan nicht löschbar', pg_temp.tu('DELETE FROM public.prescription_documents WHERE art = ''verordnung_scan'''), '42501');
SELECT pg_temp.fall('06 Verordnung mit Scan nicht löschbar', pg_temp.tu('DELETE FROM public.prescriptions WHERE id = ''93500000-0000-4000-8000-000000000001'''), '42501:BELEG_UNLOESCHBAR');
SELECT pg_temp.fall('07 Datei mit Eintrag bleibt', pg_temp.tu(format('DELETE FROM storage.objects WHERE name=%L', pg_temp.pfad('scan.jpg'))), 'zeilen=0');
SELECT pg_temp.fall('08 Datei ohne Eintrag lässt sich aufräumen', pg_temp.tu(format('DELETE FROM storage.objects WHERE name=%L', pg_temp.pfad('rest.jpg'))), 'zeilen=1');
SELECT pg_temp.als('b');
SELECT pg_temp.fall('09 fremde Praxis legt nicht an', pg_temp.anlegen('verordnung_scan', 'f.jpg', 'b'), '42501');
SELECT pg_temp.fall('10 fremde Praxis liest nicht', pg_temp.tu('SELECT id FROM public.prescription_documents'), 'zeilen=0');
SELECT pg_temp.fall('11 fremde Praxis sieht die Datei nicht', pg_temp.tu('SELECT name FROM storage.objects WHERE bucket_id = ''patient-documents'''), 'zeilen=0');
RESET ROLE;
-- Entfernen eines falsch zugeordneten Scans läuft nur über das Backend (api-backend/routes/verordnung-scan.js).
SET LOCAL ROLE service_role;
SELECT pg_temp.fall('12 Backend entfernt den Eintrag', pg_temp.tu('DELETE FROM public.prescription_documents WHERE art = ''verordnung_scan'''), 'zeilen=1');
RESET ROLE;

DO $$ DECLARE n int; m int; BEGIN
  SELECT count(*) FILTER (WHERE NOT ok), count(*) INTO n, m FROM erg;
  IF n > 0 OR m <> 17 THEN RAISE EXCEPTION '0193: % Fehler bei % Faellen (soll 17)', n, m; END IF;
END $$;
ROLLBACK;
