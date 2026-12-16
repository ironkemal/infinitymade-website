-- 0187_rechnungszahlung_belegtyp.sql
-- SaaS: angewandt 16.12.2026 (Ledger 20261216124451, Melih GO)
--
-- Warum: Gesamttest 14.12.2026 (F-J1), gkv-302 + db-ustasi 16.12.2026. rechnung_zahlung_buchen (0179/0180/0183)
-- legte JEDE Rechnungszahlung mit Verordnung als belegliste.type='zuzahlung' mit prescription_id an — auch die
-- einer Privat-, Selbstzahler- oder BG-Rechnung — und setzte den Kassiervermerk der Verordnung. Im Mischfall
-- (Kassen-Verordnung mit gesetzlicher Zuzahlung UND Privatrechnung derselben Verordnung) galt die Privatzahlung
-- als kassierte Zuzahlung: Mahnwesen schweigt, echte Zuzahlung wird abgelehnt, Forderung nach § 43c geht
-- verloren. Erstattung und Storno setzten den Vermerk unabhaengig von der Rechnungsart zurueck.
-- Anzeige, CSV, Statistik und DATEV leiten die Art seit 36dd1773 schon aus der Rechnungsart ab (beleg-art.js).
--
-- Was (nur neue Buchungen; gespeicherte Belege bleiben unveraendert, GoBD; Live-Mischfaelle 16.12.: 0):
--   1. rechnung_zahlung_buchen: 'zuzahlung' + prescription_id nur, wenn die Rechnung eine Verordnung traegt
--      UND ihre Art nicht privat/selbstzahler/bg ist (NULL, gkv, zuzahlung unveraendert). Sonst 'rechnung'
--      ohne prescription_id (Bezug bleibt ueber invoice_id -> invoices.prescription_id). Rezeptvermerk
--      (Schritt 7) nur dann.
--   2. rechnung_zahlung_erstatten: Erstattungsbeleg uebernimmt die prescription_id des Originalbelegs
--      (ohne Original: Regel aus 1.) — sonst lehnte der Trigger die Erstattung einer neuen Privatzahlung ab
--      (23514) bzw. kuerzte den Saldo echter Zuzahlungen. Vermerk nur bei Zuzahlungsrechnungen zuruecknehmen.
--   3. rechnung_zahlung_stornieren: Gegenbeleg uebernahm die prescription_id schon vom Original; nur das
--      Zuruecknehmen des Vermerks haengt jetzt an der Rechnungsart.
--   Unveraendert: Trigger belegliste_storno_pruefen und zuzahlung_beleg_buchen (0186), Ausbuchungs-Riegel,
--   Signaturen, Sperr-Reihenfolge (Zahlung/Rechnung -> Verordnung ueber den Trigger -> Nummernkreis ->
--   prescriptions). Keine neue Tabelle, Spalte, Policy, Funktion.
--
-- Berater: gkv-302 (fachlich, Option c nur neue Buchungen), db-ustasi (drei Funktionen, prescription_id NULL,
-- Regel NOT IN wie beleg-art.js, kein Backfill, Trigger unveraendert), fonksiyon-ustasi.
-- Box: nur Datenbank; das Backend ruft dieselben Funktionen mit denselben Signaturen auf.

CREATE OR REPLACE FUNCTION public.rechnung_zahlung_erstatten(
  p_zahlung_id uuid,
  p_owner_id uuid,
  p_created_by uuid,
  p_betrag_eur numeric,
  p_erstattungsdatum date,
  p_gegenkonto_code text,
  p_gegenkonto_label text,
  p_grund text,
  p_zahlart text
) RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_z                 record;
  v_inv               record;
  v_grund             text;
  v_bereits_erstattet numeric(10,2);
  v_rest_erstattbar   numeric(10,2);
  v_beleg_id          uuid;
  v_beleg_nr          bigint;
  v_erstattung_id     uuid;
  v_gebucht_neu       numeric(10,2);
  v_offen_neu         numeric(10,2);
  v_pay_status        text;
  v_rx_beleg          uuid;
  v_orig_rx           uuid;
