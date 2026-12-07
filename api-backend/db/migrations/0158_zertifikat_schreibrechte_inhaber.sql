-- 0158_zertifikat_schreibrechte_inhaber.sql
-- SaaS: angewandt 07.12.2026 (Management-API, Melih-GO)
--
-- Zweck: S-79 (guvenlik/REGISTER.md). Schreibrechte auf die Zertifikat-Tabellen auf die Inhaber:in
-- verengen. Nur Verengung, kein Lockern der Mandantengrenze, kein neuer Datenfluss.
--
--   * therapist_certificates (MLD, ZNS usw.; die Abrechnungspruefung stuetzt sich darauf):
--     bisher durfte jedes Teammitglied eintragen/loeschen (sich selbst MLD verleihen) und ueber den
--     Zweig auth.uid() = profile_id sogar Zeilen mit FREMDEM owner_id anlegen.
--     Neu: INSERT nur mit owner_id = auth.uid() UND profile_id gehoert zum eigenen Mandanten
--     (Inhaber:in selbst oder Konto mit owner_id = auth.uid()); DELETE nur eigene Mandantenzeilen.
--     Lesen bleibt wie heute (Team, die Terminplanung und die Abrechnung lesen weiter).
--   * terapeut_zertifikat (IK, Betriebsart test/echt): Policy zertifikat_owner_all (FOR ALL fuers Team)
--     wird geteilt: Lesen fuers Team wie bisher, Schreiben nur Inhaber:in. Das Backend schreibt mit
--     service_role und ist nicht betroffen.
--
-- "Inhaber:in" heisst hier: Konto mit owner_id IS NULL (Mitarbeitende haben immer eine owner_id); damit
-- koennen Mitarbeitende auch keine Schein-Mandanten mit der eigenen ID als owner_id anlegen.
--
-- Wirkung: Die Inhaber-Oberflaeche funktioniert unveraendert. Mitarbeitende auf :beta/:stable, die
-- Zertifikate oder die Betriebsart speichern wollten, bekommen einen sichtbaren Fehler; keine
-- Daten gehen verloren. Box: gleich. Live-Vorpruefung (nur Zaehlung): 5 Zertifikatzeilen, 0 mandantenfremd.

DROP POLICY IF EXISTS therapist_certificates_insert ON public.therapist_certificates;
DROP POLICY IF EXISTS therapist_certificates_delete ON public.therapist_certificates;

CREATE POLICY therapist_certificates_insert ON public.therapist_certificates
  AS PERMISSIVE FOR INSERT TO PUBLIC
  WITH CHECK (
    auth.uid() = owner_id
    AND EXISTS (SELECT 1 FROM public.profiles o WHERE o.id = auth.uid() AND o.owner_id IS NULL)
    AND profile_id IN (
      SELECT p.id FROM public.profiles p WHERE p.id = auth.uid() OR p.owner_id = auth.uid()
    )
  );

CREATE POLICY therapist_certificates_delete ON public.therapist_certificates
  AS PERMISSIVE FOR DELETE TO PUBLIC
  USING (auth.uid() = owner_id AND EXISTS (SELECT 1 FROM public.profiles o WHERE o.id = auth.uid() AND o.owner_id IS NULL));

DROP POLICY IF EXISTS zertifikat_owner_all ON public.terapeut_zertifikat;

CREATE POLICY zertifikat_select ON public.terapeut_zertifikat
  AS PERMISSIVE FOR SELECT TO PUBLIC
  USING (
    auth.uid() = owner_id
    OR auth.uid() IN (SELECT p.id FROM public.profiles p WHERE p.owner_id = terapeut_zertifikat.owner_id)
  );

CREATE POLICY zertifikat_insert ON public.terapeut_zertifikat
  AS PERMISSIVE FOR INSERT TO PUBLIC
  WITH CHECK (auth.uid() = owner_id AND EXISTS (SELECT 1 FROM public.profiles o WHERE o.id = auth.uid() AND o.owner_id IS NULL));

CREATE POLICY zertifikat_update ON public.terapeut_zertifikat
  AS PERMISSIVE FOR UPDATE TO PUBLIC
  USING (auth.uid() = owner_id AND EXISTS (SELECT 1 FROM public.profiles o WHERE o.id = auth.uid() AND o.owner_id IS NULL))
  WITH CHECK (auth.uid() = owner_id AND EXISTS (SELECT 1 FROM public.profiles o WHERE o.id = auth.uid() AND o.owner_id IS NULL));

CREATE POLICY zertifikat_delete ON public.terapeut_zertifikat
  AS PERMISSIVE FOR DELETE TO PUBLIC
  USING (auth.uid() = owner_id AND EXISTS (SELECT 1 FROM public.profiles o WHERE o.id = auth.uid() AND o.owner_id IS NULL));
