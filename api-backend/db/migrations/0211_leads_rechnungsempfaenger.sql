-- 0211_leads_rechnungsempfaenger.sql — Abweichender Rechnungsempfänger am Patienten (Person oder Firma)
-- SaaS: angewandt 31.12.2026
-- Test: db/tests/0211_leads_rechnungsempfaenger.test.sql
-- Höchstens einer je Patient, deshalb Spalten an leads. Nur Privat- und Selbstzahlerrechnungen (legal-de 31.12.2026).
-- Beim Entwurfsspeichern wandert er in invoices.empfaenger_snapshot (art = 'dritter'). Die Einwilligung liegt in
-- patient_consents (consent_type 'schweigepflicht') und gilt nur für genau den dort genannten Empfänger.
-- Der Trigger prüft beim Abschluss, damit auch ein alter Browser-Tab nichts ohne Einwilligung ausstellt.
-- Reihenfolge: zuerst diese Migration, dann der Code (er liest die Spalten).
-- ZAEHLER: +2 Funktionen, +1 Trigger

ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS rechnung_an_art text,
  ADD COLUMN IF NOT EXISTS rechnung_an_beziehung text,
  ADD COLUMN IF NOT EXISTS rechnung_an_name text,
  ADD COLUMN IF NOT EXISTS rechnung_an_strasse text,
  ADD COLUMN IF NOT EXISTS rechnung_an_plz text,
  ADD COLUMN IF NOT EXISTS rechnung_an_ort text,
  ADD COLUMN IF NOT EXISTS rechnung_an_email text,
  ADD COLUMN IF NOT EXISTS rechnung_an_nachweis_am date,
  ADD COLUMN IF NOT EXISTS rechnung_an_kostenuebernahme_am date;

-- Ganz oder gar nicht: ohne Art alles leer, mit Art Name und vollständige Anschrift; Beziehung nur bei Personen.
ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS leads_rechnung_an_vollstaendig_check;
ALTER TABLE public.leads ADD CONSTRAINT leads_rechnung_an_vollstaendig_check CHECK (
  CASE
    WHEN rechnung_an_art IS NULL THEN num_nonnulls(rechnung_an_beziehung, rechnung_an_name, rechnung_an_strasse, rechnung_an_plz,
      rechnung_an_ort, rechnung_an_email, rechnung_an_nachweis_am, rechnung_an_kostenuebernahme_am) = 0
    WHEN rechnung_an_art = 'person' THEN num_nonnulls(rechnung_an_name, rechnung_an_strasse, rechnung_an_plz, rechnung_an_ort) = 4
      AND coalesce(rechnung_an_beziehung IN ('vertretung', 'betreuung', 'bevollmaechtigt', 'andere'), false)
      AND (rechnung_an_nachweis_am IS NULL OR rechnung_an_beziehung IN ('betreuung', 'bevollmaechtigt'))
    WHEN rechnung_an_art = 'firma' THEN num_nonnulls(rechnung_an_name, rechnung_an_strasse, rechnung_an_plz, rechnung_an_ort) = 4
      AND rechnung_an_beziehung IS NULL AND rechnung_an_nachweis_am IS NULL
    ELSE false
  END);

-- Längen so, dass Name, Straße, PLZ und Ort zusammen in patient_consents.empfaenger (300) passen.
ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS leads_rechnung_an_text_check;
ALTER TABLE public.leads ADD CONSTRAINT leads_rechnung_an_text_check CHECK (
      rechnung_an_name    = btrim(rechnung_an_name)    AND char_length(rechnung_an_name)    BETWEEN 1 AND 120
  AND rechnung_an_strasse = btrim(rechnung_an_strasse) AND char_length(rechnung_an_strasse) BETWEEN 1 AND 90
  AND rechnung_an_plz     = btrim(rechnung_an_plz)     AND char_length(rechnung_an_plz)     BETWEEN 1 AND 12
  AND rechnung_an_ort     = btrim(rechnung_an_ort)     AND char_length(rechnung_an_ort)     BETWEEN 1 AND 60
  AND char_length(rechnung_an_email) <= 200
  AND rechnung_an_email ~ '^[^[:space:]@<>,;]+@[^[:space:]@<>,;]+$');

COMMENT ON COLUMN public.leads.rechnung_an_art IS 'Abweichender Rechnungsempfänger: person | firma. NULL = Rechnung an den Patienten. Nur Privat-/Selbstzahlerrechnungen, nie Kasse, Zuzahlung, Ausfall oder BG.';
COMMENT ON COLUMN public.leads.rechnung_an_beziehung IS 'Nur person: vertretung (Patient unter 18) | betreuung | bevollmaechtigt | andere. Angabe der Praxis.';
COMMENT ON COLUMN public.leads.rechnung_an_nachweis_am IS 'Tag, an dem Betreuerausweis oder Vollmacht (umfasst Zahlungsangelegenheiten) eingesehen wurde.';
COMMENT ON COLUMN public.leads.rechnung_an_kostenuebernahme_am IS 'Datum der schriftlichen Kostenübernahme. NULL = zahlungspflichtig bleibt der Patient. Gesetzt = keine Mahnung an den Patienten.';