BEGIN
  v_grund := NULLIF(btrim(COALESCE(p_grund, '')), '');
  IF v_grund IS NULL THEN
    RAISE EXCEPTION 'Bitte einen Grund fuer die Erstattung angeben.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_betrag_eur IS NULL OR p_betrag_eur <= 0 THEN
    RAISE EXCEPTION 'Der Erstattungsbetrag muss ueber 0 EUR liegen.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_zahlart IS NULL OR p_zahlart NOT IN ('bar','ec','ueberweisung','paypal','sonstiges') THEN
    RAISE EXCEPTION 'Unbekannte oder fehlende Zahlart.' USING ERRCODE = 'check_violation';
  END IF;

  -- 1. Zahlungszeile sperren und pruefen.
  SELECT *
    INTO v_z
    FROM public.rechnung_zahlungen
   WHERE id = p_zahlung_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Zahlungsbuchung nicht gefunden.' USING ERRCODE = 'no_data_found';
  END IF;

  IF v_z.owner_id <> p_owner_id THEN
    RAISE EXCEPTION 'Die Zahlungsbuchung gehoert einem anderen Inhaber.' USING ERRCODE = '42501';
  END IF;

  IF v_z.art <> 'zahlung' THEN
    RAISE EXCEPTION 'Nur echte Zahlungseingaenge koennen erstattet werden.'
      USING ERRCODE = 'check_violation';
  END IF;

  -- 2. Rechnung sperren und pruefen.
  SELECT id, owner_id, status, payment_status, total_patient,
         patient_id, invoice_number, storno_von, invoice_type,
         COALESCE(prescription_id, verordnung_id) AS rezept_id
    INTO v_inv
    FROM public.invoices
   WHERE id = v_z.invoice_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rechnung nicht gefunden.' USING ERRCODE = 'no_data_found';
  END IF;

  IF v_inv.owner_id <> p_owner_id THEN
    RAISE EXCEPTION 'Die Rechnung gehoert einem anderen Inhaber.' USING ERRCODE = '42501';
  END IF;

  IF v_inv.status = 'cancelled' THEN
    RAISE EXCEPTION 'Auf eine bereits stornierte Rechnung kann nicht erstattet werden.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_inv.storno_von IS NOT NULL THEN
    RAISE EXCEPTION 'Auf einen Storno-Beleg kann nicht erstattet werden.'
      USING ERRCODE = 'check_violation';
  END IF;

  -- 3. Bereits storniert?
  IF EXISTS (
    SELECT 1 FROM public.rechnung_zahlungen
     WHERE storniert_zeile_id = v_z.id AND art = 'storno'
  ) THEN
    RAISE EXCEPTION 'Diese Zahlung wurde bereits storniert und kann nicht erstattet werden.'
      USING ERRCODE = 'unique_violation';
  END IF;

  -- 4. Hoechstens der gezahlte Betrag (abzueglich frueherer Teilerstattungen).
  SELECT COALESCE(sum(-betrag_eur), 0)::numeric(10,2)
    INTO v_bereits_erstattet
    FROM public.rechnung_zahlungen
   WHERE storniert_zeile_id = v_z.id
     AND art = 'erstattung';

  v_rest_erstattbar := (v_z.betrag_eur - v_bereits_erstattet)::numeric(10,2);
  IF v_rest_erstattbar <= 0 THEN
    RAISE EXCEPTION 'Diese Zahlung wurde bereits vollstaendig erstattet.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_betrag_eur > v_rest_erstattbar THEN
    RAISE EXCEPTION 'Erstattung uebersteigt den gezahlten Betrag (maximal % EUR erstattbar).',
      to_char(v_rest_erstattbar, 'FM999999990.00')
      USING ERRCODE = 'check_violation';
  END IF;

  -- 4b. 0187: Verordnungsbezug wie der Originalbeleg der Zahlung. So bleibt der Saldo je Verordnung stimmig:
  -- neue Privat-/Selbstzahler-/BG-Zahlungen tragen keine prescription_id, Altbelege 'zuzahlung' behalten sie.
  -- Ohne Originalbeleg gilt die Regel nach Rechnungsart wie in rechnung_zahlung_buchen.
  v_rx_beleg := CASE WHEN COALESCE(v_inv.invoice_type, '') NOT IN ('privat', 'selbstzahler', 'bg') THEN v_inv.rezept_id END;
  IF v_z.beleg_id IS NOT NULL THEN
    SELECT prescription_id INTO v_orig_rx
      FROM public.belegliste
     WHERE id = v_z.beleg_id AND owner_id = p_owner_id;
    IF FOUND THEN
      v_rx_beleg := v_orig_rx;
    END IF;
  END IF;

  -- 5. Kassenbuch-/Journalbeleg mit echtem Geldabfluss (type='erstattung', negativer Betrag).
  INSERT INTO public.belegliste
    (owner_id, type, amount_eur, patient_id, prescription_id, invoice_id,
     reference_text, zahlart, storno_reason, created_by)
  VALUES
    (p_owner_id, 'erstattung', -p_betrag_eur,
     v_inv.patient_id, v_rx_beleg, v_inv.id,
     'Erstattung Rechnung ' || COALESCE(v_inv.invoice_number, '') || ' (' || v_grund || ')',
     p_zahlart, v_grund, p_created_by)
  RETURNING id, beleg_nr INTO v_beleg_id, v_beleg_nr;

  -- 6. Erstattungszeile in rechnung_zahlungen.
  INSERT INTO public.rechnung_zahlungen
    (owner_id, invoice_id, art, betrag_eur, zahlungsdatum,
     gegenkonto_code, gegenkonto_label, bemerkung, storniert_zeile_id, beleg_id, created_by)
  VALUES
    (p_owner_id, v_inv.id, 'erstattung', -p_betrag_eur,
     COALESCE(p_erstattungsdatum, (now() AT TIME ZONE 'Europe/Berlin')::date),
     p_gegenkonto_code, p_gegenkonto_label, v_grund, v_z.id, v_beleg_id, p_created_by)
  RETURNING id INTO v_erstattung_id;

  -- 7. Neuen Zahlungsstand aus Ledger berechnen.
  SELECT COALESCE(sum(betrag_eur), 0)::numeric(10,2)
    INTO v_gebucht_neu
    FROM public.rechnung_zahlungen
   WHERE invoice_id = v_inv.id;

  v_offen_neu := GREATEST(0, (COALESCE(v_inv.total_patient, 0) - v_gebucht_neu)::numeric(10,2));
  v_pay_status := CASE
    WHEN v_gebucht_neu <= 0 THEN 'pending'
    WHEN v_gebucht_neu >= COALESCE(v_inv.total_patient, 0) THEN 'paid'
    ELSE 'partial'
  END;

  UPDATE public.invoices
     SET payment_status = v_pay_status,
         status         = CASE WHEN v_pay_status = 'paid' THEN 'paid' WHEN status = 'paid' THEN 'sent' ELSE status END,
         paid_at        = CASE WHEN v_pay_status = 'paid' THEN COALESCE(paid_at, now()) ELSE NULL END,
         payment_method = CASE WHEN v_gebucht_neu <= 0 THEN NULL ELSE payment_method END
   WHERE id = v_inv.id;

  -- 0187: Kassiervermerk nur bei Zuzahlungsrechnungen zuruecknehmen; ein Privat-Storno loescht ihn nie.
  IF v_inv.rezept_id IS NOT NULL AND COALESCE(v_inv.invoice_type, '') NOT IN ('privat', 'selbstzahler', 'bg') AND v_pay_status <> 'paid' THEN
    UPDATE public.prescriptions
       SET zuzahlung_kassiert_am  = NULL,
           zuzahlung_kassiert_von = NULL,
           zuzahlung_kassiert_eur = NULL,
           zuzahlung_zahlart      = NULL
     WHERE id = v_inv.rezept_id
       AND owner_id = p_owner_id
       AND zuzahlung_kassiert_am IS NOT NULL;
  END IF;

  RETURN jsonb_build_object(
    'erstattung_id',  v_erstattung_id,
    'beleg_nr',       v_beleg_nr,
    'payment_status', v_pay_status,
    'gebucht_eur',    v_gebucht_neu,
    'offen_eur',      v_offen_neu
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rechnung_zahlung_erstatten(uuid, uuid, uuid, numeric, date, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rechnung_zahlung_erstatten(uuid, uuid, uuid, numeric, date, text, text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.rechnung_zahlung_stornieren(
  p_zahlung_id uuid,
  p_owner_id uuid,
  p_created_by uuid,
  p_grund text DEFAULT NULL::text
) RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_z               record;
  v_inv             record;
  v_beleg           record;
  v_storno_id       uuid;
  v_storno_beleg_nr bigint := NULL;
  v_gebucht_neu     numeric(10,2);
  v_offen_neu       numeric(10,2);
  v_pay_status      text;
  v_grund           text;
BEGIN
  v_grund := NULLIF(btrim(COALESCE(p_grund, '')), '');

  -- 1. Zahlungszeile sperren und pruefen.
  SELECT *
    INTO v_z
    FROM public.rechnung_zahlungen
   WHERE id = p_zahlung_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Zahlungsbuchung nicht gefunden.' USING ERRCODE = 'no_data_found';
  END IF;

  IF v_z.owner_id <> p_owner_id THEN
    RAISE EXCEPTION 'Die Zahlungsbuchung gehoert einem anderen Inhaber.' USING ERRCODE = '42501';
  END IF;

  IF v_z.art IN ('storno', 'erstattung') THEN
    RAISE EXCEPTION 'Storno- oder Erstattungsbuchungen koennen nicht storniert werden.'
      USING ERRCODE = 'check_violation';
  END IF;

  -- 2. Rechnung sperren und pruefen.
  SELECT id, owner_id, status, payment_status, total_patient,
         patient_id, invoice_number, invoice_type,
         COALESCE(prescription_id, verordnung_id) AS rezept_id
    INTO v_inv
    FROM public.invoices
   WHERE id = v_z.invoice_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rechnung nicht gefunden.' USING ERRCODE = 'no_data_found';
  END IF;

  IF v_inv.owner_id <> p_owner_id THEN
    RAISE EXCEPTION 'Die Rechnung gehoert einem anderen Inhaber.' USING ERRCODE = '42501';
  END IF;

  IF v_inv.status = 'cancelled' THEN
    RAISE EXCEPTION 'Zahlungen einer bereits stornierten Rechnung koennen nicht einzeln storniert werden.'
      USING ERRCODE = 'check_violation';
  END IF;

  -- 3. Doppelstorno oder Konflikt mit Erstattung abweisen.
  IF EXISTS (SELECT 1 FROM public.rechnung_zahlungen WHERE storniert_zeile_id = v_z.id AND art = 'storno') THEN
    RAISE EXCEPTION 'Diese Zahlung wurde bereits storniert.' USING ERRCODE = 'unique_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.rechnung_zahlungen WHERE storniert_zeile_id = v_z.id AND art = 'erstattung') THEN
    RAISE EXCEPTION 'Auf diese Zahlung wurde bereits erstattet — bitte den Restbetrag ebenfalls erstatten.'
      USING ERRCODE = 'check_violation';
  END IF;

  -- 4. Gegenbuchung im Zahlungsjournal.
  INSERT INTO public.rechnung_zahlungen
    (owner_id, invoice_id, art, betrag_eur, zahlungsdatum,
     gegenkonto_code, gegenkonto_label, bemerkung, storniert_zeile_id, created_by)
  VALUES
    (p_owner_id, v_z.invoice_id, 'storno', -v_z.betrag_eur,
     (now() AT TIME ZONE 'Europe/Berlin')::date,
     v_z.gegenkonto_code, v_z.gegenkonto_label,
     COALESCE(v_grund, 'Storno Zahlung'), v_z.id, p_created_by)
  RETURNING id INTO v_storno_id;

  -- 5. Belegliste-Gegenbuchung nur bei echten Zahlungen (nicht bei Ausbuchungen).
  IF v_z.art = 'zahlung' THEN
    v_beleg := NULL;
    IF v_z.beleg_id IS NOT NULL THEN
      SELECT id, beleg_nr, amount_eur, patient_id, prescription_id, invoice_id, zahlart
        INTO v_beleg
        FROM public.belegliste
       WHERE id = v_z.beleg_id
         AND owner_id = p_owner_id
         FOR UPDATE;
    ELSE
      SELECT b.id, b.beleg_nr, b.amount_eur, b.patient_id, b.prescription_id, b.invoice_id, b.zahlart
        INTO v_beleg
        FROM public.belegliste b
       WHERE b.owner_id = p_owner_id
         AND b.invoice_id = v_z.invoice_id
         AND b.amount_eur = v_z.betrag_eur
         AND b.type IN ('rechnung', 'zuzahlung')
         AND NOT EXISTS (
           SELECT 1 FROM public.belegliste s WHERE s.storno_von = b.id
         )
       ORDER BY abs(extract(epoch FROM (b.created_at - v_z.created_at))) ASC
       LIMIT 1
         FOR UPDATE;
    END IF;

    IF v_beleg.id IS NOT NULL THEN
      INSERT INTO public.belegliste
        (owner_id, type, amount_eur, patient_id, prescription_id, invoice_id,
         reference_text, zahlart, storno_von, created_by)
      VALUES
        (p_owner_id, 'storno', -v_beleg.amount_eur,
         v_beleg.patient_id, v_beleg.prescription_id, v_beleg.invoice_id,
         'STORNO für Beleg-Nr: ' || v_beleg.beleg_nr || ' ('
           || COALESCE(v_grund, 'Zahlungsstorno Rechnung ' || COALESCE(v_inv.invoice_number, '')) || ')',
         v_beleg.zahlart, v_beleg.id, p_created_by)
      RETURNING beleg_nr INTO v_storno_beleg_nr;
    END IF;
  END IF;

  -- 6. Neuen Zahlungsstand aus Ledger berechnen.
  SELECT COALESCE(sum(betrag_eur), 0)::numeric(10,2)
    INTO v_gebucht_neu
    FROM public.rechnung_zahlungen
   WHERE invoice_id = v_inv.id;

  v_offen_neu := GREATEST(0, (COALESCE(v_inv.total_patient, 0) - v_gebucht_neu)::numeric(10,2));
  v_pay_status := CASE
    WHEN v_gebucht_neu <= 0 THEN 'pending'
    WHEN v_gebucht_neu >= COALESCE(v_inv.total_patient, 0) THEN 'paid'
    ELSE 'partial'
  END;

  UPDATE public.invoices
     SET payment_status = v_pay_status,
         status         = CASE WHEN v_pay_status = 'paid' THEN 'paid' WHEN status = 'paid' THEN 'sent' ELSE status END,
         paid_at        = CASE WHEN v_pay_status = 'paid' THEN COALESCE(paid_at, now()) ELSE NULL END,
         payment_method = CASE WHEN v_gebucht_neu <= 0 THEN NULL ELSE payment_method END
   WHERE id = v_inv.id;

  -- 0187: Kassiervermerk nur bei Zuzahlungsrechnungen zuruecknehmen; ein Privat-Storno loescht ihn nie.
  IF v_inv.rezept_id IS NOT NULL AND COALESCE(v_inv.invoice_type, '') NOT IN ('privat', 'selbstzahler', 'bg') AND v_pay_status <> 'paid' THEN
    UPDATE public.prescriptions
       SET zuzahlung_kassiert_am  = NULL,
           zuzahlung_kassiert_von = NULL,
           zuzahlung_kassiert_eur = NULL,
           zuzahlung_zahlart      = NULL
     WHERE id = v_inv.rezept_id
       AND owner_id = p_owner_id
       AND zuzahlung_kassiert_am IS NOT NULL;
  END IF;

  RETURN jsonb_build_object(
    'storno_id',       v_storno_id,
    'storno_beleg_nr', v_storno_beleg_nr,
    'payment_status',  v_pay_status,
    'gebucht_eur',     v_gebucht_neu,
    'offen_eur',       v_offen_neu
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rechnung_zahlung_stornieren(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rechnung_zahlung_stornieren(uuid, uuid, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.rechnung_zahlung_buchen(
  p_invoice_id uuid,
  p_owner_id uuid,
  p_created_by uuid,
  p_betrag_eur numeric,
  p_zahlungsdatum date,
  p_gegenkonto_code text,
  p_gegenkonto_label text,
  p_restbetrag_modus text,
  p_ausbuchungskonto_code text DEFAULT NULL::text,
  p_ausbuchungskonto_label text DEFAULT NULL::text,
  p_bemerkung text DEFAULT NULL::text,
  p_zahlart text DEFAULT NULL::text
) RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_inv           record;
  v_rx_id         uuid;
  v_gebucht       numeric(10,2);
  v_offen         numeric(10,2);
  v_rest          numeric(10,2);
  v_ausbuchen     boolean;
  v_zahlung_id    uuid;
  v_ausbuchung_id uuid;
  v_beleg_id      uuid := NULL;
  v_beleg_nr      bigint := NULL;
  v_status        text;
  v_rx            record;
  v_sitzung_ids   uuid[];
  v_erbracht_cnt  int;
  v_ist_zz        boolean;
BEGIN
  -- 1. Rechnung sperren.
  SELECT id, owner_id, status, payment_status, total_patient,
         patient_id, invoice_number, storno_von, line_items, invoice_type,
         COALESCE(prescription_id, verordnung_id) AS rezept_id
    INTO v_inv
    FROM public.invoices
   WHERE id = p_invoice_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rechnung nicht gefunden.' USING ERRCODE = 'no_data_found';
  END IF;

  IF v_inv.owner_id <> p_owner_id THEN
    RAISE EXCEPTION 'Die Rechnung gehoert einem anderen Inhaber.' USING ERRCODE = '42501';
  END IF;

  IF v_inv.status = 'cancelled' THEN
    RAISE EXCEPTION 'Auf eine stornierte Rechnung kann nicht gebucht werden.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_inv.storno_von IS NOT NULL THEN
    RAISE EXCEPTION 'Auf einen Storno-Beleg kann nicht gebucht werden.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF COALESCE(v_inv.total_patient, 0) <= 0 THEN
    RAISE EXCEPTION 'Die Rechnung hat keinen Betrag (total_patient).'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_zahlart IS NULL OR p_zahlart NOT IN ('bar','ec','ueberweisung','paypal','sonstiges') THEN
    RAISE EXCEPTION 'Unbekannte oder fehlende Zahlart.' USING ERRCODE = 'check_violation';
  END IF;

  v_rx_id := v_inv.rezept_id;
  -- 0187: Zuzahlung nur mit Verordnung UND ohne eigene Rechnungsart (Regel wie api-backend/lib/beleg-art.js).
  -- Privat-, Selbstzahler- und BG-Zahlungen sind 'rechnung' ohne prescription_id: sie zaehlen nie in den
  -- Zuzahlungs-Saldo der Verordnung (SALDO_BELEGARTEN, Trigger) und setzen keinen Kassiervermerk.
  v_ist_zz := v_rx_id IS NOT NULL AND COALESCE(v_inv.invoice_type, '') NOT IN ('privat', 'selbstzahler', 'bg');

  -- 2. Was liegt schon im Ledger? sum() ist die Wahrheit, nicht payment_status.
  SELECT COALESCE(sum(betrag_eur), 0)::numeric(10,2)
    INTO v_gebucht
    FROM public.rechnung_zahlungen
   WHERE invoice_id = p_invoice_id;

  IF v_gebucht = 0 AND v_inv.payment_status = 'paid' THEN
    RAISE EXCEPTION 'Diese Rechnung gilt bereits als bezahlt, hat aber keinen Zahlungsbeleg. Bitte zuerst klaeren (Backfill), sonst wird dieselbe Zahlung doppelt erfasst.'
      USING ERRCODE = 'check_violation';
  END IF;

  v_offen := (v_inv.total_patient - v_gebucht)::numeric(10,2);

  IF v_offen <= 0 THEN
    RAISE EXCEPTION 'Auf diese Rechnung ist bereits alles gebucht.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_betrag_eur IS NULL OR p_betrag_eur <= 0 THEN
    RAISE EXCEPTION 'Der eingegangene Betrag muss ueber 0 EUR liegen.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_betrag_eur > v_offen THEN
    RAISE EXCEPTION 'Mehr als offen: es stehen noch % EUR aus.', to_char(v_offen, 'FM999999990.00')
      USING ERRCODE = 'check_violation';
  END IF;

  v_rest      := (v_offen - p_betrag_eur)::numeric(10,2);
  v_ausbuchen := (p_restbetrag_modus = 'ausbuchen' AND v_rest > 0);

  IF v_ausbuchen AND v_rx_id IS NOT NULL THEN
    RAISE EXCEPTION 'Diese Rechnung haengt an einem Rezept — den Restbetrag ueber die Zuzahlungskorrektur reduzieren, nicht hier.'
      USING ERRCODE = 'check_violation';
  END IF;

  -- 3b. 0180 + 0183: Ein Entwurf wird mit der ersten Zahlung abgeschlossen — zuerst Sitzungspruefung.
  IF COALESCE(v_inv.status, 'draft') = 'draft' THEN
    SELECT array_agg(DISTINCT (sid_text)::uuid)
      INTO v_sitzung_ids
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(v_inv.line_items) = 'array' THEN v_inv.line_items ELSE '[]'::jsonb END
      ) AS item,
      LATERAL jsonb_array_elements_text(
        CASE WHEN jsonb_typeof(item->'sitzung_ids') = 'array' THEN item->'sitzung_ids' ELSE '[]'::jsonb END
      ) AS sid_text
     WHERE sid_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

    IF v_sitzung_ids IS NOT NULL AND array_length(v_sitzung_ids, 1) > 0 THEN
      SELECT count(*)
        INTO v_erbracht_cnt
        FROM public.prescription_sessions ps
        JOIN public.prescriptions p ON p.id = ps.prescription_id
       WHERE ps.id = ANY(v_sitzung_ids)
         AND p.owner_id = p_owner_id
         AND ps.status IN ('done', 'completed');

      IF v_erbracht_cnt < array_length(v_sitzung_ids, 1) THEN
        RAISE EXCEPTION 'Rechnung kann nicht abgeschlossen werden: mindestens eine aufgefuehrte Sitzung wurde zurueckgenommen oder ist nicht abgeschlossen. Bitte den Entwurf bearbeiten und die Positionen aktualisieren.'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;

    UPDATE public.invoices
       SET status         = 'sent',
           payment_status = COALESCE(payment_status, 'pending')
     WHERE id = p_invoice_id
    RETURNING status, invoice_number INTO v_inv.status, v_inv.invoice_number;
  END IF;

  -- 4. Beleg im Journal zuerst anlegen, damit rechnung_zahlungen.beleg_id direkt verweist (0179).
  INSERT INTO public.belegliste
    (owner_id, type, amount_eur, patient_id, prescription_id, invoice_id,
     reference_text, zahlart, created_by)
  VALUES
    (p_owner_id,
     CASE WHEN v_ist_zz THEN 'zuzahlung' ELSE 'rechnung' END,
     p_betrag_eur, v_inv.patient_id, CASE WHEN v_ist_zz THEN v_rx_id END, p_invoice_id,
     'Zahlungseingang Rechnung ' || COALESCE(v_inv.invoice_number, ''),
     p_zahlart, p_created_by)
  RETURNING id, beleg_nr INTO v_beleg_id, v_beleg_nr;

  -- 5. Die Zahlung selbst.
  INSERT INTO public.rechnung_zahlungen
    (owner_id, invoice_id, art, betrag_eur, zahlungsdatum,
     gegenkonto_code, gegenkonto_label, bemerkung, beleg_id, created_by)
  VALUES
    (p_owner_id, p_invoice_id, 'zahlung', p_betrag_eur,
     COALESCE(p_zahlungsdatum, CURRENT_DATE),
     p_gegenkonto_code, p_gegenkonto_label, p_bemerkung, v_beleg_id, p_created_by)
  RETURNING id INTO v_zahlung_id;

  -- 6. Restbetrag ausbuchen (nur ohne Rezeptbezug, bleibt ohne Beleg).
  IF v_ausbuchen THEN
    INSERT INTO public.rechnung_zahlungen
      (owner_id, invoice_id, art, betrag_eur, zahlungsdatum,
       gegenkonto_code, gegenkonto_label, bemerkung, created_by)
    VALUES
      (p_owner_id, p_invoice_id, 'ausbuchung', v_rest,
       COALESCE(p_zahlungsdatum, CURRENT_DATE),
       COALESCE(p_ausbuchungskonto_code, '8700'),
       COALESCE(p_ausbuchungskonto_label, 'Erloesschmaelerung'),
       'Restbetrag ausgebucht', p_created_by)
    RETURNING id INTO v_ausbuchung_id;
  END IF;

  -- 7. Rezeptvermerk (0187: nur fuer Zuzahlungen, nie fuer Privat-/Selbstzahler-/BG-Rechnungen).
  IF v_ist_zz AND v_rest = 0 THEN
    SELECT id, zuzahlung_eur, zuzahlung_befreit, zuzahlung_kassiert_am
      INTO v_rx
      FROM public.prescriptions
     WHERE id = v_rx_id
       FOR UPDATE;

    IF FOUND
       AND v_rx.zuzahlung_kassiert_am IS NULL
       AND COALESCE(v_rx.zuzahlung_befreit, false) = false
       AND COALESCE(v_rx.zuzahlung_eur, 0) > 0 THEN
      UPDATE public.prescriptions
         SET zuzahlung_kassiert_am  = now(),
             zuzahlung_kassiert_von = p_created_by,
             zuzahlung_kassiert_eur = v_rx.zuzahlung_eur,
             zuzahlung_zahlart      = p_zahlart
       WHERE id = v_rx_id;
    END IF;
  END IF;

  -- 8. Cache auf der Rechnung.
  v_status := CASE WHEN v_rest = 0 OR v_ausbuchen THEN 'paid' ELSE 'partial' END;

  UPDATE public.invoices
     SET payment_status = v_status,
         status         = CASE WHEN v_status = 'paid' THEN 'paid' WHEN status = 'draft' THEN 'sent' ELSE status END,
         paid_at        = CASE WHEN v_status = 'paid' THEN now() ELSE paid_at END
   WHERE id = p_invoice_id;

  RETURN jsonb_build_object(
    'zahlung_id',     v_zahlung_id,
    'ausbuchung_id',  v_ausbuchung_id,
    'beleg_nr',       v_beleg_nr,
    'payment_status', v_status,
    'offen_eur',      CASE WHEN v_ausbuchen THEN 0 ELSE v_rest END
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rechnung_zahlung_buchen(uuid, uuid, uuid, numeric, date, text, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rechnung_zahlung_buchen(uuid, uuid, uuid, numeric, date, text, text, text, text, text, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
