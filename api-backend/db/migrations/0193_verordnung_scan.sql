-- 0193_verordnung_scan.sql — Scan der Verordnung als Anlage (25.12.2026)
-- SaaS: angewandt 25.12.2026 (MCP, Ledger 20261224230925; CHECK live gegen die Datei geprüft)
-- WAS: prescription_documents.art kennt zusätzlich 'verordnung_scan' (Kopie des gescannten Muster 13, Bucket patient-documents).
--      Bewusst nicht „Original“: Beleg gegenüber der Kasse bleibt das Papier (legal-de 25.12.2026).
-- UNVERÄNDERT: Rechte, Policies und Trigger aus 0191/0192; prescriptions.image_storage_path bleibt für den Altbestand.
-- Obermenge der bisherigen Werte: kein Bestand kann scheitern. Keine Datenmigration. Vorprüfung: db-ustasi, guvenlik 25.12.2026.
-- ZAEHLER: unverändert (CHECKs zählt schema-zaehler.js nicht).
ALTER TABLE public.prescription_documents DROP CONSTRAINT IF EXISTS prescription_documents_art_check;
ALTER TABLE public.prescription_documents ADD CONSTRAINT prescription_documents_art_check
  CHECK (art = ANY (ARRAY['befreiungsausweis'::text, 'lhb_genehmigung'::text, 'korrigierte_verordnung'::text,
    'therapiebericht'::text, 'sonstiges'::text, 'berichtsanforderung'::text, 'verordnung_scan'::text]));

NOTIFY pgrst, 'reload schema';
