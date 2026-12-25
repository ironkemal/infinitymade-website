-- 0194_rechnung_zahlungsziel.sql — Zahlungsziel für Privatrechnungen, Mahnung zur Rechnung (Freigabe Kemal 25.12.2026)
-- SaaS: angewandt 25.12.2026 (MCP, Ledger 20261225135040; Funktionen, CHECK, FK und Indizes live gegen die Datei geprüft)
-- WAS: 1) invoices.faellig_am = Ausstellungstag + 14 Kalendertage (Sa/So -> Montag, § 193 BGB), gesetzt nur von der DB beim Abschluss
--         und danach festgeschrieben. Nur privat und selbstzahler; BG, Kassen-/Zuzahlungsbelege und Gegenbelege bleiben NULL.
--      2) mahnungen.invoice_id als dritte mögliche Quelle.
-- ALTBELEGE bleiben NULL: Das gespeicherte Ziel fehlt, sie werden nie automatisch als überfällig gezeigt (wie 0081, legal-de 25.12.2026).
-- FK mit owner_id: Der Inhaber schreibt mahnungen auch im Browser; so kann eine Mahnung nie an einer fremden Rechnung hängen.
-- RESTRICT: Mahnungen sind Geschäftsbriefe (6 Jahre), CASCADE würde sie mitlöschen.
-- ZAEHLER: +1 Funktion, +1 Trigger, +2 Indizes.
-- BOX: nur additiv, neuer CHECK ist eine Obermenge. Vorprüfung: db-ustasi, onprem, legal-de 25.12.2026.
ALTER TABLE public.invoices ADD COLUMN faellig_am date;
COMMENT ON COLUMN public.invoices.faellig_am IS
  'Zahlungsziel (0194): beim Abschluss von der DB gesetzt, danach unveränderlich. Nur privat/selbstzahler. NULL = Entwurf, andere Belegart oder Altbeleg; dann keine Mahnung.';

-- Name absichtlich hinter trg_invoice_nummer (alphabetische Reihenfolge): Erst dort entsteht das Ausstellungsdatum.
CREATE FUNCTION public.invoice_zahlungsziel()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  -- Ausgestellte Belege schützt invoice_festschreibung.
  IF TG_OP = 'UPDATE' AND COALESCE(OLD.status, 'draft') <> 'draft' THEN
    RETURN NEW;
  END IF;
  -- Werte des Aufrufers zählen nie.
  NEW.faellig_am := NULL;
  IF TG_OP = 'UPDATE' AND NEW.status IN ('sent', 'paid') AND NEW.storno_von IS NULL
     AND NEW.invoice_type IN ('privat', 'selbstzahler') THEN
    NEW.faellig_am := NEW.issued_at + 14;
    NEW.faellig_am := NEW.faellig_am + CASE EXTRACT(ISODOW FROM NEW.faellig_am)::int WHEN 6 THEN 2 WHEN 7 THEN 1 ELSE 0 END;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.invoice_zahlungsziel() FROM PUBLIC, anon, authenticated;
COMMENT ON FUNCTION public.invoice_zahlungsziel() IS '0194: setzt invoices.faellig_am beim Abschluss. Test: db/tests/0194_rechnung_zahlungsziel.test.sql.';
CREATE TRIGGER trg_invoice_zahlungsziel BEFORE INSERT OR UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.invoice_zahlungsziel();

