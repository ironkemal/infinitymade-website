-- 0196_ergo_befund_schiene_ort.sql — Befund je Fachbereich, Angaben zu Schiene, Behandlungsort und Unterschrift
-- SaaS: angewandt 29.12.2026
-- Test: db/tests/0196_ergo_befund_schiene_ort.test.sql
-- Nur neue Spalten: Altzeilen bleiben unverändert, alte Programmstände laufen weiter. RLS/GRANT gelten tabellenweit.
-- ZAEHLER: +1 Funktion, +1 Trigger

-- 1. Befund: ein Topf für alle Bereiche. Werte wie anamnese.fachbereich (nicht 'stimme').
ALTER TABLE public.physio_befunde ADD COLUMN IF NOT EXISTS fachbereich text NOT NULL DEFAULT 'physio'
  CONSTRAINT physio_befunde_fachbereich_check CHECK (fachbereich IN ('physio','ergo','logo'));
COMMENT ON COLUMN public.physio_befunde.fachbereich IS
  'physio | ergo | logo. Der Tabellenname ist historisch. Jeder Leser filtert hierauf.';
-- Bestehende Funktion, zwei Änderungen: Eine neue Fassung darf den Bereich nicht wechseln, und die Sperre steht vor der Prüfung.
CREATE OR REPLACE FUNCTION public.physio_befunde_versionieren()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_max integer;
BEGIN
  -- Zuerst sperren, dann prüfen, Schlüssel nur eintrag_id: sonst sehen zwei gleichzeitige erste
  -- Fassungen einander nicht und kommen beide durch.
  PERFORM pg_advisory_xact_lock(hashtext('physio_befunde'), hashtext(NEW.eintrag_id::text));
  IF EXISTS (
    SELECT 1 FROM public.physio_befunde
     WHERE eintrag_id = NEW.eintrag_id
       AND (owner_id IS DISTINCT FROM NEW.owner_id OR lead_id IS DISTINCT FROM NEW.lead_id
            OR fachbereich IS DISTINCT FROM NEW.fachbereich)
  ) THEN
    RAISE EXCEPTION 'physio_befunde: eintrag_id gehoert bereits zu anderem Mandanten, Patienten oder Fachbereich'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT max(version) INTO v_max FROM public.physio_befunde
   WHERE owner_id = NEW.owner_id AND eintrag_id = NEW.eintrag_id;
  NEW.version := coalesce(v_max, 0) + 1;
  IF v_max IS NOT NULL THEN
    UPDATE public.physio_befunde SET ist_aktuell = false
     WHERE owner_id = NEW.owner_id AND eintrag_id = NEW.eintrag_id AND ist_aktuell;
  END IF;
  NEW.ist_aktuell := true;
  NEW.created_at  := now();
  NEW.created_by  := coalesce(auth.uid(), NEW.created_by);
  RETURN NEW;
END;
$function$;

-- 3., 4., 6. Angaben an der Verordnung. NULL = Altbestand bzw. nicht erfasst, sperrt nichts.
ALTER TABLE public.prescriptions
  ADD COLUMN IF NOT EXISTS therapieplan jsonb CONSTRAINT prescriptions_therapieplan_check
    CHECK (therapieplan IS NULL OR (jsonb_typeof(therapieplan) = 'object' AND length(therapieplan::text) <= 10000)),
  ADD COLUMN IF NOT EXISTS schienen jsonb CONSTRAINT prescriptions_schienen_check
    CHECK (schienen IS NULL OR CASE WHEN jsonb_typeof(schienen) = 'array' THEN
      jsonb_array_length(schienen) <= 5 AND length(schienen::text) <= 20000
      AND NOT jsonb_path_exists(schienen, '$[*] ? (@.type() != "object")')
      AND NOT jsonb_path_exists(schienen, '$[*].betrag_cent ? (@.type() != "number")')
      AND NOT jsonb_path_exists(schienen, '$[*].betrag_cent ? (@ < 1 || @ > 1000000 || @ != @.floor())')
      ELSE false END),
  ADD COLUMN IF NOT EXISTS verordner_art text CONSTRAINT prescriptions_verordner_art_check
    CHECK (verordner_art IN ('arzt','zahnarzt','psychotherapeut')),
  ADD COLUMN IF NOT EXISTS vorbehandlung_extern boolean;
