-- Nachweis für api-backend/db/migrations/0140_anfrage_patient_praxisbindung.sql (Anfrage <-> Interessent derselben Praxis).
-- Aufruf: tools/db-vollkette/vollkette-box.sh (prüft zusätzlich Altzeilen, Parallelität, Restore & PostgREST).
-- Synthetische Testdaten; alles wird per ROLLBACK zurückgerollt.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO auth.users(id) VALUES
  ('10000000-0000-4000-8000-000000000101'), -- Inhaber A
  ('10000000-0000-4000-8000-000000000102'), -- Mitarbeiter A
  ('20000000-0000-4000-8000-000000000101'); -- Inhaber B

INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('10000000-0000-4000-8000-000000000101', 'owner',    NULL, true),
  ('10000000-0000-4000-8000-000000000102', 'employee', '10000000-0000-4000-8000-000000000101', true),
  ('20000000-0000-4000-8000-000000000101', 'owner',    NULL, true)
ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, owner_id = EXCLUDED.owner_id, is_active = EXCLUDED.is_active;

INSERT INTO public.patients(id, owner_id, vorname, nachname, geburtsdatum, telefon) VALUES
  ('a2000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000101', 'Anna', 'PraxisA', '1990-01-01', '030111111'),
  ('a2000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000101', 'Berta', 'FreiA', '1991-02-02', '030222222'),
  ('b2000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000101', 'Clara', 'PraxisB', '1992-03-03', '030333333'),
  ('b2000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000101', 'Dora', 'PraxisB2', '1993-04-04', '030444444');

CREATE FUNCTION pg_temp.als(id uuid) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', id::text, true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.als(uuid) TO authenticated, anon;

-- ── 1. Metadaten: SECURITY DEFINER, leerer search_path, EXECUTE entzogen, genau ein FK ──────
DO $$
DECLARE
  v_fk_count int;
  v_fn text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'public.booking_requests_patient_praxis_pruefen()',
    'public.patients_owner_id_unveraenderlich()'
  ] LOOP
    IF (SELECT NOT prosecdef OR proconfig IS DISTINCT FROM ARRAY['search_path=""']
          FROM pg_proc WHERE oid = v_fn::regprocedure) THEN
      RAISE EXCEPTION 'FAIL: % hat falsche Sicherheitsattribute', v_fn;
    END IF;
    IF has_function_privilege('anon', v_fn, 'EXECUTE')
       OR has_function_privilege('authenticated', v_fn, 'EXECUTE')
       OR has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'FAIL: % hat EXECUTE für App-Rollen', v_fn;
    END IF;
  END LOOP;

  SELECT count(*) INTO v_fk_count
    FROM pg_constraint
   WHERE conrelid = 'public.booking_requests'::regclass
     AND confrelid = 'public.patients'::regclass
     AND contype = 'f';
  IF v_fk_count <> 1 THEN
    RAISE EXCEPTION 'FAIL: erwartet genau 1 FK booking_requests -> patients, war %', v_fk_count;
  END IF;
  RAISE NOTICE 'PASS 1: Metadaten, Rechte und einfacher FK unverändert';
END $$;

-- ── 2. service_role: INSERT, UPDATE, UPSERT, NULL, abweichend, fehlend, owner_id-Schutz ────
SET LOCAL ROLE service_role;
DO $$
DECLARE
  v_req1 uuid := 'c2000000-0000-4000-8000-000000000001';
  v_req2 uuid := 'c2000000-0000-4000-8000-000000000002';
  v_owner_a uuid := '10000000-0000-4000-8000-000000000101';
  v_owner_b uuid := '20000000-0000-4000-8000-000000000101';
  v_pat_a uuid := 'a2000000-0000-4000-8000-000000000001';
  v_pat_a_frei uuid := 'a2000000-0000-4000-8000-000000000002';
  v_pat_b uuid := 'b2000000-0000-4000-8000-000000000001';
  v_pat_fehlt uuid := '99999999-0000-4000-8000-000000000099';
