-- ENTWURF (unnummeriert, NICHT in der Migrationskette): ausfall_melden_haertung.sql
-- Erst nach Live-GO von Melih: auf SaaS anwenden, dann als nächste freie Nummer nach
-- api-backend/db/migrations/ übernehmen (Kopfzeile „-- SaaS: angewandt TT.MM.JJJJ“, O-129),
-- erwartete-zaehler.json bis_version nachziehen (zählerneutral), Test in vollkette-pg17.sh aufnehmen,
-- db/SCHEMA-RLS.sql aus dem Live-Dump erneuern. Backend kann vorher ausgeliefert werden: es erkennt
-- den alten 0143-Rumpf an der Probe als „ausgeschaltet“.
-- Test: bash tools/db-vollkette/ausfall-melden-entwurf.sh
--
-- Warum: Abgleich 16.12.2026 (wissensbank/sitzungen/2026-12-16_worktree-abgleich-pt409-mail-ausfall.md).
-- Live läuft 0143 (Konsey 29.11.2026, ausgeschaltet). Die damals lokal geprüfte Nacharbeit war nie in die
-- Kette gekommen. Dieser Entwurf übernimmt gezielt deren DB-Teil; 0143 bleibt unverändert (SHA-256).
-- Beratung: db-ustasi 16.12.2026 (Plan geprüft, Einwände eingearbeitet).
--
-- Was (nur CREATE OR REPLACE von public.ausfall_melden_speichern — gleiche Signatur, SECURITY DEFINER,
-- search_path leer, gleiche REVOKEs; keine Tabelle/Policy/Trigger/Index → zählerneutral):
--   1. Alle Parameter NULL → { bereit: true } ohne jede Tabellenabfrage. Das Backend fragt so, ob die
--      Funktion freigeschaltet ist (ohne EXECUTE: permission denied → „aus“; 0143 würde hier werfen).
--   2. Mandanten-Lock direkt nach dem Ermitteln des Mandanten (Melder-Zeile) — vor Tages-, Ziel-, Rechte-,
--      Sperr- und Limitprüfung (0143 nahm ihn erst nach der Tagesprüfung).
--   3. Uhrzeit aus clock_timestamp() statt now() (Tagesgrenze, 24-h-Fenster, gemeldet_am, Protokoll).
--   4. Speicherung wie die Oberfläche: start_date = end_date = Zieltag 00:00 UTC. 0143 schrieb Berliner
--      00:00/23:59:59; module/abwesenheit.js (trifftTag, UTC) hätte dann den Vortag als abwesend gezeigt.
--      Alle Leser mit Berliner Kalendertag (abwesendAm, team_abwesenheiten, Unique-Index) bleiben richtig.
--   5. Neu: AUSFALL_SCHON_ABWESEND, wenn ein Eintrag den Tag (Berliner Datum, einschließlich) schon abdeckt —
--      erst NACH der Rechteprüfung, damit Melder ohne Recht nichts über Abwesenheiten erfahren.
--   6. Wiederholungssperre: SPERRE_AUFGEHOBEN zählt nur, wenn der Inhaber selbst sie protokolliert hat.
--
-- Bleibt gesperrt (Konsey §5, legal-de): EXECUTE für niemanden außer dem Eigentümer, bis die
-- RLS-Schließung (Entwurf db/entwuerfe/0133_time_offs_rls_schliessen.sql) mit GRANT kommt.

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
  v_seit              timestamptz;
  v_start_ts          timestamptz;
  v_time_off_id       uuid;
