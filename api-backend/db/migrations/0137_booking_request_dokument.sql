-- 0137_booking_request_dokument.sql
-- SaaS: angewandt 30.11.2026 (Management-API, Melih-GO)
-- Zaehlerneutral (+2 nullable text-Spalten dokument_pfad, dokument_name auf public.booking_requests).
-- Freiwilliger Upload einer ärztlichen Meldung / Verordnung bei der öffentlichen
-- Termin-Anfrage (booking-request.html).
--
-- Datenschutz (Art. 9 Abs. 2 lit. h DSGVO):
-- - Datei liegt ausschließlich im privaten Bucket `patient-documents` unter
--   `${owner_id}/anfragen/${request_id}.${ext}` (Tenant-Präfix → wird von
--   `api-backend/dsgvo/loeschen.js` über `listRekursiv(ownerId)` miterfasst).
-- - Abruf im Dashboard ausschließlich über authentifizierte signierte Kurzzeit-URL
--   (`GET /api/booking-request/:id/dokument`, 120 s).

ALTER TABLE public.booking_requests
  ADD COLUMN IF NOT EXISTS dokument_pfad text,
  ADD COLUMN IF NOT EXISTS dokument_name text;

COMMENT ON COLUMN public.booking_requests.dokument_pfad IS
  'Privater Storage-Pfad im Bucket patient-documents (${owner_id}/anfragen/${id}.${ext}) für freiwillig hochgeladene Arztmeldung/Verordnung. Optional.';

COMMENT ON COLUMN public.booking_requests.dokument_name IS
  'Bereinigter Anzeigename der freiwillig hochgeladenen Arztmeldung/Verordnung (max. 120 Zeichen). Optional.';
