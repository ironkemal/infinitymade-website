-- 0165_dokumentation_630f_schutz.sql
-- SaaS: angewandt 08.12.2026 (Management-API, Melih-GO; Ledger 20261208205359)
-- DSGVO-Gesamtaudit 08.12.2026 (compliance/legal-reviews/2026-12-08-dsgvo-gesamt.md), Befunde B-01 und B-02.
-- Schema geprüft von db-ustasi (08.12.2026); Auflagen guvenlik und legal-de im Bericht.
-- Additiv; SaaS und Box. Nichts umbenannt oder gelöscht (:beta/:stable laufen parallel).
--
-- Grundsatz (§ 630f Abs. 1 S. 2 BGB): Berichtigungen und Änderungen in der Patientenakte sind nur
-- zulässig, wenn der ursprüngliche Inhalt erkennbar bleibt und erkennbar ist, wann sie vorgenommen
-- wurden. Aufbewahrung 10 Jahre (§ 630f Abs. 3 BGB). Gesperrt wird nur für Client-Rollen
-- (authenticated/anon, also Browser über PostgREST). service_role (DSGVO-Löschung nach Fristablauf in
-- api-backend/dsgvo/loeschen.js, Betreiber) und der Datenbankeigentümer sind nicht betroffen.
--
-- (A) pat_fussbefund: Löschen sperren. Ändern nur, wenn die Versionierung
--     (pat_fussbefund_versionieren, BEFORE INSERT) die Vorversion abwählt: ist_aktuell true → false,
--     sonst nichts, und nur innerhalb eines Triggers (pg_trigger_depth() > 1). Eine Korrektur ist eine
--     neue Version (INSERT), wie bisher. Die FOR-ALL-Policy bleibt bewusst: ohne UPDATE-Recht änderte das
--     UPDATE der Versionierung 0 Zeilen und der eindeutige Index auf die aktuelle Version schlüge fehl;
--     ohne DELETE-Recht filterte RLS die Zeilen weg, der Trigger feuerte nie und die Oberfläche meldete
--     „gelöscht“, obwohl nichts gelöscht wurde.
--     Folge: Ein Client kann keinen Termin löschen, an dem ein Befund hängt (FK booking_id SET NULL wäre
--     eine Änderung). Gewollt; cancel-request.js sperrt solche Termine ohnehin.
--
-- (B) patient_notes: eine Zeile je Patient, die überschrieben wird. Neu:
--     - Spalte geaendert_von: wer zuletzt geschrieben hat (auth.uid(), vom Trigger gesetzt). Ohne
--       Fremdschlüssel, damit das Entfernen eines Kontos die Akte nicht verändert.
--     - patient_notes_schutz (BEFORE INSERT/UPDATE/DELETE): setzt für Clients geaendert_von, updated_at
--       (pflegte bisher niemand) und created_at, sperrt für Clients das Löschen und das Umhängen auf
--       einen anderen Patienten oder Inhaber. Serverseitige Wege behalten ihre Werte.
--     - Tabelle patient_notes_historie: jede überschriebene Fassung (Text, Verfasser, Zeitpunkt) plus wer
--       sie wann ersetzt hat (auth.uid(); NULL = serverseitig). Geschrieben nur vom Trigger (SECURITY DEFINER), Clients nur lesen (gleicher
--       Kreis wie patient_notes: Inhaber:in und Team derselben Praxis). Kein business_id, damit keine
--       Wechselwirkung mit 0153/0164 (0164 prüft patient_notes schon).
--
-- (C) leads: Ein Patient-DELETE kaskadiert auf Behandlungsdokumentation und Belege mit Aufbewahrungsfrist
--     (patient_notes, pat_fussbefund, messreihen: 10 Jahre; zuzahlung_befreiung 8, zuzahlung_guthaben 10)
--     und setzt prescriptions.patient_id auf NULL. Für Clients gesperrt, sobald davon etwas existiert
--     (PATIENT_HAT_DOKUMENTATION). Andere Bezüge (physio_befunde, patient_dokumente, therapieberichte,
--     anamnese_beschwerden RESTRICT; anamnese, ueberweisungen, invoices NO ACTION) blockieren schon.
--     SECURITY DEFINER, damit RLS des Teams keine Zeile verbirgt. Das Rückgängigmachen eines
--     Patientenimports (frische Patienten ohne Dokumentation) funktioniert weiter.
--
-- Nicht Teil dieser Migration (eigene Karten): Direktes Löschen in messreihen und zuzahlung_befreiung
-- durch Clients (gleiche Lücke wie hier, andere Tabellen); Storno mit Grund für Fußbefunde (Phase F).

