-- 0168_fussbefund_storno.sql — Fußbefund stornieren mit Grund statt Löschen (Phase F, 09.12.2026)
-- SaaS: angewandt 09.12.2026 (Management-API, Melih-GO; Ledger 20261209060853)
--
-- Warum: Seit 0165 (§ 630f BGB) ist ein Fußbefund weder löschbar noch änderbar. Ein versehentlich beim falschen
-- Patienten oder doppelt angelegter Befund ließ sich damit gar nicht mehr als falsch kennzeichnen. Storno heißt: die
-- Zeile bleibt unverändert sichtbar (nachvollziehbar, wer wann warum), zählt aber nicht mehr als gültiger Befund —
-- Muster wie messreihen (0166: storniert_am/storniert_von/storno_grund, Trigger setzt Zeit/Person).
--
-- Was:
--   * drei nullable Spalten + CHECK (alle drei gesetzt oder keine; Grund 3–500 Zeichen).
--   * pat_fussbefund_schutz (0165) erlaubt Clients genau EINE Änderung zusätzlich: das Stornieren der aktuellen
--     Fassung. storniert_am/storniert_von setzt der Trigger selbst (now(), auth.uid()), alle anderen Spalten müssen
--     gleich bleiben. Rückgängig machen geht nicht.
--   * Eine stornierte Fassung bekommt keine Nachfolgeversion mehr (sonst wäre der Storno still aufgehoben).
--   * Beim Anlegen durch Clients sind die Storno-Felder immer leer (Trigger jetzt auch BEFORE INSERT; db-ustasi).
--   * pat_fussbefund_booking_aktuell_uidx gilt nur noch für nicht stornierte Fassungen: nach einem Storno lässt
--     sich für denselben Termin ein neuer, richtiger Befund anlegen (neuer Eintrag). Lesende Stellen blenden
--     stornierte Befunde aus (`storniert_am IS NULL`), das Fußbefund-Modul zeigt sie durchgestrichen mit Grund.
-- Keine neue Tabelle, keine neue Policy, keine Datenänderung.

ALTER TABLE public.pat_fussbefund
  ADD COLUMN IF NOT EXISTS storniert_am timestamp with time zone,
  ADD COLUMN IF NOT EXISTS storniert_von uuid,
  ADD COLUMN IF NOT EXISTS storno_grund text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pat_fussbefund_storno_check') THEN
    ALTER TABLE public.pat_fussbefund ADD CONSTRAINT pat_fussbefund_storno_check CHECK (
      (storniert_am IS NULL AND storniert_von IS NULL AND storno_grund IS NULL)
      OR (storniert_am IS NOT NULL AND storno_grund IS NOT NULL AND char_length(btrim(storno_grund)) BETWEEN 3 AND 500));
  END IF;
END $$;

COMMENT ON COLUMN public.pat_fussbefund.storniert_am IS 'Phase F (0168): Zeitpunkt des Stornos (setzt der Trigger). Zeile bleibt als Dokumentation erhalten.';
COMMENT ON COLUMN public.pat_fussbefund.storniert_von IS 'Phase F (0168): wer storniert hat (auth.uid(), setzt der Trigger).';
COMMENT ON COLUMN public.pat_fussbefund.storno_grund IS 'Phase F (0168): Pflichtgrund des Stornos, 3–500 Zeichen.';

CREATE OR REPLACE FUNCTION public.pat_fussbefund_schutz()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF current_setting('role') NOT IN ('authenticated', 'anon')
    AND session_user NOT IN ('authenticated', 'anon') THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'DOKUMENTATION_UNLOESCHBAR' USING ERRCODE = '42501';
  END IF;

  -- 0168: Clients legen nie einen schon stornierten Befund an (auch kein fremdes storniert_von).
  IF TG_OP = 'INSERT' THEN
    NEW.storniert_am := NULL;
    NEW.storniert_von := NULL;
    NEW.storno_grund := NULL;
    RETURN NEW;
  END IF;

  -- Versionierung wählt die Vorversion ab — nur, solange sie nicht storniert ist (0168).
  IF pg_trigger_depth() > 1
    AND OLD.ist_aktuell AND NOT NEW.ist_aktuell
    AND (to_jsonb(NEW) - 'ist_aktuell') = (to_jsonb(OLD) - 'ist_aktuell') THEN
    IF OLD.storniert_am IS NOT NULL THEN
      RAISE EXCEPTION 'DOKUMENTATION_STORNIERT' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- 0168: Stornieren der aktuellen Fassung mit Grund. Zeitpunkt und Person setzt der Trigger.
  IF pg_trigger_depth() = 1
    AND OLD.ist_aktuell AND OLD.storniert_am IS NULL
    AND NEW.storno_grund IS NOT NULL
    AND (to_jsonb(NEW) - ARRAY['storniert_am', 'storniert_von', 'storno_grund'])
      = (to_jsonb(OLD) - ARRAY['storniert_am', 'storniert_von', 'storno_grund']) THEN
    NEW.storniert_am := pg_catalog.now();
    NEW.storniert_von := auth.uid();
    NEW.storno_grund := pg_catalog.btrim(NEW.storno_grund);
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'DOKUMENTATION_UNVERAENDERBAR' USING ERRCODE = '42501';
END;
$function$;
COMMENT ON FUNCTION public.pat_fussbefund_schutz() IS
  $$0165 (§ 630f BGB) + 0168: Fußbefund unlöschbar und unveränderbar; erlaubt nur das Abwählen der Vorversion (Versionierung) und einmaliges Stornieren der aktuellen Fassung mit Grund.$$;
REVOKE ALL ON FUNCTION public.pat_fussbefund_schutz() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pat_fussbefund_schutz() FROM anon;
REVOKE ALL ON FUNCTION public.pat_fussbefund_schutz() FROM authenticated;

-- Trigger jetzt auch bei INSERT (vor pat_fussbefund_versionieren_trg, Namensreihenfolge).
DROP TRIGGER IF EXISTS pat_fussbefund_schutz_trg ON public.pat_fussbefund;
CREATE TRIGGER pat_fussbefund_schutz_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.pat_fussbefund
  FOR EACH ROW EXECUTE FUNCTION public.pat_fussbefund_schutz();

-- Ein Termin trägt höchstens EINEN gültigen, nicht stornierten Befund.
DROP INDEX IF EXISTS public.pat_fussbefund_booking_aktuell_uidx;
CREATE UNIQUE INDEX pat_fussbefund_booking_aktuell_uidx ON public.pat_fussbefund USING btree (booking_id)
  WHERE booking_id IS NOT NULL AND ist_aktuell AND storniert_am IS NULL;
