-- 0183_erstattung_und_storno_saldo_null.sql — Ops #419 Schritt 8 (Release E):
-- SaaS: angewandt 14.12.2026
--   Phase 2: Erstattung als eigene Buchungsart (getrennt von Fehlbuchung/Storno)
--   Phase 3: Rechnungsstorno nur noch bei Zahlungssaldo 0
--   Fund Schritt 6 (Melih 14.12.): Rechnungsentwurf nach Ruecknahme sperren
--
-- Beraten / geprueft (14.12.2026):
--   Selbstpruefung nach Rollendateien db-ustasi, guvenlik, onprem, gkv-302, legal-de (kein Veto).
--   Grundlage: Melih-Entscheidung 13.12.2026 (entwurf-0180.md Phase 2 & 3) + 14.12.2026 (Entwurf nach Ruecknahme).
--
-- WAS:
--   1. rechnung_zahlungen: art um 'erstattung' erweitern (Minusbetrag, Pflicht-Bezug storniert_zeile_id,
--      Pflichtgrund in bemerkung); Unique-Index idx_rechnung_zahlungen_storno_einmalig auf art='storno'
--      eingrenzen (Teil-Erstattungen bis max. Zahlungsbetrag moeglich); Trigger
--      rechnung_zahlung_storno_referenz_pruefen() prueft Storno und Erstattung (inkl. Summengrenze & Ausschluss).
--   2. belegliste: type um 'erstattung' erweitern; Trigger belegliste_storno_pruefen() prueft bei
--      'erstattung' Negativbetrag, storno_von IS NULL und Zuzahlungs-Rezeptsaldo >= 0.
--   3. Neue service_role-RPC public.rechnung_zahlung_erstatten(...): bucht Erstattung atomar in
--      belegliste (type='erstattung', negativer Betrag) + rechnung_zahlungen (art='erstattung'),
--      aktualisiert invoices (payment_status/status/paid_at/payment_method) und ggf. Rezept-Kassiervermerk.
--   4. public.rechnung_zahlung_stornieren(): sperrt Storno auf 'erstattung' und auf bereits erstattete Zahlungen.
--   5. public.rechnung_stornieren(): entfernt automatisches Mit-Stornieren; lehnt ab, wenn Zahlungssaldo <> 0
--      (oder bezahlter Altbeleg ohne Ledgerzeilen). Meldung: „Erst Zahlungen stornieren oder erstatten.“
--   6. public.rechnung_abschliessen() + public.rechnung_zahlung_buchen() (Entwurf -> sent):
--      pruefen vor dem Abschliessen, ob alle line_items[].sitzung_ids des Mandanten noch status IN ('done','completed')
--      haben; sonst 23514 (check_violation). Altentwuerfe ohne sitzung_ids bleiben abschliessbar.
--
-- ABWAERTSKOMPATIBILITAET (G7 / :stable + :beta):
--   Rein erweiternde CHECK-Aenderungen; bestehende Werte und Signaturen unveraendert.
-- ZAEHLER: fonksiyon +1 (rechnung_zahlung_erstatten); index neutral (DROP + CREATE gleicher Name);
--          physisch gemessen mit tools/db-vollkette/vollkette-pg17.sh.

-- ── 1. rechnung_zahlungen: 'erstattung' zulassen & Trigger haerten ──────────
ALTER TABLE public.rechnung_zahlungen
  DROP CONSTRAINT IF EXISTS rechnung_zahlungen_art_check;
ALTER TABLE public.rechnung_zahlungen
  ADD CONSTRAINT rechnung_zahlungen_art_check
  CHECK (art = ANY (ARRAY['zahlung'::text, 'ausbuchung'::text, 'storno'::text, 'erstattung'::text]));

ALTER TABLE public.rechnung_zahlungen
  DROP CONSTRAINT IF EXISTS rechnung_zahlungen_storno_bezug;
ALTER TABLE public.rechnung_zahlungen
  ADD CONSTRAINT rechnung_zahlungen_storno_bezug
  CHECK ((art IN ('storno'::text, 'erstattung'::text)) = (storniert_zeile_id IS NOT NULL));