-- ── (A) pat_fussbefund ───────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pat_fussbefund_schutz()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF current_setting('role') NOT IN ('authenticated', 'anon')
    AND session_user NOT IN ('authenticated', 'anon') THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'DOKUMENTATION_UNLOESCHBAR' USING ERRCODE = '42501';
  END IF;

  -- Einzige erlaubte Änderung: die Versionierung wählt die Vorversion ab.
  IF pg_trigger_depth() > 1
    AND OLD.ist_aktuell AND NOT NEW.ist_aktuell
    AND (to_jsonb(NEW) - 'ist_aktuell') = (to_jsonb(OLD) - 'ist_aktuell') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'DOKUMENTATION_UNVERAENDERBAR' USING ERRCODE = '42501';
END;
$function$;

REVOKE ALL ON FUNCTION public.pat_fussbefund_schutz() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pat_fussbefund_schutz() FROM anon;
REVOKE ALL ON FUNCTION public.pat_fussbefund_schutz() FROM authenticated;

DROP TRIGGER IF EXISTS pat_fussbefund_schutz_trg ON public.pat_fussbefund;
CREATE TRIGGER pat_fussbefund_schutz_trg
  BEFORE UPDATE OR DELETE ON public.pat_fussbefund
  FOR EACH ROW EXECUTE FUNCTION public.pat_fussbefund_schutz();

-- ── (B) patient_notes ────────────────────────────────────────────────────────────────────
ALTER TABLE public.patient_notes ADD COLUMN IF NOT EXISTS geaendert_von uuid;
COMMENT ON COLUMN public.patient_notes.geaendert_von IS
  'Wer zuletzt geschrieben hat (auth.uid(), vom Trigger patient_notes_schutz gesetzt). Bewusst ohne Fremdschluessel. 0165.';

CREATE TABLE IF NOT EXISTS public.patient_notes_historie (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  note_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  lead_id uuid NOT NULL,
  doctor_notes text,
  therapist_notes text,
  ai_summary text,
  status text,
  geaendert_von uuid,
  geaendert_am timestamp with time zone,
  ersetzt_von uuid,
  ersetzt_am timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT patient_notes_historie_pkey PRIMARY KEY (id),
  CONSTRAINT patient_notes_historie_note_id_fkey FOREIGN KEY (note_id) REFERENCES public.patient_notes(id) ON DELETE CASCADE,
  CONSTRAINT patient_notes_historie_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES public.leads(id) ON DELETE CASCADE,
  CONSTRAINT patient_notes_historie_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES auth.users(id)
);
COMMENT ON TABLE public.patient_notes_historie IS
  'Ueberschriebene Fassungen von patient_notes (§ 630f Abs. 1 S. 2 BGB). Nur der Trigger patient_notes_historie_schreiben schreibt; Clients lesen. 0165.';
COMMENT ON COLUMN public.patient_notes_historie.geaendert_von IS 'Verfasser:in dieser Fassung (patient_notes.geaendert_von zum Zeitpunkt der Fassung).';
COMMENT ON COLUMN public.patient_notes_historie.geaendert_am IS 'Zeitpunkt dieser Fassung (patient_notes.updated_at).';
COMMENT ON COLUMN public.patient_notes_historie.ersetzt_von IS 'Wer die Fassung ueberschrieben hat.';
COMMENT ON COLUMN public.patient_notes_historie.ersetzt_am IS 'Wann die Fassung ueberschrieben wurde.';

-- Liest die Akte je Patient, dient der Kaskade von leads und der Pruefung in (C).
CREATE INDEX IF NOT EXISTS patient_notes_historie_lead_idx
  ON public.patient_notes_historie USING btree (lead_id, ersetzt_am);

ALTER TABLE public.patient_notes_historie ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.patient_notes_historie FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.patient_notes_historie FROM authenticated;
-- Lesen ausdrücklich, nicht über Default-Privileges (onprem 08.12.2026, wie 0163).
GRANT SELECT ON TABLE public.patient_notes_historie TO authenticated;

