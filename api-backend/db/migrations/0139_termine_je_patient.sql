-- 0139_termine_je_patient.sql
-- SaaS: angewandt 01.12.2026 (Management-API, Melih-GO)
--
-- Zweck (Befund A1, 01.12.2026): Die Patientenliste lud Termine per
--   GET /rest/v1/bookings?customer_phone_normalized=in.(+49…,+49…,…)
-- Alle Telefonnummern der Praxis standen damit in einer URL und so in Proxy-, Edge- und
-- Browserprotokollen. Diese Funktion wird per POST (supabase.rpc) aufgerufen; im Request stehen
-- nur Patienten-IDs, Telefonnummern verlassen die Datenbank nicht und kommen auch nicht zurück.
--
-- Zuordnung: zuerst bookings.lead_id. Nur Alttermine OHNE lead_id werden wie bisher über
-- customer_phone_normalized = leads.phone_normalized zugeordnet (via_telefon = true). Ein Termin,
-- der einem anderen Patienten gehört (lead_id gesetzt), zählt NICHT mehr für jemanden mit derselben
-- Nummer — vorher landeten Termine von Familienmitgliedern mit gemeinsamer Nummer beim Falschen.
--
-- Sicherheit: SECURITY INVOKER — RLS auf leads und bookings gilt unverändert (db-ustasi, guvenlik
-- 01.12.2026: keine eigene Mandantenlogik, die falsch gezogen werden kann). search_path leer,
-- alle Namen voll qualifiziert. Nur authenticated darf ausführen (alle drei REVOKEs, Lehre 0035).
-- Höchstens 1000 IDs je Aufruf; der Client teilt größere Listen.
-- p_business_id: entspricht bizScope('patients') im Client (Standort + Termine ohne Standort);
-- NULL = keine Standortgrenze (Datenfreigabe an).

CREATE OR REPLACE FUNCTION public.termine_je_patient(p_owner_id uuid, p_lead_ids uuid[], p_business_id uuid DEFAULT NULL)
 RETURNS TABLE(lead_id uuid, booking_id uuid, start_time timestamp with time zone, status text, via_telefon boolean)
 LANGUAGE plpgsql
 STABLE SECURITY INVOKER
 SET search_path TO ''
AS $function$
BEGIN
  IF coalesce(cardinality(p_lead_ids), 0) > 1000 THEN
    RAISE EXCEPTION 'Zu viele Patienten in einer Abfrage (max. 1000)' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT l.id, b.id, b.start_time, b.status, (b.lead_id IS NULL)
    FROM public.leads l
    JOIN public.bookings b
      ON b.owner_id = l.owner_id
     AND (b.lead_id = l.id
          OR (b.lead_id IS NULL AND l.phone_normalized IS NOT NULL
              AND b.customer_phone_normalized = l.phone_normalized))
   WHERE l.id = ANY (p_lead_ids)
     AND l.owner_id = p_owner_id
     AND b.status <> 'cancelled'
     AND (p_business_id IS NULL OR b.business_id = p_business_id OR b.business_id IS NULL)
   ORDER BY b.start_time ASC, b.id;
END;
$function$;

COMMENT ON FUNCTION public.termine_je_patient(uuid, uuid[], uuid) IS
  '0139 (Befund A1): Termine je Patient per POST statt Telefonnummern in der URL. SECURITY INVOKER, RLS gilt. Zuordnung lead_id, nur Alttermine ohne lead_id ueber phone_normalized (via_telefon). Gibt weder Name noch Telefon zurueck.';

REVOKE ALL ON FUNCTION public.termine_je_patient(uuid, uuid[], uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.termine_je_patient(uuid, uuid[], uuid) TO authenticated;
