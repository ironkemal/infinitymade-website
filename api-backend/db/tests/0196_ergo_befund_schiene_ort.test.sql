-- Nachweis fuer 0196_ergo_befund_schiene_ort.sql.
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.k(kurz text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('96000000-0000-4000-8000-00000000000' || kurz)::uuid $$;
CREATE TEMP TABLE erg(fall text PRIMARY KEY, ok boolean NOT NULL);
CREATE FUNCTION pg_temp.fall(p_fall text, p_ist text, p_soll text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO erg VALUES (p_fall, p_ist IS NOT DISTINCT FROM p_soll);
  RAISE NOTICE '%: % — ist %, soll %', CASE WHEN p_ist IS NOT DISTINCT FROM p_soll THEN 'PASS' ELSE 'FAIL' END, p_fall, p_ist, p_soll;
END $$;
-- 'ok' oder der Name des CHECK bzw. der Anfang der Meldung
CREATE FUNCTION pg_temp.versuch(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE c text; m text;
BEGIN
  EXECUTE p_sql; RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS c = CONSTRAINT_NAME, m = MESSAGE_TEXT; RETURN coalesce(nullif(c, ''), left(m, 40));
END $$;

INSERT INTO auth.users(id) VALUES (pg_temp.k('a'));
INSERT INTO public.profiles(id, role, is_active) VALUES (pg_temp.k('a'), 'owner', true) ON CONFLICT (id) DO UPDATE SET role = 'owner', is_active = true;
INSERT INTO public.leads(id, owner_id, title) VALUES (pg_temp.k('1'), pg_temp.k('a'), 'T0196');
INSERT INTO public.prescriptions(id, owner_id, patient_id) VALUES (pg_temp.k('2'), pg_temp.k('a'), pg_temp.k('1')), (pg_temp.k('3'), pg_temp.k('a'), pg_temp.k('1'));
INSERT INTO public.prescription_sessions(id, prescription_id, session_number, status) VALUES (pg_temp.k('4'), pg_temp.k('2'), 1, 'planned');

-- Befund: Vorgabe, Bereich, Versionierung
INSERT INTO public.physio_befunde(owner_id, lead_id, eintrag_id, befundart) VALUES (pg_temp.k('a'), pg_temp.k('1'), pg_temp.k('5'), 'erst');
SELECT pg_temp.fall('01 alter Programmstand: Vorgabe physio', (SELECT fachbereich FROM public.physio_befunde WHERE eintrag_id = pg_temp.k('5')), 'physio');
SELECT pg_temp.fall('02 Fassung mit anderem Bereich abgelehnt', left(pg_temp.versuch(format('INSERT INTO public.physio_befunde(owner_id, lead_id, eintrag_id, befundart, fachbereich) VALUES (%L, %L, %L, ''erst'', ''ergo'')', pg_temp.k('a'), pg_temp.k('1'), pg_temp.k('5'))), 14), 'physio_befunde');
SELECT pg_temp.fall('03 zweite Fassung gleicher Bereich', pg_temp.versuch(format('INSERT INTO public.physio_befunde(owner_id, lead_id, eintrag_id, befundart) VALUES (%L, %L, %L, ''erst'')', pg_temp.k('a'), pg_temp.k('1'), pg_temp.k('5'))), 'ok');
SELECT pg_temp.fall('04 genau die neue Fassung ist aktuell', (SELECT string_agg(version || ':' || ist_aktuell, ',' ORDER BY version) FROM public.physio_befunde WHERE eintrag_id = pg_temp.k('5')), '1:false,2:true');
SELECT pg_temp.fall('05 Ergo-Befund', pg_temp.versuch(format('INSERT INTO public.physio_befunde(owner_id, lead_id, eintrag_id, befundart, fachbereich) VALUES (%L, %L, %L, ''erst'', ''ergo'')', pg_temp.k('a'), pg_temp.k('1'), pg_temp.k('6'))), 'ok');
SELECT pg_temp.fall('06 unbekannter Bereich', pg_temp.versuch(format('INSERT INTO public.physio_befunde(owner_id, lead_id, eintrag_id, befundart, fachbereich) VALUES (%L, %L, %L, ''erst'', ''stimme'')', pg_temp.k('a'), pg_temp.k('1'), pg_temp.k('7'))), 'physio_befunde_fachbereich_check');

-- Verordnung: Schienen, Therapieplan, Verordner
CREATE FUNCTION pg_temp.vo(p_feld text, p_wert text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.versuch(format('UPDATE public.prescriptions SET %I = %L WHERE id = %L', p_feld, p_wert, pg_temp.k('2'))) $$;
SELECT pg_temp.fall('07 Schiene mit Betrag', pg_temp.vo('schienen', '[{"art":"Lagerung","betrag_cent":12345}]'), 'ok');
SELECT pg_temp.fall('08 Schienen kein Array', pg_temp.vo('schienen', '{"art":"x"}'), 'prescriptions_schienen_check');
SELECT pg_temp.fall('09 Betrag als Text', pg_temp.vo('schienen', '[{"betrag_cent":"12345"}]'), 'prescriptions_schienen_check');
SELECT pg_temp.fall('10 Betrag mit Nachkommastelle', pg_temp.vo('schienen', '[{"betrag_cent":12.5}]'), 'prescriptions_schienen_check');
SELECT pg_temp.fall('11 Betrag null Cent', pg_temp.vo('schienen', '[{"betrag_cent":0}]'), 'prescriptions_schienen_check');
SELECT pg_temp.fall('12 sechs Schienen', pg_temp.vo('schienen', '[{},{},{},{},{},{}]'), 'prescriptions_schienen_check');
SELECT pg_temp.fall('13 Therapieplan als Liste', pg_temp.vo('therapieplan', '[]'), 'prescriptions_therapieplan_check');
SELECT pg_temp.fall('14 Therapieplan', pg_temp.vo('therapieplan', '{"frequenz":"1x woechentlich"}'), 'ok');
SELECT pg_temp.fall('15 Verordner', pg_temp.vo('verordner_art', 'psychotherapeut'), 'ok');
SELECT pg_temp.fall('16 Verordner unbekannt', pg_temp.vo('verordner_art', 'heilpraktiker'), 'prescriptions_verordner_art_check');
SELECT pg_temp.fall('17 Altbestand ohne Angaben', (SELECT num_nonnulls(therapieplan, schienen, verordner_art, vorbehandlung_extern)::text FROM public.prescriptions WHERE id = pg_temp.k('3')), '0');

-- Nach der Abrechnung fest
UPDATE public.prescriptions SET belegnummer = '0196-T' WHERE id = pg_temp.k('2');
SELECT pg_temp.fall('18 abgerechnet: Schiene fest', pg_temp.vo('schienen', '[]'), 'Abgerechnete Verordnung ist festgeschrie');
SELECT pg_temp.fall('19 abgerechnet: gleicher Wert geht', pg_temp.vo('verordner_art', 'psychotherapeut'), 'ok');

-- Patient und Sitzung
SELECT pg_temp.fall('20 Behandlungsort', pg_temp.versuch(format('UPDATE public.leads SET behandlungsort = ''Kita Beispiel'' WHERE id = %L', pg_temp.k('1'))), 'ok');
SELECT pg_temp.fall('21 Behandlungsort zu lang', pg_temp.versuch(format('UPDATE public.leads SET behandlungsort = repeat(''x'', 301) WHERE id = %L', pg_temp.k('1'))), 'leads_behandlungsort_check');
SELECT pg_temp.fall('22 Unterschrift Vertretung', pg_temp.versuch(format('UPDATE public.prescription_sessions SET unterschrift_durch = ''vertretung'', unterschrift_name = ''Test'' WHERE id = %L', pg_temp.k('4'))), 'ok');
SELECT pg_temp.fall('23 Unterschrift durch Praxis', pg_temp.versuch(format('UPDATE public.prescription_sessions SET unterschrift_durch = ''praxis'' WHERE id = %L', pg_temp.k('4'))), 'prescription_sessions_unterschrift_durch_check');
SELECT pg_temp.fall('24 Triggerfunktion nicht direkt aufrufbar', has_function_privilege('authenticated', 'public.prescriptions_zusatz_festschreibung()', 'EXECUTE')::text || has_function_privilege('anon', 'public.prescriptions_zusatz_festschreibung()', 'EXECUTE')::text, 'falsefalse');

-- Zweiter Lauf der Datei aendert nichts
\ir ../migrations/0196_ergo_befund_schiene_ort.sql
SELECT pg_temp.fall('25 zweiter Lauf: Daten unverändert', (SELECT string_agg(fachbereich, ',' ORDER BY fachbereich, version) FROM public.physio_befunde WHERE lead_id = pg_temp.k('1')), 'ergo,physio,physio');
SELECT pg_temp.fall('26 zweiter Lauf: ein Trigger', (SELECT count(*)::text FROM pg_trigger WHERE tgname = 'prescriptions_zusatz_festschreibung_trg'), '1');

DO $$ DECLARE n int; m int; BEGIN
  SELECT count(*) FILTER (WHERE NOT ok), count(*) INTO n, m FROM erg;
  IF n > 0 OR m <> 26 THEN RAISE EXCEPTION '0196: % Fehler bei % Faellen (soll 26)', n, m; END IF;
END $$;
ROLLBACK;
