-- Synthetische Prüfung nach vollständiger Migration in einer Wegwerfdatenbank.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users (id) VALUES
  ('53000000-0000-4000-8000-000000000001'),
  ('53000000-0000-4000-8000-000000000002'),
  ('53000000-0000-4000-8000-000000000003'),
  ('53000000-0000-4000-8000-000000000004');
INSERT INTO public.profiles (id, role, owner_id, plan, plan_status, is_active)
VALUES
  ('53000000-0000-4000-8000-000000000001', 'owner', NULL, 'enterprise', 'active', true),
  ('53000000-0000-4000-8000-000000000002', 'owner', NULL, 'professional', 'active', true),
  ('53000000-0000-4000-8000-000000000003', 'owner', NULL, 'enterprise', 'active', true)
ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, plan = EXCLUDED.plan, plan_status = EXCLUDED.plan_status;

DO $$
BEGIN
  IF public.standort_ops_aktiv()
    OR has_table_privilege('authenticated', 'public.standort_ops_konfiguration', 'SELECT')
    OR has_table_privilege('service_role', 'public.standort_ops_konfiguration', 'UPDATE')
    OR has_function_privilege('authenticated', 'public.ops_standort_anlegen(uuid,uuid,text,text,uuid)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.buchungsanfrage_mit_patient(jsonb,jsonb)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.ops_standort_status(uuid,uuid,boolean,text,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: Aktivierung oder RPC unerwartet öffentlich';
  END IF;
  RAISE NOTICE 'PASS: Marker und Ops-RPCs geschützt, Migration standardmäßig inaktiv';
END $$;

SELECT set_config('request.jwt.claim.sub', '53000000-0000-4000-8000-000000000001', true);
SET LOCAL ROLE authenticated;
INSERT INTO public.businesses (id, owner_id, business_name, is_default) VALUES
  ('53000000-0000-4000-8000-000000000011', '53000000-0000-4000-8000-000000000001', 'QA Hauptstandort', true),
  ('53000000-0000-4000-8000-000000000012', '53000000-0000-4000-8000-000000000001', 'QA Box-Zusatz', false);
DELETE FROM public.businesses WHERE id = '53000000-0000-4000-8000-000000000012';
RESET ROLE;
UPDATE public.standort_ops_konfiguration SET aktiv = true WHERE id;

SET LOCAL ROLE authenticated;
DO $$
DECLARE
  praxis uuid := '53000000-0000-4000-8000-000000000001';
  haupt uuid := '53000000-0000-4000-8000-000000000011';
BEGIN
  BEGIN
    INSERT INTO public.businesses (owner_id, business_name, is_default) VALUES (praxis, 'QA Kunde', false);
    RAISE EXCEPTION 'FAIL: Zusatzanlage möglich';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'STANDORT_OPS_FREIGABE_ERFORDERLICH' THEN RAISE; END IF;
  END;
  BEGIN
    DELETE FROM public.businesses WHERE id = haupt;
    RAISE EXCEPTION 'FAIL: Kundenlöschung möglich';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'STANDORT_ARCHIVIEREN' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE public.businesses SET is_default = false WHERE id = haupt;
    RAISE EXCEPTION 'FAIL: Hauptstandort ungeschützt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'STANDORT_OPS_FREIGABE_ERFORDERLICH' THEN RAISE; END IF;
  END;
  UPDATE public.businesses SET city = 'QA Testort' WHERE id = haupt;
  IF NOT FOUND THEN RAISE EXCEPTION 'FAIL: Stammdatenpflege gesperrt'; END IF;
  RAISE NOTICE 'PASS: Box-Bestandspfad und SaaS-Sperre, Stammdaten bleiben änderbar';
END $$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', '53000000-0000-4000-8000-000000000002', true);
SET LOCAL ROLE authenticated;
INSERT INTO public.businesses (owner_id, business_name, is_default)
VALUES ('53000000-0000-4000-8000-000000000002', 'QA Erststandort im Onboarding', true);
RESET ROLE;

INSERT INTO public.profiles (id, role, owner_id, is_active)
VALUES ('53000000-0000-4000-8000-000000000004', 'employee', '53000000-0000-4000-8000-000000000001', true)
ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, owner_id = EXCLUDED.owner_id, is_active = EXCLUDED.is_active;

SET LOCAL ROLE service_role;
DO $$
DECLARE
  praxis uuid := '53000000-0000-4000-8000-000000000001';
  andere uuid := '53000000-0000-4000-8000-000000000002';
  leer uuid := '53000000-0000-4000-8000-000000000003';
  mitarbeiter uuid := '53000000-0000-4000-8000-000000000004';
  haupt uuid := '53000000-0000-4000-8000-000000000011';
  akteur uuid := '53000000-0000-4000-8000-000000000080';
  freigabe uuid := '53000000-0000-4000-8000-000000000081';
  leistung uuid := '53000000-0000-4000-8000-000000000041';
  anfrage uuid := '53000000-0000-4000-8000-000000000042';
  standort jsonb;
  standort_id uuid;
  automatisch_zugeordnet uuid;
BEGIN
  BEGIN
    PERFORM public.ops_standort_anlegen(leer, freigabe, 'QA Zusatz', 'QA Freigabe', akteur);
    RAISE EXCEPTION 'FAIL: Ops überspringt Erststandort';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'STANDORT_ERSTANLAGE_NOETIG' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.ops_standort_anlegen(andere, freigabe, 'QA Zusatz', 'QA Freigabe', akteur);
    RAISE EXCEPTION 'FAIL: Tarifregel fehlt';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'STANDORT_LIMIT' THEN RAISE; END IF;
  END;
  standort := public.ops_standort_anlegen(praxis, freigabe, 'QA Zusatz', 'QA Freigabe', akteur);
  standort_id := (standort ->> 'id')::uuid;
  IF standort IS DISTINCT FROM public.ops_standort_anlegen(praxis, freigabe, 'QA Zusatz', 'QA Freigabe', akteur)
    OR (SELECT count(*) FROM public.data_access_log WHERE business_id = standort_id AND action = 'create') <> 1
    OR (SELECT count(*) FROM public.employee_groups WHERE business_id = standort_id) <> 2 THEN
    RAISE EXCEPTION 'FAIL: Freigabe oder Standardgruppen nicht idempotent';
  END IF;
  BEGIN
    PERFORM public.ops_standort_status(andere, standort_id, true, 'QA Archivierung', akteur);
    RAISE EXCEPTION 'FAIL: fremder Standort archiviert';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'STANDORT_NICHT_GEFUNDEN' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.ops_standort_status(praxis, '53000000-0000-4000-8000-000000000011', true, 'QA Archivierung', akteur);
    RAISE EXCEPTION 'FAIL: Hauptstandort archiviert';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'STANDORT_HAUPTSTANDORT' THEN RAISE; END IF;
  END;

  INSERT INTO public.bookings (id, owner_id, user_id, business_id, start_time, status, customer_name)
    VALUES ('53000000-0000-4000-8000-000000000040', praxis, praxis, standort_id, now() + interval '2 days', 'confirmed', 'QA');
  BEGIN
    PERFORM public.ops_standort_status(praxis, standort_id, true, 'QA Archivierung', akteur);
    RAISE EXCEPTION 'FAIL: Standort mit künftigem Termin archiviert';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'STANDORT_ZUKUNFTSTERMIN' THEN RAISE; END IF;
  END;
  UPDATE public.bookings SET status = 'cancelled' WHERE id = '53000000-0000-4000-8000-000000000040';
  INSERT INTO public.services (id, user_id, title, business_id) VALUES (leistung, praxis, 'QA Leistung', standort_id);
  INSERT INTO public.booking_requests (id, owner_id, service_id, payment_type) VALUES (anfrage, praxis, leistung, 'selbstzahler');
  BEGIN
    PERFORM public.ops_standort_status(praxis, standort_id, true, 'QA Archivierung', akteur);
    RAISE EXCEPTION 'FAIL: Standort mit offener Anfrage archiviert';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'STANDORT_ZUKUNFTSTERMIN' THEN RAISE; END IF;
  END;
  UPDATE public.booking_requests SET status = 'declined' WHERE id = anfrage;
  INSERT INTO public.employee_business_assignments (employee_id, business_id) VALUES (mitarbeiter, standort_id);
  UPDATE public.businesses SET booking_slug = 'qa-standort-0153' WHERE id = standort_id;
  PERFORM public.ops_standort_status(praxis, standort_id, true, 'QA Archivierung', akteur);
  PERFORM public.ops_standort_status(praxis, standort_id, true, 'QA Archivierung', akteur);
  IF NOT EXISTS (SELECT 1 FROM public.businesses WHERE id = standort_id AND archiviert_am IS NOT NULL AND booking_slug = 'qa-standort-0153')
    OR NOT EXISTS (SELECT 1 FROM public.bookings WHERE id = '53000000-0000-4000-8000-000000000040')
    OR (SELECT count(*) FROM public.data_access_log WHERE business_id = standort_id AND action = 'archive') <> 1 THEN
    RAISE EXCEPTION 'FAIL: Archiv, Historie oder Audit inkonsistent';
  END IF;
  BEGIN
    INSERT INTO public.bookings (owner_id, user_id, business_id, start_time, status, customer_name)
      VALUES (praxis, praxis, standort_id, now() + interval '3 days', 'confirmed', 'QA');
    RAISE EXCEPTION 'FAIL: archivierter Standort buchbar';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'STANDORT_ARCHIVIERT' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO public.booking_requests (owner_id, service_id, payment_type) VALUES (praxis, leistung, 'selbstzahler');
    RAISE EXCEPTION 'FAIL: archivierte Leistung anfragbar';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'STANDORT_ARCHIVIERT' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.buchungsanfrage_mit_patient(
      jsonb_build_object('owner_id', praxis, 'service_id', leistung, 'payment_type', 'selbstzahler'),
      '{"vorname":"QA","nachname":"Archivkonflikt","geburtsdatum":"2000-01-01"}');
    RAISE EXCEPTION 'FAIL: archivierte Leistung mit Neupatient anfragbar';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'STANDORT_ARCHIVIERT' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public.patients WHERE owner_id = praxis AND nachname = 'Archivkonflikt') THEN
    RAISE EXCEPTION 'FAIL: Patient ohne Anfrage gespeichert';
  END IF;
  INSERT INTO public.bookings (owner_id, user_id, start_time, status, customer_name)
    VALUES (praxis, mitarbeiter, now() + interval '4 days', 'confirmed', 'QA')
    RETURNING business_id INTO automatisch_zugeordnet;
  IF automatisch_zugeordnet IS DISTINCT FROM haupt THEN RAISE EXCEPTION 'FAIL: Standortfallback ohne aktiven Hauptstandort'; END IF;
