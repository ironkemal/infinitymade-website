-- 0155_standort_saas_nur_clients.sql
-- SaaS: angewandt 07.12.2026 (Management-API, Melih-GO)
--
-- Zweck: Korrektur zu 0154 (businesses_standort_saas). Die Sperre gilt nur fuer Client-Rollen
-- (authenticated/anon, also direkte PostgREST-Zugriffe der Praxis). Serverseitige Wege mit
-- service_role (Erstanlage im Onboarding, Cockpit, ops_standort_anlegen aus 0153_standort_ops_freigabe)
-- bleiben frei: dort entscheidet das Backend bzw. die Betreiber-Freigabe, nicht der Plan.
-- Gleiches Muster wie businesses_ops_schutz (0153_standort_ops_freigabe).
--
-- Nur Funktionskoerper ersetzt; Trigger, Marker und Rechte unveraendert.

CREATE OR REPLACE FUNCTION public.businesses_standort_saas()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  n integer;
  p text;
  s text;
  frei boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.praxura_betrieb WHERE betrieb = 'saas') THEN
    RETURN NEW;   -- kein SaaS-Marker (Box): keine Grenze
  END IF;

  IF current_setting('role') NOT IN ('authenticated', 'anon')
     AND session_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;   -- serverseitiger Weg (service_role/Betreiber-Freigabe): nicht der Plan entscheidet
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('standorte_' || NEW.owner_id::text));

  SELECT count(*) INTO n FROM public.businesses WHERE owner_id = NEW.owner_id;
  IF n < 1 THEN
    RETURN NEW;   -- erster Standort ist immer frei
  END IF;

  SELECT u.mehrere_standorte INTO frei FROM public.praxis_ueberschreibung u WHERE u.owner_id = NEW.owner_id;
  IF frei IS TRUE THEN
    RETURN NEW;
  END IF;

  SELECT pr.plan, pr.plan_status INTO p, s FROM public.profiles pr WHERE pr.id = NEW.owner_id;
  IF p = 'enterprise' AND s IN ('trial', 'active', 'past_due') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'STANDORT_PLAN' USING ERRCODE = 'P0001';
END;
$function$
;

REVOKE ALL ON FUNCTION public.businesses_standort_saas() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.businesses_standort_saas() FROM anon;
REVOKE ALL ON FUNCTION public.businesses_standort_saas() FROM authenticated;
