-- 0169_abrechnung_client_schreibrechte.sql
-- SaaS: angewandt 09.12.2026 (Management-API, Melih-GO; Ledger 20261209112840)
-- S-80 Punkt 4 (Melih 08.12.2026: "überlege selber"). SaaS und Box.
--
-- Der Server prüft seit 501c74b7, ob das Paket der Praxis §302 enthält (lib/paket302.js). Der
-- Browser konnte das umgehen: abrechnung (FOR ALL), abrechnung_zeile (INSERT) und belegliste
-- (INSERT, TO PUBLIC) waren für angemeldete Konten per PostgREST beschreibbar. Der Client legt dort
-- aber nie etwas an: alle Schreibwege laufen über das Backend mit service_role
-- (abrechnung.routes.js, verworfen.js, artefakt-version.js; db-ustasi live 08.12.2026).
-- Einziger Client-Schreibvorgang: module/abrechnung-detail.js setzt nach dem DTA-Download
-- status 'erstellt' -> 'heruntergeladen'. Nur diesen Übergang lassen wir zu.
--
-- Ausserdem hatten anon und authenticated auf allen drei Tabellen alle Rechte inklusive TRUNCATE.
-- PostgREST bietet TRUNCATE nicht an, trotzdem gehört das Recht weg.
-- Lesen bleibt unverändert (gleiche Ausdrücke wie vorher).

-- abrechnung: FOR ALL -> SELECT + eng begrenztes UPDATE
DROP POLICY IF EXISTS abrechnung_owner_all ON public.abrechnung;

CREATE POLICY abrechnung_lesen ON public.abrechnung
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (((SELECT auth.uid()) = owner_id) OR ((business_id IS NOT NULL) AND (EXISTS (SELECT 1
     FROM public.profiles p
    WHERE ((p.id = (SELECT auth.uid())) AND (p.owner_id = abrechnung.owner_id)))) AND public.abrechnungszugriff_erlaubt((SELECT auth.uid()), business_id)));

CREATE POLICY abrechnung_status_heruntergeladen ON public.abrechnung
  AS PERMISSIVE FOR UPDATE TO authenticated
  USING (status = 'erstellt' AND (((SELECT auth.uid()) = owner_id) OR ((business_id IS NOT NULL) AND (EXISTS (SELECT 1
     FROM public.profiles p
    WHERE ((p.id = (SELECT auth.uid())) AND (p.owner_id = abrechnung.owner_id)))) AND public.abrechnungszugriff_erlaubt((SELECT auth.uid()), business_id))))
  WITH CHECK (status = 'heruntergeladen' AND (((SELECT auth.uid()) = owner_id) OR ((business_id IS NOT NULL) AND (EXISTS (SELECT 1
     FROM public.profiles p
    WHERE ((p.id = (SELECT auth.uid())) AND (p.owner_id = abrechnung.owner_id)))) AND public.abrechnungszugriff_erlaubt((SELECT auth.uid()), business_id))));

REVOKE ALL ON public.abrechnung FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.abrechnung FROM authenticated;
GRANT SELECT ON public.abrechnung TO authenticated;
GRANT UPDATE (status) ON public.abrechnung TO authenticated;

-- abrechnung_zeile: nur noch lesen
DROP POLICY IF EXISTS "Abrechnungszeile insert scoping" ON public.abrechnung_zeile;
REVOKE ALL ON public.abrechnung_zeile FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.abrechnung_zeile FROM authenticated;
GRANT SELECT ON public.abrechnung_zeile TO authenticated;

-- belegliste: nur noch lesen (GoBD: Belege legt ausschliesslich der Server an)
DROP POLICY IF EXISTS "Belegliste insert scoping" ON public.belegliste;
REVOKE ALL ON public.belegliste FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.belegliste FROM authenticated;
GRANT SELECT ON public.belegliste TO authenticated;
