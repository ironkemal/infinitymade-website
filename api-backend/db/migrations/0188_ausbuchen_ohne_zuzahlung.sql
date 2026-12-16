-- 0188_ausbuchen_ohne_zuzahlung.sql
-- SaaS: angewandt 16.12.2026 (Ledger 20261216133030, Melih GO)
--
-- Warum: Nacharbeit zu 0187 (gkv-302 16.12.2026). rechnung_zahlung_buchen lehnte „Restbetrag ausbuchen“ ab,
-- sobald die Rechnung an einer Verordnung haengt, mit dem Hinweis auf die Zuzahlungskorrektur. Eine Privat-,
-- Selbstzahler- oder BG-Rechnung mit Verordnung hat aber keine gesetzliche Zuzahlung (§ 61 S. 3 SGB V gilt
-- je Verordnung zulasten der GKV) und seit dieser Nacharbeit auch keinen Korrekturweg (Backend 422). Ihr
-- Rest liess sich deshalb nie ausbuchen; live 16.12.: 10 offene solche Rechnungen, 0 Ausbuchungen insgesamt.
--
-- Was: Nur der Ausbuchungs-Riegel haengt jetzt an v_ist_zz (0187: Verordnung UND Art nicht
-- privat/selbstzahler/bg) statt an v_rx_id. Zuzahlungsrechnungen (Art NULL, gkv, zuzahlung) bleiben gesperrt.
-- Sonst unveraendert gegenueber 0187: Signatur, Rechte, Belegtyp, Kassiervermerk, Sperr-Reihenfolge.
-- Keine neue Tabelle, Spalte, Policy, Funktion.
--
-- Berater: gkv-302 (fachlich: Privat/SZ/BG-Forderung ist zivilrechtlich, Ausbuchen zulaessig, auch BG).
-- Box: nur Datenbank; das Backend ruft dieselbe Funktion mit derselben Signatur auf.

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

  -- 0188: Nur eine Zuzahlungsrechnung (Verordnung, Art nicht privat/selbstzahler/bg) wird ueber die
  -- Zuzahlungskorrektur reduziert. Privat-, Selbstzahler- und BG-Rechnungen haben keine gesetzliche Zuzahlung
  -- und damit keinen Korrekturweg: ihr Rest wird hier ausgebucht wie bei einer Rechnung ohne Verordnung.
  IF v_ausbuchen AND v_ist_zz THEN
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

  -- 6. Restbetrag ausbuchen (nur ohne gesetzliche Zuzahlung, bleibt ohne Beleg).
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
