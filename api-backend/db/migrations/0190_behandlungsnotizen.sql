-- 0190_behandlungsnotizen.sql — Behandlungsdokumentation als Zeitleiste (Physio/Ergo/Logo, 24.12.2026)
-- SaaS: angewandt 24.12.2026 (MCP, Ledger 20261224145130; Funktionskörper, Rechte und Zähler live gegen die Datei geprüft)
-- WARUM: Bisher gab es eine freie Notiz je Einheit (prescription_sessions.notes, ohne Verfasser und Historie) und einen
--        Sammeltext je Patient (patient_notes). Jetzt: beliebig viele Einträge je Termin mit Kategorie, Verfasser,
--        Fassungen und Storno mit Grund (§ 630f BGB: Änderung nur, wenn der ursprüngliche Inhalt erkennbar bleibt).
-- WAS: (1) modulzugriff_erlaubt(modul, standort): Modulrecht wie get_my_permissions, immer nur für den Aufrufer selbst.
--      (2) Tabelle behandlungsnotizen: Fassungen (eintrag_id, version, ist_aktuell), Schutz nach dem Muster 0168.
--          Korrigieren/Stornieren: nur Verfasser der ersten Fassung oder Inhaber. Das Recht 'notes' prüft die Datenbank.
--      (3) patient_dokumente.notiz_id: Foto/PDF zu einem Eintrag; sichtbar nur mit dem Recht 'notes'.
--      (4) sitzung_abschliessen(): die Notiz beim Abschluss wird ein Eintrag (gleiche Signatur). Ohne Recht 'notes' oder
--          ohne Patient bleibt der alte Weg (prescription_sessions.notes). Alte Notizen bleiben, wo sie sind.
--      (5) leads_dokumentation_schutz() und businesses_loeschschutz() kennen die neue Tabelle.
-- Vorprüfung: db-ustasi, guvenlik, onprem, physio, fonksiyon-ustasi 24.12.2026. Keine Datenmigration.
-- ZAEHLER: public_tablo +1, rls_policy +4, fonksiyon +4, trigger +6, index +7.

