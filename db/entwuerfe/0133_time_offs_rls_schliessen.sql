-- ENTWURF 0133_time_offs_rls_schliessen.sql (umbenannt von 0132 -> 0133, da 0132 durch Kostentraeger-Seed Q4 belegt) — STUFE 2 (ERST NACH FRONTEND-UMSTELLUNG AUF :stable!)
--
-- Konsey-Entscheid 24.11.2026 (`konsey/KARARLAR.md`: legal-de + guvenlik + db-ustasi):
-- Darf ERST live angewandt werden, nachdem alle Kalender-/Überblick-Lesewege
-- (`module/abwesenheit.js`, `module/ueberblick-ansicht.js`, `dashboard.js`) auf
-- `supabase.rpc('team_abwesenheiten', ...)` aus 0131 umgestellt und auf :stable
-- ausgerollt sind!
--
-- WAS DIESE MIGRATION SCHLIESST:
--   Ersetzt `time_offs_mandant` (`FOR ALL TO authenticated` für den ganzen Mandanten —
--   Mitarbeiter konnten bisher sowohl `type='krank'/reason/note` von Kollegen lesen als
--   auch fremde Abwesenheiten ändern/löschen!) durch strenge Policies:
--     - Inhaber: voller Zugriff auf alle Abwesenheiten seiner Praxis
--     - Mitarbeiter: SELECT ausschließlich auf eigene Zeilen (`employee_id = auth.uid()`)
--     - Kollegen-Kalender: ausschließlich über `public.team_abwesenheiten()` (ohne `type/reason/note`)

-- KORREKTUR 29.11.2026 (Konsey: guvenlik ⛔, db-ustasi bestätigt): WITH CHECK prüft wieder `owner_id`
-- (wie die heutige Policy time_offs_mandant) und zusätzlich `business_id` auf den eigenen Mandanten.
-- ⚠️ Die Nummer 0133 ist veraltet: 0134–0147 sind bereits in der Kette (inkl. 0143_ausfall_melden_additiv.sql).
-- Beim Übernehmen die nächste freie Nummer (ab 0148) nehmen. Voraussetzungen: konsey/tutanak/2026-11-29-ausfall-melden.md
-- (u. a. O-222, :stable Frontend+API derselben Revision, 72 h Soak, Altzeilenprüfung mit GO).

BEGIN;

DROP POLICY IF EXISTS time_offs_mandant ON public.time_offs;

CREATE POLICY time_offs_owner_all ON public.time_offs
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
        FROM public.profiles e
       WHERE e.id = time_offs.employee_id
         AND COALESCE(e.owner_id, e.id) = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
        FROM public.profiles e
       WHERE e.id = time_offs.employee_id
         AND COALESCE(e.owner_id, e.id) = auth.uid()
    )
    AND (time_offs.owner_id IS NULL OR time_offs.owner_id = auth.uid())
    AND (
      time_offs.business_id IS NULL
      OR EXISTS (
        SELECT 1
          FROM public.businesses b
         WHERE b.id = time_offs.business_id
           AND b.owner_id = auth.uid()
      )
    )
  );

CREATE POLICY time_offs_self_select ON public.time_offs
  FOR SELECT
  TO authenticated
  USING (
    employee_id = auth.uid()
    AND EXISTS (
      SELECT 1
        FROM public.profiles e
       WHERE e.id = auth.uid()
         AND e.is_active IS TRUE
    )
  );

-- Konsey 29.11.2026 §5 (legal-de Veto): Erst zusammen mit den geschlossenen time_offs-Policies
-- darf die atomare Ausfall-melden-Funktion für service_role freigeschaltet werden (nie PUBLIC/anon/authenticated).
DO $$
BEGIN
  IF to_regprocedure('public.ausfall_melden_speichern(uuid,uuid,date,date,date)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.ausfall_melden_speichern(uuid, uuid, date, date, date) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.ausfall_melden_speichern(uuid, uuid, date, date, date) TO service_role;
  END IF;
END
$$;

COMMIT;