BEGIN
  -- Freischaltungs-Probe ohne Wirkung (liest keine Tabelle).
  IF p_melder_id IS NULL AND p_ziel_id IS NULL AND p_tag IS NULL AND p_heute IS NULL AND p_naechster_tag IS NULL THEN
    RETURN jsonb_build_object('bereit', true);
  END IF;

  IF p_melder_id IS NULL OR p_ziel_id IS NULL OR p_tag IS NULL OR p_heute IS NULL THEN
    RAISE EXCEPTION 'AUSFALL_UNGUELTIGE_EINGABE' USING ERRCODE = '22023';
  END IF;

  -- Keine Selbstmeldung in V1 (Konsey §1)
  IF p_melder_id = p_ziel_id THEN
    RAISE EXCEPTION 'AUSFALL_SELBSTMELDUNG' USING ERRCODE = 'P0001';
  END IF;

  -- Melder laden: daraus ergibt sich der Mandant, dann SOFORT der Mandanten-Lock (Konsey §4).
  SELECT id, role, owner_id, is_active
    INTO v_melder
    FROM public.profiles
   WHERE id = p_melder_id;

  IF NOT FOUND OR v_melder.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'AUSFALL_MELDER_INAKTIV' USING ERRCODE = '42501';
  END IF;

  v_owner_id := COALESCE(v_melder.owner_id, v_melder.id);
  PERFORM pg_advisory_xact_lock(hashtext('ausfall_melden:' || v_owner_id::text));

  -- Server-Tagesgrenzen in Europe/Berlin erneut prüfen (Konsey §4) — Uhr NACH dem Lock lesen.
  v_server_heute := (clock_timestamp() AT TIME ZONE 'Europe/Berlin')::date;
  IF p_heute <> v_server_heute THEN
    RAISE EXCEPTION 'AUSFALL_TAG_UNGUELTIG' USING ERRCODE = 'P0001';
  END IF;

  IF p_naechster_tag IS NOT NULL AND (p_naechster_tag <= v_server_heute OR p_naechster_tag > (v_server_heute + 14)) THEN
    RAISE EXCEPTION 'AUSFALL_TAG_UNGUELTIG' USING ERRCODE = 'P0001';
  END IF;

  IF p_tag <> v_server_heute AND (p_naechster_tag IS NULL OR p_tag <> p_naechster_tag) THEN
    RAISE EXCEPTION 'AUSFALL_TAG_UNGUELTIG' USING ERRCODE = 'P0001';
  END IF;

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

  -- Recht an ALLEN Standorten der Zielperson (nur Einzelfreigabe in employee_scope_overrides,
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

  -- Wiederholungssperre aus Protokoll (gilt auch nach Löschen; aufheben darf NUR der Inhaber — Konsey §4)
  SELECT l.action
    INTO v_letzte_aktion
    FROM public.data_access_log l
   WHERE l.owner_id = v_owner_id
     AND l.resource = 'ausfall_melden'
     AND (l.action = 'INSERT' OR (l.action = 'SPERRE_AUFGEHOBEN' AND l.user_id = v_owner_id))
     AND l.metadata ->> 'betroffener_id' = p_ziel_id::text
     AND l.metadata ->> 'zieltag' = p_tag::text
   ORDER BY l.occurred_at DESC, l.id DESC
   LIMIT 1;

  IF v_letzte_aktion = 'INSERT' THEN
    RAISE EXCEPTION 'AUSFALL_WIEDERHOLUNG_GESPERRT' USING ERRCODE = '23505';
  END IF;

  -- Schon abwesend (Urlaub, krank, frei, …): Berliner Kalendertag, Zeitraum einschließlich.
  IF EXISTS (
    SELECT 1
      FROM public.time_offs t
     WHERE t.employee_id = p_ziel_id
       AND t.owner_id = v_owner_id
       AND (t.start_date AT TIME ZONE 'Europe/Berlin')::date <= p_tag
       AND (t.end_date AT TIME ZONE 'Europe/Berlin')::date >= p_tag
  ) THEN
    RAISE EXCEPTION 'AUSFALL_SCHON_ABWESEND' USING ERRCODE = 'P0001';
  END IF;

  -- Limits je Melder (5 / 24 h) und je Mandant (15 / 24 h) aus Protokoll (Konsey §4)
  v_seit := clock_timestamp() - interval '24 hours';

  SELECT count(*)::integer
    INTO v_melder_24h
    FROM public.data_access_log l
   WHERE l.owner_id = v_owner_id
     AND l.resource = 'ausfall_melden'
     AND l.action = 'INSERT'
     AND l.user_id = p_melder_id
     AND l.occurred_at >= v_seit;

  IF v_melder_24h >= 5 THEN
    RAISE EXCEPTION 'AUSFALL_LIMIT_MELDER' USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*)::integer
    INTO v_mandant_24h
    FROM public.data_access_log l
   WHERE l.owner_id = v_owner_id
     AND l.resource = 'ausfall_melden'
     AND l.action = 'INSERT'
     AND l.occurred_at >= v_seit;

  IF v_mandant_24h >= 15 THEN
    RAISE EXCEPTION 'AUSFALL_LIMIT_MANDANT' USING ERRCODE = 'P0001';
  END IF;

  -- Ganzer Tag wie in der Oberfläche: Zieltag 00:00 UTC als Beginn UND Ende (inklusive Kalendertage).
  v_start_ts := (p_tag::timestamp AT TIME ZONE 'UTC');
  v_erster_standort := CASE WHEN array_length(v_ziel_standorte, 1) = 1 THEN v_ziel_standorte[1] ELSE NULL END;

  INSERT INTO public.time_offs (
    employee_id, owner_id, business_id, start_date, end_date,
    type, reason, note, gemeldet_von, gemeldet_am
  )
  VALUES (
    p_ziel_id, v_owner_id, v_erster_standort, v_start_ts, v_start_ts,
    'abwesend', NULL, NULL, p_melder_id, clock_timestamp()
  )
  RETURNING id INTO v_time_off_id;

  -- Atomares Protokoll in derselben Transaktion (kein EXCEPTION-Schlucken! Konsey §4 & §8).
  -- Kein Grund, kein Typ, kein Name, kein Freitext, keine IP, kein User-Agent.
  INSERT INTO public.data_access_log (
    occurred_at, user_id, owner_id, business_id, method, path, resource, resource_id, action, metadata
  )
  VALUES (
    clock_timestamp(),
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
  $$Konsey 29.11.2026 / Härtung 16.12.2026: Atomare Ausfallmeldung (type=abwesend, Zieltag 00:00 UTC, ohne Grund, Protokoll in data_access_log). Alle Parameter NULL = Freischaltungs-Probe. EXECUTE bleibt bis zur RLS-Migration auch für service_role gesperrt.$$;

-- Technische Sperre unverändert (Konsey §5, legal-de Veto): KEIN EXECUTE bis RLS-Schließung.
REVOKE ALL ON FUNCTION public.ausfall_melden_speichern(uuid, uuid, date, date, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ausfall_melden_speichern(uuid, uuid, date, date, date) FROM anon;
REVOKE ALL ON FUNCTION public.ausfall_melden_speichern(uuid, uuid, date, date, date) FROM authenticated;
REVOKE ALL ON FUNCTION public.ausfall_melden_speichern(uuid, uuid, date, date, date) FROM service_role;
