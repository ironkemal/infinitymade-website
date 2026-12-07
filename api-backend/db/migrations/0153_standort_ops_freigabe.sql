-- Gemeinsame, additive Migration. SaaS-Aktivierung erfolgt separat nach Freigabe.
-- Boxen behalten ihren bestehenden Standort- und Lizenzablauf.
-- SaaS: angewandt 07.12.2026 (Management-API, Melih-GO, Ledger 20261207195613).
CREATE TABLE public.standort_ops_konfiguration (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  aktiv boolean NOT NULL DEFAULT false
);
COMMENT ON TABLE public.standort_ops_konfiguration IS 'Geschützter Installationsschalter für die einzelne Standortfreigabe in SaaS.';
ALTER TABLE public.standort_ops_konfiguration ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.standort_ops_konfiguration FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.standort_ops_konfiguration TO service_role;
INSERT INTO public.standort_ops_konfiguration (id) VALUES (true);

ALTER TABLE public.businesses ADD COLUMN ops_freigabe_id uuid;
ALTER TABLE public.businesses ADD COLUMN archiviert_am timestamptz;
CREATE UNIQUE INDEX businesses_ops_freigabe_id_uidx ON public.businesses (ops_freigabe_id)
  WHERE ops_freigabe_id IS NOT NULL;

CREATE FUNCTION public.standort_ops_aktiv()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT COALESCE((SELECT aktiv FROM public.standort_ops_konfiguration WHERE id), false);
$$;
REVOKE ALL ON FUNCTION public.standort_ops_aktiv() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.standort_ops_aktiv() TO service_role;

CREATE FUNCTION public.businesses_ops_schutz()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
  IF NOT public.standort_ops_aktiv()
    OR (current_setting('role') NOT IN ('authenticated', 'anon')
      AND session_user NOT IN ('authenticated', 'anon')) THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'STANDORT_ARCHIVIEREN' USING ERRCODE = '42501';
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.archiviert_am IS NOT NULL
      OR NEW.id IS DISTINCT FROM OLD.id
      OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
      OR NEW.is_default IS DISTINCT FROM OLD.is_default
      OR NEW.ops_freigabe_id IS DISTINCT FROM OLD.ops_freigabe_id
      OR NEW.archiviert_am IS DISTINCT FROM OLD.archiviert_am THEN
      RAISE EXCEPTION 'STANDORT_OPS_FREIGABE_ERFORDERLICH' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('ops_standort:' || NEW.owner_id, 0));
  IF NEW.is_default IS NOT TRUE OR NEW.ops_freigabe_id IS NOT NULL OR NEW.archiviert_am IS NOT NULL
    OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.owner_id AND role = 'owner' AND is_active IS NOT FALSE)
    OR EXISTS (SELECT 1 FROM public.businesses WHERE owner_id = NEW.owner_id) THEN
    RAISE EXCEPTION 'STANDORT_OPS_FREIGABE_ERFORDERLICH' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.businesses_ops_schutz() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER businesses_ops_schutz BEFORE INSERT OR UPDATE OR DELETE ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.businesses_ops_schutz();

-- Spiegelt den SaaS-Teil von entitlementsFuer. Owner-Lock serialisiert Tarif- und Standortwechsel.
CREATE FUNCTION public.ops_standort_praxis_pruefen(p_owner_id uuid, p_neu boolean)
RETURNS public.profiles
LANGUAGE plpgsql SECURITY INVOKER SET search_path TO ''
AS $$
DECLARE
  praxis public.profiles;
  ausnahme boolean;
BEGIN
  IF NOT public.standort_ops_aktiv() THEN
    RAISE EXCEPTION 'STANDORT_OPS_INAKTIV';
  END IF;
  SELECT * INTO praxis FROM public.profiles WHERE id = p_owner_id AND role = 'owner' FOR NO KEY UPDATE;
  IF NOT FOUND OR praxis.is_active IS FALSE OR praxis.deletion_scheduled_at IS NOT NULL THEN
    RAISE EXCEPTION 'TENANT_NOT_FOUND';
  END IF;
  IF p_neu THEN
    SELECT mehrere_standorte INTO ausnahme
      FROM public.praxis_ueberschreibung WHERE owner_id = p_owner_id FOR SHARE;
    IF NOT COALESCE(ausnahme, false)
      AND NOT COALESCE(lower(praxis.plan) = 'enterprise' AND praxis.plan_status IN ('trial', 'active', 'past_due'), false) THEN
      RAISE EXCEPTION 'STANDORT_LIMIT';
    END IF;
  END IF;
  RETURN praxis;
