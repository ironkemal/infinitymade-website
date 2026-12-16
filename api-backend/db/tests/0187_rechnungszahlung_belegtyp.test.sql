-- 0187_rechnungszahlung_belegtyp.test.sql — PostgreSQL-Verifikation für Migration 0187
-- Nur synthetische Daten; läuft in Transaktion mit ROLLBACK am Ende.
\set ON_ERROR_STOP on

BEGIN;

CREATE TEMP TABLE _t0187_res (name text, ok boolean, detail text);
CREATE OR REPLACE FUNCTION pg_temp.assert0187(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO _t0187_res VALUES (p_name, COALESCE(p_ok, false), COALESCE(p_detail, ''));
  IF COALESCE(p_ok, false) THEN
    RAISE NOTICE 'PASS: %', p_name;
  ELSE
    RAISE WARNING 'FAIL: % — %', p_name, COALESCE(p_detail, '');
  END IF;
END $$;

-- Saldo je Verordnung wie SALDO_BELEGARTEN / Trigger.
CREATE OR REPLACE FUNCTION pg_temp.saldo0187(p_rx uuid) RETURNS numeric
LANGUAGE sql AS $$
  SELECT coalesce(sum(amount_eur), 0) FROM public.belegliste
   WHERE prescription_id = p_rx AND type IN ('zuzahlung', 'storno', 'erstattung');
$$;

-- Rechnung anlegen und abschliessen.
CREATE OR REPLACE FUNCTION pg_temp.rechnung0187(p_id uuid, p_art text, p_rx uuid, p_betrag numeric) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  -- ZU-Belege sind nie Entwurf (invoices_zuzahlung_nie_entwurf): sie entstehen direkt als 'sent' mit Nummer.
  INSERT INTO public.invoices (id, owner_id, patient_id, patient_name, invoice_type, prescription_id, status, payment_status,
    total_patient, subtotal, aussteller_snapshot, empfaenger_snapshot, line_items, invoice_number)
  VALUES (p_id, '91870000-0000-4000-8000-00000000000a', '91870000-0000-4000-8000-00000000001a', 'Test Patient0187', p_art, p_rx,
    CASE WHEN p_art = 'zuzahlung' THEN 'sent' ELSE 'draft' END, 'pending', p_betrag, p_betrag,
    '{"name":"Praxis A"}'::jsonb, '{"name":"Test Patient0187"}'::jsonb,
    jsonb_build_array(jsonb_build_object('title', 'KG', 'quantity', 1, 'unit_price', p_betrag, 'price', p_betrag)),
    CASE WHEN p_art = 'zuzahlung' THEN 'ZU-0187-' || left(p_id::text, 4) END);
  IF p_art IS DISTINCT FROM 'zuzahlung' THEN
    PERFORM public.rechnung_abschliessen(p_id, '91870000-0000-4000-8000-00000000000a', '91870000-0000-4000-8000-00000000000a');
  END IF;
END $$;

INSERT INTO auth.users (id, email) VALUES
  ('91870000-0000-4000-8000-00000000000a', 'owner-a-0187@synthetic.invalid')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.profiles (id, email, role, business_name, is_active, plan_status) VALUES
  ('91870000-0000-4000-8000-00000000000a', 'owner-a-0187@synthetic.invalid', 'owner', 'Praxis A 0187', true, 'active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.leads (id, owner_id, title, first_name, last_name) VALUES
  ('91870000-0000-4000-8000-00000000001a', '91870000-0000-4000-8000-00000000000a', 'Test Patient0187', 'Test', 'Patient0187')
ON CONFLICT (id) DO NOTHING;

-- rx1: Kassen-VO mit Zuzahlung (Mischfall-Träger) · rx3: Kassen-VO für Zuzahlungsrechnung · rx4: Altbeleg · rx5: Art NULL
INSERT INTO public.prescriptions (id, owner_id, patient_id, therapie_bereich, status, anzahl_einheiten, heilmittel, rezeptart, zuzahlung_eur) VALUES
  ('91870000-0000-4000-8000-0000000000a1', '91870000-0000-4000-8000-00000000000a', '91870000-0000-4000-8000-00000000001a', 'physio', 'in_therapy', 6, 'KG', 'kassen', 20.00),
  ('91870000-0000-4000-8000-0000000000a3', '91870000-0000-4000-8000-00000000000a', '91870000-0000-4000-8000-00000000001a', 'physio', 'in_therapy', 6, 'KG', 'kassen', 15.00),
  ('91870000-0000-4000-8000-0000000000a4', '91870000-0000-4000-8000-00000000000a', '91870000-0000-4000-8000-00000000001a', 'physio', 'in_therapy', 6, 'KG', 'privat', NULL),
  ('91870000-0000-4000-8000-0000000000a5', '91870000-0000-4000-8000-00000000000a', '91870000-0000-4000-8000-00000000001a', 'physio', 'in_therapy', 6, 'KG', 'kassen', 12.00)
ON CONFLICT (id) DO NOTHING;

-- T1: ACL unverändert — die drei Funktionen nur für service_role
DO $$
DECLARE
  sig text;
  v_anon boolean; v_auth boolean; v_srv boolean;
BEGIN
  FOREACH sig IN ARRAY ARRAY[
    'public.rechnung_zahlung_buchen(uuid,uuid,uuid,numeric,date,text,text,text,text,text,text,text)',
    'public.rechnung_zahlung_erstatten(uuid,uuid,uuid,numeric,date,text,text,text,text)',
    'public.rechnung_zahlung_stornieren(uuid,uuid,uuid,text)'] LOOP
    v_anon := has_function_privilege('anon', sig, 'EXECUTE');
    v_auth := has_function_privilege('authenticated', sig, 'EXECUTE');
    v_srv  := has_function_privilege('service_role', sig, 'EXECUTE');
    PERFORM pg_temp.assert0187('T1 ACL nur service_role: ' || sig, (NOT v_anon) AND (NOT v_auth) AND v_srv,
      format('anon=%s auth=%s service_role=%s', v_anon, v_auth, v_srv));
  END LOOP;
END $$;

-- T2–T6: Mischfall Kassen-VO rx1 + Privat-/Selbstzahler-/BG-Rechnung derselben VO
DO $$
DECLARE
  a    uuid := '91870000-0000-4000-8000-00000000000a';
  p    uuid := '91870000-0000-4000-8000-00000000001a';
  rx1  uuid := '91870000-0000-4000-8000-0000000000a1';
  inv_p uuid := '91870000-0000-4000-8000-0000000000b1';
  inv_s uuid := '91870000-0000-4000-8000-0000000000b2';
  inv_g uuid := '91870000-0000-4000-8000-0000000000b3';
  v_pay jsonb; v_z uuid; v_res jsonb;
  b public.belegliste;
  zz public.belegliste;
  v_ok boolean; v_err text;
  v_kassiert timestamptz;
BEGIN
  -- T2: Privatzahlung mit VO -> 'rechnung' ohne prescription_id, kein Kassiervermerk, Saldo rx1 bleibt 0
  PERFORM pg_temp.rechnung0187(inv_p, 'privat', rx1, 50.00);
  v_pay := public.rechnung_zahlung_buchen(inv_p, a, a, 50.00, CURRENT_DATE, '1000', 'Kasse', 'offen_lassen', NULL, NULL, 'Privat', 'bar');
  v_z := (v_pay->>'zahlung_id')::uuid;
  SELECT * INTO b FROM public.belegliste WHERE invoice_id = inv_p AND type <> 'erstattung' ORDER BY beleg_nr DESC LIMIT 1;
  SELECT zuzahlung_kassiert_am INTO v_kassiert FROM public.prescriptions WHERE id = rx1;
  PERFORM pg_temp.assert0187('T2 Privatzahlung mit VO = rechnung ohne prescription_id, kein Vermerk',
    b.type = 'rechnung' AND b.prescription_id IS NULL AND b.invoice_id = inv_p AND v_kassiert IS NULL
      AND (v_pay->>'payment_status') = 'paid' AND pg_temp.saldo0187(rx1) = 0,
    format('type=%s rx=%s vermerk=%s saldo=%s status=%s', b.type, b.prescription_id, v_kassiert, pg_temp.saldo0187(rx1), v_pay->>'payment_status'));

  -- T3: Mischfall — echte Zuzahlung danach buchbar (Saldo 0 erwartet), Vermerk wie in der App setzen
  zz := public.zuzahlung_beleg_buchen(a, rx1, 20.00, 0, p, NULL, NULL, 'Zuzahlung bar 0187', a, 'bar');
  UPDATE public.prescriptions SET zuzahlung_kassiert_am = now(), zuzahlung_kassiert_von = a, zuzahlung_kassiert_eur = 20.00, zuzahlung_zahlart = 'bar' WHERE id = rx1;
  PERFORM pg_temp.assert0187('T3 Mischfall: Zuzahlung nach Privatzahlung buchbar, Saldo = 20',
    zz.type = 'zuzahlung' AND pg_temp.saldo0187(rx1) = 20.00, format('saldo=%s', pg_temp.saldo0187(rx1)));

  -- T4: Teilerstattung der Privatzahlung -> Erstattung ohne prescription_id, kein 23514, Saldo + Vermerk rx1 bleiben
  v_ok := true; v_err := '';
  BEGIN
    v_res := public.rechnung_zahlung_erstatten(v_z, a, a, 10.00, CURRENT_DATE, '1000', 'Kasse', 'Kulanz', 'bar');
  EXCEPTION WHEN OTHERS THEN v_ok := false; v_err := SQLSTATE || ' ' || SQLERRM;
  END;
  SELECT * INTO b FROM public.belegliste WHERE invoice_id = inv_p AND type = 'erstattung' ORDER BY beleg_nr DESC LIMIT 1;
  SELECT zuzahlung_kassiert_am INTO v_kassiert FROM public.prescriptions WHERE id = rx1;
  PERFORM pg_temp.assert0187('T4 Erstattung neuer Privatzahlung: ohne prescription_id, Saldo/Vermerk rx1 unverändert',
    v_ok AND b.amount_eur = -10.00 AND b.prescription_id IS NULL AND pg_temp.saldo0187(rx1) = 20.00 AND v_kassiert IS NOT NULL
      AND (v_res->>'payment_status') = 'partial',
    format('ok=%s err=%s rx=%s saldo=%s vermerk=%s', v_ok, v_err, b.prescription_id, pg_temp.saldo0187(rx1), v_kassiert));

  -- T5: Selbstzahlerzahlung mit VO stornieren -> Gegenbeleg ohne prescription_id, Saldo + Vermerk rx1 bleiben
  PERFORM pg_temp.rechnung0187(inv_s, 'selbstzahler', rx1, 30.00);
  v_pay := public.rechnung_zahlung_buchen(inv_s, a, a, 30.00, CURRENT_DATE, '1000', 'Kasse', 'offen_lassen', NULL, NULL, 'SZ', 'bar');
  SELECT * INTO b FROM public.belegliste WHERE invoice_id = inv_s ORDER BY beleg_nr DESC LIMIT 1;
  v_ok := b.type = 'rechnung' AND b.prescription_id IS NULL;
  v_res := public.rechnung_zahlung_stornieren((v_pay->>'zahlung_id')::uuid, a, a, 'Fehlbuchung');
  SELECT * INTO b FROM public.belegliste WHERE invoice_id = inv_s AND type = 'storno' ORDER BY beleg_nr DESC LIMIT 1;
  SELECT zuzahlung_kassiert_am INTO v_kassiert FROM public.prescriptions WHERE id = rx1;
  PERFORM pg_temp.assert0187('T5 Storno Selbstzahlerzahlung: ohne prescription_id, Saldo/Vermerk rx1 unverändert',
    v_ok AND b.amount_eur = -30.00 AND b.prescription_id IS NULL AND pg_temp.saldo0187(rx1) = 20.00 AND v_kassiert IS NOT NULL
      AND (v_res->>'payment_status') = 'pending',
    format('rx=%s saldo=%s vermerk=%s', b.prescription_id, pg_temp.saldo0187(rx1), v_kassiert));

  -- T6: BG-Zahlung mit VO -> rechnung ohne prescription_id
  PERFORM pg_temp.rechnung0187(inv_g, 'bg', rx1, 40.00);
  PERFORM public.rechnung_zahlung_buchen(inv_g, a, a, 40.00, CURRENT_DATE, '1200', 'Bank', 'offen_lassen', NULL, NULL, 'BG', 'ueberweisung');
  SELECT * INTO b FROM public.belegliste WHERE invoice_id = inv_g ORDER BY beleg_nr DESC LIMIT 1;
  PERFORM pg_temp.assert0187('T6 BG-Zahlung mit VO = rechnung ohne prescription_id',
    b.type = 'rechnung' AND b.prescription_id IS NULL AND pg_temp.saldo0187(rx1) = 20.00,
    format('type=%s rx=%s', b.type, b.prescription_id));
END $$;

-- T7–T8: Zuzahlungsrechnung und Rechnung ohne Art: unverändert 'zuzahlung' mit prescription_id + Vermerk
DO $$
DECLARE
  a    uuid := '91870000-0000-4000-8000-00000000000a';
  rx3  uuid := '91870000-0000-4000-8000-0000000000a3';
  rx5  uuid := '91870000-0000-4000-8000-0000000000a5';
  inv_z uuid := '91870000-0000-4000-8000-0000000000c1';
  inv_n uuid := '91870000-0000-4000-8000-0000000000c2';
  v_pay jsonb;
  b public.belegliste;
  v_kassiert timestamptz; v_eur numeric;
BEGIN
  PERFORM pg_temp.rechnung0187(inv_z, 'zuzahlung', rx3, 15.00);
  v_pay := public.rechnung_zahlung_buchen(inv_z, a, a, 15.00, CURRENT_DATE, '1000', 'Kasse', 'offen_lassen', NULL, NULL, 'ZU', 'bar');
  SELECT * INTO b FROM public.belegliste WHERE invoice_id = inv_z ORDER BY beleg_nr DESC LIMIT 1;
  SELECT zuzahlung_kassiert_am, zuzahlung_kassiert_eur INTO v_kassiert, v_eur FROM public.prescriptions WHERE id = rx3;
  PERFORM pg_temp.assert0187('T7a Zuzahlungsrechnung: zuzahlung mit prescription_id, Vermerk gesetzt',
    b.type = 'zuzahlung' AND b.prescription_id = rx3 AND v_kassiert IS NOT NULL AND v_eur = 15.00 AND pg_temp.saldo0187(rx3) = 15.00,
    format('type=%s rx=%s vermerk=%s', b.type, b.prescription_id, v_kassiert));

  PERFORM public.rechnung_zahlung_stornieren((v_pay->>'zahlung_id')::uuid, a, a, 'Fehlbuchung');
  SELECT * INTO b FROM public.belegliste WHERE invoice_id = inv_z AND type = 'storno' ORDER BY beleg_nr DESC LIMIT 1;
  SELECT zuzahlung_kassiert_am INTO v_kassiert FROM public.prescriptions WHERE id = rx3;
  PERFORM pg_temp.assert0187('T7b Storno Zuzahlungsrechnung: Gegenbeleg mit prescription_id, Vermerk zurückgenommen',
    b.prescription_id = rx3 AND pg_temp.saldo0187(rx3) = 0 AND v_kassiert IS NULL,
    format('rx=%s saldo=%s vermerk=%s', b.prescription_id, pg_temp.saldo0187(rx3), v_kassiert));

  PERFORM pg_temp.rechnung0187(inv_n, NULL, rx5, 12.00);
  PERFORM public.rechnung_zahlung_buchen(inv_n, a, a, 12.00, CURRENT_DATE, '1000', 'Kasse', 'offen_lassen', NULL, NULL, 'ohne Art', 'bar');
  SELECT * INTO b FROM public.belegliste WHERE invoice_id = inv_n ORDER BY beleg_nr DESC LIMIT 1;
  PERFORM pg_temp.assert0187('T8 Rechnung ohne Art mit VO: unverändert zuzahlung mit prescription_id',
    b.type = 'zuzahlung' AND b.prescription_id = rx5, format('type=%s rx=%s', b.type, b.prescription_id));
END $$;

-- T9: Altbeleg — 'zuzahlung' mit prescription_id auf Privatrechnung (vor 0187 gebucht): Erstattung behält den Bezug
DO $$
DECLARE
  a    uuid := '91870000-0000-4000-8000-00000000000a';
  p    uuid := '91870000-0000-4000-8000-00000000001a';
  rx4  uuid := '91870000-0000-4000-8000-0000000000a4';
  inv_a uuid := '91870000-0000-4000-8000-0000000000d1';
  v_beleg uuid; v_z uuid;
  b public.belegliste;
  v_ok boolean := true; v_err text := '';
BEGIN
  PERFORM pg_temp.rechnung0187(inv_a, 'privat', rx4, 25.00);
  -- Zustand wie von 0183 gebucht nachstellen (synthetisch).
  INSERT INTO public.belegliste (owner_id, type, amount_eur, patient_id, prescription_id, invoice_id, reference_text, zahlart, created_by)
  VALUES (a, 'zuzahlung', 25.00, p, rx4, inv_a, 'Zahlungseingang Rechnung (Altbestand 0187-Test)', 'bar', a)
  RETURNING id INTO v_beleg;
  INSERT INTO public.rechnung_zahlungen (owner_id, invoice_id, art, betrag_eur, zahlungsdatum, gegenkonto_code, gegenkonto_label, bemerkung, beleg_id, created_by)
  VALUES (a, inv_a, 'zahlung', 25.00, CURRENT_DATE, '1000', 'Kasse', 'Altbestand', v_beleg, a)
  RETURNING id INTO v_z;
  UPDATE public.invoices SET payment_status = 'paid', status = 'paid', paid_at = now() WHERE id = inv_a;

  BEGIN
    PERFORM public.rechnung_zahlung_erstatten(v_z, a, a, 25.00, CURRENT_DATE, '1000', 'Kasse', 'Rueckgabe', 'bar');
  EXCEPTION WHEN OTHERS THEN v_ok := false; v_err := SQLSTATE || ' ' || SQLERRM;
  END;
  SELECT * INTO b FROM public.belegliste WHERE invoice_id = inv_a AND type = 'erstattung' ORDER BY beleg_nr DESC LIMIT 1;
  PERFORM pg_temp.assert0187('T9 Altbeleg zuzahlung auf Privatrechnung: Erstattung mit prescription_id, Saldo wieder 0',
    v_ok AND b.prescription_id = rx4 AND pg_temp.saldo0187(rx4) = 0,
    format('ok=%s err=%s rx=%s saldo=%s', v_ok, v_err, b.prescription_id, pg_temp.saldo0187(rx4)));
END $$;

-- T10–T13: Nachträge aus dem db-ustasi-Review 16.12.
INSERT INTO public.prescriptions (id, owner_id, patient_id, therapie_bereich, status, anzahl_einheiten, heilmittel, rezeptart, zuzahlung_eur) VALUES
  ('91870000-0000-4000-8000-0000000000a6', '91870000-0000-4000-8000-00000000000a', '91870000-0000-4000-8000-00000000001a', 'physio', 'in_therapy', 6, 'KG', 'kassen', 18.00),
  ('91870000-0000-4000-8000-0000000000a7', '91870000-0000-4000-8000-00000000000a', '91870000-0000-4000-8000-00000000001a', 'physio', 'in_therapy', 6, 'KG', 'kassen', 10.00),
  ('91870000-0000-4000-8000-0000000000a8', '91870000-0000-4000-8000-00000000000a', '91870000-0000-4000-8000-00000000001a', 'physio', 'in_therapy', 6, 'KG', 'privat', NULL),
  ('91870000-0000-4000-8000-0000000000a9', '91870000-0000-4000-8000-00000000000a', '91870000-0000-4000-8000-00000000001a', 'physio', 'in_therapy', 6, 'KG', 'privat', NULL)
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE
  a    uuid := '91870000-0000-4000-8000-00000000000a';
  p    uuid := '91870000-0000-4000-8000-00000000001a';
  rx6  uuid := '91870000-0000-4000-8000-0000000000a6';
  rx7  uuid := '91870000-0000-4000-8000-0000000000a7';
  rx8  uuid := '91870000-0000-4000-8000-0000000000a8';
  rx9  uuid := '91870000-0000-4000-8000-0000000000a9';
  inv_z uuid := '91870000-0000-4000-8000-0000000000e1';
  inv_k uuid := '91870000-0000-4000-8000-0000000000e2';
  inv_o uuid := '91870000-0000-4000-8000-0000000000e3';
  inv_s uuid := '91870000-0000-4000-8000-0000000000e4';
  v_pay jsonb; v_z uuid; v_beleg uuid;
  b public.belegliste;
  v_kassiert timestamptz;
  v_ok boolean; v_err text;
BEGIN
  -- T10: Teilerstattung einer Zuzahlungsrechnung -> Erstattung mit prescription_id, Vermerk zurückgenommen
  PERFORM pg_temp.rechnung0187(inv_z, 'zuzahlung', rx6, 18.00);
  v_pay := public.rechnung_zahlung_buchen(inv_z, a, a, 18.00, CURRENT_DATE, '1000', 'Kasse', 'offen_lassen', NULL, NULL, 'ZU', 'bar');
  SELECT zuzahlung_kassiert_am INTO v_kassiert FROM public.prescriptions WHERE id = rx6;
  v_ok := v_kassiert IS NOT NULL;
  PERFORM public.rechnung_zahlung_erstatten((v_pay->>'zahlung_id')::uuid, a, a, 5.00, CURRENT_DATE, '1000', 'Kasse', 'Teil zurueck', 'bar');
  SELECT * INTO b FROM public.belegliste WHERE invoice_id = inv_z AND type = 'erstattung' ORDER BY beleg_nr DESC LIMIT 1;
  SELECT zuzahlung_kassiert_am INTO v_kassiert FROM public.prescriptions WHERE id = rx6;
  PERFORM pg_temp.assert0187('T10 Erstattung Zuzahlungsrechnung: mit prescription_id, Saldo 13, Vermerk zurückgenommen',
    v_ok AND b.prescription_id = rx6 AND pg_temp.saldo0187(rx6) = 13.00 AND v_kassiert IS NULL,
    format('vorher=%s rx=%s saldo=%s vermerk=%s', v_ok, b.prescription_id, pg_temp.saldo0187(rx6), v_kassiert));

  -- T11: Rechnungsart gkv mit VO -> unverändert zuzahlung mit prescription_id
  PERFORM pg_temp.rechnung0187(inv_k, 'gkv', rx7, 10.00);
  PERFORM public.rechnung_zahlung_buchen(inv_k, a, a, 10.00, CURRENT_DATE, '1000', 'Kasse', 'offen_lassen', NULL, NULL, 'gkv', 'bar');
  SELECT * INTO b FROM public.belegliste WHERE invoice_id = inv_k ORDER BY beleg_nr DESC LIMIT 1;
  PERFORM pg_temp.assert0187('T11 Rechnungsart gkv mit VO: unverändert zuzahlung mit prescription_id',
    b.type = 'zuzahlung' AND b.prescription_id = rx7, format('type=%s rx=%s', b.type, b.prescription_id));

  -- T12: Zahlung ohne Originalbeleg (beleg_id NULL) auf Privatrechnung mit VO -> Erstattung ohne prescription_id
  PERFORM pg_temp.rechnung0187(inv_o, 'privat', rx8, 20.00);
  INSERT INTO public.rechnung_zahlungen (owner_id, invoice_id, art, betrag_eur, zahlungsdatum, gegenkonto_code, gegenkonto_label, bemerkung, created_by)
  VALUES (a, inv_o, 'zahlung', 20.00, CURRENT_DATE, '1200', 'Bank', 'Altbestand ohne Beleg', a)
  RETURNING id INTO v_z;
  UPDATE public.invoices SET payment_status = 'paid', status = 'paid', paid_at = now() WHERE id = inv_o;
  v_ok := true; v_err := '';
  BEGIN
    PERFORM public.rechnung_zahlung_erstatten(v_z, a, a, 20.00, CURRENT_DATE, '1200', 'Bank', 'Rueckgabe', 'ueberweisung');
  EXCEPTION WHEN OTHERS THEN v_ok := false; v_err := SQLSTATE || ' ' || SQLERRM;
  END;
  SELECT * INTO b FROM public.belegliste WHERE invoice_id = inv_o AND type = 'erstattung' ORDER BY beleg_nr DESC LIMIT 1;
  PERFORM pg_temp.assert0187('T12 Zahlung ohne Beleg auf Privatrechnung: Erstattung ohne prescription_id (Regel nach Art)',
    v_ok AND b.amount_eur = -20.00 AND b.prescription_id IS NULL AND pg_temp.saldo0187(rx8) = 0,
    format('ok=%s err=%s rx=%s', v_ok, v_err, b.prescription_id));

  -- T13: Storno eines Altbelegs zuzahlung auf Privatrechnung -> Gegenbeleg behält prescription_id, Saldo 0
  PERFORM pg_temp.rechnung0187(inv_s, 'privat', rx9, 22.00);
  INSERT INTO public.belegliste (owner_id, type, amount_eur, patient_id, prescription_id, invoice_id, reference_text, zahlart, created_by)
  VALUES (a, 'zuzahlung', 22.00, p, rx9, inv_s, 'Zahlungseingang Rechnung (Altbestand 0187-Test)', 'bar', a)
  RETURNING id INTO v_beleg;
  INSERT INTO public.rechnung_zahlungen (owner_id, invoice_id, art, betrag_eur, zahlungsdatum, gegenkonto_code, gegenkonto_label, bemerkung, beleg_id, created_by)
  VALUES (a, inv_s, 'zahlung', 22.00, CURRENT_DATE, '1000', 'Kasse', 'Altbestand', v_beleg, a)
  RETURNING id INTO v_z;
  UPDATE public.invoices SET payment_status = 'paid', status = 'paid', paid_at = now() WHERE id = inv_s;
  v_ok := true; v_err := '';
  BEGIN
    PERFORM public.rechnung_zahlung_stornieren(v_z, a, a, 'Fehlbuchung');
  EXCEPTION WHEN OTHERS THEN v_ok := false; v_err := SQLSTATE || ' ' || SQLERRM;
  END;
  SELECT * INTO b FROM public.belegliste WHERE invoice_id = inv_s AND type = 'storno' ORDER BY beleg_nr DESC LIMIT 1;
  PERFORM pg_temp.assert0187('T13 Storno Altbeleg zuzahlung auf Privatrechnung: Gegenbeleg mit prescription_id, Saldo 0',
    v_ok AND b.prescription_id = rx9 AND b.storno_von = v_beleg AND pg_temp.saldo0187(rx9) = 0,
    format('ok=%s err=%s rx=%s saldo=%s', v_ok, v_err, b.prescription_id, pg_temp.saldo0187(rx9)));
END $$;

DO $$
DECLARE v_fail int; v_all int;
BEGIN
  SELECT count(*) FILTER (WHERE NOT ok), count(*) INTO v_fail, v_all FROM _t0187_res;
  RAISE NOTICE '0187: % von % bestanden', v_all - v_fail, v_all;
  IF v_fail > 0 THEN
    RAISE EXCEPTION '0187_rechnungszahlung_belegtyp.test.sql: % Fehlgeschlagen', v_fail;
  END IF;
END $$;

ROLLBACK;