ALTER TABLE public.rechnung_zahlungen
  DROP CONSTRAINT IF EXISTS rechnung_zahlungen_vorzeichen;
ALTER TABLE public.rechnung_zahlungen
  ADD CONSTRAINT rechnung_zahlungen_vorzeichen
  CHECK (
    (art IN ('storno'::text, 'erstattung'::text) AND betrag_eur < 0::numeric)
    OR (art NOT IN ('storno'::text, 'erstattung'::text) AND betrag_eur > 0::numeric)
  );

-- Eine Zahlung hat hoechstens EINEN Fehlbuchungs-Storno, darf aber (wenn nicht storniert)
-- in mehreren Teilbetraegen bis zum gezahlten Betrag erstattet werden.
DROP INDEX IF EXISTS public.idx_rechnung_zahlungen_storno_einmalig;
CREATE UNIQUE INDEX idx_rechnung_zahlungen_storno_einmalig
  ON public.rechnung_zahlungen USING btree (storniert_zeile_id)
  WHERE (storniert_zeile_id IS NOT NULL AND art = 'storno'::text);

CREATE OR REPLACE FUNCTION public.rechnung_zahlung_storno_referenz_pruefen()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  o public.rechnung_zahlungen%ROWTYPE;
  v_bereits_erstattet numeric(10,2);
BEGIN
  IF NEW.art NOT IN ('storno', 'erstattung') OR NEW.storniert_zeile_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO o FROM public.rechnung_zahlungen WHERE id = NEW.storniert_zeile_id FOR UPDATE;

  IF NEW.art = 'storno' THEN
    IF NOT FOUND
       OR o.owner_id   IS DISTINCT FROM NEW.owner_id
       OR o.invoice_id IS DISTINCT FROM NEW.invoice_id
       OR o.art IN ('storno', 'erstattung')
       OR NEW.betrag_eur <> -o.betrag_eur THEN
      RAISE EXCEPTION 'rechnung_zahlungen: Ein Storno hebt genau eine Zahlung derselben Rechnung vollständig auf'
        USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.rechnung_zahlungen e
       WHERE e.storniert_zeile_id = o.id AND e.art = 'erstattung'
    ) THEN
      RAISE EXCEPTION 'rechnung_zahlungen: Eine bereits erstattete Zahlung kann nicht als Fehlbuchung storniert werden'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- art = 'erstattung'
  IF NOT FOUND
     OR o.owner_id   IS DISTINCT FROM NEW.owner_id
     OR o.invoice_id IS DISTINCT FROM NEW.invoice_id
     OR o.art IS DISTINCT FROM 'zahlung' THEN
    RAISE EXCEPTION 'rechnung_zahlungen: Erstattung erfordert eine echte Zahlungsbuchung derselben Rechnung'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NULLIF(btrim(COALESCE(NEW.bemerkung, '')), '') IS NULL THEN
    RAISE EXCEPTION 'rechnung_zahlungen: Erstattung erfordert einen Grund (bemerkung)'
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.rechnung_zahlungen s
     WHERE s.storniert_zeile_id = o.id AND s.art = 'storno'
  ) THEN
    RAISE EXCEPTION 'rechnung_zahlungen: Eine stornierte Zahlung kann nicht erstattet werden'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT COALESCE(sum(-betrag_eur), 0)::numeric(10,2)
    INTO v_bereits_erstattet
    FROM public.rechnung_zahlungen
   WHERE storniert_zeile_id = o.id
     AND art = 'erstattung';

  IF (-NEW.betrag_eur) > (o.betrag_eur - v_bereits_erstattet) THEN
    RAISE EXCEPTION 'rechnung_zahlungen: Erstattung uebersteigt den gezahlten Betrag'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.rechnung_zahlung_storno_referenz_pruefen() FROM PUBLIC, anon, authenticated;

-- ── 2. belegliste: 'erstattung' als Belegart & Saldoprüfung ─────────────────
ALTER TABLE public.belegliste
  DROP CONSTRAINT IF EXISTS belegliste_type_check;
