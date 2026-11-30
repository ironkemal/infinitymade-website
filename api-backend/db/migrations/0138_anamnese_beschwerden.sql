-- 0138_anamnese_beschwerden.sql
-- SaaS: angewandt 30.11.2026 (Management-API, Melih-GO)
--
-- Zweck: Physio-Beschwerden (z. B. Knie links, Schulter rechts) einzeln speichern, mit eigenen Daten.
-- Warum eine eigene Tabelle: Der verworfene Weg (Liste in anamnese.felder) kopierte bei jeder Beschwerde
-- die ganze Anamnese. In der Simulation verschwand so bei gleichzeitigem Speichern eine neue Allergie
-- ohne Warnung aus dem gueltigen Stand. `anamnese` wird fuer eine Beschwerde nicht mehr geschrieben.
--
-- Modell: reines Ereignisprotokoll. Jede Angabe, Zuordnung und Statusaenderung ist eine eigene Zeile;
-- es gibt kein ist_aktuell, das ein zweiter Schreiber abloesen koennte. Der Stand wird beim Lesen
-- abgeleitet. Eine Berichtigung ist eine neue Zeile mit `ersetzt` (§ 630f BGB). `id` kommt vom Client:
-- erneutes Senden nach einem Netzfehler trifft denselben Primaerschluessel (23505) statt zu doppeln.
--
-- Mandantengrenze: Trigger OHNE SECURITY DEFINER sehen wegen RLS keine fremden Zeilen. `ersetzt` ist
-- deshalb ein zusammengesetzter FK (Mandant, Patient, Beschwerde, Zeile): FK-Pruefungen laufen ohne RLS,
-- und eine fremde Zeile liefert denselben Fehler wie eine nicht vorhandene.
-- Inhalte und Pflichtfelder prueft der Trigger: Verletzt eine Rolle ohne RLS (service_role, postgres)
-- ein CHECK oder NOT NULL, schreibt Postgres die ganze Zeile in Antwort und Log.
-- Abwaertskompatibel: nur neue Objekte.

CREATE TABLE public.anamnese_beschwerden (
  id            uuid NOT NULL,
  lfd           bigint GENERATED ALWAYS AS IDENTITY,
  owner_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  business_id   uuid REFERENCES public.businesses(id) ON DELETE SET NULL,
  lead_id       uuid NOT NULL REFERENCES public.leads(id) ON DELETE RESTRICT,
  beschwerde_id uuid NOT NULL,
  art           text NOT NULL,
  datum         date NOT NULL,
  daten         jsonb NOT NULL,
  ersetzt       uuid,
  quelle        text NOT NULL DEFAULT 'praxis',
  form_version  smallint NOT NULL DEFAULT 1,
  geprueft_am   timestamptz,
  geprueft_von  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by    uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT anamnese_beschwerden_pkey PRIMARY KEY (id),
  CONSTRAINT anamnese_beschwerden_bezug_uq UNIQUE (owner_id, lead_id, beschwerde_id, id),
  CONSTRAINT anamnese_beschwerden_ersetzt_fkey FOREIGN KEY (owner_id, lead_id, beschwerde_id, ersetzt)
    REFERENCES public.anamnese_beschwerden (owner_id, lead_id, beschwerde_id, id) ON DELETE RESTRICT
);

COMMENT ON TABLE public.anamnese_beschwerden IS
  'Physio-Beschwerden als unveraenderliches Ereignisprotokoll (angaben, zuordnung, status). Allgemeine Angaben bleiben in anamnese.';
COMMENT ON COLUMN public.anamnese_beschwerden.ersetzt IS
  'Berichtigte Zeile derselben Beschwerde; die alte bleibt erhalten (§ 630f BGB).';

CREATE INDEX idx_anamnese_beschwerden_patient ON public.anamnese_beschwerden (owner_id, lead_id, lfd);
CREATE INDEX idx_anamnese_beschwerden_lead ON public.anamnese_beschwerden (lead_id);
CREATE INDEX idx_anamnese_beschwerden_business ON public.anamnese_beschwerden (business_id);