BEGIN
  -- Passende Zuordnung + NULL erlaubt
  INSERT INTO public.booking_requests(id, owner_id, patient_id, payment_type, dsgvo_consent)
  VALUES (v_req1, v_owner_a, v_pat_a, 'gkv', true);
  INSERT INTO public.booking_requests(id, owner_id, patient_id, payment_type, dsgvo_consent)
  VALUES (v_req2, v_owner_a, NULL, 'pkv', true);

  -- INSERT abweichende Praxis -> 42501
  BEGIN
    INSERT INTO public.booking_requests(owner_id, patient_id, payment_type, dsgvo_consent)
    VALUES (v_owner_a, v_pat_b, 'gkv', true);
    RAISE EXCEPTION 'FAIL: service_role INSERT mit anderer Praxis erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'Interessent gehört nicht zu dieser Praxis.' THEN RAISE; END IF;
  END;

  -- INSERT unbekannte patient_id -> 42501
  BEGIN
    INSERT INTO public.booking_requests(owner_id, patient_id, payment_type, dsgvo_consent)
    VALUES (v_owner_a, v_pat_fehlt, 'gkv', true);
    RAISE EXCEPTION 'FAIL: service_role INSERT mit fehlendem Interessent erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'Interessent gehört nicht zu dieser Praxis.' THEN RAISE; END IF;
  END;

  -- UPDATE auf andere Praxis -> 42501
  BEGIN
    UPDATE public.booking_requests SET patient_id = v_pat_b WHERE id = v_req1;
    RAISE EXCEPTION 'FAIL: service_role UPDATE patient_id auf andere Praxis erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'Interessent gehört nicht zu dieser Praxis.' THEN RAISE; END IF;
  END;

  -- UPDATE owner_id auf andere Praxis bei bestehender patient_id -> 42501
  BEGIN
    UPDATE public.booking_requests SET owner_id = v_owner_b WHERE id = v_req1;
    RAISE EXCEPTION 'FAIL: service_role UPDATE owner_id mit unpassendem Interessent erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'Interessent gehört nicht zu dieser Praxis.' THEN RAISE; END IF;
  END;

  -- UPDATE auf NULL und zurück auf eigenen Interessent erlaubt
  UPDATE public.booking_requests SET patient_id = NULL WHERE id = v_req1;
  UPDATE public.booking_requests SET patient_id = v_pat_a WHERE id = v_req1;

  -- UPSERT: Konflikt mit gültigem Interessent erlaubt
  INSERT INTO public.booking_requests(id, owner_id, patient_id, payment_type, dsgvo_consent)
  VALUES (v_req1, v_owner_a, v_pat_a, 'gkv', true)
  ON CONFLICT (id) DO UPDATE SET status = 'pending';

  -- UPSERT: DO UPDATE auf andere Praxis -> 42501
  BEGIN
    INSERT INTO public.booking_requests(id, owner_id, patient_id, payment_type, dsgvo_consent)
    VALUES (v_req1, v_owner_a, v_pat_a, 'gkv', true)
    ON CONFLICT (id) DO UPDATE SET patient_id = v_pat_b;
    RAISE EXCEPTION 'FAIL: service_role UPSERT DO UPDATE auf andere Praxis erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'Interessent gehört nicht zu dieser Praxis.' THEN RAISE; END IF;
  END;

  -- patients: normale Feldänderung & identische owner_id erlaubt
  UPDATE public.patients SET telefon = '030999999' WHERE id = v_pat_a;
  UPDATE public.patients SET owner_id = v_owner_a, telefon = '030888888' WHERE id = v_pat_a;

  -- patients: Änderung von owner_id -> 42501
  BEGIN
    UPDATE public.patients SET owner_id = v_owner_b WHERE id = v_pat_a;
    RAISE EXCEPTION 'FAIL: service_role UPDATE patients.owner_id erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'Die Praxiszuordnung eines Interessenten kann nicht geändert werden.' THEN RAISE; END IF;
  END;

  -- Löschung: unreferenzierter Interessent geht, referenzierter bleibt per FK geschützt
  DELETE FROM public.patients WHERE id = v_pat_a_frei;
  BEGIN
    DELETE FROM public.patients WHERE id = v_pat_a;
    RAISE EXCEPTION 'FAIL: referenzierter Interessent gelöscht';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;

  RAISE NOTICE 'PASS 2: service_role komplett geprüft';
END $$;
RESET ROLE;

-- ── 3. authenticated (Inhaber A und Mitarbeiter A): INSERT, UPDATE, UPSERT, patients ───────
SET LOCAL ROLE authenticated;
SELECT pg_temp.als('10000000-0000-4000-8000-000000000101');
DO $$
DECLARE
  v_req_o uuid := 'c2000000-0000-4000-8000-000000000003';
  v_owner_a uuid := '10000000-0000-4000-8000-000000000101';
  v_owner_b uuid := '20000000-0000-4000-8000-000000000101';
  v_pat_a uuid := 'a2000000-0000-4000-8000-000000000001';
  v_pat_b uuid := 'b2000000-0000-4000-8000-000000000001';
