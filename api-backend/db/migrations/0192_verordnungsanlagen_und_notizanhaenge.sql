-- 0192_verordnungsanlagen_und_notizanhaenge.sql — Anlagen zur Verordnung bleiben, Notizanhänge folgen dem Recht 'notes' (24.12.2026)
-- SaaS: angewandt 24.12.2026 (MCP, Ledger 20261224164042; Funktionen, Rechte, Policies, CHECKs und Zähler live gegen die Datei geprüft)
-- Ergänzt 0191 (Dateien im Bucket patient-documents) und 0190 (Anhänge der Behandlungsdokumentation).
-- WAS: (1) prescription_documents: Clients lesen und legen an, ändern und löschen nicht. Die Oberfläche tut beides
--          nirgends (module/verordnung-nachweis.js legt nur an). Der Trigger greift auch, wenn die Zeile über
--          prescriptions (ON DELETE CASCADE) mitgelöscht würde: eine Verordnung mit Anlage kann der Browser nicht löschen.
--          Eine Anlage hängt nur an einer Verordnung derselben Praxis. anon hat an der Tabelle keine Rechte mehr.
--      (2) storage.objects: RESTRICTIVE-Policy für SELECT (authenticated). Anhänge der Behandlungsdokumentation
--          (patient_dokumente.notiz_id) liest nur, wer auch die Zeile sieht: Inhaber und Konten mit Recht 'notes'
--          (gleiche Regel wie patient_dokumente_notizrecht aus 0190). Der Ordner <praxis>/<patient>/notizen/ gilt schon
--          ohne Zeile als Notizanhang (zwischen Hochladen und Eintragen). Alle anderen Dateien wie bisher.
--          SECURITY DEFINER, weil die Zeile dem Aufrufer ohne Recht verborgen ist; Pfade fremder Praxen ergeben immer
--          true, die Antwort verrät also nichts (dort entscheidet patient_documents_owner_all).
--      (3) Dateipfade in Tabellen: nur aus dem Ordner der eigenen Praxis und ohne Sonderzeichen (CHECK).
--          NOT VALID: neue und geänderte Zeilen werden geprüft, ein Altbestand auf einer Box hält die Migration nicht an.
-- UNVERÄNDERT: service_role an Policies und Rechten vorbei (Fristlöschung, Export); die CHECKs gelten auch dort.
--          Eine bereits erzeugte Signed URL gilt bis zu ihrem Ablauf; die Dauer bestimmt, wer sie erzeugt.
-- Vorprüfung: guvenlik, db-ustasi 24.12.2026. Keine Datenmigration.
-- ZAEHLER: rls_policy +1, fonksiyon +2, trigger +1, index +1 (storage-Policies und CHECKs zählt schema-zaehler.js nicht).

-- ── (1) Anlagen zur Verordnung ──
REVOKE ALL ON public.prescription_documents FROM anon;
REVOKE UPDATE, DELETE, TRUNCATE ON public.prescription_documents FROM authenticated;

DROP POLICY IF EXISTS prescription_documents_owner_all ON public.prescription_documents;
DROP POLICY IF EXISTS prescription_documents_team_lesen ON public.prescription_documents;
DROP POLICY IF EXISTS prescription_documents_team_anlegen ON public.prescription_documents;
CREATE POLICY prescription_documents_team_lesen ON public.prescription_documents FOR SELECT TO authenticated
  USING (auth.uid() = owner_id OR auth.uid() IN (SELECT p.id FROM public.profiles p WHERE p.owner_id = prescription_documents.owner_id));
CREATE POLICY prescription_documents_team_anlegen ON public.prescription_documents FOR INSERT TO authenticated
  WITH CHECK ((auth.uid() = owner_id OR auth.uid() IN (SELECT p.id FROM public.profiles p WHERE p.owner_id = prescription_documents.owner_id))
    AND EXISTS (SELECT 1 FROM public.prescriptions r WHERE r.id = prescription_documents.prescription_id AND r.owner_id = prescription_documents.owner_id));

CREATE OR REPLACE FUNCTION public.prescription_documents_schutz()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  -- Wie 0165/0166: bei ON DELETE CASCADE läuft der Trigger als Tabelleneigentümer, die Rolle der Sitzung bleibt.
  IF current_setting('role') IN ('authenticated', 'anon') OR session_user IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION '%', CASE TG_OP WHEN 'DELETE' THEN 'BELEG_UNLOESCHBAR' ELSE 'BELEG_UNVERAENDERBAR' END USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$
;
ALTER FUNCTION public.prescription_documents_schutz() OWNER TO postgres;
COMMENT ON FUNCTION public.prescription_documents_schutz() IS '0192: Anlagen zur Verordnung ändert oder löscht nur das Backend, auch nicht über das Löschen der Verordnung.';
REVOKE ALL ON FUNCTION public.prescription_documents_schutz() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS prescription_documents_schutz_trg ON public.prescription_documents;
CREATE TRIGGER prescription_documents_schutz_trg BEFORE UPDATE OR DELETE ON public.prescription_documents
  FOR EACH ROW EXECUTE FUNCTION public.prescription_documents_schutz();