CREATE FUNCTION public.anamnese_beschwerden_pruefen()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_owner   uuid;
  v_erlaubt text[];
  v_zahl    numeric;
BEGIN
  -- Vom Server, nie vom Client.
  NEW.created_at := now();
  NEW.created_by := coalesce(auth.uid(), NEW.created_by);

  -- Form vor Inhalt; keine Meldung nennt den Inhalt der Zeile. NULL zuerst: die Vergleiche unten waeren sonst NULL.
  IF num_nulls(NEW.id, NEW.owner_id, NEW.lead_id, NEW.beschwerde_id, NEW.art, NEW.datum, NEW.daten,
               NEW.quelle, NEW.form_version) > 0 THEN
    RAISE EXCEPTION 'anamnese_beschwerden: Pflichtfeld fehlt' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.art NOT IN ('angaben', 'zuordnung', 'status') THEN
    RAISE EXCEPTION 'anamnese_beschwerden: unbekannte Art' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.quelle NOT IN ('praxis', 'kiosk') OR (NEW.quelle = 'kiosk' AND NEW.art <> 'angaben') THEN
    RAISE EXCEPTION 'anamnese_beschwerden: Quelle nicht zulaessig' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.datum NOT BETWEEN '1900-01-01' AND (now() AT TIME ZONE 'Europe/Berlin')::date THEN
    RAISE EXCEPTION 'anamnese_beschwerden: Datum ungueltig oder in der Zukunft' USING ERRCODE = 'check_violation';
  END IF;
  IF jsonb_typeof(NEW.daten) IS DISTINCT FROM 'object' OR octet_length(NEW.daten::text) > 16384 THEN
    RAISE EXCEPTION 'anamnese_beschwerden: daten ungueltig oder zu gross' USING ERRCODE = 'check_violation';
  END IF;

  v_erlaubt := CASE NEW.art
    WHEN 'zuordnung' THEN ARRAY['region', 'seite', 'bezeichnung']
    WHEN 'status'    THEN ARRAY['status']
    ELSE ARRAY['hauptbeschwerde', 'beschwerde_seit', 'beschwerde_verlauf', 'schmerz_skala', 'schmerz_art',
               'diagnose', 'arzt_name', 'arzt_nummer', 'rezept_sitzungen'] END;
  IF NEW.daten = '{}'::jsonb OR EXISTS (
    SELECT 1 FROM jsonb_each(NEW.daten) AS e(schluessel, wert)
     WHERE NOT (e.schluessel = ANY (v_erlaubt))
        OR jsonb_typeof(e.wert) <> CASE WHEN e.schluessel IN ('schmerz_skala', 'rezept_sitzungen') THEN 'number' ELSE 'string' END
        OR (NEW.art = 'angaben' AND btrim(e.wert #>> '{}') = '')
  ) THEN
    RAISE EXCEPTION 'anamnese_beschwerden: daten enthalten leere, unbekannte oder falsch typisierte Felder'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.art = 'angaben' THEN
    v_zahl := (NEW.daten ->> 'schmerz_skala')::numeric;
    IF v_zahl IS NOT NULL AND (v_zahl <> trunc(v_zahl) OR v_zahl < 0 OR v_zahl > 10) THEN
      RAISE EXCEPTION 'anamnese_beschwerden: Schmerzwert ungueltig' USING ERRCODE = 'check_violation';
    END IF;
    v_zahl := (NEW.daten ->> 'rezept_sitzungen')::numeric;
    IF v_zahl IS NOT NULL AND (v_zahl <> trunc(v_zahl) OR v_zahl < 0 OR v_zahl > 999) THEN
      RAISE EXCEPTION 'anamnese_beschwerden: Rezept-Sitzungen ungueltig' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.daten ? 'beschwerde_verlauf'
       AND NEW.daten ->> 'beschwerde_verlauf' NOT IN ('konstant', 'zunehmend', 'abnehmend', 'wechselnd') THEN
      RAISE EXCEPTION 'anamnese_beschwerden: Verlauf ungueltig' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.art = 'zuordnung' THEN
    IF btrim(coalesce(NEW.daten ->> 'region', '')) = ''
       OR coalesce(NEW.daten ->> 'seite', '') NOT IN ('', 'links', 'rechts', 'beidseits') THEN
      RAISE EXCEPTION 'anamnese_beschwerden: Zuordnung ungueltig' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.daten ->> 'status' NOT IN ('aktiv', 'abgeschlossen') THEN
    RAISE EXCEPTION 'anamnese_beschwerden: Status ungueltig' USING ERRCODE = 'check_violation';
  END IF;

  -- Zugehoerigkeit: fremd und nicht vorhanden ergeben dieselbe Meldung.
  SELECT l.owner_id INTO v_owner FROM public.leads l WHERE l.id = NEW.lead_id;
  IF v_owner IS DISTINCT FROM NEW.owner_id THEN
    RAISE EXCEPTION 'anamnese_beschwerden: lead_id gehoert nicht zum Mandanten' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.business_id IS NOT NULL THEN
    SELECT b.owner_id INTO v_owner FROM public.businesses b WHERE b.id = NEW.business_id;
    IF v_owner IS DISTINCT FROM NEW.owner_id THEN
      RAISE EXCEPTION 'anamnese_beschwerden: business_id gehoert nicht zum Mandanten' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.anamnese_beschwerden b
              WHERE b.owner_id = NEW.owner_id AND b.beschwerde_id = NEW.beschwerde_id AND b.lead_id <> NEW.lead_id) THEN
    RAISE EXCEPTION 'anamnese_beschwerden: beschwerde_id gehoert zu einem anderen Patienten' USING ERRCODE = 'check_violation';
  END IF;
  -- Das Ziel muss schon da sein: Sonst koennten sich zwei Angaben in einem INSERT gegenseitig ersetzen.
  -- Dass es zu Mandant, Patient und Beschwerde passt, erzwingt zusaetzlich der zusammengesetzte FK.
  IF NEW.ersetzt IS NOT NULL AND (NEW.art <> 'angaben' OR NOT EXISTS (
       SELECT 1 FROM public.anamnese_beschwerden b WHERE b.id = NEW.ersetzt AND b.art = 'angaben')) THEN
    RAISE EXCEPTION 'anamnese_beschwerden: nur vorhandene Angaben koennen berichtigt werden' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.quelle = 'kiosk' THEN
    NEW.geprueft_am  := NULL;
    NEW.geprueft_von := NULL;
  ELSE
    NEW.geprueft_am  := now();
    NEW.geprueft_von := NEW.created_by;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION public.anamnese_beschwerden_unveraenderlich()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_frei text[] := ARRAY['geprueft_am', 'geprueft_von'];
BEGIN
  -- ON DELETE SET NULL der Fremdschluessel laeuft verschachtelt (Tiefe > 1): nur Wert -> NULL.
  IF pg_trigger_depth() > 1 THEN
    IF (to_jsonb(NEW) - ARRAY['business_id', 'created_by', 'geprueft_von'])
         IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['business_id', 'created_by', 'geprueft_von'])
       OR (NEW.business_id  IS NOT NULL AND NEW.business_id  IS DISTINCT FROM OLD.business_id)
       OR (NEW.created_by   IS NOT NULL AND NEW.created_by   IS DISTINCT FROM OLD.created_by)
       OR (NEW.geprueft_von IS NOT NULL AND NEW.geprueft_von IS DISTINCT FROM OLD.geprueft_von) THEN
      RAISE EXCEPTION 'anamnese_beschwerden ist unveraenderlich' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF (to_jsonb(NEW) - v_frei) IS DISTINCT FROM (to_jsonb(OLD) - v_frei) THEN
    RAISE EXCEPTION 'anamnese_beschwerden ist unveraenderlich — Berichtigung nur als neue Zeile'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.geprueft_am IS NOT NULL OR NEW.geprueft_am IS NULL THEN
    RAISE EXCEPTION 'anamnese_beschwerden: pruefen ist nur einmal moeglich' USING ERRCODE = 'check_violation';
  END IF;
  NEW.geprueft_am  := now();
  NEW.geprueft_von := auth.uid();
  RETURN NEW;
