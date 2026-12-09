-- 0166_messreihen_befreiung_schutz.sql
-- SaaS: angewandt 09.12.2026 (Management-API, Melih-GO; Ledger 20261209005150)
-- DSGVO-Gesamtaudit 08.12.2026, Befund B-02b (Ops #391): gleiche Lücke wie B-02 (0165), andere Tabellen.
-- Zuschnitt db-ustasi (08.12.2026). Additiv; SaaS und Box. Nichts umbenannt oder gelöscht
-- (:beta/:stable laufen parallel). Gesperrt wird nur für Client-Rollen (authenticated/anon, Browser über
-- PostgREST). service_role (DSGVO-Löschung nach Fristablauf, api-backend/dsgvo/loeschen.js) und der
-- Datenbankeigentümer sind nicht betroffen (Rollenprüfung wie 0165).
--
-- (A) messreihen — Behandlungsdokumentation (§ 630f BGB, 10 Jahre). Bisher korrigierte die Oberfläche eine
--     falsche Messung durch Löschen und Neuanlegen. Neu: Storno statt Löschen.
--     - Spalten storniert_am / storniert_von / storno_grund. Ein Storno ist einmalig, Grund Pflicht;
--       Zeitpunkt und Verfasser setzt die Datenbank. Danach ist die Zeile unveränderlich.
--     - Clients: kein DELETE (DOKUMENTATION_UNLOESCHBAR), kein UPDATE außer Storno
--       (DOKUMENTATION_UNVERAENDERBAR). Ausnahme: Fremdschlüssel ON DELETE SET NULL (prescription_id,
--       befund_id), wenn eine noch nicht abgerechnete Verordnung bzw. ein Befund gelöscht wird — das
--       läuft innerhalb eines RI-Triggers (pg_trigger_depth() > 1) und setzt nur diese Spalten auf NULL.
--     - Beim Einfügen durch Clients sind die Storno-Spalten leer (kein vorgetäuschtes Storno).
--     Leser (Liste/Grafik, Physio-Befund, Therapiebericht) blenden stornierte Messungen aus.
--
-- (B) zuzahlung_befreiung — Beleg (8 Jahre, klassifikation.js). Eine Storno-Zeile passt nicht, weil
--     UNIQUE (patient_id, jahr) das Jahr belegen würde und der upsert der Oberfläche daran hängt. Deshalb
--     wie patient_notes (0165): Löschen gesperrt, Ändern erlaubt, jede alte Fassung in eine Historie.
--     - „Entfernen“ wird „Aufheben“: aufgehoben_am / aufgehoben_von / aufgehoben_grund (Grund Pflicht).
--       Ein erneutes Speichern (upsert) für dasselbe Jahr hebt das Aufheben wieder auf.
--     - geaendert_von: wer zuletzt geschrieben hat (auth.uid(), vom Trigger gesetzt, ohne Fremdschlüssel).
--     - Clients: kein DELETE (BELEG_UNLOESCHBAR), kein Umhängen auf andere Praxis/anderen Patienten
--       (BELEG_UNVERAENDERBAR).
--     - Historie zuzahlung_befreiung_historie: geschrieben nur vom Trigger (SECURITY DEFINER), Clients
--       lesen (gleicher Kreis wie zuzahlung_befreiung: Inhaber:in und Team derselben Praxis).
--     - fn_is_patient_befreit zählt aufgehobene Befreiungen nicht mehr. Der Trigger
--       trg_befreiung_backfill_prescriptions feuert schon bei UPDATE und rechnet nicht abgerechnete
--       Verordnungen neu; abgerechnete (§ 302) bleiben festgeschrieben.

-- ── (A) messreihen ───────────────────────────────────────────────────────────────────────
ALTER TABLE public.messreihen ADD COLUMN IF NOT EXISTS storniert_am timestamp with time zone;
ALTER TABLE public.messreihen ADD COLUMN IF NOT EXISTS storniert_von uuid;
ALTER TABLE public.messreihen ADD COLUMN IF NOT EXISTS storno_grund text;
COMMENT ON COLUMN public.messreihen.storniert_am IS
  'Storno statt Loeschen (§ 630f BGB): Zeitpunkt, von der Datenbank gesetzt. NULL = gueltige Messung. 0166.';
COMMENT ON COLUMN public.messreihen.storniert_von IS 'Wer storniert hat (auth.uid()), bewusst ohne Fremdschluessel. 0166.';
COMMENT ON COLUMN public.messreihen.storno_grund IS 'Pflichtangabe beim Storno. 0166.';

CREATE OR REPLACE FUNCTION public.messreihen_schutz()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_client boolean := current_setting('role') IN ('authenticated', 'anon')
                      OR session_user IN ('authenticated', 'anon');
BEGIN
  IF NOT v_client THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'DOKUMENTATION_UNLOESCHBAR' USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.storniert_am := NULL;
    NEW.storniert_von := NULL;
    NEW.storno_grund := NULL;
    RETURN NEW;
  END IF;

  -- Fremdschlüssel ON DELETE SET NULL (Verordnung oder Befund gelöscht): nur diese Spalten werden NULL.
  IF pg_trigger_depth() > 1
    AND (to_jsonb(NEW) - 'prescription_id' - 'befund_id') = (to_jsonb(OLD) - 'prescription_id' - 'befund_id')
    AND (NEW.prescription_id IS NULL OR NEW.prescription_id = OLD.prescription_id)
    AND (NEW.befund_id IS NULL OR NEW.befund_id = OLD.befund_id) THEN
    RETURN NEW;
  END IF;

  -- Storno: einmalig, mit Grund, nur die drei Storno-Spalten.
  IF OLD.storniert_am IS NULL AND NEW.storniert_am IS NOT NULL
    AND (to_jsonb(NEW) - 'storniert_am' - 'storniert_von' - 'storno_grund')
      = (to_jsonb(OLD) - 'storniert_am' - 'storniert_von' - 'storno_grund') THEN
    IF length(btrim(coalesce(NEW.storno_grund, ''))) < 3 THEN
      RAISE EXCEPTION 'STORNO_GRUND_FEHLT' USING ERRCODE = '23514';
    END IF;
    NEW.storniert_am := now();
    NEW.storniert_von := auth.uid();
    NEW.storno_grund := btrim(NEW.storno_grund);
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'DOKUMENTATION_UNVERAENDERBAR' USING ERRCODE = '42501';
END;
$function$;

REVOKE ALL ON FUNCTION public.messreihen_schutz() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.messreihen_schutz() FROM anon;
REVOKE ALL ON FUNCTION public.messreihen_schutz() FROM authenticated;

DROP TRIGGER IF EXISTS messreihen_schutz_trg ON public.messreihen;
CREATE TRIGGER messreihen_schutz_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.messreihen
  FOR EACH ROW EXECUTE FUNCTION public.messreihen_schutz();

-- ── (B) zuzahlung_befreiung ──────────────────────────────────────────────────────────────
ALTER TABLE public.zuzahlung_befreiung ADD COLUMN IF NOT EXISTS aufgehoben_am timestamp with time zone;
ALTER TABLE public.zuzahlung_befreiung ADD COLUMN IF NOT EXISTS aufgehoben_von uuid;
ALTER TABLE public.zuzahlung_befreiung ADD COLUMN IF NOT EXISTS aufgehoben_grund text;
ALTER TABLE public.zuzahlung_befreiung ADD COLUMN IF NOT EXISTS geaendert_von uuid;
COMMENT ON COLUMN public.zuzahlung_befreiung.aufgehoben_am IS
  'Aufheben statt Loeschen (Beleg, 8 Jahre): Zeitpunkt, von der Datenbank gesetzt. NULL = gueltig. 0166.';
COMMENT ON COLUMN public.zuzahlung_befreiung.aufgehoben_von IS 'Wer aufgehoben hat (auth.uid()), ohne Fremdschluessel. 0166.';
COMMENT ON COLUMN public.zuzahlung_befreiung.aufgehoben_grund IS 'Pflichtangabe beim Aufheben. 0166.';
COMMENT ON COLUMN public.zuzahlung_befreiung.geaendert_von IS
  'Wer zuletzt geschrieben hat (auth.uid(), vom Trigger zuzahlung_befreiung_schutz gesetzt), ohne Fremdschluessel. 0166.';

CREATE TABLE IF NOT EXISTS public.zuzahlung_befreiung_historie (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  befreiung_id bigint NOT NULL,
  owner_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  business_id uuid,
  jahr integer,
  befreit_ab date,
  befreit_bis date,
  nachweis_art text,
  notiz text,
  beleg_url text,
  aufgehoben_am timestamp with time zone,
  aufgehoben_von uuid,
  aufgehoben_grund text,
  geaendert_von uuid,
  ersetzt_von uuid,
  ersetzt_am timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT zuzahlung_befreiung_historie_pkey PRIMARY KEY (id),
  CONSTRAINT zuzahlung_befreiung_historie_befreiung_id_fkey FOREIGN KEY (befreiung_id)
    REFERENCES public.zuzahlung_befreiung(id) ON DELETE CASCADE,
  CONSTRAINT zuzahlung_befreiung_historie_patient_id_fkey FOREIGN KEY (patient_id)
    REFERENCES public.leads(id) ON DELETE CASCADE,
  CONSTRAINT zuzahlung_befreiung_historie_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES auth.users(id)
);
COMMENT ON TABLE public.zuzahlung_befreiung_historie IS
  'Ueberschriebene Fassungen von zuzahlung_befreiung (Beleg). Nur der Trigger zuzahlung_befreiung_historie_schreiben schreibt; Clients lesen. 0166.';
COMMENT ON COLUMN public.zuzahlung_befreiung_historie.geaendert_von IS 'Wer diese Fassung geschrieben hatte.';
COMMENT ON COLUMN public.zuzahlung_befreiung_historie.ersetzt_von IS 'Wer die Fassung ueberschrieben hat.';
COMMENT ON COLUMN public.zuzahlung_befreiung_historie.ersetzt_am IS 'Wann die Fassung ueberschrieben wurde.';

-- Liest die Akte je Patient und dient der Kaskade von leads.
CREATE INDEX IF NOT EXISTS zuzahlung_befreiung_historie_patient_idx
  ON public.zuzahlung_befreiung_historie USING btree (patient_id, ersetzt_am);

ALTER TABLE public.zuzahlung_befreiung_historie ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.zuzahlung_befreiung_historie FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.zuzahlung_befreiung_historie FROM authenticated;
-- Lesen ausdrücklich, nicht über Default-Privileges (wie 0163/0165).
GRANT SELECT ON TABLE public.zuzahlung_befreiung_historie TO authenticated;

DROP POLICY IF EXISTS zuzahlung_befreiung_historie_lesen ON public.zuzahlung_befreiung_historie;
CREATE POLICY zuzahlung_befreiung_historie_lesen ON public.zuzahlung_befreiung_historie
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (
    owner_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles p
               WHERE p.id = auth.uid() AND p.owner_id = zuzahlung_befreiung_historie.owner_id)
  );