ALTER TABLE public.belegliste
  ADD CONSTRAINT belegliste_type_check
  CHECK (type = ANY (ARRAY['zuzahlung'::text, 'barverkauf'::text, 'storno'::text, 'ausfall'::text, 'rechnung'::text, 'erstattung'::text]));

CREATE OR REPLACE FUNCTION public.belegliste_storno_pruefen()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_nr bigint;
  v_otype text;
  v_onr bigint;
  v_oamount numeric;
  v_oowner uuid;
  v_saldo numeric;
BEGIN
  IF NEW.type = 'erstattung' THEN
    IF NEW.amount_eur >= 0 THEN
      RAISE EXCEPTION 'Erstattungsbelege muessen einen negativen Betrag haben.' USING ERRCODE = '23514';
    END IF;
    IF NEW.storno_von IS NOT NULL THEN
      RAISE EXCEPTION 'Erstattungsbelege duerfen kein storno_von setzen.' USING ERRCODE = '23514';
    END IF;
    IF NEW.prescription_id IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtextextended(NEW.prescription_id::text, 0));
      SELECT coalesce(sum(amount_eur), 0) INTO v_saldo FROM public.belegliste
       WHERE owner_id = NEW.owner_id AND prescription_id = NEW.prescription_id
         AND type IN ('zuzahlung', 'storno', 'erstattung');
      IF v_saldo + NEW.amount_eur < 0 THEN
        RAISE EXCEPTION 'Erstattung uebersteigt den gezahlten Betrag des Rezepts.' USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.type <> 'storno' THEN
    RETURN NEW;
  END IF;

  -- Verweis aus dem Altformat aufloesen (alte Backend-Version schreibt storno_von nicht).
  IF NEW.storno_von IS NULL AND NEW.reference_text ~ '^STORNO für Beleg-Nr: [1-9][0-9]{0,14} \(' THEN
    v_nr := substring(NEW.reference_text from '^STORNO für Beleg-Nr: ([1-9][0-9]{0,14}) \(')::bigint;
    SELECT id INTO NEW.storno_von FROM public.belegliste
     WHERE owner_id = NEW.owner_id AND beleg_nr = v_nr AND type NOT IN ('storno', 'erstattung');
  END IF;

  IF NEW.storno_von IS NOT NULL THEN
    SELECT owner_id, type, beleg_nr, amount_eur INTO v_oowner, v_otype, v_onr, v_oamount
      FROM public.belegliste WHERE id = NEW.storno_von FOR UPDATE;
    IF NOT FOUND OR v_oowner <> NEW.owner_id OR v_otype IN ('storno', 'erstattung') THEN
      RAISE EXCEPTION 'Storno verweist auf keinen stornierbaren Originalbeleg dieser Praxis.' USING ERRCODE = '23514';
    END IF;
    IF NEW.amount_eur <> -v_oamount THEN
      RAISE EXCEPTION 'Storno muss den Betrag des Originals vollstaendig aufheben.' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.belegliste s
       WHERE s.owner_id = NEW.owner_id AND s.type = 'storno' AND s.storno_von IS NULL
         AND s.reference_text ~ '^STORNO für Beleg-Nr: [1-9][0-9]{0,14} \('
         AND substring(s.reference_text from '^STORNO für Beleg-Nr: ([1-9][0-9]{0,14}) \(')::bigint = v_onr
    ) THEN
      RAISE EXCEPTION 'Dieser Beleg wurde bereits storniert.' USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Zuzahlungs-Saldo je Rezept darf durch einen Storno nie negativ werden (deckt auch den
  -- Rezept-Saldo-Weg und gleichzeitige Anfragen ab).
  IF NEW.prescription_id IS NOT NULL AND (NEW.storno_von IS NULL OR v_otype = 'zuzahlung') THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.prescription_id::text, 0));
    SELECT coalesce(sum(amount_eur), 0) INTO v_saldo FROM public.belegliste
     WHERE owner_id = NEW.owner_id AND prescription_id = NEW.prescription_id
       AND type IN ('zuzahlung', 'storno', 'erstattung');
    IF v_saldo + NEW.amount_eur < 0 THEN
      RAISE EXCEPTION 'Storno uebersteigt den gezahlten Betrag des Rezepts.' USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.belegliste_storno_pruefen() FROM PUBLIC, anon, authenticated;

