-- 0177 — Schreibrechte Anwesenheit und Leistungszuordnung (guvenlik S-88, S-89)
-- SaaS: angewandt 10.12.2026 (Management-API, Melih-GO /goal; Ledger 20261210031830). Verifiziert: attendance nur noch employee_read_own/owner_read_team/owner_update_team (mit WITH CHECK), employee_services_mandant neu, 203 Policies, pause_minuten integer NOT NULL DEFAULT 0 + CHECK.
--
-- S-88: Angestellte konnten eigene Stempelzeiten per PostgREST frei ändern
-- (auch rückwirkend) und Zeilen mit fremder owner_id anlegen. Gestempelt wird
-- ausschließlich über /api/attendance/* (service_role, umgeht RLS). Kein Client
-- schreibt attendance direkt (einziger Client-Zugriff: SELECT). Deshalb:
--   * employee_insert_own und employee_update_own entfallen,
--   * owner_update_team bekommt WITH CHECK, damit eine Zeile nicht in einen
--     fremden Mandanten verschoben werden kann.
-- Lesen bleibt unverändert (employee_read_own, owner_read_team).
--
-- S-89: Jedes Teammitglied konnte die Leistungszuordnung von Kolleg:innen
-- ändern. Neu: Schreiben nur die Inhaber:in (auth_tenant_id() = auth.uid())
-- oder die Person für die eigene Zeile. Die Mandantenprüfung bleibt wie bisher.
-- Lesen deckt zusätzlich "Public read employee services" ab (unverändert).
--
-- Pause: Wer nach dem Auschecken am selben Tag weiterarbeitet, öffnet den Tag
-- wieder; die Minuten dazwischen landen in pause_minuten (ArbZG §4, Arbeitszeit
-- ohne Ruhepausen). Eine Zeile je Person und Tag bleibt (attendance_employee_id_date_key).
-- Die Praxisleitung kann die Pause bei einer Korrektur setzen.
--
-- Rein restriktiv bzw. additiv; alte und neue Images laufen damit (kein
-- Client-Schreibpfad auf attendance; ältere Server ignorieren pause_minuten;
-- der Leistungsdialog schreibt die Zuordnung nur noch als Inhaber:in).

ALTER TABLE public.attendance
  ADD COLUMN IF NOT EXISTS pause_minuten integer NOT NULL DEFAULT 0;
ALTER TABLE public.attendance
  DROP CONSTRAINT IF EXISTS attendance_pause_minuten_check;
ALTER TABLE public.attendance
  ADD CONSTRAINT attendance_pause_minuten_check CHECK (pause_minuten >= 0 AND pause_minuten <= 1440);
COMMENT ON COLUMN public.attendance.pause_minuten IS 'Pausen in Minuten (Weiterarbeiten nach dem Auschecken, Korrektur der Praxisleitung). Arbeitszeit = Ende − Beginn − Pause.';

DROP POLICY IF EXISTS employee_insert_own ON public.attendance;
DROP POLICY IF EXISTS employee_update_own ON public.attendance;

DROP POLICY IF EXISTS owner_update_team ON public.attendance;
CREATE POLICY owner_update_team ON public.attendance
  AS PERMISSIVE
  FOR UPDATE
  TO PUBLIC
  USING ((auth.uid() = owner_id))
  WITH CHECK ((auth.uid() = owner_id));

DROP POLICY IF EXISTS employee_services_mandant ON public.employee_services;
CREATE POLICY employee_services_mandant ON public.employee_services
  AS PERMISSIVE
  FOR ALL
  TO authenticated
  USING (((EXISTS ( SELECT 1
   FROM profiles e
  WHERE ((e.id = employee_services.employee_id) AND (COALESCE(e.owner_id, e.id) = auth_tenant_id())))) AND (EXISTS ( SELECT 1
   FROM services s
  WHERE ((s.id = employee_services.service_id) AND (COALESCE(s.owner_id, s.user_id) = auth_tenant_id())))) AND ((auth_tenant_id() = ( SELECT auth.uid() AS uid)) OR (employee_services.employee_id = ( SELECT auth.uid() AS uid)))))
  WITH CHECK (((EXISTS ( SELECT 1
   FROM profiles e
  WHERE ((e.id = employee_services.employee_id) AND (COALESCE(e.owner_id, e.id) = auth_tenant_id())))) AND (EXISTS ( SELECT 1
   FROM services s
  WHERE ((s.id = employee_services.service_id) AND (COALESCE(s.owner_id, s.user_id) = auth_tenant_id())))) AND ((auth_tenant_id() = ( SELECT auth.uid() AS uid)) OR (employee_services.employee_id = ( SELECT auth.uid() AS uid)))));
