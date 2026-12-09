-- 0170_nur_lesen_gekuendigt.sql
-- SaaS: angewandt 09.12.2026 (Management-API, Melih-GO; Ledger 20261209112917)
-- Melih-Entscheidung 08.12.2026: Gekündigte Praxen können nichts mehr tun ausser ihre Daten sehen
-- (und exportieren). SaaS und Box, scharf aber NUR mit dem SaaS-Marker praxura_betrieb (0154):
-- auf der Box pflegt niemand plan_status, und eine von SaaS umgezogene Praxis käme dort mit
-- 'canceled' an (onprem O-272, Auflage 1).
--
-- Bisher: Die Oberfläche zeigte gekündigten Inhaber:innen eine Reaktivierungswand (keine Daten),
-- Mitarbeitende der Praxis waren gar nicht gesperrt, und per PostgREST blieb alles beschreibbar.
-- Neu:
--  (1) mandant_schreibbar(): false, wenn die Praxis des angemeldeten Kontos (Inhaber:in über
--      COALESCE(owner_id, id)) den Status canceled, expired oder deleted hat.
--  (2) nur_lesen_sperre(): Statement-Trigger BEFORE INSERT/UPDATE/DELETE. Wirft PRAXIS_NUR_LESEN,
--      wenn der Aufruf als Rolle authenticated kommt und die Praxis nicht schreibbar ist.
--      service_role (Backend), postgres und SECURITY-DEFINER-Funktionen sind nicht betroffen; das
--      Backend sperrt seine Schreibwege selbst (ai/auth.js, lib/nur-lesen.js).
--      Trigger statt RESTRICTIVE-Policy: eine Policy liesse UPDATE/DELETE still mit 0 Zeilen
--      "gelingen"; der Trigger meldet einen klaren Fehler, den die Oberfläche anzeigen kann.
--  (3) Der Trigger kommt auf jede public-Tabelle, die authenticated per permissiver Policy
--      beschreiben kann: feste Liste (onprem Auflage 2, Liste 69 Namen; SaaS legt 67 Trigger an (fußstatus und pending_employee_registrations gibt es dort nicht), Box 78 Tabellen), fehlende Tabellen
--      werden per to_regclass übersprungen, nie abgebrochen. Erzeugt mit
--      `node tools/check-nur-lesen-trigger.mjs --liste`; dasselbe Werkzeug prüft im pre-commit, dass
--      neue Tabellen aufgenommen werden. Ausgenommen: profiles (Reaktivieren setzt
--      deletion_consent_at), user_preferences (Ansichtswechsel), email_logs (Zuordnung beim Öffnen
--      des Mail-Tabs). abrechnung_zeile/belegliste sind seit 0169 für Clients nicht mehr beschreibbar.
--  (3b) storage.objects: RESTRICTIVE-Policies für INSERT/UPDATE/DELETE (authenticated), weil die
--      Oberfläche Dokumente und Stempel direkt hochlädt bzw. löscht. Kein Trigger auf
--      Plattform-Tabellen.
--  (4) services_oeffentlich_buchbar(): gekündigte Praxen sind nicht mehr öffentlich buchbar
--      (Buchungsseite, /api/services/public, /api/team/public).
-- Rücknahme nur per neuer Migration.

CREATE OR REPLACE FUNCTION public.mandant_schreibbar()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT NOT EXISTS (SELECT 1 FROM public.praxura_betrieb WHERE betrieb = 'saas')
      OR NOT EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN public.profiles o ON o.id = COALESCE(p.owner_id, p.id)
        WHERE p.id = auth.uid()
          AND o.plan_status IN ('canceled', 'expired', 'deleted')
      );
$function$
;
ALTER FUNCTION public.mandant_schreibbar() OWNER TO postgres;
COMMENT ON FUNCTION public.mandant_schreibbar() IS 'Nur-Lesen gekündigter Praxen (0170): false, wenn im SaaS (Marker praxura_betrieb) die Praxis des angemeldeten Kontos canceled/expired/deleted ist. Box und ohne Anmeldung: true. Genutzt von nur_lesen_sperre().';

REVOKE ALL ON FUNCTION public.mandant_schreibbar() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mandant_schreibbar() FROM anon;
REVOKE ALL ON FUNCTION public.mandant_schreibbar() FROM authenticated;
-- Bewusst wieder geöffnet: der Trigger läuft mit den Rechten des Aufrufers (authenticated).
GRANT EXECUTE ON FUNCTION public.mandant_schreibbar() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.nur_lesen_sperre()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF current_user = 'authenticated' THEN
    IF NOT public.mandant_schreibbar() THEN
      RAISE EXCEPTION 'PRAXIS_NUR_LESEN'
        USING ERRCODE = 'P0001',
              HINT = 'Die Praxis ist gekündigt. Daten können gelesen und exportiert, aber nicht geändert werden.';
    END IF;
  END IF;
  RETURN NULL;
