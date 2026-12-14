-- 0186_zuzahlung_beleg_sperre.test.sql — PostgreSQL-Verifikation für Migration 0186
-- Nur synthetische Daten; läuft in Transaktion mit ROLLBACK am Ende.
-- Gleichzeitigkeit (zwei Sitzungen) prüft der Nachweis im Gesamttest-Protokoll, nicht diese Datei.
\set ON_ERROR_STOP on

BEGIN;

CREATE TEMP TABLE _t0186_res (name text, ok boolean, detail text);
CREATE OR REPLACE FUNCTION pg_temp.assert0186(p_name text, p_ok boolean, p_detail text DEFAULT '') RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO _t0186_res VALUES (p_name, COALESCE(p_ok, false), COALESCE(p_detail, ''));
  IF COALESCE(p_ok, false) THEN
    RAISE NOTICE 'PASS: %', p_name;
  ELSE
    RAISE WARNING 'FAIL: % — %', p_name, COALESCE(p_detail, '');
  END IF;
END $$;

INSERT INTO auth.users (id, email) VALUES
  ('91860000-0000-4000-8000-00000000000a', 'owner-a-0186@synthetic.invalid'),
  ('91860000-0000-4000-8000-00000000000b', 'owner-b-0186@synthetic.invalid')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.profiles (id, email, role, business_name, is_active, plan_status) VALUES
  ('91860000-0000-4000-8000-00000000000a', 'owner-a-0186@synthetic.invalid', 'owner', 'Praxis A 0186', true, 'active'),
  ('91860000-0000-4000-8000-00000000000b', 'owner-b-0186@synthetic.invalid', 'owner', 'Praxis B 0186', true, 'active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.leads (id, owner_id, title, first_name, last_name) VALUES
  ('91860000-0000-4000-8000-00000000001a', '91860000-0000-4000-8000-00000000000a', 'Test Patient0186', 'Test', 'Patient0186')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.prescriptions (id, owner_id, patient_id, therapie_bereich, status, anzahl_einheiten, heilmittel) VALUES
  ('91860000-0000-4000-8000-00000000002a', '91860000-0000-4000-8000-00000000000a', '91860000-0000-4000-8000-00000000001a', 'physio', 'in_therapy', 6, 'KG')
ON CONFLICT (id) DO NOTHING;

-- T1: ACL — nur service_role
DO $$
DECLARE
  sig text := 'public.zuzahlung_beleg_buchen(uuid,uuid,numeric,numeric,uuid,uuid,uuid,text,uuid,text)';
  v_anon boolean := has_function_privilege('anon', sig, 'EXECUTE');
  v_auth boolean := has_function_privilege('authenticated', sig, 'EXECUTE');
  v_srv  boolean := has_function_privilege('service_role', sig, 'EXECUTE');
BEGIN
  PERFORM pg_temp.assert0186('T1 ACL zuzahlung_beleg_buchen nur service_role', (NOT v_anon) AND (NOT v_auth) AND v_srv,
    format('anon=%s auth=%s service_role=%s', v_anon, v_auth, v_srv));
END $$;

-- T2–T5: Buchen, veralteter Stand, fremder Mandant, ungültige Eingabe
DO $$
DECLARE
  a  uuid := '91860000-0000-4000-8000-00000000000a';
  b  uuid := '91860000-0000-4000-8000-00000000000b';
  rx uuid := '91860000-0000-4000-8000-00000000002a';
  p  uuid := '91860000-0000-4000-8000-00000000001a';
  r  public.belegliste;
  n  int;
  st text;
BEGIN
  r := public.zuzahlung_beleg_buchen(a, rx, 27.76, 0, p, NULL, NULL, 'QA 0186 erste Kassierung', a, 'bar');
  PERFORM pg_temp.assert0186('T2 passender Stand bucht Zuzahlung mit Belegnummer',
    r.type = 'zuzahlung' AND r.amount_eur = 27.76 AND r.beleg_nr IS NOT NULL AND r.owner_id = a AND r.prescription_id = rx,
    format('type=%s betrag=%s nr=%s', r.type, r.amount_eur, r.beleg_nr));

  BEGIN
    r := public.zuzahlung_beleg_buchen(a, rx, 27.76, 0, p, NULL, NULL, 'QA 0186 zweite Kassierung', a, 'bar');
    st := 'kein Fehler';
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE || ':' || SQLERRM;
  END;
  SELECT count(*) INTO n FROM public.belegliste WHERE prescription_id = rx AND type = 'zuzahlung';
  PERFORM pg_temp.assert0186('T3 veralteter Stand → PT409 ZUZAHLUNG_STAND_GEAENDERT, kein zweiter Beleg',
    st = 'PT409:ZUZAHLUNG_STAND_GEAENDERT' AND n = 1, format('%s / belege=%s', st, n));

  r := public.zuzahlung_beleg_buchen(a, rx, 2.00, 27.76, p, NULL, NULL, 'QA 0186 Rest', a, 'bar');
  PERFORM pg_temp.assert0186('T3b aktueller Stand (Nachkassieren) bucht', r.amount_eur = 2.00, format('betrag=%s', r.amount_eur));

  BEGIN
    r := public.zuzahlung_beleg_buchen(b, rx, 1.00, 0, p, NULL, NULL, 'QA 0186 fremd', b, 'bar');
    st := 'kein Fehler';
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE;
  END;
  PERFORM pg_temp.assert0186('T4 fremder Mandant → 42501', st = '42501', st);

  BEGIN
    r := public.zuzahlung_beleg_buchen(a, rx, 1.00, 29.76, '91860000-0000-4000-8000-0000000000ff', NULL, NULL, 'QA 0186 fremder Patient', a, 'bar');
    st := 'kein Fehler';
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE;
  END;
  PERFORM pg_temp.assert0186('T4b unbekannter/fremder Patient → 42501', st = '42501', st);

  BEGIN
    r := public.zuzahlung_beleg_buchen(a, rx, 1.00, 29.76, p, NULL, '91860000-0000-4000-8000-0000000000fe', 'QA 0186 fremde Rechnung', a, 'bar');
    st := 'kein Fehler';
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE;
  END;
  PERFORM pg_temp.assert0186('T4c unbekannte/fremde Rechnung → 42501', st = '42501', st);

  BEGIN
    r := public.zuzahlung_beleg_buchen(a, rx, 0, 29.76, p, NULL, NULL, 'QA 0186 null', a, 'bar');
    st := 'kein Fehler';
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE;
  END;
  PERFORM pg_temp.assert0186('T5 Betrag 0 → 22023', st = '22023', st);
END $$;

-- T6: Trigger sperrt jetzt auch bei Zuzahlung je Verordnung (Advisory-Lock in dieser Transaktion gehalten)
DO $$
DECLARE
  rx uuid := '91860000-0000-4000-8000-00000000002a';
  h  bigint := hashtextextended('91860000-0000-4000-8000-00000000002a', 0);
  n  int;
BEGIN
  INSERT INTO public.belegliste (owner_id, type, amount_eur, prescription_id, reference_text)
  VALUES ('91860000-0000-4000-8000-00000000000a', 'zuzahlung', 0.01, rx, 'QA 0186 Trigger');
  SELECT count(*) INTO n FROM pg_locks
   WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND objsubid = 1
     AND ((classid::bigint << 32) | objid::bigint) = h;
  PERFORM pg_temp.assert0186('T6 Zuzahlungs-Insert hält die Sperre je Verordnung', n >= 1, format('locks=%s', n));
END $$;

-- T7: Storno/Erstattung-Regeln aus 0183 unverändert (Erstattung > Saldo abgelehnt)
DO $$
DECLARE st text;
BEGIN
  BEGIN
    INSERT INTO public.belegliste (owner_id, type, amount_eur, prescription_id, reference_text)
    VALUES ('91860000-0000-4000-8000-00000000000a', 'erstattung', -999, '91860000-0000-4000-8000-00000000002a', 'QA 0186 zu viel');
    st := 'kein Fehler';
  EXCEPTION WHEN OTHERS THEN st := SQLSTATE;
  END;
  PERFORM pg_temp.assert0186('T7 Erstattung über Saldo weiter 23514', st = '23514', st);
END $$;

DO $$
DECLARE v_fail int; v_all int;
BEGIN
  SELECT count(*) FILTER (WHERE NOT ok), count(*) INTO v_fail, v_all FROM _t0186_res;
  IF v_fail > 0 THEN
    RAISE EXCEPTION 'FAIL: 0186 % von % Faellen rot', v_fail, v_all;
  END IF;
  RAISE NOTICE 'PASS: 0186 alle % Faelle gruen', v_all;
END $$;

ROLLBACK;
