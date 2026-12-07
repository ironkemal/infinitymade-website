-- 0154_standort_grenze_saas.sql
-- SaaS: angewandt 07.12.2026 (Management-API, Melih-GO; im Supabase-Ledger als 0153_standort_grenze_saas, Version 20261207195817, wegen Nummernkollision mit 0153_standort_ops_freigabe danach auf 0154 umbenannt)
--
-- Zweck: Die Standort-Grenze des Pakets im SaaS auch serverseitig durchsetzen (Plan
-- "Betreiber-Verwaltung", Schritt 4). Bisher sperrt nur die Oberflaeche (isEnterprise); wer
-- businesses direkt per PostgREST beschreibt, konnte ohne Paket weitere Standorte anlegen.
--
--   * praxura_betrieb: Markertabelle. Eine Zeile 'saas' wird EINMAL von Hand nur im SaaS gesetzt
--     (nicht per Migration). Die Box hat die Zeile nie und wird deshalb nie gesperrt
--     (G7: gleicher Code in beiden Umgebungen; ohne Marker ist die Funktion ein No-op).
--     Nur service_role, RLS an, keine Policy.
--   * businesses_standort_saas(): Trigger BEFORE INSERT auf businesses. Der erste Standort ist
--     immer frei. Ab dem zweiten: Plan enterprise mit Status trial/active/past_due ODER
--     praxis_ueberschreibung.mehrere_standorte = true, sonst STANDORT_PLAN.
--     Gleiche Regel wie api-backend/lib/entitlements.js. Bestehende Standorte bleiben
--     unberuehrt; Lesen und Export werden nie gesperrt.
--
-- Nur hinzufuegen: nichts umbenannt oder geloescht (:beta/:stable laufen parallel).

CREATE TABLE IF NOT EXISTS public.praxura_betrieb (
  betrieb text PRIMARY KEY CHECK (betrieb = 'saas'),
  gesetzt_am timestamp with time zone NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.praxura_betrieb IS '0154: Marker "dies ist das SaaS". Zeile wird einmal von Hand nur im SaaS gesetzt; in der Box leer. Schaltet businesses_standort_saas() scharf. Nie in ein Box-Paket oder einen Umzug kopieren.';

ALTER TABLE public.praxura_betrieb ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.praxura_betrieb FROM PUBLIC;
REVOKE ALL ON TABLE public.praxura_betrieb FROM anon;
REVOKE ALL ON TABLE public.praxura_betrieb FROM authenticated;
GRANT ALL ON TABLE public.praxura_betrieb TO service_role;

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

DROP TRIGGER IF EXISTS businesses_standort_saas ON public.businesses;
CREATE TRIGGER businesses_standort_saas
  BEFORE INSERT ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.businesses_standort_saas();
