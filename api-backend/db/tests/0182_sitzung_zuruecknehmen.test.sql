-- Nachweis fuer 0182_sitzung_zuruecknehmen.sql (Ops #419, Restplan Schritt 6, B-18).
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt. Bis 0181 ROT, nach 0182 gruen.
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
INSERT INTO public.rooms(owner_id, name) VALUES ('82000000-0000-4000-8000-00000000000a', 'T0182-1'), ('82000000-0000-4000-8000-00000000000a', 'T0182-2');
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
      p_beginn, p_beginn + interval '1 minute', 'T0182 Synthetisch');
  UPDATE public.prescription_sessions SET booking_id=pg_temp.b(n) WHERE prescription_id=pg_temp.v(rx) AND session_number=p_nr;
END $$;

-- Heute (T): 1 Einheit -> nach Abschluss fertig und „bereit“. Gestern und früher: je eigener Tag.
SELECT pg_temp.anlegen(1, pg_temp.mitternacht(), 'c', 1);
SELECT pg_temp.anlegen(2, pg_temp.mitternacht() - interval '30 minutes', 'c');
SELECT pg_temp.anlegen(3, pg_temp.mitternacht(), 'd');
SELECT pg_temp.anlegen(4, pg_temp.mitternacht() - interval '10 days', 'c', 2, 1, 4);
SELECT pg_temp.anlegen(5, pg_temp.mitternacht() - interval '8 days', 'c', 2, 2, 4);
SELECT pg_temp.anlegen(n, pg_temp.mitternacht() - make_interval(days => 20 + n), 'c') FROM generate_series(10, 22) n;

-- ── Rechte auf die Funktionen ──
SELECT pg_temp.fall('R1 anon darf beide Funktionen nicht ausfuehren',
  (has_function_privilege('anon','public.sitzung_zuruecknehmen(uuid,timestamptz,text,boolean)','EXECUTE')
   OR has_function_privilege('anon','public.sitzung_ruecknahme_sperre(uuid)','EXECUTE'))::text, 'false');

-- ── Therapeut ──
SELECT pg_temp.als('c');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('T1 offener Termin: nichts zurueckzunehmen', pg_temp.zurueck(1), 'PT409:NICHT_ABGESCHLOSSEN');
CREATE TEMP TABLE merk(k text PRIMARY KEY, w text);
INSERT INTO merk VALUES ('vorher', pg_temp.stand(1));
SELECT pg_temp.fall('T2 Abschluss', pg_temp.ab(1, 'Knie besser'), 'ok');
INSERT INTO merk VALUES ('einmal', pg_temp.stand(1));
SELECT pg_temp.fall('T3 Abschluss macht fertig und bereit', split_part(pg_temp.stand(1),'|',1) || '/' || split_part(pg_temp.stand(1),'|',2), 'completed/bereit');
SELECT pg_temp.fall('T4 nur pruefen: ok', pg_temp.zurueck(1, NULL, true), 'ok');
SELECT pg_temp.fall('T5 NULL statt Pruefen-Schalter: schreibt nicht', pg_temp.zurueck(1, NULL, NULL), 'ok');
SELECT pg_temp.fall('T6 Stand nach dem Pruefen unveraendert', pg_temp.stand(1), (SELECT w FROM merk WHERE k='einmal'));
SELECT pg_temp.fall('T7 Pruefen schreibt kein Protokoll', (SELECT count(*)::text FROM public.booking_status_korrekturen WHERE booking_id=pg_temp.b(1)), '0');
RESET ROLE;
-- Räume inzwischen stillgelegt: die Rücknahme teilt nicht neu zu, der Termin behält seinen Raum.
UPDATE public.rooms SET aktiv=false WHERE owner_id='82000000-0000-4000-8000-00000000000a';
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('T8 Ruecknahme am selben Tag ohne Grund', pg_temp.zurueck(1), 'ok');
SELECT pg_temp.fall('T9 Stand wie vor dem Abschluss, Raum behalten', pg_temp.stand(1), (SELECT w FROM merk WHERE k='vorher'));
SELECT pg_temp.fall('T10 Notiz bleibt und zeigt die Ruecknahme', (SELECT (notes ~ E'^Knie besser\nAbschluss zurückgenommen \\d\\d\\.\\d\\d\\.\\d{4} \\d\\d:\\d\\d$')::text
  FROM public.prescription_sessions WHERE booking_id=pg_temp.b(1)), 'true');
