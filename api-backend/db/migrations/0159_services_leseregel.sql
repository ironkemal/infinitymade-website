-- 0159_services_leseregel.sql
-- SaaS: angewandt 07.12.2026 (Management-API, Melih-GO Variante A)
--
-- Zweck: S-78 (guvenlik/REGISTER.md, Melih-GO Variante A 07.12.2026). Die einzige SELECT-Policy auf
-- public.services war "Public read services" (TO PUBLIC USING true): Jeder, auch anonym, konnte Titel,
-- Preise, price_config und interne Kalender-Blocker (Fortbildung, Privat, Pause) ALLER Praxen lesen.
-- Keine Patientendaten, aber vor dem ersten zahlenden Kunden zu schliessen.
--
-- Ersatz (Verengung, kein neuer Datenfluss):
--   * services_mandant_lesen (authenticated): eigener Mandant vollstaendig, auch interne Eintraege.
--     owner_id = auth.uid() bzw. user_id = auth.uid() fangen das Onboarding ab (insert ... select,
--     bevor eine profiles-Zeile existiert); auth_tenant_id() deckt Inhaber:in und Mitarbeitende ab.
--     Live (07.12.2026) tragen 16 Leistungen ein MITARBEITER-Konto in owner_id. Damit Inhaber:in und
--     Kolleg:innen sie weiter sehen, wird das Konto ueber services_konto_mandant() zum Mandanten
--     aufgeloest (DEFINER, haengt nicht an der profiles-RLS des Aufrufers).
--   * services_oeffentlich_lesen (anon UND authenticated): nur nicht-interne Leistungen von Praxen,
--     deren Inhaber:in Online-Termine annimmt (accepts_bookings IS TRUE, wie public_praxis_angaben).
--     Auch authenticated, weil booking.js den Standard-Client nutzt und eine angemeldete Sitzung
--     (z. B. Inhaber:in testet die Seite einer Kollegin) sonst keine Leistungen saehe.
--     Kein booking_slug-Zwang: die Buchungsseite laeuft auch ueber ?u=<uuid> und PRX-/INF-Code.
--   * services_oeffentlich_buchbar(uuid): SECURITY DEFINER, damit die Pruefung nicht an der
--     profiles-RLS des anonymen Aufrufers haengt. Liefert nur ein Boolean (accepts_bookings ist ueber
--     profiles_public ohnehin oeffentlich). Inhaber kommt ueber COALESCE(p.owner_id, p.id), damit
--     Zeilen mit Mitarbeiter-Konto in owner_id/user_id den Schalter der Praxis erben.
--
-- Backend (/api/services/public, service_role) wirkt RLS nicht; dort prueft server.js dieselbe
-- Bedingung ueber diese Funktion (gleicher Commit).
--
-- Box: gleiche Kette ueber den Migrationsrunner; keine Abhaengigkeit von SaaS-Marker oder Cloud.
-- Ruecknahme nur per neuer Migration (alte Policy wiederherstellen), nie diese Datei aendern.

CREATE OR REPLACE FUNCTION public.services_oeffentlich_buchbar(p_konto uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.profiles o ON o.id = COALESCE(p.owner_id, p.id)
    WHERE p.id = p_konto
      AND o.accepts_bookings IS TRUE
  );
$function$
;
ALTER FUNCTION public.services_oeffentlich_buchbar(uuid) OWNER TO postgres;
COMMENT ON FUNCTION public.services_oeffentlich_buchbar(uuid) IS 'S-78 (0159): true, wenn die Praxis des Kontos (Inhaber:in ueber COALESCE(owner_id,id)) Online-Termine annimmt. Nur Boolean. Genutzt von der Policy services_oeffentlich_lesen und von /api/services/public.';

REVOKE ALL ON FUNCTION public.services_oeffentlich_buchbar(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.services_oeffentlich_buchbar(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.services_oeffentlich_buchbar(uuid) FROM authenticated;
-- Bewusst wieder geoeffnet: die Policy wird mit den Rechten des Aufrufers ausgewertet.
GRANT EXECUTE ON FUNCTION public.services_oeffentlich_buchbar(uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.services_konto_mandant(p_konto uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT COALESCE(p.owner_id, p.id) FROM public.profiles p WHERE p.id = p_konto;
$function$
;
ALTER FUNCTION public.services_konto_mandant(uuid) OWNER TO postgres;
COMMENT ON FUNCTION public.services_konto_mandant(uuid) IS 'S-78 (0159): Mandant (Inhaber-ID) eines Kontos, fuer die Policy services_mandant_lesen. Gleiche Information wie profiles_public (id, owner_id); nur authenticated.';

REVOKE ALL ON FUNCTION public.services_konto_mandant(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.services_konto_mandant(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.services_konto_mandant(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.services_konto_mandant(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Public read services" ON public.services;

CREATE POLICY services_mandant_lesen ON public.services
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (
    owner_id = (SELECT auth.uid())
    OR user_id = (SELECT auth.uid())
    OR COALESCE(owner_id, user_id) = (SELECT public.auth_tenant_id())
    OR public.services_konto_mandant(COALESCE(owner_id, user_id)) = (SELECT public.auth_tenant_id())
  );

CREATE POLICY services_oeffentlich_lesen ON public.services
  AS PERMISSIVE
  FOR SELECT
  TO anon, authenticated
  USING (
    is_internal IS NOT TRUE
    AND public.services_oeffentlich_buchbar(COALESCE(owner_id, user_id))
  );
