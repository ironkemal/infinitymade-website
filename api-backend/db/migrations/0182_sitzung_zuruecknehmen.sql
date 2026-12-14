-- 0182_sitzung_zuruecknehmen.sql — Ops #419, Restplan Schritt 6 (B-18): Sitzungsabschluss zurücknehmen
-- SaaS: angewandt 14.12.2026
--
-- Melih 13.12.2026 (E2): Therapeut eigene Termine am selben Tag, Inhaber bis zur Abrechnung.
-- Beraten 14.12.2026: guvenlik, onprem, legal-de.
--
-- WAS:
--   1. sitzung_ruecknahme_sperre(termin): EIN Ort für „darf eine erbrachte Einheit noch frei werden?“.
--      SECURITY DEFINER, weil Therapeuten Abrechnungsansprüche und Rechnungen nicht sehen; ohne das ginge
--      die Sperre still durch. Liefert nur einen Code, keine Beträge oder Nummern.
--   2. sitzung_zuruecknehmen(termin, startzeit, grund, nur_pruefen): Gegenstück zu sitzung_abschliessen (0128),
--      alles in einer Transaktion, mit Zeile in booking_status_korrekturen.
--   3. booking_raum_automatisch() (Vollersatz): completed -> confirmed ohne Feldänderung behält den Raum.
--   4. sitzung_abschliessen() (Vollersatz, gleiche Signatur): vorhandene Notiz wird ergänzt statt überschrieben.
-- Podologie behält ihren eigenen Rückweg (module/podo-storno.js).
-- Alte Programmstände laufen weiter: keine Spalte, keine Signatur geändert.
-- ZAEHLER: +2 Funktionen.

