-- 0185_nicht_erschienen_atomar.sql — Ops #419: drei Restpunkte aus Restplan Schritt 6
-- SaaS: angewandt 14.12.2026
--
-- WAS:
--   1. termin_nicht_erschienen(termin, startzeit, grund): „Nicht erschienen“ in einer Transaktion. Bisher fragte der
--      Browser die Abrechnungssperre ab und schrieb danach in drei Einzelschritten; dazwischen konnte abgerechnet
--      werden, und ein Abbruch ließ die Einheit am ausgefallenen Termin hängen.
--   2. sitzung_zuruecknehmen() (Vollersatz, gleiche Signatur): kassiert_eur zählt Erstattungen (0183) mit.
--   3. booking_status_korrekturen: Eintragen nur unter eigenem Namen und nur zu Terminen der eigenen Praxis;
--      id und geaendert_am setzt allein die Datenbank (sonst ließe sich rückdatieren).
-- Beraten 14.12.2026: guvenlik, onprem (beide ohne Veto, Auflagen umgesetzt).
-- Alte Programmstände laufen weiter: keine Spalte, keine Signatur geändert, sitzung_ruecknahme_sperre bleibt.
-- ZAEHLER: +1 Funktion.

-- ── 1. Nicht erschienen ──
CREATE FUNCTION public.termin_nicht_erschienen(p_booking_id uuid, p_startzeit timestamptz, p_grund text DEFAULT NULL)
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
  UPDATE public.prescription_sessions SET booking_id=NULL, status='planned', done_at=NULL
    WHERE booking_id=termin.id AND status<>'cancelled';
  GET DIAGNOSTICS anzahl = ROW_COUNT;
  IF anzahl <> jsonb_array_length(links) THEN RAISE EXCEPTION USING ERRCODE='PT409', MESSAGE='TERMIN_GEAENDERT'; END IF;
  IF erbracht IS NOT NULL THEN
    INSERT INTO public.booking_status_korrekturen(owner_id,booking_id,alter_status,neuer_status,grund,geaendert_von)
      VALUES (mandant,termin.id,coalesce(termin.status,'confirmed'),'no_show','Nicht erschienen: erbrachte Einheit freigegeben',auth.uid());
  END IF;

  RETURN jsonb_build_object('freigegeben',anzahl,'verordnungen',to_jsonb(coalesce(rx_ids,'{}'::uuid[])));
END;
$function$;
REVOKE ALL ON FUNCTION public.termin_nicht_erschienen(uuid,timestamptz,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.termin_nicht_erschienen(uuid,timestamptz,text) FROM anon;
REVOKE ALL ON FUNCTION public.termin_nicht_erschienen(uuid,timestamptz,text) FROM service_role;
GRANT EXECUTE ON FUNCTION public.termin_nicht_erschienen(uuid,timestamptz,text) TO authenticated;
COMMENT ON FUNCTION public.termin_nicht_erschienen(uuid,timestamptz,text) IS 'Offenen Termin als nicht erschienen festschreiben und seine Einheiten freigeben, alles in einer Transaktion. Die Zuordnung bleibt in bookings.no_show_session_links. Liefert Anzahl und Verordnungen.';

-- ── 2. Kassierter Betrag nach Erstattung ──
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

-- ── 3. Korrekturprotokoll nur unter eigenem Namen ──
ALTER POLICY "Booking-Korrekturen insert scoping" ON public.booking_status_korrekturen
  WITH CHECK (
    geaendert_von = auth.uid()
    AND (auth.uid() = owner_id OR auth.uid() IN (SELECT profiles.id FROM public.profiles WHERE profiles.owner_id = booking_status_korrekturen.owner_id))
    AND EXISTS (SELECT 1 FROM public.bookings b WHERE b.id = booking_status_korrekturen.booking_id AND b.owner_id = booking_status_korrekturen.owner_id)
  );
-- Spaltenrecht statt Zeitprüfung in der Policy: der Default hängt an der Sitzungszeitzone (Box).
REVOKE INSERT ON public.booking_status_korrekturen FROM anon, authenticated;
GRANT INSERT (owner_id, business_id, booking_id, alter_status, neuer_status, grund, geaendert_von)
  ON public.booking_status_korrekturen TO authenticated;

NOTIFY pgrst, 'reload schema';
