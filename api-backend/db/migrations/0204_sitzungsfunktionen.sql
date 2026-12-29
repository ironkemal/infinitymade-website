-- 0204_sitzungsfunktionen.sql — Schemarunde SRb: Sitzungsabschluss, Gruppe und Schutz für Physio, Ergo und Logopädie
-- SaaS: angewandt 29.12.2026 (Ledger 20261229201658). Setzt 0202_logo_ergo_tabellen voraus.
-- Test: db/tests/0204_sitzungsfunktionen.test.sql
--
-- WAS:
--   1. Schutz-Trigger der neuen Ablagen aus logo_ergo_tabellen, danach erst Schreibrechte für Clients.
--   2. Behandlungsbeginn und Sitzungsplan auch für ergo und stimme. Der Plan rechnet je Heilmittel in Einheiten und
--      beachtet heilmittel_items[].einheiten_zulaessig (nicht bei Physio).
--   3. sitzung_abschliessen (Text aus 0190) und sitzung_zuruecknehmen (Text aus 0185): einmal ersetzt.
--   4. gruppe_abschliessen und gruppe_zuruecknehmen: neu, rufen die vorhandenen Einzelfunktionen auf.
--   5. behandlungsnotizen_mandant_pruefen (Text aus 0190): ein Termin ohne Patient gehört auch über seine Diagnostik zum Patienten.
--   6. prescriptions_festschreibung und pruefe_prescriptions_clientrechte: geänderte Frequenz und zulässige Menge.
--   7. termin_nicht_erschienen (Text aus 0185): zwei Zeilen mehr, der Ausweis für den Schutz erbrachter Einheiten.
-- NOTIZEN: Der Schreibweg nach behandlungsnotizen (0190) ist unverändert. Text, der nirgends gespeichert werden kann, hält den
--   Abschluss an (NOTIZ_NICHT_SPEICHERBAR). Logopädie: nie an prescription_sessions.notes, dort fehlt der Verfasser.
-- PHYSIO: gleiches Verhalten, solange die Oberfläche gruppe_abschliessen nicht benutzt. Ausnahmen für Clients, für die es in
--   der Oberfläche keinen Weg gibt: Einheiten mit Status done oder mit Notiz nicht löschen oder umhängen; eine vorhandene Notiz
--   nur verlängern; done und den Termin einer erbrachten Einheit nur über sitzung_zuruecknehmen oder termin_nicht_erschienen
--   ändern (beide protokollieren). Einen Termin mit erbrachter Einheit löscht ein Client deshalb auch nicht.
--   Eine so geöffnete Einheit ohne Notiz ist wieder löschbar. Für erbrachte Diagnostik gilt dasselbe.
-- SIGNATUR: sitzung_abschliessen bekommt eine optionale Angabe (p_leistungen). DROP + CREATE, weil zwei Fassungen den Aufruf
--   über PostgREST mehrdeutig machen. Alte Programmstände rufen weiter mit drei Angaben auf. Eine spätere Migration muss
--   diese Signatur ersetzen: CREATE OR REPLACE mit drei Angaben legte eine zweite Fassung daneben.
-- NICHT lockern: physio_v1_source_owners (guvenlik V1). Der Löschfehler wird in loeschen.js behoben.
-- ZAEHLER: +10 Funktionen, +6 Trigger (gemessen)

-- ── 1. Schutz der neuen Ablagen ──
CREATE FUNCTION public.prescription_diagnostik_schutz()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_client boolean := current_setting('role') IN ('authenticated', 'anon') OR session_user IN ('authenticated', 'anon');
  rx record;
  termin record;
  sperre text;
BEGIN
  SELECT owner_id, patient_id, therapie_bereich,
         (belegnummer IS NOT NULL OR abrechnung_id IS NOT NULL OR extern_abgerechnet_am IS NOT NULL OR status = 'billed') AS fest
    INTO rx FROM public.prescriptions WHERE id = coalesce(OLD.prescription_id, NEW.prescription_id) FOR SHARE;

  IF TG_OP = 'DELETE' THEN
    -- Kaskade nach Fristablauf (service_role): die Verordnung ist dann schon weg.
    IF v_client AND (OLD.status = 'done' OR coalesce(rx.fest, false)) THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'DOKUMENTATION_UNLOESCHBAR';
    END IF;
    RETURN OLD;
  END IF;

  IF rx.owner_id IS NULL THEN RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'VERORDNUNG_FEHLT'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF rx.fest THEN RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'ABGERECHNET'; END IF;
    IF v_client THEN NEW.created_by := auth.uid(); NEW.created_at := now(); END IF;
  ELSE
    IF NEW.prescription_id IS DISTINCT FROM OLD.prescription_id THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'DOKUMENTATION_UNVERAENDERBAR';
    END IF;
    -- Erbrachtes behält seinen Termin. Greift auch, wenn ein Client den Termin löscht (SET NULL).
    IF v_client AND OLD.status = 'done' AND OLD.booking_id IS NOT NULL AND NEW.booking_id IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'DOKUMENTATION_UNLOESCHBAR';
    END IF;
    -- Lösen eines geplanten Termins (Absage) bleibt auch nach der Abrechnung möglich.
    IF rx.fest AND ((NEW.art, NEW.status, NEW.done_at) IS DISTINCT FROM (OLD.art, OLD.status, OLD.done_at)
        OR (v_client AND OLD.status = 'done' AND NEW.booking_id IS DISTINCT FROM OLD.booking_id)) THEN
      RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'ABGERECHNET';
    END IF;
    -- Privatrechnung und laufende Abrechnung: dieselbe Prüfung wie bei der Rücknahme (guvenlik P4).
    IF v_client AND OLD.status = 'done'
       AND (NEW.art, NEW.status, NEW.done_at, NEW.booking_id) IS DISTINCT FROM (OLD.art, OLD.status, OLD.done_at, OLD.booking_id) THEN
      sperre := public.sitzung_ruecknahme_sperre(OLD.booking_id);
      IF sperre IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = sperre; END IF;
      -- Wie bei Einheiten: Erbrachtes ändert nur sitzung_zuruecknehmen, sie weist sich mit praxura.einheit_frei aus.
      IF coalesce(OLD.booking_id::text, '-') IS DISTINCT FROM current_setting('praxura.einheit_frei', true) THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'DOKUMENTATION_UNVERAENDERBAR';
      END IF;
    END IF;
    NEW.created_by := OLD.created_by; NEW.created_at := OLD.created_at;
  END IF;

  IF rx.therapie_bereich IS DISTINCT FROM (CASE WHEN NEW.art = 'analyse' THEN 'ergo' ELSE 'stimme' END) THEN
    RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'DIAGNOSTIK_BEREICH';
  END IF;
  IF NEW.booking_id IS NOT NULL AND NEW.status <> 'cancelled' THEN
    SELECT owner_id, lead_id, status INTO termin FROM public.bookings WHERE id = NEW.booking_id FOR SHARE;
    IF NOT FOUND OR termin.owner_id IS DISTINCT FROM rx.owner_id OR termin.status IN ('cancelled', 'no_show') THEN
      RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'TERMIN_FEHLT';
    END IF;
    IF termin.lead_id IS NOT NULL AND rx.patient_id IS NOT NULL AND termin.lead_id <> rx.patient_id THEN
      RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'PATIENT_FREMD';
    END IF;
  END IF;
  -- Erbracht nur an einem vergangenen Termin und mit dessen Zeit (guvenlik P4).
  IF v_client AND NEW.status = 'done'
     AND (TG_OP = 'INSERT' OR (OLD.status, OLD.done_at, OLD.booking_id) IS DISTINCT FROM (NEW.status, NEW.done_at, NEW.booking_id))
     AND NOT EXISTS (SELECT FROM public.bookings b WHERE b.id = NEW.booking_id AND b.owner_id = rx.owner_id
                     AND b.start_time = NEW.done_at AND b.start_time <= statement_timestamp()) THEN
    RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'TERMIN_FEHLT';
  END IF;
  RETURN NEW;
END;
$function$;
ALTER FUNCTION public.prescription_diagnostik_schutz() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.prescription_diagnostik_schutz() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER prescription_diagnostik_schutz_trg BEFORE INSERT OR DELETE OR UPDATE ON public.prescription_diagnostik
  FOR EACH ROW EXECUTE FUNCTION public.prescription_diagnostik_schutz();

-- Absage oder „Nicht erschienen“: die geplante Diagnostik wird frei, wie eine Einheit.
CREATE FUNCTION public.prescription_diagnostik_termin_frei()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  UPDATE public.prescription_diagnostik SET booking_id = NULL WHERE booking_id = NEW.id AND status = 'planned';
  IF EXISTS (SELECT FROM public.prescription_diagnostik WHERE booking_id = NEW.id AND status <> 'cancelled') THEN
    RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'DIAGNOSTIK_ERBRACHT';
  END IF;
  RETURN NULL;
