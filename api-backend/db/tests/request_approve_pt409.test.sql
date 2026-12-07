-- Entwurf request_approve_pt409: Konflikte melden einheitlich PT409 (HTTP 409).
-- Run only against disposable PostgreSQL after the complete migration chain + draft.
-- Synthetic fixtures only; every data change rolls back.
BEGIN;
INSERT INTO auth.users(id) VALUES ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
INSERT INTO public.profiles(id,role) VALUES ('11111111-1111-4111-8111-111111111111','owner'), ('22222222-2222-4222-8222-222222222222','owner') ON CONFLICT(id) DO UPDATE SET role='owner';
INSERT INTO public.booking_requests(id,owner_id,payment_type,updated_at) VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1','11111111-1111-4111-8111-111111111111','selbstzahler','2026-01-01T00:00:00.123456Z');

-- Trigger wie physio_v1_tenant_guard: meldet mitten im Schreiben 40001.
CREATE FUNCTION public.qa_pt409_busy() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF NEW.customer_name = 'QA busy' THEN RAISE EXCEPTION 'PHYSIO_SOURCE_OWNER_BUSY' USING ERRCODE = '40001'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER qa_pt409_busy_trg AFTER INSERT ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.qa_pt409_busy();

DO $$
DECLARE
  o uuid := '11111111-1111-4111-8111-111111111111';
  f uuid := '22222222-2222-4222-8222-222222222222';
  r uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  stand timestamptz := '2026-01-01T00:00:00.123456Z';
  zeile jsonb;
  v_state text; v_msg text;
BEGIN
  zeile := jsonb_build_object('owner_id',o,'user_id',o,'customer_name','QA pt409','start_time','2027-03-01T10:00:00Z','end_time','2027-03-01T10:30:00Z');

  -- 1. veralteter Stand (Mikrosekunden zählen)
  BEGIN
    PERFORM public.approve_booking_request_atomic(r,o,o,'2026-01-01T00:00:00.123Z',o,'{}',jsonb_build_array(zeile),'{}');
    RAISE EXCEPTION 'stale accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;

  -- 2. fremde Anfrage
  BEGIN
    PERFORM public.approve_booking_request_atomic(r,f,f,stand,f,'{}',jsonb_build_array(zeile),'{}');
    RAISE EXCEPTION 'foreign accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;

  -- 3. 40001 aus einem Trigger: PT409, Meldung erhalten, auch die erste Zeile zurückgenommen
  BEGIN
    PERFORM public.approve_booking_request_atomic(r,o,o,stand,o,'{}',
      jsonb_build_array(zeile, zeile || '{"customer_name":"QA busy","start_time":"2027-03-02T10:00:00Z","end_time":"2027-03-02T10:30:00Z"}'),'{}');
    RAISE EXCEPTION 'busy accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    IF v_state IS DISTINCT FROM 'PT409' OR v_msg IS DISTINCT FROM 'PHYSIO_SOURCE_OWNER_BUSY' THEN
      RAISE EXCEPTION 'busy: % %', v_state, v_msg;
    END IF;
  END;
  IF EXISTS (SELECT 1 FROM public.bookings WHERE customer_name LIKE 'QA %') THEN RAISE EXCEPTION 'partial booking persisted'; END IF;
  IF (SELECT status FROM public.booking_requests WHERE id = r) <> 'pending' THEN RAISE EXCEPTION 'request changed'; END IF;

  -- 4. andere Fehler behalten ihren Code
  BEGIN
    PERFORM public.approve_booking_request_atomic(r,o,f,stand,o,'{}',jsonb_build_array(zeile),'{}');
    RAISE EXCEPTION 'foreign actor accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.approve_booking_request_atomic(r,o,o,stand,o,'{"status":"approved"}',jsonb_build_array(zeile),'{}');
    RAISE EXCEPTION 'unknown change accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  INSERT INTO public.bookings(user_id,owner_id,customer_name,start_time,end_time,status)
    VALUES (o,o,'belegt','2027-03-01T10:00:00Z','2027-03-01T10:30:00Z','confirmed');
  BEGIN
    PERFORM public.approve_booking_request_atomic(r,o,o,stand,o,'{}',jsonb_build_array(zeile),'{}');
    RAISE EXCEPTION 'overlap accepted';
  EXCEPTION WHEN exclusion_violation THEN NULL; END;
  DELETE FROM public.bookings WHERE customer_name = 'belegt';

  -- 5. Erfolg, danach doppelte Bestätigung
  PERFORM public.approve_booking_request_atomic(r,o,o,stand,o,'{}',jsonb_build_array(zeile),'{}');
  IF (SELECT count(*) FROM public.bookings WHERE customer_name = 'QA pt409') <> 1 THEN RAISE EXCEPTION 'not exactly one booking'; END IF;
  BEGIN
    PERFORM public.approve_booking_request_atomic(r,o,o,stand,o,'{}',jsonb_build_array(zeile),'{}');
    RAISE EXCEPTION 'duplicate accepted';
  EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL; END;
END $$;

-- 6. Rechte und Eigenschaften unverändert
DO $$
DECLARE p regprocedure := 'public.approve_booking_request_atomic(uuid,uuid,uuid,timestamptz,uuid,jsonb,jsonb,jsonb)';
BEGIN
  IF has_function_privilege('public', p, 'EXECUTE') OR has_function_privilege('anon', p, 'EXECUTE')
     OR has_function_privilege('authenticated', p, 'EXECUTE')
     OR NOT has_function_privilege('service_role', p, 'EXECUTE') THEN RAISE EXCEPTION 'grants changed'; END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid = p) THEN RAISE EXCEPTION 'must stay SECURITY INVOKER'; END IF;
  IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'approve_booking_request_atomic') <> 1 THEN
    RAISE EXCEPTION 'signature count changed';
  END IF;
  IF NOT COALESCE((SELECT 'search_path=public, pg_temp' = ANY(proconfig) FROM pg_proc WHERE oid = p), false) THEN
    RAISE EXCEPTION 'search_path changed';
  END IF;
  IF (SELECT prosrc FROM pg_proc WHERE oid = p) LIKE '%ERRCODE = ''40001''%' THEN RAISE EXCEPTION '40001 still raised'; END IF;
  RAISE NOTICE 'PASS request_approve_pt409';
END $$;
ROLLBACK;