-- NULL = der Empfänger im Snapshot darf die Rechnung bekommen, sonst ein Kürzel für den Hinweistext.
-- p_entwurf: im Entwurf muss der Snapshot noch zur Akte passen; bei ausgestellten Rechnungen zählt nur die Berechtigung.
CREATE OR REPLACE FUNCTION public.rechnung_dritter_fehler(p_lead_id uuid, p_snap jsonb, p_entwurf boolean DEFAULT true)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
  l public.leads;
  v_heute date := (now() AT TIME ZONE 'Europe/Berlin')::date;
  v_diagnose boolean := coalesce(p_snap->>'diagnose', 'false') = 'true';
  v_bez text := p_snap->>'beziehung';
BEGIN
  IF p_snap->>'art' IS DISTINCT FROM 'dritter' THEN RETURN NULL; END IF;
  SELECT * INTO l FROM public.leads WHERE id = p_lead_id;
  IF NOT FOUND THEN RETURN 'PATIENT_FEHLT'; END IF;

  IF p_entwurf AND (l.rechnung_an_art, l.rechnung_an_beziehung, l.rechnung_an_name, l.rechnung_an_strasse,
        l.rechnung_an_plz || ' ' || l.rechnung_an_ort, l.rechnung_an_nachweis_am::text, l.rechnung_an_kostenuebernahme_am::text)
      IS DISTINCT FROM (p_snap->>'typ', v_bez, p_snap->>'name', p_snap->>'strasse',
        p_snap->>'plzOrt', p_snap->>'nachweis_am', p_snap->>'kostenuebernahme_am') THEN
    RETURN 'EMPFAENGER_GEAENDERT';
  END IF;

  IF p_snap->>'typ' = 'person' THEN
    IF v_bez = 'vertretung' AND l.geburtsdatum > (v_heute - interval '18 years')::date THEN RETURN NULL; END IF;
    IF v_bez IN ('betreuung', 'bevollmaechtigt') AND p_snap->>'nachweis_am' IS NOT NULL THEN RETURN NULL; END IF;
  END IF;

  -- Die Einwilligung schließt die Diagnose ausdrücklich aus.
  IF NOT v_diagnose AND EXISTS (SELECT 1 FROM public.patient_consents c
      WHERE c.owner_id = l.owner_id AND c.patient_id = l.id AND c.consent_type = 'schweigepflicht' AND c.revoked_at IS NULL
        AND c.text_version LIKE 'rechnung-dritte-' || (p_snap->>'typ') || '-%'
        AND c.empfaenger = (p_snap->>'name') || ', ' || (p_snap->>'strasse') || ', ' || (p_snap->>'plzOrt')) THEN
    RETURN NULL;
  END IF;

  RETURN CASE WHEN v_bez = 'vertretung' AND l.geburtsdatum IS NOT NULL THEN 'VOLLJAEHRIG'
              WHEN v_bez IN ('betreuung', 'bevollmaechtigt') THEN 'NACHWEIS_FEHLT'
              ELSE 'EINWILLIGUNG_FEHLT' END;
END;
$function$;
COMMENT ON FUNCTION public.rechnung_dritter_fehler(uuid, jsonb, boolean) IS
  'Darf der abweichende Empfänger im Snapshot die Rechnung bekommen? NULL = ja. Aufrufer: Trigger beim Abschluss, Rechnungsansicht vor Druck, Server vor PDF/E-Mail.';
REVOKE ALL ON FUNCTION public.rechnung_dritter_fehler(uuid, jsonb, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rechnung_dritter_fehler(uuid, jsonb, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.invoice_dritter_pruefen()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v_fehler text;
BEGIN
  IF coalesce(NEW.invoice_type, '') NOT IN ('privat', 'selbstzahler') THEN
    RAISE EXCEPTION 'Diese Rechnungsart geht nicht an eine andere Person oder Firma. Bitte die Rechnung öffnen und erneut speichern.'
      USING ERRCODE = 'check_violation';
  END IF;
  v_fehler := public.rechnung_dritter_fehler(NEW.patient_id, NEW.empfaenger_snapshot, true);
  IF v_fehler = 'EMPFAENGER_GEAENDERT' THEN
    RAISE EXCEPTION 'Der Rechnungsempfänger wurde in der Patientenakte geändert. Bitte die Rechnung öffnen und erneut speichern.'
      USING ERRCODE = 'check_violation';
  ELSIF v_fehler IS NOT NULL THEN
    RAISE EXCEPTION 'Für diesen Rechnungsempfänger liegt keine gültige Einwilligung vor. Bitte in der Patientenakte erfassen oder die Rechnung erneut speichern und an die Patientin bzw. den Patienten ausstellen.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.invoice_dritter_pruefen() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_invoice_dritter_pruefen ON public.invoices;
CREATE TRIGGER trg_invoice_dritter_pruefen BEFORE UPDATE ON public.invoices
  FOR EACH ROW WHEN (NEW.empfaenger_snapshot->>'art' = 'dritter' AND coalesce(OLD.status, 'draft') = 'draft' AND NEW.status IN ('sent', 'paid'))
  EXECUTE FUNCTION public.invoice_dritter_pruefen();

NOTIFY pgrst, 'reload schema';
