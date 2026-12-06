-- 0141_normalize_phone_vorwahl_null.sql
-- SaaS: angewandt 06.12.2026 (Management-API, Melih-GO)
--
-- Befund B1 (01.12.2026): normalize_phone() behielt die Verkehrsnull in internationaler Schreibweise.
--   "+49 (0)170 1234567" -> "+490170…" statt "+49170…", ebenso "+49 0170…" und "0049 0170…".
--   Folge: Patient und Termin passen nicht zu derselben Nummer in anderer Schreibweise.
--
-- Live-Zählung 01.12.2026 (nur Zählungen, keine Werte): 181 Patienten, 379 Termine.
--   Betroffen: 1 Patient (phone_normalized ~ '^\+490'), 1 Termin. Kein Wert mit "(0)" im Rohtext.
--   Keine Kollision der korrigierten Nummer mit einem anderen Patienten derselben Praxis (0).
--   Der betroffene Termin trifft heute den Patienten (beide Seiten gleich falsch) und tut es nach
--   der Korrektur wieder, weil beide Seiten in DERSELBEN Transaktion nachgezogen werden.
--
-- Teil 1: Funktion korrigiert (Signatur, IMMUTABLE und search_path unverändert).
-- Teil 2: Altdaten nachziehen. Nur abgeleitete Spalten (phone_normalized, customer_phone_normalized),
--         Rohtext (phone, customer_phone) bleibt unberührt. Sicherung: bricht ab, wenn mehr als
--         20 Zeilen je Tabelle betroffen wären (erwartet: 1 und 1).
--
-- Rückweg: (a) normalize_phone() mit dem Rumpf aus 0000_baseline.sql wiederherstellen,
--          (b) beide UPDATEs unten erneut ausführen. Die Rohnummern gehen nie verloren.

CREATE OR REPLACE FUNCTION public.normalize_phone(p text) RETURNS text
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'public'
    AS $$
declare
  cleaned text;
begin
  if p is null then return null; end if;
  -- "(0)" / "( 0 )" ist die Verkehrsnull in Klammern und gehört nicht zur Nummer.
  cleaned := regexp_replace(p, '\(\s*0\s*\)', '', 'g');
  cleaned := regexp_replace(cleaned, '[^0-9+]', '', 'g');
  if cleaned like '+%' then
    -- "+49 0170…": nach der Landesvorwahl 49 steht nie eine 0.
    if cleaned like '+490%' then return '+49' || substring(cleaned from 5); end if;
    return cleaned;
  end if;
  if cleaned like '00%' then
    cleaned := '+' || substring(cleaned from 3);
    if cleaned like '+490%' then return '+49' || substring(cleaned from 5); end if;
    return cleaned;
  end if;
  if cleaned like '0%' then return '+49' || substring(cleaned from 2); end if;
  if length(cleaned) = 11 and cleaned like '49%' then return '+' || cleaned; end if;
  if length(cleaned) >= 10 then return '+' || cleaned; end if;
  return cleaned;
end;
$$;

DO $$
DECLARE n_leads int; n_bookings int;
BEGIN
  SELECT count(*) INTO n_leads FROM public.leads
    WHERE phone IS NOT NULL AND phone_normalized IS DISTINCT FROM public.normalize_phone(phone);
  SELECT count(*) INTO n_bookings FROM public.bookings
    WHERE customer_phone IS NOT NULL AND customer_phone_normalized IS DISTINCT FROM public.normalize_phone(customer_phone);
  IF n_leads > 20 OR n_bookings > 20 THEN
    RAISE EXCEPTION '0141 abgebrochen: unerwartet viele Zeilen (leads %, bookings %)', n_leads, n_bookings;
  END IF;
  RAISE NOTICE '0141: leads %, bookings % werden nachgezogen', n_leads, n_bookings;
END $$;

UPDATE public.leads SET phone_normalized = public.normalize_phone(phone)
  WHERE phone IS NOT NULL AND phone_normalized IS DISTINCT FROM public.normalize_phone(phone);
UPDATE public.bookings SET customer_phone_normalized = public.normalize_phone(customer_phone)
  WHERE customer_phone IS NOT NULL AND customer_phone_normalized IS DISTINCT FROM public.normalize_phone(customer_phone);
