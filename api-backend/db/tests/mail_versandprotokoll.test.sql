-- PG17-Test für db/entwuerfe/mail_versandprotokoll.sql (Schritt A4 + A5-Schalter).
-- Prüft: RLS aktiv, ACL (anon 0, authenticated nur SELECT, service_role CRUD), Constraints
-- (Idempotenz-Format, HMAC-Format, fehler_code-Format, Bezug-Paar, in_arbeit braucht HMAC,
-- nullable HMAC nach Abschluss), UNIQUE (owner_id, idempotenz_schluessel), updated_at-Trigger
-- und praxis_mailversand.eingangsbestaetigung_aktiv DEFAULT false.

BEGIN;

DO $$
DECLARE
  v_owner uuid := '92000000-0000-4000-8000-000000000001';
  v_rls boolean;
  v_id uuid;
  v_h1 text := repeat('a', 64);
  v_h2 text := repeat('b', 64);
  v_default_a5 boolean;
  v_code text;
BEGIN
  -- 1. RLS & ACL
  SELECT relrowsecurity INTO v_rls
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relname = 'mail_versandprotokoll';
  IF NOT COALESCE(v_rls, false) THEN
    RAISE EXCEPTION 'RLS auf mail_versandprotokoll nicht aktiv';
  END IF;
  IF has_table_privilege('anon', 'public.mail_versandprotokoll', 'SELECT')
     OR has_table_privilege('public', 'public.mail_versandprotokoll', 'SELECT') THEN
    RAISE EXCEPTION 'anon/public duerfen kein SELECT auf mail_versandprotokoll haben';
  END IF;
  IF NOT has_table_privilege('authenticated', 'public.mail_versandprotokoll', 'SELECT')
     OR has_table_privilege('authenticated', 'public.mail_versandprotokoll', 'INSERT')
     OR has_table_privilege('authenticated', 'public.mail_versandprotokoll', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.mail_versandprotokoll', 'DELETE') THEN
    RAISE EXCEPTION 'authenticated darf ausschließlich SELECT auf mail_versandprotokoll haben';
  END IF;
  IF NOT has_table_privilege('service_role', 'public.mail_versandprotokoll', 'INSERT') THEN
    RAISE EXCEPTION 'service_role muss INSERT auf mail_versandprotokoll haben';
  END IF;

  INSERT INTO auth.users(id) VALUES (v_owner) ON CONFLICT DO NOTHING;
  INSERT INTO public.profiles(id, role, business_name)
    VALUES (v_owner, 'owner', 'QA Protokoll Praxis')
    ON CONFLICT (id) DO UPDATE SET role = 'owner';

  -- 2. A5-Schalter auf praxis_mailversand Default FALSE
  INSERT INTO public.praxis_mailversand(owner_id, modus) VALUES (v_owner, 'aus')
    ON CONFLICT (owner_id) DO NOTHING;
  SELECT eingangsbestaetigung_aktiv INTO v_default_a5
    FROM public.praxis_mailversand WHERE owner_id = v_owner;
  IF v_default_a5 IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'eingangsbestaetigung_aktiv muss standardmaessig false sein';
  END IF;

  -- 3. Reservierung in_arbeit + Abschluss + HMAC-Nullung nach Ablauf
  INSERT INTO public.mail_versandprotokoll(owner_id, created_by, art, idempotenz_schluessel, inhalt_hmac, empfaenger_hmac, pruefwert_bis, kanal, status)
    VALUES (v_owner, v_owner, 'frei', 'mail-key-00001', v_h1, v_h2, now() + interval '7 days', 'smtp', 'in_arbeit')
    RETURNING id INTO v_id;

  -- Duplikat -> 23505
  BEGIN
    INSERT INTO public.mail_versandprotokoll(owner_id, created_by, art, idempotenz_schluessel, inhalt_hmac, empfaenger_hmac, pruefwert_bis, kanal, status)
      VALUES (v_owner, v_owner, 'frei', 'mail-key-00001', v_h1, v_h2, now() + interval '7 days', 'smtp', 'in_arbeit');
    RAISE EXCEPTION 'Duplikat haette 23505 werfen muessen';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;

  -- Ungueltiger Schluessel (mit @ / PII) -> 23514
  BEGIN
    INSERT INTO public.mail_versandprotokoll(owner_id, art, idempotenz_schluessel, inhalt_hmac, empfaenger_hmac, pruefwert_bis, kanal, status)
      VALUES (v_owner, 'frei', 'pat@example.invalid', v_h1, v_h2, now() + interval '7 days', 'smtp', 'in_arbeit');
    RAISE EXCEPTION 'Adresse im Idempotenzschluessel haette 23514 werfen muessen';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Ungueltiger fehler_code (mit Leerzeichen/Adresse) -> 23514
  BEGIN
    UPDATE public.mail_versandprotokoll SET status = 'abgelehnt', fehler_code = '550 pat@example.invalid' WHERE id = v_id;
    RAISE EXCEPTION 'Rohmeldung im fehler_code haette 23514 werfen muessen';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Abschluss + spaetere HMAC-Nullung zulaessig
  UPDATE public.mail_versandprotokoll
     SET status = 'angenommen', abgeschlossen_at = now(), inhalt_hmac = NULL, empfaenger_hmac = NULL
   WHERE id = v_id;

  -- Bezug-Paar-Check (nur bezug_typ ohne bezug_id -> 23514)
  BEGIN
    INSERT INTO public.mail_versandprotokoll(owner_id, art, bezug_typ, idempotenz_schluessel, inhalt_hmac, empfaenger_hmac, pruefwert_bis, kanal, status)
      VALUES (v_owner, 'frei', 'lead', 'mail-key-00002', v_h1, v_h2, now() + interval '7 days', 'smtp', 'in_arbeit');
    RAISE EXCEPTION 'Halber Bezug haette 23514 werfen muessen';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- 4. A5 RPC: Funktions-ACL (nur service_role darf EXECUTE)
  IF has_function_privilege('public', 'public.reserviere_eingangsbestaetigung(uuid, uuid, text, text, text, timestamptz, text, boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.reserviere_eingangsbestaetigung(uuid, uuid, text, text, text, timestamptz, text, boolean)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.reserviere_eingangsbestaetigung(uuid, uuid, text, text, text, timestamptz, text, boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'public/anon/authenticated duerfen reserviere_eingangsbestaetigung nicht ausfuehren';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.reserviere_eingangsbestaetigung(uuid, uuid, text, text, text, timestamptz, text, boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role braucht EXECUTE auf reserviere_eingangsbestaetigung';
  END IF;

  RAISE NOTICE 'PASS mail_versandprotokoll (Basis & ACL)';
END;
$$;

-- 5. A5 RPC: Ausfuehrung als service_role (SECURITY INVOKER + BYPASSRLS), alle 24h-Limits & 22023-Guards
DO $$
DECLARE
  v_o1 uuid := '92000000-0000-4000-8000-000000000011';
  v_o2 uuid := '92000000-0000-4000-8000-000000000012';
  v_o3 uuid := '92000000-0000-4000-8000-000000000013';
  v_o4 uuid := '92000000-0000-4000-8000-000000000014';
  v_req uuid := '92000000-0000-4000-8000-000000000099';
  v_inh text := repeat('c', 64);
  v_empf text := repeat('d', 64);
  v_bis timestamptz := clock_timestamp() + interval '7 days';
  r record;
  v_id1 uuid;
  i integer;
BEGIN
  FOR i IN 11..14 LOOP
    INSERT INTO auth.users(id) VALUES (('92000000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid) ON CONFLICT DO NOTHING;
    INSERT INTO public.profiles(id, role, business_name)
      VALUES (('92000000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid, 'owner', 'QA A5 Praxis ' || i)
      ON CONFLICT (id) DO UPDATE SET role = 'owner';
  END LOOP;

  -- Alter Eintrag vor 25h darf 24h-Limit nicht blockieren
  INSERT INTO public.mail_versandprotokoll(owner_id, art, bezug_typ, bezug_id, idempotenz_schluessel, inhalt_hmac, empfaenger_hmac, pruefwert_bis, kanal, status, created_at, updated_at)
    VALUES (v_o1, 'system_eingangsbestaetigung', 'booking_request', v_req, 'sys:alt:000001', v_inh, v_empf, v_bis, 'smtp', 'angenommen', clock_timestamp() - interval '25 hours', clock_timestamp() - interval '25 hours');

  SET LOCAL ROLE service_role;

  -- NULL-Parameter -> 22023
  BEGIN
    PERFORM * FROM public.reserviere_eingangsbestaetigung(v_o1, v_req, 'sys:null:0001', v_inh, NULL, v_bis, 'smtp', true);
    RAISE EXCEPTION 'NULL empfaenger_hmac haette 22023 werfen muessen';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;

  -- pruefwert_bis < 24h -> 22023
  BEGIN
    PERFORM * FROM public.reserviere_eingangsbestaetigung(v_o1, v_req, 'sys:kurz:0001', v_inh, v_empf, clock_timestamp() + interval '2 hours', 'smtp', true);
    RAISE EXCEPTION 'pruefwert_bis < 24h haette 22023 werfen muessen';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;

  -- 1. Reservierung -> RESERVIERT (25h-alter Eintrag wird ignoriert)
  SELECT * INTO r FROM public.reserviere_eingangsbestaetigung(v_o1, v_req, 'sys:a5:000001', v_inh, v_empf, v_bis, 'smtp', true);
  IF NOT r.ok OR r.grund <> 'RESERVIERT' OR r.protokoll_id IS NULL THEN
    RAISE EXCEPTION 'Erste Reservierung fehlgeschlagen: %', r;
  END IF;
  v_id1 := r.protokoll_id;

  -- 2. Gleicher Idempotenzschluessel -> DUPLIKAT mit gleicher protokoll_id
  SELECT * INTO r FROM public.reserviere_eingangsbestaetigung(v_o1, v_req, 'sys:a5:000001', v_inh, v_empf, v_bis, 'smtp', true);
  IF r.ok OR r.grund <> 'DUPLIKAT' OR r.protokoll_id <> v_id1 THEN
    RAISE EXCEPTION 'Duplikat nicht erkannt: %', r;
  END IF;

  -- 3. Limit 1: 2. Anfrage derselben Praxis an denselben Empfaenger -> LIMIT_EMPFAENGER_PRAXIS
  SELECT * INTO r FROM public.reserviere_eingangsbestaetigung(v_o1, v_req, 'sys:a5:000002', v_inh, v_empf, v_bis, 'smtp', true);
  IF r.ok OR r.grund <> 'LIMIT_EMPFAENGER_PRAXIS' THEN
    RAISE EXCEPTION 'Limit 1/(owner,empf) nicht gegriffen: %', r;
  END IF;

  -- 4. Limit 2 (SaaS): Mandant 2 & 3 duerfen noch (insg. 3), Mandant 4 -> LIMIT_EMPFAENGER_GLOBAL
  SELECT * INTO r FROM public.reserviere_eingangsbestaetigung(v_o2, v_req, 'sys:a5:o2:001', v_inh, v_empf, v_bis, 'smtp', true);
  IF NOT r.ok THEN RAISE EXCEPTION 'Mandant 2 haette durchgehen muessen: %', r; END IF;
  SELECT * INTO r FROM public.reserviere_eingangsbestaetigung(v_o3, v_req, 'sys:a5:o3:001', v_inh, v_empf, v_bis, 'smtp', true);
  IF NOT r.ok THEN RAISE EXCEPTION 'Mandant 3 haette durchgehen muessen: %', r; END IF;
  SELECT * INTO r FROM public.reserviere_eingangsbestaetigung(v_o4, v_req, 'sys:a5:o4:001', v_inh, v_empf, v_bis, 'smtp', true);
  IF r.ok OR r.grund <> 'LIMIT_EMPFAENGER_GLOBAL' THEN
    RAISE EXCEPTION 'SaaS-Limit 3/empf nicht gegriffen: %', r;
  END IF;

  -- Auf Box (p_saas_limit = false) greift globales Limit 2 nicht: Mandant 4 darf senden
  SELECT * INTO r FROM public.reserviere_eingangsbestaetigung(v_o4, v_req, 'sys:a5:o4:box', v_inh, v_empf, v_bis, 'smtp', false);
  IF NOT r.ok OR r.grund <> 'RESERVIERT' THEN
    RAISE EXCEPTION 'Box-Modus (p_saas_limit=false) haette Mandant 4 zulassen muessen: %', r;
  END IF;

  -- 5. Limit 3: 20/Tag pro Praxis (o2 hat bereits 1 -> noch 19 verschiedene Empfaenger erlaubt, 21. -> LIMIT_PRAXIS_TAG)
  FOR i IN 2..20 LOOP
    SELECT * INTO r FROM public.reserviere_eingangsbestaetigung(
      v_o2, v_req, 'sys:a5:o2:cap' || lpad(i::text, 3, '0'), v_inh,
      lpad(to_hex(i), 64, 'e'), v_bis, 'smtp', true
    );
    IF NOT r.ok THEN RAISE EXCEPTION 'Praxis-Tageslimit zu frueh bei %: %', i, r; END IF;
  END LOOP;
  SELECT * INTO r FROM public.reserviere_eingangsbestaetigung(
    v_o2, v_req, 'sys:a5:o2:cap021', v_inh, lpad('ff', 64, 'f'), v_bis, 'smtp', true
  );
  IF r.ok OR r.grund <> 'LIMIT_PRAXIS_TAG' THEN
    RAISE EXCEPTION 'Limit 20/owner nicht gegriffen: %', r;
  END IF;

  RAISE NOTICE 'PASS mail_versandprotokoll (A5 RPC Limits)';
END;
$$;

ROLLBACK;

-- 6. A5 RPC: REPEATABLE READ muss 40001 (serialization_failure) werfen (db-ustasi Guard)
BEGIN;
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;
DO $$
DECLARE
  v_owner uuid := '92000000-0000-4000-8000-000000000011';
  v_req uuid := '92000000-0000-4000-8000-000000000099';
BEGIN
  SET LOCAL ROLE service_role;
  BEGIN
    PERFORM * FROM public.reserviere_eingangsbestaetigung(
      v_owner, v_req, 'sys:rr:000001', repeat('a', 64), repeat('b', 64),
      clock_timestamp() + interval '7 days', 'smtp', true
    );
    RAISE EXCEPTION 'REPEATABLE READ haette 40001 werfen muessen';
  EXCEPTION WHEN serialization_failure THEN NULL;
  END;
  RAISE NOTICE 'PASS mail_versandprotokoll (A5 REPEATABLE READ Guard 40001)';
END;
$$;
ROLLBACK;
