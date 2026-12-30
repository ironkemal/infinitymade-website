-- 0199_mandantengrenze_schreibrechte.sql — Schreibrechte auf Anwesenheit, Leistungen und Fahrten an die eigene Praxis binden
-- SaaS: angewandt 30.12.2026 (Ledger 20261230183117)
-- Test: db/tests/0199_mandantengrenze_schreibrechte.test.sql
-- Rest aus 0171/0177. Nur strenger: Lesen und Löschen bleiben, der Server (service_role) ist nicht betroffen.
-- ZAEHLER: rls_policy -1

-- Gestempelt und korrigiert wird nur über /api/attendance/*. Kein Client schreibt die Tabelle direkt.
DROP POLICY IF EXISTS owner_update_team ON public.attendance;

-- Leistungen: Die Zeile muss zur Praxis des angemeldeten Kontos gehören (gleiche Zuordnung wie services_mandant_lesen).
ALTER POLICY "Kullanıcılar kendi hizmetlerini ekleyebilir" ON public.services
  WITH CHECK (((auth.uid() = user_id) OR (auth.uid() = owner_id))
    AND public.services_konto_mandant(COALESCE(owner_id, user_id)) = (SELECT public.auth_tenant_id())
    AND (user_id IS NULL OR public.services_konto_mandant(user_id) = (SELECT public.auth_tenant_id())));
ALTER POLICY services_update ON public.services
  WITH CHECK (public.services_konto_mandant(COALESCE(owner_id, user_id)) = (SELECT public.auth_tenant_id())
    AND (user_id IS NULL OR public.services_konto_mandant(user_id) = (SELECT public.auth_tenant_id())));

-- Fahrten: Praxis und fahrende Person gehören zusammen.
ALTER POLICY "fahrten update policy" ON public.fahrten
  WITH CHECK (((user_id = auth.uid()) OR (owner_id = auth.uid()))
    AND owner_id = (SELECT public.auth_tenant_id())
    AND public.services_konto_mandant(user_id) = owner_id);
