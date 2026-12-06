-- 0149_standort_grenze.sql
-- SaaS: angewandt 06.12.2026 (Management-API, Melih-GO)
--
-- Zweck: max_standorte der Box-Lizenz serverseitig durchsetzen (O-33, LIZENZ-VERTRAG.md §6,
-- Schritt 3c). Standorte werden im Client direkt per PostgREST in businesses eingefuegt
-- (dashboard.js, Policy nur auf owner_id) -> ohne DB-Sperre waere das Limit nur UI.
--
--   * businesses_standort_grenze(): Trigger BEFORE INSERT auf businesses. Ohne Zeile in
--     box_lizenz_status (SaaS, Box ohne Lizenz) No-op. Mit Lizenz: Modus ohne_neue/nur_lesen
--     sperrt neue Standorte (LIZENZ_GESPERRT), sonst gilt max_standorte (STANDORT_LIMIT).
--     Bestehende Standorte bleiben unberuehrt; Lesen und Export werden nie gesperrt.
--
-- Nur hinzufuegen: nichts umbenannt oder geloescht (:beta/:stable laufen parallel).

CREATE OR REPLACE FUNCTION public.businesses_standort_grenze()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  l public.box_lizenz_status%ROWTYPE;
  n integer;
BEGIN
  SELECT * INTO l FROM public.box_lizenz_status;
  IF NOT FOUND THEN
    RETURN NEW;   -- keine Lizenzzeile: keine Grenze
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('standorte_' || NEW.owner_id::text));

  IF l.modus IN ('ohne_neue', 'nur_lesen') THEN
    RAISE EXCEPTION 'LIZENZ_GESPERRT' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*) INTO n FROM public.businesses WHERE owner_id = NEW.owner_id;
  IF n >= l.max_standorte THEN
    RAISE EXCEPTION 'STANDORT_LIMIT' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$function$
;

REVOKE ALL ON FUNCTION public.businesses_standort_grenze() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.businesses_standort_grenze() FROM anon;
REVOKE ALL ON FUNCTION public.businesses_standort_grenze() FROM authenticated;

DROP TRIGGER IF EXISTS businesses_standort_grenze ON public.businesses;
CREATE TRIGGER businesses_standort_grenze
  BEFORE INSERT ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.businesses_standort_grenze();
