-- 0150_behandelt_von_trennung.sql
-- SaaS: angewandt 06.12.2026 (Management-API, Melih-GO)
--
-- Zweck: Rechte-Trennung Empfang/Behandler:in vollenden (O-33, Konsey 05.12.2026), Schritt 3d.
-- Eine Podologie-Behandlung (employee_id) und ein Physio-Befund (therapeut_id) gehoeren immer
-- einem Konto, das als Behandler:in zaehlt. Ein Konto mit ist_behandler = false (Empfang) darf dort
-- nicht NEU als Person eingetragen werden, sonst liesse sich die Lizenzgrenze umgehen.
--
--   * podologie_behandlungen_behandler(): Trigger auf podologie_behandlungen.employee_id
--   * physio_befunde_behandler():          Trigger auf physio_befunde.therapeut_id
--
-- Geprueft wird nur bei INSERT oder wenn sich die Spalte aendert (wie 0148): alte Zeilen einer
-- spaeter auf "Empfang" umgestellten Person bleiben aenderbar (Notiz, Storno, Abrechnung).
-- NULL bleibt erlaubt (Altbestand, Altsystem-Nachtrag, Inhaber:in ohne Eintrag).
-- Die Masken bieten Empfangskonten dafuer die Auswahl "Behandelt von" (module/behandelt-von.js).
--
-- Bestehende Konten haben ist_behandler = true (0145): im SaaS aendert die Migration kein Verhalten.
-- Nur hinzufuegen: nichts umbenannt oder geloescht (:beta/:stable laufen parallel).

CREATE OR REPLACE FUNCTION public.podologie_behandlungen_behandler()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.employee_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.employee_id IS NOT DISTINCT FROM OLD.employee_id THEN
    RETURN NEW;
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.employee_id AND ist_behandler IS FALSE) THEN
    RAISE EXCEPTION 'TRAEGER_KEIN_BEHANDLER' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$function$
;

REVOKE ALL ON FUNCTION public.podologie_behandlungen_behandler() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.podologie_behandlungen_behandler() FROM anon;
REVOKE ALL ON FUNCTION public.podologie_behandlungen_behandler() FROM authenticated;

DROP TRIGGER IF EXISTS podologie_behandlungen_behandler ON public.podologie_behandlungen;
CREATE TRIGGER podologie_behandlungen_behandler
  BEFORE INSERT OR UPDATE OF employee_id ON public.podologie_behandlungen
  FOR EACH ROW EXECUTE FUNCTION public.podologie_behandlungen_behandler();


CREATE OR REPLACE FUNCTION public.physio_befunde_behandler()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.therapeut_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.therapeut_id IS NOT DISTINCT FROM OLD.therapeut_id THEN
    RETURN NEW;
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.therapeut_id AND ist_behandler IS FALSE) THEN
    RAISE EXCEPTION 'TRAEGER_KEIN_BEHANDLER' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$function$
;

REVOKE ALL ON FUNCTION public.physio_befunde_behandler() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.physio_befunde_behandler() FROM anon;
REVOKE ALL ON FUNCTION public.physio_befunde_behandler() FROM authenticated;

DROP TRIGGER IF EXISTS physio_befunde_behandler ON public.physio_befunde;
CREATE TRIGGER physio_befunde_behandler
  BEFORE INSERT OR UPDATE OF therapeut_id ON public.physio_befunde
  FOR EACH ROW EXECUTE FUNCTION public.physio_befunde_behandler();
