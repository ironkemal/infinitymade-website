-- 0198_termin_behandler_mandant.sql — Der Behandler eines Termins gehört zur Praxis des Termins
-- SaaS: angewandt 30.12.2026 (Ledger 20261230183116)
-- Test: db/tests/0198_termin_behandler_mandant.test.sql
-- Ergänzt 0171: Dort ist owner_id geschützt, hier die Zuordnung von user_id zu owner_id.
-- Unveränderte Altzeilen werden nicht geprüft. Ein Termin ohne owner_id kann nicht mehr neu entstehen.
-- ZAEHLER: +1 Funktion, +1 Trigger

CREATE FUNCTION public.booking_behandler_mandant()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id
     AND NEW.owner_id IS NOT DISTINCT FROM OLD.owner_id THEN
    RETURN NEW;
  END IF;
  -- BEFORE-Trigger laufen vor der RLS-Prüfung: Ein Client mit fremder owner_id bekommt deshalb schon hier
  -- denselben Fehler, bevor irgendetwas über die andere Praxis nachgeschlagen wird.
  IF COALESCE(auth.role(), '') IN ('anon', 'authenticated')
     AND public.auth_tenant_id() IS DISTINCT FROM NEW.owner_id THEN
    RAISE EXCEPTION 'BEHANDLER_FREMDE_PRAXIS' USING ERRCODE = '42501';
  END IF;
  -- Ein Text für „fremd“ und „unbekannt“: Die Meldung darf nichts über andere Praxen verraten.
  IF NOT EXISTS (SELECT 1 FROM public.profiles p
                  WHERE p.id = NEW.user_id AND COALESCE(p.owner_id, p.id) = NEW.owner_id) THEN
    RAISE EXCEPTION 'BEHANDLER_FREMDE_PRAXIS' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.booking_behandler_mandant() FROM PUBLIC, anon, authenticated;

-- Der Name entscheidet die Reihenfolge: muss vor bookings_traeger_behandler laufen, sonst
-- verrät dessen Meldung, ob ein fremdes Konto einen Kalender führt.
CREATE TRIGGER bookings_behandler_mandant BEFORE INSERT OR UPDATE OF user_id, owner_id ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.booking_behandler_mandant();

-- Bestand nur zählen: Ein Abbruch würde eine Box anhalten. Zeitänderungen an solchen Zeilen bleiben möglich.
DO $bestand$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM public.bookings b
   WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = b.user_id AND COALESCE(p.owner_id, p.id) = b.owner_id);
  IF n > 0 THEN RAISE WARNING '0198: % Termin(e) mit unpassender Zuordnung im Bestand', n; END IF;
END
$bestand$;
