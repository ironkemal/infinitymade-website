-- 0146_approve_request_standort.sql
-- SaaS: angewandt 06.12.2026 (Management-API, Melih-GO; db-ustasi geprüft, Live-Rumpf vorher == Dump)
-- Befund 06.12.2026 (Live, Physio-Testkonto): Eine Terminanfrage für eine Leistung eines
-- Nicht-Standard-Standorts ließ sich nicht bestätigen. approve_booking_request_atomic legte die
-- Termine ohne business_id an, der Trigger set_bookings_business_id_default wählte den
-- Standard-Standort, und booking_raum_automatisch lehnte mit 23514 ab
-- ("Leistung gehört nicht zu diesem Mandanten oder Standort.").
-- Fix: Die Funktion übernimmt optional business_id aus der Terminzeile (api-backend/booking/from-request.js
-- setzt sie auf den Standort der Leistung) und prüft, dass der Standort zur Praxis gehört.
-- Ohne business_id verhält sich alles wie vorher (alter Code läuft weiter, :beta/:stable gleichzeitig).
-- Rückweg: Funktionsrumpf aus 0085_request_approve_lead.sql wiederherstellen.

CREATE OR REPLACE FUNCTION public.approve_booking_request_atomic(p_request_id uuid, p_owner_id uuid, p_actor_id uuid, p_expected_updated_at timestamp with time zone, p_employee_id uuid, p_changes jsonb, p_bookings jsonb, p_result jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_request public.booking_requests%ROWTYPE;
  v_row jsonb;
  v_id uuid;
  v_ids jsonb := '[]'::jsonb;
  v_service_id uuid;
  v_lead_id uuid;
  v_business_id uuid;
BEGIN
  IF p_actor_id IS DISTINCT FROM p_owner_id OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_owner_id AND role = 'owner'
  ) THEN
    RAISE EXCEPTION 'Nur Praxisinhaber dürfen bestätigen' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_request FROM public.booking_requests
    WHERE id = p_request_id AND owner_id = p_owner_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Anfrage nicht gefunden' USING ERRCODE = '40001';
  END IF;
  IF v_request.status IS DISTINCT FROM 'pending'
     OR v_request.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'Anfrage wurde inzwischen bearbeitet' USING ERRCODE = '40001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_employee_id
    AND (id = p_owner_id OR owner_id = p_owner_id)) THEN
    RAISE EXCEPTION 'Fremder Therapeut' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_changes) IS DISTINCT FROM 'object'
     OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_changes) k WHERE k NOT IN
       ('preferred_date','preferred_time','service_id','session_count','verordnung_sitzungen','notizen'))
     OR jsonb_typeof(p_bookings) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_bookings) NOT BETWEEN 1 AND 99 THEN
    RAISE EXCEPTION 'Ungültige Terminplanung' USING ERRCODE = '22023';
  END IF;
  v_service_id := CASE WHEN p_changes ? 'service_id'
    THEN (p_changes->>'service_id')::uuid ELSE v_request.service_id END;
  IF v_service_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.services WHERE id = v_service_id
      AND (owner_id = p_owner_id OR user_id = p_owner_id)
  ) THEN
    RAISE EXCEPTION 'Fremde Leistung' USING ERRCODE = '42501';
  END IF;
  FOR v_row IN SELECT value FROM jsonb_array_elements(p_bookings) LOOP
    IF (v_row->>'owner_id')::uuid IS DISTINCT FROM p_owner_id
      OR (v_row->>'user_id')::uuid IS DISTINCT FROM p_employee_id
      OR (v_row->>'service_id')::uuid IS DISTINCT FROM v_service_id
      OR (v_row->>'end_time')::timestamptz <= (v_row->>'start_time')::timestamptz
      OR v_row->>'start_time' IS NULL OR v_row->>'end_time' IS NULL THEN
      RAISE EXCEPTION 'Ungültiger Termin' USING ERRCODE = '22023';
    END IF;
    -- 0085: optionale Patientenakte. Nur eine Akte DIESER Praxis (Mandantengrenze,
    -- wie pruefeLeadId in server.js); NULL bleibt erlaubt — alter Code läuft weiter.
    v_lead_id := NULLIF(v_row->>'lead_id', '')::uuid;
    IF v_lead_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.leads WHERE id = v_lead_id AND owner_id = p_owner_id
    ) THEN
      RAISE EXCEPTION 'Fremde Patientenakte' USING ERRCODE = '42501';
    END IF;
    -- 0146: optionaler Standort der Leistung. NULL = bisheriges Verhalten (Trigger
    -- set_bookings_business_id_default wählt den Standort). Nur Standorte DIESER Praxis.
    v_business_id := NULLIF(v_row->>'business_id', '')::uuid;
    IF v_business_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.businesses WHERE id = v_business_id AND owner_id = p_owner_id
    ) THEN
      RAISE EXCEPTION 'Fremder Standort' USING ERRCODE = '42501';
    END IF;
    INSERT INTO public.bookings(user_id, owner_id, service_id, customer_name, start_time, end_time, status, lead_id, business_id)
      VALUES (p_employee_id, p_owner_id, v_service_id, v_row->>'customer_name',
        (v_row->>'start_time')::timestamptz, (v_row->>'end_time')::timestamptz, 'confirmed', v_lead_id, v_business_id)
      RETURNING id INTO v_id;
    v_ids := v_ids || jsonb_build_array(v_id);
  END LOOP;
  UPDATE public.booking_requests SET
    employee_id = p_employee_id, status = 'approved',
    booking_id = (v_ids->>0)::uuid, booking_ids = v_ids,
    preferred_date = CASE WHEN p_changes ? 'preferred_date' THEN (p_changes->>'preferred_date')::date ELSE preferred_date END,
    preferred_time = CASE WHEN p_changes ? 'preferred_time' THEN (p_changes->>'preferred_time')::time ELSE preferred_time END,
    service_id = v_service_id,
    session_count = CASE WHEN p_changes ? 'session_count' THEN (p_changes->>'session_count')::integer ELSE session_count END,
    verordnung_sitzungen = CASE WHEN p_changes ? 'verordnung_sitzungen' THEN (p_changes->>'verordnung_sitzungen')::integer ELSE verordnung_sitzungen END,
    notizen = CASE WHEN p_changes ? 'notizen' THEN p_changes->>'notizen' ELSE notizen END,
    updated_at = now()
    WHERE id = p_request_id AND owner_id = p_owner_id AND status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Anfrage wurde inzwischen bearbeitet' USING ERRCODE = '40001';
  END IF;
  RETURN COALESCE(p_result, '{}'::jsonb) || jsonb_build_object(
    'booking_id', v_ids->0, 'booking_ids', v_ids, 'sessions_created', jsonb_array_length(v_ids));
END;
$function$
;
REVOKE ALL ON FUNCTION public.approve_booking_request_atomic(uuid, uuid, uuid, timestamptz, uuid, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_booking_request_atomic(uuid, uuid, uuid, timestamptz, uuid, jsonb, jsonb, jsonb) TO service_role;
