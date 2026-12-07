-- 0163_mail_versandprotokoll.sql
-- SaaS: angewandt 07.12.2026 (Management-API, Melih-GO; Schritte A4+A5, O-270)
-- ENTWURF (A4 + A5, noch unnummeriert — erst nach Live-Migration-GO nummerieren
-- und nach api-backend/db/migrations/ übernehmen; dann alle Zähler in erwartete-zaehler.json
-- auf frischer PG17-Box-Kette physisch messen [+1 Tabelle, +1 RLS-Policy, +1 Funktion, +1 Trigger, +6 Indizes]
-- sowie db/SCHEMA*.sql, db/REGISTER.md, api-backend/dsgvo/klassifikation.js und loeschen.js im selben Commit aktualisieren).
-- Beratung: db-ustasi + fonksiyon-ustasi + onprem (O-244/A4, O-265/A5) + guvenlik (S-60, S-76), 06./07.12.2026.
--
-- Zweck:
-- 1. Versandprotokoll für alle ausgehenden Mails (SaaS & Box) ohne Klartext-Adresse/Betreff/Text:
--    speichert nur Art, Bezug, mandantenbezogenen Idempotenzschlüssel, HMAC-SHA256-Prüfwerte
--    (nullable für Fristenbereinigung bei pruefwert_bis), Kanal, Status und Fehlercode.
-- 2. Opt-in-Schalter `eingangsbestaetigung_aktiv` (Default FALSE) für Schritt A5 auf
--    `praxis_mailversand` (service_role-only, kein S-39-Risiko auf profiles).
-- 3. Atomare 24h-Cap-Reservierungs-RPC `public.reserviere_eingangsbestaetigung` (Schritt A5,
--    guvenlik S-76 A5-4, db-ustasi 07.12.2026): prüft 1/(owner,empf), 3/empf (SaaS) und 20/owner
--    unter deterministischen 2-Arg-Advisory-Locks + READ COMMITTED-Guard und reserviert atomar.

