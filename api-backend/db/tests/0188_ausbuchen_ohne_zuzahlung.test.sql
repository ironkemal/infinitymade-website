-- 0188_ausbuchen_ohne_zuzahlung.test.sql — PostgreSQL-Verifikation für Migration 0188
-- Nur synthetische Daten; läuft in Transaktion mit ROLLBACK am Ende.
\set ON_ERROR_STOP on

BEGIN;

CREATE TEMP TABLE _t0188_res (name text, ok boolean, detail text);
CREATE OR REPLACE FUNCTION pg_temp.assert0188(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO _t0188_res VALUES (p_name, COALESCE(p_ok, false), COALESCE(p_detail, ''));
  IF COALESCE(p_ok, false) THEN
    RAISE NOTICE 'PASS: %', p_name;
  ELSE
    RAISE WARNING 'FAIL: % — %', p_name, COALESCE(p_detail, '');
  END IF;
END $$;

-- Rechnung anlegen und abschliessen (ZU-Belege sind nie Entwurf: direkt 'sent' mit Nummer).
CREATE OR REPLACE FUNCTION pg_temp.rechnung0188(p_id uuid, p_art text, p_rx uuid, p_betrag numeric) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.invoices (id, owner_id, patient_id, patient_name, invoice_type, prescription_id, status, payment_status,
    total_patient, subtotal, aussteller_snapshot, empfaenger_snapshot, line_items, invoice_number)
  VALUES (p_id, '91880000-0000-4000-8000-00000000000a', '91880000-0000-4000-8000-00000000001a', 'Test Patient0188', p_art, p_rx,
    CASE WHEN p_art = 'zuzahlung' THEN 'sent' ELSE 'draft' END, 'pending', p_betrag, p_betrag,
    '{"name":"Praxis A"}'::jsonb, '{"name":"Test Patient0188"}'::jsonb,
    jsonb_build_array(jsonb_build_object('title', 'KG', 'quantity', 1, 'unit_price', p_betrag, 'price', p_betrag)),
    CASE WHEN p_art = 'zuzahlung' THEN 'ZU-0188-' || left(p_id::text, 4) END);
  IF p_art IS DISTINCT FROM 'zuzahlung' THEN
    PERFORM public.rechnung_abschliessen(p_id, '91880000-0000-4000-8000-00000000000a', '91880000-0000-4000-8000-00000000000a');
  END IF;
END $$;

-- 30 von 50 zahlen, Rest ausbuchen. Liefert die Antwort oder NULL + Fehlertext.
CREATE OR REPLACE FUNCTION pg_temp.ausbuchen0188(p_inv uuid, OUT antwort jsonb, OUT fehler text) RETURNS record
LANGUAGE plpgsql AS $$
BEGIN
  antwort := public.rechnung_zahlung_buchen(p_inv, '91880000-0000-4000-8000-00000000000a', '91880000-0000-4000-8000-00000000000a',
    30.00, CURRENT_DATE, '1000', 'Kasse', 'ausbuchen', NULL, NULL, 'Test 0188', 'bar');
EXCEPTION WHEN OTHERS THEN
  antwort := NULL; fehler := SQLSTATE || ' ' || SQLERRM;
END $$;

INSERT INTO auth.users (id, email) VALUES
  ('91880000-0000-4000-8000-00000000000a', 'owner-a-0188@synthetic.invalid')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.profiles (id, email, role, business_name, is_active, plan_status) VALUES
  ('91880000-0000-4000-8000-00000000000a', 'owner-a-0188@synthetic.invalid', 'owner', 'Praxis A 0188', true, 'active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.leads (id, owner_id, title, first_name, last_name) VALUES
  ('91880000-0000-4000-8000-00000000001a', '91880000-0000-4000-8000-00000000000a', 'Test Patient0188', 'Test', 'Patient0188')
ON CONFLICT (id) DO NOTHING;

-- a1 privat · a2 selbstzahler · a3 bg · a4 kassen (gkv-Rechnung) · a5 Art NULL · a6 kassen (ZU-Beleg)
INSERT INTO public.prescriptions (id, owner_id, patient_id, therapie_bereich, status, anzahl_einheiten, heilmittel, rezeptart, zuzahlung_eur) VALUES
  ('91880000-0000-4000-8000-0000000000a1', '91880000-0000-4000-8000-00000000000a', '91880000-0000-4000-8000-00000000001a', 'physio', 'in_therapy', 6, 'KG', 'privat', NULL),
  ('91880000-0000-4000-8000-0000000000a2', '91880000-0000-4000-8000-00000000000a', '91880000-0000-4000-8000-00000000001a', 'physio', 'in_therapy', 6, 'KG', 'selbstzahler', NULL),
  ('91880000-0000-4000-8000-0000000000a3', '91880000-0000-4000-8000-00000000000a', '91880000-0000-4000-8000-00000000001a', 'physio', 'in_therapy', 6, 'KG', 'bg', NULL),
  ('91880000-0000-4000-8000-0000000000a4', '91880000-0000-4000-8000-00000000000a', '91880000-0000-4000-8000-00000000001a', 'physio', 'in_therapy', 6, 'KG', 'kassen', 50.00),
  ('91880000-0000-4000-8000-0000000000a5', '91880000-0000-4000-8000-00000000000a', '91880000-0000-4000-8000-00000000001a', 'physio', 'in_therapy', 6, 'KG', NULL, 50.00),
  ('91880000-0000-4000-8000-0000000000a6', '91880000-0000-4000-8000-00000000000a', '91880000-0000-4000-8000-00000000001a', 'physio', 'in_therapy', 6, 'KG', 'kassen', 50.00)
ON CONFLICT (id) DO NOTHING;

-- T1: ACL unverändert — nur service_role
DO $$
DECLARE
  sig text := 'public.rechnung_zahlung_buchen(uuid,uuid,uuid,numeric,date,text,text,text,text,text,text,text)';
BEGIN
  PERFORM pg_temp.assert0188('T1 ACL buchen nur service_role',
    NOT has_function_privilege('anon', sig, 'EXECUTE') AND NOT has_function_privilege('authenticated', sig, 'EXECUTE')
      AND has_function_privilege('service_role', sig, 'EXECUTE'));
END $$;

-- T2–T4: Privat-, Selbstzahler-, BG-Rechnung mit Verordnung: Rest ausbuchbar
DO $$
DECLARE
  r record;
  v record;
  b public.belegliste;
  v_aus public.rechnung_zahlungen;
  v_belege int;
  v_kassiert timestamptz;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('T2', 'privat',       '91880000-0000-4000-8000-0000000000b1'::uuid, '91880000-0000-4000-8000-0000000000a1'::uuid),
    ('T3', 'selbstzahler', '91880000-0000-4000-8000-0000000000b2'::uuid, '91880000-0000-4000-8000-0000000000a2'::uuid),
    ('T4', 'bg',           '91880000-0000-4000-8000-0000000000b3'::uuid, '91880000-0000-4000-8000-0000000000a3'::uuid)
  ) AS t(nr, art, inv, rx) LOOP
    PERFORM pg_temp.rechnung0188(r.inv, r.art, r.rx, 50.00);
    SELECT * INTO v FROM pg_temp.ausbuchen0188(r.inv);
    SELECT * INTO v_aus FROM public.rechnung_zahlungen WHERE invoice_id = r.inv AND art = 'ausbuchung';
    SELECT count(*) INTO v_belege FROM public.belegliste WHERE invoice_id = r.inv;
    SELECT * INTO b FROM public.belegliste WHERE invoice_id = r.inv ORDER BY beleg_nr DESC LIMIT 1;
    SELECT zuzahlung_kassiert_am INTO v_kassiert FROM public.prescriptions WHERE id = r.rx;
    PERFORM pg_temp.assert0188(r.nr || ' ' || r.art || '-Rechnung mit VO: Rest ausgebucht, ein rechnung-Beleg, kein Vermerk',
      v.fehler IS NULL AND (v.antwort->>'payment_status') = 'paid' AND (v.antwort->>'offen_eur')::numeric = 0
        AND v_aus.betrag_eur = 20.00 AND v_aus.gegenkonto_code = '8700'
        AND v_belege = 1 AND b.type = 'rechnung' AND b.prescription_id IS NULL AND b.amount_eur = 30.00
        AND v_kassiert IS NULL,
      format('fehler=%s antwort=%s aus=%s belege=%s type=%s vermerk=%s', v.fehler, v.antwort, v_aus.betrag_eur, v_belege, b.type, v_kassiert));
  END LOOP;
END $$;

-- T5–T7: Zuzahlungsrechnungen (gkv, Art NULL, zuzahlung) mit Verordnung bleiben gesperrt, nichts gebucht
DO $$
DECLARE
  r record;
  v record;
  v_zeilen int;
  v_belege int;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('T5', 'gkv',       '91880000-0000-4000-8000-0000000000b4'::uuid, '91880000-0000-4000-8000-0000000000a4'::uuid),
    ('T6', NULL,        '91880000-0000-4000-8000-0000000000b5'::uuid, '91880000-0000-4000-8000-0000000000a5'::uuid),
    ('T7', 'zuzahlung', '91880000-0000-4000-8000-0000000000b6'::uuid, '91880000-0000-4000-8000-0000000000a6'::uuid)
  ) AS t(nr, art, inv, rx) LOOP
    PERFORM pg_temp.rechnung0188(r.inv, r.art, r.rx, 50.00);
    SELECT * INTO v FROM pg_temp.ausbuchen0188(r.inv);
    SELECT count(*) INTO v_zeilen FROM public.rechnung_zahlungen WHERE invoice_id = r.inv;
    SELECT count(*) INTO v_belege FROM public.belegliste WHERE invoice_id = r.inv;
    PERFORM pg_temp.assert0188(r.nr || ' ' || COALESCE(r.art, 'NULL') || '-Rechnung mit VO: Ausbuchen abgelehnt (23514), nichts gebucht',
      v.antwort IS NULL AND v.fehler LIKE '23514 %Zuzahlungskorrektur%' AND v_zeilen = 0 AND v_belege = 0,
      format('fehler=%s zeilen=%s belege=%s', v.fehler, v_zeilen, v_belege));
  END LOOP;