-- ── 1. Sperre ──
CREATE FUNCTION public.sitzung_ruecknahme_sperre(p_booking_id uuid)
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

  SELECT array_agg(id), array_agg(DISTINCT prescription_id) INTO sitzungen, rx_ids
    FROM public.prescription_sessions WHERE booking_id=p_booking_id AND status='done';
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
REVOKE ALL ON FUNCTION public.sitzung_ruecknahme_sperre(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sitzung_ruecknahme_sperre(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.sitzung_ruecknahme_sperre(uuid) FROM service_role;
GRANT EXECUTE ON FUNCTION public.sitzung_ruecknahme_sperre(uuid) TO authenticated;
COMMENT ON FUNCTION public.sitzung_ruecknahme_sperre(uuid) IS 'Darf eine erbrachte Einheit dieses Termins wieder frei werden? NULL = ja, sonst ABGERECHNET, EXTERN, RECHNUNG oder VERORDNUNG_FEHLT. Nur für den eigenen Mandanten.';

-- ── 2. Rücknahme ──
CREATE FUNCTION public.sitzung_zuruecknehmen(p_booking_id uuid, p_startzeit timestamptz, p_grund text DEFAULT NULL, p_nur_pruefen boolean DEFAULT true)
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
  SELECT array_agg(DISTINCT prescription_id ORDER BY prescription_id), coalesce(bool_or(btrim(coalesce(notes,''))<>''),false)
    INTO rx_ids, notiz FROM public.prescription_sessions WHERE booking_id=termin.id AND status='done';
  IF rx_ids IS NULL THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='KEINE_SITZUNG'; END IF;
  PERFORM id FROM public.prescriptions WHERE id=ANY(rx_ids) AND owner_id=mandant ORDER BY id FOR UPDATE;
  IF EXISTS (SELECT FROM public.prescriptions WHERE id=ANY(rx_ids) AND therapie_bereich='podo') THEN
    RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='PODO';
  END IF;
  -- Erst nach den Zeilensperren prüfen, damit keine Abrechnung dazwischenkommt.
  sperre := public.sitzung_ruecknahme_sperre(termin.id);
  IF sperre IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE=sperre; END IF;

  SELECT coalesce(sum(amount_eur),0) INTO kassiert FROM public.belegliste
    WHERE owner_id=mandant AND prescription_id=ANY(rx_ids) AND type IN ('zuzahlung','storno');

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
    UPDATE public.prescription_sessions SET status='planned', done_at=NULL, ergaenzend_erbracht=false,
      notes=CASE WHEN btrim(coalesce(notes,''))='' THEN notes ELSE notes || E'\nAbschluss zurückgenommen ' || zeitpunkt END
      WHERE booking_id=termin.id AND status='done';
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='KEINE_SITZUNG'; END IF;
  END IF;

  FOREACH rx_id IN ARRAY rx_ids LOOP
    SELECT * INTO STRICT rx FROM public.prescriptions WHERE id=rx_id;
    SELECT min((done_at AT TIME ZONE 'Europe/Berlin')::date) INTO uebrig FROM public.prescription_sessions
      WHERE prescription_id=rx.id AND status='done' AND booking_id IS DISTINCT FROM termin.id;
    SELECT min((b.start_time AT TIME ZONE 'Europe/Berlin')::date) INTO naechster
      FROM public.prescription_sessions s JOIN public.bookings b ON b.id=s.booking_id
      WHERE s.prescription_id=rx.id AND s.status='planned' AND b.id<>termin.id AND b.status='confirmed' AND b.start_time>=statement_timestamp();
    verordnungen := verordnungen || jsonb_build_object('id',rx.id,'ausstellungsdatum',rx.ausstellungsdatum,
      'is_dringend',coalesce(rx.is_dringend,false),
      'erste_sitzung',rx.behandlungsbeginn IS NOT DISTINCT FROM tag AND (uebrig IS NULL OR uebrig>tag),
      'naechster_beginn',coalesce(uebrig,naechster,heute));
    CONTINUE WHEN nur_pruefen;

    -- Beginn nur anfassen, wenn er von diesem Tag stammt; „bereit“ nur, wenn kein Mensch es gesetzt hat.
    UPDATE public.prescriptions SET
      behandlungsbeginn=CASE WHEN therapie_bereich='physio' AND behandlungsbeginn=tag THEN uebrig ELSE behandlungsbeginn END,
      status=CASE WHEN rx.status IN ('in_therapy','completed') THEN
        CASE WHEN EXISTS (SELECT FROM public.prescription_sessions s WHERE s.prescription_id=rx.id AND s.status='done')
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
REVOKE ALL ON FUNCTION public.sitzung_zuruecknehmen(uuid,timestamptz,text,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sitzung_zuruecknehmen(uuid,timestamptz,text,boolean) FROM anon;
REVOKE ALL ON FUNCTION public.sitzung_zuruecknehmen(uuid,timestamptz,text,boolean) FROM service_role;
GRANT EXECUTE ON FUNCTION public.sitzung_zuruecknehmen(uuid,timestamptz,text,boolean) TO authenticated;
COMMENT ON FUNCTION public.sitzung_zuruecknehmen(uuid,timestamptz,text,boolean) IS 'Gegenstück zu sitzung_abschliessen: Termin wieder offen, Einheit geplant, Protokoll in booking_status_korrekturen. Mitarbeiter nur eigene Termine am selben Tag, Inhaber bis zur Abrechnung. p_nur_pruefen liefert nur die Angaben für die Rückfrage.';

-- ── 3. Raumautomatik ──
CREATE OR REPLACE FUNCTION public.booking_raum_automatisch()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  erforderlich text[] := '{}';
  geeignet uuid;
  eltern public.bookings%ROWTYPE;
  leistung record;
  automatisch boolean;
  online boolean := true;
  hat_leistung boolean := false;
BEGIN
  -- Explizite Wahl und automatische Zuweisung laufen unter demselben Standort-Lock.
  PERFORM pg_advisory_xact_lock(hashtextextended('raum:' || NEW.owner_id::text || ':' || COALESCE(NEW.business_id::text, '-'), 0));
  -- 0108: Raum gelöscht (FK ON DELETE SET NULL). Der alte Raum ist im selben Statement schon weg; nicht
  -- neu zuteilen, sonst scheitert das Löschen, wenn kein Ersatzraum frei ist (auch bei vergangenen Terminen).
  IF TG_OP = 'UPDATE' AND NEW.room_id IS NULL AND OLD.room_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.rooms r WHERE r.id = OLD.room_id) THEN
    NEW.room_automatisch := false;
    RETURN NEW;
  END IF;
  -- Ein bereits stattgefundener Termin darf seine damalige Raumbelegung behalten.
  -- 0182: ebenso der Rückweg (Abschluss zurücknehmen); ein erledigter Termin belegt seinen Raum ohnehin weiter.
  IF TG_OP = 'UPDATE' AND ((OLD.status = 'confirmed' AND NEW.status = 'completed') OR (OLD.status = 'completed' AND NEW.status = 'confirmed'))
     AND (NEW.owner_id, NEW.business_id, NEW.user_id, NEW.room_id, NEW.room_automatisch, NEW.hausbesuch,
          NEW.service_id, NEW.raum_service_ids, NEW.start_time, NEW.end_time, NEW.group_parent_id)
         IS NOT DISTINCT FROM
         (OLD.owner_id, OLD.business_id, OLD.user_id, OLD.room_id, OLD.room_automatisch, OLD.hausbesuch,
          OLD.service_id, OLD.raum_service_ids, OLD.start_time, OLD.end_time, OLD.group_parent_id)
  THEN RETURN NEW; END IF;
  automatisch := NEW.room_id IS NULL;
  IF TG_OP = 'UPDATE' THEN
    automatisch := automatisch OR (OLD.room_automatisch AND NEW.room_automatisch AND NEW.room_id IS NOT DISTINCT FROM OLD.room_id);
  END IF;
  IF NEW.raum_service_ids IS NOT NULL THEN
    IF COALESCE(array_ndims(NEW.raum_service_ids), 1) <> 1
       OR cardinality(NEW.raum_service_ids) > 30
       OR array_position(NEW.raum_service_ids, NULL) IS NOT NULL THEN
      RAISE EXCEPTION 'Für die Raumzuordnung sind höchstens 30 gültige Leistungen erlaubt.' USING ERRCODE = '23514';
    END IF;
    NEW.raum_service_ids := array_remove(NEW.raum_service_ids, NEW.service_id);
  END IF;
  FOR leistung IN
    SELECT s.*, ids.id AS requested_id FROM (
      SELECT NEW.service_id AS id WHERE NEW.service_id IS NOT NULL
      UNION SELECT unnest(NEW.raum_service_ids)
      UNION SELECT bl.service_id FROM public.booking_leistungen bl WHERE bl.booking_id = NEW.id AND NEW.raum_service_ids IS NULL
    ) ids LEFT JOIN public.services s ON s.id = ids.id
  LOOP
    IF leistung.id IS NULL
       OR COALESCE(leistung.owner_id, leistung.user_id) IS DISTINCT FROM NEW.owner_id
       OR (
         leistung.business_id IS NOT NULL
         AND NEW.business_id IS NOT NULL
         AND leistung.business_id <> NEW.business_id
         AND NOT EXISTS (
           SELECT 1 FROM public.data_sharing_settings dss
           WHERE dss.owner_id = NEW.owner_id AND dss.services IS TRUE
         )
       ) THEN
      RAISE EXCEPTION 'Leistung gehört nicht zu diesem Mandanten oder Standort.' USING ERRCODE = '23514';
    END IF;
    erforderlich := erforderlich || leistung.raum_ausstattung;
    hat_leistung := true;
    online := online AND COALESCE(leistung.is_online_meeting, false);
  END LOOP;
  IF NEW.group_parent_id IS NOT NULL THEN
    SELECT * INTO eltern FROM public.bookings WHERE id = NEW.group_parent_id;
    IF NOT FOUND OR eltern.owner_id IS DISTINCT FROM NEW.owner_id OR eltern.business_id IS DISTINCT FROM NEW.business_id THEN
      RAISE EXCEPTION 'Gruppentermin gehört nicht zu diesem Mandanten oder Standort.' USING ERRCODE = '23514';
    END IF;
    NEW.room_id := eltern.room_id;
    NEW.room_automatisch := eltern.room_automatisch;
    RETURN NEW;
  END IF;
  IF NOT automatisch THEN
    NEW.room_automatisch := false;
    IF NEW.status IN ('cancelled','no_show') OR (TG_OP = 'UPDATE' AND OLD.group_parent_id IS NULL
       AND OLD.status NOT IN ('cancelled','no_show') AND OLD.owner_id IS NOT DISTINCT FROM NEW.owner_id
       AND OLD.room_id IS NOT DISTINCT FROM NEW.room_id
       AND OLD.service_id IS NOT DISTINCT FROM NEW.service_id AND OLD.raum_service_ids IS NOT DISTINCT FROM NEW.raum_service_ids
       AND OLD.business_id IS NOT DISTINCT FROM NEW.business_id AND OLD.start_time IS NOT DISTINCT FROM NEW.start_time AND OLD.end_time IS NOT DISTINCT FROM NEW.end_time)
    THEN RETURN NEW; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.rooms r WHERE r.id = NEW.room_id AND r.owner_id = NEW.owner_id
        AND r.business_id IS NOT DISTINCT FROM NEW.business_id
    ) THEN
      RAISE EXCEPTION 'Raum gehört nicht zu diesem Mandanten oder Standort.' USING ERRCODE = '23514';
    END IF;
  ELSE
    NEW.room_id := NULL;
    NEW.room_automatisch := false;
    IF NEW.hausbesuch IS TRUE OR NEW.status IN ('cancelled', 'no_show') THEN RETURN NEW; END IF;
    IF hat_leistung AND online THEN RETURN NEW; END IF;
  END IF;
  SELECT COALESCE(array_agg(DISTINCT e ORDER BY e), '{}') INTO erforderlich FROM unnest(erforderlich) e;
  IF automatisch AND cardinality(erforderlich) = 0 AND NOT EXISTS (
    SELECT 1 FROM public.rooms r WHERE r.owner_id = NEW.owner_id
      AND r.business_id IS NOT DISTINCT FROM NEW.business_id AND r.aktiv
  ) THEN RETURN NEW; END IF;
  IF NEW.start_time IS NULL OR NEW.end_time IS NULL OR NEW.end_time <= NEW.start_time THEN
    RAISE EXCEPTION 'Für die Raumzuordnung werden Beginn und Ende des Termins benötigt.' USING ERRCODE = '23514';
  END IF;
  SELECT r.id INTO geeignet FROM public.rooms r
  WHERE r.owner_id = NEW.owner_id AND r.business_id IS NOT DISTINCT FROM NEW.business_id
    AND r.aktiv AND r.ausstattung @> erforderlich
    AND (automatisch OR r.id = NEW.room_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.bookings b WHERE b.owner_id = NEW.owner_id AND b.room_id = r.id
        AND b.id IS DISTINCT FROM NEW.id AND b.group_parent_id IS NULL
        AND b.status IS DISTINCT FROM 'cancelled' AND b.status IS DISTINCT FROM 'no_show'
        AND b.start_time < NEW.end_time AND b.end_time > NEW.start_time
    ) ORDER BY r.sort, r.name, r.id LIMIT 1;
  IF geeignet IS NULL THEN
    RAISE EXCEPTION 'Kein freier Raum mit der benötigten Ausstattung am Terminstandort verfügbar. Bitte Zeit oder Raumwahl prüfen.' USING ERRCODE = 'P0001';
  END IF;
  NEW.room_id := geeignet;
  NEW.room_automatisch := automatisch;
  RETURN NEW;
END;
$function$
;
REVOKE EXECUTE ON FUNCTION public.booking_raum_automatisch() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.booking_raum_automatisch() FROM anon;
REVOKE EXECUTE ON FUNCTION public.booking_raum_automatisch() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.booking_raum_automatisch() TO service_role;

-- ── 4. Abschluss ergänzt Notizen ──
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
  RETURN verarbeitet;
END;
$function$
;

NOTIFY pgrst, 'reload schema';
