-- 0197_bezugspersonen.sql — Bezugs- und Ansprechpersonen eines Patienten, Entbindung von der Schweigepflicht
-- SaaS: angewandt 29.12.2026
-- Test: db/tests/0197_bezugspersonen.test.sql
-- ZAEHLER: +1 Tabelle, +1 Policy, +1 Trigger, +2 Indizes
CREATE TABLE IF NOT EXISTS public.patient_bezugspersonen (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  owner_id uuid NOT NULL,
  lead_id uuid NOT NULL,
  name text NOT NULL,
  rolle text NOT NULL,
  vertretungsberechtigt text DEFAULT 'ungeklaert' NOT NULL,
  abholberechtigt boolean DEFAULT false NOT NULL,
  telefon text,
  email text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT patient_bezugspersonen_pkey PRIMARY KEY (id),
  CONSTRAINT patient_bezugspersonen_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT patient_bezugspersonen_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES public.leads(id) ON DELETE CASCADE,
  CONSTRAINT patient_bezugspersonen_name_check CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  CONSTRAINT patient_bezugspersonen_rolle_check CHECK (rolle IN
    ('mutter','vater','sorgeberechtigt','vormund','rechtliche_betreuung','angehoerig','pflegeperson','einrichtung','sonstige')),
  CONSTRAINT patient_bezugspersonen_vertretung_check CHECK (vertretungsberechtigt IN ('ja','nein','ungeklaert')),
  CONSTRAINT patient_bezugspersonen_kontakt_check CHECK (length(telefon) <= 40 AND length(email) <= 200)
);
ALTER TABLE public.patient_bezugspersonen OWNER TO postgres;
COMMENT ON TABLE public.patient_bezugspersonen IS
  'Bezugs- und Ansprechpersonen eines Patienten (alle Bereiche). Änder- und löschbar, kein Nachweis: Name und Rolle werden beim Unterschreiben ins Dokument übernommen.';
COMMENT ON COLUMN public.patient_bezugspersonen.vertretungsberechtigt IS 'ja | nein | ungeklaert. Angabe der Praxis, nie aus der Rolle ableiten.';
CREATE INDEX IF NOT EXISTS patient_bezugspersonen_lead_idx ON public.patient_bezugspersonen USING btree (owner_id, lead_id);
ALTER TABLE public.patient_bezugspersonen ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.patient_bezugspersonen FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.patient_bezugspersonen TO authenticated;
GRANT ALL ON TABLE public.patient_bezugspersonen TO service_role;
DROP POLICY IF EXISTS patient_bezugspersonen_mandant ON public.patient_bezugspersonen;
CREATE POLICY patient_bezugspersonen_mandant ON public.patient_bezugspersonen
  AS PERMISSIVE FOR ALL TO authenticated
  USING (owner_id = (SELECT public.auth_tenant_id()))
  WITH CHECK (owner_id = (SELECT public.auth_tenant_id()) AND EXISTS (SELECT 1 FROM public.leads l
    WHERE l.id = patient_bezugspersonen.lead_id AND l.owner_id = patient_bezugspersonen.owner_id));
DROP TRIGGER IF EXISTS nur_lesen_sperre ON public.patient_bezugspersonen;
CREATE TRIGGER nur_lesen_sperre BEFORE INSERT OR DELETE OR UPDATE ON public.patient_bezugspersonen
  FOR EACH STATEMENT EXECUTE FUNCTION public.nur_lesen_sperre();

-- Entbindung von der Schweigepflicht in patient_consents. Umfang und Zweck stehen im eingefrorenen text_snapshot.
ALTER TABLE public.patient_consents
  ADD COLUMN IF NOT EXISTS empfaenger text CONSTRAINT patient_consents_empfaenger_check CHECK (length(empfaenger) <= 300),
  ADD COLUMN IF NOT EXISTS signed_rolle text CONSTRAINT patient_consents_signed_rolle_check
    CHECK (signed_rolle IN ('patient','gesetzliche_vertretung','bevollmaechtigt'));
ALTER TABLE public.patient_consents DROP CONSTRAINT IF EXISTS patient_consents_type_chk;
ALTER TABLE public.patient_consents ADD CONSTRAINT patient_consents_type_chk CHECK (consent_type IN
  ('behandlungsvertrag','datenschutz','selbstzahler','foto','praxis_formular','schweigepflicht'));
ALTER TABLE public.patient_consents DROP CONSTRAINT IF EXISTS patient_consents_schweigepflicht_chk;
ALTER TABLE public.patient_consents ADD CONSTRAINT patient_consents_schweigepflicht_chk CHECK (consent_type <> 'schweigepflicht'
  OR (btrim(coalesce(empfaenger, '')) <> '' AND btrim(coalesce(signed_name, '')) <> '' AND signed_rolle IS NOT NULL));
COMMENT ON COLUMN public.patient_consents.empfaenger IS 'Nur schweigepflicht: Einrichtung/Person, der gegenüber entbunden wurde. Unveränderlich.';
COMMENT ON COLUMN public.patient_consents.signed_rolle IS 'Funktion der unterschreibenden Person (signed_name). NULL = Altbestand.';
-- Volltext aus 0189, zwei Vergleiche mehr: neue Spalten wären sonst nachträglich änderbar.
CREATE OR REPLACE FUNCTION public.fn_patient_consents_immutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.consented_at > (now() - interval '10 years') THEN
      RAISE EXCEPTION
        'Einwilligung ist nach §630f Abs. 3 BGB 10 Jahre aufzubewahren (unterschrieben am %).',
        OLD.consented_at::date
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  -- UPDATE: nur Widerrufsfelder duerfen sich aendern.
  IF NEW.id                  IS DISTINCT FROM OLD.id
     OR NEW.owner_id         IS DISTINCT FROM OLD.owner_id
     OR NEW.patient_id       IS DISTINCT FROM OLD.patient_id
     OR NEW.consent_type     IS DISTINCT FROM OLD.consent_type
     OR NEW.text_version     IS DISTINCT FROM OLD.text_version
     OR NEW.text_sha256      IS DISTINCT FROM OLD.text_sha256
     OR NEW.text_snapshot    IS DISTINCT FROM OLD.text_snapshot
     OR NEW.signature_path   IS DISTINCT FROM OLD.signature_path
     OR NEW.signed_name      IS DISTINCT FROM OLD.signed_name
     OR NEW.signed_rolle     IS DISTINCT FROM OLD.signed_rolle
     OR NEW.empfaenger       IS DISTINCT FROM OLD.empfaenger
     OR NEW.consented_at     IS DISTINCT FROM OLD.consented_at
     OR NEW.captured_by_user_id IS DISTINCT FROM OLD.captured_by_user_id
     OR NEW.device_label     IS DISTINCT FROM OLD.device_label
  THEN
    RAISE EXCEPTION
      'Einwilligungsnachweis ist unveraenderlich (Art. 7 Abs. 1 DSGVO). Nur revoked_at/revoke_reason duerfen gesetzt werden.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_patient_consents_immutable() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
