-- 0140_anfrage_patient_praxisbindung.sql
-- SaaS: angewandt 01.12.2026 (Management-API, Melih-GO)
--
-- Zweck (01.12.2026):
--   1. Trigger auf public.booking_requests: Anfrage und Interessent gehören zur selben Praxis.
--      Unveränderte Zuordnungen werden nicht erneut geprüft; patient_id IS NULL bleibt zulässig.
--   2. Trigger auf public.patients: Die Praxiszuordnung eines Interessenten steht nach dem Anlegen fest.
--
-- Sicherheit: SECURITY DEFINER mit leerem search_path, alle Namen voll qualifiziert.
-- REVOKE ALL für PUBLIC, anon, authenticated und service_role (reine Trigger-Funktionen).
-- Der bestehende einfache FK booking_requests_patient_id_fkey bleibt unverändert (kein PGRST201).

CREATE OR REPLACE FUNCTION public.booking_requests_patient_praxis_pruefen()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.patient_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND NEW.owner_id IS NOT DISTINCT FROM OLD.owner_id
     AND NEW.patient_id IS NOT DISTINCT FROM OLD.patient_id THEN
    RETURN NEW;
  END IF;

  -- Anfrage und Interessent gehören zur selben Praxis. Unveränderte Zuordnungen werden nicht erneut geprüft.
  PERFORM 1
    FROM public.patients p
   WHERE p.id = NEW.patient_id
     AND p.owner_id = NEW.owner_id
   FOR KEY SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Interessent gehört nicht zu dieser Praxis.' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.booking_requests_patient_praxis_pruefen() IS
  '0140: Anfrage und Interessent gehören zur selben Praxis. Unveränderte Zuordnungen werden nicht erneut geprüft.';

REVOKE ALL ON FUNCTION public.booking_requests_patient_praxis_pruefen() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.booking_requests_patient_praxis_pruefen() FROM anon;
REVOKE ALL ON FUNCTION public.booking_requests_patient_praxis_pruefen() FROM authenticated;
REVOKE ALL ON FUNCTION public.booking_requests_patient_praxis_pruefen() FROM service_role;

DROP TRIGGER IF EXISTS booking_requests_patient_praxis_pruefen ON public.booking_requests;
CREATE TRIGGER booking_requests_patient_praxis_pruefen
  BEFORE INSERT OR UPDATE OF owner_id, patient_id ON public.booking_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.booking_requests_patient_praxis_pruefen();

CREATE OR REPLACE FUNCTION public.patients_owner_id_unveraenderlich()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Die Praxiszuordnung eines Interessenten steht nach dem Anlegen fest.
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'Die Praxiszuordnung eines Interessenten kann nicht geändert werden.' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.patients_owner_id_unveraenderlich() IS
  '0140: Die Praxiszuordnung eines Interessenten steht nach dem Anlegen fest.';

REVOKE ALL ON FUNCTION public.patients_owner_id_unveraenderlich() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.patients_owner_id_unveraenderlich() FROM anon;
REVOKE ALL ON FUNCTION public.patients_owner_id_unveraenderlich() FROM authenticated;
REVOKE ALL ON FUNCTION public.patients_owner_id_unveraenderlich() FROM service_role;

DROP TRIGGER IF EXISTS patients_owner_id_unveraenderlich ON public.patients;
CREATE TRIGGER patients_owner_id_unveraenderlich
  BEFORE UPDATE OF owner_id ON public.patients
  FOR EACH ROW
  EXECUTE FUNCTION public.patients_owner_id_unveraenderlich();

NOTIFY pgrst, 'reload schema';
