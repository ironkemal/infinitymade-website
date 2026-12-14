-- 0183_erstattung_und_storno_saldo_null.test.sql — PostgreSQL-Verifikation für Migration 0183
-- Nur synthetische Daten; läuft in Transaktion mit ROLLBACK am Ende.
\set ON_ERROR_STOP on

BEGIN;

CREATE TEMP TABLE _t0183_res (name text, ok boolean, detail text);
CREATE OR REPLACE FUNCTION pg_temp.assert0183(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO _t0183_res VALUES (p_name, COALESCE(p_ok, false), COALESCE(p_detail, ''));
  IF COALESCE(p_ok, false) THEN
    RAISE NOTICE 'PASS: %', p_name;
  ELSE
    RAISE WARNING 'FAIL: % — %', p_name, COALESCE(p_detail, '');
  END IF;
END $$;

-- Synthetische Mandanten & Patient & Verordnung + Sitzungen
INSERT INTO auth.users (id, email) VALUES
  ('91830000-0000-4000-8000-00000000000a', 'owner-a-0183@synthetic.invalid'),
  ('91830000-0000-4000-8000-00000000000b', 'owner-b-0183@synthetic.invalid')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.profiles (id, email, role, business_name, is_active, plan_status) VALUES
  ('91830000-0000-4000-8000-00000000000a', 'owner-a-0183@synthetic.invalid', 'owner', 'Praxis A 0183', true, 'active'),
  ('91830000-0000-4000-8000-00000000000b', 'owner-b-0183@synthetic.invalid', 'owner', 'Praxis B 0183', true, 'active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.leads (id, owner_id, title, first_name, last_name) VALUES
  ('91830000-0000-4000-8000-00000000001a', '91830000-0000-4000-8000-00000000000a', 'Test Patient0183', 'Test', 'Patient0183')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.prescriptions (id, owner_id, patient_id, therapie_bereich, status, anzahl_einheiten, heilmittel) VALUES
  ('91830000-0000-4000-8000-00000000002a', '91830000-0000-4000-8000-00000000000a', '91830000-0000-4000-8000-00000000001a', 'physio', 'in_therapy', 3, 'KG')
ON CONFLICT (id) DO NOTHING;

DELETE FROM public.prescription_sessions
  WHERE prescription_id = '91830000-0000-4000-8000-00000000002a';

INSERT INTO public.prescription_sessions (id, prescription_id, session_number, status, done_at) VALUES
  ('91830000-0000-4000-8000-000000000031', '91830000-0000-4000-8000-00000000002a', 1, 'done', now()),
  ('91830000-0000-4000-8000-000000000032', '91830000-0000-4000-8000-00000000002a', 2, 'planned', NULL)
ON CONFLICT (id) DO NOTHING;

-- T1: ACL — rechnung_zahlung_erstatten nur für service_role ausführbar
DO $$
DECLARE
  v_anon boolean := has_function_privilege('anon', 'public.rechnung_zahlung_erstatten(uuid,uuid,uuid,numeric,date,text,text,text,text)', 'EXECUTE');
  v_auth boolean := has_function_privilege('authenticated', 'public.rechnung_zahlung_erstatten(uuid,uuid,uuid,numeric,date,text,text,text,text)', 'EXECUTE');
  v_srv  boolean := has_function_privilege('service_role', 'public.rechnung_zahlung_erstatten(uuid,uuid,uuid,numeric,date,text,text,text,text)', 'EXECUTE');
BEGIN
  PERFORM pg_temp.assert0183('T1 ACL rechnung_zahlung_erstatten nur service_role', (NOT v_anon) AND (NOT v_auth) AND v_srv,
    format('anon=%s auth=%s service_role=%s', v_anon, v_auth, v_srv));
END $$;

-- T2: Erstattung: Teil- und Resterstattung, Pflichtgrund, Obergrenze, Mandant, Storno erst bei Saldo 0
DO $$
DECLARE
  v_inv_id uuid := '91830000-0000-4000-8000-000000000101';
  v_owner  uuid := '91830000-0000-4000-8000-00000000000a';
  v_other  uuid := '91830000-0000-4000-8000-00000000000b';
  v_pat    uuid := '91830000-0000-4000-8000-00000000001a';
  v_pay    jsonb;
  v_z_id   uuid;
  v_e1     jsonb;
  v_e2     jsonb;
  v_st     jsonb;
  v_ok     boolean;
  v_btype  text;
  v_bamt   numeric;
BEGIN
  INSERT INTO public.invoices (id, owner_id, patient_id, patient_name, invoice_type, status, payment_status,
    total_patient, subtotal, aussteller_snapshot, empfaenger_snapshot, line_items)
  VALUES (v_inv_id, v_owner, v_pat, 'Test Patient0183', 'privat', 'draft', 'pending',
    100.00, 100.00, '{"name":"Praxis A"}'::jsonb, '{"name":"Test Patient0183"}'::jsonb,
    '[{"title":"KG","quantity":1,"unit_price":100,"price":100}]'::jsonb);

  PERFORM public.rechnung_abschliessen(v_inv_id, v_owner, v_owner);
  v_pay := public.rechnung_zahlung_buchen(v_inv_id, v_owner, v_owner, 100.00, CURRENT_DATE, '1000', 'Kasse', 'offen_lassen', NULL, NULL, 'Vollzahlung', 'bar');
  v_z_id := (v_pay->>'zahlung_id')::uuid;

  -- T2a: Rechnungsstorno bei Saldo != 0 wird abgelehnt
  v_ok := false;
  BEGIN
    PERFORM public.rechnung_stornieren(v_inv_id, v_owner, v_owner, 'Zu frueh');
  EXCEPTION WHEN check_violation THEN
    v_ok := SQLERRM LIKE '%Erst Zahlungen stornieren oder erstatten%';
  END;
  PERFORM pg_temp.assert0183('T2a Storno bei Saldo != 0 abgelehnt', v_ok);

  -- T2b: Erstattung ohne Grund abgelehnt
  v_ok := false;
  BEGIN
    PERFORM public.rechnung_zahlung_erstatten(v_z_id, v_owner, v_owner, 40.00, CURRENT_DATE, '1200', 'Bank', '   ', 'ueberweisung');
  EXCEPTION WHEN check_violation THEN
    v_ok := true;
  END;
  PERFORM pg_temp.assert0183('T2b Erstattung ohne Grund abgelehnt', v_ok);

  -- T2c: Erstattung ueber gezahltem Betrag abgelehnt
  v_ok := false;
  BEGIN
    PERFORM public.rechnung_zahlung_erstatten(v_z_id, v_owner, v_owner, 100.01, CURRENT_DATE, '1200', 'Bank', 'Zu viel', 'ueberweisung');
  EXCEPTION WHEN check_violation THEN
    v_ok := true;
  END;
  PERFORM pg_temp.assert0183('T2c Erstattung > gezahlt abgelehnt', v_ok);

  -- T2d: Fremder Mandant -> 42501
  v_ok := false;
  BEGIN
    PERFORM public.rechnung_zahlung_erstatten(v_z_id, v_other, v_other, 40.00, CURRENT_DATE, '1200', 'Bank', 'Fremd', 'ueberweisung');
  EXCEPTION WHEN insufficient_privilege THEN
    v_ok := true;
  END;
  PERFORM pg_temp.assert0183('T2d Fremder Mandant 42501', v_ok);

  -- T2e: Teilerstattung 40 EUR (per Ueberweisung auf Barzahlung) -> partial, Beleg type='erstattung' -40
  v_e1 := public.rechnung_zahlung_erstatten(v_z_id, v_owner, v_owner, 40.00, CURRENT_DATE, '1200', 'Bank', 'Kulanz Teilrueckzahlung', 'ueberweisung');
  SELECT type, amount_eur INTO v_btype, v_bamt FROM public.belegliste WHERE owner_id = v_owner AND beleg_nr = (v_e1->>'beleg_nr')::bigint;
  PERFORM pg_temp.assert0183('T2e Teilerstattung 40 EUR partial + Belegliste',
    (v_e1->>'payment_status') = 'partial' AND (v_e1->>'gebucht_eur')::numeric = 60.00 AND v_btype = 'erstattung' AND v_bamt = -40.00,
    format('res=%s beleg=%s/%s', v_e1, v_btype, v_bamt));

  -- T2f: Fehlbuchungs-Storno nach Teilerstattung gesperrt
  v_ok := false;
  BEGIN
    PERFORM public.rechnung_zahlung_stornieren(v_z_id, v_owner, v_owner, 'Doch Fehlbuchung');
  EXCEPTION WHEN check_violation THEN
    v_ok := true;
  END;
  PERFORM pg_temp.assert0183('T2f Storno nach Teilerstattung gesperrt', v_ok);

  -- T2g: Zweite Erstattung ueber Rest (60.01) abgelehnt, exakter Rest (60.00) -> pending, Saldo 0
  v_ok := false;
  BEGIN
    PERFORM public.rechnung_zahlung_erstatten(v_z_id, v_owner, v_owner, 60.01, CURRENT_DATE, '1200', 'Bank', 'Zu viel Rest', 'ueberweisung');
  EXCEPTION WHEN check_violation THEN
    v_ok := true;
  END;
  PERFORM pg_temp.assert0183('T2g Uebererstattung beim Rest abgelehnt', v_ok);

  v_e2 := public.rechnung_zahlung_erstatten(v_z_id, v_owner, v_owner, 60.00, CURRENT_DATE, '1200', 'Bank', 'Restrueckzahlung', 'ueberweisung');
  PERFORM pg_temp.assert0183('T2h Resterstattung 60 EUR bringt Saldo auf 0',
    (v_e2->>'payment_status') = 'pending' AND (v_e2->>'gebucht_eur')::numeric = 0.00);

  -- T2i: Jetzt bei Saldo 0 funktioniert Rechnungsstorno!
  v_st := public.rechnung_stornieren(v_inv_id, v_owner, v_owner, 'Rechnung nach voller Erstattung storniert');
  PERFORM pg_temp.assert0183('T2i Rechnungsstorno bei Saldo 0 erfolgreich',
    (v_st->>'gegenbeleg_nummer') ~ '^INV-[0-9]{4}-[0-9]{4,}$' AND (v_st->>'stornierte_zahlungen')::int = 0);
END $$;

-- T3: Rechnungsentwurf nach Ruecknahme einer Sitzung (Melih 14.12.)
DO $$
DECLARE
  v_owner   uuid := '91830000-0000-4000-8000-00000000000a';
  v_pat     uuid := '91830000-0000-4000-8000-00000000001a';
  v_s_done  uuid := '91830000-0000-4000-8000-000000000031';
  v_s_plan  uuid := '91830000-0000-4000-8000-000000000032';
  v_inv_bad uuid := '91830000-0000-4000-8000-000000000102';
  v_inv_ok  uuid := '91830000-0000-4000-8000-000000000103';
  v_inv_alt uuid := '91830000-0000-4000-8000-000000000104';
  v_ok      boolean;
  v_res     jsonb;
BEGIN
  -- Entwurf mit einer erledigten + einer zurueckgenommenen (planned) Sitzung
  INSERT INTO public.invoices (id, owner_id, patient_id, patient_name, invoice_type, status, payment_status,
    total_patient, subtotal, aussteller_snapshot, empfaenger_snapshot, line_items)
  VALUES (v_inv_bad, v_owner, v_pat, 'Test Patient0183', 'privat', 'draft', 'pending',
    60.00, 60.00, '{"name":"Praxis A"}'::jsonb, '{"name":"Test Patient0183"}'::jsonb,
    jsonb_build_array(jsonb_build_object('title','KG','quantity',2,'unit_price',30,'price',60,'sitzung_ids',jsonb_build_array(v_s_done, v_s_plan))));

  -- T3a: Abschliessen gesperrt
  v_ok := false;
  BEGIN
    PERFORM public.rechnung_abschliessen(v_inv_bad, v_owner, v_owner);
  EXCEPTION WHEN check_violation THEN
    v_ok := SQLERRM LIKE '%zurueckgenommen%';
  END;
  PERFORM pg_temp.assert0183('T3a Entwurf mit zurueckgenommener Sitzung bei Abschluss gesperrt', v_ok);

  -- T3b: Auch Zahlung-auf-Entwurf sperrt den Abschluss
  v_ok := false;
  BEGIN
    PERFORM public.rechnung_zahlung_buchen(v_inv_bad, v_owner, v_owner, 30.00, CURRENT_DATE, '1000', 'Kasse', 'offen_lassen', NULL, NULL, 'Test', 'bar');
  EXCEPTION WHEN check_violation THEN
    v_ok := SQLERRM LIKE '%zurueckgenommen%';
  END;
  PERFORM pg_temp.assert0183('T3b Entwurf mit zurueckgenommener Sitzung bei Zahlung gesperrt', v_ok);

  -- T3c: Entwurf mit nur erbrachten Sitzungen schliesst sauber ab
  INSERT INTO public.invoices (id, owner_id, patient_id, patient_name, invoice_type, status, payment_status,
    total_patient, subtotal, aussteller_snapshot, empfaenger_snapshot, line_items)
  VALUES (v_inv_ok, v_owner, v_pat, 'Test Patient0183', 'privat', 'draft', 'pending',
    30.00, 30.00, '{"name":"Praxis A"}'::jsonb, '{"name":"Test Patient0183"}'::jsonb,
    jsonb_build_array(jsonb_build_object('title','KG','quantity',1,'unit_price',30,'price',30,'sitzung_ids',jsonb_build_array(v_s_done))));
  v_res := public.rechnung_abschliessen(v_inv_ok, v_owner, v_owner);
  PERFORM pg_temp.assert0183('T3c Entwurf mit erbrachter Sitzung schliesst ab', (v_res->>'invoice_number') ~ '^INV-');

  -- T3d: Altentwurf ohne sitzung_ids bleibt abschliessbar
  INSERT INTO public.invoices (id, owner_id, patient_id, patient_name, invoice_type, status, payment_status,
    total_patient, subtotal, aussteller_snapshot, empfaenger_snapshot, line_items)
  VALUES (v_inv_alt, v_owner, v_pat, 'Test Patient0183', 'privat', 'draft', 'pending',
    30.00, 30.00, '{"name":"Praxis A"}'::jsonb, '{"name":"Test Patient0183"}'::jsonb,
    '[{"title":"KG","quantity":1,"unit_price":30,"price":30}]'::jsonb);
  v_res := public.rechnung_abschliessen(v_inv_alt, v_owner, v_owner);
  PERFORM pg_temp.assert0183('T3d Altentwurf ohne sitzung_ids bleibt abschliessbar', (v_res->>'invoice_number') ~ '^INV-');
END $$;

DO $$
DECLARE v_fail int;
BEGIN
  SELECT count(*) INTO v_fail FROM _t0183_res WHERE NOT ok;
  IF v_fail > 0 THEN
    RAISE EXCEPTION '0183_erstattung_und_storno_saldo_null.test.sql: % Fehlgeschlagen', v_fail;
  END IF;
END $$;

ROLLBACK;
