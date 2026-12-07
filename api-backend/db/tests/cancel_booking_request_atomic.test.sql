-- PG17-Test für db/entwuerfe/cancel_booking_request_atomic.sql (Schritt A3).
-- Prüft: ACL/INVOKER/search_path/kein 40001, offene Anfrage, Serien-Teilstorno & Vollstorno,
-- Vergangenheitsschutz, alle 8 Blocker (Gruppe, Fahrt, Fußbefund, Ausfallrechnung, Statuskorrektur,
-- erledigte Sitzung, Podo-Behandlung am Tag, abgerechnete VO), Alles-oder-Nichts und Mandantengrenze.

BEGIN;

DO $$
DECLARE
  v_owner uuid := '91000000-0000-4000-8000-000000000001';
  v_other uuid := '91000000-0000-4000-8000-000000000002';
  v_pat   uuid := '91000000-0000-4000-8000-000000000010';
  v_lead  uuid := '91000000-0000-4000-8000-000000000011';
  v_rx_podo uuid := '91000000-0000-4000-8000-000000000021';
  v_rx_bill uuid := '91000000-0000-4000-8000-000000000022';
  v_rx_phys uuid := '91000000-0000-4000-8000-000000000023';
  v_req_pending uuid := '91000000-0000-4000-8000-000000000101';
  v_req_series  uuid := '91000000-0000-4000-8000-000000000102';
  v_req_full    uuid := '91000000-0000-4000-8000-000000000103';
  v_req_block   uuid := '91000000-0000-4000-8000-000000000104';
  v_b_past      uuid;
  v_b_fut1      uuid;
  v_b_fut2      uuid;
  v_b_full1     uuid;
  v_b_full2     uuid;
  v_b_other     uuid;
  v_b_group     uuid;
  v_b_fahrt     uuid;
  v_b_befund    uuid;
  v_b_ausfall   uuid;
  v_b_korr      uuid;
  v_b_done      uuid;
  v_b_podo      uuid;
  v_b_billed    uuid;
  v_res jsonb;
  v_sig_count integer;
  v_secdef boolean;
  v_cfg text[];
  v_src text;
  v_code text;
  v_msg text;
  v_day_future date;