CREATE OR REPLACE FUNCTION public.zuzahlung_befreiung_schutz()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_client boolean := current_setting('role') IN ('authenticated', 'anon')
                      OR session_user IN ('authenticated', 'anon');
BEGIN
  IF NOT v_client THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'BELEG_UNLOESCHBAR' USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'UPDATE'
    AND (NEW.patient_id IS DISTINCT FROM OLD.patient_id OR NEW.owner_id IS DISTINCT FROM OLD.owner_id) THEN
    RAISE EXCEPTION 'BELEG_UNVERAENDERBAR' USING ERRCODE = '42501';
  END IF;

  NEW.geaendert_von := auth.uid();

  IF NEW.aufgehoben_am IS NULL THEN
    -- gültig (neu, korrigiert oder durch erneutes Speichern wieder in Kraft)
    NEW.aufgehoben_von := NULL;
    NEW.aufgehoben_grund := NULL;
  ELSIF TG_OP = 'INSERT' THEN
    NEW.aufgehoben_am := NULL;
    NEW.aufgehoben_von := NULL;
    NEW.aufgehoben_grund := NULL;
  ELSIF OLD.aufgehoben_am IS NULL THEN
    IF length(btrim(coalesce(NEW.aufgehoben_grund, ''))) < 3 THEN
      RAISE EXCEPTION 'AUFHEBUNG_GRUND_FEHLT' USING ERRCODE = '23514';
    END IF;
    NEW.aufgehoben_am := now();
    NEW.aufgehoben_von := auth.uid();
    NEW.aufgehoben_grund := btrim(NEW.aufgehoben_grund);
  ELSE
    -- bereits aufgehoben: Zeitpunkt und Verfasser bleiben
    NEW.aufgehoben_am := OLD.aufgehoben_am;
    NEW.aufgehoben_von := OLD.aufgehoben_von;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.zuzahlung_befreiung_schutz() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.zuzahlung_befreiung_schutz() FROM anon;
