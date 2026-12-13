-- 0179_paket2b_storno_und_zahlung.sql — Ops #419 Paket 2B (Konsey 13.12.2026)
-- SaaS: angewandt 13.12.2026 (Management-API, Melih-GO; Ledger 20261213203234). Verifiziert: rechnung_zahlungen.beleg_id, leads.ausfallvereinbarung_am, invoices_storno_von_nicht_selbst, rechnung_zahlung_stornieren + rechnung_stornieren (EXECUTE nur service_role).
--
-- WAS:
--   1. rechnung_zahlungen.beleg_id (nullable FK -> belegliste(id), Direktverweis ab 0179 bei art='zahlung').
--   2. K-1 GoBD-Rechnungsstorno für alle Rechnungstypen (sent/paid):
--      - invoices_storno_von_nur_zuzahlung ersetzt durch invoices_storno_von_nicht_selbst (alle Typen erlaubt).
--      - set_invoice_nummer(): prüft Gegenbeleg-Referenz nun auch für Nicht-ZU (INV-JJJJ-nnnn, gleicher Mandant,
--        kein Draft, nicht bereits storniert, kein Storno eines Stornos).
--      - invoice_festschreibung(): sperrt status='cancelled' ohne Gegenbeleg, Reaktivierung von 'cancelled',
--        Statusänderung eines Gegenbelegs und nachträgliche Änderung von storno_von für alle festgeschriebenen
--        Rechnungen (Form OLD.x IS DISTINCT FROM NEW.x wegen Spiegeltest module/rechnung-festschreibung.test.js).
--      - Neue atomare service_role-RPC public.rechnung_stornieren(): storniert ggf. vorhandene Zahlungen atomar
--        mit, erzeugt negierten Gegenbeleg mit eigener INV-Nummer und setzt Original auf status='cancelled'.
--   3. K-2 Härtung in public.rechnung_zahlung_buchen():
--      - Sperrt Zahlungen auf Gegenbelege (storno_von IS NOT NULL).
--      - Schreibt beleg_id in rechnung_zahlungen (art='zahlung').
--      - Schreibt status bei Teilzahlung aus 'draft' atomar auf 'sent' fest (GoBD).
--   4. K-3 Atomares Zahlungsstorno:
--      - Neue service_role-RPC public.rechnung_zahlung_stornieren(): bucht Gegenzeile in rechnung_zahlungen,
--        storniert bei art='zahlung' den zugehörigen belegliste-Beleg (über beleg_id oder Altbestand-Fallback),
--        aktualisiert invoices.payment_status/status/paid_at/payment_method und setzt ggf. prescriptions.zuzahlung_kassiert_*
--        zurück.
--   5. B-02 Sicherheitszeile: leads.ausfallvereinbarung_am date (bereits ab 0000_baseline vorhanden, idempotent).
--
-- ZAEHLER: fonksiyon +2 (rechnung_zahlung_stornieren, rechnung_stornieren); alle übrigen 9 Zähler unverändert
--          (CREATE OR REPLACE bestehender Funktionen, nullable Spalte/FK und CHECK zählen nicht).
-- LIVE-STATUS: am 13.12.2026 auf SaaS angewandt (Ledger 20261213203234) und verifiziert.

-- ── 1. Direktverweis Zahlung -> Belegliste ──────────────────────────────────
ALTER TABLE public.rechnung_zahlungen
  ADD COLUMN IF NOT EXISTS beleg_id uuid REFERENCES public.belegliste(id);

COMMENT ON COLUMN public.rechnung_zahlungen.beleg_id IS
  'Optionaler Direktverweis auf die zugehoerige belegliste-Zeile (ab 0179 bei art=zahlung gesetzt; NULL bei Ausbuchung, Storno oder Altbestand).';