END;
$function$
;
ALTER FUNCTION public.nur_lesen_sperre() OWNER TO postgres;
COMMENT ON FUNCTION public.nur_lesen_sperre() IS 'Nur-Lesen gekündigter Praxen (0170): Statement-Trigger, wirft PRAXIS_NUR_LESEN für authenticated, wenn mandant_schreibbar() false ist.';
REVOKE ALL ON FUNCTION public.nur_lesen_sperre() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.nur_lesen_sperre() FROM anon;
REVOKE ALL ON FUNCTION public.nur_lesen_sperre() FROM authenticated;

DO $$
DECLARE
  nur_lesen_tabellen text[] := ARRAY['abrechnung', 'abrechnung_zahlung', 'accommodations', 'aerzte', 'anamnese', 'anamnese_beschwerden', 'applications', 'attendance', 'ausfallrechnungen', 'b2b_contacts', 'betriebsart_empfaenger', 'booking_leistungen', 'booking_requests', 'booking_status_korrekturen', 'bookings', 'breaks', 'businesses', 'calendar_integrations', 'custom_days', 'data_sharing_settings', 'document_vorlagen', 'einheiten_korrekturen', 'employee_business_assignments', 'employee_groups', 'employee_scope_overrides', 'employee_services', 'employee_standort_plan', 'fahrten', 'feedbacks', 'fußstatus', 'group_scopes', 'invoices', 'leads', 'mahnungen', 'messreihen', 'mitarbeiter_anstellung', 'module_visibility', 'pat_fussbefund', 'patient_consents', 'patient_dokumente', 'patient_notes', 'patients', 'pending_employee_registrations', 'physio_befunde', 'podologie_behandlungen', 'praxis_aufgaben', 'praxis_formulare', 'prescription_documents', 'prescription_sessions', 'prescription_validations', 'prescriptions', 'rechnung_zahlungen', 'referral_drafts', 'rooms', 'scraper_data', 'services', 'terapeut_zertifikat', 'therapist_certificates', 'time_offs', 'trip_history', 'trip_plans', 'ueberweisungen', 'vehicles', 'warteliste', 'working_hours', 'zaa_fehler', 'zuzahlung_befreiung', 'zuzahlung_guthaben', 'zuzahlung_korrekturen'];
  t text;
BEGIN
  FOREACH t IN ARRAY nur_lesen_tabellen LOOP
    IF to_regclass(format('public.%I', t)) IS NULL THEN
      CONTINUE;   -- Tabelle gibt es in dieser Umgebung nicht (Box-Paket ohne SaaS-Tabellen)
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS nur_lesen_sperre ON public.%I', t);
    EXECUTE format('CREATE TRIGGER nur_lesen_sperre BEFORE INSERT OR UPDATE OR DELETE ON public.%I '
                   'FOR EACH STATEMENT EXECUTE FUNCTION public.nur_lesen_sperre()', t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS nur_lesen_gekuendigt_insert ON storage.objects;
DROP POLICY IF EXISTS nur_lesen_gekuendigt_update ON storage.objects;
DROP POLICY IF EXISTS nur_lesen_gekuendigt_delete ON storage.objects;
CREATE POLICY nur_lesen_gekuendigt_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.mandant_schreibbar()));
CREATE POLICY nur_lesen_gekuendigt_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING ((SELECT public.mandant_schreibbar())) WITH CHECK ((SELECT public.mandant_schreibbar()));
CREATE POLICY nur_lesen_gekuendigt_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING ((SELECT public.mandant_schreibbar()));

CREATE OR REPLACE FUNCTION public.services_oeffentlich_buchbar(p_konto uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.profiles o ON o.id = COALESCE(p.owner_id, p.id)
    WHERE p.id = p_konto
      AND o.accepts_bookings IS TRUE
      AND (NOT EXISTS (SELECT 1 FROM public.praxura_betrieb WHERE betrieb = 'saas')
           OR o.plan_status IS NULL
           OR o.plan_status NOT IN ('canceled', 'expired', 'deleted'))
  );
$function$
;
COMMENT ON FUNCTION public.services_oeffentlich_buchbar(uuid) IS 'S-78 (0159), 0170: true, wenn die Praxis des Kontos (Inhaber:in über COALESCE(owner_id,id)) Online-Termine annimmt und nicht gekündigt ist. Nur Boolean. Genutzt von der Policy services_oeffentlich_lesen, /api/services/public und /api/team/public.';