BEGIN
  INSERT INTO public.booking_requests(id, owner_id, patient_id, payment_type, dsgvo_consent)
  VALUES (v_req_o, v_owner_a, v_pat_a, 'gkv', true);

  BEGIN
    INSERT INTO public.booking_requests(owner_id, patient_id, payment_type, dsgvo_consent)
    VALUES (v_owner_a, v_pat_b, 'gkv', true);
    RAISE EXCEPTION 'FAIL: Inhaber INSERT mit anderer Praxis erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'Interessent gehört nicht zu dieser Praxis.' THEN RAISE; END IF;
  END;

  BEGIN
    UPDATE public.booking_requests SET patient_id = v_pat_b WHERE id = v_req_o;
    RAISE EXCEPTION 'FAIL: Inhaber UPDATE mit anderer Praxis erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'Interessent gehört nicht zu dieser Praxis.' THEN RAISE; END IF;
  END;

  BEGIN
    INSERT INTO public.booking_requests(id, owner_id, patient_id, payment_type, dsgvo_consent)
    VALUES (v_req_o, v_owner_a, v_pat_a, 'gkv', true)
    ON CONFLICT (id) DO UPDATE SET patient_id = v_pat_b;
    RAISE EXCEPTION 'FAIL: Inhaber UPSERT mit anderer Praxis erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'Interessent gehört nicht zu dieser Praxis.' THEN RAISE; END IF;
  END;

  UPDATE public.patients SET telefon = '030777777' WHERE id = v_pat_a;
  BEGIN
    UPDATE public.patients SET owner_id = v_owner_b WHERE id = v_pat_a;
    RAISE EXCEPTION 'FAIL: Inhaber UPDATE patients.owner_id erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'Die Praxiszuordnung eines Interessenten kann nicht geändert werden.' THEN RAISE; END IF;
  END;

  RAISE NOTICE 'PASS 3: authenticated (Inhaber) komplett geprüft';
END $$;

SELECT pg_temp.als('10000000-0000-4000-8000-000000000102');
DO $$
DECLARE
  v_req_e uuid := 'c2000000-0000-4000-8000-000000000004';
  v_owner_a uuid := '10000000-0000-4000-8000-000000000101';
  v_owner_b uuid := '20000000-0000-4000-8000-000000000101';
  v_pat_a uuid := 'a2000000-0000-4000-8000-000000000001';
  v_pat_b uuid := 'b2000000-0000-4000-8000-000000000001';
BEGIN
  INSERT INTO public.booking_requests(id, owner_id, patient_id, payment_type, dsgvo_consent)
  VALUES (v_req_e, v_owner_a, v_pat_a, 'gkv', true);

  BEGIN
    INSERT INTO public.booking_requests(owner_id, patient_id, payment_type, dsgvo_consent)
    VALUES (v_owner_a, v_pat_b, 'gkv', true);
    RAISE EXCEPTION 'FAIL: Mitarbeiter INSERT mit anderer Praxis erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'Interessent gehört nicht zu dieser Praxis.' THEN RAISE; END IF;
  END;

  BEGIN
    UPDATE public.booking_requests SET patient_id = v_pat_b WHERE id = v_req_e;
    RAISE EXCEPTION 'FAIL: Mitarbeiter UPDATE mit anderer Praxis erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'Interessent gehört nicht zu dieser Praxis.' THEN RAISE; END IF;
  END;

  UPDATE public.patients SET telefon = '030666666' WHERE id = v_pat_a;
  BEGIN
    UPDATE public.patients SET owner_id = v_owner_b WHERE id = v_pat_a;
    RAISE EXCEPTION 'FAIL: Mitarbeiter UPDATE patients.owner_id erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'Die Praxiszuordnung eines Interessenten kann nicht geändert werden.' THEN RAISE; END IF;
  END;

  RAISE NOTICE 'PASS 4: authenticated (Mitarbeiter) komplett geprüft';
END $$;
RESET ROLE;

-- ── 4. anon: darf keine abweichende Anfrage anlegen ────────────────────────────────────────
SET LOCAL ROLE anon;
DO $$
BEGIN
  BEGIN
    INSERT INTO public.booking_requests(owner_id, patient_id, payment_type, dsgvo_consent)
    VALUES ('10000000-0000-4000-8000-000000000101', 'b2000000-0000-4000-8000-000000000001', 'gkv', true);
    RAISE EXCEPTION 'FAIL: anon INSERT erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'PASS 5: anon blockiert';
END $$;
RESET ROLE;

-- ── 5. postgres (Superuser): patients.owner_id bleibt ebenfalls unveränderlich ─────────────
DO $$
BEGIN
  BEGIN
    UPDATE public.patients SET owner_id = '20000000-0000-4000-8000-000000000101'
     WHERE id = 'a2000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL: postgres UPDATE patients.owner_id erlaubt';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'Die Praxiszuordnung eines Interessenten kann nicht geändert werden.' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'PASS 6: patients.owner_id auch für postgres unveränderlich';
END $$;

ROLLBACK;
