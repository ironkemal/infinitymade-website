-- 0175_behandler_lizenz_luecken.sql
-- SaaS: angewandt 09.12.2026 (Management-API, Melih-GO; Ledger 20261209210254). Verifiziert: 3 Funktionen ersetzt, anon/authenticated ohne EXECUTE, profiles_public mit ist_behandler.
--
-- Zweck: Restluecken der Behandler-Lizenz schliessen (O-33, Kemal-Mail 06.12.2026, Schritt 3e).
-- Vorab geprueft: onprem (O-267 "Oen kontrol Schritt 3e"), guvenlik (K-O33-BOX, G3/G4 OK mit Auflagen).
-- Unabhaengig von 0153 (andere Sitzung, Standort-Freigabe): keine gemeinsame Tabelle/Funktion.
--
-- 1) podologie_behandlungen_behandler() / physio_befunde_behandler() (ersetzt 0150):
--    * NEU: Ein Empfangskonto (Sitzung mit ist_behandler = false) darf eine Behandlung/einen Befund
--      nicht OHNE behandelnde Person anlegen oder die Person auf NULL setzen (BEHANDELT_VON_FEHLT).
--      Gilt auch fuer Altsystem-Nachtraege: herkunft = 'altsystem' setzt der Client selbst und die
--      Zeilen zaehlen in Abrechnung/Sitzungen mit (guvenlik G3) — sonst waere "Altsystem" der Umweg.
--      Behandler:innen-Sitzungen und Backend (auth.uid() IS NULL) duerfen weiter ohne Person
--      nachtragen (Altbestand, ausgeschiedene Kraefte).
--    * NEU: Die eingetragene Person muss zur selben Praxis gehoeren (TRAEGER_FREMD; Mandantengrenze).
--    * search_path = '' (guvenlik, wie 0140); alle Namen voll qualifiziert.
--    * Unveraendert: Pruefung nur bei INSERT oder Aenderung der Spalte; alte Zeilen bleiben aenderbar.
--
-- 2) behandler_merkmal_setzen() (ersetzt 0148): Inhaber:in darf auf "keine Behandlung" wechseln
--    (bisher OWNER_IMMER_BEHANDLER) — Kemals Fairness-Fall "Inhaber:in behandelt nicht".
--    Dieselben Regeln wie fuer alle: 30 Tage ohne Behandlungsaktivitaet, keine kuenftigen Termine.
--    NEU fuer alle: die letzte aktive Behandler:in einer Praxis kann nicht auf "keine Behandlung"
--    wechseln (LETZTE_BEHANDLER) — sonst haette z. B. eine Solo-Praxis keine buchbare Person mehr.
--    Owner-Rechte (role) bleiben unberuehrt; nur ist_behandler aendert sich.
--
-- 3) profiles_public + Spalte ist_behandler (am Ende angehaengt), damit die Online-Buchung
--    Empfangskonten nicht als buchbare Person anbietet (Buchung wuerde an 0148 scheitern).
--    Folgeregel 0072: Spaltenrecht fuer anon in derselben Migration.
--
-- Bestehende Konten haben ist_behandler = true (0145): im SaaS aendert sich fuer sie nichts.
-- Nur ersetzen/anhaengen: nichts umbenannt oder geloescht (:beta/:stable laufen parallel).

-- ───────────────────────── 1) Behandelt von ─────────────────────────

CREATE OR REPLACE FUNCTION public.podologie_behandlungen_behandler()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  sitzung uuid := auth.uid();
BEGIN
  IF NEW.employee_id IS NULL THEN
    IF TG_OP = 'UPDATE' AND OLD.employee_id IS NULL THEN
      RETURN NEW;
    END IF;
    IF sitzung IS NOT NULL
       AND EXISTS (SELECT 1 FROM public.profiles WHERE id = sitzung AND ist_behandler IS FALSE) THEN
      RAISE EXCEPTION 'BEHANDELT_VON_FEHLT' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.employee_id IS NOT DISTINCT FROM OLD.employee_id THEN
    RETURN NEW;
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.employee_id AND ist_behandler IS FALSE) THEN
    RAISE EXCEPTION 'TRAEGER_KEIN_BEHANDLER' USING ERRCODE = 'P0001';
  END IF;

  IF NEW.owner_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.profiles
        WHERE id = NEW.employee_id
          AND (id = NEW.owner_id OR owner_id = NEW.owner_id)) THEN
    RAISE EXCEPTION 'TRAEGER_FREMD' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$function$
;

REVOKE ALL ON FUNCTION public.podologie_behandlungen_behandler() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.podologie_behandlungen_behandler() FROM anon;
REVOKE ALL ON FUNCTION public.podologie_behandlungen_behandler() FROM authenticated;

DROP TRIGGER IF EXISTS podologie_behandlungen_behandler ON public.podologie_behandlungen;
CREATE TRIGGER podologie_behandlungen_behandler
  BEFORE INSERT OR UPDATE OF employee_id ON public.podologie_behandlungen
  FOR EACH ROW EXECUTE FUNCTION public.podologie_behandlungen_behandler();


CREATE OR REPLACE FUNCTION public.physio_befunde_behandler()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  sitzung uuid := auth.uid();
BEGIN
  IF NEW.therapeut_id IS NULL THEN
    IF TG_OP = 'UPDATE' AND OLD.therapeut_id IS NULL THEN
      RETURN NEW;
    END IF;
    IF sitzung IS NOT NULL
       AND EXISTS (SELECT 1 FROM public.profiles WHERE id = sitzung AND ist_behandler IS FALSE) THEN
      RAISE EXCEPTION 'BEHANDELT_VON_FEHLT' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.therapeut_id IS NOT DISTINCT FROM OLD.therapeut_id THEN
    RETURN NEW;
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.therapeut_id AND ist_behandler IS FALSE) THEN
    RAISE EXCEPTION 'TRAEGER_KEIN_BEHANDLER' USING ERRCODE = 'P0001';
  END IF;

  IF NEW.owner_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.profiles
        WHERE id = NEW.therapeut_id
          AND (id = NEW.owner_id OR owner_id = NEW.owner_id)) THEN
    RAISE EXCEPTION 'TRAEGER_FREMD' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$function$
;

REVOKE ALL ON FUNCTION public.physio_befunde_behandler() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.physio_befunde_behandler() FROM anon;
REVOKE ALL ON FUNCTION public.physio_befunde_behandler() FROM authenticated;

DROP TRIGGER IF EXISTS physio_befunde_behandler ON public.physio_befunde;
CREATE TRIGGER physio_befunde_behandler
  BEFORE INSERT OR UPDATE OF therapeut_id ON public.physio_befunde
  FOR EACH ROW EXECUTE FUNCTION public.physio_befunde_behandler();

-- ───────────────────────── 2) Inhaber:in ohne Behandlung ─────────────────────────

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

-- ───────────────────────── 3) Online-Buchung ohne Empfangskonten ─────────────────────────

CREATE OR REPLACE VIEW public.profiles_public WITH (security_invoker = true) AS
SELECT id,
    business_name,
    owner_first_name,
    owner_last_name,
    accepts_bookings,
    role,
    owner_id,
    booking_slug,
    avatar_url,
    anrede,
    ist_behandler
   FROM public.profiles
  WHERE NOT (role = 'employee'::text AND is_active IS FALSE);

-- Folgeregel 0072: security_invoker -> anon braucht das Spaltenrecht.
GRANT SELECT (ist_behandler) ON public.profiles TO anon;
