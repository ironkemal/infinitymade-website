-- 0142_normalize_phone_handy_trigger.sql  (ENTWURF aus b1_telefon_normalisierung_altdaten.sql, 02.12.2026)
-- Befund B1, zweiter Teil (Entwurf der Parallelsitzung, übernommen am 06.12.2026 nach 0141):
--   1. normalize_phone(): deckungsgleich zu api-backend/lib/telefon.js und module/patient-pflichtfelder.js.
--      Leerstring und reine Satzzeichen -> NULL (statt ''), keine erfundene US-Vorwahl bei 10 Ziffern ohne Präfix.
--   2. trg_normalize_lead_phone_fn(): setzt zusätzlich handy_normalized (bisher nur im Browser).
--   3. Altdaten-Nachzug der abgeleiteten Spalten; Rohwerte bleiben unberührt.
-- Live-Zählung 06.12.2026 (nur Zählungen, mit der neuen Funktion als Temp-Funktion gerechnet):
--   leads.phone 0, leads.handy 0 (4 Patienten mit Handy), bookings 0 Abweichungen -> erwartet 0 Zeilen.
-- Sicherung: bricht ab, wenn mehr als 20 Zeilen je Tabelle betroffen wären.
-- Rückweg: normalize_phone() mit dem Rumpf aus 0141 und trg_normalize_lead_phone_fn() mit dem Rumpf aus
--   0000_baseline.sql wiederherstellen, danach die UPDATEs unten erneut ausführen.

CREATE OR REPLACE FUNCTION public.normalize_phone(p text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  trimmed text;
  has_plus boolean;
  digits text;
  rest text;
BEGIN
  IF p IS NULL THEN RETURN NULL; END IF;
  trimmed := btrim(p);
  IF trimmed = '' THEN RETURN NULL; END IF;
  has_plus := left(trimmed, 1) = '+';
  digits := regexp_replace(trimmed, '[^0-9]', '', 'g');
  IF digits = '' THEN RETURN NULL; END IF;

  IF has_plus THEN
    IF digits LIKE '490%' AND length(digits) >= 9 THEN
      RETURN '+49' || substring(digits FROM 4);
    END IF;
    RETURN '+' || digits;
  END IF;

  IF digits LIKE '00%' THEN
    rest := substring(digits FROM 3);
    IF rest = '' THEN RETURN NULL; END IF;
    IF rest LIKE '490%' AND length(rest) >= 9 THEN
      RETURN '+49' || substring(rest FROM 4);
    END IF;
    RETURN '+' || rest;
  END IF;

  IF digits LIKE '0%' THEN
    rest := substring(digits FROM 2);
    IF rest = '' THEN RETURN NULL; END IF;
    RETURN '+49' || rest;
  END IF;

  IF digits LIKE '490%' AND length(digits) >= 10 AND length(digits) <= 16 THEN
    RETURN '+49' || substring(digits FROM 4);
  END IF;

  IF digits LIKE '49%' AND length(digits) >= 10 AND length(digits) <= 15 THEN
    RETURN '+' || digits;
  END IF;

  RETURN digits;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_normalize_lead_phone_fn()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  NEW.phone_normalized := public.normalize_phone(NEW.phone);
  NEW.handy_normalized := public.normalize_phone(NEW.handy);
  RETURN NEW;
END;
$function$;


DO $$
DECLARE n_leads int; n_bookings int;
BEGIN
  SELECT count(*) INTO n_leads FROM public.leads
    WHERE phone_normalized IS DISTINCT FROM public.normalize_phone(phone) OR handy_normalized IS DISTINCT FROM public.normalize_phone(handy);
  SELECT count(*) INTO n_bookings FROM public.bookings WHERE customer_phone_normalized IS DISTINCT FROM public.normalize_phone(customer_phone);
  IF n_leads > 20 OR n_bookings > 20 THEN
    RAISE EXCEPTION '0142 abgebrochen: unerwartet viele Zeilen (leads %, bookings %)', n_leads, n_bookings;
  END IF;
  RAISE NOTICE '0142: leads %, bookings % werden nachgezogen', n_leads, n_bookings;
END $$;

-- Idempotenter Altdaten-Abgleich (nur normalisierte Indexspalten; Rohfelder unverändert)
UPDATE public.leads
   SET phone_normalized = public.normalize_phone(phone),
       handy_normalized = public.normalize_phone(handy)
 WHERE phone_normalized IS DISTINCT FROM public.normalize_phone(phone)
    OR handy_normalized IS DISTINCT FROM public.normalize_phone(handy);

UPDATE public.bookings
   SET customer_phone_normalized = public.normalize_phone(customer_phone)
 WHERE customer_phone_normalized IS DISTINCT FROM public.normalize_phone(customer_phone);

