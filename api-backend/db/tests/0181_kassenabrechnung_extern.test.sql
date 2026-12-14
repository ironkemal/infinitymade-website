-- Nachweis fuer 0181_kassenabrechnung_extern.sql (Ops #419, Restplan Schritt 4).
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt. Bis 0180 ROT, nach 0181 gruen.
\set ON_ERROR_STOP on
BEGIN;

-- A = Inhaber mit THEORG-Betrieb, M = Mitarbeiter von A, B = fremder Inhaber ohne Einstellung (Vorgaben).
INSERT INTO auth.users(id) VALUES
  ('81000000-0000-4000-8000-00000000000a'), ('81000000-0000-4000-8000-00000000000c'), ('81000000-0000-4000-8000-00000000000b');
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('81000000-0000-4000-8000-00000000000a', 'owner', NULL, true),
  ('81000000-0000-4000-8000-00000000000b', 'owner', NULL, true)
ON CONFLICT (id) DO UPDATE SET role = 'owner', owner_id = NULL, is_active = true;
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('81000000-0000-4000-8000-00000000000c', 'employee', '81000000-0000-4000-8000-00000000000a', true)
ON CONFLICT (id) DO UPDATE SET role = 'employee', owner_id = EXCLUDED.owner_id, is_active = true;
INSERT INTO public.prescriptions(id, owner_id, status, rezeptart, therapie_bereich, abrechnung_status) VALUES
  ('81100000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-00000000000a', 'completed', 'kassen', 'physio', 'bereit'),
  ('81100000-0000-4000-8000-000000000002', '81000000-0000-4000-8000-00000000000a', 'completed', 'kassen', 'physio', 'bereit'),
  ('81100000-0000-4000-8000-000000000003', '81000000-0000-4000-8000-00000000000a', 'confirmed', 'privat', 'physio', NULL),
  ('81100000-0000-4000-8000-00000000000b', '81000000-0000-4000-8000-00000000000b', 'completed', 'kassen', 'physio', 'bereit');

CREATE TEMP TABLE erg(fall text PRIMARY KEY, ok boolean NOT NULL, detail text);
GRANT ALL ON erg TO authenticated;
CREATE FUNCTION pg_temp.fall(p_fall text, p_ist text, p_soll text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO erg VALUES (p_fall, p_ist IS NOT DISTINCT FROM p_soll, p_ist);
  IF p_ist IS NOT DISTINCT FROM p_soll THEN RAISE NOTICE 'PASS: %', p_fall;
  ELSE RAISE NOTICE 'FAIL: % — ist %, soll %', p_fall, p_ist, p_soll; END IF;
END $$;
-- Rueckgabe: 'ok:<betroffene Zeilen>' oder SQLSTATE.
CREATE FUNCTION pg_temp.state(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  EXECUTE p_sql; GET DIAGNOSTICS n = ROW_COUNT; RETURN 'ok:' || n;
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE;
END $$;
CREATE FUNCTION pg_temp.als(id uuid) RETURNS text LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', id::text, true) $$;

-- ── Vorgaben: Bestandspraxis unveraendert ──
SELECT pg_temp.fall('D1 Vorgaben', (SELECT to_jsonb(p)->>'kassenabrechnung_extern' || '/' || (to_jsonb(p)->>'zuzahlung_kasse')
  FROM public.profiles p WHERE id = '81000000-0000-4000-8000-00000000000b'), 'false/praxura');
SELECT pg_temp.fall('D2 unbekannter Kassenort abgelehnt', pg_temp.state(
  $$UPDATE public.profiles SET zuzahlung_kasse = 'theorg' WHERE id = '81000000-0000-4000-8000-00000000000b'$$), '23514');
SELECT pg_temp.fall('D3 anon liest die Schalter nicht',
  (has_column_privilege('anon', 'public.profiles', 'kassenabrechnung_extern', 'SELECT')
   OR has_column_privilege('anon', 'public.profiles', 'zuzahlung_kasse', 'SELECT'))::text, 'false');

-- ── CHECK ──
SELECT pg_temp.fall('C1 Backend markiert', pg_temp.state(
  $$UPDATE public.prescriptions SET extern_abgerechnet_am = CURRENT_DATE, extern_abgerechnet_von = '81000000-0000-4000-8000-00000000000a'
     WHERE id = '81100000-0000-4000-8000-000000000001'$$), 'ok:1');
SELECT pg_temp.fall('C2 markiert: Belegnummer abgelehnt (Festschreibung, dahinter CHECK)', pg_temp.state(
  $$UPDATE public.prescriptions SET belegnummer = 'T0181-1' WHERE id = '81100000-0000-4000-8000-000000000001'$$), 'P0001');
SELECT pg_temp.fall('C3 Person ohne Datum abgelehnt', pg_temp.state(
  $$UPDATE public.prescriptions SET extern_abgerechnet_von = '81000000-0000-4000-8000-00000000000a'
     WHERE id = '81100000-0000-4000-8000-000000000002'$$), '23514');
INSERT INTO public.abrechnung(id, owner_id, kostentraeger_ik, empfaenger_ik, status)
  VALUES ('81300000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-00000000000a', '109519005', '109519005', 'erstellt');
SELECT pg_temp.fall('C4 Verknuepfung: eine markierte Verordnung laesst das ganze UPDATE scheitern', pg_temp.state(
  $$UPDATE public.prescriptions SET abrechnung_id = '81300000-0000-4000-8000-000000000001', abrechnung_status = 'in_abrechnung'
     WHERE id IN ('81100000-0000-4000-8000-000000000001', '81100000-0000-4000-8000-000000000002')$$), '23514');
SELECT pg_temp.fall('C5 danach ist keine verknuepft', (SELECT count(*)::text FROM public.prescriptions
  WHERE owner_id = '81000000-0000-4000-8000-00000000000a' AND abrechnung_id IS NOT NULL), '0');

-- ── Festschreibung und Loeschschutz (auch fuer das Backend) ──
SELECT pg_temp.fall('F1 markiert: Menge nicht aenderbar', pg_temp.state(
  $$UPDATE public.prescriptions SET anzahl_einheiten = 12 WHERE id = '81100000-0000-4000-8000-000000000001'$$), 'P0001');
SELECT pg_temp.fall('F2 markiert: nicht loeschbar', pg_temp.state(
  $$DELETE FROM public.prescriptions WHERE id = '81100000-0000-4000-8000-000000000001'$$), '42501');

-- ── Browserrechte ──
SELECT pg_temp.als('81000000-0000-4000-8000-00000000000a');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('B1 Inhaber im Browser: Markierung zuruecknehmen verboten', pg_temp.state(
  $$UPDATE public.prescriptions SET extern_abgerechnet_am = NULL, extern_abgerechnet_von = NULL WHERE id = '81100000-0000-4000-8000-000000000001'$$), '42501');
SELECT pg_temp.fall('B2 Inhaber im Browser: markieren verboten', pg_temp.state(
  $$UPDATE public.prescriptions SET extern_abgerechnet_am = CURRENT_DATE WHERE id = '81100000-0000-4000-8000-000000000002'$$), '42501');
SELECT pg_temp.fall('B3 Browser-INSERT mit Markierung verboten', pg_temp.state(
  $$INSERT INTO public.prescriptions(owner_id, status, rezeptart, therapie_bereich, extern_abgerechnet_am)
    VALUES ('81000000-0000-4000-8000-00000000000a', 'confirmed', 'kassen', 'physio', CURRENT_DATE)$$), '42501');
SELECT pg_temp.fall('B4 Zuzahlung in Praxura: Vermerk im Browser erlaubt', pg_temp.state(
  $$UPDATE public.prescriptions SET zuzahlung_kassiert_am = now() WHERE id = '81100000-0000-4000-8000-000000000002'$$), 'ok:1');
SELECT pg_temp.fall('B5 Inhaber setzt beide Schalter', pg_temp.state(
  $$UPDATE public.profiles SET kassenabrechnung_extern = true, zuzahlung_kasse = 'extern' WHERE id = '81000000-0000-4000-8000-00000000000a'$$), 'ok:1');
SELECT pg_temp.fall('B6 extern: Vermerk zuruecksetzen bleibt frei', pg_temp.state(
  $$UPDATE public.prescriptions SET zuzahlung_kassiert_am = NULL WHERE id = '81100000-0000-4000-8000-000000000002'$$), 'ok:1');
SELECT pg_temp.fall('B7 extern: neuer Vermerk verboten', pg_temp.state(
  $$UPDATE public.prescriptions SET zuzahlung_kassiert_am = now() WHERE id = '81100000-0000-4000-8000-000000000002'$$), '42501');
SELECT pg_temp.fall('B7a extern: neue Verordnung mit Vermerk verboten', pg_temp.state(
  $$INSERT INTO public.prescriptions(owner_id, status, rezeptart, therapie_bereich, zuzahlung_kassiert_am)
    VALUES ('81000000-0000-4000-8000-00000000000a', 'confirmed', 'kassen', 'physio', now())$$), '42501');
SELECT pg_temp.fall('B7b extern: neue Verordnung ohne Vermerk erlaubt', pg_temp.state(
  $$INSERT INTO public.prescriptions(owner_id, status, rezeptart, therapie_bereich)
    VALUES ('81000000-0000-4000-8000-00000000000a', 'confirmed', 'kassen', 'physio')$$), 'ok:1');
RESET ROLE;
SELECT pg_temp.als('81000000-0000-4000-8000-00000000000c');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('B8 Mitarbeiter aendert die Schalter des Inhabers nicht', pg_temp.state(
  $$UPDATE public.profiles SET kassenabrechnung_extern = false, zuzahlung_kasse = 'praxura' WHERE id = '81000000-0000-4000-8000-00000000000a'$$), 'ok:0');
SELECT pg_temp.fall('B9 eigener Schalter des Mitarbeiters wirkt nicht', pg_temp.state(
  $$UPDATE public.prescriptions SET zuzahlung_kassiert_am = now() WHERE id = '81100000-0000-4000-8000-000000000002'$$), '42501');
RESET ROLE;
SELECT pg_temp.als('81000000-0000-4000-8000-00000000000b');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('B10 andere Praxis unveraendert', pg_temp.state(
  $$UPDATE public.prescriptions SET zuzahlung_kassiert_am = now() WHERE id = '81100000-0000-4000-8000-00000000000b'$$), 'ok:1');
RESET ROLE;

-- ── Zahlungen auf Rechnungen (Trigger rechnung_zahlungen) ──
INSERT INTO public.invoices(id, owner_id, patient_name, invoice_type, status, payment_status, total_patient, issued_at, prescription_id,
                            aussteller_snapshot, empfaenger_snapshot)
SELECT v.id::uuid, v.o::uuid, 'T0181 Synthetisch', v.t, 'sent', 'pending', 20, CURRENT_DATE, v.rx::uuid, '{"name":"T"}', '{"name":"T"}'
  FROM (VALUES
    ('81200000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-00000000000a', 'zuzahlung', '81100000-0000-4000-8000-000000000002'),
    ('81200000-0000-4000-8000-000000000002', '81000000-0000-4000-8000-00000000000a', 'gkv',       '81100000-0000-4000-8000-000000000002'),
    ('81200000-0000-4000-8000-000000000003', '81000000-0000-4000-8000-00000000000a', 'privat',    '81100000-0000-4000-8000-000000000003'),
    ('81200000-0000-4000-8000-00000000000b', '81000000-0000-4000-8000-00000000000b', 'zuzahlung', '81100000-0000-4000-8000-00000000000b')
  ) v(id, o, t, rx);
CREATE FUNCTION pg_temp.zahl(p_inv text, p_owner text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.state(format('SELECT public.rechnung_zahlung_buchen(%L, %L, %L, 5, CURRENT_DATE, ''1200'', ''Bank'', ''offen_lassen'', NULL, NULL, ''T0181'', ''bar'')',
    p_inv, p_owner, p_owner)) $$;
SELECT pg_temp.fall('Z1 extern: Zahlung auf Zuzahlungsbeleg abgelehnt', pg_temp.zahl('81200000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-00000000000a'), '23514');
SELECT pg_temp.fall('Z2 extern: Zahlung auf Kassenrechnung mit Verordnung abgelehnt', pg_temp.zahl('81200000-0000-4000-8000-000000000002', '81000000-0000-4000-8000-00000000000a'), '23514');
SELECT pg_temp.fall('Z3 kein Journalbeleg uebrig', (SELECT count(*)::text FROM public.belegliste WHERE owner_id = '81000000-0000-4000-8000-00000000000a'), '0');
SELECT pg_temp.fall('Z4 extern: Privatrechnung bleibt buchbar', pg_temp.zahl('81200000-0000-4000-8000-000000000003', '81000000-0000-4000-8000-00000000000a'), 'ok:1');
SELECT pg_temp.fall('Z5 andere Praxis: Zuzahlungsbeleg buchbar', pg_temp.zahl('81200000-0000-4000-8000-00000000000b', '81000000-0000-4000-8000-00000000000b'), 'ok:1');

-- ── Ruecknahme durch das Backend ──
SELECT pg_temp.fall('R1 Backend nimmt die Markierung zurueck', pg_temp.state(
  $$UPDATE public.prescriptions SET extern_abgerechnet_am = NULL, extern_abgerechnet_von = NULL WHERE id = '81100000-0000-4000-8000-000000000001'$$), 'ok:1');
SELECT pg_temp.fall('R2 danach wieder aenderbar', pg_temp.state(
  $$UPDATE public.prescriptions SET anzahl_einheiten = 12 WHERE id = '81100000-0000-4000-8000-000000000001'$$), 'ok:1');

DO $$
DECLARE n int; f int; liste text;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE NOT ok), string_agg(fall || ' [' || COALESCE(detail, 'NULL') || ']', '; ' ORDER BY fall) FILTER (WHERE NOT ok)
    INTO n, f, liste FROM erg;
  IF n <> 29 THEN RAISE EXCEPTION 'FAIL: % statt 29 Faelle gelaufen', n; END IF;
  IF f > 0 THEN RAISE EXCEPTION 'FAIL: % von % Faellen rot: %', f, n, liste; END IF;
  RAISE NOTICE 'PASS: 0181 alle % Faelle gruen', n;
END $$;
ROLLBACK;