END;
$function$;
ALTER FUNCTION public.prescription_diagnostik_termin_frei() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.prescription_diagnostik_termin_frei() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER prescription_diagnostik_termin_frei_trg AFTER UPDATE OF status ON public.bookings
  FOR EACH ROW WHEN (NEW.status IN ('cancelled', 'no_show') AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.prescription_diagnostik_termin_frei();

CREATE FUNCTION public.prescription_unterbrechungen_schutz()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  rx record;
BEGIN
  -- FOR SHARE ordnet nur einzelne Anweisungen. Die Kassenabrechnung liest zuerst und verknüpft später;
  -- maßgeblich bleibt deshalb die eingefrorene Abrechnungszeile.
  SELECT therapie_bereich, (belegnummer IS NOT NULL OR abrechnung_id IS NOT NULL OR extern_abgerechnet_am IS NOT NULL OR status = 'billed') AS fest
    INTO rx FROM public.prescriptions WHERE id = coalesce(OLD.prescription_id, NEW.prescription_id) FOR SHARE;
  IF rx.fest THEN RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'ABGERECHNET'; END IF;   -- nach der Kaskade leer: nichts zu sperren
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' AND NEW.prescription_id IS DISTINCT FROM OLD.prescription_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'DOKUMENTATION_UNVERAENDERBAR';
  END IF;
  IF NEW.grund = 'U' AND rx.therapie_bereich IS DISTINCT FROM 'ergo' THEN
    RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'GRUND_NUR_ERGO';
  END IF;
  IF current_setting('role') IN ('authenticated', 'anon') OR session_user IN ('authenticated', 'anon') THEN
    NEW.dokumentiert_von := auth.uid();
    NEW.dokumentiert_am := now();
  END IF;
  RETURN NEW;
END;
$function$;
ALTER FUNCTION public.prescription_unterbrechungen_schutz() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.prescription_unterbrechungen_schutz() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER prescription_unterbrechungen_schutz_trg BEFORE INSERT OR DELETE OR UPDATE ON public.prescription_unterbrechungen
  FOR EACH ROW EXECUTE FUNCTION public.prescription_unterbrechungen_schutz();

-- Erbrachte oder dokumentierte Einheiten löscht kein Client und hängt sie an keine andere Verordnung. Ohne diese Sperre
-- verschwänden Teilnehmerzahl und Leistungen einer abgerechneten Einheit samt Zeile. Damit das nicht in zwei Schritten geht
-- (guvenlik B3): Eine Notiz wird nur verlängert, und „erbracht“ lösen oder an einen anderen Termin hängen nur
-- sitzung_zuruecknehmen und termin_nicht_erschienen.
-- Beide laufen mit den Rechten des Aufrufers und weisen sich mit praxura.einheit_frei aus (über PostgREST nicht setzbar).
CREATE FUNCTION public.prescription_sessions_schutz()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF (current_setting('role') IN ('authenticated', 'anon') OR session_user IN ('authenticated', 'anon'))
     AND (OLD.status = 'done' OR btrim(coalesce(OLD.notes, '')) <> '') THEN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'DOKUMENTATION_UNLOESCHBAR'; END IF;
    IF NEW.prescription_id IS DISTINCT FROM OLD.prescription_id
       OR (btrim(coalesce(OLD.notes, '')) <> '' AND NOT starts_with(coalesce(NEW.notes, ''), OLD.notes))
       OR (OLD.status = 'done' AND (NEW.status, NEW.booking_id) IS DISTINCT FROM (OLD.status, OLD.booking_id)
           AND coalesce(OLD.booking_id::text, '-') IS DISTINCT FROM current_setting('praxura.einheit_frei', true)) THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'DOKUMENTATION_UNVERAENDERBAR';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;
ALTER FUNCTION public.prescription_sessions_schutz() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.prescription_sessions_schutz() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER prescription_sessions_schutz_trg BEFORE DELETE OR UPDATE OF prescription_id, notes, status, booking_id ON public.prescription_sessions
  FOR EACH ROW EXECUTE FUNCTION public.prescription_sessions_schutz();

-- Teilnehmerzahl: schreibt nur gruppe_abschliessen(), löst nur gruppe_zuruecknehmen(). Beide laufen mit den Rechten des
-- Aufrufers und weisen sich mit der Transaktionseinstellung praxura.gruppe aus. Über PostgREST ist sie nicht setzbar:
-- set_config liegt in pg_catalog und wird nicht angeboten.
CREATE FUNCTION public.prescription_sessions_gruppe_schutz()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_client boolean := current_setting('role') IN ('authenticated', 'anon') OR session_user IN ('authenticated', 'anon');
  fest boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_client AND NEW.gruppe_teilnehmer IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'GRUPPE_FEST'; END IF;
    RETURN NEW;
  END IF;
  IF (OLD.gruppe_teilnehmer IS NULL AND NEW.gruppe_teilnehmer IS NULL)
     OR (NEW.gruppe_teilnehmer, NEW.status, NEW.done_at, NEW.booking_id, NEW.prescription_id)
        IS NOT DISTINCT FROM (OLD.gruppe_teilnehmer, OLD.status, OLD.done_at, OLD.booking_id, OLD.prescription_id) THEN
    RETURN NEW;
  END IF;
  SELECT belegnummer IS NOT NULL OR abrechnung_id IS NOT NULL OR extern_abgerechnet_am IS NOT NULL OR status = 'billed' INTO fest FROM public.prescriptions WHERE id = OLD.prescription_id;
  IF fest AND NEW.gruppe_teilnehmer IS DISTINCT FROM OLD.gruppe_teilnehmer THEN
    RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'ABGERECHNET';   -- gilt auch für das Backend
  END IF;
  IF v_client AND (fest OR NOT EXISTS (SELECT FROM public.bookings b JOIN public.prescriptions rx ON rx.id = OLD.prescription_id AND rx.owner_id = b.owner_id
       WHERE b.id = OLD.booking_id AND b.group_parent_id::text = current_setting('praxura.gruppe', true))) THEN
    RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'GRUPPE_FEST';
  END IF;
  -- Auch mit Ausweis nur die wirkliche Zahl der erledigten Teilnehmer.
  IF v_client AND NEW.gruppe_teilnehmer IS NOT NULL AND NEW.gruppe_teilnehmer IS DISTINCT FROM OLD.gruppe_teilnehmer
     AND NEW.gruppe_teilnehmer <> (SELECT count(*) FROM public.bookings k
           JOIN public.bookings b ON b.group_parent_id = k.group_parent_id AND b.owner_id = k.owner_id
           WHERE k.id = OLD.booking_id AND b.status = 'completed') THEN
    RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'GRUPPE_FEST';
  END IF;
  RETURN NEW;
END;
$function$;
ALTER FUNCTION public.prescription_sessions_gruppe_schutz() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.prescription_sessions_gruppe_schutz() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER prescription_sessions_gruppe_schutz_trg BEFORE INSERT OR UPDATE OF gruppe_teilnehmer, status, done_at, booking_id, prescription_id ON public.prescription_sessions
  FOR EACH ROW EXECUTE FUNCTION public.prescription_sessions_gruppe_schutz();

-- Leistungen Blanko-Ergo (guvenlik P5, E1). Am Tabellenrand geprüft, weil Tabelle und Funktion ohne Backend erreichbar sind.
-- SECURITY DEFINER nur, weil Teamkonten Rechnungen per RLS nicht sehen: sonst liefe die Rechnungsprüfung bei ihnen leer.
CREATE FUNCTION public.prescription_sessions_leistungen_pruefen()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_client boolean := current_setting('role') IN ('authenticated', 'anon') OR session_user IN ('authenticated', 'anon');
  sperre text;
  rx record;
  e jsonb;
  gesehen integer[] := '{}';
  summe integer := 0;
  vn integer := 0;
BEGIN
  -- Abgerechnete Leistungen verschwinden nicht über den Status (E1). Die Kassensperre gilt auch für das Backend.
  IF TG_OP = 'UPDATE' AND OLD.status = 'done' AND NEW.status <> 'done' AND OLD.leistungen IS NOT NULL THEN
    PERFORM FROM public.prescriptions WHERE id = OLD.prescription_id FOR SHARE;
    IF EXISTS (SELECT FROM public.prescriptions WHERE id = OLD.prescription_id
         AND (belegnummer IS NOT NULL OR abrechnung_id IS NOT NULL OR extern_abgerechnet_am IS NOT NULL OR status = 'billed')) THEN
      RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'ABGERECHNET';
    END IF;
    IF v_client THEN
      sperre := public.sitzung_ruecknahme_sperre(OLD.booking_id);
      IF sperre IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = sperre; END IF;
    END IF;
  END IF;
  IF NEW.status <> 'done' THEN NEW.leistungen := NULL; RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'done' THEN
    IF NEW.leistungen IS DISTINCT FROM OLD.leistungen THEN RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'LEISTUNGEN_FEST'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.leistungen IS NULL THEN RETURN NEW; END IF;

  SELECT owner_id, therapie_bereich, is_blanko,
         belegnummer IS NOT NULL OR abrechnung_id IS NOT NULL OR extern_abgerechnet_am IS NOT NULL OR status = 'billed' AS fest,
         CASE WHEN jsonb_typeof(heilmittel_items) = 'array' THEN jsonb_array_length(heilmittel_items) ELSE 0 END AS anzahl
    INTO rx FROM public.prescriptions WHERE id = NEW.prescription_id FOR SHARE;
  -- Die Funktion umgeht RLS, also Mandant selbst prüfen.
  IF v_client AND (rx.owner_id IS NULL OR rx.owner_id IS DISTINCT FROM public.auth_tenant_id()) THEN
    RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'VERORDNUNG_FEHLT';
  END IF;
  IF rx.therapie_bereich IS DISTINCT FROM 'ergo' OR rx.is_blanko IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'LEISTUNGEN_BEREICH';
  END IF;
  IF rx.fest THEN RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'ABGERECHNET'; END IF;
  -- Verschickte oder bezahlte Rechnung über diese Einheit. Ohne Sitzungsbezug gilt die Rechnung für die ganze Verordnung.
  -- Eine Teilrechnung über andere Einheiten sperrt nicht, sonst ließe sich die Behandlung nicht fortsetzen.
  IF v_client AND EXISTS (SELECT FROM public.invoices i
       CROSS JOIN LATERAL (SELECT count(*) AS mit_bezug, coalesce(bool_or(z->'sitzung_ids' ? NEW.id::text), false) AS diese
         FROM jsonb_array_elements(CASE WHEN jsonb_typeof(i.line_items) = 'array' THEN i.line_items ELSE '[]'::jsonb END) z
         WHERE jsonb_typeof(z->'sitzung_ids') = 'array' AND z->'sitzung_ids' <> '[]'::jsonb) p
       WHERE i.owner_id = rx.owner_id AND i.status IN ('sent', 'paid') AND i.storno_von IS NULL AND i.invoice_type IS DISTINCT FROM 'zuzahlung'
         AND (p.diese OR (p.mit_bezug = 0 AND NEW.prescription_id IN (i.prescription_id, i.verordnung_id)))) THEN
    RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'RECHNUNG';
  END IF;
  -- Genau eine Einheit am Termin, sonst würde dieselbe Leistung doppelt berechnet.
  IF NEW.booking_id IS NULL OR EXISTS (SELECT FROM public.prescription_sessions s
       WHERE s.booking_id = NEW.booking_id AND s.id <> NEW.id AND s.status <> 'cancelled') THEN
    RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'LEISTUNGEN_MEHRDEUTIG';
  END IF;
  IF jsonb_typeof(NEW.leistungen) <> 'array' THEN RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'LEISTUNGEN_UNGUELTIG'; END IF;
  FOR e IN SELECT x FROM jsonb_array_elements(NEW.leistungen) x LOOP
    IF jsonb_typeof(e) <> 'object' THEN RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'LEISTUNGEN_UNGUELTIG'; END IF;
    -- Betrag, Position, Faktor und Zuzahlung kommen nie vom Client: jeder andere Schlüssel wird abgelehnt.
    IF e - ARRAY['heilmittel_index','intervalle','vor_nachbereitung'] <> '{}'::jsonb
       OR coalesce(e->>'heilmittel_index','') !~ '^[0-9]$' OR coalesce(e->>'intervalle','') !~ '^[0-9]{1,2}$'
       OR coalesce(jsonb_typeof(e->'vor_nachbereitung'),'boolean') <> 'boolean' THEN
      RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'LEISTUNGEN_UNGUELTIG';
    END IF;
    IF (e->>'heilmittel_index')::integer >= rx.anzahl OR (e->>'heilmittel_index')::integer = ANY(gesehen) THEN
      RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'LEISTUNGEN_UNGUELTIG';
    END IF;
    gesehen := gesehen || (e->>'heilmittel_index')::integer;
    summe := summe + (e->>'intervalle')::integer;
    vn := vn + CASE WHEN e->'vor_nachbereitung' = 'true'::jsonb THEN 1 ELSE 0 END;
  END LOOP;
  -- 2 bis 12 Intervalle je Termin über alle Heilmittel, Vor-/Nachbereitung einmal zusätzlich (Anlage 1 C (2)).
  -- Thermische Anwendung und Schiene haben kein Intervall: 0 ist je Eintrag erlaubt, die Summe erzwingt die Therapiezeit.
  IF summe NOT BETWEEN 2 AND 12 OR vn > 1 THEN RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'LEISTUNGEN_UNGUELTIG'; END IF;
  RETURN NEW;
END;
$function$;
ALTER FUNCTION public.prescription_sessions_leistungen_pruefen() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.prescription_sessions_leistungen_pruefen() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER prescription_sessions_leistungen_trg BEFORE INSERT OR UPDATE OF status, leistungen ON public.prescription_sessions
  FOR EACH ROW EXECUTE FUNCTION public.prescription_sessions_leistungen_pruefen();

-- ── 2. Sitzungsplan und Behandlungsbeginn ──
-- Termine je Heilmittelzeile, eine Rechnung für Plan und Abschluss. einheiten_zulaessig (Einheiten, setzt das Backend)
-- deckelt die Zeile; einheiten bleibt wie verordnet. Kürzen im Verhältnis (6+6 -> 3+3) rechnet das Backend.
-- Physio ignoriert den Wert, bis Melih die Änderung freigibt. Dann genügt es, diese Funktion zu ersetzen.
-- p_alt: Einheiten, die schon das alte System erbracht hat, je Zeile (altsystem_einheiten). Sie gehen von der verordneten
-- und von der zulässigen Menge ab, wie ohneAltsystem() im Browser (module/sitzung-abgleich.js): 12 verordnet, 10 zulässig,
-- 3 erbracht = 7 Termine. Ohne das plante die Datenbank Erbrachtes neu, und die Verordnung würde nie „fertig“.
CREATE FUNCTION public.altsystem_einheiten(p_bereich text, p_hinweise text)
 RETURNS integer[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  -- Nur der Vermerk genau so, wie ihn der Import schreibt, ganz am Anfang (IMPORT_VERMERK in api-backend/lib/altsystem-vermerk.js).
  SELECT CASE WHEN p_bereich IS DISTINCT FROM 'ergo' OR m IS NULL THEN '{}'::integer[]
    WHEN m[2] IS NULL THEN ARRAY[m[1]::integer]
    ELSE (SELECT array_agg(z[1]::integer ORDER BY nr) FROM regexp_matches(m[2], 'Zeile [0-9]+: ([0-9]{1,6})', 'g') WITH ORDINALITY t(z, nr)) END
  FROM (SELECT regexp_match(p_hinweise, '^\s*Aus Altsystem übernommen am [0-9]{2}\.[0-9]{2}\.[0-9]{4}(?: \(VO-Nr\. [^()]*\))?\.\s+'
    || 'Teilweise im Altsystem erbracht: ([0-9]{1,6}) Einheit\(en\)(?: \((Zeile [0-9]+: [0-9]{1,6}(?:, Zeile [0-9]+: [0-9]{1,6})*)\))?'
    || '(?:, zuletzt am [0-9]{2}\.[0-9]{2}\.[0-9]{4})?\.') AS m) v;
$function$;
ALTER FUNCTION public.altsystem_einheiten(text,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.altsystem_einheiten(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.altsystem_einheiten(text,text) TO authenticated, service_role;

CREATE FUNCTION public.heilmittel_sitzungen(p_bereich text, p_items jsonb, p_anzahl integer, p_doppel boolean, p_alt integer[] DEFAULT '{}')
 RETURNS TABLE(platz integer, sitzungen integer)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  WITH zeilen AS (
    SELECT item, nr FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_items) = 'array' THEN p_items ELSE '[]'::jsonb END) WITH ORDINALITY z(item, nr)
  ), quelle AS (
    SELECT item, nr FROM zeilen WHERE EXISTS (SELECT FROM zeilen WHERE item->>'einheiten' IS NOT NULL)
    UNION ALL
    SELECT jsonb_build_object('einheiten', greatest(0, p_anzahl - (SELECT coalesce(sum(a), 0) FROM unnest(p_alt) a)), 'doppelbehandlung', p_doppel), 1
      WHERE NOT EXISTS (SELECT FROM zeilen WHERE item->>'einheiten' IS NOT NULL)
  )
  SELECT nr::integer, ceil(greatest(0, CASE WHEN p_bereich IS DISTINCT FROM 'physio' AND item->>'einheiten_zulaessig' ~ '^[0-9]{1,6}$'
      THEN least((item->>'einheiten')::numeric, (item->>'einheiten_zulaessig')::numeric) ELSE (item->>'einheiten')::numeric END
      - CASE WHEN EXISTS (SELECT FROM zeilen WHERE item->>'einheiten' IS NOT NULL) THEN coalesce(p_alt[nr::integer], 0) ELSE 0 END)
    / CASE WHEN item->>'doppelbehandlung' = 'true' THEN 2 ELSE 1 END)::integer
  FROM quelle WHERE item->>'einheiten' ~ '^[0-9]{1,6}$';
$function$;
ALTER FUNCTION public.heilmittel_sitzungen(text,jsonb,integer,boolean,integer[]) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.heilmittel_sitzungen(text,jsonb,integer,boolean,integer[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.heilmittel_sitzungen(text,jsonb,integer,boolean,integer[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.physio_sitzungsplan_initialisieren(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  rx public.prescriptions%ROWTYPE;
BEGIN
  SELECT * INTO rx FROM public.prescriptions WHERE id = p_id
    AND therapie_bereich IN ('physio','ergo','stimme') AND status IN ('confirmed','in_therapy')
    AND abrechnung_status IS NULL
    AND belegnummer IS NULL AND abrechnung_id IS NULL FOR UPDATE;
  IF NOT FOUND OR EXISTS (SELECT 1 FROM public.prescription_sessions WHERE prescription_id = p_id) THEN
    RETURN;
  END IF;
  INSERT INTO public.prescription_sessions(prescription_id, session_number, heilmittel_index)
  SELECT p_id, row_number() OVER (ORDER BY h.platz, n), h.platz - 1
  FROM public.heilmittel_sitzungen(rx.therapie_bereich, rx.heilmittel_items, rx.anzahl_einheiten, rx.doppelbehandlung,
    public.altsystem_einheiten(rx.therapie_bereich, rx.hinweise)) h
  CROSS JOIN LATERAL generate_series(1, h.sitzungen) n
  ORDER BY h.platz, n
  ON CONFLICT (prescription_id, session_number) DO NOTHING;
END;
$function$;

DROP TRIGGER physio_sitzungsplan_nach_bestaetigung ON public.prescriptions;
CREATE TRIGGER physio_sitzungsplan_nach_bestaetigung AFTER INSERT OR UPDATE OF status ON public.prescriptions
  FOR EACH ROW WHEN (NEW.therapie_bereich IN ('physio','ergo','stimme') AND NEW.status IN ('confirmed','in_therapy'))
  EXECUTE FUNCTION public.physio_sitzungsplan_nach_bestaetigung();

CREATE OR REPLACE FUNCTION public.physio_beginn_nach_terminabschluss()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  UPDATE public.prescriptions rx SET behandlungsbeginn = tage.beginn
  FROM (
    SELECT l.prescription_id, min((l.done_at AT TIME ZONE 'Europe/Berlin')::date) AS beginn
    FROM (SELECT prescription_id, done_at FROM public.prescription_sessions WHERE booking_id = NEW.id AND status = 'done'
          UNION ALL
          SELECT prescription_id, done_at FROM public.prescription_diagnostik WHERE booking_id = NEW.id AND status = 'done') l
    GROUP BY l.prescription_id
  ) tage
  WHERE rx.id = tage.prescription_id AND rx.therapie_bereich IN ('physio','ergo','stimme')
    AND rx.status IN ('confirmed','in_therapy') AND tage.beginn IS NOT NULL
    AND (rx.behandlungsbeginn IS NULL OR rx.behandlungsbeginn > tage.beginn);
  RETURN NEW;
END;
$function$;

-- ── 3. Geänderte Frequenz: Festschreibung und Clientrechte (Volltexte, je eine Ergänzung) ──
CREATE OR REPLACE FUNCTION public.prescriptions_festschreibung()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  -- 0181: auch im anderen System abgerechnete Verordnungen sind festgeschrieben, bis der Inhaber die Markierung zuruecknimmt.
  if old.belegnummer is null and old.extern_abgerechnet_am is null then
    return new;
  end if;

  if new.owner_id             is distinct from old.owner_id
  or new.business_id          is distinct from old.business_id
  or new.created_at           is distinct from old.created_at
  or new.belegnummer          is distinct from old.belegnummer
  or new.ausstellungsdatum    is distinct from old.ausstellungsdatum
  or new.diagnosegruppe       is distinct from old.diagnosegruppe
  or new.icd10                is distinct from old.icd10
  or new.icd10_2              is distinct from old.icd10_2
  or new.leitsymptomatik      is distinct from old.leitsymptomatik
  or new.pat_leitsymptomatik  is distinct from old.pat_leitsymptomatik
  or new.is_dringend          is distinct from old.is_dringend
  or new.hausbesuch           is distinct from old.hausbesuch
  or new.frequenz             is distinct from old.frequenz
  or new.rezeptart            is distinct from old.rezeptart
  or new.zuzahlung_befreit    is distinct from old.zuzahlung_befreit
  or new.zuzahlung_eur        is distinct from old.zuzahlung_eur
  or new.kostentraeger_ik     is distinct from old.kostentraeger_ik
  or new.arzt_id              is distinct from old.arzt_id
  or new.wagner_grad          is distinct from old.wagner_grad
  or new.nagel                is distinct from old.nagel
  or new.krankenkasse_ik      is distinct from old.krankenkasse_ik
  or new.behandlungsanlass    is distinct from old.behandlungsanlass
  or new.heilmittel           is distinct from old.heilmittel
  or new.heilmittel_position  is distinct from old.heilmittel_position
  or new.anzahl_einheiten     is distinct from old.anzahl_einheiten
  or new.doctor_lanr          is distinct from old.doctor_lanr
  or new.doctor_bsnr          is distinct from old.doctor_bsnr
  or new.rezept_typ           is distinct from old.rezept_typ
  or new.is_blanko            is distinct from old.is_blanko
  or new.is_lhb_bvb           is distinct from old.is_lhb_bvb
  or new.behandlungsbeginn    is distinct from old.behandlungsbeginn
  or new.gueltig_bis          is distinct from old.gueltig_bis
  -- 0089 (gkv-302, 27.10.2026): ergänzendes Heilmittel, Hausbesuch-Ort, Doppelbehandlung
  or new.ergaenzendes_heilmittel is distinct from old.ergaenzendes_heilmittel
  or new.ergaenzend_einheiten is distinct from old.ergaenzend_einheiten
  or new.vorrangig_einheiten  is distinct from old.vorrangig_einheiten
  or new.ergaenzend_position  is distinct from old.ergaenzend_position
  or new.hausbesuch_ort       is distinct from old.hausbesuch_ort
  or new.doppelbehandlung     is distinct from old.doppelbehandlung
  -- 0099 (Ops #202): mehrere Heilmittel je Verordnung
  or new.heilmittel_items     is distinct from old.heilmittel_items
  -- 0112: bestaetigte Entlassmanagement-Angaben
  or new.entlassmanagement    is distinct from old.entlassmanagement
  or new.entlassungsdatum     is distinct from old.entlassungsdatum
  -- Nach Absprache geaenderte Frequenz (geht in ZHE)
  or new.frequenz_geaendert   is distinct from old.frequenz_geaendert
  or new.frequenz_geaendert_am is distinct from old.frequenz_geaendert_am
  then
    if old.belegnummer is null then
      raise exception 'Diese Verordnung ist als extern abgerechnet markiert. Zum Aendern zuerst die Markierung zuruecknehmen.';
    end if;
    raise exception 'Eingereichte Verordnung ist festgeschrieben (GoBD, §302 SGB V). Offen bleiben nur status/absetzung_*/storno_*/zuzahlung_kassiert_* und die Anonymisierung.';
  end if;

  if new.patient_name is not null and new.patient_name is distinct from old.patient_name then
    raise exception 'patient_name darf nur auf NULL gesetzt werden (Anonymisierung).';
  end if;
  if new.versichertennummer is not null and new.versichertennummer is distinct from old.versichertennummer then
    raise exception 'versichertennummer darf nur auf NULL gesetzt werden (Anonymisierung).';
  end if;
  if new.patient_id is not null and new.patient_id is distinct from old.patient_id then
    raise exception 'patient_id darf nur auf NULL gesetzt werden (Anonymisierung).';
  end if;

  new.updated_at := timezone('utc', now());
  return new;
end $function$
;
ALTER FUNCTION public.prescriptions_festschreibung() OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.pruefe_prescriptions_clientrechte()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_browser boolean := current_user IN ('authenticated', 'anon');
  v_alt_gesperrt boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.abrechnung_id IS NOT NULL OR OLD.belegnummer IS NOT NULL OR OLD.extern_abgerechnet_am IS NOT NULL
       OR (OLD.abrechnung_status IS NOT NULL AND OLD.abrechnung_status <> 'bereit') THEN
      RAISE EXCEPTION 'prescriptions: abgerechnete Verordnungen koennen nicht geloescht werden (GoBD)' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;
  IF NOT v_browser THEN RETURN NEW; END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.abrechnung_id IS NOT NULL OR NEW.belegnummer IS NOT NULL OR NEW.absetzung_betrag IS NOT NULL
       OR NEW.absetzung_grund IS NOT NULL OR NEW.absetzung_am IS NOT NULL OR NEW.storno_grund IS NOT NULL
       OR NEW.storno_am IS NOT NULL OR NEW.zuzahlung_kassiert_eur IS NOT NULL
       OR NEW.extern_abgerechnet_am IS NOT NULL OR NEW.extern_abgerechnet_von IS NOT NULL
       OR NEW.status = 'billed'
       OR (NEW.abrechnung_status IS NOT NULL AND NEW.abrechnung_status <> 'bereit')
       OR NEW.bg_traeger_name IS NOT NULL OR NEW.bg_traeger_anschrift IS NOT NULL OR NEW.bg_unfalltag IS NOT NULL
       OR NEW.bg_aktenzeichen IS NOT NULL OR NEW.bg_kostenzusage_datum IS NOT NULL OR NEW.bg_kostenzusage_zeichen IS NOT NULL
       OR NEW.bg_einverstaendnis_am IS NOT NULL OR NEW.bg_einverstaendnis_version IS NOT NULL THEN
      RAISE EXCEPTION 'prescriptions: Abrechnungs- und BG-Felder nur ueber das Backend' USING ERRCODE = '42501';
    END IF;
    -- Geänderte Frequenz und zulässige Menge bestimmt das Backend.
    IF NEW.frequenz_geaendert IS NOT NULL OR NEW.frequenz_geaendert_am IS NOT NULL OR jsonb_path_query_array(CASE WHEN jsonb_typeof(NEW.heilmittel_items) = 'array' THEN NEW.heilmittel_items ELSE '[]'::jsonb END, 'lax $[*].einheiten_zulaessig') <> '[]'::jsonb THEN
      RAISE EXCEPTION 'prescriptions: geaenderte Frequenz und zulaessige Menge nur ueber das Backend' USING ERRCODE = '42501';
    END IF;
    -- 0181: wie beim UPDATE unten, sonst kaeme der Kassiert-Vermerk ueber eine neue Verordnung herein (guvenlik 14.12.2026).
    IF NEW.zuzahlung_kassiert_am IS NOT NULL AND COALESCE(NEW.rezeptart, 'kassen') = 'kassen'
       AND COALESCE((SELECT p.zuzahlung_kasse FROM public.profiles p WHERE p.id = NEW.owner_id), 'extern') <> 'praxura' THEN
      RAISE EXCEPTION 'prescriptions: Zuzahlungen werden laut Praxiseinstellung im anderen System kassiert' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE durch den Browser
  IF NEW.abrechnung_id IS DISTINCT FROM OLD.abrechnung_id
     OR NEW.belegnummer IS DISTINCT FROM OLD.belegnummer
     OR NEW.absetzung_betrag IS DISTINCT FROM OLD.absetzung_betrag
     OR NEW.absetzung_grund IS DISTINCT FROM OLD.absetzung_grund
     OR NEW.absetzung_am IS DISTINCT FROM OLD.absetzung_am
     OR NEW.storno_grund IS DISTINCT FROM OLD.storno_grund
     OR NEW.storno_am IS DISTINCT FROM OLD.storno_am
     OR NEW.zuzahlung_kassiert_eur IS DISTINCT FROM OLD.zuzahlung_kassiert_eur
     OR NEW.extern_abgerechnet_am IS DISTINCT FROM OLD.extern_abgerechnet_am
     OR NEW.extern_abgerechnet_von IS DISTINCT FROM OLD.extern_abgerechnet_von
     OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
     OR NEW.business_id IS DISTINCT FROM OLD.business_id THEN
    RAISE EXCEPTION 'prescriptions: Abrechnungs-, Storno- und Mandantenfelder nur ueber das Backend' USING ERRCODE = '42501';
  END IF;
  -- Geänderte Frequenz und zulässige Menge bestimmt das Backend.
  IF NEW.frequenz_geaendert IS DISTINCT FROM OLD.frequenz_geaendert OR NEW.frequenz_geaendert_am IS DISTINCT FROM OLD.frequenz_geaendert_am
     OR jsonb_path_query_array(CASE WHEN jsonb_typeof(NEW.heilmittel_items) = 'array' THEN NEW.heilmittel_items ELSE '[]'::jsonb END, 'lax $[*].einheiten_zulaessig')
        IS DISTINCT FROM jsonb_path_query_array(CASE WHEN jsonb_typeof(OLD.heilmittel_items) = 'array' THEN OLD.heilmittel_items ELSE '[]'::jsonb END, 'lax $[*].einheiten_zulaessig') THEN
    RAISE EXCEPTION 'prescriptions: geaenderte Frequenz und zulaessige Menge nur ueber das Backend' USING ERRCODE = '42501';
  END IF;
  -- 0181: Zuzahlung extern kassiert -> der Browser setzt keinen neuen Kassiert-Vermerk (Zuruecksetzen bleibt frei).
  -- Nicht lesbare Praxiseinstellung zaehlt als gesperrt.
  IF NEW.zuzahlung_kassiert_am IS NOT NULL AND NEW.zuzahlung_kassiert_am IS DISTINCT FROM OLD.zuzahlung_kassiert_am
     AND COALESCE(NEW.rezeptart, 'kassen') = 'kassen'
     AND COALESCE((SELECT p.zuzahlung_kasse FROM public.profiles p WHERE p.id = OLD.owner_id), 'extern') <> 'praxura' THEN
    RAISE EXCEPTION 'prescriptions: Zuzahlungen werden laut Praxiseinstellung im anderen System kassiert' USING ERRCODE = '42501';
  END IF;
  -- KHS M2: Verordnungsart und BG-Angaben (Rechnungsempfaenger) nur ueber das Backend, das die Sperre bei festgeschriebener Rechnung kennt.
  IF NEW.rezeptart IS DISTINCT FROM OLD.rezeptart
     OR NEW.bg_traeger_name IS DISTINCT FROM OLD.bg_traeger_name
     OR NEW.bg_traeger_anschrift IS DISTINCT FROM OLD.bg_traeger_anschrift
     OR NEW.bg_unfalltag IS DISTINCT FROM OLD.bg_unfalltag
     OR NEW.bg_aktenzeichen IS DISTINCT FROM OLD.bg_aktenzeichen
     OR NEW.bg_kostenzusage_datum IS DISTINCT FROM OLD.bg_kostenzusage_datum
     OR NEW.bg_kostenzusage_zeichen IS DISTINCT FROM OLD.bg_kostenzusage_zeichen
     OR NEW.bg_einverstaendnis_am IS DISTINCT FROM OLD.bg_einverstaendnis_am
     OR NEW.bg_einverstaendnis_version IS DISTINCT FROM OLD.bg_einverstaendnis_version THEN
    RAISE EXCEPTION 'prescriptions: Verordnungsart und BG-Angaben nur ueber das Backend' USING ERRCODE = '42501';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND (NEW.status = 'billed' OR OLD.status = 'billed') THEN
    RAISE EXCEPTION 'prescriptions: Status billed nur ueber das Backend' USING ERRCODE = '42501';
  END IF;
  IF NEW.abrechnung_status IS DISTINCT FROM OLD.abrechnung_status THEN
    v_alt_gesperrt := OLD.abrechnung_id IS NOT NULL OR OLD.belegnummer IS NOT NULL
      OR (OLD.abrechnung_status IS NOT NULL AND OLD.abrechnung_status <> 'bereit');
    IF v_alt_gesperrt
       OR (NEW.abrechnung_status IS NOT NULL AND NEW.abrechnung_status <> 'bereit') THEN
      RAISE EXCEPTION 'prescriptions: Abrechnungsstatus % -> % nur ueber das Backend', OLD.abrechnung_status, NEW.abrechnung_status USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $function$
;
ALTER FUNCTION public.pruefe_prescriptions_clientrechte() OWNER TO postgres;

-- ── 4. Abschluss und Rücknahme ──
CREATE OR REPLACE FUNCTION public.behandlungsnotizen_mandant_pruefen()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  IF NOT EXISTS (SELECT FROM public.leads l WHERE l.id = NEW.lead_id AND l.owner_id = NEW.owner_id) THEN
    RAISE EXCEPTION 'behandlungsnotizen: lead_id gehoert nicht zum Mandanten' USING ERRCODE = '23514';
  END IF;
  IF NEW.prescription_id IS NOT NULL AND NOT EXISTS (SELECT FROM public.prescriptions r
      WHERE r.id = NEW.prescription_id AND r.owner_id = NEW.owner_id AND r.patient_id = NEW.lead_id) THEN
    RAISE EXCEPTION 'behandlungsnotizen: prescription_id gehoert nicht zu Mandant und Patient' USING ERRCODE = '23514';
  END IF;
  -- Termine ohne verknüpften Patienten gehören zum Patienten ihrer Verordnung, auch über eine Diagnostik ohne Einheit.
  IF NEW.booking_id IS NOT NULL AND NOT EXISTS (SELECT FROM public.bookings b
      WHERE b.id = NEW.booking_id AND b.owner_id = NEW.owner_id AND (b.lead_id = NEW.lead_id
        OR (b.lead_id IS NULL AND EXISTS (SELECT FROM public.prescriptions r JOIN (SELECT prescription_id FROM public.prescription_sessions WHERE booking_id = b.id
              UNION ALL SELECT prescription_id FROM public.prescription_diagnostik WHERE booking_id = b.id) s ON s.prescription_id = r.id
              WHERE r.owner_id = NEW.owner_id AND r.patient_id = NEW.lead_id)))) THEN
    RAISE EXCEPTION 'behandlungsnotizen: booking_id gehoert nicht zu Mandant und Patient' USING ERRCODE = '23514';
  END IF;
  IF NEW.business_id IS NOT NULL AND NOT EXISTS (SELECT FROM public.businesses b
      WHERE b.id = NEW.business_id AND b.owner_id = NEW.owner_id) THEN
    RAISE EXCEPTION 'behandlungsnotizen: business_id gehoert nicht zum Mandanten' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

DROP FUNCTION public.sitzung_abschliessen(uuid, timestamptz, text);
CREATE FUNCTION public.sitzung_abschliessen(p_booking_id uuid, p_startzeit timestamp with time zone, p_notiz text, p_leistungen jsonb DEFAULT NULL)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  mandant uuid := public.auth_tenant_id();
  termin public.bookings%ROWTYPE;
  rx public.prescriptions%ROWTYPE;
  rx_ids uuid[];
  verarbeitet uuid[] := '{}';
  rx_id uuid;
  erbracht integer;
  offen integer;
  weitere integer;
  faellig boolean;
  max_ergaenzend integer;
  beginn date;
  soll_status text;
  soll_abrechnung text;
  soll_beginn date;
  notiz text := nullif(btrim(coalesce(p_notiz,'')),'');
  leistung jsonb := nullif(p_leistungen,'null'::jsonb);
  stempel constant text := '[0-9]{2}[.][0-9]{2}[.][0-9]{4} [0-9]{2}:[0-9]{2}';
  zeitpunkt text := to_char(statement_timestamp() AT TIME ZONE 'Europe/Berlin','DD.MM.YYYY HH24:MI');
  ergaenzt boolean := false;
  patient uuid;
  eintrag text;
BEGIN
  IF mandant IS NULL OR auth.uid() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='PT401', MESSAGE='ANMELDUNG';
  END IF;
  SELECT * INTO termin FROM public.bookings WHERE id=p_booking_id
    AND (owner_id=mandant OR (owner_id IS NULL AND user_id=auth.uid())) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT404', MESSAGE='TERMIN_FEHLT'; END IF;
  IF termin.start_time IS DISTINCT FROM p_startzeit OR p_startzeit IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TERMIN_GEAENDERT';
  END IF;
  IF termin.start_time > statement_timestamp() THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='ZUKUNFT'; END IF;
  IF termin.status IS NULL OR termin.status NOT IN ('confirmed','completed') OR termin.no_show THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='STATUS'; END IF;
  IF termin.is_group AND termin.group_parent_id IS NULL THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='GRUPPE'; END IF;
  IF termin.verordnung_id IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='PODO'; END IF;
  IF termin.hausbesuch AND coalesce(termin.fahrt_status,'') NOT IN ('fahrt_arrived','fahrt_return_pending','fahrt_completed') THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='FAHRT';
  END IF;

  PERFORM id FROM public.prescription_sessions WHERE booking_id=termin.id ORDER BY id FOR UPDATE;
  PERFORM id FROM public.prescription_diagnostik WHERE booking_id=termin.id ORDER BY id FOR UPDATE;
  -- Einheiten und Diagnostik. Ein Ergo-Termin kann beides tragen.
  SELECT array_agg(DISTINCT l.prescription_id ORDER BY l.prescription_id) INTO rx_ids FROM (
    SELECT prescription_id FROM public.prescription_sessions WHERE booking_id=termin.id
    UNION ALL SELECT prescription_id FROM public.prescription_diagnostik WHERE booking_id=termin.id AND status<>'cancelled') l;
  IF rx_ids IS NULL THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='KEINE_SITZUNG'; END IF;

  -- 0190: Die Notiz wird ein Eintrag der Behandlungsdokumentation. Ohne Recht 'notes' oder ohne eindeutigen Patienten
  -- bleibt der bisherige Weg (prescription_sessions.notes), damit der Abschluss nie an der Notiz scheitert.
  IF notiz IS NOT NULL AND char_length(notiz) <= 8000 AND termin.owner_id=mandant
    AND (auth.uid()=mandant OR public.modulzugriff_erlaubt('notes', coalesce(termin.business_id,
      (SELECT b.id FROM public.businesses b WHERE b.owner_id=mandant AND b.is_default LIMIT 1)))) THEN
    SELECT CASE WHEN count(DISTINCT r.patient_id)=1 AND count(r.patient_id)=count(*) THEN min(r.patient_id::text)::uuid END INTO patient
      FROM public.prescriptions r WHERE r.id=ANY(rx_ids) AND r.owner_id=mandant;
    IF patient IS NOT NULL AND (termin.lead_id IS NULL OR termin.lead_id=patient) THEN
      eintrag := notiz; notiz := NULL;
    END IF;
  END IF;

  -- Kein stiller Verlust (§ 630f BGB, legal-de): Der bisherige Weg schreibt nur an offene Einheiten. Gibt es keine (schon erbracht,
  -- reine Diagnostik), anhalten. Bei Logopädie immer, weil an der Einheit kein Verfasser steht. Ausnahme: Der Text steht schon da,
  -- genau gleich oder genau so, wie dieser Abschluss ihn schreibt (wiederholter Aufruf nach abgebrochener Verbindung).
  IF notiz IS NOT NULL
    AND (NOT EXISTS (SELECT FROM public.prescription_sessions WHERE booking_id=termin.id AND status='planned')
      OR EXISTS (SELECT FROM public.prescriptions WHERE id=ANY(rx_ids) AND owner_id=mandant AND therapie_bereich='stimme'))
    AND NOT EXISTS (SELECT FROM public.prescription_sessions s WHERE s.booking_id=termin.id AND (s.notes=notiz
      OR (starts_with(s.notes, notiz || E'\n') AND substr(s.notes, char_length(notiz)+2) ~ ('^(Abschluss zurückgenommen|Erneut abgeschlossen|Ergänzung) ' || stempel))
      OR (s.status='done' AND right(s.notes, char_length(notiz))=notiz
        AND left(s.notes, -char_length(notiz)) ~ (E'\n(Erneut abgeschlossen|Ergänzung) ' || stempel || ': $')))) THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='NOTIZ_NICHT_SPEICHERBAR';
  END IF;

  -- Leistungen gehören zu genau einer offenen Einheit. Wiederholter Aufruf mit denselben Angaben ist erlaubt.
  IF leistung IS NOT NULL AND (SELECT count(*) FILTER (WHERE status='planned')<>1
         AND NOT (count(*)=1 AND bool_and(status='done' AND leistungen IS NOT DISTINCT FROM leistung))
       FROM public.prescription_sessions WHERE booking_id=termin.id AND status<>'cancelled') THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='LEISTUNGEN_MEHRDEUTIG';
  END IF;

  FOREACH rx_id IN ARRAY rx_ids LOOP
    SELECT * INTO rx FROM public.prescriptions WHERE id=rx_id AND owner_id=mandant FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='VERORDNUNG_FEHLT'; END IF;
    IF rx.status='parsed' THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='ENTWURF'; END IF;
    IF rx.therapie_bereich='podo' THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='PODO'; END IF;
    IF EXISTS (SELECT FROM public.prescription_sessions WHERE booking_id=termin.id AND prescription_id=rx.id
      AND (status NOT IN ('planned','done') OR (status='planned' AND rx.status IN ('billed','cancelled'))))
      OR (rx.status IN ('billed','cancelled') AND EXISTS (SELECT FROM public.prescription_diagnostik
        WHERE booking_id=termin.id AND prescription_id=rx.id AND status='planned')) THEN
      RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='STATUS';
    END IF;
    IF rx.status IN ('billed','cancelled') THEN CONTINUE; END IF;

    -- 0182 (§ 630f BGB, legal-de): eine vorhandene Notiz wird nie überschrieben, nur mit Zeitpunkt ergänzt.
    ergaenzt := ergaenzt OR (notiz IS NOT NULL AND EXISTS (SELECT FROM public.prescription_sessions s
      WHERE s.booking_id=termin.id AND s.prescription_id=rx.id AND s.status='planned'
        AND btrim(coalesce(s.notes,''))<>'' AND s.notes<>notiz AND NOT starts_with(s.notes, notiz || E'\n')));
    UPDATE public.prescription_sessions SET status='done', done_at=termin.start_time, leistungen=leistung,
      notes = CASE
        WHEN btrim(coalesce(notes,''))='' THEN coalesce(notiz,notes)
        WHEN notes ~ E'(^|\n)Abschluss zurückgenommen [0-9.: ]+$' THEN
          notes || E'\nErneut abgeschlossen ' || zeitpunkt
            || CASE WHEN notiz IS NULL OR starts_with(notes, notiz || E'\n') THEN '' ELSE ': ' || notiz END
        WHEN notiz IS NULL OR notes=notiz OR starts_with(notes, notiz || E'\n') THEN notes
        ELSE notes || E'\nErgänzung ' || zeitpunkt || ': ' || notiz END
      WHERE booking_id=termin.id AND prescription_id=rx.id AND status='planned';
    UPDATE public.prescription_diagnostik SET status='done', done_at=termin.start_time
      WHERE booking_id=termin.id AND prescription_id=rx.id AND status='planned';
    IF EXISTS (SELECT FROM public.prescription_sessions WHERE booking_id=termin.id AND prescription_id=rx.id AND status<>'done') THEN
      RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='STATUS';
    END IF;
    SELECT count(*) FILTER (WHERE status='done'), count(*) FILTER (WHERE status='planned' AND booking_id IS NOT NULL),
      count(*) FILTER (WHERE status='done' AND ergaenzend_erbracht),
      min((done_at AT TIME ZONE 'Europe/Berlin')::date) FILTER (WHERE status='done')
      INTO erbracht, offen, weitere, beginn FROM public.prescription_sessions WHERE prescription_id=rx.id;
    -- Diagnostik ist möglicher Behandlungsbeginn und hält die Verordnung offen, zählt aber nie als Einheit.
    SELECT least(beginn, min((done_at AT TIME ZONE 'Europe/Berlin')::date) FILTER (WHERE status='done')),
      offen + count(*) FILTER (WHERE status='planned' AND booking_id IS NOT NULL)
      INTO beginn, offen FROM public.prescription_diagnostik WHERE prescription_id=rx.id;
    IF rx.ergaenzend_position IS NOT NULL THEN
      max_ergaenzend := coalesce(nullif(rx.ergaenzend_einheiten,0),nullif(rx.vorrangig_einheiten,0),rx.anzahl_einheiten,0);
      UPDATE public.prescription_sessions SET ergaenzend_erbracht=true
        WHERE id IN (SELECT id FROM public.prescription_sessions
          WHERE prescription_id=rx.id AND booking_id=termin.id AND status='done' AND NOT ergaenzend_erbracht
          ORDER BY session_number LIMIT greatest(0,max_ergaenzend-weitere));
    END IF;

    SELECT sum(sitzungen) INTO weitere FROM public.heilmittel_sitzungen(rx.therapie_bereich, rx.heilmittel_items, rx.anzahl_einheiten, rx.doppelbehandlung,
      public.altsystem_einheiten(rx.therapie_bereich, rx.hinweise));
    -- erbracht>0: ohne diese Bedingung wäre eine Verordnung ohne Mengenangabe nach der Diagnostik schon „fertig“.
    -- Blanko hat keine Menge und endet nur durch „Behandlung beenden“ oder Fristablauf. Physio-Blanko unverändert (GO nötig).
    faellig := offen=0 AND erbracht>0 AND erbracht >= coalesce(weitere,0)
      AND (rx.therapie_bereich='physio' OR NOT (coalesce(rx.is_blanko,false) OR rx.rezept_typ='blanko'));
    soll_beginn := CASE WHEN rx.therapie_bereich IN ('physio','ergo','stimme') THEN least(rx.behandlungsbeginn,beginn) ELSE rx.behandlungsbeginn END;
    soll_status := CASE WHEN rx.status IN ('confirmed','in_therapy') THEN CASE WHEN faellig THEN 'completed' ELSE 'in_therapy' END ELSE rx.status END;
    soll_abrechnung := CASE WHEN faellig AND rx.abrechnung_status IS NULL AND rx.abrechnung_status_manuell_am IS NULL THEN 'bereit' ELSE rx.abrechnung_status END;
    IF (soll_beginn,soll_status,soll_abrechnung) IS DISTINCT FROM (rx.behandlungsbeginn,rx.status,rx.abrechnung_status) THEN
      UPDATE public.prescriptions SET behandlungsbeginn=soll_beginn, status=soll_status, abrechnung_status=soll_abrechnung WHERE id=rx.id;
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='VERORDNUNG_FEHLT'; END IF;
    END IF;
    verarbeitet := array_append(verarbeitet,rx.id);
  END LOOP;

  IF termin.status <> 'completed' OR (termin.hausbesuch AND termin.fahrt_status='fahrt_arrived') THEN
    UPDATE public.bookings SET status='completed',
      fahrt_status=CASE WHEN hausbesuch AND fahrt_status='fahrt_arrived' THEN 'fahrt_return_pending' ELSE fahrt_status END
      WHERE id=termin.id;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TERMIN_GEAENDERT'; END IF;
  END IF;
  -- Verfasser der Ergänzung festhalten (legal-de): die Notiz selbst trägt nur den Zeitpunkt.
  IF ergaenzt THEN
    INSERT INTO public.booking_status_korrekturen(owner_id,booking_id,alter_status,neuer_status,grund,geaendert_von)
      VALUES (mandant,termin.id,termin.status,'completed','Sitzungsnotiz beim Abschluss ergänzt',auth.uid());
  END IF;
  -- 0190: Wiederholter Aufruf mit demselben Text (Verbindung abgebrochen) legt keinen zweiten Eintrag an.
  IF eintrag IS NOT NULL AND NOT EXISTS (SELECT FROM public.behandlungsnotizen n WHERE n.booking_id=termin.id
      AND n.verfasst_von=auth.uid() AND n.text=eintrag AND n.storniert_am IS NULL) THEN
    INSERT INTO public.behandlungsnotizen(owner_id,business_id,lead_id,booking_id,prescription_id,datum,kategorie,text)
      VALUES (mandant,termin.business_id,patient,termin.id,CASE WHEN cardinality(rx_ids)=1 THEN rx_ids[1] END,
        (termin.start_time AT TIME ZONE 'Europe/Berlin')::date,'behandlung',eintrag);
  END IF;
  RETURN verarbeitet;
END;
$function$;
ALTER FUNCTION public.sitzung_abschliessen(uuid,timestamptz,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.sitzung_abschliessen(uuid,timestamptz,text,jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.sitzung_abschliessen(uuid,timestamptz,text,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.sitzung_ruecknahme_sperre(p_booking_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  mandant uuid := public.auth_tenant_id();
  sitzungen uuid[];
  rx_ids uuid[];
BEGIN
  IF mandant IS NULL OR auth.uid() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='PT401', MESSAGE='ANMELDUNG';
  END IF;
  PERFORM 1 FROM public.bookings WHERE id=p_booking_id AND owner_id=mandant;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT404', MESSAGE='TERMIN_FEHLT'; END IF;

  -- Erbrachte Diagnostik sperrt genauso wie eine erbrachte Einheit.
  SELECT array_agg(l.id), array_agg(DISTINCT l.prescription_id) INTO sitzungen, rx_ids FROM (
    SELECT id, prescription_id FROM public.prescription_sessions WHERE booking_id=p_booking_id AND status='done'
    UNION ALL SELECT id, prescription_id FROM public.prescription_diagnostik WHERE booking_id=p_booking_id AND status='done') l;
  IF sitzungen IS NULL THEN RETURN NULL; END IF;

  IF EXISTS (SELECT FROM unnest(rx_ids) r(id) WHERE NOT EXISTS (
       SELECT FROM public.prescriptions rx WHERE rx.id=r.id AND rx.owner_id=mandant)) THEN
    RETURN 'VERORDNUNG_FEHLT';
  END IF;
  IF EXISTS (SELECT FROM public.prescriptions WHERE id=ANY(rx_ids) AND extern_abgerechnet_am IS NOT NULL) THEN
    RETURN 'EXTERN';
  END IF;
  IF EXISTS (SELECT FROM public.prescriptions WHERE id=ANY(rx_ids)
       AND (belegnummer IS NOT NULL OR abrechnung_id IS NOT NULL OR status IN ('billed','cancelled')
            OR coalesce(abrechnung_status,'bereit') <> 'bereit'))
     OR EXISTS (SELECT FROM public.prescription_session_abrechnungsanspruch WHERE prescription_session_id=ANY(sitzungen)) THEN
    RETURN 'ABGERECHNET';
  END IF;

  -- Entwürfe mitsperren: ein gleichzeitiger Rechnungsabschluss ist danach entweder sichtbar oder wartet.
  PERFORM 1 FROM public.invoices WHERE owner_id=mandant
    AND (prescription_id=ANY(rx_ids) OR verordnung_id=ANY(rx_ids)
      OR EXISTS (SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(line_items)='array' THEN line_items ELSE '[]'::jsonb END) z
           WHERE jsonb_typeof(z->'sitzung_ids')='array' AND z->'sitzung_ids' ?| sitzungen::text[])) ORDER BY id FOR SHARE;
  -- Zuzahlungsrechnungen sperren nicht: die Zuzahlung ist ab dem ersten Termin für die ganze Verordnung fällig.
  IF EXISTS (SELECT FROM public.invoices i WHERE i.owner_id=mandant
       AND i.status IN ('sent','paid') AND i.storno_von IS NULL AND i.invoice_type IS DISTINCT FROM 'zuzahlung'
       AND (i.prescription_id=ANY(rx_ids) OR i.verordnung_id=ANY(rx_ids)
         OR EXISTS (SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(i.line_items)='array' THEN i.line_items ELSE '[]'::jsonb END) z
              WHERE jsonb_typeof(z->'sitzung_ids')='array' AND z->'sitzung_ids' ?| sitzungen::text[]))) THEN
    RETURN 'RECHNUNG';
  END IF;
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sitzung_zuruecknehmen(p_booking_id uuid, p_startzeit timestamptz, p_grund text DEFAULT NULL, p_nur_pruefen boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  mandant uuid := public.auth_tenant_id();
  termin public.bookings%ROWTYPE;
  rx public.prescriptions%ROWTYPE;
  rx_ids uuid[];
  rx_id uuid;
  sperre text;
  grund text := left(nullif(btrim(coalesce(p_grund,'')),''),500);
  tag date;
  heute date := (statement_timestamp() AT TIME ZONE 'Europe/Berlin')::date;
  uebrig date;
  naechster date;
  verordnungen jsonb := '[]';
  kassiert numeric;
  notiz boolean;
  entwurf boolean;
  anzahl integer;
  anzahl_diagnostik integer;
  nur_pruefen boolean := coalesce(p_nur_pruefen,true);   -- NULL schreibt nie (guvenlik)
  zeitpunkt text := to_char(statement_timestamp() AT TIME ZONE 'Europe/Berlin','DD.MM.YYYY HH24:MI');
BEGIN
  IF mandant IS NULL OR auth.uid() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='PT401', MESSAGE='ANMELDUNG';
  END IF;
  SELECT * INTO termin FROM public.bookings WHERE id=p_booking_id AND owner_id=mandant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT404', MESSAGE='TERMIN_FEHLT'; END IF;
  IF termin.start_time IS DISTINCT FROM p_startzeit OR p_startzeit IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TERMIN_GEAENDERT';
  END IF;
  IF termin.status IS DISTINCT FROM 'completed' OR termin.no_show THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='NICHT_ABGESCHLOSSEN';
  END IF;
  IF termin.is_group AND termin.group_parent_id IS NULL THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='GRUPPE'; END IF;
  IF termin.verordnung_id IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='PODO'; END IF;

  -- Bedienregel (E2), keine Mandantengrenze: Teammitglieder dürfen Termine per RLS ohnehin schreiben.
  tag := (termin.start_time AT TIME ZONE 'Europe/Berlin')::date;
  IF auth.uid() <> mandant AND (termin.user_id IS DISTINCT FROM auth.uid() OR tag <> heute) THEN
    RAISE EXCEPTION USING ERRCODE='PT403', MESSAGE='NUR_INHABER';
  END IF;

  PERFORM id FROM public.prescription_sessions WHERE booking_id=termin.id ORDER BY id FOR UPDATE;
  PERFORM id FROM public.prescription_diagnostik WHERE booking_id=termin.id ORDER BY id FOR UPDATE;
  SELECT array_agg(DISTINCT l.prescription_id ORDER BY l.prescription_id), coalesce(bool_or(btrim(coalesce(l.notes,''))<>''),false) INTO rx_ids, notiz FROM (
    SELECT prescription_id, notes FROM public.prescription_sessions WHERE booking_id=termin.id AND status='done'
    UNION ALL SELECT prescription_id, NULL FROM public.prescription_diagnostik WHERE booking_id=termin.id AND status='done') l;
  IF rx_ids IS NULL THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='KEINE_SITZUNG'; END IF;
  -- Mit festgeschriebener Teilnehmerzahl geht nur die ganze Gruppe zurück (gruppe_zuruecknehmen).
  IF termin.group_parent_id::text IS DISTINCT FROM current_setting('praxura.gruppe',true)
     AND EXISTS (SELECT FROM public.prescription_sessions WHERE booking_id=termin.id AND gruppe_teilnehmer IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='GRUPPE_GANZ';
  END IF;
  PERFORM id FROM public.prescriptions WHERE id=ANY(rx_ids) AND owner_id=mandant ORDER BY id FOR UPDATE;
  IF EXISTS (SELECT FROM public.prescriptions WHERE id=ANY(rx_ids) AND therapie_bereich='podo') THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='PODO';
  END IF;
  -- Erst nach den Zeilensperren prüfen, damit keine Abrechnung dazwischenkommt.
  sperre := public.sitzung_ruecknahme_sperre(termin.id);
  IF sperre IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE=sperre; END IF;

  SELECT coalesce(sum(amount_eur),0) INTO kassiert FROM public.belegliste
    WHERE owner_id=mandant AND prescription_id=ANY(rx_ids) AND type IN ('zuzahlung','storno','erstattung');

  -- Offener Rechnungsentwurf: nur Hinweis. RLS gilt, also sieht ihn nur, wer Rechnungen sehen darf.
  SELECT EXISTS (SELECT FROM public.invoices i WHERE i.owner_id=mandant AND i.status='draft' AND i.invoice_type IS DISTINCT FROM 'zuzahlung'
    AND (i.prescription_id=ANY(rx_ids) OR i.verordnung_id=ANY(rx_ids)
      OR EXISTS (SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(i.line_items)='array' THEN i.line_items ELSE '[]'::jsonb END) z
           JOIN public.prescription_sessions s ON s.booking_id=termin.id AND s.status='done'
           WHERE jsonb_typeof(z->'sitzung_ids')='array' AND z->'sitzung_ids' ? s.id::text))) INTO entwurf;

  IF NOT nur_pruefen THEN
    IF tag <> heute AND length(coalesce(grund,'')) < 3 THEN
      RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='GRUND';
    END IF;
    PERFORM set_config('praxura.einheit_frei', termin.id::text, true);
    UPDATE public.prescription_sessions SET status='planned', done_at=NULL, ergaenzend_erbracht=false, leistungen=NULL, gruppe_teilnehmer=NULL,
      notes=CASE WHEN btrim(coalesce(notes,''))='' THEN notes ELSE notes || E'\nAbschluss zurückgenommen ' || zeitpunkt END
      WHERE booking_id=termin.id AND status='done';
    GET DIAGNOSTICS anzahl = ROW_COUNT;
    UPDATE public.prescription_diagnostik SET status='planned', done_at=NULL
      WHERE booking_id=termin.id AND status='done';
    GET DIAGNOSTICS anzahl_diagnostik = ROW_COUNT;
    PERFORM set_config('praxura.einheit_frei', '', true);
    IF anzahl + anzahl_diagnostik = 0 THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='KEINE_SITZUNG'; END IF;
  END IF;

  FOREACH rx_id IN ARRAY rx_ids LOOP
    SELECT * INTO STRICT rx FROM public.prescriptions WHERE id=rx_id;
    SELECT min((l.done_at AT TIME ZONE 'Europe/Berlin')::date) INTO uebrig FROM (
      SELECT done_at FROM public.prescription_sessions WHERE prescription_id=rx.id AND status='done' AND booking_id IS DISTINCT FROM termin.id
      UNION ALL SELECT done_at FROM public.prescription_diagnostik WHERE prescription_id=rx.id AND status='done' AND booking_id IS DISTINCT FROM termin.id) l;
    SELECT min((b.start_time AT TIME ZONE 'Europe/Berlin')::date) INTO naechster FROM (
      SELECT booking_id FROM public.prescription_sessions WHERE prescription_id=rx.id AND status='planned'
      UNION ALL SELECT booking_id FROM public.prescription_diagnostik WHERE prescription_id=rx.id AND status='planned') s
      JOIN public.bookings b ON b.id=s.booking_id
      WHERE b.id<>termin.id AND b.status='confirmed' AND b.start_time>=statement_timestamp();
    verordnungen := verordnungen || jsonb_build_object('id',rx.id,'ausstellungsdatum',rx.ausstellungsdatum,
      'is_dringend',coalesce(rx.is_dringend,false),
      'erste_sitzung',rx.behandlungsbeginn IS NOT DISTINCT FROM tag AND (uebrig IS NULL OR uebrig>tag),
      'naechster_beginn',coalesce(uebrig,naechster,heute));
    CONTINUE WHEN nur_pruefen;

    -- Beginn nur anfassen, wenn er von diesem Tag stammt; „bereit“ nur, wenn kein Mensch es gesetzt hat.
    UPDATE public.prescriptions SET
      behandlungsbeginn=CASE WHEN therapie_bereich IN ('physio','ergo','stimme') AND behandlungsbeginn=tag THEN uebrig ELSE behandlungsbeginn END,
      status=CASE WHEN rx.status IN ('in_therapy','completed') THEN
        CASE WHEN EXISTS (SELECT FROM public.prescription_sessions s WHERE s.prescription_id=rx.id AND s.status='done')
            OR EXISTS (SELECT FROM public.prescription_diagnostik d WHERE d.prescription_id=rx.id AND d.status='done')
          THEN 'in_therapy' ELSE 'confirmed' END ELSE rx.status END,
      abrechnung_status=CASE WHEN rx.abrechnung_status='bereit' AND rx.abrechnung_status_manuell_am IS NULL THEN NULL ELSE rx.abrechnung_status END
      WHERE id=rx.id;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='VERORDNUNG_FEHLT'; END IF;
  END LOOP;

  IF NOT nur_pruefen THEN
    UPDATE public.bookings SET status='confirmed',
      fahrt_status=CASE WHEN fahrt_status='fahrt_return_pending' THEN 'fahrt_arrived' ELSE fahrt_status END
      WHERE id=termin.id;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TERMIN_GEAENDERT'; END IF;
    INSERT INTO public.booking_status_korrekturen(owner_id,booking_id,alter_status,neuer_status,grund,geaendert_von)
      VALUES (mandant,termin.id,'completed','confirmed','Abschluss zurückgenommen: ' || coalesce(grund,'am selben Tag'),auth.uid());
  END IF;
  RETURN jsonb_build_object('zurueckgenommen',NOT nur_pruefen,'selber_tag',tag=heute,'kassiert_eur',kassiert,
    'notiz_bleibt',notiz,'rechnung_entwurf',entwurf,'verordnungen',verordnungen);
END;
$function$;

-- Text aus 0185, nur der Ausweis kommt dazu (Altbestand: erbrachte Einheit an einem offenen Termin).
CREATE OR REPLACE FUNCTION public.termin_nicht_erschienen(p_booking_id uuid, p_startzeit timestamptz, p_grund text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  mandant uuid := public.auth_tenant_id();
  termin public.bookings%ROWTYPE;
  grund text := nullif(btrim(coalesce(p_grund,'')),'');
  links jsonb;
  erbracht uuid[];
  rx_ids uuid[];
  sperre text;
  anzahl integer;
BEGIN
  IF mandant IS NULL OR auth.uid() IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='PT401', MESSAGE='ANMELDUNG';
  END IF;
  SELECT * INTO termin FROM public.bookings WHERE id=p_booking_id AND owner_id=mandant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT404', MESSAGE='TERMIN_FEHLT'; END IF;
  IF termin.start_time IS DISTINCT FROM p_startzeit OR p_startzeit IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TERMIN_GEAENDERT';
  END IF;
  IF termin.start_time > statement_timestamp() THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='ZUKUNFT'; END IF;
  -- Der Knopf steht nur an offenen Terminen. Hat jemand inzwischen abgeschlossen, führt der Weg über die Rücknahme (E2).
  IF termin.status='completed' THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='ABGESCHLOSSEN'; END IF;
  IF termin.status IN ('cancelled','no_show') THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TERMIN_GEAENDERT'; END IF;

  -- Gleiche Sperrreihenfolge wie sitzung_abschliessen: Termin, Einheiten, Verordnungen.
  PERFORM id FROM public.prescription_sessions WHERE booking_id=termin.id ORDER BY id FOR UPDATE;
  -- Eine abgesagte Einheit bleibt abgesagt.
  SELECT coalesce(jsonb_agg(jsonb_build_object('session_id',id,'prescription_id',prescription_id,
           'session_number',session_number,'heilmittel_index',heilmittel_index) ORDER BY session_number,id),'[]'::jsonb),
         array_agg(DISTINCT prescription_id), array_agg(DISTINCT prescription_id) FILTER (WHERE status='done')
    INTO links, rx_ids, erbracht FROM public.prescription_sessions WHERE booking_id=termin.id AND status<>'cancelled';

  -- Altbestand: erbrachte Einheit an einem offenen Termin. Erst nach den Zeilensperren prüfen.
  IF erbracht IS NOT NULL THEN
    PERFORM id FROM public.prescriptions WHERE id=ANY(erbracht) AND owner_id=mandant ORDER BY id FOR UPDATE;
    sperre := public.sitzung_ruecknahme_sperre(termin.id);
    IF sperre IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE=sperre; END IF;
  END IF;

  -- Rückfahrkarte für „Status korrigieren“ (0016) anhängen, nie überschreiben.
  UPDATE public.bookings SET status='no_show', no_show=true, no_show_noted_at=statement_timestamp(),
    cancellation_reason=coalesce(grund,cancellation_reason),
    no_show_session_links=(CASE WHEN jsonb_typeof(no_show_session_links)='array' THEN no_show_session_links ELSE '[]'::jsonb END) || links
    WHERE id=termin.id;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TERMIN_GEAENDERT'; END IF;
  -- ergaenzend_erbracht bleibt stehen: zählt nur an erbrachten Einheiten, und „Doch behandelt“ stellt es nicht wieder her.
  PERFORM set_config('praxura.einheit_frei', termin.id::text, true);
  UPDATE public.prescription_sessions SET booking_id=NULL, status='planned', done_at=NULL
    WHERE booking_id=termin.id AND status<>'cancelled';
  GET DIAGNOSTICS anzahl = ROW_COUNT;
  PERFORM set_config('praxura.einheit_frei', '', true);
  IF anzahl <> jsonb_array_length(links) THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TERMIN_GEAENDERT'; END IF;
  IF erbracht IS NOT NULL THEN
    INSERT INTO public.booking_status_korrekturen(owner_id,booking_id,alter_status,neuer_status,grund,geaendert_von)
      VALUES (mandant,termin.id,coalesce(termin.status,'confirmed'),'no_show','Nicht erschienen: erbrachte Einheit freigegeben',auth.uid());
  END IF;

  RETURN jsonb_build_object('freigegeben',anzahl,'verordnungen',to_jsonb(coalesce(rx_ids,'{}'::uuid[])));
END;
$function$;

-- ── 5. Gruppe ──
-- p_teilnehmer: [{booking_id, erschienen, notiz?, leistungen?, grund?, ohne_einheit?}], genau die offenen Kinder.
-- Die Notiz je Person wird ein eigener Eintrag in behandlungsnotizen an deren Termin. Derselbe Text bei allen wird abgelehnt.
-- Namen anderer Teilnehmer erkennt die Datenbank nicht, darauf achtet die Oberfläche.
CREATE FUNCTION public.gruppe_abschliessen(p_gruppe_id uuid, p_startzeit timestamp with time zone, p_teilnehmer jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  mandant uuid := public.auth_tenant_id();
  kopf public.bookings%ROWTYPE;
  kind public.bookings%ROWTYPE;
  eintrag jsonb;
  offen uuid[];
  angegeben uuid[];
  rx_ids uuid[] := '{}';
  anwesend integer;
  abweichend integer;
BEGIN
  IF mandant IS NULL OR auth.uid() IS NULL THEN RAISE EXCEPTION USING ERRCODE='PT401', MESSAGE='ANMELDUNG'; END IF;
  IF jsonb_typeof(p_teilnehmer) IS DISTINCT FROM 'array' OR EXISTS (SELECT FROM jsonb_array_elements(p_teilnehmer) x
       WHERE jsonb_typeof(x) <> 'object' OR jsonb_typeof(x->'erschienen') IS DISTINCT FROM 'boolean'
         OR coalesce(x->>'booking_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TEILNEHMER_UNGUELTIG';
  END IF;
  IF (SELECT count(*)>1 AND count(DISTINCT btrim(x->>'notiz'))=1 FROM jsonb_array_elements(p_teilnehmer) x
       WHERE x->'erschienen'='true'::jsonb AND btrim(coalesce(x->>'notiz',''))<>'') THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='NOTIZ_GRUPPENTEXT';
  END IF;
  -- Erst Kinder, dann Kopf: gleiche Reihenfolge wie der Abschluss eines einzelnen Kindes.
  PERFORM id FROM public.bookings WHERE group_parent_id=p_gruppe_id AND owner_id=mandant ORDER BY id FOR UPDATE;
  SELECT * INTO kopf FROM public.bookings WHERE id=p_gruppe_id AND owner_id=mandant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT404', MESSAGE='TERMIN_FEHLT'; END IF;
  IF kopf.is_group IS NOT TRUE OR kopf.group_parent_id IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='KEINE_GRUPPE'; END IF;
  IF kopf.start_time IS DISTINCT FROM p_startzeit OR p_startzeit IS NULL THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TERMIN_GEAENDERT'; END IF;
  IF kopf.start_time > statement_timestamp() THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='ZUKUNFT'; END IF;
  IF kopf.status IS NULL OR kopf.status NOT IN ('confirmed','completed','no_show') THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='STATUS'; END IF;
  IF kopf.hausbesuch AND coalesce(kopf.fahrt_status,'') NOT IN ('fahrt_arrived','fahrt_return_pending','fahrt_completed') THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='FAHRT';
  END IF;

  SELECT coalesce(array_agg(id ORDER BY id),'{}') INTO offen FROM public.bookings
    WHERE group_parent_id=kopf.id AND owner_id=mandant AND coalesce(status,'confirmed') IN ('confirmed','pending');
  SELECT coalesce(array_agg((x->>'booking_id')::uuid ORDER BY (x->>'booking_id')::uuid),'{}') INTO angegeben FROM jsonb_array_elements(p_teilnehmer) x;
  IF offen IS DISTINCT FROM angegeben THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TEILNEHMER_GEAENDERT'; END IF;
  IF NOT EXISTS (SELECT FROM public.bookings WHERE group_parent_id=kopf.id AND owner_id=mandant AND status IS DISTINCT FROM 'cancelled') THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='GRUPPE_LEER';
  END IF;

  PERFORM set_config('praxura.gruppe', kopf.id::text, true);
  FOR eintrag IN SELECT x FROM jsonb_array_elements(p_teilnehmer) x ORDER BY (x->>'booking_id')::uuid LOOP
    SELECT * INTO STRICT kind FROM public.bookings WHERE id=(eintrag->>'booking_id')::uuid AND owner_id=mandant;
    BEGIN
      IF kind.start_time IS DISTINCT FROM kopf.start_time THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TERMIN_GEAENDERT'; END IF;
      IF NOT (eintrag->>'erschienen')::boolean THEN
        -- „Nicht erschienen“ hat keinen Ort für einen Behandlungstext: anhalten statt still verwerfen.
        IF btrim(coalesce(eintrag->>'notiz',''))<>'' THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='NOTIZ_NICHT_SPEICHERBAR'; END IF;
        PERFORM public.termin_nicht_erschienen(kind.id, kind.start_time, eintrag->>'grund');
      ELSIF eintrag->'ohne_einheit' = 'true'::jsonb THEN
        IF EXISTS (SELECT FROM public.prescription_sessions WHERE booking_id=kind.id AND status<>'cancelled')
           OR EXISTS (SELECT FROM public.prescription_diagnostik WHERE booking_id=kind.id AND status<>'cancelled') THEN
          RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='EINHEIT_VORHANDEN';
        END IF;
        UPDATE public.bookings SET status='completed' WHERE id=kind.id;
        IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TERMIN_GEAENDERT'; END IF;
        -- Privat, ohne Verordnung: Patient kommt aus dem Termin. Ohne Patient oder ohne Recht 'notes' anhalten statt verlieren.
        IF btrim(coalesce(eintrag->>'notiz',''))<>'' THEN
          BEGIN
            INSERT INTO public.behandlungsnotizen(owner_id,business_id,lead_id,booking_id,datum,kategorie,text)
              VALUES (mandant,kind.business_id,kind.lead_id,kind.id,(kind.start_time AT TIME ZONE 'Europe/Berlin')::date,'behandlung',btrim(eintrag->>'notiz'));
          EXCEPTION WHEN insufficient_privilege OR check_violation THEN
            RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='NOTIZ_NICHT_SPEICHERBAR';
          END;
        END IF;
      ELSE
        rx_ids := rx_ids || public.sitzung_abschliessen(kind.id, kind.start_time, eintrag->>'notiz', eintrag->'leistungen');
      END IF;
    EXCEPTION WHEN SQLSTATE 'PT409' THEN
      -- Gleiche Meldung, dazu welches Kind (nur die ID, kein Name).
      RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE=SQLERRM, DETAIL=kind.id::text;
    END;
  END LOOP;

  -- Kopf erst schließen, wenn kein Kind mehr offen ist (guvenlik P3).
  IF EXISTS (SELECT FROM public.bookings WHERE group_parent_id=kopf.id AND owner_id=mandant AND coalesce(status,'confirmed') IN ('confirmed','pending')) THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TEILNEHMER_GEAENDERT';
  END IF;
  SELECT count(*) INTO anwesend FROM public.bookings WHERE group_parent_id=kopf.id AND owner_id=mandant AND status='completed';
  IF anwesend > 0 THEN
    UPDATE public.bookings SET status='completed', no_show=false,
      fahrt_status=CASE WHEN hausbesuch AND fahrt_status='fahrt_arrived' THEN 'fahrt_return_pending' ELSE fahrt_status END
      WHERE id=kopf.id;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TERMIN_GEAENDERT'; END IF;
  ELSIF kopf.status = 'confirmed' THEN
    PERFORM public.termin_nicht_erschienen(kopf.id, kopf.start_time, 'Niemand erschienen');
  END IF;

  -- Zahl festschreiben. Abgerechnete Einheiten bleiben, wie sie sind. Eine andere, schon festgeschriebene Zahl ändert nur
  -- die Rücknahme der ganzen Gruppe.
  FOR kind IN SELECT * FROM public.bookings WHERE group_parent_id=kopf.id AND owner_id=mandant AND status='completed' ORDER BY id LOOP
    CONTINUE WHEN public.sitzung_ruecknahme_sperre(kind.id) IS NOT NULL;
    IF EXISTS (SELECT FROM public.prescription_sessions WHERE booking_id=kind.id AND status='done' AND gruppe_teilnehmer<>anwesend) THEN
      RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='GRUPPE_GEAENDERT';
    END IF;
    UPDATE public.prescription_sessions SET gruppe_teilnehmer=anwesend WHERE booking_id=kind.id AND status='done' AND gruppe_teilnehmer IS NULL;
  END LOOP;
  PERFORM set_config('praxura.gruppe', '', true);

  SELECT count(*) INTO abweichend FROM public.prescription_sessions s JOIN public.bookings b ON b.id=s.booking_id
    WHERE b.group_parent_id=kopf.id AND b.owner_id=mandant AND s.status='done' AND s.gruppe_teilnehmer IS DISTINCT FROM anwesend;
  RETURN jsonb_build_object('anwesend',anwesend,'verordnungen',to_jsonb(rx_ids),'abgerechnet_abweichend',abweichend);
END;
$function$;
ALTER FUNCTION public.gruppe_abschliessen(uuid,timestamptz,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.gruppe_abschliessen(uuid,timestamptz,jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.gruppe_abschliessen(uuid,timestamptz,jsonb) TO authenticated;
COMMENT ON FUNCTION public.gruppe_abschliessen(uuid,timestamptz,jsonb) IS
  'Gruppe in einer Transaktion abschließen und Teilnehmerzahl festschreiben. DETAIL trägt bei Ablehnung die Termin-ID des Kindes. abgerechnet_abweichend > 0: abgerechnete Einheiten tragen eine andere Zahl, Hinweis auf mögliche Nachforderung.';

-- Ganze Gruppe wieder öffnen. Abgerechnete Kinder bleiben erledigt und behalten ihre Zahl; sie werden nur gemeldet.
-- „Nicht erschienen“ bleibt stehen (dafür gibt es „Doch behandelt“ am Kind).
CREATE FUNCTION public.gruppe_zuruecknehmen(p_gruppe_id uuid, p_startzeit timestamp with time zone, p_grund text DEFAULT NULL, p_nur_pruefen boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  mandant uuid := public.auth_tenant_id();
  kopf public.bookings%ROWTYPE;
  kind public.bookings%ROWTYPE;
  nur_pruefen boolean := coalesce(p_nur_pruefen,true);
  grund text := left(nullif(btrim(coalesce(p_grund,'')),''),500);
  tag date;
  heute date := (statement_timestamp() AT TIME ZONE 'Europe/Berlin')::date;
  kinder jsonb := '[]';
  abgerechnet integer := 0;
  geoeffnet integer := 0;
BEGIN
  IF mandant IS NULL OR auth.uid() IS NULL THEN RAISE EXCEPTION USING ERRCODE='PT401', MESSAGE='ANMELDUNG'; END IF;
  PERFORM id FROM public.bookings WHERE group_parent_id=p_gruppe_id AND owner_id=mandant ORDER BY id FOR UPDATE;
  SELECT * INTO kopf FROM public.bookings WHERE id=p_gruppe_id AND owner_id=mandant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT404', MESSAGE='TERMIN_FEHLT'; END IF;
  IF kopf.is_group IS NOT TRUE OR kopf.group_parent_id IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='KEINE_GRUPPE'; END IF;
  IF kopf.start_time IS DISTINCT FROM p_startzeit OR p_startzeit IS NULL THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TERMIN_GEAENDERT'; END IF;
  IF kopf.status IS DISTINCT FROM 'completed' THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='NICHT_ABGESCHLOSSEN'; END IF;
  tag := (kopf.start_time AT TIME ZONE 'Europe/Berlin')::date;
  IF auth.uid() <> mandant AND (kopf.user_id IS DISTINCT FROM auth.uid() OR tag <> heute) THEN
    RAISE EXCEPTION USING ERRCODE='PT403', MESSAGE='NUR_INHABER';
  END IF;
  IF NOT nur_pruefen AND tag <> heute AND length(coalesce(grund,'')) < 3 THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='GRUND'; END IF;

  PERFORM set_config('praxura.gruppe', kopf.id::text, true);
  FOR kind IN SELECT * FROM public.bookings WHERE group_parent_id=kopf.id AND owner_id=mandant AND status='completed' ORDER BY id LOOP
    IF NOT EXISTS (SELECT FROM public.prescription_sessions WHERE booking_id=kind.id AND status='done')
       AND NOT EXISTS (SELECT FROM public.prescription_diagnostik WHERE booking_id=kind.id AND status='done') THEN
      -- Teilnehmer ohne Einheit (privat, Selbstzahler)
      geoeffnet := geoeffnet + 1;
      CONTINUE WHEN nur_pruefen;
      UPDATE public.bookings SET status='confirmed' WHERE id=kind.id;
      IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TERMIN_GEAENDERT'; END IF;
      INSERT INTO public.booking_status_korrekturen(owner_id,booking_id,alter_status,neuer_status,grund,geaendert_von)
        VALUES (mandant,kind.id,'completed','confirmed','Gruppe zurückgenommen: ' || coalesce(grund,'am selben Tag'),auth.uid());
    ELSIF public.sitzung_ruecknahme_sperre(kind.id) IS NOT NULL THEN
      abgerechnet := abgerechnet + 1;
    ELSE
      kinder := kinder || (public.sitzung_zuruecknehmen(kind.id,kind.start_time,grund,nur_pruefen) || jsonb_build_object('booking_id',kind.id));
      geoeffnet := geoeffnet + 1;
    END IF;
  END LOOP;
  PERFORM set_config('praxura.gruppe', '', true);
  IF geoeffnet = 0 THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE=CASE WHEN abgerechnet > 0 THEN 'ABGERECHNET' ELSE 'KEINE_SITZUNG' END; END IF;

  IF NOT nur_pruefen THEN
    UPDATE public.bookings SET status='confirmed',
      fahrt_status=CASE WHEN fahrt_status='fahrt_return_pending' THEN 'fahrt_arrived' ELSE fahrt_status END
      WHERE id=kopf.id;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TERMIN_GEAENDERT'; END IF;
    INSERT INTO public.booking_status_korrekturen(owner_id,booking_id,alter_status,neuer_status,grund,geaendert_von)
      VALUES (mandant,kopf.id,'completed','confirmed','Gruppe zurückgenommen: ' || coalesce(grund,'am selben Tag'),auth.uid());
  END IF;
  RETURN jsonb_build_object('zurueckgenommen',NOT nur_pruefen,'geoeffnet',geoeffnet,'abgerechnet',abgerechnet,'kinder',kinder);
END;
$function$;
ALTER FUNCTION public.gruppe_zuruecknehmen(uuid,timestamptz,text,boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.gruppe_zuruecknehmen(uuid,timestamptz,text,boolean) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.gruppe_zuruecknehmen(uuid,timestamptz,text,boolean) TO authenticated;
COMMENT ON FUNCTION public.gruppe_zuruecknehmen(uuid,timestamptz,text,boolean) IS
  'Einziger Weg, eine festgeschriebene Teilnehmerzahl zu ändern: ganze Gruppe öffnen, danach gruppe_abschliessen erneut. abgerechnet = Zahl der Kinder, die unverändert bleiben.';

-- ── 6. Freigeben: erst jetzt dürfen Clients schreiben und die neuen Spalten gefüllt werden ──
GRANT INSERT, UPDATE, DELETE ON TABLE public.prescription_diagnostik TO authenticated;
GRANT INSERT, DELETE ON TABLE public.prescription_unterbrechungen TO authenticated;
ALTER TABLE public.prescription_sessions DROP CONSTRAINT prescription_sessions_leer_bis_schutz;
ALTER TABLE public.prescriptions DROP CONSTRAINT prescriptions_frequenz_geaendert_leer_bis_schutz;

NOTIFY pgrst, 'reload schema';
