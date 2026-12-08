-- 0164_reaktivieren_und_standort_loeschschutz.sql
-- SaaS: angewandt 08.12.2026 (Management-API, Melih-GO; Ledger 20261208144830)
-- Plan „Pläne extern“ Phase A (Melih 07./08.12.2026), Schema geprüft von db-ustasi (08.12.2026).
-- Additiv; SaaS und Box. Nichts umbenannt oder gelöscht (:beta/:stable laufen parallel).
--
-- (A) mitarbeiter_reaktivieren: Die Route POST /team/mitarbeiter/:id/reaktivieren prüfte die
--     SaaS-Mitarbeitergrenze nur in JS und setzte danach is_active per direktem UPDATE. Zwei
--     gleichzeitige Reaktivierungen konnten so die Grenze überschreiten (im SaaS gibt es dafür
--     keinen Trigger; profiles_behandler_grenze greift nur mit Box-Lizenzzeile).
--     Gleicher Advisory-Lock und gleiche Zählregel wie mitarbeiter_zuordnen (0055/0147). Eigener
--     Fehlercode MITARBEITER_LIMIT, weil die Route PLAN_LIMIT als Behandler-Grenze übersetzt.
--     Der Behandler-Trigger 0147 feuert im UPDATE weiter (Lock wiederholt nehmbar, kein Deadlock).
--
-- (B) businesses_loeschschutz: Ein Standort-DELETE kaskadiert auf Termine, Patienten,
--     Verordnungen, Rechnungen, Abrechnungen u. a. (Fremdschlüssel ON DELETE CASCADE aus der
--     Baseline). businesses_ops_schutz (0153) sperrt DELETE nur bei eingeschaltetem SaaS-Schalter
--     und ist nicht Teil der Box-Kette. Dieser Trigger sperrt das Löschen eines Standorts mit
--     aufbewahrungs- oder patientenbezogenen Daten für Client-Rollen IMMER (SaaS und Box).
--     Ein leerer Standort (nur Einstellungen: Leistungen, Zeiten, Räume, Zuordnungen) bleibt
--     löschbar. service_role (DSGVO-Löschung, Betreiber) ist nicht betroffen.
--     Bezieht sich bewusst auf nichts aus 0153 (standort_ops_aktiv, archiviert_am).

-- ── (A) ──────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.mitarbeiter_reaktivieren(p_owner uuid, p_mitarbeiter uuid, p_limit integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  n integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('mitarbeiter_' || p_owner::text));

  SELECT count(*) INTO n
    FROM public.profiles
   WHERE owner_id = p_owner
     AND role = 'employee'
     AND is_active IS NOT FALSE
     AND id <> p_mitarbeiter;

  IF p_limit IS NOT NULL AND n >= p_limit THEN
    RAISE EXCEPTION 'MITARBEITER_LIMIT' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.profiles
     SET is_active = true
   WHERE id = p_mitarbeiter
     AND owner_id = p_owner
     AND role = 'employee'
     AND is_active IS FALSE;   -- nur eigene, gesperrte Konten

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MITARBEITER_NICHT_REAKTIVIERBAR' USING ERRCODE = 'P0001';
  END IF;
END;
$function$
;

REVOKE ALL ON FUNCTION public.mitarbeiter_reaktivieren(uuid, uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mitarbeiter_reaktivieren(uuid, uuid, integer) FROM anon;
REVOKE ALL ON FUNCTION public.mitarbeiter_reaktivieren(uuid, uuid, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.mitarbeiter_reaktivieren(uuid, uuid, integer) TO service_role;

-- ── (B) ──────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.businesses_loeschschutz()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF current_setting('role') NOT IN ('authenticated', 'anon')
    AND session_user NOT IN ('authenticated', 'anon') THEN
    RETURN OLD;
  END IF;

  IF EXISTS (SELECT 1 FROM public.bookings WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.leads WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.prescriptions WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.invoices WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.abrechnung WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.ausfallrechnungen WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.anamnese WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.patient_notes WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.patient_dokumente WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.physio_befunde WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.fahrten WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.ueberweisungen WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.zuzahlung_befreiung WHERE business_id = OLD.id)
    OR EXISTS (SELECT 1 FROM public.terapeut_zertifikat WHERE business_id = OLD.id) THEN
    RAISE EXCEPTION 'STANDORT_HAT_DATEN' USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$function$
;

REVOKE ALL ON FUNCTION public.businesses_loeschschutz() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.businesses_loeschschutz() FROM anon;
REVOKE ALL ON FUNCTION public.businesses_loeschschutz() FROM authenticated;

DROP TRIGGER IF EXISTS businesses_loeschschutz ON public.businesses;
CREATE TRIGGER businesses_loeschschutz
  BEFORE DELETE ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.businesses_loeschschutz();

COMMENT ON FUNCTION public.mitarbeiter_reaktivieren(uuid, uuid, integer) IS '0164: Reaktivierung eines gesperrten Mitarbeiterkontos mit Mitarbeitergrenze unter Advisory-Lock (wie mitarbeiter_zuordnen). Nur service_role.';
COMMENT ON FUNCTION public.businesses_loeschschutz() IS '0164: Client-Rollen duerfen keinen Standort mit Termin-, Patienten-, Verordnungs-, Rechnungs- oder Abrechnungsdaten loeschen (CASCADE-Schutz, SaaS und Box).';