COMMENT ON COLUMN public.prescriptions.therapieplan IS
  'Nur Blanko: {am, frequenz, zeilen:[{heilmittel_index, termine, intervalle_je_termin}]}. Geplant, nie Abrechnungsmenge.';
COMMENT ON COLUMN public.prescriptions.schienen IS
  'Je Schiene {art, koerperteil, seite, material, minuten, betrag_cent, abgegeben_am}. Rechnungsgrundlage. Produktangaben (Charge, CE, Kontrolle) stehen im Ergo-Befund.';
COMMENT ON COLUMN public.prescriptions.verordner_art IS 'arzt | zahnarzt | psychotherapeut. NULL = nicht erfasst. Zulässigkeit je Bereich prüft das Backend.';
COMMENT ON COLUMN public.prescriptions.vorbehandlung_extern IS
  'Antwort auf „Schon Behandlungen erbracht?“. true = Abrechnung hier gestoppt, NULL = nicht gefragt.';
-- Eigener Trigger, damit prescriptions_festschreibung (Logo 0201) nicht doppelt ersetzt wird.
CREATE OR REPLACE FUNCTION public.prescriptions_zusatz_festschreibung()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF (OLD.belegnummer IS NOT NULL OR OLD.extern_abgerechnet_am IS NOT NULL)
     AND (NEW.therapieplan, NEW.schienen, NEW.verordner_art, NEW.vorbehandlung_extern)
         IS DISTINCT FROM (OLD.therapieplan, OLD.schienen, OLD.verordner_art, OLD.vorbehandlung_extern) THEN
    RAISE EXCEPTION 'Abgerechnete Verordnung ist festgeschrieben (GoBD, § 302 SGB V).';
  END IF;
  RETURN NEW;
END;
$function$;
ALTER FUNCTION public.prescriptions_zusatz_festschreibung() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.prescriptions_zusatz_festschreibung() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS prescriptions_zusatz_festschreibung_trg ON public.prescriptions;
CREATE TRIGGER prescriptions_zusatz_festschreibung_trg
  BEFORE UPDATE OF therapieplan, schienen, verordner_art, vorbehandlung_extern ON public.prescriptions
  FOR EACH ROW EXECUTE FUNCTION public.prescriptions_zusatz_festschreibung();

-- 5. Behandlungsort. Ansprechpartner und Telefon stehen in patient_bezugspersonen (0197).
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS behandlungsort text
  CONSTRAINT leads_behandlungsort_check CHECK (length(behandlungsort) <= 300);
COMMENT ON COLUMN public.leads.behandlungsort IS
  'Abweichender Ort (Heim, Kita, Schule) als Freitext. NULL = Praxis oder Wohnadresse. Keine Personen, kein Telefon.';

-- 7. Wer hat den Termin bestätigt (gemeinsam mit Logo S10). Original bleibt das Papier.
ALTER TABLE public.prescription_sessions
  ADD COLUMN IF NOT EXISTS unterschrift_durch text CONSTRAINT prescription_sessions_unterschrift_durch_check
    CHECK (unterschrift_durch IN ('patient','vertretung','betreuungsperson')),
  ADD COLUMN IF NOT EXISTS unterschrift_name text CONSTRAINT prescription_sessions_unterschrift_name_check
    CHECK (length(unterschrift_name) <= 120);
COMMENT ON COLUMN public.prescription_sessions.unterschrift_durch IS
  'Vermerk zur Papierunterschrift: patient | vertretung (gesetzlich) | betreuungsperson. NULL = nicht erfasst. Praxis ist bewusst nicht wählbar.';

NOTIFY pgrst, 'reload schema';