REVOKE ALL ON FUNCTION public.zuzahlung_befreiung_schutz() FROM authenticated;

DROP TRIGGER IF EXISTS zuzahlung_befreiung_schutz_trg ON public.zuzahlung_befreiung;
CREATE TRIGGER zuzahlung_befreiung_schutz_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.zuzahlung_befreiung
  FOR EACH ROW EXECUTE FUNCTION public.zuzahlung_befreiung_schutz();

CREATE OR REPLACE FUNCTION public.zuzahlung_befreiung_historie_schreiben()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  INSERT INTO public.zuzahlung_befreiung_historie
    (befreiung_id, owner_id, patient_id, business_id, jahr, befreit_ab, befreit_bis, nachweis_art, notiz,
     beleg_url, aufgehoben_am, aufgehoben_von, aufgehoben_grund, geaendert_von, ersetzt_von, ersetzt_am)
  VALUES
    (OLD.id, OLD.owner_id, OLD.patient_id, OLD.business_id, OLD.jahr, OLD.befreit_ab, OLD.befreit_bis,
     OLD.nachweis_art, OLD.notiz, OLD.beleg_url, OLD.aufgehoben_am, OLD.aufgehoben_von, OLD.aufgehoben_grund,
     OLD.geaendert_von, auth.uid(), now());
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.zuzahlung_befreiung_historie_schreiben() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.zuzahlung_befreiung_historie_schreiben() FROM anon;
REVOKE ALL ON FUNCTION public.zuzahlung_befreiung_historie_schreiben() FROM authenticated;