CREATE TABLE IF NOT EXISTS public.mail_versandprotokoll (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  art text NOT NULL CHECK (art IN (
    'frei',
    'anfrage_bestaetigt',
    'anfrage_abgelehnt',
    'anfrage_angebot',
    'anfrage_nachricht',
    'system_praxis_hinweis',
    'system_patient_bestaetigung',
    'system_eingangsbestaetigung'
  )),
  bezug_typ text CHECK (bezug_typ IS NULL OR bezug_typ IN ('booking_request', 'booking', 'lead', 'invoice', 'therapiebericht')),
  bezug_id uuid,
  idempotenz_schluessel text NOT NULL CHECK (idempotenz_schluessel ~ '^[A-Za-z0-9:._-]{8,128}$'),
  inhalt_hmac text CHECK (inhalt_hmac IS NULL OR inhalt_hmac ~ '^[0-9a-f]{64}$'),
  empfaenger_hmac text CHECK (empfaenger_hmac IS NULL OR empfaenger_hmac ~ '^[0-9a-f]{64}$'),
  pruefwert_bis timestamptz NOT NULL,
  kanal text NOT NULL CHECK (kanal IN ('smtp', 'gmail')),
  status text NOT NULL CHECK (status IN ('in_arbeit', 'angenommen', 'abgelehnt', 'unklar')),
  fehler_code text CHECK (fehler_code IS NULL OR fehler_code ~ '^[A-Za-z0-9_]{1,64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  abgeschlossen_at timestamptz,
  CONSTRAINT mail_versandprotokoll_bezug_paar CHECK ((bezug_typ IS NULL) = (bezug_id IS NULL)),
  CONSTRAINT mail_versandprotokoll_in_arbeit_hmac CHECK (status <> 'in_arbeit' OR (inhalt_hmac IS NOT NULL AND empfaenger_hmac IS NOT NULL)),
  CONSTRAINT mail_versandprotokoll_owner_idempotenz_key UNIQUE (owner_id, idempotenz_schluessel)
);

CREATE INDEX IF NOT EXISTS idx_mail_versandprotokoll_owner_created
  ON public.mail_versandprotokoll (owner_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mail_versandprotokoll_a5_empfaenger_tag
  ON public.mail_versandprotokoll (art, empfaenger_hmac, created_at DESC)
  WHERE empfaenger_hmac IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_mail_versandprotokoll_a5_owner_tag
  ON public.mail_versandprotokoll (owner_id, art, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mail_versandprotokoll_pruefwert_bis
  ON public.mail_versandprotokoll (pruefwert_bis)
  WHERE inhalt_hmac IS NOT NULL OR empfaenger_hmac IS NOT NULL;

DROP TRIGGER IF EXISTS trg_mail_versandprotokoll_updated_at ON public.mail_versandprotokoll;
CREATE TRIGGER trg_mail_versandprotokoll_updated_at
  BEFORE UPDATE ON public.mail_versandprotokoll
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.mail_versandprotokoll ENABLE ROW LEVEL SECURITY;

-- Wegen pg_default_acl in public zuerst alle Rechte entziehen, danach gezielt freigeben.
REVOKE ALL ON TABLE public.mail_versandprotokoll FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.mail_versandprotokoll TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.mail_versandprotokoll TO service_role;

DROP POLICY IF EXISTS mail_versandprotokoll_owner_select ON public.mail_versandprotokoll;
CREATE POLICY mail_versandprotokoll_owner_select
  ON public.mail_versandprotokoll
  FOR SELECT
  TO authenticated
  USING (owner_id = (SELECT auth.uid()));

-- A5-Schalter auf praxis_mailversand (service_role-only, Default AUS bis legal-de + Melih freigeben).
ALTER TABLE public.praxis_mailversand
  ADD COLUMN IF NOT EXISTS eingangsbestaetigung_aktiv boolean NOT NULL DEFAULT false;

-- A5: Atomare 24h-Cap-Prüfung & Reservierung für Eingangsbestätigungen (guvenlik S-76 A5-4, db-ustasi 07.12.2026).
-- 2-Arg-Advisory-Locks (827501 = Empfänger, 827502 = Owner) sind disjunkt vom 1-Arg-Raum und deadlockfrei (L1 < L2).
CREATE OR REPLACE FUNCTION public.reserviere_eingangsbestaetigung(
  p_owner_id uuid,
  p_bezug_id uuid,
  p_idempotenz_schluessel text,
  p_inhalt_hmac text,
  p_empfaenger_hmac text,
  p_pruefwert_bis timestamptz,
  p_kanal text,
  p_saas_limit boolean DEFAULT true
)
RETURNS TABLE (
  ok boolean,
  grund text,
  protokoll_id uuid
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_jetzt timestamptz;
  v_seit timestamptz;
  v_vorhanden uuid;
  v_neu_id uuid;
  v_cnt integer;
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'reserviere_eingangsbestaetigung braucht READ COMMITTED' USING ERRCODE = '40001';
  END IF;

  IF p_owner_id IS NULL
     OR p_bezug_id IS NULL
     OR p_idempotenz_schluessel IS NULL
     OR p_inhalt_hmac IS NULL
     OR p_empfaenger_hmac IS NULL
     OR p_pruefwert_bis IS NULL
     OR p_kanal IS NULL
     OR p_saas_limit IS NULL
  THEN
    RAISE EXCEPTION 'Pflichtparameter fuer reserviere_eingangsbestaetigung fehlt' USING ERRCODE = '22023';
  END IF;

  IF p_pruefwert_bis < pg_catalog.clock_timestamp() + interval '24 hours' THEN
    RAISE EXCEPTION 'p_pruefwert_bis muss mindestens 24 Stunden in der Zukunft liegen' USING ERRCODE = '22023';
  END IF;

  -- Deterministische 2-Arg-Sperrfolge (827501 vor 827502 -> strukturell deadlockfrei).
  PERFORM pg_catalog.pg_advisory_xact_lock(
    827501,
    pg_catalog.hashtext(
      CASE WHEN p_saas_limit THEN p_empfaenger_hmac
           ELSE p_owner_id::text || ':' || p_empfaenger_hmac
      END
    )
  );
  PERFORM pg_catalog.pg_advisory_xact_lock(
    827502,
    pg_catalog.hashtext(p_owner_id::text)
  );

  -- Zeitstempel erst NACH den Locks ziehen (vermeidet TX-Start-Drift bei Lock-Wartezeit).
  v_jetzt := pg_catalog.clock_timestamp();
  v_seit := v_jetzt - interval '24 hours';

  -- Idempotenz auf (owner_id, idempotenz_schluessel)
  SELECT m.id
    INTO v_vorhanden
    FROM public.mail_versandprotokoll AS m
   WHERE m.owner_id = p_owner_id
     AND m.idempotenz_schluessel = p_idempotenz_schluessel
   LIMIT 1;
  IF v_vorhanden IS NOT NULL THEN
    RETURN QUERY SELECT false, 'DUPLIKAT'::text, v_vorhanden;
    RETURN;
  END IF;

  -- Limit 1: max. 1 Eingangsbestätigung / 24h pro (Praxis, Empfänger-HMAC) über alle Stati
  IF EXISTS (
    SELECT 1
      FROM public.mail_versandprotokoll AS m
     WHERE m.art = 'system_eingangsbestaetigung'
       AND m.owner_id = p_owner_id
       AND m.empfaenger_hmac = p_empfaenger_hmac
       AND m.empfaenger_hmac IS NOT NULL
       AND m.created_at >= v_seit
  ) THEN
    RETURN QUERY SELECT false, 'LIMIT_EMPFAENGER_PRAXIS'::text, NULL::uuid;
    RETURN;
  END IF;

  -- Limit 2 (nur SaaS): max. 3 Eingangsbestätigungen / 24h pro Empfänger-HMAC mandantenübergreifend
  IF p_saas_limit THEN
    SELECT count(*)::integer
      INTO v_cnt
      FROM public.mail_versandprotokoll AS m
     WHERE m.art = 'system_eingangsbestaetigung'
       AND m.empfaenger_hmac = p_empfaenger_hmac
       AND m.empfaenger_hmac IS NOT NULL
       AND m.created_at >= v_seit;
    IF v_cnt >= 3 THEN
      RETURN QUERY SELECT false, 'LIMIT_EMPFAENGER_GLOBAL'::text, NULL::uuid;
      RETURN;
    END IF;
  END IF;

  -- Limit 3: max. 20 Eingangsbestätigungen / 24h pro Praxis
  SELECT count(*)::integer
    INTO v_cnt
    FROM public.mail_versandprotokoll AS m
   WHERE m.owner_id = p_owner_id
     AND m.art = 'system_eingangsbestaetigung'
     AND m.created_at >= v_seit;
  IF v_cnt >= 20 THEN
    RETURN QUERY SELECT false, 'LIMIT_PRAXIS_TAG'::text, NULL::uuid;
    RETURN;
  END IF;

  INSERT INTO public.mail_versandprotokoll (
    owner_id,
    created_by,
    art,
    bezug_typ,
    bezug_id,
    idempotenz_schluessel,
    inhalt_hmac,
    empfaenger_hmac,
    pruefwert_bis,
    kanal,
    status,
    created_at,
    updated_at
  ) VALUES (
    p_owner_id,
    NULL,
    'system_eingangsbestaetigung',
    'booking_request',
    p_bezug_id,
    p_idempotenz_schluessel,
    p_inhalt_hmac,
    p_empfaenger_hmac,
    p_pruefwert_bis,
    p_kanal,
    'in_arbeit',
    v_jetzt,
    v_jetzt
  )
  RETURNING id INTO v_neu_id;

  RETURN QUERY SELECT true, 'RESERVIERT'::text, v_neu_id;
END;
$$;

REVOKE ALL ON FUNCTION public.reserviere_eingangsbestaetigung(uuid, uuid, text, text, text, timestamptz, text, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserviere_eingangsbestaetigung(uuid, uuid, text, text, text, timestamptz, text, boolean)
  TO service_role;