END;
$function$;

CREATE FUNCTION public.anamnese_beschwerden_loeschen_gesperrt()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RAISE EXCEPTION 'anamnese_beschwerden: physisches Loeschen verboten (Aufbewahrungspflicht nach § 630f BGB)'
    USING ERRCODE = 'check_violation';
END;
$function$;

REVOKE ALL ON FUNCTION public.anamnese_beschwerden_pruefen() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.anamnese_beschwerden_unveraenderlich() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.anamnese_beschwerden_loeschen_gesperrt() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_set_business_id BEFORE INSERT ON public.anamnese_beschwerden
  FOR EACH ROW EXECUTE FUNCTION public.set_business_id_default();
-- „zz": laeuft nach set_business_id_default und prueft damit auch den gesetzten Standort.
CREATE TRIGGER trg_zz_anamnese_beschwerden_pruefen BEFORE INSERT ON public.anamnese_beschwerden
  FOR EACH ROW EXECUTE FUNCTION public.anamnese_beschwerden_pruefen();
CREATE TRIGGER anamnese_beschwerden_unveraenderlich_trg BEFORE UPDATE ON public.anamnese_beschwerden
  FOR EACH ROW EXECUTE FUNCTION public.anamnese_beschwerden_unveraenderlich();
CREATE TRIGGER anamnese_beschwerden_delete_gesperrt_trg BEFORE DELETE ON public.anamnese_beschwerden
  FOR EACH ROW EXECUTE FUNCTION public.anamnese_beschwerden_loeschen_gesperrt();
