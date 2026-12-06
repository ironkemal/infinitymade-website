-- 0144_normalize_phone_klammer_null_ausland.sql
-- SaaS: angewandt 06.12.2026 (Management-API, Melih-GO)
-- Befund B1, Nachtest 06.12.2026: 0142 entfernte "(0)" nur noch nach +49 (gleicher Fehler wie telefon.js).
--   "+44 (0)20 7946 0000" -> "+4402079460000", "+43 (0) 660 1234567" -> "+4306601234567" (0141 hatte beides richtig).
-- Jetzt: "(0)" entfaellt hinter JEDER Landesvorwahl (nur internationale Schreibweise); andere Nullen bleiben
--   (z. B. Italien +39 06 ...), national bleibt "(0)170" = Vorwahl-Null. Gleiche Regel in api-backend/lib/telefon.js
--   und module/patient-pflichtfelder.js.
-- Live-Zaehlung 06.12.2026: kein Rohwert mit "(0)" (0 Patienten, 0 Termine) -> erwartet 0 Zeilen.
-- Rueckweg: normalize_phone() mit dem Rumpf aus 0142 wiederherstellen und die UPDATEs unten erneut ausfuehren.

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
  -- "(0)" in Klammern ist die optionale Verkehrsnull hinter einer Landesvorwahl (+44 (0)20, +43 (0) 660, +49 (0)170)
  -- und gehoert nicht zur Nummer. Nur bei internationaler Schreibweise entfernen; national bleibt die 0 die Vorwahl-Null.
  IF has_plus OR digits LIKE '00%' THEN
    digits := regexp_replace(regexp_replace(trimmed, '\(\s*0\s*\)', '', 'g'), '[^0-9]', '', 'g');
  END IF;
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

DO $$
DECLARE n_leads int; n_bookings int;
BEGIN
  SELECT count(*) INTO n_leads FROM public.leads
    WHERE phone_normalized IS DISTINCT FROM public.normalize_phone(phone) OR handy_normalized IS DISTINCT FROM public.normalize_phone(handy);
  SELECT count(*) INTO n_bookings FROM public.bookings WHERE customer_phone_normalized IS DISTINCT FROM public.normalize_phone(customer_phone);
  IF n_leads > 20 OR n_bookings > 20 THEN
    RAISE EXCEPTION '0144 abgebrochen: unerwartet viele Zeilen (leads %, bookings %)', n_leads, n_bookings;
  END IF;
  RAISE NOTICE '0144: leads %, bookings % werden nachgezogen', n_leads, n_bookings;
END $$;

UPDATE public.leads
   SET phone_normalized = public.normalize_phone(phone), handy_normalized = public.normalize_phone(handy)
 WHERE phone_normalized IS DISTINCT FROM public.normalize_phone(phone) OR handy_normalized IS DISTINCT FROM public.normalize_phone(handy);
UPDATE public.bookings SET customer_phone_normalized = public.normalize_phone(customer_phone)
 WHERE customer_phone_normalized IS DISTINCT FROM public.normalize_phone(customer_phone);
