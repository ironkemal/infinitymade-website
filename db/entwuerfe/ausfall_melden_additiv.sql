-- ENTWURF: ausfall_melden_additiv.sql (Konsey 29.11.2026: konsey/tutanak/2026-11-29-ausfall-melden.md)
--
-- Beim Übernehmen in api-backend/db/migrations/ die nächste freie Nummer wählen (derzeit nach 0138 → 0139)
-- und gemäß O-129 erst nach Live-GO auf SaaS anwenden + `-- SaaS: angewandt TT.MM.JJJJ` ergänzen.
--
-- WAS DIESE ADDITIVE MIGRATION LIEFERT (AUSGESCHALTET AUSGELIEFERT!):
--   1. Erweitert time_offs_type_check additiv um 'abwesend' (bestehende Typen bleiben unverändert).
--   2. Ergänzt time_offs um gemeldet_von (FK profiles ON DELETE SET NULL) und gemeldet_am (timestamptz).
--      (approved_by / approved_at existieren bereits auf public.time_offs und werden wiederverwendet.)
--   3. Partieller UNIQUE-Index nur für Ausfallmeldungen (employee_id + Berliner Kalendertag).
--   4. Atomare DB-Funktion public.ausfall_melden_speichern(p_melder_id, p_ziel_id, p_tag, p_heute, p_naechster_tag):
--      - Advisory-Lock je Mandant vor allen Prüfungen
--      - Prüft Akteur, Ziel, Mandant, Aktiv-/Austrittsstatus, keine Selbstmeldung, Inhaber kein Ziel
--      - Prüft Standortzuordnung der Zielperson (ohne Standort abgelehnt) und ausdrückliche
--        Einzelfreigabe 'ausfall_melden' (employee_scope_overrides, KEINE Gruppenfreigabe) an
--        ALLEN Standorten der Zielperson
--      - Prüft Tagesgrenzen in Europe/Berlin erneut (p_heute = aktueller Berliner Tag, p_tag ∈ {p_heute, p_naechster_tag})
--      - Prüft Wiederholungssperre aus data_access_log (wirkt auch nach Löschen, nur Inhaber darf aufheben)
--      - Prüft 24h-Limits je Melder (5) und Mandant (15) aus data_access_log
--      - Schreibt time_offs (type='abwesend', reason=NULL, note=NULL) + data_access_log (Minimalfelder,
--        kein Grund, kein Typ, kein Name, kein Freitext, keine IP, kein User-Agent) in EINER Transaktion
--   5. TECHNISCHE SPERRE (Konsey §5, legal-de Veto):
--      REVOKE ALL einschließlich service_role! Erst die spätere RLS-Schließungs-Migration
--      (Entwurf 0133_time_offs_rls_schliessen.sql) erteilt GRANT EXECUTE TO service_role zusammen
--      mit den geschlossenen time_offs-Policies.

BEGIN;

-- ── 1. CHECK-Constraint additiv um 'abwesend' erweitern ──────────────────────────────────────
ALTER TABLE public.time_offs
  DROP CONSTRAINT IF EXISTS time_offs_type_check;

ALTER TABLE public.time_offs
  ADD CONSTRAINT time_offs_type_check
  CHECK (type = ANY (ARRAY['urlaub'::text, 'krank'::text, 'frei'::text, 'elternzeit'::text, 'abwesend'::text]));

-- ── 2. Spalten für Meldungs-Herkunft (Prüfhinweis bis approved_at / Leerung nach 12 Mon.) ────
ALTER TABLE public.time_offs
  ADD COLUMN IF NOT EXISTS gemeldet_von uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS gemeldet_am timestamptz;

COMMENT ON COLUMN public.time_offs.gemeldet_von IS
  'Konsey 29.11.2026: Mitarbeiter-ID des Melders bei kurzfristiger Ausfallmeldung. Wird bei Inhaber-Prüfung (approved_at), spätestens nach 12 Monaten geleert.';

