-- 0180_rechnung_abschluss_e6.sql — Ops #419 B-08/B-10, Phase 1: Abschluss atomar + Nummer erst beim Abschluss
-- SaaS: angewandt 13.12.2026 (Management-API, Melih-GO; Ledger 20261213215410). Verifiziert: set_invoice_nummer + rechnung_zahlung_buchen auf 0180-Stand, rechnung_abschliessen EXECUTE nur service_role, Probelauf (Rollback) Entwurf ohne Nr. -> Abschluss INV-JJJJ-nnnn + heutiges Datum.
--
-- Melih 13.12.2026 (verbindlich): E1 Knopf „Abschließen“ + erste Zahlung schließt einen Entwurf in derselben
-- Transaktion ab · E6 INV-Nummer erst beim Abschließen, bestehende Entwürfe behalten ihre Nummer.
-- legal-de 13.12.2026: Ausstellungsdatum und Snapshots beim Abschluss.
-- Beraten 13.12.2026: db-ustasi, fonksiyon-ustasi, onprem (O-285), guvenlik (K-0180) — kein Veto.
--
-- WAS:
--   1. set_invoice_nummer() (Vollersatz, 0179-Prüfungen ZU/Gegenbeleg 1:1 übernommen):
--      - E6 nur für invoice_type privat/selbstzahler/bg: Entwurf-INSERT ohne Nummer (Client-Werte verworfen).
--        gkv/NULL nummerieren wie bisher beim INSERT (DMRZ-Export braucht die Nummer).
--      - Browser (role authenticated/anon) darf nur Entwürfe einfügen (guvenlik K-0180) -> 42501.
--      - draft -> draft: Nummer bleibt OLD (kein Client-Setzen); Typwechsel weg von E6 vergibt die Nummer.
--      - draft -> sent/paid/cancelled (nicht ZU): Snapshot-Pflicht (aussteller_ + empfaenger_snapshot JSON-Objekte,
--        sonst 23514), issued_at := heute Europe/Berlin, fehlende Nummer aus naechste_nummer (Jahr = issued_at).
--        Greift für ALLE Wege: neue RPC, rechnung_zahlung_buchen, alte Browser-Updates (:stable).
--   2. Neue RPC public.rechnung_abschliessen(p_invoice_id, p_owner_id, p_user_id): FOR UPDATE, Mandant 42501,
--      nur Entwurf, kein ZU/Gegenbeleg; EXECUTE nur service_role. Aufruf: POST /api/billing/rechnungen/:id/abschliessen.
--   3. rechnung_zahlung_buchen() (gleiche Signatur): Entwurf wird VOR dem Journalbeleg abgeschlossen (Text mit Nummer).
--
-- NICHT: kein Daten-UPDATE am Altbestand (Entwürfe mit Zahlung). issued_at wäre sonst je Box der Update-Tag
--        (onprem O-285); sie werden über den Knopf oder die nächste Zahlung regulär abgeschlossen.
-- ZAEHLER: fonksiyon +1 (rechnung_abschliessen); sonst CREATE OR REPLACE bestehender Funktionen -> neutral.
--          Messung mit tools/db-vollkette/vollkette-pg17.sh (onprem: nicht nur rechnen).

