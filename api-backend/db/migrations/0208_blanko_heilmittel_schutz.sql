-- 0208_blanko_heilmittel_schutz.sql. Braucht 0202 (Spalte leistungen).
-- SaaS: angewandt 29.12.2026 (Ledger 20261229201659)
-- leistungen verweist per heilmittel_index auf heilmittel_items: Umsortieren nach der Behandlung ergäbe eine falsche Position.
-- ZAEHLER: +1 Funktion, +1 Trigger

DO $voraussetzung$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
     WHERE attrelid = 'public.prescription_sessions'::regclass
       AND attname = 'leistungen' AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'Voraussetzung fehlt: zuerst die Migration logo_ergo_tabellen anwenden (prescription_sessions.leistungen).';
  END IF;
END
$voraussetzung$;
CREATE OR REPLACE FUNCTION public.prescriptions_heilmittel_in_verwendung()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF EXISTS (SELECT FROM public.prescription_sessions s CROSS JOIN LATERAL jsonb_array_elements(s.leistungen) l
     WHERE s.prescription_id = OLD.id AND s.leistungen IS NOT NULL
       AND NEW.heilmittel_items -> (l->>'heilmittel_index')::integer ->> 'code'
           IS DISTINCT FROM OLD.heilmittel_items -> (l->>'heilmittel_index')::integer ->> 'code') THEN
    RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'HEILMITTEL_IN_VERWENDUNG';
  END IF;
  RETURN NEW;
END;
$function$;
ALTER FUNCTION public.prescriptions_heilmittel_in_verwendung() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.prescriptions_heilmittel_in_verwendung() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS prescriptions_heilmittel_in_verwendung_trg ON public.prescriptions;
CREATE TRIGGER prescriptions_heilmittel_in_verwendung_trg BEFORE UPDATE OF heilmittel_items ON public.prescriptions
  FOR EACH ROW WHEN (NEW.heilmittel_items IS DISTINCT FROM OLD.heilmittel_items)
  EXECUTE FUNCTION public.prescriptions_heilmittel_in_verwendung();
