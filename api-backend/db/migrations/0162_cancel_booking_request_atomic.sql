-- 0162_cancel_booking_request_atomic.sql
-- SaaS: angewandt 07.12.2026 (Management-API, Melih-GO; Schritt A3, O-269)
-- ENTWURF (A3, noch unnummeriert — erst nach Live-Migration-GO nummerieren und nach
-- api-backend/db/migrations/ übernehmen; Zähler `fonksiyon +1` in erwartete-zaehler.json messen).
-- Beratung: db-ustasi + onprem (O-264 A3-Nachtrag) + guvenlik (S-72/S-74/S-75), 06.12.2026.
--
-- Zweck: Atomare Stornierung über den Patienten-Storno-Link.
-- - Sagt ausschließlich künftige, bestätigte, nicht dokumentierte/abgerechnete Einzeltermine ab.
-- - Schließt Gruppentermine (is_group / group_parent_id), Fahrten, Fußbefunde, Ausfallrechnungen,
--   Statuskorrekturen, erledigte/geclaimte/abgerechnete Sitzungen und Podo-Behandlungen am selben Tag aus.
-- - Unterstützt explizite Serienauswahl (p_booking_ids) nach Alles-oder-Nichts.
-- - Setzt booking_requests.status nur dann auf 'cancelled', wenn keine aktiven/vergangenen Termine
--   der Anfrage mehr bestehen (DSGVO-6-Monats-Löschfrist auf 'cancelled' in klassifikation.js).
-- - Fängt 40001 (0113 PHYSIO_SOURCE_OWNER_BUSY) als PT409 ab, damit PostgREST nie in eine
--   Endlosschleife gerät (vgl. request_approve_pt409.sql).

