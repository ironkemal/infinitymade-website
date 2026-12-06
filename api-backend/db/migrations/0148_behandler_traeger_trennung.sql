-- 0148_behandler_traeger_trennung.sql
-- SaaS: angewandt 06.12.2026 (Management-API, Melih-GO)
--
-- Zweck: Rechte-Trennung Empfang/Behandler:in (O-33, Konsey 05.12.2026, LIZENZ-VERTRAG.md §6),
-- Schritt 3b. Ohne sie koennte ein Behandler als "Empfang" (ist_behandler = false, kostenlos)
-- weiter Termine fuehren und die Lizenz umgehen.
--
--   * bookings_traeger_behandler(): Trigger auf bookings. Ein Konto mit ist_behandler = false
--     darf nicht NEU als Terminträger (user_id) eingetragen werden. Geprueft wird nur bei INSERT
--     oder wenn user_id sich aendert -> Status, No-Show, Fahrt, Storno alter Termine einer auf
--     "Empfang" umgestellten Person bleiben moeglich (Beratung physio/podoloji 06.12.2026).
--   * behandler_merkmal_setzen(): Wechsel Behandler -> Empfang wird zusaetzlich abgelehnt,
--     solange noch kuenftige bestaetigte/offene Termine auf dem Konto liegen
--     (BEHANDLER_TERMINE_OFFEN). Sonst Rest wie 0145.
--
-- podologie_behandlungen.employee_id und physio_befunde.therapeut_id folgen erst, wenn die
-- Masken eine Auswahl "Behandelt von" haben (sonst scheitert die Nacherfassung durch den Empfang).
--
-- Bestehende Konten haben ist_behandler = true (0145): im SaaS aendert die Migration kein Verhalten.
-- Nur hinzufuegen/ersetzen: nichts umbenannt oder geloescht (:beta/:stable laufen parallel).

CREATE OR REPLACE FUNCTION public.bookings_traeger_behandler()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id THEN
    RETURN NEW;
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.user_id AND ist_behandler IS FALSE) THEN
    RAISE EXCEPTION 'TRAEGER_KEIN_BEHANDLER' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$function$
;

REVOKE ALL ON FUNCTION public.bookings_traeger_behandler() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bookings_traeger_behandler() FROM anon;
REVOKE ALL ON FUNCTION public.bookings_traeger_behandler() FROM authenticated;

DROP TRIGGER IF EXISTS bookings_traeger_behandler ON public.bookings;
CREATE TRIGGER bookings_traeger_behandler
  BEFORE INSERT OR UPDATE OF user_id ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.bookings_traeger_behandler();

CREATE OR REPLACE FUNCTION public.behandler_merkmal_setzen(
  p_owner uuid,
  p_konto uuid,
  p_wert boolean,
  p_limit integer
)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  aktuell boolean;
  n integer;
  aktiv_30 boolean;
  ausgetreten boolean;
BEGIN
  IF p_wert IS NULL THEN
    RAISE EXCEPTION 'KONTO_NICHT_ZUORDENBAR' USING ERRCODE = 'P0001';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('mitarbeiter_' || p_owner::text));

  SELECT ist_behandler INTO aktuell
    FROM public.profiles
   WHERE id = p_konto
     AND (id = p_owner OR owner_id = p_owner)
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'KONTO_NICHT_ZUORDENBAR' USING ERRCODE = 'P0001';
  END IF;

  IF p_konto = p_owner AND p_wert IS FALSE THEN
    RAISE EXCEPTION 'OWNER_IMMER_BEHANDLER' USING ERRCODE = 'P0001';
  END IF;

  IF aktuell IS NOT DISTINCT FROM p_wert THEN
    RETURN;
  END IF;

  IF p_wert THEN
    -- Neue:r Behandler:in: zählt gegen die Grenze (Inhaber:in eingeschlossen, is_active darf NULL sein).
    SELECT count(*) INTO n
      FROM public.profiles
     WHERE (id = p_owner OR owner_id = p_owner)
       AND ist_behandler
       AND is_active IS NOT FALSE
       AND id <> p_konto;

    IF p_limit IS NOT NULL AND n >= p_limit THEN
      RAISE EXCEPTION 'PLAN_LIMIT' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    -- Behandler -> Empfang: nur ohne Behandlungsaktivität in den letzten 30 Tagen
    -- (verhindert Rollen-Pingpong vor der Lizenzprüfung) oder nach eingetragenem Austritt.
    SELECT EXISTS (
             SELECT 1 FROM public.mitarbeiter_anstellung
              WHERE employee_id = p_konto AND austritt_am IS NOT NULL AND austritt_am <= CURRENT_DATE)
      INTO ausgetreten;

    IF NOT ausgetreten THEN
      SELECT EXISTS (SELECT 1 FROM public.bookings
                      WHERE user_id = p_konto
                        AND start_time >= now() - interval '30 days' AND start_time <= now())
          OR EXISTS (SELECT 1 FROM public.podologie_behandlungen
                      WHERE employee_id = p_konto
                        AND behandlungsdatum >= CURRENT_DATE - 30)
          OR EXISTS (SELECT 1 FROM public.physio_befunde
                      WHERE therapeut_id = p_konto
                        AND befund_datum >= CURRENT_DATE - 30)
        INTO aktiv_30;

      IF aktiv_30 THEN
        RAISE EXCEPTION 'BEHANDLER_COOLDOWN' USING ERRCODE = 'P0001';
      END IF;
    END IF;

    -- Kuenftige Termine auf dem Konto: erst umhaengen (Empfang ist kein Terminträger, 0148).
    IF EXISTS (SELECT 1 FROM public.bookings
                WHERE user_id = p_konto
                  AND start_time > now()
                  AND status IN ('confirmed', 'pending')) THEN
      RAISE EXCEPTION 'BEHANDLER_TERMINE_OFFEN' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  UPDATE public.profiles
     SET ist_behandler = p_wert,
         ist_behandler_geaendert_am = now()
   WHERE id = p_konto;

  INSERT INTO public.data_access_log (user_id, owner_id, method, path, resource, resource_id, action, metadata)
  VALUES (p_owner, p_owner, 'RPC', 'behandler_merkmal_setzen', 'profiles', p_konto::text,
          CASE WHEN p_wert THEN 'behandler_ja' ELSE 'behandler_nein' END,
          jsonb_build_object('vorher', aktuell, 'nachher', p_wert));
END;
$function$
;

REVOKE ALL ON FUNCTION public.behandler_merkmal_setzen(uuid, uuid, boolean, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.behandler_merkmal_setzen(uuid, uuid, boolean, integer) FROM anon;
REVOKE ALL ON FUNCTION public.behandler_merkmal_setzen(uuid, uuid, boolean, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.behandler_merkmal_setzen(uuid, uuid, boolean, integer) TO service_role;
