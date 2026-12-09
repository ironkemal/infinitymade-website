-- 0171_bookings_mandant_schreibgrenze.sql — Termine nur noch im eigenen Mandanten anlegen/ändern (Ops #414, 09.12.2026)
-- SaaS: angewandt 09.12.2026 (Management-API, Melih-GO; Ledger 20261209114548)
--
-- Warum: Die Altpolicy "Kullanıcılar kendi aldıkları randevuları görebilir" (InfinityMade-Zeit, Endkunden buchten
-- selbst) gilt FOR ALL für PUBLIC mit nur `auth.uid() = user_id` und ohne WITH CHECK (dann prüft Postgres USING
-- auch beim Schreiben). Sie hat keinen Bezug zu owner_id: Ein beliebiges angemeldetes Konto konnte einen Termin mit
-- eigener user_id und FREMDER owner_id anlegen oder einen eigenen Termin per UPDATE in eine fremde Praxis
-- verschieben (Fund guvenlik, bestätigt db-ustasi am Live-Katalog 09.12.). Lesen fremder Termine ging damit nicht.
--
-- Was: Die Policy entfällt ersatzlos. Jeder rechtmäßige Zugriff, den sie erlaubte (eigener Termin im eigenen
-- Mandanten), deckt `bookings_owner_read` (FOR ALL, Inhaber:in oder Team derselben Praxis; USING gilt dort auch als
-- Schreibprüfung) bereits ab — inhaltlich gleich `owner_id = auth_tenant_id()`. Live geprüft vor dem Anlegen:
-- 0 Termine ohne owner_id, 0 Termine, deren user_id nicht zum Mandanten der owner_id gehört.
-- Backend (service_role) und SECURITY-DEFINER-Wege sind nicht betroffen. Client-Code setzt owner_id bei jedem Insert
-- (fonksiyon-ustasi 09.12.); bookings.user_id ist der tragende Behandler (Trigger bookings_traeger_behandler).
--
-- Altzeilen ohne owner_id waren nur über die Altpolicy erreichbar (u. a. Zweig in sitzung_abschliessen, 0128).
-- Deshalb vorher Nachbefüllung aus dem Mandanten des Trägers — auf SaaS 0 Zeilen, schützt ältere Boxbestände.
--
-- Keine neue Tabelle, keine neue Funktion.
-- ZAEHLER: rls_policy -1.

UPDATE public.bookings b
   SET owner_id = COALESCE(p.owner_id, p.id)
  FROM public.profiles p
 WHERE b.owner_id IS NULL
   AND p.id = b.user_id;

DROP POLICY IF EXISTS "Kullanıcılar kendi aldıkları randevuları görebilir" ON public.bookings;