DROP TRIGGER IF EXISTS zuzahlung_befreiung_historie_trg ON public.zuzahlung_befreiung;
CREATE TRIGGER zuzahlung_befreiung_historie_trg
  AFTER UPDATE ON public.zuzahlung_befreiung
  FOR EACH ROW
  WHEN (OLD.jahr IS DISTINCT FROM NEW.jahr
     OR OLD.befreit_ab IS DISTINCT FROM NEW.befreit_ab
     OR OLD.befreit_bis IS DISTINCT FROM NEW.befreit_bis
     OR OLD.nachweis_art IS DISTINCT FROM NEW.nachweis_art
     OR OLD.notiz IS DISTINCT FROM NEW.notiz
     OR OLD.beleg_url IS DISTINCT FROM NEW.beleg_url
     OR OLD.aufgehoben_am IS DISTINCT FROM NEW.aufgehoben_am)
  EXECUTE FUNCTION public.zuzahlung_befreiung_historie_schreiben();

-- Aufgehobene Befreiungen zählen nicht (gleiche Signatur, Sprache, search_path; ACLs bleiben).
CREATE OR REPLACE FUNCTION public.fn_is_patient_befreit(p_patient_id uuid, p_datum date)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM zuzahlung_befreiung
    WHERE patient_id = p_patient_id
      AND aufgehoben_am IS NULL
      AND befreit_ab <= p_datum
      AND (befreit_bis IS NULL OR befreit_bis >= p_datum)
  );
$function$;
