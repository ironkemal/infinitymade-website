-- 0189_lesemodus_box.sql
-- SaaS: angewandt 21.12.2026 (MCP, Ledger 20261221222458; SaaS-Zweig unverändert, ROLLBACK-Test vorher)
-- Konsey 21.12.2026 (konsey/tutanak/2026-12-21-kutu-vertragsende.md): Lesemodus nach Vertragsende
-- auf der Box auch in der Datenbank. Bisher lieferte mandant_schreibbar() auf der Box immer true;
-- die 0170-Trigger (Box 78 Tabellen) und die storage-RESTRICTIVE-Policies waren dort wirkungslos,
-- und die Oberfläche schreibt den Großteil direkt per PostgREST.
--
-- Neu, nur ohne SaaS-Marker praxura_betrieb (= Box):
--  (1) mandant_schreibbar(): false, wenn box_lizenz_status.modus = 'nur_lesen'.
--      Den Modus schreibt nur das Backend (service_role, lizenz.js), und 'nur_lesen' nur bei
--      SPERREN_SCHARF=true und Lizenz beendet bzw. gueltig_bis überschritten.
--  (2) services_oeffentlich_buchbar(): im Lesemodus keine Online-Buchung (AGB § 6 Abs. 3:
--      keine neuen Behandlungen im Lesemodus).
--  (3) nur_lesen_sperre(): nur der HINT wird allgemeiner; Fehlertext PRAXIS_NUR_LESEN bleibt.
-- SaaS: unverändert. Dort ist box_lizenz_status leer und der SaaS-Zweig identisch mit 0170.
-- Lesen, Export (GET), Backend-Wege (service_role) und SECURITY-DEFINER-Funktionen bleiben offen;
-- das Backend sperrt seine Schreibwege selbst (lib/nur-lesen.js, createKutuNurLesenGate).
-- Rücknahme nur per neuer Migration.

CREATE OR REPLACE FUNCTION public.mandant_schreibbar()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.praxura_betrieb WHERE betrieb = 'saas') THEN
      NOT EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN public.profiles o ON o.id = COALESCE(p.owner_id, p.id)
        WHERE p.id = auth.uid()
          AND o.plan_status IN ('canceled', 'expired', 'deleted')
      )
    ELSE
      NOT EXISTS (SELECT 1 FROM public.box_lizenz_status WHERE id AND modus = 'nur_lesen')
  END;
$function$
;
ALTER FUNCTION public.mandant_schreibbar() OWNER TO postgres;
COMMENT ON FUNCTION public.mandant_schreibbar() IS 'Nur-Lesen (0170, 0189): SaaS (Marker praxura_betrieb) false, wenn die Praxis des angemeldeten Kontos canceled/expired/deleted ist; Box false, wenn box_lizenz_status.modus = nur_lesen. Genutzt von nur_lesen_sperre() und den storage-RESTRICTIVE-Policies.';

REVOKE ALL ON FUNCTION public.mandant_schreibbar() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mandant_schreibbar() FROM anon;
REVOKE ALL ON FUNCTION public.mandant_schreibbar() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.mandant_schreibbar() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.nur_lesen_sperre()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF current_user = 'authenticated' THEN
    IF NOT public.mandant_schreibbar() THEN
      RAISE EXCEPTION 'PRAXIS_NUR_LESEN'
        USING ERRCODE = 'P0001',
              HINT = 'Lesemodus (gekündigt oder Lizenz beendet). Daten können gelesen und exportiert, aber nicht geändert werden.';
    END IF;
  END IF;
  RETURN NULL;
END;
$function$
;
ALTER FUNCTION public.nur_lesen_sperre() OWNER TO postgres;
COMMENT ON FUNCTION public.nur_lesen_sperre() IS 'Nur-Lesen (0170, 0189): Statement-Trigger, wirft PRAXIS_NUR_LESEN für authenticated, wenn mandant_schreibbar() false ist.';
REVOKE ALL ON FUNCTION public.nur_lesen_sperre() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.nur_lesen_sperre() FROM anon;
REVOKE ALL ON FUNCTION public.nur_lesen_sperre() FROM authenticated;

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
      AND CASE
        WHEN EXISTS (SELECT 1 FROM public.praxura_betrieb WHERE betrieb = 'saas') THEN
          o.plan_status IS NULL OR o.plan_status NOT IN ('canceled', 'expired', 'deleted')
        ELSE
          NOT EXISTS (SELECT 1 FROM public.box_lizenz_status WHERE id AND modus = 'nur_lesen')
      END
  );
$function$
;
ALTER FUNCTION public.services_oeffentlich_buchbar(uuid) OWNER TO postgres;
COMMENT ON FUNCTION public.services_oeffentlich_buchbar(uuid) IS 'S-78 (0159), 0170, 0189: true, wenn die Praxis des Kontos (Inhaber:in über COALESCE(owner_id,id)) Online-Termine annimmt und nicht im Lesemodus ist (SaaS: nicht gekündigt; Box: box_lizenz_status.modus <> nur_lesen). Nur Boolean. Genutzt von der Policy services_oeffentlich_lesen, /api/services/public und /api/team/public.';
REVOKE ALL ON FUNCTION public.services_oeffentlich_buchbar(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.services_oeffentlich_buchbar(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.services_oeffentlich_buchbar(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.services_oeffentlich_buchbar(uuid) TO anon, authenticated, service_role;
