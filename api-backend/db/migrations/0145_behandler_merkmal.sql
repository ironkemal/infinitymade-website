-- 0145_behandler_merkmal.sql
-- SaaS: angewandt 06.12.2026 (Management-API, Melih-GO)
--
-- Zweck: Behandler-Merkmal pro Konto (O-33, Konsey 05.12.2026, LIZENZ-VERTRAG.md §6).
--   Gezählt wird später (Schritt 3) nur, wer Patient:innen behandelt: ist_behandler = true,
--   Inhaber:in eingeschlossen. Empfang/Verwaltung = false, immer kostenlos.
--
-- Diese Migration ist rein additiv und ändert KEIN bestehendes Limit:
--   * Spalte ist_behandler (Vorgabe true -> bestehende Konten verlieren nichts)
--   * Spalte ist_behandler_geaendert_am (Cooldown-Anker)
--   * profiles_privilegierte_spalten_schuetzen(): beide Spalten nur serverseitig änderbar
--     (sonst setzt sich ein Inhaber über das eigene Profil selbst auf false)
--   * RPC behandler_merkmal_setzen(): einzige Schreibstelle, nur service_role
--
-- Gilt im SaaS UND in der Box (G7, onprem 06.12.2026): gemeinsame Routen lesen die Spalte.
-- Das Lizenzlimit selbst (box_lizenz_status, Trigger) folgt separat; ohne Lizenzzeile ändert
-- sich im SaaS nichts. p_limit kommt vom Backend (entitlements), nie vom Client.
--
-- Nur hinzufügen: ist_behandler wird nie umbenannt oder gelöscht (:beta/:stable laufen parallel).

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS ist_behandler boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS ist_behandler_geaendert_am timestamptz;

COMMENT ON COLUMN public.profiles.ist_behandler IS
  'Zählt als Behandler:in für das Lizenzlimit (O-33). false = Empfang/Verwaltung. Änderung nur über behandler_merkmal_setzen().';
COMMENT ON COLUMN public.profiles.ist_behandler_geaendert_am IS
  'Zeitpunkt der letzten Änderung von ist_behandler (Cooldown-Anker, 30 Tage).';

-- Sperrtrigger: Text aus db/SCHEMA-RLS.sql (Stand 0091), ergänzt um die beiden neuen Spalten.
-- Fremdes Profil: Positivliste (to_jsonb-Vergleich) sperrt neue Spalten bereits automatisch.
CREATE OR REPLACE FUNCTION public.profiles_privilegierte_spalten_schuetzen()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'Profile werden nur serverseitig angelegt.'
      USING ERRCODE = '42501';
  END IF;

  -- Fremdes Profil (Inhaber -> Mitarbeiter, Policy profiles_update_team): Positivliste.
  -- updated_at setzt der spaeter laufende Trigger profiles_updated_at, gehoert nicht zum Inhalt.
  IF auth.uid() IS DISTINCT FROM NEW.id THEN
    IF (to_jsonb(NEW) - 'anrede' - 'avatar_url' - 'updated_at')
       IS DISTINCT FROM (to_jsonb(OLD) - 'anrede' - 'avatar_url' - 'updated_at') THEN
      RAISE EXCEPTION 'Bei Mitarbeitern kann der Inhaber nur Anrede und Profilbild aendern.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.owner_id                     IS DISTINCT FROM OLD.owner_id
  OR NEW.role                         IS DISTINCT FROM OLD.role
  OR NEW.plan                         IS DISTINCT FROM OLD.plan
  OR NEW.plan_status                  IS DISTINCT FROM OLD.plan_status
  OR NEW.trial_ends_at                IS DISTINCT FROM OLD.trial_ends_at
  OR NEW.current_period_end           IS DISTINCT FROM OLD.current_period_end
  OR NEW.stripe_customer_id           IS DISTINCT FROM OLD.stripe_customer_id
  OR NEW.stripe_subscription_id       IS DISTINCT FROM OLD.stripe_subscription_id
  OR NEW.stripe_price_id              IS DISTINCT FROM OLD.stripe_price_id
  OR NEW.is_active                    IS DISTINCT FROM OLD.is_active
  OR NEW.activated_at                 IS DISTINCT FROM OLD.activated_at
  OR NEW.deletion_scheduled_at        IS DISTINCT FROM OLD.deletion_scheduled_at
  OR NEW.dta_pro_subscription_item_id IS DISTINCT FROM OLD.dta_pro_subscription_item_id
  OR NEW.ist_behandler                IS DISTINCT FROM OLD.ist_behandler
  OR NEW.ist_behandler_geaendert_am   IS DISTINCT FROM OLD.ist_behandler_geaendert_am
  THEN
    RAISE EXCEPTION 'Diese Profilfelder können nur serverseitig geändert werden.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.company_code IS DISTINCT FROM OLD.company_code THEN
    IF OLD.company_code IS NOT NULL
       OR NEW.company_code IS NULL
       OR NEW.company_code <> upper(NEW.company_code) THEN
      RAISE EXCEPTION 'Der Praxiscode kann nur einmal und nur in Großbuchstaben gesetzt werden.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$
;

-- Einzige Schreibstelle für ist_behandler. Mandant kommt als ARGUMENT (nur service_role).
--   p_owner       Inhaber:in der Praxis
--   p_konto       Konto, dessen Merkmal gesetzt wird (Inhaber:in selbst oder eigene Mitarbeiter:in)
--   p_wert        neuer Wert
--   p_limit       max. Behandler:innen laut entitlements() (NULL = keine Grenze)
-- Fehler (ERRCODE P0001): KONTO_NICHT_ZUORDENBAR · OWNER_IMMER_BEHANDLER · PLAN_LIMIT ·
--   BEHANDLER_COOLDOWN (true -> false nur, wenn 30 Tage keine Behandlungsaktivität
--   oder Austritt eingetragen ist).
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