-- ── 1. Nummer und Datum beim Abschluss ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_invoice_nummer()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_jahr int; v_nr bigint; v_orig record;
  -- 0180 (E6, Melih 13.12.2026): Privat-/Selbstzahler-/BG-Entwürfe tragen keine Nummer. gkv/NULL wie bisher
  -- (DMRZ-Export setzt dort eine Nummer voraus, module/rechnung-dmrz.js:189).
  v_e6     boolean := COALESCE(NEW.invoice_type, '') IN ('privat', 'selbstzahler', 'bg');
  v_client boolean := current_setting('role', true) IN ('authenticated', 'anon');
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- 0180 (guvenlik K-0180): Der Browser legt nur Entwürfe an; Nummer und Datum vergibt immer die DB.
    IF v_client AND COALESCE(NEW.status, 'draft') <> 'draft' THEN
      RAISE EXCEPTION 'Rechnungen werden als Entwurf angelegt und ueber „Abschliessen“ festgeschrieben.'
        USING ERRCODE = '42501';
    END IF;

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

    -- 0180 (guvenlik K-0180): Nummer nie vom Browser — sonst wäre sie am Nummernkreis vorbei frei wählbar.
    IF v_client THEN
      NEW.rechnung_nr    := NULL;
      NEW.invoice_number := NULL;
      -- Review 13.12.: Jahr/Kreis nie aus einem Client-Datum (sonst z. B. INV-2030-0001 wählbar).
      NEW.issued_at      := (now() AT TIME ZONE 'Europe/Berlin')::date;
    END IF;

    -- 0180 (E6): Entwurf ohne Nummer — Client-Werte werden verworfen, die Nummer kommt beim Abschluss.
    IF v_e6 AND NEW.storno_von IS NULL AND COALESCE(NEW.status, 'draft') = 'draft' THEN
      NEW.rechnung_nr    := NULL;
      NEW.invoice_number := NULL;
      RETURN NEW;
    END IF;

    IF NEW.rechnung_nr IS NULL THEN
      v_jahr := COALESCE(EXTRACT(YEAR FROM NEW.issued_at)::int, EXTRACT(YEAR FROM now())::int);
      v_nr   := naechste_nummer(NEW.owner_id, 'rechnung', v_jahr);
      NEW.rechnung_nr    := v_nr;
      NEW.invoice_number := 'INV-' || v_jahr || '-' || lpad(v_nr::text, 4, '0');
    END IF;
    RETURN NEW;
  END IF;

  -- 0180: Übergang Entwurf -> festgeschrieben (Knopf, erste Zahlung, Altpfade im Browser — alle Wege).
  IF COALESCE(OLD.status, 'draft') = 'draft' THEN
    IF COALESCE(NEW.status, 'draft') = 'draft' THEN
      -- Entwurf bleibt Entwurf: Nummer nie vom Client. Wechselt der Typ weg von E6, Nummer wie beim INSERT.
      NEW.rechnung_nr    := OLD.rechnung_nr;
      NEW.invoice_number := OLD.invoice_number;
      IF OLD.rechnung_nr IS NULL AND NOT v_e6 AND COALESCE(NEW.invoice_type, '') <> 'zuzahlung' THEN
        v_jahr := COALESCE(EXTRACT(YEAR FROM NEW.issued_at)::int, EXTRACT(YEAR FROM now())::int);
        v_nr   := naechste_nummer(NEW.owner_id, 'rechnung', v_jahr);
        NEW.rechnung_nr    := v_nr;
        NEW.invoice_number := 'INV-' || v_jahr || '-' || lpad(v_nr::text, 4, '0');
      END IF;
      RETURN NEW;
    END IF;

    IF COALESCE(NEW.invoice_type, '') <> 'zuzahlung' AND NEW.status NOT IN ('sent', 'paid') THEN
      -- draft -> cancelled o. ä.: keine Nummer vergeben, keine vom Client übernehmen.
      NEW.rechnung_nr    := OLD.rechnung_nr;
      NEW.invoice_number := OLD.invoice_number;
      RETURN NEW;
    END IF;

    IF COALESCE(NEW.invoice_type, '') <> 'zuzahlung' THEN
      -- Snapshot-Pflicht beim Verlassen des Entwurfs (0075 kündigte sie an, gebaut wurde sie nie;
      -- db-ustasi/guvenlik/onprem 13.12.2026: gehört in den Trigger, sonst umgehen Altclients sie).
      IF jsonb_typeof(NEW.aussteller_snapshot) IS DISTINCT FROM 'object'
         OR jsonb_typeof(NEW.empfaenger_snapshot) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Rechnung kann nicht abgeschlossen werden: Praxis- oder Empfaengerangaben sind nicht eingefroren. Bitte die Rechnung oeffnen und erneut speichern.'
          USING ERRCODE = 'check_violation';
      END IF;
      -- legal-de 13.12.2026: Ausstellungsdatum = Tag des Abschlusses (Europe/Berlin).
      NEW.issued_at := (now() AT TIME ZONE 'Europe/Berlin')::date;
      IF OLD.rechnung_nr IS NULL THEN
        v_jahr := EXTRACT(YEAR FROM NEW.issued_at)::int;
        v_nr   := naechste_nummer(NEW.owner_id, 'rechnung', v_jahr);
        NEW.rechnung_nr    := v_nr;
        NEW.invoice_number := 'INV-' || v_jahr || '-' || lpad(v_nr::text, 4, '0');
      ELSE
        NEW.rechnung_nr    := OLD.rechnung_nr;
        NEW.invoice_number := OLD.invoice_number;
      END IF;
      RETURN NEW;
    END IF;
  END IF;

  -- Review 13.12.: Der Browser setzt nie eine Nummer, auch nicht dort, wo OLD keine hat (z. B. E6-Entwurf -> cancelled).
  IF v_client THEN
    NEW.rechnung_nr    := OLD.rechnung_nr;
    NEW.invoice_number := OLD.invoice_number;
    RETURN NEW;
  END IF;

  -- § 14 Abs. 4 Nr. 4 UStG: einmal vergeben, nie wieder geaendert.
  NEW.rechnung_nr    := COALESCE(OLD.rechnung_nr, NEW.rechnung_nr);
  NEW.invoice_number := COALESCE(OLD.invoice_number, NEW.invoice_number);
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_invoice_nummer() FROM PUBLIC, anon, authenticated;