SELECT pg_temp.fall('T11 Protokoll mit Person', (SELECT concat_ws('/', alter_status, neuer_status, geaendert_von = '82000000-0000-4000-8000-00000000000c', grund)
  FROM public.booking_status_korrekturen WHERE booking_id=pg_temp.b(1)), 'completed/confirmed/t/Abschluss zurückgenommen: am selben Tag');
SELECT pg_temp.fall('T12 doppelte Ruecknahme abgelehnt', pg_temp.zurueck(1), 'PT409:NICHT_ABGESCHLOSSEN');
SELECT pg_temp.fall('T13 erneuter Abschluss mit gleicher Notiz', pg_temp.ab(1, 'Knie besser'), 'ok');
SELECT pg_temp.fall('T14 Stand wie nach einmaligem Abschluss', pg_temp.stand(1), (SELECT w FROM merk WHERE k='einmal'));
SELECT pg_temp.fall('T15 Notiz nicht verdoppelt', (SELECT (notes ~ E'^Knie besser\nAbschluss zurückgenommen [^\n]+\nErneut abgeschlossen [0-9.: ]+$')::text
  FROM public.prescription_sessions WHERE booking_id=pg_temp.b(1)), 'true');
SELECT pg_temp.fall('T16 zweite Runde mit neuer Notiz', pg_temp.zurueck(1) || pg_temp.ab(1, 'Schulter'), 'okok');
SELECT pg_temp.fall('T17 alte Notiz erhalten, neue angehaengt', (SELECT (notes ~ E'^Knie besser\n' AND notes ~ E'\nErneut abgeschlossen [0-9.]+ [0-9:]+: Schulter$')::text
  FROM public.prescription_sessions WHERE booking_id=pg_temp.b(1)), 'true');
SELECT pg_temp.fall('T18 Ergaenzung im Protokoll', (SELECT count(*)::text FROM public.booking_status_korrekturen
  WHERE booking_id=pg_temp.b(1) AND grund='Sitzungsnotiz beim Abschluss ergänzt' AND geaendert_von='82000000-0000-4000-8000-00000000000c'), '1');
SELECT pg_temp.fall('T19 eigener Termin gestern 23:30: nur Inhaber', pg_temp.ab(2) || '/' || pg_temp.zurueck(2, 'Fehlklick'), 'ok/PT403:NUR_INHABER');
SELECT pg_temp.fall('T20 Termin des Kollegen heute: nur Inhaber', pg_temp.ab(3) || '/' || pg_temp.zurueck(3, 'Fehlklick'), 'ok/PT403:NUR_INHABER');
RESET ROLE;

-- ── Fremde Praxis ──
SELECT pg_temp.als('b');
SET LOCAL ROLE authenticated;
CREATE FUNCTION pg_temp.sperre(n int) RETURNS text LANGUAGE plpgsql AS $$
BEGIN RETURN coalesce(public.sitzung_ruecknahme_sperre(pg_temp.b(n)), 'frei'); EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || ':' || SQLERRM; END $$;
SELECT pg_temp.fall('X1 fremder Inhaber: Termin nicht gefunden', (SELECT pg_temp.zurueck(1, 'fremd')), 'PT404:TERMIN_FEHLT');
SELECT pg_temp.fall('X2 fremder Inhaber: Sperrauskunft verweigert', pg_temp.sperre(1), 'PT404:TERMIN_FEHLT');
RESET ROLE;