-- ── 3. Neue RPC: public.rechnung_zahlung_erstatten() ────────────────────────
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
         patient_id, invoice_number, storno_von,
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

  -- 5. Kassenbuch-/Journalbeleg mit echtem Geldabfluss (type='erstattung', negativer Betrag).
  INSERT INTO public.belegliste
    (owner_id, type, amount_eur, patient_id, prescription_id, invoice_id,
     reference_text, zahlart, storno_reason, created_by)
  VALUES
    (p_owner_id, 'erstattung', -p_betrag_eur,
     v_inv.patient_id, v_inv.rezept_id, v_inv.id,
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

COMMENT ON FUNCTION public.rechnung_zahlung_erstatten(uuid, uuid, uuid, numeric, date, text, text, text, text) IS
  '0183 (#419 Schritt 8): Erstattung als eigene Buchungsart (getrennt von Fehlbuchungs-Storno). Bucht atomar belegliste (type=erstattung) + rechnung_zahlungen (art=erstattung), hoechstens gezahlter Betrag, Grund Pflicht. Nur service_role.';

-- ── 4. rechnung_zahlung_stornieren(): Erstattungen ausschliessen ────────────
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

-- ── 5. Phase 3: rechnung_stornieren() NUR bei Zahlungssaldo 0 ───────────────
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
  v_saldo               numeric(10,2);
  v_hat_ledger          boolean;
  v_grund               text;
  v_neg_items           jsonb;
  v_neg_tax             jsonb;
  v_gegen_id            uuid;
  v_gegen_nr            text;
  v_gegen_datum         date;
  v_storno_notiz        text;
BEGIN
  v_grund := NULLIF(btrim(COALESCE(p_grund, '')), '');

  -- 1. Originalrechnung sperren und pruefen.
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

  -- 2. Phase 3 (0183, Melih 13.12.2026): Rechnungsstorno nur bei Zahlungssaldo 0.
  --    Zahlungen werden nicht mehr still mit-storniert (Trennung Fehlbuchung vs. Erstattung).
  SELECT COALESCE(sum(betrag_eur), 0)::numeric(10,2), count(*) > 0
    INTO v_saldo, v_hat_ledger
    FROM public.rechnung_zahlungen
   WHERE invoice_id = v_inv.id;

  IF v_saldo <> 0
     OR (NOT v_hat_ledger AND (v_inv.payment_status = 'paid' OR v_inv.status = 'paid')) THEN
    RAISE EXCEPTION 'Erst Zahlungen stornieren oder erstatten'
      USING ERRCODE = 'check_violation';
  END IF;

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

  -- 5. Original auf 'cancelled' setzen.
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
    'stornierte_zahlungen', 0
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rechnung_stornieren(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rechnung_stornieren(uuid, uuid, uuid, text) TO service_role;

-- ── 6. Rechnungsentwurf nach Sitzungsruecknahme sperren ─────────────────────
-- Prueft in rechnung_abschliessen() UND im draft->sent-Zweig von rechnung_zahlung_buchen(),
-- dass alle in line_items[].sitzung_ids genannten Sitzungen dieses Mandanten noch erbracht sind.
CREATE OR REPLACE FUNCTION public.rechnung_abschliessen(
  p_invoice_id uuid,
  p_owner_id uuid,
  p_user_id uuid
) RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_inv          public.invoices%ROWTYPE;
  v_nr           text;
  v_datum        date;
  v_sitzung_ids  uuid[];
  v_erbracht_cnt int;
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

  -- 0183 (Fund Schritt 6): Sitzungen im Entwurf muessen noch erbracht sein.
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
BEGIN
  -- 1. Rechnung sperren.
  SELECT id, owner_id, status, payment_status, total_patient,
         patient_id, invoice_number, storno_von, line_items,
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
