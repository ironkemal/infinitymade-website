-- 0176_vertretung_azubi.sql
-- SaaS: angewandt 10.12.2026 (Management-API, Melih-GO; Ledger 20261209233404)
--
-- Zweck (O-33 Punkt 4, Entscheidung Kemal 07.12.2026, onprem O-280, Plan onprem/PLAN-VERTRETUNG-AZUBI.md):
--   * Vertretung: die Praxis schaltet selbst +1 Platz für 14 Tage frei, höchstens 2-mal je Kalenderjahr. Nur Box.
--   * Azubi/Praktikant:in: Konto zählt höchstens 90 Tage nicht, nur eines gleichzeitig, danach normal.
--
-- Die Box-Uhr kann verstellt werden: alle Fristen rechnen mit lizenz_jetzt() = GREATEST(now(), uhr_stand);
-- uhr_stand schreibt die Box stündlich aus ihrem Hochwasserstand (merkez-istemci/lizenz.js).
-- Gesperrt wird nur Hinzufügen. Bestehende Konten, Termine, Lesen und Export bleiben.
-- SaaS ohne box_lizenz_status-Zeile: kein Verhalten ändert sich. Nur hinzufügen/ersetzen (:beta/:stable).

ALTER TABLE public.box_lizenz_status
  ADD COLUMN IF NOT EXISTS uhr_stand         timestamptz,
  ADD COLUMN IF NOT EXISTS vertretung_bis    timestamptz,
  ADD COLUMN IF NOT EXISTS vertretung_jahr   integer,
  ADD COLUMN IF NOT EXISTS vertretung_anzahl integer NOT NULL DEFAULT 0;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS azubi           boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS azubi_bis       timestamptz,
  ADD COLUMN IF NOT EXISTS vertretung_seit timestamptz;

COMMENT ON COLUMN public.profiles.azubi IS 'Azubi/Praktikant:in: zählt bis azubi_bis nicht. Änderung nur über azubi_setzen().';
COMMENT ON COLUMN public.profiles.azubi_bis IS 'Ende der 90-Tage-Frist. Wird einmal gesetzt und nie verlängert.';
COMMENT ON COLUMN public.profiles.vertretung_seit IS 'Konto wurde nur durch den Vertretungsplatz zählend (setzt der Grenz-Trigger).';

CREATE OR REPLACE FUNCTION public.lizenz_jetzt()
 RETURNS timestamptz
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT GREATEST(now(), (SELECT uhr_stand FROM public.box_lizenz_status));
$function$
;

-- EINE Zählregel für Trigger, RPC und Backend (lib/praxis-nutzung.js).
CREATE OR REPLACE FUNCTION public.behandler_zahl(p_owner uuid, p_ohne uuid DEFAULT NULL)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT count(*)::int
    FROM public.profiles
   WHERE (id = p_owner OR owner_id = p_owner)
     AND ist_behandler
     AND is_active IS NOT FALSE
     AND NOT COALESCE(azubi AND azubi_bis > public.lizenz_jetzt(), false)
     AND id IS DISTINCT FROM p_ohne;
$function$
;

REVOKE ALL ON FUNCTION public.lizenz_jetzt() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.behandler_zahl(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lizenz_jetzt() TO service_role;
GRANT EXECUTE ON FUNCTION public.behandler_zahl(uuid, uuid) TO service_role;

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
  OR NEW.azubi                        IS DISTINCT FROM OLD.azubi
  OR NEW.azubi_bis                    IS DISTINCT FROM OLD.azubi_bis
  OR NEW.vertretung_seit              IS DISTINCT FROM OLD.vertretung_seit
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
  konto_aktiv boolean;
  n integer;
  aktiv_30 boolean;
  ausgetreten boolean;
BEGIN
  IF p_wert IS NULL THEN
    RAISE EXCEPTION 'KONTO_NICHT_ZUORDENBAR' USING ERRCODE = 'P0001';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('mitarbeiter_' || p_owner::text));

  SELECT ist_behandler, is_active IS NOT FALSE INTO aktuell, konto_aktiv
    FROM public.profiles
   WHERE id = p_konto
     AND (id = p_owner OR owner_id = p_owner)
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'KONTO_NICHT_ZUORDENBAR' USING ERRCODE = 'P0001';
  END IF;

  -- 0175: Inhaber:in darf wie alle auf "keine Behandlung" wechseln (Regeln unten gelten auch fuer sie).

  IF aktuell IS NOT DISTINCT FROM p_wert THEN
    RETURN;
  END IF;

  IF p_wert THEN
    -- Neue:r Behandler:in: zählt gegen die Grenze (Inhaber:in eingeschlossen; Azubis in der Frist nicht, 0176).
    n := public.behandler_zahl(p_owner, p_konto);

    -- p_limit enthält einen laufenden Vertretungsplatz bereits (Backend, routes/mitarbeiter-zugang.js).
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

    -- 0175: Mindestens eine aktive Behandler:in muss bleiben (Solo-Praxis, Online-Buchung, Doku).
    IF konto_aktiv AND NOT EXISTS (
         SELECT 1 FROM public.profiles
          WHERE (id = p_owner OR owner_id = p_owner)
            AND ist_behandler
            AND is_active IS NOT FALSE
            AND id <> p_konto) THEN
      RAISE EXCEPTION 'LETZTE_BEHANDLER' USING ERRCODE = 'P0001';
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