-- ── (2) Anhänge der Behandlungsdokumentation ──
CREATE INDEX IF NOT EXISTS idx_patient_dokumente_notiz_pfad ON public.patient_dokumente (storage_path) WHERE notiz_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.patientendatei_lesbar(p_pfad text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT split_part(p_pfad, '/', 1) IS DISTINCT FROM m.id::text
      OR m.id = (SELECT auth.uid())
      OR (split_part(p_pfad, '/', 3) <> 'notizen'
          AND NOT EXISTS (SELECT 1 FROM public.patient_dokumente x
                           WHERE x.storage_path = p_pfad AND x.owner_id = m.id AND x.notiz_id IS NOT NULL))
      OR public.modulzugriff_erlaubt('notes', NULL)
    FROM (SELECT public.auth_tenant_id() AS id) m;
$function$
;
ALTER FUNCTION public.patientendatei_lesbar(text) OWNER TO postgres;
COMMENT ON FUNCTION public.patientendatei_lesbar(text) IS '0192: false nur für Anhänge der Behandlungsdokumentation der eigenen Praxis, wenn dem Aufrufer das Recht notes fehlt. Genutzt von der storage-Policy patientendatei_notizrecht_lesen.';
REVOKE ALL ON FUNCTION public.patientendatei_lesbar(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.patientendatei_lesbar(text) FROM anon;
REVOKE ALL ON FUNCTION public.patientendatei_lesbar(text) FROM authenticated;
-- Bewusst wieder geöffnet: Policies laufen mit den Rechten des Aufrufers (authenticated).
GRANT EXECUTE ON FUNCTION public.patientendatei_lesbar(text) TO authenticated, service_role;

DROP POLICY IF EXISTS patientendatei_notizrecht_lesen ON storage.objects;
CREATE POLICY patientendatei_notizrecht_lesen ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
  USING (bucket_id IS DISTINCT FROM 'patient-documents' OR public.patientendatei_lesbar(name));

-- ── (3) Dateipfade: Ordner der eigenen Praxis, keine Sonderzeichen (NULL bleibt erlaubt) ──
ALTER TABLE public.booking_requests DROP CONSTRAINT IF EXISTS booking_requests_dokument_pfad_ordner_check;
ALTER TABLE public.booking_requests ADD CONSTRAINT booking_requests_dokument_pfad_ordner_check
  CHECK (dokument_pfad LIKE owner_id::text || '/%' AND dokument_pfad !~ '(^|/)\.\.?(/|$)|//|[%\\?#[:cntrl:]]') NOT VALID;
ALTER TABLE public.zuzahlung_befreiung DROP CONSTRAINT IF EXISTS zuzahlung_befreiung_beleg_url_ordner_check;
ALTER TABLE public.zuzahlung_befreiung ADD CONSTRAINT zuzahlung_befreiung_beleg_url_ordner_check
  CHECK (beleg_url LIKE owner_id::text || '/%' AND beleg_url !~ '(^|/)\.\.?(/|$)|//|[%\\?#[:cntrl:]]') NOT VALID;
ALTER TABLE public.prescriptions DROP CONSTRAINT IF EXISTS prescriptions_image_storage_path_ordner_check;
ALTER TABLE public.prescriptions ADD CONSTRAINT prescriptions_image_storage_path_ordner_check
  CHECK (image_storage_path LIKE owner_id::text || '/%' AND image_storage_path !~ '(^|/)\.\.?(/|$)|//|[%\\?#[:cntrl:]]') NOT VALID;
ALTER TABLE public.patient_consents DROP CONSTRAINT IF EXISTS patient_consents_signature_path_ordner_check;
ALTER TABLE public.patient_consents ADD CONSTRAINT patient_consents_signature_path_ordner_check
  CHECK (signature_path LIKE owner_id::text || '/%' AND signature_path !~ '(^|/)\.\.?(/|$)|//|[%\\?#[:cntrl:]]') NOT VALID;
ALTER TABLE public.prescription_documents DROP CONSTRAINT IF EXISTS prescription_documents_storage_path_ordner_check;
ALTER TABLE public.prescription_documents ADD CONSTRAINT prescription_documents_storage_path_ordner_check
  CHECK (storage_path LIKE owner_id::text || '/%' AND storage_path !~ '(^|/)\.\.?(/|$)|//|[%\\?#[:cntrl:]]') NOT VALID;
ALTER TABLE public.patient_dokumente DROP CONSTRAINT IF EXISTS patient_dokumente_storage_path_ordner_check;
ALTER TABLE public.patient_dokumente ADD CONSTRAINT patient_dokumente_storage_path_ordner_check
  CHECK (storage_path LIKE owner_id::text || '/%' AND storage_path !~ '(^|/)\.\.?(/|$)|//|[%\\?#[:cntrl:]]') NOT VALID;
ALTER TABLE public.praxis_formulare DROP CONSTRAINT IF EXISTS praxis_formulare_storage_path_ordner_check;
ALTER TABLE public.praxis_formulare ADD CONSTRAINT praxis_formulare_storage_path_ordner_check
  CHECK (storage_path LIKE owner_id::text || '/%' AND storage_path !~ '(^|/)\.\.?(/|$)|//|[%\\?#[:cntrl:]]') NOT VALID;

NOTIFY pgrst, 'reload schema';