BEGIN
  -- 1. Sicherheits-Metadaten (S-72/S-74)
  SELECT count(*) INTO v_sig_count
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'cancel_booking_request_atomic';
  IF v_sig_count <> 1 THEN
    RAISE EXCEPTION 'Erwartet genau 1 Signatur, gefunden: %', v_sig_count;
  END IF;

  SELECT p.prosecdef, p.proconfig, p.prosrc
    INTO v_secdef, v_cfg, v_src
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'cancel_booking_request_atomic';
  IF v_secdef THEN
    RAISE EXCEPTION 'cancel_booking_request_atomic darf nicht SECURITY DEFINER sein';
  END IF;
  IF NOT (v_cfg @> ARRAY['search_path=public, pg_temp']) THEN
    RAISE EXCEPTION 'search_path nicht fest auf public, pg_temp gesetzt: %', v_cfg;
  END IF;
  IF v_src ~* 'ERRCODE\s*=\s*''40001''' THEN
    RAISE EXCEPTION 'Funktion darf keinen ERRCODE 40001 werfen';
  END IF;
  IF has_function_privilege('public', 'public.cancel_booking_request_atomic(uuid,uuid,uuid[],text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.cancel_booking_request_atomic(uuid,uuid,uuid[],text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.cancel_booking_request_atomic(uuid,uuid,uuid[],text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'PUBLIC/anon/authenticated duerfen kein EXECUTE haben';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.cancel_booking_request_atomic(uuid,uuid,uuid[],text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role muss EXECUTE haben';
  END IF;

  -- Stammdaten
  INSERT INTO auth.users(id) VALUES (v_owner), (v_other) ON CONFLICT DO NOTHING;
  INSERT INTO public.profiles(id, role, business_name)
    VALUES (v_owner, 'owner', 'QA Storno Praxis'), (v_other, 'owner', 'Fremdpraxis')
    ON CONFLICT (id) DO UPDATE SET role = 'owner';
  INSERT INTO public.patients(id, owner_id, vorname, nachname, geburtsdatum, email)
    VALUES (v_pat, v_owner, 'Erika', 'Muster', '1980-01-01', 'qa@example.invalid');
  INSERT INTO public.leads(id, owner_id, first_name, last_name, title)
    VALUES (v_lead, v_owner, 'Erika', 'Muster', 'Erika Muster');

  -- 2. Offene Anfrage ohne Termine -> cancelled
  INSERT INTO public.booking_requests(id, owner_id, patient_id, status, payment_type)
    VALUES (v_req_pending, v_owner, v_pat, 'pending', 'selbstzahler');
  v_res := public.cancel_booking_request_atomic(v_req_pending, v_owner, NULL);
  IF v_res->>'request_status' <> 'cancelled' OR (v_res->>'cancelled_count')::int <> 0 THEN
    RAISE EXCEPTION 'Pending-Storno unerwartet: %', v_res;
  END IF;

  -- 3. Serie mit 1 vergangenem + 2 kuenftigen Terminen
  INSERT INTO public.bookings(owner_id, user_id, lead_id, customer_name, start_time, end_time, status)
    VALUES (v_owner, v_owner, v_lead, 'Erika Muster', now() - interval '2 days', now() - interval '2 days' + interval '30 minutes', 'confirmed')
    RETURNING id INTO v_b_past;
  INSERT INTO public.bookings(owner_id, user_id, lead_id, customer_name, start_time, end_time, status)
    VALUES (v_owner, v_owner, v_lead, 'Erika Muster', now() + interval '5 days', now() + interval '5 days' + interval '30 minutes', 'confirmed')
    RETURNING id INTO v_b_fut1;
  INSERT INTO public.bookings(owner_id, user_id, lead_id, customer_name, start_time, end_time, status)
    VALUES (v_owner, v_owner, v_lead, 'Erika Muster', now() + interval '12 days', now() + interval '12 days' + interval '30 minutes', 'confirmed')
    RETURNING id INTO v_b_fut2;
  INSERT INTO public.bookings(owner_id, user_id, customer_name, start_time, end_time, status)
    VALUES (v_other, v_other, 'Fremd', now() + interval '6 days', now() + interval '6 days' + interval '30 minutes', 'confirmed')
    RETURNING id INTO v_b_other;

  INSERT INTO public.booking_requests(id, owner_id, patient_id, status, payment_type, booking_id, booking_ids)
    VALUES (v_req_series, v_owner, v_pat, 'approved', 'selbstzahler', v_b_past, jsonb_build_array(v_b_past, v_b_fut1, v_b_fut2));

  -- 3a. Fremde Booking-ID wird mit 42501 abgewiesen
  BEGIN
    PERFORM public.cancel_booking_request_atomic(v_req_series, v_owner, ARRAY[v_b_other]);
    RAISE EXCEPTION 'Fremde Booking-ID haette scheitern muessen';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_code = RETURNED_SQLSTATE;
    IF v_code <> '42501' THEN RAISE EXCEPTION 'Erwartet 42501, bekommen %', v_code; END IF;
  END;

  -- 3b. Explizite Auswahl mit vergangenem + kuenftigem Termin -> Alles-oder-Nichts PT409, 0 abgesagt
  BEGIN
    PERFORM public.cancel_booking_request_atomic(v_req_series, v_owner, ARRAY[v_b_past, v_b_fut1]);
    RAISE EXCEPTION 'Vergangener Termin haette PT409 werfen muessen';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_code = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    IF v_code <> 'PT409' OR v_msg <> 'TERMIN_NICHT_STORNIERBAR' THEN
      RAISE EXCEPTION 'Erwartet PT409/TERMIN_NICHT_STORNIERBAR, bekommen %/%', v_code, v_msg;
    END IF;
  END;
  IF (SELECT status FROM public.bookings WHERE id = v_b_fut1) <> 'confirmed' THEN
    RAISE EXCEPTION 'Alles-oder-Nichts verletzt: v_b_fut1 wurde trotzdem geaendert';
  END IF;

  -- 3c. Teil-Storno (nur v_b_fut1) -> nur v_b_fut1 cancelled, Anfrage bleibt approved, remaining=2
  v_res := public.cancel_booking_request_atomic(v_req_series, v_owner, ARRAY[v_b_fut1]);
  IF v_res->>'request_status' <> 'approved' OR (v_res->>'cancelled_count')::int <> 1 OR (v_res->>'remaining_active_count')::int <> 2 THEN
    RAISE EXCEPTION 'Teil-Storno unerwartet: %', v_res;
  END IF;
  IF (SELECT status FROM public.bookings WHERE id = v_b_fut1) <> 'cancelled'
     OR (SELECT status FROM public.bookings WHERE id = v_b_fut2) <> 'confirmed'
     OR (SELECT status FROM public.bookings WHERE id = v_b_past) <> 'confirmed' THEN
    RAISE EXCEPTION 'Terminstatus nach Teil-Storno falsch';
  END IF;

  -- 3d. Letzten kuenftigen Termin absagen -> vergangener bleibt confirmed, Anfrage bleibt approved (DSGVO-Schutz!)
  v_res := public.cancel_booking_request_atomic(v_req_series, v_owner, ARRAY[v_b_fut2]);
  IF v_res->>'request_status' <> 'approved' OR (v_res->>'remaining_active_count')::int <> 1 THEN
    RAISE EXCEPTION 'Anfrage mit vergangenem Termin darf nicht cancelled werden: %', v_res;
  END IF;

  -- 3e. Erneuter Aufruf ohne Auswahl, wenn nur noch vergangener Termin existiert -> PT409 KEINE_STORNIERBAREN_TERMINE
  BEGIN
    PERFORM public.cancel_booking_request_atomic(v_req_series, v_owner, NULL);
    RAISE EXCEPTION 'Nur vergangene Termine haette PT409 werfen muessen';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_code = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    IF v_code <> 'PT409' OR v_msg <> 'KEINE_STORNIERBAREN_TERMINE' THEN
      RAISE EXCEPTION 'Erwartet PT409/KEINE_STORNIERBAREN_TERMINE, bekommen %/%', v_code, v_msg;
    END IF;
  END;

  -- 4. Reine Zukunftsserie komplett storniert -> Anfrage wechselt auf cancelled; zweiter Aufruf -> PT409 BEREITS_STORNIERT
  INSERT INTO public.bookings(owner_id, user_id, lead_id, customer_name, start_time, end_time, status)
    VALUES (v_owner, v_owner, v_lead, 'Erika Muster', now() + interval '7 days', now() + interval '7 days' + interval '30 minutes', 'confirmed')
    RETURNING id INTO v_b_full1;
  INSERT INTO public.bookings(owner_id, user_id, lead_id, customer_name, start_time, end_time, status)
    VALUES (v_owner, v_owner, v_lead, 'Erika Muster', now() + interval '14 days', now() + interval '14 days' + interval '30 minutes', 'confirmed')
    RETURNING id INTO v_b_full2;
  INSERT INTO public.booking_requests(id, owner_id, patient_id, status, payment_type, booking_id, booking_ids)
    VALUES (v_req_full, v_owner, v_pat, 'approved', 'selbstzahler', v_b_full1, jsonb_build_array(v_b_full1, v_b_full2));

  v_res := public.cancel_booking_request_atomic(v_req_full, v_owner, NULL);
  IF v_res->>'request_status' <> 'cancelled' OR (v_res->>'cancelled_count')::int <> 2 OR (v_res->>'remaining_active_count')::int <> 0 THEN
    RAISE EXCEPTION 'Vollstorno unerwartet: %', v_res;
  END IF;

  BEGIN
    PERFORM public.cancel_booking_request_atomic(v_req_full, v_owner, NULL);
    RAISE EXCEPTION 'Zweiter Aufruf haette BEREITS_STORNIERT werfen muessen';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_code = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    IF v_code <> 'PT409' OR v_msg <> 'BEREITS_STORNIERT' THEN
      RAISE EXCEPTION 'Erwartet PT409/BEREITS_STORNIERT, bekommen %/%', v_code, v_msg;
    END IF;
  END;

  -- 5. Alle fachlichen Blocker (Gruppe, Fahrt, Befund, Ausfallrechnung, Statuskorrektur, erledigte Sitzung, Podo-Behandlung, abgerechnete VO)
  INSERT INTO public.prescriptions(id, owner_id, patient_id, patient_name, therapie_bereich, status)
    VALUES (v_rx_podo, v_owner, v_lead, 'Erika Muster', 'podo', 'in_therapy'),
           (v_rx_bill, v_owner, v_lead, 'Erika Muster', 'podo', 'billed'),
           (v_rx_phys, v_owner, v_lead, 'Erika Muster', 'physio', 'in_therapy');

  INSERT INTO public.bookings(owner_id, user_id, lead_id, customer_name, start_time, end_time, status, is_group)
    VALUES (v_owner, v_owner, v_lead, 'Erika Muster', now() + interval '20 days', now() + interval '20 days' + interval '30 minutes', 'confirmed', true)
    RETURNING id INTO v_b_group;

  INSERT INTO public.bookings(owner_id, user_id, lead_id, customer_name, start_time, end_time, status, fahrt_status)
    VALUES (v_owner, v_owner, v_lead, 'Erika Muster', now() + interval '21 days', now() + interval '21 days' + interval '30 minutes', 'confirmed', 'fahrt_started')
    RETURNING id INTO v_b_fahrt;

  INSERT INTO public.bookings(owner_id, user_id, lead_id, customer_name, start_time, end_time, status)
    VALUES (v_owner, v_owner, v_lead, 'Erika Muster', now() + interval '22 days', now() + interval '22 days' + interval '30 minutes', 'confirmed')
    RETURNING id INTO v_b_befund;
  INSERT INTO public.pat_fussbefund(owner_id, lead_id, booking_id, eintrag_id, serie_id)
    VALUES (v_owner, v_lead, v_b_befund, gen_random_uuid(), gen_random_uuid());

  INSERT INTO public.bookings(owner_id, user_id, lead_id, customer_name, start_time, end_time, status)
    VALUES (v_owner, v_owner, v_lead, 'Erika Muster', now() + interval '23 days', now() + interval '23 days' + interval '30 minutes', 'confirmed')
    RETURNING id INTO v_b_ausfall;
  INSERT INTO public.ausfallrechnungen(owner_id, booking_id, rechnung_nr, amount_eur)
    VALUES (v_owner, v_b_ausfall, 90001, 25.00);

  INSERT INTO public.bookings(owner_id, user_id, lead_id, customer_name, start_time, end_time, status)
    VALUES (v_owner, v_owner, v_lead, 'Erika Muster', now() + interval '24 days', now() + interval '24 days' + interval '30 minutes', 'confirmed')
    RETURNING id INTO v_b_korr;
  INSERT INTO public.booking_status_korrekturen(owner_id, booking_id, alter_status, neuer_status, grund, geaendert_von)
    VALUES (v_owner, v_b_korr, 'confirmed', 'confirmed', 'QA Test', v_owner);

  INSERT INTO public.bookings(owner_id, user_id, lead_id, customer_name, start_time, end_time, status)
    VALUES (v_owner, v_owner, v_lead, 'Erika Muster', now() + interval '25 days', now() + interval '25 days' + interval '30 minutes', 'confirmed')
    RETURNING id INTO v_b_done;
  INSERT INTO public.prescription_sessions(prescription_id, booking_id, session_number, status, done_at)
    VALUES (v_rx_phys, v_b_done, 1, 'done', now());

  v_day_future := ((now() + interval '26 days') AT TIME ZONE 'Europe/Berlin')::date;
  INSERT INTO public.bookings(owner_id, user_id, lead_id, customer_name, start_time, end_time, status, verordnung_id)
    VALUES (v_owner, v_owner, v_lead, 'Erika Muster', now() + interval '26 days', now() + interval '26 days' + interval '30 minutes', 'confirmed', v_rx_podo)
    RETURNING id INTO v_b_podo;
  INSERT INTO public.podologie_behandlungen(owner_id, verordnung_id, behandlungsdatum)
    VALUES (v_owner, v_rx_podo, v_day_future);

  INSERT INTO public.bookings(owner_id, user_id, lead_id, customer_name, start_time, end_time, status, verordnung_id)
    VALUES (v_owner, v_owner, v_lead, 'Erika Muster', now() + interval '27 days', now() + interval '27 days' + interval '30 minutes', 'confirmed', v_rx_bill)
    RETURNING id INTO v_b_billed;

  INSERT INTO public.booking_requests(id, owner_id, patient_id, status, payment_type, booking_id, booking_ids)
    VALUES (v_req_block, v_owner, v_pat, 'approved', 'selbstzahler', v_b_group,
      jsonb_build_array(v_b_group, v_b_fahrt, v_b_befund, v_b_ausfall, v_b_korr, v_b_done, v_b_podo, v_b_billed));

  BEGIN
    PERFORM public.cancel_booking_request_atomic(v_req_block, v_owner, NULL);
    RAISE EXCEPTION 'Alle 8 geblockten Termine haetten KEINE_STORNIERBAREN_TERMINE werfen muessen';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_code = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    IF v_code <> 'PT409' OR v_msg <> 'KEINE_STORNIERBAREN_TERMINE' THEN
      RAISE EXCEPTION 'Erwartet PT409/KEINE_STORNIERBAREN_TERMINE bei Blockern, bekommen %/%', v_code, v_msg;
    END IF;
  END;

  RAISE NOTICE 'PASS cancel_booking_request_atomic';
END;
$$;

ROLLBACK;
