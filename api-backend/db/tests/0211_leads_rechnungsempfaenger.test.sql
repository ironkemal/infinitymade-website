-- Nachweis fuer 0211_leads_rechnungsempfaenger.sql.
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.k(kurz text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('21100000-0000-4000-8000-00000000000' || kurz)::uuid $$;
CREATE TEMP TABLE erg(fall text PRIMARY KEY, ok boolean NOT NULL);
GRANT ALL ON erg TO authenticated;
CREATE FUNCTION pg_temp.fall(p_fall text, p_ist text, p_soll text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO erg VALUES (p_fall, p_ist IS NOT DISTINCT FROM p_soll);
  RAISE NOTICE '%: % — ist %, soll %', CASE WHEN p_ist IS NOT DISTINCT FROM p_soll THEN 'PASS' ELSE 'FAIL' END, p_fall, p_ist, p_soll;
END $$;
CREATE FUNCTION pg_temp.versuch(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE c text; s text; n integer;
BEGIN
  EXECUTE p_sql; GET DIAGNOSTICS n = ROW_COUNT; RETURN 'ok ' || n;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS c = CONSTRAINT_NAME, s = RETURNED_SQLSTATE; RETURN coalesce(nullif(c, ''), s);
END $$;
-- Akte setzen: Art, Beziehung, Nachweis (Anschrift ist immer dieselbe)
CREATE FUNCTION pg_temp.akte(p_art text, p_bez text, p_nachweis date DEFAULT NULL, p_name text DEFAULT 'Muster GmbH') RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.versuch(format('UPDATE public.leads SET rechnung_an_art=%L, rechnung_an_beziehung=%L, rechnung_an_nachweis_am=%L, rechnung_an_name=%L, rechnung_an_strasse=%L, rechnung_an_plz=%L, rechnung_an_ort=%L WHERE id=%L',
    p_art, p_bez, p_nachweis, p_name, 'Werkstr. 1', '53721', 'Siegburg', pg_temp.k('1'))) $$;
CREATE FUNCTION pg_temp.snap(p_typ text, p_bez text, p_diagnose boolean DEFAULT false, p_nachweis date DEFAULT NULL, p_name text DEFAULT 'Muster GmbH') RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('v', 1, 'art', 'dritter', 'typ', p_typ, 'beziehung', p_bez, 'name', p_name, 'strasse', 'Werkstr. 1',
    'plzOrt', '53721 Siegburg', 'diagnose', p_diagnose, 'nachweis_am', p_nachweis, 'kostenuebernahme_am', NULL) $$;
CREATE FUNCTION pg_temp.pruef(p_snap jsonb, p_entwurf boolean DEFAULT true) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(public.rechnung_dritter_fehler(pg_temp.k('1'), p_snap, p_entwurf), 'frei') $$;
CREATE FUNCTION pg_temp.einw(p_version text, p_empf text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.versuch(format('INSERT INTO public.patient_consents(owner_id, patient_id, consent_type, text_version, text_sha256, text_snapshot, signed_name, signed_rolle, empfaenger) VALUES (%L,%L,''schweigepflicht'',%L,%L,''Text'',''T0211'',''patient'',%L)',
    pg_temp.k('a'), pg_temp.k('1'), p_version, repeat('a', 64), p_empf)) $$;
CREATE FUNCTION pg_temp.abschluss(p_id text, p_snap jsonb, p_typ text DEFAULT 'privat') RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.invoices(id, owner_id, patient_id, patient_name, invoice_type, status, payment_status, total_patient, aussteller_snapshot, empfaenger_snapshot)
  VALUES (pg_temp.k(p_id), pg_temp.k('a'), pg_temp.k('1'), 'T0211', p_typ, 'draft', 'pending', 10, '{"name":"T0211 Praxis"}', p_snap);
  RETURN pg_temp.versuch(format('UPDATE public.invoices SET status = ''sent'' WHERE id = %L', pg_temp.k(p_id)));
END $$;

INSERT INTO auth.users(id) VALUES (pg_temp.k('a')), (pg_temp.k('b'));
INSERT INTO public.profiles(id, role, is_active) VALUES (pg_temp.k('a'), 'owner', true), (pg_temp.k('b'), 'owner', true)
  ON CONFLICT (id) DO UPDATE SET role = 'owner', is_active = true;
INSERT INTO public.leads(id, owner_id, title, geburtsdatum) VALUES (pg_temp.k('1'), pg_temp.k('a'), 'T0211', '1980-01-01');

-- Akte: ganz oder gar nicht
SELECT pg_temp.fall('01 Firma vollstaendig', pg_temp.akte('firma', NULL), 'ok 1');
SELECT pg_temp.fall('02 Firma ohne Beziehung', pg_temp.akte('firma', 'andere'), 'leads_rechnung_an_vollstaendig_check');
SELECT pg_temp.fall('03 Person braucht Beziehung', pg_temp.akte('person', NULL), 'leads_rechnung_an_vollstaendig_check');
SELECT pg_temp.fall('04 unbekannte Art', pg_temp.akte('verein', NULL), 'leads_rechnung_an_vollstaendig_check');
SELECT pg_temp.fall('05 Reste ohne Art', pg_temp.akte(NULL, NULL), 'leads_rechnung_an_vollstaendig_check');
SELECT pg_temp.fall('06 leerer Name', pg_temp.akte('firma', NULL, NULL, ' '), 'leads_rechnung_an_text_check');
SELECT pg_temp.fall('07 E-Mail-Form', pg_temp.versuch(format('UPDATE public.leads SET rechnung_an_email=''kaputt'' WHERE id=%L', pg_temp.k('1'))), 'leads_rechnung_an_text_check');

-- Firma: nur mit Einwilligung fuer genau diesen Empfaenger
SELECT pg_temp.fall('10 Firma ohne Einwilligung', pg_temp.pruef(pg_temp.snap('firma', NULL)), 'EINWILLIGUNG_FEHLT');
SELECT pg_temp.fall('11 Abschluss abgelehnt', pg_temp.abschluss('2', pg_temp.snap('firma', NULL)), '23514');
SELECT pg_temp.fall('12 Einwilligung fuer andere Firma', pg_temp.einw('rechnung-dritte-firma-v1', 'Andere GmbH, Werkstr. 1, 53721 Siegburg'), 'ok 1');
SELECT pg_temp.fall('13 zaehlt nicht', pg_temp.pruef(pg_temp.snap('firma', NULL)), 'EINWILLIGUNG_FEHLT');
SELECT pg_temp.fall('14a Personentext zaehlt nicht fuer Firma: gespeichert', pg_temp.einw('rechnung-dritte-person-v1', 'Muster GmbH, Werkstr. 1, 53721 Siegburg'), 'ok 1');
SELECT pg_temp.fall('14 Personentext zaehlt nicht fuer Firma', pg_temp.pruef(pg_temp.snap('firma', NULL)), 'EINWILLIGUNG_FEHLT');
SELECT pg_temp.fall('15a passende Einwilligung: gespeichert', pg_temp.einw('rechnung-dritte-firma-v1', 'Muster GmbH, Werkstr. 1, 53721 Siegburg'), 'ok 1');
SELECT pg_temp.fall('15 passende Einwilligung', pg_temp.pruef(pg_temp.snap('firma', NULL)), 'frei');
SELECT pg_temp.fall('16 Diagnose bleibt gesperrt', pg_temp.pruef(pg_temp.snap('firma', NULL, true)), 'EINWILLIGUNG_FEHLT');
SELECT pg_temp.fall('17 Abschluss geht', pg_temp.abschluss('3', pg_temp.snap('firma', NULL)), 'ok 1');
SELECT pg_temp.fall('18 falsche Rechnungsart', pg_temp.abschluss('4', pg_temp.snap('firma', NULL), 'bg'), '23514');
SELECT pg_temp.fall('19 Akte geaendert', pg_temp.pruef(pg_temp.snap('firma', NULL, false, NULL, 'Alt GmbH')), 'EMPFAENGER_GEAENDERT');
UPDATE public.patient_consents SET revoked_at = now() WHERE owner_id = pg_temp.k('a');
SELECT pg_temp.fall('20 Widerruf sperrt Entwurf', pg_temp.pruef(pg_temp.snap('firma', NULL)), 'EINWILLIGUNG_FEHLT');
SELECT pg_temp.fall('21 Widerruf sperrt ausgestellte Rechnung', pg_temp.pruef(pg_temp.snap('firma', NULL), false), 'EINWILLIGUNG_FEHLT');
SELECT pg_temp.fall('22 ausgestellte Rechnung sonst weiter nutzbar', pg_temp.versuch(format('UPDATE public.invoices SET status=''paid'' WHERE id=%L', pg_temp.k('3'))), 'ok 1');
SELECT pg_temp.fall('23 Rechnung an Patient unberuehrt', pg_temp.abschluss('5', '{"v":1,"art":"patient","name":"T0211"}'), 'ok 1');

-- Personen
SELECT pg_temp.fall('30a Vertretung bei Erwachsenem: gespeichert', pg_temp.akte('person', 'vertretung'), 'ok 1');
SELECT pg_temp.fall('30 Vertretung bei Erwachsenem', pg_temp.pruef(pg_temp.snap('person', 'vertretung')), 'VOLLJAEHRIG');
UPDATE public.leads SET geburtsdatum = ((now() AT TIME ZONE 'Europe/Berlin')::date - interval '18 years')::date + 1 WHERE id = pg_temp.k('1');
SELECT pg_temp.fall('31 einen Tag vor dem 18. Geburtstag frei', pg_temp.pruef(pg_temp.snap('person', 'vertretung', true)), 'frei');
UPDATE public.leads SET geburtsdatum = ((now() AT TIME ZONE 'Europe/Berlin')::date - interval '18 years')::date WHERE id = pg_temp.k('1');
SELECT pg_temp.fall('32 am 18. Geburtstag gesperrt', pg_temp.pruef(pg_temp.snap('person', 'vertretung', true)), 'VOLLJAEHRIG');
SELECT pg_temp.fall('33a Betreuung ohne Nachweis: gespeichert', pg_temp.akte('person', 'betreuung'), 'ok 1');
SELECT pg_temp.fall('33 Betreuung ohne Nachweis', pg_temp.pruef(pg_temp.snap('person', 'betreuung')), 'NACHWEIS_FEHLT');
SELECT pg_temp.fall('34a Betreuung mit Nachweis: gespeichert', pg_temp.akte('person', 'betreuung', '2026-12-01'), 'ok 1');
SELECT pg_temp.fall('34 Betreuung mit Nachweis', pg_temp.pruef(pg_temp.snap('person', 'betreuung', true, '2026-12-01')), 'frei');
SELECT pg_temp.fall('35a Angehoerige ohne Einwilligung: gespeichert', pg_temp.akte('person', 'andere'), 'ok 1');
SELECT pg_temp.fall('35 Angehoerige ohne Einwilligung', pg_temp.pruef(pg_temp.snap('person', 'andere')), 'EINWILLIGUNG_FEHLT');
SELECT pg_temp.fall('36a Angehoerige mit Einwilligung: gespeichert', pg_temp.einw('rechnung-dritte-person-v1', 'Muster GmbH, Werkstr. 1, 53721 Siegburg'), 'ok 1');
SELECT pg_temp.fall('36 Angehoerige mit Einwilligung', pg_temp.pruef(pg_temp.snap('person', 'andere')), 'frei');

-- Fremde Praxis sieht den Patienten nicht
SELECT set_config('request.jwt.claims', json_build_object('sub', pg_temp.k('b'), 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', pg_temp.k('b')::text, true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('40 fremde Praxis', pg_temp.pruef(pg_temp.snap('person', 'andere')), 'PATIENT_FEHLT');
RESET ROLE;

DO $$ DECLARE n int; BEGIN
  SELECT count(*) INTO n FROM erg WHERE NOT ok;
  IF n > 0 THEN RAISE EXCEPTION '% Faelle FAIL', n; END IF;
END $$;
ROLLBACK;
