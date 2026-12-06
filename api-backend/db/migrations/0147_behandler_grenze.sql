-- 0147_behandler_grenze.sql
-- SaaS: angewandt 06.12.2026 (Management-API, Melih-GO)
--
-- Zweck: serverseitige Behandler-Grenze der Box (O-33, Konsey 05.12.2026, LIZENZ-VERTRAG.md §6),
-- Schritt 3. Baut auf 0145 (profiles.ist_behandler) auf.
--
--   * box_lizenz_status: eine Zeile, vom Backend (Lizenzprüfer, Schritt 4) geschrieben. Hier steht
--     NUR, was der Trigger zum Entscheiden braucht. Gar keine Zeile = keine Grenze: die Box
--     ohne Lizenz sperrt nichts, und im SaaS bleibt die Tabelle immer leer -> alles wie bisher.
--   * profiles_behandler_grenze(): Trigger als Netz unter der API (Direkt-SQL, PostgREST,
--     Admin-Skripte). Greift nur, wenn ein Konto NEU zählend wird: Neuanlage, Zuordnung zu einer
--     Praxis, Reaktivierung, ist_behandler false -> true. Bestehende Konten arbeiten weiter,
--     Lesen und Export berühren diesen Trigger nie (Daten werden nie gesperrt).
--   * mitarbeiter_zuordnen(uuid, uuid, integer, boolean): neue Fassung mit ist_behandler als
--     Pflichtangabe beim Anlegen. Die alte 3-Argument-Fassung bleibt als Hülle (:stable-Backend
--     läuft parallel) und legt wie bisher einen zählenden Behandler an.
--
-- Zähltakt (identisch zu behandler_merkmal_setzen): (id = Inhaber:in OR owner_id = Inhaber:in)
-- AND ist_behandler AND is_active IS NOT FALSE. Inhaber:in zählt mit.
--
-- Fehler (ERRCODE P0001): PLAN_LIMIT (Grenze erreicht) · LIZENZ_GESPERRT (Lizenzmodus
-- ohne_neue/nur_lesen: keine neuen zählenden Konten).
--
-- Nur hinzufügen: nichts wird umbenannt oder gelöscht (:beta/:stable laufen parallel).

CREATE TABLE IF NOT EXISTS public.box_lizenz_status (
  id              boolean     PRIMARY KEY DEFAULT true CHECK (id),   -- genau eine Zeile
  paket           text        NOT NULL,
  max_behandler   integer     NOT NULL CHECK (max_behandler >= 1),
  max_standorte   integer     NOT NULL DEFAULT 1 CHECK (max_standorte >= 1),
  modus           text        NOT NULL DEFAULT 'voll'
                  CHECK (modus IN ('voll', 'toleranz', 'ohne_neue', 'nur_lesen')),
  lizenz_nr       bigint      NOT NULL DEFAULT 0,
  aktualisiert_am timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.box_lizenz_status IS
  'Box-Lizenzstand fuer den DB-Trigger (O-33). Eine Zeile, nur Backend schreibt. Keine Zeile = keine Grenze (Box ohne Lizenz, SaaS).';

ALTER TABLE public.box_lizenz_status ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.box_lizenz_status FROM PUBLIC;
REVOKE ALL ON TABLE public.box_lizenz_status FROM anon;
REVOKE ALL ON TABLE public.box_lizenz_status FROM authenticated;
GRANT ALL ON TABLE public.box_lizenz_status TO service_role;

CREATE OR REPLACE FUNCTION public.profiles_behandler_grenze()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  l public.box_lizenz_status%ROWTYPE;
  eff uuid;
  n integer;
BEGIN
  -- Nur wer nach der Aenderung als Behandler:in zaehlt, kann die Grenze verletzen.
  IF NOT (NEW.ist_behandler AND NEW.is_active IS NOT FALSE) THEN
    RETURN NEW;
  END IF;

  -- Schon vorher zaehlend und gleiche Praxis: nichts Neues (Namensaenderung, Login usw.).
  IF TG_OP = 'UPDATE'
     AND OLD.ist_behandler AND OLD.is_active IS NOT FALSE
     AND OLD.owner_id IS NOT DISTINCT FROM NEW.owner_id THEN
    RETURN NEW;
  END IF;

  SELECT * INTO l FROM public.box_lizenz_status;
  IF NOT FOUND THEN
    RETURN NEW;   -- keine Lizenzzeile: keine Grenze
  END IF;

  eff := COALESCE(NEW.owner_id, NEW.id);
  PERFORM pg_advisory_xact_lock(hashtext('mitarbeiter_' || eff::text));

  IF l.modus IN ('ohne_neue', 'nur_lesen') THEN
    RAISE EXCEPTION 'LIZENZ_GESPERRT' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*) INTO n
    FROM public.profiles
   WHERE (id = eff OR owner_id = eff)
     AND ist_behandler
     AND is_active IS NOT FALSE
     AND id <> NEW.id;

  IF n >= l.max_behandler THEN
    RAISE EXCEPTION 'PLAN_LIMIT' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$function$