-- ── 2. K-1: Gegenbeleg-Verweis für alle Rechnungstypen öffnen ───────────────
ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_storno_von_nur_zuzahlung;
ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_storno_von_nicht_selbst;
ALTER TABLE public.invoices ADD CONSTRAINT invoices_storno_von_nicht_selbst
  CHECK (storno_von IS NULL OR storno_von <> id);

COMMENT ON COLUMN public.invoices.storno_von IS
  'Gegenbeleg (Storno, 0078 ZU + 0179 alle Rechnungstypen): diese Zeile hebt die Original-Rechnung storno_von auf — eigene fortlaufende Nummer, negative Betraege, status sent. Das Original steht danach auf cancelled. Je Original hoechstens ein Gegenbeleg.';

-- ── 2a. set_invoice_nummer(): Gegenbeleg-Prüfung für ZU und reguläre INV ────
CREATE OR REPLACE FUNCTION public.set_invoice_nummer()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_jahr int; v_nr bigint; v_orig record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.invoice_type = 'zuzahlung' THEN
      -- 0078: ZU — Nummer und Datum immer vom Trigger, nie vom Aufrufer
      IF NEW.prescription_id IS NULL THEN
        RAISE EXCEPTION 'Zuzahlungsbeleg ohne Verordnung.' USING ERRCODE = 'check_violation';
      END IF;
      -- guvenlik S-59: nur zur EIGENEN Verordnung (FK prüft keinen Mandanten); gleiche, allgemeine Meldung.
      IF NOT EXISTS (SELECT 1 FROM public.prescriptions p
                      WHERE p.id = NEW.prescription_id AND p.owner_id = NEW.owner_id) THEN
        RAISE EXCEPTION 'Zuzahlungsbeleg: Verordnung ungueltig.' USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.storno_von IS NOT NULL THEN
        SELECT owner_id, invoice_type, storno_von, status, prescription_id
          INTO v_orig FROM public.invoices WHERE id = NEW.storno_von;
        IF NOT FOUND
           OR v_orig.owner_id IS DISTINCT FROM NEW.owner_id
           OR v_orig.invoice_type IS DISTINCT FROM 'zuzahlung'
           OR v_orig.storno_von IS NOT NULL
           OR v_orig.status = 'cancelled'
           OR v_orig.prescription_id IS DISTINCT FROM NEW.prescription_id THEN
          RAISE EXCEPTION 'Gegenbeleg: Original-Zuzahlungsbeleg ungueltig.' USING ERRCODE = 'check_violation';
        END IF;
      END IF;
      NEW.issued_at      := (now() AT TIME ZONE 'Europe/Berlin')::date;
      v_jahr             := EXTRACT(YEAR FROM NEW.issued_at)::int;
      v_nr               := naechste_nummer(NEW.owner_id, 'zuzahlung', v_jahr);
      NEW.rechnung_nr    := v_nr;
      NEW.invoice_number := 'ZU-' || v_jahr || '-' || lpad(v_nr::text, 4, '0');
      RETURN NEW;
    END IF;

    -- 0179 (K-1): Gegenbeleg für reguläre Rechnungen (privat, selbstzahler, gkv, bg, NULL)
    IF NEW.storno_von IS NOT NULL THEN
      SELECT owner_id, invoice_type, storno_von, status
        INTO v_orig FROM public.invoices WHERE id = NEW.storno_von;
      IF NOT FOUND
         OR v_orig.owner_id IS DISTINCT FROM NEW.owner_id
         OR v_orig.invoice_type = 'zuzahlung'
         OR v_orig.storno_von IS NOT NULL
         OR COALESCE(v_orig.status, 'draft') IN ('draft', 'cancelled') THEN
        RAISE EXCEPTION 'Gegenbeleg: Original-Rechnung ungueltig.' USING ERRCODE = 'check_violation';
      END IF;
      NEW.issued_at   := (now() AT TIME ZONE 'Europe/Berlin')::date;
      NEW.rechnung_nr := NULL;
    END IF;

    IF NEW.rechnung_nr IS NULL THEN
      v_jahr := COALESCE(EXTRACT(YEAR FROM NEW.issued_at)::int, EXTRACT(YEAR FROM now())::int);
      v_nr   := naechste_nummer(NEW.owner_id, 'rechnung', v_jahr);
      NEW.rechnung_nr    := v_nr;
      NEW.invoice_number := 'INV-' || v_jahr || '-' || lpad(v_nr::text, 4, '0');
    END IF;
    RETURN NEW;
  END IF;

  -- § 14 Abs. 4 Nr. 4 UStG: einmal vergeben, nie wieder geaendert.
  NEW.rechnung_nr    := COALESCE(OLD.rechnung_nr, NEW.rechnung_nr);
  NEW.invoice_number := COALESCE(OLD.invoice_number, NEW.invoice_number);
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_invoice_nummer() FROM PUBLIC, anon, authenticated;