-- ── Inhaber: zwei Sitzungen, Beginn, Grund ──
SELECT pg_temp.als('a');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('I1 beide Sitzungen abschliessen', pg_temp.ab(4) || pg_temp.ab(5), 'okok');
INSERT INTO merk VALUES ('zwei', pg_temp.stand(4));
SELECT pg_temp.fall('I2 spaeter ohne Grund abgelehnt', pg_temp.zurueck(5), 'PT409:GRUND');
SELECT pg_temp.fall('I3 nur Leerzeichen abgelehnt', pg_temp.zurueck(5, '    '), 'PT409:GRUND');
SELECT pg_temp.fall('I4 zweite Sitzung zurueck: Beginn bleibt', pg_temp.zurueck(5, 'Fehlklick') || '/' || pg_temp.vo(4), 'ok/in_therapy/-/10');
SELECT pg_temp.fall('I5 erneut abgeschlossen: Stand wie vorher', pg_temp.ab(5) || (pg_temp.stand(4) = (SELECT w FROM merk WHERE k='zwei'))::text, 'oktrue');
SELECT pg_temp.fall('I6 erste Sitzung zurueck: Beginn springt auf die zweite', pg_temp.zurueck(4, 'Fehlklick') || '/' || pg_temp.vo(4), 'ok/in_therapy/-/8');
SELECT pg_temp.fall('I7 erneut abgeschlossen: Stand wie vorher', pg_temp.ab(4) || (pg_temp.stand(4) = (SELECT w FROM merk WHERE k='zwei'))::text, 'oktrue');
UPDATE public.prescriptions SET behandlungsbeginn = DATE '2020-01-01' WHERE id=pg_temp.v(4);
SELECT pg_temp.fall('I8 abweichender Beginn bleibt unangetastet', pg_temp.zurueck(4, 'Fehlklick'), 'ok');
SELECT pg_temp.fall('I8a Beginn unveraendert', (SELECT behandlungsbeginn::text FROM public.prescriptions WHERE id=pg_temp.v(4)), '2020-01-01');
CREATE FUNCTION pg_temp.falscher_start(n int) RETURNS text LANGUAGE plpgsql AS $$
BEGIN PERFORM public.sitzung_zuruecknehmen(pg_temp.b(n), now(), 'Fehlklick', false); RETURN 'ok'; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || ':' || SQLERRM; END $$;
SELECT pg_temp.fall('I9 veralteter Termin abgelehnt', pg_temp.ab(4) || '/' || pg_temp.falscher_start(4), 'ok/PT409:TERMIN_GEAENDERT');
UPDATE public.prescriptions SET behandlungsbeginn = NULL WHERE id=pg_temp.v(4);
-- „Bereit“ von Hand gesetzt bleibt.
UPDATE public.prescriptions SET abrechnung_status_manuell_am = now() WHERE id=pg_temp.v(4);
SELECT pg_temp.fall('I10 bereit von Hand bleibt', pg_temp.zurueck(4, 'Fehlklick') || '/' || pg_temp.vo(4), 'ok/in_therapy/bereit/-1');

-- Hausbesuch: Fahrtstatus geht mit zurueck.
UPDATE public.bookings SET hausbesuch=true, fahrt_status='fahrt_arrived' WHERE id=pg_temp.b(10);
SELECT pg_temp.fall('I11 Hausbesuch abschliessen', pg_temp.ab(10) || '/' || pg_temp.fahrt(10), 'ok/fahrt_return_pending/completed');
SELECT pg_temp.fall('I12 Hausbesuch zuruecknehmen', pg_temp.zurueck(10, 'Fehlklick') || '/' || pg_temp.fahrt(10), 'ok/fahrt_arrived/confirmed');

-- Ergaenzendes Heilmittel (1 von 2 Einheiten) geht mit zurueck und kommt genau einmal wieder.
UPDATE public.prescriptions SET ergaenzend_position='X1501', ergaenzend_einheiten=1 WHERE id=pg_temp.v(21);
SELECT pg_temp.fall('I13 ergaenzendes Heilmittel beim Abschluss', pg_temp.ab(21) || '/' || pg_temp.erg_zahl(21), 'ok/1');
SELECT pg_temp.fall('I14 nach der Ruecknahme frei', pg_temp.zurueck(21, 'Fehlklick') || '/' || pg_temp.erg_zahl(21), 'ok/0');
SELECT pg_temp.fall('I15 erneut genau einmal', pg_temp.ab(21) || '/' || pg_temp.erg_zahl(21), 'ok/1');