CREATE OR REPLACE FUNCTION public.profiles_behandler_grenze()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  l public.box_lizenz_status%ROWTYPE;
  hat_zeile boolean;
  eff uuid := COALESCE(NEW.owner_id, NEW.id);
  jetzt timestamptz := public.lizenz_jetzt();
  schon_aktiv boolean;
  n integer;
BEGIN
  IF NOT (NEW.ist_behandler AND NEW.is_active IS NOT FALSE) THEN
    RETURN NEW;
  END IF;

  SELECT * INTO l FROM public.box_lizenz_status;
  hat_zeile := FOUND;
  schon_aktiv := TG_OP = 'UPDATE' AND OLD.ist_behandler AND OLD.is_active IS NOT FALSE
                 AND OLD.owner_id IS NOT DISTINCT FROM NEW.owner_id;

  -- Azubi in der Frist: zählt nicht, aber nur eines gleichzeitig und nie an einer gesperrten Lizenz vorbei.
  IF COALESCE(NEW.azubi AND NEW.azubi_bis > jetzt, false) THEN
    IF schon_aktiv AND OLD.azubi THEN
      RETURN NEW;   -- bleibt Azubi (z. B. Frist nach zurückgespieltem Dump wiederhergestellt)
    END IF;
    IF hat_zeile AND l.modus IN ('ohne_neue', 'nur_lesen') THEN
      RAISE EXCEPTION 'LIZENZ_GESPERRT' USING ERRCODE = 'P0001';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('mitarbeiter_' || eff::text));
    IF EXISTS (SELECT 1 FROM public.profiles
                WHERE (id = eff OR owner_id = eff) AND id <> NEW.id
                  AND ist_behandler AND is_active IS NOT FALSE
                  AND azubi AND azubi_bis > jetzt) THEN
      RAISE EXCEPTION 'AZUBI_BELEGT' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  -- Schon vorher zählend: nichts Neues. Nur ein früherer Azubi (frisch zählend) läuft weiter unten durch die Grenze.
  IF schon_aktiv AND NOT COALESCE(OLD.azubi AND OLD.azubi_bis > jetzt, false) THEN
    RETURN NEW;
  END IF;
  -- Frist eines laufenden Azubis nach zurückgespieltem Dump vorgezogen: das Konto bleibt, kein neuer Platz.
  IF schon_aktiv AND NEW.azubi AND OLD.azubi AND NEW.azubi_bis < OLD.azubi_bis THEN
    RETURN NEW;
  END IF;

  IF NOT hat_zeile THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('mitarbeiter_' || eff::text));

  IF l.modus IN ('ohne_neue', 'nur_lesen') THEN
    RAISE EXCEPTION 'LIZENZ_GESPERRT' USING ERRCODE = 'P0001';
  END IF;

  n := public.behandler_zahl(eff, NEW.id);

  IF n >= l.max_behandler + COALESCE((l.vertretung_bis > jetzt)::int, 0) THEN
    RAISE EXCEPTION 'PLAN_LIMIT' USING ERRCODE = 'P0001';
  END IF;

  NEW.vertretung_seit := CASE WHEN n >= l.max_behandler THEN jetzt END;
  RETURN NEW;
END;
$function$
;

REVOKE ALL ON FUNCTION public.profiles_behandler_grenze() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS profiles_behandler_grenze ON public.profiles;
CREATE TRIGGER profiles_behandler_grenze
  BEFORE INSERT OR UPDATE OF ist_behandler, is_active, owner_id, azubi, azubi_bis ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_behandler_grenze();

CREATE OR REPLACE FUNCTION public.bookings_traeger_behandler()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  p public.profiles%ROWTYPE;
  l public.box_lizenz_status%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id THEN
    RETURN NEW;
  END IF;

  SELECT * INTO p FROM public.profiles WHERE id = NEW.user_id;

  IF p.ist_behandler IS FALSE THEN
    RAISE EXCEPTION 'TRAEGER_KEIN_BEHANDLER' USING ERRCODE = 'P0001';
  END IF;

  -- Vertretungskonto oder abgelaufener Azubi, Praxis über der Grenze: keine NEUEN Termine auf diesem Konto.
  IF p.vertretung_seit IS NOT NULL OR (p.azubi AND p.azubi_bis <= public.lizenz_jetzt()) THEN
    SELECT * INTO l FROM public.box_lizenz_status;
    IF FOUND
       AND public.behandler_zahl(COALESCE(p.owner_id, p.id))
           > l.max_behandler + COALESCE((l.vertretung_bis > public.lizenz_jetzt())::int, 0) THEN
      RAISE EXCEPTION 'VERTRETUNG_ABGELAUFEN: Die Vertretungs- bzw. Azubi-Zeit ist abgelaufen. Für dieses Konto sind keine neuen Termine möglich, bis ein Platz im Paket frei ist.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$