-- ── 2b. invoice_festschreibung(): Gegenbeleg-Pflicht für alle Rechnungen ────
CREATE OR REPLACE FUNCTION public.invoice_festschreibung()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' AND current_user IN ('authenticated', 'anon') THEN
      RAISE EXCEPTION 'Festgeschriebene Rechnung % kann nicht geloescht werden. Bitte stornieren.', OLD.invoice_number
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  -- 0078: Zuzahlungsbeleg (ZU). Form „OLD.x … NEW.x" absichtlich (Spiegeltest rechnung-festschreibung.test.js).
  IF NEW.invoice_type = 'zuzahlung' AND OLD.invoice_type IS DISTINCT FROM 'zuzahlung' THEN
    RAISE EXCEPTION 'Rechnung % kann nicht nachtraeglich zum Zuzahlungsbeleg werden.', OLD.invoice_number
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.invoice_type = 'zuzahlung' THEN
    IF OLD.status = 'cancelled' AND NEW.status IS DISTINCT FROM 'cancelled' THEN
      RAISE EXCEPTION 'Stornierter Zuzahlungsbeleg % bleibt storniert.', OLD.invoice_number
        USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.storno_von IS NOT NULL AND OLD.status IS DISTINCT FROM NEW.status THEN
      RAISE EXCEPTION 'Gegenbeleg % ist festgeschrieben (Status).', OLD.invoice_number
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled'
       AND NOT EXISTS (SELECT 1 FROM public.invoices g WHERE g.storno_von = OLD.id) THEN
      RAISE EXCEPTION 'Zuzahlungsbeleg % nur mit Gegenbeleg stornierbar.', OLD.invoice_number
        USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.storno_von IS DISTINCT FROM NEW.storno_von
       OR (NEW.prescription_id IS NOT NULL AND OLD.prescription_id IS DISTINCT FROM NEW.prescription_id) THEN
      RAISE EXCEPTION 'Zuzahlungsbeleg % kann nicht umgehaengt werden.', OLD.invoice_number
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF OLD.status = 'draft' THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'draft' THEN
    RAISE EXCEPTION 'Festgeschriebene Rechnung % kann nicht auf Entwurf zurueckgesetzt werden. Bitte stornieren und neu ausstellen.', OLD.invoice_number
      USING ERRCODE = 'check_violation';
  END IF;

  -- 0179 (K-1): GoBD-Storno-Regeln auch für alle regulären festgeschriebenen Rechnungen.
  -- Form „OLD.x … NEW.x" absichtlich (Spiegeltest module/rechnung-festschreibung.test.js).
  IF OLD.status = 'cancelled' AND NEW.status IS DISTINCT FROM 'cancelled' THEN
    RAISE EXCEPTION 'Stornierte Rechnung % bleibt storniert.', OLD.invoice_number
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.storno_von IS NOT NULL AND OLD.status IS DISTINCT FROM NEW.status THEN
    RAISE EXCEPTION 'Gegenbeleg % ist festgeschrieben (Status).', OLD.invoice_number
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled'
     AND NOT EXISTS (SELECT 1 FROM public.invoices g WHERE g.storno_von = OLD.id) THEN
    RAISE EXCEPTION 'Rechnung % nur mit Gegenbeleg stornierbar.', OLD.invoice_number
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.storno_von IS DISTINCT FROM NEW.storno_von THEN
    RAISE EXCEPTION 'Rechnung %: Gegenbeleg-Verweis ist unveraenderlich.', OLD.invoice_number
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.line_items    IS DISTINCT FROM OLD.line_items
  OR NEW.subtotal      IS DISTINCT FROM OLD.subtotal
  OR NEW.total_patient IS DISTINCT FROM OLD.total_patient
  OR NEW.netto_gesamt  IS DISTINCT FROM OLD.netto_gesamt
  OR NEW.steuer_gesamt IS DISTINCT FROM OLD.steuer_gesamt
  OR NEW.brutto_gesamt IS DISTINCT FROM OLD.brutto_gesamt
  OR NEW.tax_summary   IS DISTINCT FROM OLD.tax_summary
  OR NEW.patient_id    IS DISTINCT FROM OLD.patient_id
  OR NEW.issued_at     IS DISTINCT FROM OLD.issued_at
  OR NEW.steuerhinweis_text IS DISTINCT FROM OLD.steuerhinweis_text
  OR NEW.steuernummer_snapshot IS DISTINCT FROM OLD.steuernummer_snapshot
  OR NEW.ust_id_snapshot       IS DISTINCT FROM OLD.ust_id_snapshot
  OR NEW.steuer_status         IS DISTINCT FROM OLD.steuer_status
  OR NEW.leistung_von          IS DISTINCT FROM OLD.leistung_von
  OR NEW.leistung_bis          IS DISTINCT FROM OLD.leistung_bis
  OR NEW.patient_name          IS DISTINCT FROM OLD.patient_name
  OR NEW.invoice_type          IS DISTINCT FROM OLD.invoice_type
  -- 0075: Aussteller/Empfänger wie gedruckt + Eigenanteil/Kassenzuzahlung direkt
  OR NEW.aussteller_snapshot   IS DISTINCT FROM OLD.aussteller_snapshot
  OR NEW.empfaenger_snapshot   IS DISTINCT FROM OLD.empfaenger_snapshot
  OR NEW.eigenanteil_pct       IS DISTINCT FROM OLD.eigenanteil_pct
  OR NEW.eigenanteil_eur       IS DISTINCT FROM OLD.eigenanteil_eur
  OR NEW.kassenzuzahlung       IS DISTINCT FROM OLD.kassenzuzahlung
  -- 0075: Nummer nur, wenn schon vergeben (eine fehlende Nummer darf einmalig gesetzt werden)
  OR (OLD.invoice_number IS NOT NULL AND NEW.invoice_number IS DISTINCT FROM OLD.invoice_number)
  OR (OLD.rechnung_nr    IS NOT NULL AND NEW.rechnung_nr    IS DISTINCT FROM OLD.rechnung_nr)
  THEN
    RAISE EXCEPTION 'Festgeschriebene Rechnung % kann inhaltlich nicht geaendert werden. Bitte stornieren und neu ausstellen.', OLD.invoice_number
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.invoice_festschreibung() FROM PUBLIC, anon, authenticated;