-- ── Sperren: jede einzeln ──
SELECT pg_temp.fall('S0 Termine 11-20 abschliessen', (SELECT string_agg(pg_temp.ab(n), '') FROM generate_series(11, 20) n), repeat('ok', 10));
RESET ROLE;
UPDATE public.prescriptions SET belegnummer='T0182-1' WHERE id=pg_temp.v(11);
UPDATE public.prescriptions SET abrechnung_status='rejected' WHERE id=pg_temp.v(12);
UPDATE public.prescriptions SET extern_abgerechnet_am=CURRENT_DATE WHERE id=pg_temp.v(13);
INSERT INTO public.invoices(id, owner_id, patient_name, invoice_type, status, total_patient, issued_at, prescription_id, storno_von, line_items, aussteller_snapshot, empfaenger_snapshot)
SELECT v.id::uuid, v.o::uuid, 'T0182 Synthetisch', v.t, v.s, 20, CURRENT_DATE, v.rx, NULL, v.li::jsonb, '{"name":"T"}', '{"name":"T"}' FROM (VALUES
  ('82400000-0000-4000-8000-000000000014', '82000000-0000-4000-8000-00000000000a', 'privat',    'sent',  pg_temp.v(14), '[]'),
  ('82400000-0000-4000-8000-000000000015', '82000000-0000-4000-8000-00000000000a', 'privat',    'draft', pg_temp.v(15), '[]'),
  ('82400000-0000-4000-8000-000000000016', '82000000-0000-4000-8000-00000000000a', 'zuzahlung', 'sent',  pg_temp.v(16), '[]'),
  ('82400000-0000-4000-8000-000000000017', '82000000-0000-4000-8000-00000000000a', 'privat',    'sent',  NULL,
     (SELECT jsonb_build_array(jsonb_build_object('title','KG','quantity',1,'unit_price',20,'sitzung_ids',jsonb_build_array(id)))::text
        FROM public.prescription_sessions WHERE booking_id=pg_temp.b(17))),
  ('82400000-0000-4000-8000-00000000001b', '82000000-0000-4000-8000-00000000000b', 'privat',    'sent',  NULL,
     (SELECT jsonb_build_array(jsonb_build_object('title','KG','quantity',1,'unit_price',20,'sitzung_ids',jsonb_build_array(id)))::text
        FROM public.prescription_sessions WHERE booking_id=pg_temp.b(18)))
) v(id, o, t, s, rx, li);
UPDATE public.prescription_sessions SET prescription_id=pg_temp.v(11), session_number=9 WHERE prescription_id=pg_temp.v(19) AND session_number=2;
UPDATE public.prescription_sessions SET booking_id=pg_temp.b(19), status='done', done_at=now() WHERE prescription_id=pg_temp.v(11) AND session_number=9;
INSERT INTO merk VALUES ('misch', pg_temp.stand(19));

CREATE FUNCTION pg_temp.entwurf(n int) RETURNS text LANGUAGE plpgsql AS $$
BEGIN RETURN public.sitzung_zuruecknehmen(pg_temp.b(n), (SELECT start_time FROM public.bookings WHERE id=pg_temp.b(n)))->>'rechnung_entwurf'; END $$;
-- Therapeut ohne Abrechnungsrecht erfaehrt die Sperre trotzdem (DEFINER-Helfer).
SELECT pg_temp.als('c');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('S1 Therapeut sieht die Rechnung selbst nicht', (SELECT count(*)::text FROM public.invoices WHERE id='82400000-0000-4000-8000-000000000014'), '0');
SELECT pg_temp.fall('S2 Therapeut bekommt die Sperre trotzdem', pg_temp.sperre(14), 'RECHNUNG');
RESET ROLE;
SELECT pg_temp.als('a');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('S3 Belegnummer', pg_temp.zurueck(11, 'Fehlklick'), 'PT409:ABGERECHNET');
SELECT pg_temp.fall('S4 Abrechnungsstatus', pg_temp.zurueck(12, 'Fehlklick'), 'PT409:ABGERECHNET');
SELECT pg_temp.fall('S5 extern abgerechnet', pg_temp.zurueck(13, 'Fehlklick'), 'PT409:EXTERN');
SELECT pg_temp.fall('S6 abgeschlossene Rechnung', pg_temp.zurueck(14, 'Fehlklick'), 'PT409:RECHNUNG');
SELECT pg_temp.fall('S7 Sammelrechnung mit Sitzungs-ID', pg_temp.zurueck(17, 'Fehlklick'), 'PT409:RECHNUNG');
SELECT pg_temp.fall('S8 zwei Verordnungen, eine gesperrt', pg_temp.zurueck(19, 'Fehlklick'), 'PT409:ABGERECHNET');
SELECT pg_temp.fall('S9 dabei nichts geaendert', pg_temp.stand(19), (SELECT w FROM merk WHERE k='misch'));
SELECT pg_temp.fall('S10a Hinweis auf offenen Rechnungsentwurf; ohne Pruefen-Schalter wird nur geprueft', pg_temp.entwurf(15) || '/' || pg_temp.entwurf(16), 'true/false');
SELECT pg_temp.fall('S10 Entwurf sperrt nicht', pg_temp.zurueck(15, 'Fehlklick'), 'ok');
SELECT pg_temp.fall('S11 Zuzahlungsrechnung sperrt nicht', pg_temp.zurueck(16, 'Fehlklick'), 'ok');
SELECT pg_temp.fall('S12 Rechnung einer fremden Praxis sperrt nicht', pg_temp.zurueck(18, 'Fehlklick'), 'ok');
RESET ROLE;
-- Stornierte Rechnung gibt frei.
SET LOCAL session_replication_role = replica;   -- nur hier: der Gegenbeleg ist Sache von 0179/0180
UPDATE public.invoices SET status='cancelled' WHERE id='82400000-0000-4000-8000-000000000014';
SET LOCAL session_replication_role = origin;
SELECT pg_temp.fall('S13 stornierte Rechnung sperrt nicht', pg_temp.sperre(14), 'frei');