CREATE TRIGGER anamnese_beschwerden_truncate_gesperrt_trg BEFORE TRUNCATE ON public.anamnese_beschwerden
  FOR EACH STATEMENT EXECUTE FUNCTION public.anamnese_beschwerden_loeschen_gesperrt();

ALTER TABLE public.anamnese_beschwerden ENABLE ROW LEVEL SECURITY;

CREATE POLICY anamnese_beschwerden_owner_and_team_select ON public.anamnese_beschwerden
  FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()) OR owner_id = (SELECT p.owner_id FROM public.profiles p WHERE p.id = (SELECT auth.uid())));
CREATE POLICY anamnese_beschwerden_owner_and_team_insert ON public.anamnese_beschwerden
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = (SELECT auth.uid()) OR owner_id = (SELECT p.owner_id FROM public.profiles p WHERE p.id = (SELECT auth.uid())));
CREATE POLICY anamnese_beschwerden_owner_and_team_update ON public.anamnese_beschwerden
  FOR UPDATE TO authenticated
  USING (owner_id = (SELECT auth.uid()) OR owner_id = (SELECT p.owner_id FROM public.profiles p WHERE p.id = (SELECT auth.uid())))
  WITH CHECK (owner_id = (SELECT auth.uid()) OR owner_id = (SELECT p.owner_id FROM public.profiles p WHERE p.id = (SELECT auth.uid())));

-- Supabase-Standardrechte gehen direkt an die Rollen; REVOKE FROM PUBLIC allein genuegt nicht.
REVOKE ALL ON TABLE public.anamnese_beschwerden FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.anamnese_beschwerden TO authenticated;
GRANT UPDATE (geprueft_am, geprueft_von) ON TABLE public.anamnese_beschwerden TO authenticated;
REVOKE ALL ON SEQUENCE public.anamnese_beschwerden_lfd_seq FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
