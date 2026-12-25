-- Nachweis fuer 0194_rechnung_zahlungsziel.sql. Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette).
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users(id) VALUES ('94000000-0000-4000-8000-00000000000a'), ('94000000-0000-4000-8000-00000000000b');
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('94000000-0000-4000-8000-00000000000a', 'owner', NULL, true), ('94000000-0000-4000-8000-00000000000b', 'owner', NULL, true)
ON CONFLICT (id) DO UPDATE SET role = 'owner', owner_id = NULL;
INSERT INTO public.prescriptions(id, owner_id, status, rezeptart, therapie_bereich) VALUES
  ('94100000-0000-4000-8000-000000000001', '94000000-0000-4000-8000-00000000000a', 'confirmed', 'kassen', 'physio');

CREATE TEMP TABLE erg(fall text PRIMARY KEY, ok boolean NOT NULL);
CREATE FUNCTION pg_temp.fall(p_fall text, p_ok boolean, p_detail text DEFAULT '') RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO erg VALUES (p_fall, COALESCE(p_ok, false));
  IF COALESCE(p_ok, false) THEN RAISE NOTICE 'PASS: %', p_fall; ELSE RAISE NOTICE 'FAIL: % — %', p_fall, p_detail; END IF;
END $$;
CREATE FUNCTION pg_temp.state(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE p_sql; RETURN 'ok'; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $$;
CREATE FUNCTION pg_temp.id(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('94200000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.ziel(n int) RETURNS date LANGUAGE sql AS $$ SELECT faellig_am FROM public.invoices WHERE id = pg_temp.id(n) $$;
CREATE FUNCTION pg_temp.entwurf(n int, p_typ text, p_owner uuid DEFAULT '94000000-0000-4000-8000-00000000000a') RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.invoices(id, owner_id, patient_name, invoice_type, status, payment_status, total_patient, issued_at, faellig_am, aussteller_snapshot, empfaenger_snapshot)
  VALUES (pg_temp.id(n), p_owner, 'T0194', p_typ, 'draft', 'pending', 100, '2026-01-01', '2020-01-01', '{"name":"P"}', '{"name":"E"}') $$;
-- Erwartung unabhaengig vom Code gerechnet: erster Werktag Mo-Fr ab Tag 14.
CREATE FUNCTION pg_temp.soll(d date) RETURNS date LANGUAGE sql IMMUTABLE AS
  $$ SELECT min(t)::date FROM generate_series(d + 14, d + 17, interval '1 day') t WHERE to_char(t, 'ID')::int < 6 $$;

DO $$
DECLARE heute date := (now() AT TIME ZONE 'Europe/Berlin')::date; a text := '94000000-0000-4000-8000-00000000000a'; r text;
BEGIN
  PERFORM pg_temp.entwurf(1, 'privat'); PERFORM pg_temp.entwurf(2, 'selbstzahler'); PERFORM pg_temp.entwurf(3, 'bg');
  PERFORM pg_temp.entwurf(4, 'gkv'); PERFORM pg_temp.entwurf(5, NULL); PERFORM pg_temp.entwurf(6, 'privat'); PERFORM pg_temp.entwurf(7, 'privat');
  PERFORM pg_temp.fall('T1 Entwurf ohne Ziel, Wert des Aufrufers verworfen', (SELECT bool_and(faellig_am IS NULL) FROM public.invoices WHERE patient_name = 'T0194'));
  UPDATE public.invoices SET faellig_am = '2020-01-01', notes = 'x' WHERE id = pg_temp.id(1);
  PERFORM pg_temp.fall('T2 Entwurf bleibt Entwurf: kein Ziel', pg_temp.ziel(1) IS NULL);

  PERFORM public.rechnung_abschliessen(pg_temp.id(1), a::uuid, a::uuid);
  PERFORM pg_temp.fall('T3 privat ueber Abschliessen', pg_temp.ziel(1) = pg_temp.soll(heute), pg_temp.ziel(1)::text);
  UPDATE public.invoices SET status = 'paid', faellig_am = '2020-01-01' WHERE id = pg_temp.id(2);
  PERFORM pg_temp.fall('T4 selbstzahler direkt bezahlt, Wert des Aufrufers verworfen', pg_temp.ziel(2) = pg_temp.soll(heute), pg_temp.ziel(2)::text);
  UPDATE public.invoices SET status = 'sent' WHERE id IN (pg_temp.id(3), pg_temp.id(4), pg_temp.id(5));
  PERFORM pg_temp.fall('T5 bg, gkv und ohne Belegart: kein Ziel', pg_temp.ziel(3) IS NULL AND pg_temp.ziel(4) IS NULL AND pg_temp.ziel(5) IS NULL);
  UPDATE public.invoices SET status = 'cancelled' WHERE id = pg_temp.id(6);
  PERFORM pg_temp.fall('T6 verworfener Entwurf: kein Ziel', pg_temp.ziel(6) IS NULL);

  PERFORM pg_temp.fall('T7 Ziel nach Ausstellung gesperrt', pg_temp.state(format('UPDATE public.invoices SET faellig_am = faellig_am + 1 WHERE id = %L', pg_temp.id(1))) = '23514');
  PERFORM pg_temp.fall('T8 Ziel loeschen gesperrt', pg_temp.state(format('UPDATE public.invoices SET faellig_am = NULL WHERE id = %L', pg_temp.id(1))) = '23514');
  PERFORM pg_temp.fall('T9 Altbeleg nachtraeglich datieren gesperrt', pg_temp.state(format('UPDATE public.invoices SET faellig_am = %L WHERE id = %L', heute, pg_temp.id(3))) = '23514');
  PERFORM pg_temp.fall('T10 Zahlungsstatus bleibt aenderbar', pg_temp.state(format('UPDATE public.invoices SET payment_status = ''partial'' WHERE id = %L', pg_temp.id(1))) = 'ok');

  INSERT INTO public.invoices(id, owner_id, patient_name, invoice_type, status, total_patient, storno_von, faellig_am)
    VALUES (pg_temp.id(8), a::uuid, 'T0194', 'selbstzahler', 'sent', -100, pg_temp.id(2), '2020-01-01');
  PERFORM pg_temp.fall('T11 Gegenbeleg: kein Ziel', pg_temp.ziel(8) IS NULL);

  r := 'INSERT INTO public.mahnungen(owner_id, invoice_id, prescription_id, mahnung_nr, level, amount_eur, original_faelligkeit, neue_faelligkeit) VALUES (%L, %L, %L, 0, 1, 10, now(), now())';
  PERFORM pg_temp.fall('T12 Mahnung zur Rechnung', pg_temp.state(format(r, a, pg_temp.id(1), NULL)) = 'ok');
  PERFORM pg_temp.fall('T13 zwei Quellen abgelehnt', pg_temp.state(format(r, a, pg_temp.id(1), '94100000-0000-4000-8000-000000000001')) = '23514');
  PERFORM pg_temp.fall('T14 keine Quelle abgelehnt', pg_temp.state(format(r, a, NULL, NULL)) = '23514');
  PERFORM pg_temp.fall('T15 Mahnung zur Verordnung wie bisher', pg_temp.state(format(r, a, NULL, '94100000-0000-4000-8000-000000000001')) = 'ok');
  PERFORM pg_temp.fall('T16 Rechnung einer fremden Praxis abgelehnt', pg_temp.state(format(r, '94000000-0000-4000-8000-00000000000b', pg_temp.id(1), NULL)) = '23503');
  -- RESTRICT meldet bis PostgreSQL 17 23503, ab 18 23001.
  r := pg_temp.state(format('DELETE FROM public.invoices WHERE id = %L', pg_temp.id(1)));
  PERFORM pg_temp.fall('T17 gemahnte Rechnung nicht loeschbar', r IN ('23503', '23001') AND EXISTS (SELECT 1 FROM public.invoices WHERE id = pg_temp.id(1))
    AND EXISTS (SELECT 1 FROM public.mahnungen WHERE invoice_id = pg_temp.id(1)), r);
  PERFORM pg_temp.fall('T18 Entwurf weiter loeschbar', pg_temp.state(format('DELETE FROM public.invoices WHERE id = %L', pg_temp.id(7))) = 'ok');
END $$;

-- Wochentage: Trigger mit festem Ausstellungstag ohne die uebrigen Trigger pruefen.
CREATE TEMP TABLE probe(status text, storno_von uuid, invoice_type text, issued_at date, faellig_am date);
CREATE TRIGGER z BEFORE INSERT OR UPDATE ON probe FOR EACH ROW EXECUTE FUNCTION public.invoice_zahlungsziel();
INSERT INTO probe SELECT 'draft', NULL, 'privat', d::date, NULL FROM generate_series(date '2026-12-01', date '2027-01-31', interval '1 day') d;
UPDATE probe SET status = 'sent';
SELECT pg_temp.fall('T19 jeder Tag im Dezember/Januar: 14 Tage, Wochenende auf Montag',
  bool_and(faellig_am = pg_temp.soll(issued_at)) AND count(*) = 62, string_agg(issued_at || '>' || faellig_am, ' ')) FROM probe;
SELECT pg_temp.fall('T20 Funktion nicht direkt ausfuehrbar', NOT has_function_privilege('authenticated', 'public.invoice_zahlungsziel()', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.invoice_zahlungsziel()', 'EXECUTE'));
DO $$ BEGIN IF EXISTS (SELECT 1 FROM erg WHERE NOT ok) THEN RAISE EXCEPTION 'ERROR: 0194 nicht bestanden'; END IF; END $$;
ROLLBACK;
