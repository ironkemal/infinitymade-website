-- PG17-Test für db/entwuerfe/physio_publikation_40001_entkopplung.sql (Physio-Migration 2).
-- Prüft: pg_proc-Integrität (genau 1 Signatur je Funktion, SECURITY DEFINER, search_path='',
-- 0x ERRCODE '40001' und exakt 17x ERRCODE 'PT409'), ACL-Profil (5 interne ohne service_role,
-- 4 RPCs nur service_role), unveränderte Trigger, 42501-Scope-Erhalt und PT409 auf Trigger-Konflikt.

BEGIN;

DO $$
DECLARE
  v_intern text[] := ARRAY[
    'physio_v1_catalog_shared',
    'physio_v1_catalog_guard',
    'physio_v1_tenant_guard',
    'physio_v1_input_hash',
    'physio_v1_owner'
  ];
  v_rpcs text[] := ARRAY[
    'abrechnung_idempotency_reserve',
    'physio_artefakt_readback',
    'abrechnung_physio_finalize',
    'abrechnung_physio_abort'
  ];
  v_all text[] := v_intern || v_rpcs;
  v_fn text;
  v_cnt integer;
  v_secdef boolean;
  v_cfg text[];
  v_src text;
  v_total_pt409 integer := 0;
  v_total_40001 integer := 0;
  v_sig text;
  v_intern_sigs text[] := ARRAY[
    'public.physio_v1_catalog_shared()',
    'public.physio_v1_catalog_guard()',
    'public.physio_v1_tenant_guard()',
    'public.physio_v1_input_hash(uuid, jsonb)',
    'public.physio_v1_owner(uuid)'
  ];
  v_rpc_sigs text[] := ARRAY[
    'public.abrechnung_idempotency_reserve(uuid, text, jsonb, text)',
    'public.physio_artefakt_readback(uuid, uuid, bigint, text, bigint, text)',
    'public.abrechnung_physio_finalize(uuid, uuid, text, text, text, bigint, text, jsonb, jsonb)',
    'public.abrechnung_physio_abort(uuid, uuid, text, bigint, text)'
  ];
  v_owner uuid := '93000000-0000-4000-8000-000000000001';
  v_code text;
  v_msg text;
BEGIN
  -- 1. pg_proc-Integrität aller 9 Funktionen (keine Overloads, SECURITY DEFINER, search_path='', 0x 40001, 17x PT409)
  FOREACH v_fn IN ARRAY v_all LOOP
    SELECT count(*) INTO v_cnt
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = v_fn;
    IF v_cnt <> 1 THEN
      RAISE EXCEPTION 'Erwartet genau 1 Signatur fuer %, gefunden %', v_fn, v_cnt;
    END IF;

    SELECT p.prosecdef, p.proconfig, p.prosrc
      INTO v_secdef, v_cfg, v_src
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = v_fn;
    IF NOT v_secdef THEN
      RAISE EXCEPTION '% ist nicht SECURITY DEFINER', v_fn;
    END IF;
    IF v_cfg IS NULL OR NOT ('search_path=' = ANY(v_cfg) OR 'search_path=""' = ANY(v_cfg)) THEN
      RAISE EXCEPTION '% hat keinen festen leeren search_path: %', v_fn, v_cfg;
    END IF;

    v_total_40001 := v_total_40001 + COALESCE((SELECT count(*) FROM regexp_matches(v_src, '40001', 'g')), 0);
    v_total_pt409 := v_total_pt409 + COALESCE((SELECT count(*) FROM regexp_matches(v_src, 'PT409', 'g')), 0);
  END LOOP;

  IF v_total_40001 <> 0 THEN
    RAISE EXCEPTION 'Restliche 40001-Referenzen in den 9 Funktionen: %', v_total_40001;
  END IF;
  IF v_total_pt409 <> 17 THEN
    RAISE EXCEPTION 'Erwartet exakt 17x PT409 in den 9 Funktionen, gefunden %', v_total_pt409;
  END IF;

  -- 2. ACL-Prüfung: 5 interne Funktionen gesperrt für alle 4 Rollen
  FOREACH v_sig IN ARRAY v_intern_sigs LOOP
    IF has_function_privilege('public', v_sig, 'EXECUTE')
       OR has_function_privilege('anon', v_sig, 'EXECUTE')
       OR has_function_privilege('authenticated', v_sig, 'EXECUTE')
       OR has_function_privilege('service_role', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'Interne Funktion % darf kein EXECUTE-Recht fuer Rollen haben', v_sig;
    END IF;
  END LOOP;

  -- 3. ACL-Prüfung: 4 RPCs ausschließlich für service_role
  FOREACH v_sig IN ARRAY v_rpc_sigs LOOP
    IF has_function_privilege('public', v_sig, 'EXECUTE')
       OR has_function_privilege('anon', v_sig, 'EXECUTE')
       OR has_function_privilege('authenticated', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'RPC % darf kein EXECUTE fuer public/anon/authenticated haben', v_sig;
    END IF;
    IF NOT has_function_privilege('service_role', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'RPC % braucht EXECUTE fuer service_role', v_sig;
    END IF;
  END LOOP;

  -- 4. Alle 0113-Quell- und Katalog-Trigger bleiben aktiv (tgenabled = 'O')
  SELECT count(*) INTO v_cnt
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND t.tgname IN ('physio_v1_source_statement', 'physio_v1_source', 'physio_v1_no_truncate', 'physio_v1_catalog')
     AND t.tgenabled = 'O';
  IF v_cnt < 46 THEN
    RAISE EXCEPTION 'Erwartet mindestens 46 aktive physio_v1-Trigger, gefunden %', v_cnt;
  END IF;

  -- 5. Funktionsprobe: 42501-Scope-Fehler bleibt 42501 (keine Herabstufung auf PT409)
  BEGIN
    PERFORM public.abrechnung_physio_abort(
      v_owner, gen_random_uuid(), 'synthetic-key-00000001', 1, 'TEST'
    );
    RAISE EXCEPTION 'Unbekannter Owner haette 42501 werfen muessen';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_code = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    IF v_code <> '42501' OR v_msg <> 'PHYSIO_OWNER_UNAVAILABLE' THEN
      RAISE EXCEPTION 'Erwartet 42501/PHYSIO_OWNER_UNAVAILABLE, erhalten %/%', v_code, v_msg;
    END IF;
  END;

  -- 6. Funktionsprobe: gemischte Tenant->Katalog-Transaktion wirft PT409 (statt 40001)
  INSERT INTO auth.users(id) VALUES (v_owner) ON CONFLICT DO NOTHING;
  INSERT INTO public.profiles(id, role, business_name)
    VALUES (v_owner, 'owner', 'QA PT409 Praxis')
    ON CONFLICT (id) DO UPDATE SET role = 'owner';
  INSERT INTO public.leads(owner_id, title) VALUES (v_owner, 'QA Patient PT409');
  BEGIN
    UPDATE public.kostentraeger SET name = name WHERE false;
    RAISE EXCEPTION 'Gemischte Tenant+Katalog-Transaktion haette PT409 werfen muessen';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_code = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    IF v_code <> 'PT409' OR v_msg <> 'PHYSIO_MIXED_TENANT_CATALOG' THEN
      RAISE EXCEPTION 'Erwartet PT409/PHYSIO_MIXED_TENANT_CATALOG, erhalten %/%', v_code, v_msg;
    END IF;
  END;

  RAISE NOTICE 'PASS physio_publikation_40001_entkopplung (9 Funktionen, 17x PT409, 0x 40001, ACL & Scope OK)';
END;
$$;

ROLLBACK;