-- ── (1) Modulrecht ──
CREATE OR REPLACE FUNCTION public.modulzugriff_erlaubt(p_modul text, p_business uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $$
  -- p_business NULL = Recht an irgendeinem Standort der Praxis. Einzelfreigabe schlägt Gruppe, Doppelzeile: strengere gilt (0121).
  SELECT EXISTS (
    SELECT 1
      FROM public.profiles p
      JOIN public.businesses b ON b.owner_id = p.owner_id AND (p_business IS NULL OR b.id = p_business)
     WHERE p.id = (SELECT auth.uid())
       AND p.is_active IS TRUE
       AND COALESCE(
             (SELECT bool_and(o.has_access) FROM public.employee_scope_overrides o
               WHERE o.employee_id = p.id AND o.business_id = b.id AND o.module = p_modul),
             (SELECT bool_or(gs.has_access)
                FROM public.employee_business_assignments eba
                JOIN public.group_scopes gs ON gs.group_id = eba.group_id
               WHERE eba.employee_id = p.id AND eba.business_id = b.id AND gs.module = p_modul),
             false));
$$;
COMMENT ON FUNCTION public.modulzugriff_erlaubt(text, uuid) IS
  $$0190: Modulrecht des Aufrufers (nie eines anderen Kontos) an einem Standort; NULL = irgendein Standort der Praxis. Inhaber deckt die Policy selbst ab.$$;
REVOKE ALL ON FUNCTION public.modulzugriff_erlaubt(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.modulzugriff_erlaubt(text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.modulzugriff_erlaubt(text, uuid) TO authenticated;

-- ── (2) Tabelle ──
CREATE TABLE IF NOT EXISTS public.behandlungsnotizen (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id        uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  business_id     uuid REFERENCES public.businesses(id) ON DELETE SET NULL,
  lead_id         uuid NOT NULL REFERENCES public.leads(id) ON DELETE RESTRICT,
  booking_id      uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
  prescription_id uuid REFERENCES public.prescriptions(id) ON DELETE SET NULL,
  eintrag_id      uuid NOT NULL,
  version         integer NOT NULL DEFAULT 1,
  ist_aktuell     boolean NOT NULL DEFAULT true,
  datum           date NOT NULL,
  kategorie       text NOT NULL DEFAULT 'behandlung'
    CHECK (kategorie IN ('behandlung','befund','ziel','eigenuebung','besonderheit','absprache')),
  text            text NOT NULL CHECK (btrim(text) <> '' AND char_length(text) <= 8000),
  wichtig         boolean NOT NULL DEFAULT false,
  verfasst_von    uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  storniert_am    timestamptz,
  storniert_von   uuid,
  storno_grund    text,
  CONSTRAINT behandlungsnotizen_eintrag_version_uq UNIQUE (eintrag_id, version),
  CONSTRAINT behandlungsnotizen_storno_check CHECK (
    (storniert_am IS NULL AND storniert_von IS NULL AND storno_grund IS NULL)
    OR (storniert_am IS NOT NULL AND storno_grund IS NOT NULL AND char_length(btrim(storno_grund)) BETWEEN 3 AND 500))
);
ALTER TABLE public.behandlungsnotizen OWNER TO postgres;
COMMENT ON TABLE public.behandlungsnotizen IS '0190: Behandlungsdokumentation, ein Eintrag je Zeile und Fassung (§ 630f BGB). Ändern = neue Fassung, Löschen = Storno mit Grund.';
COMMENT ON COLUMN public.behandlungsnotizen.prescription_id IS 'Nur gesetzt, wenn eindeutig. Trägt ein Termin mehrere Verordnungen, bleibt es NULL; Zuordnung dann über booking_id → prescription_sessions.';
CREATE UNIQUE INDEX IF NOT EXISTS behandlungsnotizen_aktuell_uidx ON public.behandlungsnotizen (eintrag_id) WHERE ist_aktuell;
CREATE INDEX IF NOT EXISTS idx_behandlungsnotizen_lead ON public.behandlungsnotizen (owner_id, lead_id, datum DESC) WHERE ist_aktuell;
CREATE INDEX IF NOT EXISTS idx_behandlungsnotizen_booking ON public.behandlungsnotizen (booking_id) WHERE booking_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_behandlungsnotizen_prescription ON public.behandlungsnotizen (prescription_id) WHERE prescription_id IS NOT NULL;

-- Fassungen: läuft vor trg_set_business_id (Namensreihenfolge), damit der Standort der ersten Fassung gilt.
CREATE OR REPLACE FUNCTION public.behandlungsnotizen_fassung()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
DECLARE
  alt public.behandlungsnotizen%ROWTYPE;
  verfasser uuid;
  client boolean := current_setting('role') IN ('authenticated', 'anon') OR session_user IN ('authenticated', 'anon');
BEGIN
  NEW.eintrag_id := coalesce(NEW.eintrag_id, NEW.id);
  -- Wiederholter Versuch mit derselben id: der Primärschlüssel meldet 23505, der Client erkennt „schon gespeichert“.
  IF EXISTS (SELECT FROM public.behandlungsnotizen WHERE id = NEW.id) THEN RETURN NEW; END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('behandlungsnotizen'), pg_catalog.hashtext(NEW.eintrag_id::text));
  SELECT * INTO alt FROM public.behandlungsnotizen WHERE eintrag_id = NEW.eintrag_id AND ist_aktuell;
  IF FOUND THEN
    IF alt.owner_id IS DISTINCT FROM NEW.owner_id OR alt.lead_id IS DISTINCT FROM NEW.lead_id THEN
      RAISE EXCEPTION 'NOTIZ_FREMDER_EINTRAG' USING ERRCODE = '42501';
    END IF;
    IF alt.storniert_am IS NOT NULL THEN RAISE EXCEPTION 'DOKUMENTATION_STORNIERT' USING ERRCODE = '42501'; END IF;
    IF client THEN
      SELECT verfasst_von INTO verfasser FROM public.behandlungsnotizen WHERE eintrag_id = NEW.eintrag_id AND version = 1;
      IF auth.uid() IS DISTINCT FROM NEW.owner_id AND auth.uid() IS DISTINCT FROM verfasser THEN
        RAISE EXCEPTION 'NOTIZ_NUR_VERFASSER' USING ERRCODE = '42501';
      END IF;
      -- Der Client nennt die Fassung, die er schreiben will. Hat inzwischen jemand anders korrigiert, geht nichts still verloren.
      IF NEW.version IS DISTINCT FROM alt.version + 1 THEN RAISE EXCEPTION 'NOTIZ_VERALTET' USING ERRCODE = '23514'; END IF;
    END IF;
    UPDATE public.behandlungsnotizen SET ist_aktuell = false WHERE id = alt.id;
    NEW.version := alt.version + 1;
    NEW.business_id := alt.business_id;
    NEW.booking_id := alt.booking_id;
    NEW.prescription_id := alt.prescription_id;
    IF alt.booking_id IS NOT NULL THEN NEW.datum := alt.datum; END IF;
  ELSE
    NEW.version := 1;
    IF NEW.booking_id IS NOT NULL THEN
      SELECT (b.start_time AT TIME ZONE 'Europe/Berlin')::date, coalesce(b.business_id, NEW.business_id)
        INTO NEW.datum, NEW.business_id FROM public.bookings b WHERE b.id = NEW.booking_id;
    END IF;
  END IF;
  IF NEW.datum > (statement_timestamp() AT TIME ZONE 'Europe/Berlin')::date THEN
    RAISE EXCEPTION 'NOTIZ_ZUKUNFT' USING ERRCODE = '23514';
  END IF;
  NEW.ist_aktuell := true;
  IF client THEN
    NEW.verfasst_von := auth.uid();
    NEW.created_at := pg_catalog.now();
    NEW.storniert_am := NULL; NEW.storniert_von := NULL; NEW.storno_grund := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

-- Unveränderbar, unlöschbar; erlaubt sind nur das Ablösen durch eine neue Fassung und einmaliges Stornieren (Muster 0168).
CREATE OR REPLACE FUNCTION public.behandlungsnotizen_schutz()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
DECLARE
  verfasser uuid;
BEGIN
  IF current_setting('role') NOT IN ('authenticated', 'anon') AND session_user NOT IN ('authenticated', 'anon') THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'DOKUMENTATION_UNLOESCHBAR' USING ERRCODE = '42501'; END IF;

  IF pg_trigger_depth() > 1 AND OLD.ist_aktuell AND NOT NEW.ist_aktuell AND OLD.storniert_am IS NULL
    AND (to_jsonb(NEW) - 'ist_aktuell') = (to_jsonb(OLD) - 'ist_aktuell') THEN
    RETURN NEW;
  END IF;

  IF pg_trigger_depth() = 1 AND OLD.ist_aktuell AND OLD.storniert_am IS NULL AND NEW.storno_grund IS NOT NULL
    AND (to_jsonb(NEW) - ARRAY['storniert_am', 'storniert_von', 'storno_grund'])
      = (to_jsonb(OLD) - ARRAY['storniert_am', 'storniert_von', 'storno_grund']) THEN
    SELECT verfasst_von INTO verfasser FROM public.behandlungsnotizen WHERE eintrag_id = OLD.eintrag_id AND version = 1;
    IF auth.uid() IS DISTINCT FROM OLD.owner_id AND auth.uid() IS DISTINCT FROM verfasser THEN
      RAISE EXCEPTION 'NOTIZ_NUR_VERFASSER' USING ERRCODE = '42501';
    END IF;
    NEW.storniert_am := pg_catalog.now();
    NEW.storniert_von := auth.uid();
    NEW.storno_grund := pg_catalog.btrim(NEW.storno_grund);
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'DOKUMENTATION_UNVERAENDERBAR' USING ERRCODE = '42501';
END;
$function$;

-- Mandant, Patient, Termin, Verordnung und Standort müssen zusammengehören (gilt auch für service_role).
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
  -- Termine ohne verknüpften Patienten gehören zum Patienten ihrer Verordnung.
  IF NEW.booking_id IS NOT NULL AND NOT EXISTS (SELECT FROM public.bookings b
      WHERE b.id = NEW.booking_id AND b.owner_id = NEW.owner_id AND (b.lead_id = NEW.lead_id
        OR (b.lead_id IS NULL AND EXISTS (SELECT FROM public.prescription_sessions s JOIN public.prescriptions r ON r.id = s.prescription_id
              WHERE s.booking_id = b.id AND r.owner_id = NEW.owner_id AND r.patient_id = NEW.lead_id)))) THEN
    RAISE EXCEPTION 'behandlungsnotizen: booking_id gehoert nicht zu Mandant und Patient' USING ERRCODE = '23514';
  END IF;
  IF NEW.business_id IS NOT NULL AND NOT EXISTS (SELECT FROM public.businesses b
      WHERE b.id = NEW.business_id AND b.owner_id = NEW.owner_id) THEN
    RAISE EXCEPTION 'behandlungsnotizen: business_id gehoert nicht zum Mandanten' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.modulzugriff_erlaubt(text, uuid) OWNER TO postgres;
ALTER FUNCTION public.behandlungsnotizen_fassung() OWNER TO postgres;
ALTER FUNCTION public.behandlungsnotizen_schutz() OWNER TO postgres;
ALTER FUNCTION public.behandlungsnotizen_mandant_pruefen() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.behandlungsnotizen_fassung() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.behandlungsnotizen_schutz() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.behandlungsnotizen_mandant_pruefen() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS nur_lesen_sperre ON public.behandlungsnotizen;
CREATE TRIGGER nur_lesen_sperre BEFORE INSERT OR UPDATE OR DELETE ON public.behandlungsnotizen
  FOR EACH STATEMENT EXECUTE FUNCTION public.nur_lesen_sperre();
DROP TRIGGER IF EXISTS behandlungsnotizen_fassung_trg ON public.behandlungsnotizen;
CREATE TRIGGER behandlungsnotizen_fassung_trg BEFORE INSERT ON public.behandlungsnotizen
  FOR EACH ROW EXECUTE FUNCTION public.behandlungsnotizen_fassung();
DROP TRIGGER IF EXISTS behandlungsnotizen_schutz_trg ON public.behandlungsnotizen;
CREATE TRIGGER behandlungsnotizen_schutz_trg BEFORE UPDATE OR DELETE ON public.behandlungsnotizen
  FOR EACH ROW EXECUTE FUNCTION public.behandlungsnotizen_schutz();
DROP TRIGGER IF EXISTS trg_set_business_id ON public.behandlungsnotizen;
CREATE TRIGGER trg_set_business_id BEFORE INSERT ON public.behandlungsnotizen
  FOR EACH ROW EXECUTE FUNCTION public.set_business_id_default();
DROP TRIGGER IF EXISTS trg_zz_behandlungsnotizen_mandant ON public.behandlungsnotizen;
CREATE TRIGGER trg_zz_behandlungsnotizen_mandant
  BEFORE INSERT OR UPDATE OF owner_id, lead_id, booking_id, prescription_id, business_id ON public.behandlungsnotizen
  FOR EACH ROW EXECUTE FUNCTION public.behandlungsnotizen_mandant_pruefen();
DROP TRIGGER IF EXISTS trg_audit_write_behandlungsnotizen ON public.behandlungsnotizen;
CREATE TRIGGER trg_audit_write_behandlungsnotizen AFTER INSERT OR UPDATE OR DELETE ON public.behandlungsnotizen
  FOR EACH ROW EXECUTE FUNCTION public.audit_write_log();

ALTER TABLE public.behandlungsnotizen ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.behandlungsnotizen FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.behandlungsnotizen TO authenticated;
GRANT ALL ON TABLE public.behandlungsnotizen TO service_role;

-- Lesen: Recht an irgendeinem Standort genügt, sonst hätte die Zeitleiste stille Lücken. Schreiben: Recht am Standort der Zeile.
DROP POLICY IF EXISTS behandlungsnotizen_lesen ON public.behandlungsnotizen;
CREATE POLICY behandlungsnotizen_lesen ON public.behandlungsnotizen FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid())
    OR (owner_id = (SELECT p.owner_id FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
        AND (SELECT public.modulzugriff_erlaubt('notes', NULL))));
DROP POLICY IF EXISTS behandlungsnotizen_anlegen ON public.behandlungsnotizen;
CREATE POLICY behandlungsnotizen_anlegen ON public.behandlungsnotizen FOR INSERT TO authenticated
  WITH CHECK (owner_id = (SELECT auth.uid())
    OR (owner_id = (SELECT p.owner_id FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
        AND public.modulzugriff_erlaubt('notes', business_id)));
DROP POLICY IF EXISTS behandlungsnotizen_abloesen ON public.behandlungsnotizen;
CREATE POLICY behandlungsnotizen_abloesen ON public.behandlungsnotizen FOR UPDATE TO authenticated
  USING (owner_id = (SELECT auth.uid())
    OR (owner_id = (SELECT p.owner_id FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
        AND public.modulzugriff_erlaubt('notes', business_id)))
  WITH CHECK (owner_id = (SELECT auth.uid())
    OR (owner_id = (SELECT p.owner_id FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
        AND public.modulzugriff_erlaubt('notes', business_id)));

-- ── (3) Foto/PDF zu einem Eintrag ──
ALTER TABLE public.patient_dokumente
  ADD COLUMN IF NOT EXISTS notiz_id uuid REFERENCES public.behandlungsnotizen(id) ON DELETE RESTRICT;
COMMENT ON COLUMN public.patient_dokumente.notiz_id IS '0190: Anhang zu einem Eintrag in behandlungsnotizen (Fassung beim Hochladen; aktuelle Fassung über eintrag_id). Nur beim Anlegen setzbar.';
CREATE INDEX IF NOT EXISTS idx_patient_dokumente_notiz ON public.patient_dokumente (notiz_id) WHERE notiz_id IS NOT NULL;
DROP POLICY IF EXISTS patient_dokumente_notizrecht ON public.patient_dokumente;
CREATE POLICY patient_dokumente_notizrecht ON public.patient_dokumente AS RESTRICTIVE FOR ALL TO authenticated
  USING (notiz_id IS NULL OR owner_id = (SELECT auth.uid()) OR (SELECT public.modulzugriff_erlaubt('notes', NULL)))
  WITH CHECK (notiz_id IS NULL OR owner_id = (SELECT auth.uid()) OR (SELECT public.modulzugriff_erlaubt('notes', NULL)));
CREATE OR REPLACE FUNCTION public.patient_dokumente_mandant_pruefen()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_lead_owner uuid;
  v_formular_owner uuid;
  v_biz_owner uuid;
BEGIN
  SELECT l.owner_id INTO v_lead_owner FROM public.leads l WHERE l.id = NEW.lead_id;
  IF v_lead_owner IS NULL OR v_lead_owner IS DISTINCT FROM NEW.owner_id THEN
    RAISE EXCEPTION 'patient_dokumente: lead_id gehoert nicht zum Mandanten'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.formular_id IS NOT NULL THEN
    SELECT f.owner_id INTO v_formular_owner FROM public.praxis_formulare f WHERE f.id = NEW.formular_id;
    IF v_formular_owner IS NULL OR v_formular_owner IS DISTINCT FROM NEW.owner_id THEN
      RAISE EXCEPTION 'patient_dokumente: formular_id gehoert nicht zum Mandanten'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW.business_id IS NOT NULL THEN
    SELECT b.owner_id INTO v_biz_owner FROM public.businesses b WHERE b.id = NEW.business_id;
    IF v_biz_owner IS NULL OR v_biz_owner IS DISTINCT FROM NEW.owner_id THEN
      RAISE EXCEPTION 'patient_dokumente: business_id gehoert nicht zum Mandanten'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW.notiz_id IS NOT NULL AND NOT EXISTS (SELECT FROM public.behandlungsnotizen n
      WHERE n.id = NEW.notiz_id AND n.owner_id = NEW.owner_id AND n.lead_id = NEW.lead_id) THEN
    RAISE EXCEPTION 'patient_dokumente: notiz_id gehoert nicht zu Mandant und Patient' USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$function$
;
REVOKE ALL ON FUNCTION public.patient_dokumente_mandant_pruefen() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_zz_patient_dokumente_mandant ON public.patient_dokumente;
CREATE TRIGGER trg_zz_patient_dokumente_mandant
  BEFORE INSERT OR UPDATE OF owner_id, lead_id, formular_id, business_id, notiz_id ON public.patient_dokumente
  FOR EACH ROW EXECUTE FUNCTION public.patient_dokumente_mandant_pruefen();

-- ── (4) Abschluss schreibt in die Zeitleiste (Vollersatz der Fassung aus 0182, gleiche Signatur und Rechte) ──
CREATE OR REPLACE FUNCTION public.sitzung_abschliessen(p_booking_id uuid, p_startzeit timestamp with time zone, p_notiz text)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  mandant uuid := public.auth_tenant_id();
  termin public.bookings%ROWTYPE;
  rx public.prescriptions%ROWTYPE;
  rx_ids uuid[];
  items jsonb;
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
  SELECT array_agg(DISTINCT prescription_id ORDER BY prescription_id) INTO rx_ids
    FROM public.prescription_sessions WHERE booking_id=termin.id;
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

  FOREACH rx_id IN ARRAY rx_ids LOOP
    SELECT * INTO rx FROM public.prescriptions WHERE id=rx_id AND owner_id=mandant FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='VERORDNUNG_FEHLT'; END IF;
    IF rx.status='parsed' THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='ENTWURF'; END IF;
    IF rx.therapie_bereich='podo' THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='PODO'; END IF;
    IF EXISTS (SELECT FROM public.prescription_sessions WHERE booking_id=termin.id AND prescription_id=rx.id
      AND (status NOT IN ('planned','done') OR (status='planned' AND rx.status IN ('billed','cancelled')))) THEN
      RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='STATUS';
    END IF;
    IF rx.status IN ('billed','cancelled') THEN CONTINUE; END IF;

    -- 0182 (§ 630f BGB, legal-de): eine vorhandene Notiz wird nie überschrieben, nur mit Zeitpunkt ergänzt.
    ergaenzt := ergaenzt OR (notiz IS NOT NULL AND EXISTS (SELECT FROM public.prescription_sessions s
      WHERE s.booking_id=termin.id AND s.prescription_id=rx.id AND s.status='planned'
        AND btrim(coalesce(s.notes,''))<>'' AND s.notes<>notiz AND NOT starts_with(s.notes, notiz || E'\n')));
    UPDATE public.prescription_sessions SET status='done', done_at=termin.start_time,
      notes = CASE
        WHEN btrim(coalesce(notes,''))='' THEN coalesce(notiz,notes)
        WHEN notes ~ E'(^|\n)Abschluss zurückgenommen [0-9.: ]+$' THEN
          notes || E'\nErneut abgeschlossen ' || zeitpunkt
            || CASE WHEN notiz IS NULL OR starts_with(notes, notiz || E'\n') THEN '' ELSE ': ' || notiz END
        WHEN notiz IS NULL OR notes=notiz OR starts_with(notes, notiz || E'\n') THEN notes
        ELSE notes || E'\nErgänzung ' || zeitpunkt || ': ' || notiz END
      WHERE booking_id=termin.id AND prescription_id=rx.id AND status='planned';
    IF EXISTS (SELECT FROM public.prescription_sessions WHERE booking_id=termin.id AND prescription_id=rx.id AND status<>'done') THEN
      RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='STATUS';
    END IF;
    SELECT count(*) FILTER (WHERE status='done'), count(*) FILTER (WHERE status='planned' AND booking_id IS NOT NULL),
      count(*) FILTER (WHERE status='done' AND ergaenzend_erbracht),
      min((done_at AT TIME ZONE 'Europe/Berlin')::date) FILTER (WHERE status='done')
      INTO erbracht, offen, weitere, beginn FROM public.prescription_sessions WHERE prescription_id=rx.id;
    IF rx.ergaenzend_position IS NOT NULL THEN
      max_ergaenzend := coalesce(nullif(rx.ergaenzend_einheiten,0),nullif(rx.vorrangig_einheiten,0),rx.anzahl_einheiten,0);
      UPDATE public.prescription_sessions SET ergaenzend_erbracht=true
        WHERE id IN (SELECT id FROM public.prescription_sessions
          WHERE prescription_id=rx.id AND booking_id=termin.id AND status='done' AND NOT ergaenzend_erbracht
          ORDER BY session_number LIMIT greatest(0,max_ergaenzend-weitere));
    END IF;

    items := CASE WHEN jsonb_typeof(rx.heilmittel_items) = 'array' THEN rx.heilmittel_items ELSE '[]'::jsonb END;
    IF EXISTS (SELECT FROM jsonb_array_elements(items) it WHERE it->>'einheiten' IS NOT NULL) THEN
      SELECT sum(ceil((it->>'einheiten')::numeric / CASE WHEN it->>'doppelbehandlung'='true' THEN 2 ELSE 1 END))
        INTO weitere FROM jsonb_array_elements(items) it WHERE it->>'einheiten' ~ '^[0-9]+$';
    ELSE
      weitere := ceil(rx.anzahl_einheiten::numeric / CASE WHEN rx.doppelbehandlung THEN 2 ELSE 1 END);
    END IF;
    faellig := offen=0 AND erbracht >= coalesce(weitere,0);
    soll_beginn := CASE WHEN rx.therapie_bereich='physio' THEN least(rx.behandlungsbeginn,beginn) ELSE rx.behandlungsbeginn END;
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
$function$
;

-- ── (5) Löschschutz kennt die neue Tabelle (Vollersatz 0165/0164) ──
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
    OR EXISTS (SELECT 1 FROM public.behandlungsnotizen WHERE lead_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.messreihen WHERE lead_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.zuzahlung_befreiung WHERE patient_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.zuzahlung_guthaben WHERE patient_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.prescriptions WHERE patient_id = OLD.id) THEN
    RAISE EXCEPTION 'PATIENT_HAT_DOKUMENTATION' USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$function$
;
REVOKE ALL ON FUNCTION public.leads_dokumentation_schutz() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.businesses_loeschschutz()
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

  IF EXISTS (SELECT 1 FROM public.bookings WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.leads WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.prescriptions WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.invoices WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.abrechnung WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.ausfallrechnungen WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.anamnese WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.patient_notes WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.patient_dokumente WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.physio_befunde WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.behandlungsnotizen WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.fahrten WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.ueberweisungen WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.zuzahlung_befreiung WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.terapeut_zertifikat WHERE business_id = OLD.id) THEN
    RAISE EXCEPTION 'STANDORT_HAT_DATEN' USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$function$
;
REVOKE ALL ON FUNCTION public.businesses_loeschschutz() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