-- Abrechnungsanspruch an der Sitzung, Verordnung selbst noch ohne Kennzeichen.
SELECT pg_temp.fall('S14 vor dem Anspruch frei', pg_temp.ab(22) || '/' || pg_temp.sperre(22), 'ok/frei');
SET LOCAL session_replication_role = replica;   -- Anspruch ohne vollstaendige Abrechnung, nur fuer die Sperrpruefung
INSERT INTO public.prescription_session_abrechnungsanspruch(prescription_session_id, owner_id, prescription_id, abrechnung_zeile_id)
  SELECT id, '82000000-0000-4000-8000-00000000000a', prescription_id, gen_random_uuid() FROM public.prescription_sessions WHERE booking_id=pg_temp.b(22);
SET LOCAL session_replication_role = origin;
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('S15 Abrechnungsanspruch', pg_temp.zurueck(22, 'Fehlklick'), 'PT409:ABGERECHNET');
RESET ROLE;

-- Behandler hat die Zeit inzwischen anders vergeben: ganze Ruecknahme scheitert, Stand bleibt.
INSERT INTO public.bookings(owner_id, user_id, start_time, end_time, customer_name)
  SELECT owner_id, user_id, start_time, end_time, 'T0182 Konflikt' FROM public.bookings WHERE id=pg_temp.b(20);
INSERT INTO merk VALUES ('konflikt', pg_temp.stand(20));
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('K1 Zeit belegt', split_part(pg_temp.zurueck(20, 'Fehlklick'), ':', 1), '23P01');
SELECT pg_temp.fall('K2 Stand unveraendert, kein Protokoll', (pg_temp.stand(20) = (SELECT w FROM merk WHERE k='konflikt'))::text
  || (SELECT count(*) FROM public.booking_status_korrekturen WHERE booking_id=pg_temp.b(20)), 'true0');
RESET ROLE;

-- Alttermin ohne owner_id: per RLS unsichtbar, also weder abschliessbar noch zuruecknehmbar.
SET LOCAL session_replication_role = replica;
UPDATE public.bookings SET owner_id=NULL WHERE id=pg_temp.b(1);
SET LOCAL session_replication_role = origin;
SELECT pg_temp.als('c');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('A1 Termin ohne owner_id ist unsichtbar', (SELECT count(*)::text FROM public.bookings WHERE id=pg_temp.b(1)), '0');
SELECT pg_temp.fall('A2 und die Sperrauskunft findet ihn nicht', pg_temp.sperre(1), 'PT404:TERMIN_FEHLT');
RESET ROLE;
SELECT pg_temp.als('a');

-- Gekuendigte Praxis ist im SaaS nur lesbar.
INSERT INTO public.praxura_betrieb(betrieb) VALUES ('saas') ON CONFLICT DO NOTHING;
UPDATE public.profiles SET plan_status='canceled' WHERE id='82000000-0000-4000-8000-00000000000a';
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('N1 gekuendigte Praxis: nichts geschrieben', pg_temp.zurueck(21, 'Fehlklick'), 'P0001:PRAXIS_NUR_LESEN');
RESET ROLE;

DO $$
DECLARE n int; f int; liste text;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE NOT ok), string_agg(fall || ' [' || COALESCE(detail, 'NULL') || ']', '; ' ORDER BY fall) FILTER (WHERE NOT ok)
    INTO n, f, liste FROM erg;
  IF n <> 61 THEN RAISE EXCEPTION 'FAIL: % statt 61 Faelle gelaufen', n; END IF;
  IF f > 0 THEN RAISE EXCEPTION 'FAIL: % von % Faellen rot: %', f, n, liste; END IF;
  RAISE NOTICE 'PASS: 0182 alle % Faelle gruen', n;
END $$;
ROLLBACK;