END $$;

-- T8: Privatrechnung ohne Verordnung: Ausbuchen wie bisher
DO $$
DECLARE
  inv uuid := '91880000-0000-4000-8000-0000000000b7';
  v record;
BEGIN
  PERFORM pg_temp.rechnung0188(inv, 'privat', NULL, 50.00);
  SELECT * INTO v FROM pg_temp.ausbuchen0188(inv);
  PERFORM pg_temp.assert0188('T8 Privatrechnung ohne VO: Ausbuchen unverändert möglich',
    v.fehler IS NULL AND (v.antwort->>'payment_status') = 'paid'
      AND (SELECT count(*) FROM public.rechnung_zahlungen WHERE invoice_id = inv AND art = 'ausbuchung') = 1,
    format('fehler=%s antwort=%s', v.fehler, v.antwort));
END $$;

-- T9: Privatrechnung mit VO, „offen lassen“: Teilzahlung bleibt partial, keine Ausbuchung
DO $$
DECLARE
  inv uuid := '91880000-0000-4000-8000-0000000000b8';
  v_pay jsonb;
BEGIN
  PERFORM pg_temp.rechnung0188(inv, 'privat', '91880000-0000-4000-8000-0000000000a1', 50.00);
  v_pay := public.rechnung_zahlung_buchen(inv, '91880000-0000-4000-8000-00000000000a', '91880000-0000-4000-8000-00000000000a',
    30.00, CURRENT_DATE, '1000', 'Kasse', 'offen_lassen', NULL, NULL, 'Test 0188', 'bar');
  PERFORM pg_temp.assert0188('T9 Privatrechnung mit VO, offen lassen: partial, Rest 20, keine Ausbuchung',
    (v_pay->>'payment_status') = 'partial' AND (v_pay->>'offen_eur')::numeric = 20.00
      AND (SELECT count(*) FROM public.rechnung_zahlungen WHERE invoice_id = inv AND art = 'ausbuchung') = 0,
    format('antwort=%s', v_pay));
END $$;

DO $$
DECLARE v_fail int; v_all int;
BEGIN
  SELECT count(*) FILTER (WHERE NOT ok), count(*) INTO v_fail, v_all FROM _t0188_res;
  RAISE NOTICE '0188: % von % bestanden', v_all - v_fail, v_all;
  IF v_fail > 0 THEN
    RAISE EXCEPTION '0188_ausbuchen_ohne_zuzahlung.test.sql: % Fehlgeschlagen', v_fail;
  END IF;
END $$;

ROLLBACK;
