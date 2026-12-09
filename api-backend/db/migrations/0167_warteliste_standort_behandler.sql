-- 0167_warteliste_standort_behandler.sql — Warteliste kennt Standort, Behandler:in, Dauer und Ablauf (Phase D, 09.12.2026)
-- SaaS: angewandt 09.12.2026 (Management-API, Melih-GO; Ledger 20261209054915)
--
-- Warum: Die Warteliste wusste nur Leistung, Wochentage und Uhrzeitfenster. In einer Praxis mit zwei Standorten oder
-- festen Behandler:innen schlug der Abgleich beim Freiwerden eines Termins Menschen vor, die dort gar nicht hinkönnen
-- (anderer Standort, andere Therapeutin) oder deren Behandlung länger dauert als die Lücke. Alte Einträge blieben
-- für immer „wartend“.
--
-- Verordnungsbezug (physio 09.12.): Wartende haben meist schon ein Rezept, dessen Frist für den Behandlungsbeginn
-- (HeilM-RL § 15) läuft. Mit Bezug kann die Maske „gültig bis“ aus dieser Frist vorbelegen.
--
-- Was: fünf additive, nullable Spalten (NULL = „egal“ bzw. „kein Ablauf“), Referenzprüfung im bestehenden
-- Trigger 0120 erweitert (Standort und Behandler:in müssen zur Praxis der Zeile gehören), Index für den Listenfilter.
-- Keine Daten werden geändert, kein Client-Recht ändert sich (Policies aus 0022 bleiben).

ALTER TABLE public.warteliste
  ADD COLUMN IF NOT EXISTS business_id uuid REFERENCES public.businesses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS behandler_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS dauer_min smallint,
  ADD COLUMN IF NOT EXISTS gueltig_bis date,
  ADD COLUMN IF NOT EXISTS prescription_id uuid REFERENCES public.prescriptions(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'warteliste_dauer_min_check') THEN
    ALTER TABLE public.warteliste ADD CONSTRAINT warteliste_dauer_min_check CHECK (dauer_min IS NULL OR dauer_min BETWEEN 5 AND 480);
  END IF;
END $$;

COMMENT ON COLUMN public.warteliste.business_id IS 'Phase D (0167): gewünschter Standort; NULL = jeder Standort der Praxis.';
COMMENT ON COLUMN public.warteliste.behandler_id IS 'Phase D (0167): gewünschte:r Behandler:in (profiles.id der Praxis); NULL = egal.';
COMMENT ON COLUMN public.warteliste.dauer_min IS 'Phase D (0167): benötigte Dauer in Minuten (5–480); NULL = Dauer der Leistung bzw. egal.';
COMMENT ON COLUMN public.warteliste.prescription_id IS 'Phase D (0167): zugehörige Verordnung (gleiche Praxis, gleicher Patient); NULL = keine.';
COMMENT ON COLUMN public.warteliste.gueltig_bis IS 'Phase D (0167): Wunsch gilt bis einschließlich diesem Tag (Europe/Berlin); NULL = ohne Ablauf.';

CREATE INDEX IF NOT EXISTS idx_warteliste_owner_business ON public.warteliste (owner_id, business_id) WHERE status = 'waiting';

CREATE OR REPLACE FUNCTION public.warteliste_referenzen_pruefen()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.lead_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.leads l WHERE l.id = NEW.lead_id AND l.owner_id = NEW.owner_id) THEN
    RAISE EXCEPTION 'warteliste: Patient gehört nicht zu dieser Praxis' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.service_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.services s WHERE s.id = NEW.service_id
          AND (s.owner_id = NEW.owner_id OR (s.owner_id IS NULL AND s.user_id = NEW.owner_id))) THEN
    RAISE EXCEPTION 'warteliste: Leistung gehört nicht zu dieser Praxis' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.matched_booking_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.bookings b WHERE b.id = NEW.matched_booking_id
          AND (b.owner_id = NEW.owner_id OR (b.owner_id IS NULL AND b.user_id = NEW.owner_id))) THEN
    RAISE EXCEPTION 'warteliste: Termin gehört nicht zu dieser Praxis' USING ERRCODE = 'check_violation';
  END IF;
  -- 0167: Standort und Behandler:in müssen zur Praxis der Zeile gehören (FK ignoriert RLS).
  IF NEW.business_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.businesses b WHERE b.id = NEW.business_id AND b.owner_id = NEW.owner_id) THEN
    RAISE EXCEPTION 'warteliste: Standort gehört nicht zu dieser Praxis' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.behandler_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.profiles p WHERE p.id = NEW.behandler_id AND (p.id = NEW.owner_id OR p.owner_id = NEW.owner_id)) THEN
    RAISE EXCEPTION 'warteliste: Behandler:in gehört nicht zu dieser Praxis' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.prescription_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.prescriptions v WHERE v.id = NEW.prescription_id AND v.owner_id = NEW.owner_id
          AND (NEW.lead_id IS NULL OR v.patient_id IS NULL OR v.patient_id = NEW.lead_id)) THEN
    RAISE EXCEPTION 'warteliste: Verordnung gehört nicht zu dieser Praxis oder diesem Patienten' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
COMMENT ON FUNCTION public.warteliste_referenzen_pruefen() IS
  $$Teil 1 Rechnungsrechte (0120) + Phase D (0167): lead/service/booking/Standort/Behandler:in/Verordnung der Warteliste müssen zum Mandanten der Zeile gehören (FK ignoriert RLS).$$;
REVOKE ALL ON FUNCTION public.warteliste_referenzen_pruefen() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.warteliste_referenzen_pruefen() FROM anon;
REVOKE ALL ON FUNCTION public.warteliste_referenzen_pruefen() FROM authenticated;

DROP TRIGGER IF EXISTS trg_warteliste_referenzen ON public.warteliste;
CREATE TRIGGER trg_warteliste_referenzen
  BEFORE INSERT OR UPDATE OF lead_id, service_id, matched_booking_id, business_id, behandler_id, prescription_id ON public.warteliste
  FOR EACH ROW EXECUTE FUNCTION public.warteliste_referenzen_pruefen();