DROP POLICY IF EXISTS patient_notes_historie_lesen ON public.patient_notes_historie;
CREATE POLICY patient_notes_historie_lesen ON public.patient_notes_historie
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (
    owner_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles p
               WHERE p.id = auth.uid() AND p.owner_id = patient_notes_historie.owner_id)
  );

CREATE OR REPLACE FUNCTION public.patient_notes_schutz()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_client boolean := current_setting('role') IN ('authenticated', 'anon')
                      OR session_user IN ('authenticated', 'anon');
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF v_client THEN
      RAISE EXCEPTION 'DOKUMENTATION_UNLOESCHBAR' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND v_client
    AND (NEW.lead_id IS DISTINCT FROM OLD.lead_id OR NEW.owner_id IS DISTINCT FROM OLD.owner_id) THEN
    RAISE EXCEPTION 'DOKUMENTATION_UNVERAENDERBAR' USING ERRCODE = '42501';
  END IF;

  -- Nur für Clients: Verfasser und Zeitpunkte setzt die Datenbank, nicht der Browser.
  -- Serverseitige Wege (Datenübernahme, Wiederherstellung) behalten ihre Werte.
  IF v_client THEN
    NEW.geaendert_von := auth.uid();
    NEW.updated_at := now();
    IF TG_OP = 'INSERT' THEN
      NEW.created_at := now();
    ELSE
      NEW.created_at := OLD.created_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.patient_notes_schutz() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.patient_notes_schutz() FROM anon;
REVOKE ALL ON FUNCTION public.patient_notes_schutz() FROM authenticated;

DROP TRIGGER IF EXISTS patient_notes_schutz_trg ON public.patient_notes;
CREATE TRIGGER patient_notes_schutz_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.patient_notes
  FOR EACH ROW EXECUTE FUNCTION public.patient_notes_schutz();

CREATE OR REPLACE FUNCTION public.patient_notes_historie_schreiben()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  INSERT INTO public.patient_notes_historie
    (note_id, owner_id, lead_id, doctor_notes, therapist_notes, ai_summary, status,
     geaendert_von, geaendert_am, ersetzt_von, ersetzt_am)
  VALUES
    (OLD.id, OLD.owner_id, OLD.lead_id, OLD.doctor_notes, OLD.therapist_notes, OLD.ai_summary, OLD.status,
     OLD.geaendert_von, OLD.updated_at, auth.uid(), now());
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.patient_notes_historie_schreiben() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.patient_notes_historie_schreiben() FROM anon;
REVOKE ALL ON FUNCTION public.patient_notes_historie_schreiben() FROM authenticated;

DROP TRIGGER IF EXISTS patient_notes_historie_trg ON public.patient_notes;
CREATE TRIGGER patient_notes_historie_trg
  AFTER UPDATE ON public.patient_notes
  FOR EACH ROW
  WHEN (OLD.doctor_notes IS DISTINCT FROM NEW.doctor_notes
     OR OLD.therapist_notes IS DISTINCT FROM NEW.therapist_notes
     OR OLD.ai_summary IS DISTINCT FROM NEW.ai_summary)
  EXECUTE FUNCTION public.patient_notes_historie_schreiben();

-- ── (C) leads ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.leads_dokumentation_schutz()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF current_setting('role') NOT IN ('authenticated', 'anon')
    AND session_user NOT IN ('authenticated', 'anon') THEN
    RETURN OLD;
  END IF;

  IF EXISTS (SELECT 1 FROM public.patient_notes WHERE owner_id = OLD.owner_id AND lead_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.patient_notes_historie WHERE lead_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.pat_fussbefund WHERE lead_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.messreihen WHERE lead_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.zuzahlung_befreiung WHERE patient_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.zuzahlung_guthaben WHERE patient_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.prescriptions WHERE patient_id = OLD.id) THEN
    RAISE EXCEPTION 'PATIENT_HAT_DOKUMENTATION' USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$function$;

REVOKE ALL ON FUNCTION public.leads_dokumentation_schutz() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.leads_dokumentation_schutz() FROM anon;
REVOKE ALL ON FUNCTION public.leads_dokumentation_schutz() FROM authenticated;

DROP TRIGGER IF EXISTS leads_dokumentation_schutz_trg ON public.leads;
CREATE TRIGGER leads_dokumentation_schutz_trg
  BEFORE DELETE ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.leads_dokumentation_schutz();
