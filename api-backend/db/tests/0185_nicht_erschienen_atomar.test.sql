-- Nachweis fuer 0185_nicht_erschienen_atomar.sql (Ops #419, Restpunkte aus Restplan Schritt 6).
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt. Bis 0184 ROT, nach 0185 gruen.
-- Aufbau wie 0182_sitzung_zuruecknehmen.test.sql.
\set ON_ERROR_STOP on
BEGIN;

-- A = Inhaber, T = Therapeut, K = Kollege (beide bei A, ohne Abrechnungsrecht), B = fremder Inhaber.
INSERT INTO auth.users(id) VALUES
  ('82000000-0000-4000-8000-00000000000a'), ('82000000-0000-4000-8000-00000000000b'),
  ('82000000-0000-4000-8000-00000000000c'), ('82000000-0000-4000-8000-00000000000d');
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('82000000-0000-4000-8000-00000000000a', 'owner', NULL, true),
  ('82000000-0000-4000-8000-00000000000b', 'owner', NULL, true)
ON CONFLICT (id) DO UPDATE SET role = 'owner', owner_id = NULL, is_active = true;
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('82000000-0000-4000-8000-00000000000c', 'employee', '82000000-0000-4000-8000-00000000000a', true),
  ('82000000-0000-4000-8000-00000000000d', 'employee', '82000000-0000-4000-8000-00000000000a', true)
ON CONFLICT (id) DO UPDATE SET role = 'employee', owner_id = EXCLUDED.owner_id, is_active = true;

CREATE TEMP TABLE erg(fall text PRIMARY KEY, ok boolean NOT NULL, detail text);
GRANT ALL ON erg TO authenticated;
CREATE FUNCTION pg_temp.fall(p_fall text, p_ist text, p_soll text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO erg VALUES (p_fall, p_ist IS NOT DISTINCT FROM p_soll, p_ist);
  IF p_ist IS NOT DISTINCT FROM p_soll THEN RAISE NOTICE 'PASS: %', p_fall;
  ELSE RAISE NOTICE 'FAIL: % — ist %, soll %', p_fall, p_ist, p_soll; END IF;
END $$;
CREATE FUNCTION pg_temp.als(kurz text) RETURNS text LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', '82000000-0000-4000-8000-00000000000' || kurz, true) $$;
CREATE FUNCTION pg_temp.b(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('82200000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid $$;
CREATE FUNCTION pg_temp.v(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('82100000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid $$;
-- Berliner Mitternacht heute: frühester Zeitpunkt, der noch „am selben Tag“ und nie Zukunft ist.
CREATE FUNCTION pg_temp.mitternacht() RETURNS timestamptz LANGUAGE sql STABLE AS
  $$ SELECT date_trunc('day', statement_timestamp() AT TIME ZONE 'Europe/Berlin') AT TIME ZONE 'Europe/Berlin' $$;
CREATE FUNCTION pg_temp.ab(n int, p_notiz text DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM public.sitzung_abschliessen(pg_temp.b(n), (SELECT start_time FROM public.bookings WHERE id=pg_temp.b(n)), p_notiz); RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || ':' || SQLERRM;
END $$;
CREATE FUNCTION pg_temp.zurueck(n int, p_grund text DEFAULT NULL, p_pruefen boolean DEFAULT false) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM public.sitzung_zuruecknehmen(pg_temp.b(n), (SELECT start_time FROM public.bookings WHERE id=pg_temp.b(n)), p_grund, p_pruefen); RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || ':' || SQLERRM;
END $$;
-- Eigener Schnappschuss je Aufruf: sonst sieht eine Unterabfrage den Stand VOR dem Aufruf in derselben Anweisung.
CREATE FUNCTION pg_temp.vo(n int) RETURNS text LANGUAGE plpgsql VOLATILE AS $$ BEGIN RETURN (SELECT concat_ws('/', status, coalesce(abrechnung_status,'-'),
  coalesce((pg_temp.mitternacht() AT TIME ZONE 'Europe/Berlin')::date - behandlungsbeginn, -1)) FROM public.prescriptions WHERE id=pg_temp.v(n)); END $$;
CREATE FUNCTION pg_temp.fahrt(n int) RETURNS text LANGUAGE plpgsql VOLATILE AS $$ BEGIN RETURN (SELECT fahrt_status || '/' || status FROM public.bookings WHERE id=pg_temp.b(n)); END $$;
CREATE FUNCTION pg_temp.erg_zahl(n int) RETURNS text LANGUAGE plpgsql VOLATILE AS $$ BEGIN RETURN (SELECT count(*) FROM public.prescription_sessions WHERE prescription_id=pg_temp.v(n) AND ergaenzend_erbracht); END $$;
-- Vollständiger Stand einer Verordnung mit ihren Terminen (ohne Notiz und Änderungszeiten).
CREATE FUNCTION pg_temp.stand(n int) RETURNS text LANGUAGE sql AS $$
  SELECT concat_ws('|', rx.status, coalesce(rx.abrechnung_status,'-'), coalesce(rx.behandlungsbeginn::text,'-'),
    (SELECT string_agg(concat_ws(',', s.session_number, s.status, coalesce(s.done_at::text,'-'), s.ergaenzend_erbracht,
       coalesce(b.status,'-'), coalesce(b.fahrt_status,'-'), coalesce(b.room_id::text,'-')), ';' ORDER BY s.session_number)
     FROM public.prescription_sessions s LEFT JOIN public.bookings b ON b.id=s.booking_id WHERE s.prescription_id=rx.id))
  FROM public.prescriptions rx WHERE rx.id=pg_temp.v(n) $$;

-- Zwei Räume ohne Standort (zwei Behandler heute gleichzeitig): die Raumautomatik teilt zu.
INSERT INTO public.rooms(owner_id, name) VALUES ('82000000-0000-4000-8000-00000000000a', 'T0185-1'), ('82000000-0000-4000-8000-00000000000a', 'T0185-2');
CREATE FUNCTION pg_temp.anlegen(n int, p_beginn timestamptz, p_user text, p_einheiten int DEFAULT 2, p_nr int DEFAULT 1, p_rx int DEFAULT NULL, p_bereich text DEFAULT 'physio')
RETURNS void LANGUAGE plpgsql AS $$
DECLARE rx int := coalesce(p_rx, n);
BEGIN
  INSERT INTO public.prescriptions(id, owner_id, status, rezeptart, therapie_bereich, anzahl_einheiten, ausstellungsdatum)
    VALUES (pg_temp.v(rx), '82000000-0000-4000-8000-00000000000a', 'confirmed', 'kassen', p_bereich, p_einheiten, (p_beginn - interval '5 days')::date)
    ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.prescription_sessions(prescription_id, session_number)
    SELECT pg_temp.v(rx), g FROM generate_series(1, p_einheiten) g ON CONFLICT (prescription_id, session_number) DO NOTHING;
  INSERT INTO public.bookings(id, owner_id, user_id, start_time, end_time, customer_name)
    VALUES (pg_temp.b(n), '82000000-0000-4000-8000-00000000000a', ('82000000-0000-4000-8000-00000000000' || p_user)::uuid,
      p_beginn, p_beginn + interval '1 minute', 'T0185 Synthetisch');
  UPDATE public.prescription_sessions SET booking_id=pg_temp.b(n) WHERE prescription_id=pg_temp.v(rx) AND session_number=p_nr;
END $$;

CREATE FUNCTION pg_temp.ne(n int, p_grund text DEFAULT NULL, p_start timestamptz DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  RETURN public.termin_nicht_erschienen(pg_temp.b(n), coalesce(p_start, (SELECT start_time FROM public.bookings WHERE id=pg_temp.b(n))), p_grund)->>'freigegeben';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || ':' || SQLERRM;
END $$;
CREATE FUNCTION pg_temp.links(n int) RETURNS text LANGUAGE plpgsql VOLATILE AS $$
BEGIN RETURN (SELECT jsonb_array_length(no_show_session_links) FROM public.bookings WHERE id=pg_temp.b(n)); END $$;
CREATE FUNCTION pg_temp.protokoll(p_owner text, p_von text, n int, p_am timestamptz DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  IF p_am IS NULL THEN
    INSERT INTO public.booking_status_korrekturen(owner_id,booking_id,alter_status,neuer_status,grund,geaendert_von)
      VALUES (('82000000-0000-4000-8000-00000000000'||p_owner)::uuid, pg_temp.b(n), 'no_show','completed','Korrektur: T0185', ('82000000-0000-4000-8000-00000000000'||p_von)::uuid);
  ELSE
    INSERT INTO public.booking_status_korrekturen(owner_id,booking_id,alter_status,neuer_status,grund,geaendert_von,geaendert_am)
      VALUES (('82000000-0000-4000-8000-00000000000'||p_owner)::uuid, pg_temp.b(n), 'no_show','completed','Korrektur: T0185', ('82000000-0000-4000-8000-00000000000'||p_von)::uuid, p_am);
  END IF;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE;
END $$;

SELECT pg_temp.anlegen(n, pg_temp.mitternacht() - make_interval(days => n), 'c') FROM generate_series(1, 9) n;
SELECT pg_temp.anlegen(10, statement_timestamp() + interval '2 days', 'c');
-- 3: zweite Einheit am selben Termin ist abgesagt.
UPDATE public.prescription_sessions SET booking_id=pg_temp.b(3), status='cancelled', heilmittel_index=1 WHERE prescription_id=pg_temp.v(3) AND session_number=2;
-- 5, 6, 7: Altbestand, erbrachte Einheit an einem offenen Termin.
UPDATE public.prescription_sessions SET status='done', done_at=now(), ergaenzend_erbracht=true WHERE booking_id IN (pg_temp.b(5), pg_temp.b(6), pg_temp.b(7));

SELECT pg_temp.fall('R1 EXECUTE nur fuer authenticated', concat_ws('/',
  has_function_privilege('anon','public.termin_nicht_erschienen(uuid,timestamptz,text)','EXECUTE'),
  has_function_privilege('service_role','public.termin_nicht_erschienen(uuid,timestamptz,text)','EXECUTE'),
  has_function_privilege('authenticated','public.termin_nicht_erschienen(uuid,timestamptz,text)','EXECUTE')), 'f/f/t');

-- ── Nicht erschienen ──
SELECT pg_temp.als('b');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('X1 fremde Praxis: Termin nicht gefunden', pg_temp.ne(1, 'fremd', now()), 'PT404:TERMIN_FEHLT');
RESET ROLE;
SELECT pg_temp.als('c');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('N1 veraltete Startzeit', pg_temp.ne(1, NULL, now()), 'PT409:TERMIN_GEAENDERT');
SELECT pg_temp.fall('N2 Zukunft', pg_temp.ne(10), 'PT409:ZUKUNFT');
SELECT pg_temp.fall('N3 offener Termin: eine Einheit frei', pg_temp.ne(1, '  verschlafen '), '1');
SELECT pg_temp.fall('N4 Termin markiert, Grund gesetzt', (SELECT concat_ws('/', status, no_show, no_show_noted_at IS NOT NULL, cancellation_reason) FROM public.bookings WHERE id=pg_temp.b(1)), 'no_show/t/t/verschlafen');
SELECT pg_temp.fall('N5 Einheit frei und geplant', (SELECT concat_ws('/', booking_id IS NULL, status) FROM public.prescription_sessions WHERE prescription_id=pg_temp.v(1) AND session_number=1), 't/planned');
SELECT pg_temp.fall('N6 Rueckfahrkarte vollstaendig', (SELECT (no_show_session_links->0) = jsonb_build_object('session_id', s.id, 'prescription_id', s.prescription_id, 'session_number', 1, 'heilmittel_index', s.heilmittel_index)
  FROM public.bookings b, public.prescription_sessions s WHERE b.id=pg_temp.b(1) AND s.prescription_id=pg_temp.v(1) AND s.session_number=1)::text, 'true');
SELECT pg_temp.fall('N7 zweiter Klick abgelehnt', pg_temp.ne(1) || '/' || pg_temp.links(1), 'PT409:TERMIN_GEAENDERT/1');
SELECT pg_temp.fall('N8 ohne erbrachte Einheit kein Protokoll', (SELECT count(*)::text FROM public.booking_status_korrekturen WHERE booking_id=pg_temp.b(1)), '0');
SELECT pg_temp.fall('N9 inzwischen abgeschlossen: abgelehnt', pg_temp.ab(2) || '/' || pg_temp.ne(2), 'ok/PT409:ABGESCHLOSSEN');
SELECT pg_temp.fall('N9b Einheit nach der Ablehnung unveraendert', (SELECT concat_ws('/', booking_id IS NOT NULL, status) FROM public.prescription_sessions WHERE prescription_id=pg_temp.v(2) AND session_number=1), 't/done');
SELECT pg_temp.fall('N10 abgesagte Einheit bleibt abgesagt', pg_temp.ne(3), '1');
SELECT pg_temp.fall('N11 und haengt weiter am Termin', (SELECT concat_ws('/', booking_id = pg_temp.b(3), status) FROM public.prescription_sessions WHERE prescription_id=pg_temp.v(3) AND session_number=2), 't/cancelled');
-- Korrektur und erneuter Ausfall: die erste Rueckfahrkarte bleibt stehen.
UPDATE public.bookings SET no_show_session_links='[{"session_id":"alt"}]' WHERE id=pg_temp.b(4);
SELECT pg_temp.fall('N12 Rueckfahrkarte wird angehaengt', pg_temp.ne(4) || '/' || pg_temp.links(4), '1/2');

-- ── Altbestand: erbrachte Einheit am offenen Termin ──
SELECT pg_temp.fall('A1 nicht abgerechnet: wird frei', pg_temp.ne(5), '1');
SELECT pg_temp.fall('A2 wieder geplant, Zusatzmittel-Marke bleibt', (SELECT concat_ws('/', booking_id IS NULL, status, done_at IS NULL, ergaenzend_erbracht) FROM public.prescription_sessions WHERE prescription_id=pg_temp.v(5) AND session_number=1), 't/planned/t/t');
SELECT pg_temp.fall('A3 Protokoll mit eigenem Namen', (SELECT concat_ws('/', alter_status, neuer_status, geaendert_von = '82000000-0000-4000-8000-00000000000c') FROM public.booking_status_korrekturen WHERE booking_id=pg_temp.b(5)), 'confirmed/no_show/t');
RESET ROLE;
UPDATE public.prescriptions SET abrechnung_status='in_abrechnung' WHERE id=pg_temp.v(6);
INSERT INTO public.invoices(owner_id, patient_name, invoice_type, status, total_patient, issued_at, prescription_id, line_items, aussteller_snapshot, empfaenger_snapshot)
  VALUES ('82000000-0000-4000-8000-00000000000a', 'T0185 Synthetisch', 'privat', 'sent', 20, CURRENT_DATE, pg_temp.v(7), '[]', '{"name":"T"}', '{"name":"T"}');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('A4 abgerechnet: gesperrt', pg_temp.ne(6), 'PT409:ABGERECHNET');
SELECT pg_temp.fall('A5 abgeschlossene Rechnung, fuer den Therapeuten unsichtbar: gesperrt', pg_temp.ne(7), 'PT409:RECHNUNG');
SELECT pg_temp.fall('A6 nach der Ablehnung kein Teilstand', (SELECT string_agg(concat_ws('/', b.status, b.no_show, jsonb_array_length(b.no_show_session_links), s.status), ';' ORDER BY b.id)
  FROM public.bookings b JOIN public.prescription_sessions s ON s.booking_id=b.id WHERE b.id IN (pg_temp.b(6), pg_temp.b(7))), 'confirmed/f/0/done;confirmed/f/0/done');
RESET ROLE;
-- Abbruch mitten im Vorgang: die Freigabe scheitert, dann ist auch der Termin unveraendert.
CREATE FUNCTION pg_temp.bremse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'T0185_ABBRUCH'; END $$;
CREATE TRIGGER t0185_bremse BEFORE UPDATE ON public.prescription_sessions FOR EACH ROW EXECUTE FUNCTION pg_temp.bremse();
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('A7 Fehler bei der Freigabe', pg_temp.ne(8), 'P0001:T0185_ABBRUCH');
SELECT pg_temp.fall('A8 Termin dabei unveraendert', (SELECT concat_ws('/', status, no_show) FROM public.bookings WHERE id=pg_temp.b(8)), 'confirmed/f');
RESET ROLE;
DROP TRIGGER t0185_bremse ON public.prescription_sessions;

-- ── Korrekturprotokoll ──
INSERT INTO public.bookings(id, owner_id, user_id, start_time, end_time, customer_name)
  VALUES (pg_temp.b(99), '82000000-0000-4000-8000-00000000000b', '82000000-0000-4000-8000-00000000000b', now() - interval '3 days', now() - interval '3 days' + interval '1 minute', 'T0185 fremd');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('P1 eigener Name', pg_temp.protokoll('a','c',1), 'ok');
SELECT pg_temp.fall('P2 fremder Name', pg_temp.protokoll('a','d',1), '42501');
SELECT pg_temp.fall('P3 fremde Praxis', pg_temp.protokoll('b','c',99), '42501');
SELECT pg_temp.fall('P4 Termin einer fremden Praxis', pg_temp.protokoll('a','c',99), '42501');
SELECT pg_temp.fall('P5 Zeitpunkt selbst gesetzt', pg_temp.protokoll('a','c',1, now() - interval '1 year'), '42501');
RESET ROLE;
SELECT pg_temp.als('a');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('P6 Inhaber unter eigenem Namen', pg_temp.protokoll('a','a',1), 'ok');
-- Die beiden Datenbankfunktionen schreiben weiter (Inhaber, Termin 2 ist abgeschlossen).
SELECT pg_temp.fall('P7 Ruecknahme schreibt ihr Protokoll', pg_temp.zurueck(2, 'Fehlklick'), 'ok');
SELECT pg_temp.fall('P8 eine Zeile mit Inhaber', (SELECT concat_ws('/', count(*), bool_and(geaendert_von='82000000-0000-4000-8000-00000000000a')) FROM public.booking_status_korrekturen WHERE booking_id=pg_temp.b(2)), '1/t');
RESET ROLE;

-- ── Kassierter Betrag nach Erstattung ──
INSERT INTO public.belegliste(owner_id, type, amount_eur, prescription_id, reference_text) VALUES
  ('82000000-0000-4000-8000-00000000000a', 'zuzahlung', 18.88, pg_temp.v(9), 'T0185 Zuzahlung'),
  ('82000000-0000-4000-8000-00000000000a', 'erstattung', -8.88, pg_temp.v(9), 'T0185 Erstattung');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('K0 Abschluss', pg_temp.ab(9), 'ok');
SELECT pg_temp.fall('K1 Erstattung ist abgezogen', (SELECT (public.sitzung_zuruecknehmen(id, start_time)->>'kassiert_eur')::numeric(10,2)::text FROM public.bookings WHERE id=pg_temp.b(9)), '10.00');
RESET ROLE;

DO $$
DECLARE n int; f int; liste text;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE NOT ok), string_agg(fall || ' [' || COALESCE(detail, 'NULL') || ']', '; ' ORDER BY fall) FILTER (WHERE NOT ok)
    INTO n, f, liste FROM erg;
  IF n <> 33 THEN RAISE EXCEPTION 'FAIL: % statt 33 Faelle gelaufen', n; END IF;
  IF f > 0 THEN RAISE EXCEPTION 'FAIL: % von % Faellen rot: %', f, n, liste; END IF;
  RAISE NOTICE 'PASS: 0185 alle % Faelle gruen', n;
END $$;
ROLLBACK;
