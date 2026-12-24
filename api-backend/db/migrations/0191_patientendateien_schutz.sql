-- 0191_patientendateien_schutz.sql — Eingetragene Patientendateien sind für Browser-Konten unveränderlich (24.12.2026)
-- SaaS: angewandt 24.12.2026 (MCP, Ledger 20261224161529; Funktionskörper, Rechte, Policies und Zähler live gegen die Datei geprüft)
-- WARUM: Akteneinträge und Einwilligungen lassen sich nicht löschen (0093, 0165, 0166; § 630f BGB). Dasselbe gilt jetzt
--        für die zugehörige Datei im Bucket patient-documents.
-- WAS: (1) patientendatei_gesperrt(pfad): true, sobald ein Eintrag der eigenen Praxis auf die Datei zeigt
--          (patient_dokumente auch nach Soft-Delete, patient_consents, praxis_formulare, prescription_documents,
--          zuzahlung_befreiung samt Historie). Pfad einer fremden Praxis: immer true, die Antwort verrät also nichts.
--          SECURITY DEFINER, weil RLS Einträge vor dem Aufrufer verbergen kann (0190: Anhänge nur mit Recht 'notes');
--          mit den Rechten des Aufrufers gälte eine solche Datei als frei.
--      (2) storage.objects: je eine RESTRICTIVE-Policy für UPDATE und DELETE (authenticated), Muster 0170.
-- UNVERÄNDERT: Hochladen und Lesen. Eine hochgeladene Datei, deren Eintrag scheiterte, kann der Browser weiter selbst
--      entfernen (patient-dokumente.js, formular-editor.js, patienten-einwilligung.js). service_role (Backend,
--      Fristlöschung) ist nicht betroffen. storage-api meldet bei remove() auf gesperrte Dateien keinen Fehler,
--      sondern eine leere Liste.
-- Kein Index auf die Pfadspalten: geprüft wird nur beim Ändern/Löschen einzelner Dateien, selten.
-- Vorprüfung: guvenlik, db-ustasi, onprem 24.12.2026. Keine Datenmigration.
-- ZAEHLER: fonksiyon +1 (storage-Policies zählt schema-zaehler.js nicht).

CREATE OR REPLACE FUNCTION public.patientendatei_gesperrt(p_pfad text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT p_pfad IS NULL
      OR split_part(p_pfad, '/', 1) IS DISTINCT FROM m.id::text
      OR EXISTS (SELECT 1 FROM public.patient_dokumente x WHERE x.owner_id = m.id AND x.storage_path = p_pfad)
      OR EXISTS (SELECT 1 FROM public.patient_consents x WHERE x.owner_id = m.id AND x.signature_path = p_pfad)
      OR EXISTS (SELECT 1 FROM public.praxis_formulare x WHERE x.owner_id = m.id AND x.storage_path = p_pfad)
      OR EXISTS (SELECT 1 FROM public.prescription_documents x WHERE x.owner_id = m.id AND x.storage_path = p_pfad)
      OR EXISTS (SELECT 1 FROM public.zuzahlung_befreiung x WHERE x.owner_id = m.id AND x.beleg_url = p_pfad)
      OR EXISTS (SELECT 1 FROM public.zuzahlung_befreiung_historie x WHERE x.owner_id = m.id AND x.beleg_url = p_pfad)
    FROM (SELECT public.auth_tenant_id() AS id) m;
$function$
;
ALTER FUNCTION public.patientendatei_gesperrt(text) OWNER TO postgres;
COMMENT ON FUNCTION public.patientendatei_gesperrt(text) IS '0191: true, wenn ein Eintrag der eigenen Praxis auf die Datei im Bucket patient-documents zeigt oder der Pfad nicht zur eigenen Praxis gehört. Genutzt von den storage-Policies patientendatei_schutz_update/_delete.';

REVOKE ALL ON FUNCTION public.patientendatei_gesperrt(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.patientendatei_gesperrt(text) FROM anon;
REVOKE ALL ON FUNCTION public.patientendatei_gesperrt(text) FROM authenticated;
-- Bewusst wieder geöffnet: Policies laufen mit den Rechten des Aufrufers (authenticated).
GRANT EXECUTE ON FUNCTION public.patientendatei_gesperrt(text) TO authenticated, service_role;

DROP POLICY IF EXISTS patientendatei_schutz_update ON storage.objects;
DROP POLICY IF EXISTS patientendatei_schutz_delete ON storage.objects;
CREATE POLICY patientendatei_schutz_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (bucket_id IS DISTINCT FROM 'patient-documents' OR NOT public.patientendatei_gesperrt(name))
  WITH CHECK (bucket_id IS DISTINCT FROM 'patient-documents' OR NOT public.patientendatei_gesperrt(name));
CREATE POLICY patientendatei_schutz_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id IS DISTINCT FROM 'patient-documents' OR NOT public.patientendatei_gesperrt(name));

NOTIFY pgrst, 'reload schema';