END $$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', '', true);
SET LOCAL ROLE anon;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.businesses WHERE booking_slug = 'qa-standort-0153') THEN
    RAISE EXCEPTION 'FAIL: archivierter Buchungslink bleibt öffentlich';
  END IF;
END $$;
RESET ROLE;

SET LOCAL ROLE service_role;
DO $$
DECLARE
  praxis uuid := '53000000-0000-4000-8000-000000000001';
  akteur uuid := '53000000-0000-4000-8000-000000000080';
  standort_id uuid;
  payload jsonb;
  patient jsonb := '{"vorname":"QA","nachname":"%_Anfragetest","geburtsdatum":"2000-01-01"}';
  erste_anfrage jsonb;
  zweite_anfrage jsonb;
BEGIN
  SELECT id INTO STRICT standort_id FROM public.businesses WHERE ops_freigabe_id = '53000000-0000-4000-8000-000000000081';
  PERFORM public.ops_standort_status(praxis, standort_id, false, 'QA Reaktivierung', akteur);
  IF NOT EXISTS (SELECT 1 FROM public.businesses WHERE id = standort_id AND archiviert_am IS NULL AND booking_slug = 'qa-standort-0153') THEN
    RAISE EXCEPTION 'FAIL: Reaktivierung inkonsistent';
  END IF;
  payload := jsonb_build_object('owner_id', praxis, 'service_id', '53000000-0000-4000-8000-000000000041',
    'payment_type', 'selbstzahler', 'session_count', 2, 'diagnosegruppe', 'QA');
  erste_anfrage := public.buchungsanfrage_mit_patient(payload, patient);
  zweite_anfrage := public.buchungsanfrage_mit_patient(payload, patient);
  IF erste_anfrage ->> 'patient_id' IS DISTINCT FROM zweite_anfrage ->> 'patient_id'
    OR erste_anfrage ->> 'id' = zweite_anfrage ->> 'id'
    OR NOT EXISTS (SELECT 1 FROM public.booking_requests WHERE id = (erste_anfrage ->> 'id')::uuid
      AND session_count = 2 AND diagnosegruppe = 'QA' AND status = 'pending' AND dsgvo_consent = false) THEN
    RAISE EXCEPTION 'FAIL: Anfrage und literale Patientenbindung inkonsistent';
  END IF;
  RAISE NOTICE 'PASS: Terminanfrage und Patient atomar, Wiederverwendung und Archivkonflikt geprüft';
  RAISE NOTICE 'PASS: Erststandort, Tarif, Replay, falscher Mandant, Archiv, Historie und Wiederöffnung';
END $$;
RESET ROLE;

CREATE FUNCTION pg_temp.qa_standort_log_fehler() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.resource = 'betreiber_standort' THEN RAISE EXCEPTION 'QA_AUDIT_AUSFALL'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER qa_standort_log_fehler BEFORE INSERT ON public.data_access_log
  FOR EACH ROW EXECUTE FUNCTION pg_temp.qa_standort_log_fehler();
SET LOCAL ROLE service_role;
DO $$
DECLARE
  praxis uuid := '53000000-0000-4000-8000-000000000001';
  freigabe uuid := '53000000-0000-4000-8000-000000000082';
BEGIN
  BEGIN
    PERFORM public.ops_standort_anlegen(praxis, freigabe, 'QA Audit-Ausfall', 'QA Freigabe', praxis);
    RAISE EXCEPTION 'FAIL: Audit-Ausfall nicht sichtbar';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'QA_AUDIT_AUSFALL' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public.businesses WHERE ops_freigabe_id = freigabe) THEN
    RAISE EXCEPTION 'FAIL: Standort ohne Audit gespeichert';
  END IF;
  RAISE NOTICE 'PASS: Audit-Ausfall lässt keinen Standort zurück';
END $$;
RESET ROLE;

ROLLBACK;