CREATE OR REPLACE FUNCTION public.cancel_booking_request_atomic(
  p_request_id uuid,
  p_owner_id uuid,
  p_booking_ids uuid[] DEFAULT NULL,
  p_reason text DEFAULT 'Vom Patienten per Storno-Link abgesagt'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_request public.booking_requests%ROWTYPE;
  v_reason text;
  v_req_ids uuid[] := '{}'::uuid[];
  v_requested_ids uuid[] := NULL;
  v_cancellable_ids uuid[] := '{}'::uuid[];
  v_target_ids uuid[] := '{}'::uuid[];
  v_bid uuid;
  v_remaining_active integer := 0;
  v_total_existing integer := 0;
  v_new_status text;
  v_uuid_re constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
BEGIN
  IF p_owner_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_owner_id AND role = 'owner'
  ) THEN
    RAISE EXCEPTION 'UNGUELTIGER_MANDANT' USING ERRCODE = '42501';
  END IF;

  v_reason := left(COALESCE(NULLIF(btrim(p_reason), ''), 'Vom Patienten per Storno-Link abgesagt'), 200);

  IF p_booking_ids IS NOT NULL THEN
    IF array_ndims(p_booking_ids) IS DISTINCT FROM 1
       OR cardinality(p_booking_ids) < 1
       OR cardinality(p_booking_ids) > 99
       OR EXISTS (SELECT 1 FROM unnest(p_booking_ids) AS x WHERE x IS NULL) THEN
      RAISE EXCEPTION 'UNGUELTIGE_TERMINAUSWAHL' USING ERRCODE = '22023';
    END IF;
    SELECT COALESCE(array_agg(DISTINCT x ORDER BY x), '{}'::uuid[])
      INTO v_requested_ids
      FROM unnest(p_booking_ids) AS x;
  END IF;

  BEGIN
    SELECT * INTO v_request
      FROM public.booking_requests
     WHERE id = p_request_id AND owner_id = p_owner_id
     FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'ANFRAGE_NICHT_GEFUNDEN' USING ERRCODE = 'PT404';
    END IF;

    IF v_request.status = 'declined' THEN
      RAISE EXCEPTION 'ANFRAGE_ABGELEHNT' USING ERRCODE = 'PT409';
    END IF;

    IF v_request.status = 'cancelled' THEN
      RAISE EXCEPTION 'BEREITS_STORNIERT' USING ERRCODE = 'PT409';
    END IF;

    -- Terminmenge der Anfrage robust aus booking_id und booking_ids (jsonb-Array) vereinen.
    WITH roh AS (
      SELECT v_request.booking_id AS id
       WHERE v_request.booking_id IS NOT NULL
      UNION
      SELECT (elem)::uuid AS id
        FROM jsonb_array_elements_text(
               CASE WHEN jsonb_typeof(v_request.booking_ids) = 'array'
                    THEN v_request.booking_ids
                    ELSE '[]'::jsonb END
             ) AS elem
       WHERE elem ~ v_uuid_re
    )
    SELECT COALESCE(array_agg(DISTINCT id ORDER BY id), '{}'::uuid[])
      INTO v_req_ids
      FROM roh;

    -- Noch offene Anfrage ohne angelegte Termine: direkt zurückziehen.
    IF cardinality(v_req_ids) = 0 THEN
      IF v_requested_ids IS NOT NULL THEN
        RAISE EXCEPTION 'TERMIN_NICHT_IN_ANFRAGE' USING ERRCODE = '42501';
      END IF;
      UPDATE public.booking_requests
         SET status = 'cancelled', updated_at = now()
       WHERE id = p_request_id AND owner_id = p_owner_id;
      RETURN jsonb_build_object(
        'ok', true,
        'request_status', 'cancelled',
        'cancelled_booking_ids', '[]'::jsonb,
        'cancelled_count', 0,
        'remaining_active_count', 0
      );
    END IF;

    -- Explizite Auswahl darf ausschließlich Termine dieser Anfrage enthalten.
    IF v_requested_ids IS NOT NULL AND EXISTS (
      SELECT 1 FROM unnest(v_requested_ids) AS x WHERE NOT (x = ANY(v_req_ids))
    ) THEN
      RAISE EXCEPTION 'TERMIN_NICHT_IN_ANFRAGE' USING ERRCODE = '42501';
    END IF;

    -- Alle Termine der Anfrage deterministisch sperren (verhindert Lost-Update auf booking_requests.status).
    PERFORM b.id
      FROM public.bookings b
     WHERE b.id = ANY(v_req_ids) AND b.owner_id = p_owner_id
     ORDER BY b.id
     FOR UPDATE;

    SELECT count(*)
      INTO v_total_existing
      FROM public.bookings b
     WHERE b.id = ANY(v_req_ids) AND b.owner_id = p_owner_id;

    -- Absagbarkeits-Kriterien (identisch zur lesenden Vorschau, hier unter Lock gegen TOCTOU).
    SELECT COALESCE(array_agg(b.id ORDER BY b.id), '{}'::uuid[])
      INTO v_cancellable_ids
      FROM public.bookings b
     WHERE b.id = ANY(v_req_ids)
       AND b.owner_id = p_owner_id
       AND b.status = 'confirmed'
       AND b.no_show IS NOT TRUE
       AND b.start_time > now()
       AND b.is_group IS NOT TRUE
       AND b.group_parent_id IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM public.bookings c WHERE c.group_parent_id = b.id
       )
       AND b.fahrt_status IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM public.fahrten f WHERE f.booking_id = b.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM public.pat_fussbefund fb WHERE fb.booking_id = b.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM public.ausfallrechnungen af WHERE af.booking_id = b.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM public.booking_status_korrekturen bsk WHERE bsk.booking_id = b.id
       )
       AND NOT EXISTS (
         SELECT 1
           FROM public.prescription_sessions ps
          WHERE ps.booking_id = b.id
            AND (
              ps.status IN ('done', 'no_show')
              OR EXISTS (
                SELECT 1
                  FROM public.prescription_session_abrechnungsanspruch psa
                 WHERE psa.prescription_session_id = ps.id
              )
              OR EXISTS (
                SELECT 1
                  FROM public.prescriptions rx
                 WHERE rx.id = ps.prescription_id
                   AND (rx.belegnummer IS NOT NULL OR rx.abrechnung_id IS NOT NULL OR rx.status = 'billed')
              )
            )
       )
       AND (
         b.verordnung_id IS NULL
         OR (
           NOT EXISTS (
             SELECT 1
               FROM public.podologie_behandlungen pb
              WHERE pb.verordnung_id = b.verordnung_id
                AND pb.storniert_am IS NULL
                AND pb.behandlungsdatum = (b.start_time AT TIME ZONE 'Europe/Berlin')::date
           )
           AND NOT EXISTS (
             SELECT 1
               FROM public.prescriptions rx
              WHERE rx.id = b.verordnung_id
                AND (rx.belegnummer IS NOT NULL OR rx.abrechnung_id IS NOT NULL OR rx.status = 'billed')
           )
         )
       );

    IF v_requested_ids IS NOT NULL THEN
      -- Alles-oder-Nichts bei expliziter Serienauswahl.
      IF EXISTS (
        SELECT 1 FROM unnest(v_requested_ids) AS x WHERE NOT (x = ANY(v_cancellable_ids))
      ) THEN
        RAISE EXCEPTION 'TERMIN_NICHT_STORNIERBAR' USING ERRCODE = 'PT409';
      END IF;
      v_target_ids := v_requested_ids;
    ELSE
      IF cardinality(v_cancellable_ids) = 0 THEN
        IF v_total_existing > 0 AND NOT EXISTS (
          SELECT 1
            FROM public.bookings b
           WHERE b.id = ANY(v_req_ids)
             AND b.owner_id = p_owner_id
             AND b.status IS DISTINCT FROM 'cancelled'
        ) THEN
          RAISE EXCEPTION 'BEREITS_STORNIERT' USING ERRCODE = 'PT409';
        END IF;
        RAISE EXCEPTION 'KEINE_STORNIERBAREN_TERMINE' USING ERRCODE = 'PT409';
      END IF;
      v_target_ids := v_cancellable_ids;
    END IF;

    FOREACH v_bid IN ARRAY v_target_ids LOOP
      UPDATE public.bookings
         SET status = 'cancelled',
             cancellation_reason = COALESCE(NULLIF(btrim(cancellation_reason), ''), v_reason)
       WHERE id = v_bid AND owner_id = p_owner_id;
    END LOOP;

    SELECT count(*)
      INTO v_remaining_active
      FROM public.bookings b
     WHERE b.id = ANY(v_req_ids)
       AND b.owner_id = p_owner_id
       AND b.status IS DISTINCT FROM 'cancelled';

    v_new_status := CASE WHEN v_remaining_active = 0 THEN 'cancelled' ELSE v_request.status END;

    UPDATE public.booking_requests
       SET status = v_new_status,
           updated_at = now()
     WHERE id = p_request_id AND owner_id = p_owner_id;

    RETURN jsonb_build_object(
      'ok', true,
      'request_status', v_new_status,
      'cancelled_booking_ids', to_jsonb(v_target_ids),
      'cancelled_count', cardinality(v_target_ids),
      'remaining_active_count', v_remaining_active
    );
  EXCEPTION
    WHEN serialization_failure THEN
      RAISE EXCEPTION 'PHYSIO_SOURCE_OWNER_BUSY' USING ERRCODE = 'PT409';
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_booking_request_atomic(uuid, uuid, uuid[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_booking_request_atomic(uuid, uuid, uuid[], text) TO service_role;