-- Fassung aus 0179, neu ist nur die Zeile faellig_am.
CREATE OR REPLACE FUNCTION public.invoice_festschreibung()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' AND current_user IN ('authenticated', 'anon') THEN
      RAISE EXCEPTION 'Festgeschriebene Rechnung % kann nicht geloescht werden. Bitte stornieren.', OLD.invoice_number
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  -- 0078: Zuzahlungsbeleg (ZU). Form „OLD.x … NEW.x" absichtlich (Spiegeltest rechnung-festschreibung.test.js).
  IF NEW.invoice_type = 'zuzahlung' AND OLD.invoice_type IS DISTINCT FROM 'zuzahlung' THEN
    RAISE EXCEPTION 'Rechnung % kann nicht nachtraeglich zum Zuzahlungsbeleg werden.', OLD.invoice_number
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.invoice_type = 'zuzahlung' THEN
    IF OLD.status = 'cancelled' AND NEW.status IS DISTINCT FROM 'cancelled' THEN
      RAISE EXCEPTION 'Stornierter Zuzahlungsbeleg % bleibt storniert.', OLD.invoice_number
        USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.storno_von IS NOT NULL AND OLD.status IS DISTINCT FROM NEW.status THEN
      RAISE EXCEPTION 'Gegenbeleg % ist festgeschrieben (Status).', OLD.invoice_number
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled'
       AND NOT EXISTS (SELECT 1 FROM public.invoices g WHERE g.storno_von = OLD.id) THEN
      RAISE EXCEPTION 'Zuzahlungsbeleg % nur mit Gegenbeleg stornierbar.', OLD.invoice_number
        USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.storno_von IS DISTINCT FROM NEW.storno_von
       OR (NEW.prescription_id IS NOT NULL AND OLD.prescription_id IS DISTINCT FROM NEW.prescription_id) THEN
      RAISE EXCEPTION 'Zuzahlungsbeleg % kann nicht umgehaengt werden.', OLD.invoice_number
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF OLD.status = 'draft' THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'draft' THEN
    RAISE EXCEPTION 'Festgeschriebene Rechnung % kann nicht auf Entwurf zurueckgesetzt werden. Bitte stornieren und neu ausstellen.', OLD.invoice_number
      USING ERRCODE = 'check_violation';
  END IF;

  -- 0179 (K-1): GoBD-Storno-Regeln auch für alle regulären festgeschriebenen Rechnungen.
  -- Form „OLD.x … NEW.x" absichtlich (Spiegeltest module/rechnung-festschreibung.test.js).
  IF OLD.status = 'cancelled' AND NEW.status IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION 'Stornierte Rechnung % bleibt storniert.', OLD.invoice_number
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.storno_von IS NOT NULL AND OLD.status IS DISTINCT FROM NEW.status THEN
    RAISE EXCEPTION 'Gegenbeleg % ist festgeschrieben (Status).', OLD.invoice_number
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled'
     AND NOT EXISTS (SELECT 1 FROM public.invoices g WHERE g.storno_von = OLD.id) THEN
    RAISE EXCEPTION 'Rechnung % nur mit Gegenbeleg stornierbar.', OLD.invoice_number
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.storno_von IS DISTINCT FROM NEW.storno_von THEN
    RAISE EXCEPTION 'Rechnung %: Gegenbeleg-Verweis ist unveraenderlich.', OLD.invoice_number
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.line_items    IS DISTINCT FROM OLD.line_items
  OR NEW.subtotal      IS DISTINCT FROM OLD.subtotal
  OR NEW.total_patient IS DISTINCT FROM OLD.total_patient
  OR NEW.netto_gesamt  IS DISTINCT FROM OLD.netto_gesamt
  OR NEW.steuer_gesamt IS DISTINCT FROM OLD.steuer_gesamt
  OR NEW.brutto_gesamt IS DISTINCT FROM OLD.brutto_gesamt
  OR NEW.tax_summary   IS DISTINCT FROM OLD.tax_summary
  OR NEW.patient_id    IS DISTINCT FROM OLD.patient_id
  OR NEW.issued_at     IS DISTINCT FROM OLD.issued_at
  OR NEW.faellig_am    IS DISTINCT FROM OLD.faellig_am
  OR NEW.steuerhinweis_text IS DISTINCT FROM OLD.steuerhinweis_text
  OR NEW.steuernummer_snapshot IS DISTINCT FROM OLD.steuernummer_snapshot
  OR NEW.ust_id_snapshot       IS DISTINCT FROM OLD.ust_id_snapshot
  OR NEW.steuer_status         IS DISTINCT FROM OLD.steuer_status
  OR NEW.leistung_von          IS DISTINCT FROM OLD.leistung_von
  OR NEW.leistung_bis          IS DISTINCT FROM OLD.leistung_bis
  OR NEW.patient_name          IS DISTINCT FROM OLD.patient_name
  OR NEW.invoice_type          IS DISTINCT FROM OLD.invoice_type
  -- 0075: Aussteller/Empfänger wie gedruckt + Eigenanteil/Kassenzuzahlung direkt
  OR NEW.aussteller_snapshot   IS DISTINCT FROM OLD.aussteller_snapshot
  OR NEW.empfaenger_snapshot   IS DISTINCT FROM OLD.empfaenger_snapshot
  OR NEW.eigenanteil_pct       IS DISTINCT FROM OLD.eigenanteil_pct
  OR NEW.eigenanteil_eur       IS DISTINCT FROM OLD.eigenanteil_eur
  OR NEW.kassenzuzahlung       IS DISTINCT FROM OLD.kassenzuzahlung
  -- 0075: Nummer nur, wenn schon vergeben (eine fehlende Nummer darf einmalig gesetzt werden)
  OR (OLD.invoice_number IS NOT NULL AND NEW.invoice_number IS DISTINCT FROM OLD.invoice_number)
  OR (OLD.rechnung_nr    IS NOT NULL AND NEW.rechnung_nr    IS DISTINCT FROM OLD.rechnung_nr)
  THEN
    RAISE EXCEPTION 'Festgeschriebene Rechnung % kann inhaltlich nicht geaendert werden. Bitte stornieren und neu ausstellen.', OLD.invoice_number
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.invoice_festschreibung() FROM PUBLIC, anon, authenticated;

ALTER TABLE public.invoices ADD CONSTRAINT invoices_owner_id_id_key UNIQUE (owner_id, id);
ALTER TABLE public.mahnungen ADD COLUMN invoice_id uuid;
COMMENT ON COLUMN public.mahnungen.invoice_id IS 'Gemahnte Privat-/Selbstzahlerrechnung (0194). prescription_id bleibt dann NULL, auch wenn die Rechnung eine Verordnung hat.';
COMMENT ON COLUMN public.mahnungen.ausfallrechnung_id IS 'Gemahnte Ausfallrechnung. Genau eines von prescription_id / ausfallrechnung_id / invoice_id ist gesetzt (CHECK mahnungen_genau_eine_quelle).';
ALTER TABLE public.mahnungen ADD CONSTRAINT mahnungen_invoice_fkey
  FOREIGN KEY (owner_id, invoice_id) REFERENCES public.invoices(owner_id, id) ON DELETE RESTRICT;
CREATE INDEX idx_mahnungen_invoice ON public.mahnungen (invoice_id) WHERE invoice_id IS NOT NULL;
ALTER TABLE public.mahnungen DROP CONSTRAINT mahnungen_genau_eine_quelle;
ALTER TABLE public.mahnungen ADD CONSTRAINT mahnungen_genau_eine_quelle
  CHECK (num_nonnulls(prescription_id, ausfallrechnung_id, invoice_id) = 1);

NOTIFY pgrst, 'reload schema';