-- ── 2. RPC: Rechnung abschließen ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.rechnung_abschliessen(
  p_invoice_id uuid,
  p_owner_id uuid,
  p_user_id uuid
) RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_inv   public.invoices%ROWTYPE;
  v_nr    text;
  v_datum date;
BEGIN
  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rechnung nicht gefunden.' USING ERRCODE = 'no_data_found';
  END IF;

  IF v_inv.owner_id <> p_owner_id THEN
    RAISE EXCEPTION 'Die Rechnung gehoert einem anderen Inhaber.' USING ERRCODE = '42501';
  END IF;

  IF v_inv.invoice_type = 'zuzahlung' OR v_inv.storno_von IS NOT NULL THEN
    RAISE EXCEPTION 'Zuzahlungs- und Storno-Belege werden nicht ueber „Abschliessen“ festgeschrieben.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF COALESCE(v_inv.status, 'draft') <> 'draft' THEN
    RAISE EXCEPTION 'Nur Entwuerfe koennen abgeschlossen werden.' USING ERRCODE = 'check_violation';
  END IF;

  -- Snapshot-Pflicht, Nummer und Ausstellungsdatum setzt der Trigger set_invoice_nummer.
  UPDATE public.invoices
     SET status         = 'sent',
         payment_status = COALESCE(payment_status, 'pending')
   WHERE id = p_invoice_id
  RETURNING invoice_number, issued_at INTO v_nr, v_datum;

  RETURN jsonb_build_object('id', p_invoice_id, 'invoice_number', v_nr, 'issued_at', v_datum,
                            'abgeschlossen_von', p_user_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.rechnung_abschliessen(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rechnung_abschliessen(uuid, uuid, uuid) TO service_role;

COMMENT ON FUNCTION public.rechnung_abschliessen(uuid, uuid, uuid) IS
  '0180 (#419 B-08/B-10): Entwurf -> sent atomar; Trigger set_invoice_nummer vergibt Nummer (E6) und Ausstellungsdatum und prueft die Snapshots. Nur service_role (Route POST /api/billing/rechnungen/:id/abschliessen).';

-- ── 3. rechnung_zahlung_buchen: Abschluss vor dem Journalbeleg ──────────────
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

  -- 3b. 0180 (E1, K-c): Ein Entwurf wird mit der ersten Zahlung abgeschlossen — VOR dem Journalbeleg,
  --     damit dessen Text die (erst jetzt vergebene) Rechnungsnummer trägt. Trigger set_invoice_nummer
  --     prüft die Snapshots und setzt Nummer + Ausstellungsdatum; schlägt das fehl, wird nichts gebucht.
  IF COALESCE(v_inv.status, 'draft') = 'draft' THEN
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