END;
$$;
REVOKE ALL ON FUNCTION public.ops_standort_praxis_pruefen(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_standort_praxis_pruefen(uuid, boolean) TO service_role;

CREATE FUNCTION public.ops_standort_anlegen(
  p_owner_id uuid, p_freigabe_id uuid, p_name text, p_grund text, p_akteur_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path TO ''
AS $$
DECLARE
  praxis public.profiles;
  standort public.businesses;
BEGIN
  IF p_owner_id IS NULL OR p_freigabe_id IS NULL OR p_akteur_id IS NULL
    OR char_length(COALESCE(btrim(p_name), '')) NOT BETWEEN 2 AND 120
    OR char_length(COALESCE(btrim(p_grund), '')) NOT BETWEEN 5 AND 300 THEN
    RAISE EXCEPTION 'STANDORT_UNGUELTIG';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ops_standort:' || p_owner_id, 0));
  PERFORM public.ops_standort_praxis_pruefen(p_owner_id, false);

  SELECT * INTO standort FROM public.businesses WHERE ops_freigabe_id = p_freigabe_id;
  IF FOUND AND standort.owner_id <> p_owner_id THEN
    RAISE EXCEPTION 'STANDORT_FREIGABE_KONFLIKT';
  END IF;
  IF NOT FOUND THEN
    praxis := public.ops_standort_praxis_pruefen(p_owner_id, true);
    IF NOT EXISTS (SELECT 1 FROM public.businesses WHERE owner_id = p_owner_id AND is_default IS TRUE) THEN
      RAISE EXCEPTION 'STANDORT_ERSTANLAGE_NOETIG';
    END IF;
    INSERT INTO public.businesses (owner_id, business_name, sector, is_default, ops_freigabe_id)
      VALUES (p_owner_id, btrim(p_name), praxis.sector, false, p_freigabe_id)
      ON CONFLICT (ops_freigabe_id) WHERE ops_freigabe_id IS NOT NULL DO NOTHING
      RETURNING * INTO standort;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'STANDORT_FREIGABE_KONFLIKT';
    END IF;
    INSERT INTO public.data_access_log (owner_id, business_id, method, path, resource, resource_id, action, metadata)
      VALUES (p_owner_id, standort.id, 'POST', '/api/cockpit/praxen/:ownerId/standorte',
        'betreiber_standort', standort.id::text, 'create',
        jsonb_build_object('ops_member_id', p_akteur_id, 'ops_rolle', 'founder', 'grund', btrim(p_grund), 'freigabe_id', p_freigabe_id));
  END IF;
  RETURN jsonb_build_object('id', standort.id, 'business_name', standort.business_name, 'archiviert_am', standort.archiviert_am);
END;
$$;
REVOKE ALL ON FUNCTION public.ops_standort_anlegen(uuid, uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_standort_anlegen(uuid, uuid, text, text, uuid) TO service_role;

CREATE FUNCTION public.ops_standort_status(
  p_owner_id uuid, p_standort_id uuid, p_archivieren boolean, p_grund text, p_akteur_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path TO ''
AS $$
DECLARE
  standort public.businesses;
BEGIN
  IF p_owner_id IS NULL OR p_standort_id IS NULL OR p_archivieren IS NULL OR p_akteur_id IS NULL
    OR char_length(COALESCE(btrim(p_grund), '')) NOT BETWEEN 5 AND 300 THEN
    RAISE EXCEPTION 'STANDORT_UNGUELTIG';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ops_standort:' || p_owner_id, 0));
  PERFORM public.ops_standort_praxis_pruefen(p_owner_id, false);
  SELECT * INTO standort FROM public.businesses
    WHERE id = p_standort_id AND owner_id = p_owner_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'STANDORT_NICHT_GEFUNDEN';
  END IF;
  IF p_archivieren AND standort.is_default IS TRUE THEN
    RAISE EXCEPTION 'STANDORT_HAUPTSTANDORT';
  END IF;
  IF p_archivieren IS DISTINCT FROM (standort.archiviert_am IS NOT NULL) THEN
    IF p_archivieren THEN
      IF EXISTS (
        SELECT 1 FROM public.bookings b
          LEFT JOIN public.services s ON s.id = b.service_id
         WHERE (b.business_id = p_standort_id OR s.business_id = p_standort_id)
           AND COALESCE(b.end_time, b.start_time) >= now()
           AND COALESCE(b.status, 'confirmed') IN ('confirmed', 'pending')
      ) OR EXISTS (
        SELECT 1 FROM public.booking_requests r JOIN public.services s ON s.id = r.service_id
         WHERE r.owner_id = p_owner_id AND s.business_id = p_standort_id
           AND COALESCE(r.status, 'pending') = 'pending'
      ) THEN
        RAISE EXCEPTION 'STANDORT_ZUKUNFTSTERMIN';
      END IF;
    ELSE
      PERFORM public.ops_standort_praxis_pruefen(p_owner_id, true);
    END IF;

    UPDATE public.businesses
       SET archiviert_am = CASE WHEN p_archivieren THEN now() END
     WHERE id = p_standort_id RETURNING * INTO standort;
    INSERT INTO public.data_access_log (owner_id, business_id, method, path, resource, resource_id, action, metadata)
      VALUES (p_owner_id, standort.id, 'POST', '/api/cockpit/praxen/:ownerId/standorte/:standortId/status',
        'betreiber_standort', standort.id::text, CASE WHEN p_archivieren THEN 'archive' ELSE 'reactivate' END,
        jsonb_build_object('ops_member_id', p_akteur_id, 'ops_rolle', 'founder', 'grund', btrim(p_grund)));
  END IF;
  RETURN jsonb_build_object('id', standort.id, 'business_name', standort.business_name, 'archiviert_am', standort.archiviert_am);
END;
$$;
REVOKE ALL ON FUNCTION public.ops_standort_status(uuid, uuid, boolean, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_standort_status(uuid, uuid, boolean, text, uuid) TO service_role;

-- FOR SHARE serialisiert neue Buchungen mit der Archivierung. Historische
-- Termine und ihre Status-/Dokumentationsänderungen bleiben verfügbar.
CREATE FUNCTION public.archivierten_standort_schuetzen()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  standort_id uuid;
  leistungsstandort_id uuid;
  standort record;
BEGIN
  IF NOT public.standort_ops_aktiv() THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'bookings' THEN
    IF COALESCE(NEW.status, 'confirmed') NOT IN ('confirmed', 'pending') THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND NEW.business_id IS NOT DISTINCT FROM OLD.business_id
      AND NEW.service_id IS NOT DISTINCT FROM OLD.service_id
      AND NEW.start_time IS NOT DISTINCT FROM OLD.start_time
      AND NEW.end_time IS NOT DISTINCT FROM OLD.end_time
      AND COALESCE(OLD.status, 'confirmed') IN ('confirmed', 'pending') THEN RETURN NEW; END IF;
    standort_id := NEW.business_id;
  ELSIF TG_TABLE_NAME = 'booking_requests' THEN
    IF COALESCE(NEW.status, 'pending') <> 'pending' THEN RETURN NEW; END IF;
  ELSE
    standort_id := NEW.business_id;
  END IF;
  IF TG_TABLE_NAME IN ('bookings', 'booking_requests') THEN
    SELECT business_id INTO leistungsstandort_id FROM public.services WHERE id = NEW.service_id FOR SHARE;
  END IF;
  FOR standort IN SELECT archiviert_am FROM public.businesses
    WHERE id IN (standort_id, leistungsstandort_id) ORDER BY id FOR SHARE
  LOOP
    IF standort.archiviert_am IS NOT NULL THEN
      RAISE EXCEPTION 'STANDORT_ARCHIVIERT' USING ERRCODE = '42501';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.archivierten_standort_schuetzen() FROM PUBLIC, anon, authenticated;
-- Erst nach der Normalisierung durch trg_set_business_id und der Praxis-Sperre prüfen.
CREATE TRIGGER bookings_archivierten_standort_schuetzen
  AFTER INSERT OR UPDATE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.archivierten_standort_schuetzen();
CREATE TRIGGER booking_requests_archivierten_standort_schuetzen
  BEFORE INSERT OR UPDATE OF service_id, status ON public.booking_requests
  FOR EACH ROW EXECUTE FUNCTION public.archivierten_standort_schuetzen();
CREATE TRIGGER employee_business_assignments_archiv_schutz
  BEFORE INSERT OR UPDATE OF business_id ON public.employee_business_assignments
  FOR EACH ROW EXECUTE FUNCTION public.archivierten_standort_schuetzen();
CREATE TRIGGER services_archivierten_standort_schuetzen
  BEFORE INSERT OR UPDATE OF business_id ON public.services
  FOR EACH ROW EXECUTE FUNCTION public.archivierten_standort_schuetzen();

CREATE OR REPLACE FUNCTION public.set_bookings_business_id_default()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_owner UUID;
  v_resolved UUID;
BEGIN
  IF NEW.business_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  v_owner := COALESCE(NEW.owner_id, auth.uid());
  IF v_owner IS NULL THEN RETURN NEW; END IF;

  -- 1) Önce: employee'nin owner'in default business'inde atamasi varsa onu kullan
  IF NEW.user_id IS NOT NULL THEN
    SELECT eba.business_id INTO v_resolved
      FROM public.employee_business_assignments eba
      JOIN public.businesses b ON b.id = eba.business_id
     WHERE eba.employee_id = NEW.user_id
       AND b.owner_id = v_owner
       AND b.archiviert_am IS NULL
       AND b.is_default
     LIMIT 1;
  END IF;

  -- 2) Default'a atanmamissa employee'nin owner altindaki herhangi bir atamasini kullan
  IF v_resolved IS NULL AND NEW.user_id IS NOT NULL THEN
    SELECT eba.business_id INTO v_resolved
      FROM public.employee_business_assignments eba
      JOIN public.businesses b ON b.id = eba.business_id
     WHERE eba.employee_id = NEW.user_id
       AND b.owner_id = v_owner
       AND b.archiviert_am IS NULL
     ORDER BY b.is_default DESC, b.created_at ASC
     LIMIT 1;
  END IF;

  -- 3) Son care: owner'in default business'i
  IF v_resolved IS NULL THEN
    SELECT id INTO v_resolved
      FROM public.businesses
     WHERE owner_id = v_owner AND is_default AND archiviert_am IS NULL
     LIMIT 1;
  END IF;

  NEW.business_id := v_resolved;
  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.seed_default_groups_for_business()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_mit_id UUID;
  v_sek_id UUID;
  modules_mit TEXT[] := ARRAY['dashboard','calendar','customers','services','hours','notes','anamnese','prescriptions','team'];
  modules_sek TEXT[] := ARRAY['dashboard','calendar','customers','services','hours','b2c','team'];
  m TEXT;
BEGIN
  INSERT INTO public.employee_groups (business_id, name, is_default)
  VALUES (NEW.id, 'Mitarbeiter', TRUE)
  ON CONFLICT (business_id, name) DO NOTHING
  RETURNING id INTO v_mit_id;
  IF v_mit_id IS NULL THEN
    SELECT id INTO v_mit_id FROM public.employee_groups WHERE business_id = NEW.id AND name = 'Mitarbeiter';
  END IF;
  FOREACH m IN ARRAY modules_mit LOOP
    INSERT INTO public.group_scopes (group_id, module, has_access)
    VALUES (v_mit_id, m, TRUE)
    ON CONFLICT (group_id, module) DO NOTHING;
  END LOOP;

  INSERT INTO public.employee_groups (business_id, name, is_default)
  VALUES (NEW.id, 'Sekreter', TRUE)
  ON CONFLICT (business_id, name) DO NOTHING
  RETURNING id INTO v_sek_id;
  IF v_sek_id IS NULL THEN
    SELECT id INTO v_sek_id FROM public.employee_groups WHERE business_id = NEW.id AND name = 'Sekreter';
  END IF;
  FOREACH m IN ARRAY modules_sek LOOP
    INSERT INTO public.group_scopes (group_id, module, has_access)
    VALUES (v_sek_id, m, TRUE)
    ON CONFLICT (group_id, module) DO NOTHING;
  END LOOP;

  -- Ops legt den Standort an, die Praxis weist ihr Team ausdrücklich zu.
  IF NEW.ops_freigabe_id IS NOT NULL THEN RETURN NEW; END IF;

  -- O-251 (0130): Mitarbeiter, die vor dem ersten Standort angelegt wurden, diesem Standort zuordnen.
  INSERT INTO public.employee_business_assignments (employee_id, business_id, group_id)
  SELECT p.id, NEW.id, v_mit_id
    FROM public.profiles p
   WHERE p.owner_id = NEW.owner_id
     AND p.role = 'employee'
     AND p.is_active IS DISTINCT FROM false
     AND NOT EXISTS (SELECT 1 FROM public.employee_business_assignments e WHERE e.employee_id = p.id)
     AND NOT EXISTS (SELECT 1 FROM public.mitarbeiter_anstellung a
                      WHERE a.employee_id = p.id AND a.austritt_am IS NOT NULL AND a.austritt_am <= current_date)
  ON CONFLICT (employee_id, business_id) DO NOTHING;

  RETURN NEW;
END $function$;

ALTER POLICY "Public booking lookup businesses" ON public.businesses
  USING (auth.uid() IS NULL AND booking_slug IS NOT NULL AND archiviert_am IS NULL);

-- Eine zwischenzeitliche Archivierung rollt auch einen neu angelegten Patienten zurück.
CREATE FUNCTION public.buchungsanfrage_mit_patient(p_anfrage jsonb, p_patient jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path TO ''
AS $$
DECLARE
  anfrage public.booking_requests;
  patient public.patients;
  treffer uuid[];
  anfrage_id uuid;
BEGIN
  anfrage := jsonb_populate_record(NULL::public.booking_requests, p_anfrage);
  patient := jsonb_populate_record(NULL::public.patients, p_patient);
  INSERT INTO public.patients (owner_id, vorname, nachname, geburtsdatum, email, telefon)
  VALUES (anfrage.owner_id, patient.vorname, patient.nachname, patient.geburtsdatum, patient.email, patient.telefon)
  ON CONFLICT (owner_id, nachname, geburtsdatum) DO NOTHING RETURNING id INTO anfrage.patient_id;

  IF anfrage.patient_id IS NULL THEN
    SELECT array_agg(id) INTO treffer FROM (
      SELECT id FROM public.patients
      WHERE owner_id = anfrage.owner_id AND geburtsdatum = patient.geburtsdatum
        AND lower(vorname) = lower(patient.vorname) AND lower(nachname) = lower(patient.nachname)
      LIMIT 2
    ) AS passende_patienten;
    IF cardinality(COALESCE(treffer, ARRAY[]::uuid[])) <> 1 THEN
      RAISE EXCEPTION 'ANFRAGE_PATIENT_NICHT_EINDEUTIG';
    END IF;
    anfrage.patient_id := treffer[1];
  END IF;

  INSERT INTO public.booking_requests (
    owner_id, patient_id, employee_id, service_id, payment_type, preferred_date, preferred_time,
    session_count, krankenkasse, arzt_name, verordnung_datum, icd10_diagnose, diagnosegruppe,
    behandlungsart, verordnung_sitzungen, frequenz, verordnung_typ, doppelbehandlung,
    pkv_versicherung, arzt_ueberweisung, arzt_ueberweisung_name, bg_aktenzeichen, bg_name,
    unfalldatum, durchgangsarzt, notizen
  ) VALUES (
    anfrage.owner_id, anfrage.patient_id, anfrage.employee_id, anfrage.service_id, anfrage.payment_type,
    anfrage.preferred_date, anfrage.preferred_time, anfrage.session_count, anfrage.krankenkasse,
    anfrage.arzt_name, anfrage.verordnung_datum, anfrage.icd10_diagnose, anfrage.diagnosegruppe,
    anfrage.behandlungsart, anfrage.verordnung_sitzungen, anfrage.frequenz, anfrage.verordnung_typ,
    anfrage.doppelbehandlung, anfrage.pkv_versicherung, anfrage.arzt_ueberweisung, anfrage.arzt_ueberweisung_name,
    anfrage.bg_aktenzeichen, anfrage.bg_name, anfrage.unfalldatum, anfrage.durchgangsarzt, anfrage.notizen
  ) RETURNING id INTO anfrage_id;

  RETURN jsonb_build_object('id', anfrage_id, 'patient_id', anfrage.patient_id);
END;
$$;
REVOKE ALL ON FUNCTION public.buchungsanfrage_mit_patient(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.buchungsanfrage_mit_patient(jsonb, jsonb) TO service_role;