;

REVOKE ALL ON FUNCTION public.profiles_behandler_grenze() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.profiles_behandler_grenze() FROM anon;
REVOKE ALL ON FUNCTION public.profiles_behandler_grenze() FROM authenticated;

DROP TRIGGER IF EXISTS profiles_behandler_grenze ON public.profiles;
CREATE TRIGGER profiles_behandler_grenze
  BEFORE INSERT OR UPDATE OF ist_behandler, is_active, owner_id ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_behandler_grenze();

-- Neue Fassung mit Behandler-Angabe. Mitarbeitergrenze (p_limit, SaaS-Altlogik) unveraendert;
-- die Box-Behandlergrenze setzt der Trigger beim UPDATE durch (owner_id NULL -> Inhaber:in).
CREATE OR REPLACE FUNCTION public.mitarbeiter_zuordnen(
  p_owner uuid,
  p_mitarbeiter uuid,
  p_limit integer,
  p_ist_behandler boolean
)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  n integer;
BEGIN
  IF p_ist_behandler IS NULL THEN
    RAISE EXCEPTION 'MITARBEITER_NICHT_ZUORDENBAR' USING ERRCODE = 'P0001';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('mitarbeiter_' || p_owner::text));

  SELECT count(*) INTO n
    FROM public.profiles
   WHERE owner_id = p_owner
     AND role = 'employee'
     AND is_active IS NOT FALSE
     AND id <> p_mitarbeiter;

  IF p_limit IS NOT NULL AND n >= p_limit THEN
    RAISE EXCEPTION 'PLAN_LIMIT' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.profiles
     SET owner_id = p_owner,
         role = 'employee',
         ist_behandler = p_ist_behandler
   WHERE id = p_mitarbeiter
     AND owner_id IS NULL;   -- nur frisch angelegte Konten, nie fremde

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MITARBEITER_NICHT_ZUORDENBAR' USING ERRCODE = 'P0001';
  END IF;
END;
$function$
;

REVOKE ALL ON FUNCTION public.mitarbeiter_zuordnen(uuid, uuid, integer, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mitarbeiter_zuordnen(uuid, uuid, integer, boolean) FROM anon;
REVOKE ALL ON FUNCTION public.mitarbeiter_zuordnen(uuid, uuid, integer, boolean) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.mitarbeiter_zuordnen(uuid, uuid, integer, boolean) TO service_role;

-- Alte 3-Argument-Fassung: Huelle, damit ein paralleles :stable-Backend weiterlaeuft.
CREATE OR REPLACE FUNCTION public.mitarbeiter_zuordnen(
  p_owner uuid,
  p_mitarbeiter uuid,
  p_limit integer
)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT public.mitarbeiter_zuordnen(p_owner, p_mitarbeiter, p_limit, true);
$function$
;
