-- ENTWURF: b1_telefon_normalisierung_altdaten.sql (Befund B1, 02.12.2026)
--
-- Beim Übernehmen in api-backend/db/migrations/ die nächste freie Nummer wählen (derzeit nach 0140 → 0141/0142)
-- und gemäß O-129 erst nach Live-GO auf SaaS anwenden + `-- SaaS: angewandt TT.MM.JJJJ` ergänzen.
-- Danach `db/SCHEMA.sql` und `db/SCHEMA-RLS.sql` im selben Commit neu dumpen.
--
-- WAS DIESE MIGRATION BEHEBT (Befund B1: Telefonformat inkl. Altdaten):
--   1. Härtet `public.normalize_phone(text)` deckungsgleich zu `api-backend/lib/telefon.js`
--      und `module/patient-pflichtfelder.js`:
--      - Leerstrings und reine Satzzeichen (z. B. `""`, `"---"`, `"+"`, `"0"`) liefern `NULL`
--        statt `""` (verhindert Fehlzuordnungen bei `phone_normalized = customer_phone_normalized`).
--      - Entfernt die deutsche Verkehrsausscheidungsziffer `(0)` nach `+49` / `0049` / `49`
--        (z. B. `+49 (0) 170 1234567` → `+491701234567` statt `+4901701234567`).
--      - Entfernt versehentliche mittige `+`-Zeichen.
--      - Erfindet bei 10-stelligen Nummern ohne `+`/`0`/`49` (z. B. `1701234567`) KEINE falsche
--        US-Vorwahl `+1...` mehr.
--   2. Erweitert `public.trg_normalize_lead_phone_fn()`, sodass beim INSERT/UPDATE auf `public.leads`
--      sowohl `phone_normalized` als auch `handy_normalized` automatisch normalisiert werden
--      (bisher fehlte `handy_normalized` im Trigger vollständig und hing nur am Browser-Save).
--   3. Bereinigt idempotent die abgeleiteten Spalten `leads.phone_normalized`, `leads.handy_normalized`
--      und `bookings.customer_phone_normalized` für den Altbestand — die angezeigten Rohwerte
--      (`phone`, `handy`, `customer_phone`) bleiben unangetastet (kein Datenverlust).
--
-- VORAB-DIAGNOSE (optional vor Live-Ausführung rein lesend prüfen):
--   SELECT count(*) AS leads_phone_diff   FROM public.leads    WHERE phone_normalized          IS DISTINCT FROM public.normalize_phone(phone);
--   SELECT count(*) AS leads_handy_diff   FROM public.leads    WHERE handy_normalized          IS DISTINCT FROM public.normalize_phone(handy);
--   SELECT count(*) AS bookings_diff      FROM public.bookings WHERE customer_phone_normalized IS DISTINCT FROM public.normalize_phone(customer_phone);
--   -- Auffällige Rohwerte (< 6 oder > 15 Ziffern oder unzulässige Zeichen) nur zählen, nie still löschen:
--   SELECT count(*) AS auffaellige_leads_phone
--     FROM public.leads
--    WHERE phone IS NOT NULL AND btrim(phone) <> ''
--      AND (phone !~ '^[0-9+()/\-.\s]+$'
--           OR length(regexp_replace(phone, '[^0-9]', '', 'g')) NOT BETWEEN 6 AND 15);

BEGIN;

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

-- Idempotenter Altdaten-Abgleich (nur normalisierte Indexspalten; Rohfelder unverändert)
UPDATE public.leads
   SET phone_normalized = public.normalize_phone(phone),
       handy_normalized = public.normalize_phone(handy)
 WHERE phone_normalized IS DISTINCT FROM public.normalize_phone(phone)
    OR handy_normalized IS DISTINCT FROM public.normalize_phone(handy);

UPDATE public.bookings
   SET customer_phone_normalized = public.normalize_phone(customer_phone)
 WHERE customer_phone_normalized IS DISTINCT FROM public.normalize_phone(customer_phone);

COMMIT;