;

REVOKE ALL ON FUNCTION public.bookings_traeger_behandler() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.azubi_setzen(p_owner uuid, p_konto uuid, p_wert boolean)
 RETURNS timestamptz
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  k public.profiles%ROWTYPE;
  jetzt timestamptz := public.lizenz_jetzt();
  bis timestamptz;
BEGIN
  IF p_wert IS NULL OR p_konto = p_owner THEN
    RAISE EXCEPTION 'KONTO_NICHT_ZUORDENBAR' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.box_lizenz_status) THEN
    RAISE EXCEPTION 'AZUBI_NICHT_MOEGLICH' USING ERRCODE = 'P0001';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('mitarbeiter_' || p_owner::text));

  SELECT * INTO k FROM public.profiles WHERE id = p_konto AND owner_id = p_owner FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'KONTO_NICHT_ZUORDENBAR' USING ERRCODE = 'P0001';
  END IF;

  IF p_wert THEN
    bis := COALESCE(k.azubi_bis, jetzt + interval '90 days');   -- nie verlängern
    IF bis <= jetzt THEN
      RAISE EXCEPTION 'AZUBI_ABGELAUFEN' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.profiles
       SET azubi = true,
           azubi_bis = bis,
           ist_behandler = true,
           ist_behandler_geaendert_am = CASE WHEN k.ist_behandler THEN k.ist_behandler_geaendert_am ELSE now() END,
           vertretung_seit = NULL
     WHERE id = p_konto;
  ELSE
    bis := k.azubi_bis;
    -- Abgelaufen: Merkmal bleibt als Markierung (Terminsperre über der Grenze), sonst wäre es ein Dauerplatz.
    IF k.azubi AND k.azubi_bis <= jetzt THEN
      RAISE EXCEPTION 'AZUBI_ABGELAUFEN' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.profiles SET azubi = false WHERE id = p_konto;  -- zählt ab jetzt: Grenz-Trigger prüft
  END IF;

  INSERT INTO public.data_access_log (user_id, owner_id, method, path, resource, resource_id, action, metadata)
  VALUES (p_owner, p_owner, 'RPC', 'azubi_setzen', 'profiles', p_konto::text,
          CASE WHEN p_wert THEN 'azubi_ja' ELSE 'azubi_nein' END, jsonb_build_object('bis', bis));
  RETURN bis;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.vertretung_aktivieren(p_owner uuid)
 RETURNS timestamptz
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  l public.box_lizenz_status%ROWTYPE;
  jetzt timestamptz := public.lizenz_jetzt();
  jahr integer;
  anzahl integer;
BEGIN
  SELECT * INTO l FROM public.box_lizenz_status FOR UPDATE;
  IF NOT FOUND OR l.paket = 'vorlaeufig' OR l.modus NOT IN ('voll', 'toleranz') THEN
    RAISE EXCEPTION 'VERTRETUNG_NICHT_MOEGLICH' USING ERRCODE = 'P0001';
  END IF;
  IF l.vertretung_bis > jetzt THEN
    RAISE EXCEPTION 'VERTRETUNG_LAEUFT' USING ERRCODE = 'P0001';
  END IF;

  jahr := extract(year FROM jetzt AT TIME ZONE 'Europe/Berlin')::int;
  anzahl := CASE WHEN l.vertretung_jahr = jahr THEN l.vertretung_anzahl ELSE 0 END;
  IF anzahl >= 2 THEN
    RAISE EXCEPTION 'VERTRETUNG_VERBRAUCHT' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.box_lizenz_status
     SET vertretung_bis = jetzt + interval '14 days', vertretung_jahr = jahr, vertretung_anzahl = anzahl + 1;

  INSERT INTO public.data_access_log (user_id, owner_id, method, path, resource, resource_id, action, metadata)
  VALUES (p_owner, p_owner, 'RPC', 'vertretung_aktivieren', 'box_lizenz_status', 'box',
          'vertretung_an', jsonb_build_object('jahr', jahr, 'nummer', anzahl + 1));
  RETURN jetzt + interval '14 days';
END;
$function$
;

REVOKE ALL ON FUNCTION public.azubi_setzen(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.vertretung_aktivieren(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.azubi_setzen(uuid, uuid, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.vertretung_aktivieren(uuid) TO service_role;
