-- 0186_zuzahlung_beleg_sperre.sql
-- SaaS: angewandt 14.12.2026 (Ledger 20261214205518, Melih GO)
--
-- Warum: Gesamttest 14.12.2026 (Ops #419). POST /api/billing/belegliste prüft bei einer Zuzahlung mit
-- Verordnung das Soll in JS (ermittleZuzahlungSoll) und liest dafür den Kassenbuch-Saldo — danach folgt
-- ein getrennter INSERT. Zwei gleichzeitige Anfragen (Nachkassieren in zwei Fenstern, direkter API-Aufruf)
-- lasen beide denselben Saldo und buchten beide: zwei unveränderliche Belege, nur per Storno zu korrigieren.
-- Der Trigger belegliste_storno_pruefen sperrte je Verordnung nur bei Storno und Erstattung.
--
-- Was:
--   1. belegliste_storno_pruefen(): nimmt die Sperre je Verordnung auch bei type='zuzahlung'. Damit reiht
--      sich auch rechnung_zahlung_buchen (legt Zuzahlungsbelege mit prescription_id an) ein. Sonst unverändert
--      gegenüber 0183.
--   2. Neue Funktion zuzahlung_beleg_buchen(): Sperre je Verordnung (derselbe Schlüssel wie der Trigger,
--      in derselben Transaktion wiedereintrittsfähig), Saldo neu summieren, mit dem von der Route geprüften
--      Saldo vergleichen; weicht er ab → PT409 'ZUZAHLUNG_STAND_GEAENDERT' (kein 40001: PostgREST-Schleife),
--      sonst INSERT … RETURNING. Nur service_role (Express-Backend); Mandant wird gegen die Verordnung geprüft.
--   Sperr-Reihenfolge wie bei allen Belegen: Verordnung (Trigger trg_belegliste_storno_pruefen) vor
--   Nummernkreis (trg_set_beleg_nr, alphabetisch danach) — kein Deadlock.
--
-- Berater: db-ustasi (Muster 0183, PT409, Sperrschlüssel, zweiter Schreibweg), fonksiyon-ustasi (keine
-- vorhandene Funktion; Aufrufer zeigen err.error), onprem (Tip D, additiv; NOTIFY pgrst; kein Rückfall-Insert).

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
  -- 0186: Zuzahlungsbelege je Verordnung nacheinander (Route, zuzahlung_beleg_buchen, rechnung_zahlung_buchen).
  IF NEW.type = 'zuzahlung' THEN
    IF NEW.prescription_id IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtextextended(NEW.prescription_id::text, 0));
    END IF;
    RETURN NEW;
  END IF;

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

CREATE OR REPLACE FUNCTION public.zuzahlung_beleg_buchen(
  p_owner_id uuid,
  p_prescription_id uuid,
  p_betrag numeric,
  p_ist_erwartet numeric,
  p_patient_id uuid,
  p_abrechnung_id uuid,
  p_invoice_id uuid,
  p_reference_text text,
  p_created_by uuid,
  p_zahlart text
)
 RETURNS public.belegliste
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_saldo numeric;
  v_row public.belegliste;
BEGIN
  IF p_owner_id IS NULL OR p_prescription_id IS NULL OR p_betrag IS NULL OR p_betrag <= 0 OR p_ist_erwartet IS NULL THEN
    RAISE EXCEPTION 'ZUZAHLUNG_EINGABE_UNGUELTIG' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.prescriptions WHERE id = p_prescription_id AND owner_id = p_owner_id) THEN
    RAISE EXCEPTION 'Die Verordnung gehoert einem anderen Inhaber.' USING ERRCODE = '42501';
  END IF;
  -- service_role umgeht RLS: Bezüge nur aus derselben Praxis.
  IF p_patient_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.leads WHERE id = p_patient_id AND owner_id = p_owner_id) THEN
    RAISE EXCEPTION 'Der Patient gehoert einem anderen Inhaber.' USING ERRCODE = '42501';
  END IF;
  IF p_abrechnung_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.abrechnung WHERE id = p_abrechnung_id AND owner_id = p_owner_id) THEN
    RAISE EXCEPTION 'Die Abrechnung gehoert einem anderen Inhaber.' USING ERRCODE = '42501';
  END IF;
  -- Sperr-Reihenfolge wie rechnung_zahlung_buchen/_erstatten (0183): Rechnung, dann Verordnung, dann Nummernkreis.
  IF p_invoice_id IS NOT NULL THEN
    PERFORM 1 FROM public.invoices WHERE id = p_invoice_id AND owner_id = p_owner_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Die Rechnung gehoert einem anderen Inhaber.' USING ERRCODE = '42501';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_prescription_id::text, 0));
  SELECT coalesce(sum(amount_eur), 0) INTO v_saldo FROM public.belegliste
   WHERE owner_id = p_owner_id AND prescription_id = p_prescription_id
     AND type IN ('zuzahlung', 'storno', 'erstattung');
  IF round(v_saldo, 2) <> round(p_ist_erwartet, 2) THEN
    RAISE EXCEPTION 'ZUZAHLUNG_STAND_GEAENDERT' USING ERRCODE = 'PT409';
  END IF;

  INSERT INTO public.belegliste
    (owner_id, type, amount_eur, patient_id, prescription_id, abrechnung_id, invoice_id,
     reference_text, created_by, zahlart)
  VALUES
    (p_owner_id, 'zuzahlung', p_betrag, p_patient_id, p_prescription_id, p_abrechnung_id, p_invoice_id,
     p_reference_text, p_created_by, p_zahlart)
  RETURNING * INTO v_row;
  RETURN v_row;
END;
$function$;

COMMENT ON FUNCTION public.zuzahlung_beleg_buchen(uuid, uuid, numeric, numeric, uuid, uuid, uuid, text, uuid, text) IS
  'Zuzahlungsbeleg atomar buchen: Sperre je Verordnung, Saldo gegen den geprüften Stand, sonst PT409 ZUZAHLUNG_STAND_GEAENDERT. Nur Backend (0186).';

REVOKE ALL ON FUNCTION public.zuzahlung_beleg_buchen(uuid, uuid, numeric, numeric, uuid, uuid, uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zuzahlung_beleg_buchen(uuid, uuid, numeric, numeric, uuid, uuid, uuid, text, uuid, text) TO service_role;

NOTIFY pgrst, 'reload schema';