COMMENT ON COLUMN public.time_offs.gemeldet_am IS
  'Konsey 29.11.2026: Zeitpunkt einer kurzfristigen Ausfallmeldung (type=abwesend).';

-- ── 3. Partieller UNIQUE-Index nur für Ausfallmeldungen (Berliner Kalendertag) ───────────────
CREATE UNIQUE INDEX IF NOT EXISTS idx_time_offs_ausfall_meldung_tag
  ON public.time_offs (employee_id, ((start_date AT TIME ZONE 'Europe/Berlin')::date))
  WHERE gemeldet_am IS NOT NULL AND type = 'abwesend';

-- ── 4. Atomare DB-Funktion für kurzfristige Ausfallmeldungen ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.ausfall_melden_speichern(
  p_melder_id uuid,
  p_ziel_id uuid,
  p_tag date,
  p_heute date,
  p_naechster_tag date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_server_heute      date;
  v_melder            record;
  v_ziel              record;
  v_owner_id          uuid;
  v_ziel_standorte    uuid[];
  v_standort_id       uuid;
  v_erster_standort   uuid;
  v_hat_recht         boolean;
  v_letzte_aktion     text;
  v_melder_24h        integer;
  v_mandant_24h       integer;
  v_start_ts          timestamptz;
  v_ende_ts           timestamptz;
  v_time_off_id       uuid;
BEGIN
  IF p_melder_id IS NULL OR p_ziel_id IS NULL OR p_tag IS NULL OR p_heute IS NULL THEN
    RAISE EXCEPTION 'AUSFALL_UNGUELTIGE_EINGABE' USING ERRCODE = '22023';
  END IF;

  -- Keine Selbstmeldung in V1 (Konsey §1)
  IF p_melder_id = p_ziel_id THEN
    RAISE EXCEPTION 'AUSFALL_SELBSTMELDUNG' USING ERRCODE = 'P0001';
  END IF;

  -- Server-Tagesgrenzen in Europe/Berlin erneut prüfen (Konsey §4)
  v_server_heute := (now() AT TIME ZONE 'Europe/Berlin')::date;
  IF p_heute <> v_server_heute THEN
    RAISE EXCEPTION 'AUSFALL_TAG_UNGUELTIG' USING ERRCODE = 'P0001';
  END IF;

  IF p_naechster_tag IS NOT NULL AND (p_naechster_tag <= v_server_heute OR p_naechster_tag > (v_server_heute + 14)) THEN
    RAISE EXCEPTION 'AUSFALL_TAG_UNGUELTIG' USING ERRCODE = 'P0001';
  END IF;

  IF p_tag <> v_server_heute AND (p_naechster_tag IS NULL OR p_tag <> p_naechster_tag) THEN
    RAISE EXCEPTION 'AUSFALL_TAG_UNGUELTIG' USING ERRCODE = 'P0001';
  END IF;

  -- Melder prüfen (existiert, aktiv, nicht ausgetreten)
  SELECT id, role, owner_id, is_active
    INTO v_melder
    FROM public.profiles
   WHERE id = p_melder_id;

  IF NOT FOUND OR v_melder.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'AUSFALL_MELDER_INAKTIV' USING ERRCODE = '42501';
  END IF;

  v_owner_id := COALESCE(v_melder.owner_id, v_melder.id);

  -- Mandanten-Lock VOR allen weiteren Prüfungen (Konsey §4: Race-Schutz für Limits & Sperre)
  PERFORM pg_advisory_xact_lock(hashtext('ausfall_melden:' || v_owner_id::text));

  IF EXISTS (
    SELECT 1
      FROM public.mitarbeiter_anstellung ma
     WHERE ma.employee_id = p_melder_id
       AND ma.owner_id = v_owner_id
       AND ma.austritt_am IS NOT NULL
       AND ma.austritt_am < v_server_heute
  ) THEN
    RAISE EXCEPTION 'AUSFALL_MELDER_AUSGETRETEN' USING ERRCODE = '42501';
  END IF;

  -- Zielperson prüfen (selber Mandant, aktiv, nicht ausgetreten, Inhaber ist kein Ziel in V1)
  SELECT id, role, owner_id, is_active
    INTO v_ziel
    FROM public.profiles
   WHERE id = p_ziel_id;

  IF NOT FOUND OR v_ziel.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'AUSFALL_ZIEL_INAKTIV' USING ERRCODE = 'P0001';
  END IF;

  IF COALESCE(v_ziel.owner_id, v_ziel.id) <> v_owner_id THEN
    RAISE EXCEPTION 'AUSFALL_FREMDE_PRAXIS' USING ERRCODE = '42501';
  END IF;

  IF v_ziel.role = 'owner' OR v_ziel.id = v_owner_id THEN
    RAISE EXCEPTION 'AUSFALL_INHABER_KEIN_ZIEL' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.mitarbeiter_anstellung ma
     WHERE ma.employee_id = p_ziel_id
       AND ma.owner_id = v_owner_id
       AND ma.austritt_am IS NOT NULL
       AND ma.austritt_am < v_server_heute
  ) THEN
    RAISE EXCEPTION 'AUSFALL_ZIEL_AUSGETRETEN' USING ERRCODE = 'P0001';
  END IF;

  -- Alle zugeordneten Standorte der Zielperson im eigenen Mandanten laden (Konsey §1)
  SELECT array_agg(DISTINCT eba.business_id ORDER BY eba.business_id)
    INTO v_ziel_standorte
    FROM public.employee_business_assignments eba
    JOIN public.businesses b ON b.id = eba.business_id AND b.owner_id = v_owner_id
   WHERE eba.employee_id = p_ziel_id;

  IF v_ziel_standorte IS NULL OR array_length(v_ziel_standorte, 1) IS NULL THEN
    RAISE EXCEPTION 'AUSFALL_OHNE_STANDORT' USING ERRCODE = 'P0001';
  END IF;

  -- Recht an ALLEN Standorten der Zielperson prüfen (nur Einzelfreigabe in employee_scope_overrides,
  -- KEINE Gruppenfreigabe über group_scopes; Inhaber hat Vollrecht).
  IF v_melder.id <> v_owner_id THEN
    FOREACH v_standort_id IN ARRAY v_ziel_standorte LOOP
      SELECT EXISTS (
        SELECT 1
          FROM public.employee_scope_overrides eso
         WHERE eso.employee_id = p_melder_id
           AND eso.business_id = v_standort_id
           AND eso.module = 'ausfall_melden'
           AND eso.has_access IS TRUE
      ) INTO v_hat_recht;

      IF NOT v_hat_recht THEN
        RAISE EXCEPTION 'AUSFALL_RECHT_FEHLT' USING ERRCODE = '42501';
      END IF;
    END LOOP;
  END IF;

  -- Wiederholungssperre aus Protokoll (gilt auch nach Löschen, nur Inhaber hebt sie auf — Konsey §4)
  SELECT l.action
    INTO v_letzte_aktion
    FROM public.data_access_log l
   WHERE l.owner_id = v_owner_id
     AND l.resource = 'ausfall_melden'
     AND l.action IN ('INSERT', 'SPERRE_AUFGEHOBEN')
     AND l.metadata ->> 'betroffener_id' = p_ziel_id::text
     AND l.metadata ->> 'zieltag' = p_tag::text
   ORDER BY l.occurred_at DESC, l.id DESC
   LIMIT 1;

  IF v_letzte_aktion = 'INSERT' THEN
    RAISE EXCEPTION 'AUSFALL_WIEDERHOLUNG_GESPERRT' USING ERRCODE = '23505';
  END IF;

  -- Limits je Melder (5 / 24 h) und je Mandant (15 / 24 h) aus Protokoll (Konsey §4)
  SELECT count(*)::integer
    INTO v_melder_24h
    FROM public.data_access_log l
   WHERE l.owner_id = v_owner_id
     AND l.resource = 'ausfall_melden'
     AND l.action = 'INSERT'
     AND l.user_id = p_melder_id
     AND l.occurred_at >= now() - interval '24 hours';

  IF v_melder_24h >= 5 THEN
    RAISE EXCEPTION 'AUSFALL_LIMIT_MELDER' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*)::integer
    INTO v_mandant_24h
    FROM public.data_access_log l
   WHERE l.owner_id = v_owner_id
     AND l.resource = 'ausfall_melden'
     AND l.action = 'INSERT'
     AND l.occurred_at >= now() - interval '24 hours';

  IF v_mandant_24h >= 15 THEN
    RAISE EXCEPTION 'AUSFALL_LIMIT_MANDANT' USING ERRCODE = 'P0001';
  END IF;

  -- Ganzer Tag in Europe/Berlin, type='abwesend', reason & note leer (Konsey §3)
  v_start_ts := ((p_tag::text || ' 00:00:00')::timestamp AT TIME ZONE 'Europe/Berlin');
  v_ende_ts  := ((p_tag::text || ' 23:59:59')::timestamp AT TIME ZONE 'Europe/Berlin');
  v_erster_standort := CASE WHEN array_length(v_ziel_standorte, 1) = 1 THEN v_ziel_standorte[1] ELSE NULL END;

  INSERT INTO public.time_offs (
    employee_id, owner_id, business_id, start_date, end_date,
    type, reason, note, gemeldet_von, gemeldet_am
  )
  VALUES (
    p_ziel_id, v_owner_id, v_erster_standort, v_start_ts, v_ende_ts,
    'abwesend', NULL, NULL, p_melder_id, now()
  )
  RETURNING id INTO v_time_off_id;

  -- Atomares Protokoll in derselben Transaktion (kein EXCEPTION-Schlucken! Konsey §4 & §8).
  -- Kein Grund, kein Typ, kein Name, kein Freitext, keine IP, kein User-Agent.
  INSERT INTO public.data_access_log (
    user_id, owner_id, business_id, method, path, resource, resource_id, action, metadata
  )
  VALUES (
    p_melder_id,
    v_owner_id,
    v_erster_standort,
    'DB',
    'db://ausfall_melden',
    'ausfall_melden',
    v_time_off_id::text,
    'INSERT',
    jsonb_build_object(
      'betroffener_id', p_ziel_id::text,
      'zieltag', p_tag::text,
      'standort_ids', to_jsonb(v_ziel_standorte)
    )
  );

  RETURN jsonb_build_object(
    'id', v_time_off_id,
    'employee_id', p_ziel_id,
    'zieltag', p_tag::text,
    'standort_ids', to_jsonb(v_ziel_standorte)
  );
END;
$$;

COMMENT ON FUNCTION public.ausfall_melden_speichern(uuid, uuid, date, date, date) IS
  $$Konsey 29.11.2026: Atomare Ausfallmeldung (type=abwesend, ohne Grund, Protokoll in data_access_log). EXECUTE bleibt bis zur RLS-Migration auch für service_role gesperrt.$$;

-- ── 5. Technische Sperre (Konsey §5, legal-de Veto): KEIN EXECUTE bis RLS-Schließung ─────────
REVOKE ALL ON FUNCTION public.ausfall_melden_speichern(uuid, uuid, date, date, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ausfall_melden_speichern(uuid, uuid, date, date, date) FROM anon;
REVOKE ALL ON FUNCTION public.ausfall_melden_speichern(uuid, uuid, date, date, date) FROM authenticated;
REVOKE ALL ON FUNCTION public.ausfall_melden_speichern(uuid, uuid, date, date, date) FROM service_role;

COMMIT;