-- ── 3. K-2: rechnung_zahlung_buchen() mit draft->sent, storno_von-Sperre & beleg_id ──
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
BEGIN
  -- 1. Rechnung sperren.
  SELECT id, owner_id, status, payment_status, total_patient,
         patient_id, invoice_number, storno_von,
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

  -- 4. Beleg im Journal zuerst anlegen, damit rechnung_zahlungen.beleg_id direkt verweist (0179).
  INSERT INTO public.belegliste
    (owner_id, type, amount_eur, patient_id, prescription_id, invoice_id,
     reference_text, zahlart, created_by)
  VALUES
    (p_owner_id,
     CASE WHEN v_rx_id IS NOT NULL THEN 'zuzahlung' ELSE 'rechnung' END,
     p_betrag_eur, v_inv.patient_id, v_rx_id, p_invoice_id,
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

  -- 7. Rezeptvermerk.
  IF v_rx_id IS NOT NULL AND v_rest = 0 THEN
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

  -- 8. Cache auf der Rechnung. K-2 (0179): Teilzahlung aus Entwurf schreibt auf 'sent' fest.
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

-- ── 4. K-3: Atomares Zahlungsstorno (rechnung_zahlungen + belegliste + invoices + rx) ──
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

  -- 1. Zahlungszeile sperren und prüfen.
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

  IF v_z.art = 'storno' THEN
    RAISE EXCEPTION 'Eine Storno-Buchung kann nicht erneut storniert werden.'
      USING ERRCODE = 'check_violation';
  END IF;

  -- 2. Rechnung sperren und prüfen.
  SELECT id, owner_id, status, payment_status, total_patient,
         patient_id, invoice_number,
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

  -- 3. Doppelstorno abweisen.
  IF EXISTS (SELECT 1 FROM public.rechnung_zahlungen WHERE storniert_zeile_id = v_z.id) THEN
    RAISE EXCEPTION 'Diese Zahlung wurde bereits storniert.' USING ERRCODE = 'unique_violation';
  END IF;

  -- 4. Gegenbuchung im Zahlungsjournal (Trigger 0120 prüft Betrag/Mandant/Rechnung).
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
      -- Altbestand vor 0179 ohne beleg_id: jüngster zeitlich nächster offener Beleg gleicher Rechnung & Betrag.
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

  -- 7. Rechnungscache synchronisieren (nie zurück auf 'draft').
  UPDATE public.invoices
     SET payment_status = v_pay_status,
         status         = CASE WHEN v_pay_status = 'paid' THEN 'paid' WHEN status = 'paid' THEN 'sent' ELSE status END,
         paid_at        = CASE WHEN v_pay_status = 'paid' THEN COALESCE(paid_at, now()) ELSE NULL END,
         payment_method = CASE WHEN v_gebucht_neu <= 0 THEN NULL ELSE payment_method END
   WHERE id = v_inv.id;

  -- 8. Rezept-Kassiervermerk zurücksetzen, falls nicht mehr voll bezahlt.
  IF v_inv.rezept_id IS NOT NULL AND v_pay_status <> 'paid' THEN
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

-- ── 5. K-1: Atomares Rechnungsstorno mit GoBD-Gegenbeleg ────────────────────
CREATE OR REPLACE FUNCTION public.rechnung_stornieren(
  p_invoice_id uuid,
  p_owner_id uuid,
  p_created_by uuid,
  p_grund text DEFAULT NULL::text
) RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_inv                 public.invoices%ROWTYPE;
  v_z                   record;
  v_stornierte_zahl     int := 0;
  v_grund               text;
  v_neg_items           jsonb;
  v_neg_tax             jsonb;
  v_gegen_id            uuid;
  v_gegen_nr            text;
  v_gegen_datum         date;
  v_storno_notiz        text;
BEGIN
  v_grund := NULLIF(btrim(COALESCE(p_grund, '')), '');

  -- 1. Originalrechnung sperren und prüfen.
  SELECT *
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

  IF v_inv.invoice_type = 'zuzahlung' THEN
    RAISE EXCEPTION 'Zuzahlungsbelege werden ueber den Zuzahlungs-Storno storniert.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_inv.storno_von IS NOT NULL THEN
    RAISE EXCEPTION 'Ein Storno-Beleg kann nicht erneut storniert werden.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF COALESCE(v_inv.status, 'draft') = 'draft' THEN
    RAISE EXCEPTION 'Entwuerfe koennen nicht storniert werden — bitte bearbeiten oder verwerfen.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_inv.status = 'cancelled'
     OR EXISTS (SELECT 1 FROM public.invoices g WHERE g.storno_von = v_inv.id) THEN
    RAISE EXCEPTION 'Diese Rechnung wurde bereits storniert.' USING ERRCODE = 'unique_violation';
  END IF;

  -- 2. Vorhandene, noch un-stornierte Zahlungen/Ausbuchungen atomar gegenbuchen.
  FOR v_z IN
    SELECT z.id
      FROM public.rechnung_zahlungen z
     WHERE z.invoice_id = v_inv.id
       AND z.art IN ('zahlung', 'ausbuchung')
       AND NOT EXISTS (
         SELECT 1 FROM public.rechnung_zahlungen s WHERE s.storniert_zeile_id = z.id
       )
     ORDER BY z.created_at ASC
  LOOP
    PERFORM public.rechnung_zahlung_stornieren(
      v_z.id,
      p_owner_id,
      p_created_by,
      COALESCE(v_grund, 'Rechnungsstorno ' || COALESCE(v_inv.invoice_number, ''))
    );
    v_stornierte_zahl := v_stornierte_zahl + 1;
  END LOOP;

  -- 3. Positionen und Steueraufstellung negieren.
  SELECT COALESCE(jsonb_agg(
    CASE
      WHEN jsonb_typeof(elem) = 'object' THEN
        elem
        || CASE WHEN elem ? 'unit_price' AND jsonb_typeof(elem->'unit_price') = 'number'
                THEN jsonb_build_object('unit_price', -abs((elem->>'unit_price')::numeric)) ELSE '{}'::jsonb END
        || CASE WHEN elem ? 'price' AND jsonb_typeof(elem->'price') = 'number'
                THEN jsonb_build_object('price', -abs((elem->>'price')::numeric)) ELSE '{}'::jsonb END
        || CASE WHEN elem ? 'brutto' AND jsonb_typeof(elem->'brutto') = 'number'
                THEN jsonb_build_object('brutto', -abs((elem->>'brutto')::numeric)) ELSE '{}'::jsonb END
        || CASE WHEN elem ? 'netto' AND jsonb_typeof(elem->'netto') = 'number'
                THEN jsonb_build_object('netto', -abs((elem->>'netto')::numeric)) ELSE '{}'::jsonb END
        || CASE WHEN elem ? 'steuer' AND jsonb_typeof(elem->'steuer') = 'number'
                THEN jsonb_build_object('steuer', -abs((elem->>'steuer')::numeric)) ELSE '{}'::jsonb END
        || CASE WHEN elem ? 'zuzahlung' AND jsonb_typeof(elem->'zuzahlung') = 'number'
                THEN jsonb_build_object('zuzahlung', -abs((elem->>'zuzahlung')::numeric)) ELSE '{}'::jsonb END
        || CASE WHEN elem ? 'total' AND jsonb_typeof(elem->'total') = 'number'
                THEN jsonb_build_object('total', -abs((elem->>'total')::numeric)) ELSE '{}'::jsonb END
      ELSE elem
    END
  ), '[]'::jsonb)
    INTO v_neg_items
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(v_inv.line_items) = 'array' THEN v_inv.line_items ELSE '[]'::jsonb END
    ) AS elem;

  SELECT COALESCE(jsonb_agg(
    CASE
      WHEN jsonb_typeof(elem) = 'object' THEN
        elem
        || CASE WHEN elem ? 'netto' AND jsonb_typeof(elem->'netto') = 'number'
                THEN jsonb_build_object('netto', -abs((elem->>'netto')::numeric)) ELSE '{}'::jsonb END
        || CASE WHEN elem ? 'steuer' AND jsonb_typeof(elem->'steuer') = 'number'
                THEN jsonb_build_object('steuer', -abs((elem->>'steuer')::numeric)) ELSE '{}'::jsonb END
        || CASE WHEN elem ? 'brutto' AND jsonb_typeof(elem->'brutto') = 'number'
                THEN jsonb_build_object('brutto', -abs((elem->>'brutto')::numeric)) ELSE '{}'::jsonb END
      ELSE elem
    END
  ), '[]'::jsonb)
    INTO v_neg_tax
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(v_inv.tax_summary) = 'array' THEN v_inv.tax_summary ELSE '[]'::jsonb END
    ) AS elem;

  v_storno_notiz := 'Storno zu ' || COALESCE(v_inv.invoice_number, '')
    || CASE WHEN v_grund IS NOT NULL THEN ' — ' || v_grund ELSE '' END;

  -- 4. Gegenbeleg erzeugen (set_invoice_nummer vergibt automatisch INV-JJJJ-nnnn + issued_at Berlin).
  INSERT INTO public.invoices (
    owner_id, business_id, patient_id, lead_id, prescription_id, verordnung_id,
    patient_name, invoice_type, status, payment_status, storno_von, notes,
    line_items, tax_summary,
    subtotal, eigenanteil_pct, eigenanteil_eur, kassenzuzahlung, total_patient,
    netto_gesamt, steuer_gesamt, brutto_gesamt,
    steuer_status, steuerhinweis_text, steuernummer_snapshot, ust_id_snapshot,
    leistung_von, leistung_bis,
    aussteller_snapshot, empfaenger_snapshot
  ) VALUES (
    v_inv.owner_id, v_inv.business_id, v_inv.patient_id, v_inv.lead_id,
    v_inv.prescription_id, v_inv.verordnung_id,
    v_inv.patient_name, v_inv.invoice_type, 'sent', 'pending', v_inv.id, v_storno_notiz,
    v_neg_items, v_neg_tax,
    CASE WHEN v_inv.subtotal        IS NOT NULL THEN -abs(v_inv.subtotal)        ELSE NULL END,
    v_inv.eigenanteil_pct,
    CASE WHEN v_inv.eigenanteil_eur IS NOT NULL THEN -abs(v_inv.eigenanteil_eur) ELSE NULL END,
    CASE WHEN v_inv.kassenzuzahlung IS NOT NULL THEN -abs(v_inv.kassenzuzahlung) ELSE NULL END,
    CASE WHEN v_inv.total_patient   IS NOT NULL THEN -abs(v_inv.total_patient)   ELSE NULL END,
    CASE WHEN v_inv.netto_gesamt    IS NOT NULL THEN -abs(v_inv.netto_gesamt)    ELSE NULL END,
    CASE WHEN v_inv.steuer_gesamt   IS NOT NULL THEN -abs(v_inv.steuer_gesamt)   ELSE NULL END,
    CASE WHEN v_inv.brutto_gesamt   IS NOT NULL THEN -abs(v_inv.brutto_gesamt)   ELSE NULL END,
    v_inv.steuer_status, v_inv.steuerhinweis_text, v_inv.steuernummer_snapshot, v_inv.ust_id_snapshot,
    v_inv.leistung_von, v_inv.leistung_bis,
    v_inv.aussteller_snapshot, v_inv.empfaenger_snapshot
  )
  RETURNING id, invoice_number, issued_at INTO v_gegen_id, v_gegen_nr, v_gegen_datum;

  -- 5. Original auf 'cancelled' setzen (Gegenbeleg existiert bereits -> Trigger erlaubt es).
  UPDATE public.invoices
     SET status       = 'cancelled',
         storno_grund = v_grund,
         storno_am    = v_gegen_datum
   WHERE id = v_inv.id;

  RETURN jsonb_build_object(
    'original_id',          v_inv.id,
    'gegenbeleg_id',        v_gegen_id,
    'gegenbeleg_nummer',    v_gegen_nr,
    'storno_am',            v_gegen_datum,
    'stornierte_zahlungen', v_stornierte_zahl
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rechnung_stornieren(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rechnung_stornieren(uuid, uuid, uuid, text) TO service_role;

-- ── 6. B-02 Sicherheitszeile (idempotent, Spalte seit 0000_baseline vorhanden) ──
ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS ausfallvereinbarung_am date;
