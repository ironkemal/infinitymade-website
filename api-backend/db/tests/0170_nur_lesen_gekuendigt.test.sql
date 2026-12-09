-- Nachweis fuer 0169_abrechnung_client_schreibrechte.sql und 0170_nur_lesen_gekuendigt.sql.
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
--
-- Praxis A: aktiv, nimmt Termine an; Mitarbeiter A1.
-- Praxis K: gekuendigt (canceled), nimmt Termine an; Mitarbeiter K1.
\set ON_ERROR_STOP on
BEGIN;

-- SaaS-Marker (0154): ohne ihn ist die Sperre aus (Box), siehe Abschnitt 8.
INSERT INTO public.praxura_betrieb(betrieb) VALUES ('saas') ON CONFLICT DO NOTHING;

INSERT INTO auth.users(id) VALUES
  ('59200000-0000-4000-8000-00000000000a'), ('59200000-0000-4000-8000-0000000000a1'),
  ('59200000-0000-4000-8000-00000000000c'), ('59200000-0000-4000-8000-0000000000c1');
INSERT INTO public.profiles(id, role, owner_id, is_active, accepts_bookings, plan_status) VALUES
  ('59200000-0000-4000-8000-00000000000a', 'owner', NULL, true, true, 'active'),
  ('59200000-0000-4000-8000-00000000000c', 'owner', NULL, false, true, 'canceled')
ON CONFLICT (id) DO UPDATE SET role = 'owner', owner_id = NULL, is_active = EXCLUDED.is_active,
  accepts_bookings = EXCLUDED.accepts_bookings, plan_status = EXCLUDED.plan_status;
INSERT INTO public.profiles(id, role, owner_id, is_active, plan_status) VALUES
  ('59200000-0000-4000-8000-0000000000a1', 'employee', '59200000-0000-4000-8000-00000000000a', true, 'active'),
  ('59200000-0000-4000-8000-0000000000c1', 'employee', '59200000-0000-4000-8000-00000000000c', true, 'active')
ON CONFLICT (id) DO UPDATE SET role = 'employee', owner_id = EXCLUDED.owner_id, is_active = true, plan_status = 'active';

INSERT INTO public.leads(id, owner_id, title) VALUES
  ('59300000-0000-4000-8000-00000000000a', '59200000-0000-4000-8000-00000000000a', 'Synthetisch A'),
  ('59300000-0000-4000-8000-00000000000c', '59200000-0000-4000-8000-00000000000c', 'Synthetisch K');
INSERT INTO public.services(id, owner_id, user_id, title) VALUES
  ('59400000-0000-4000-8000-00000000000a', '59200000-0000-4000-8000-00000000000a', '59200000-0000-4000-8000-00000000000a', 'Leistung A'),
  ('59400000-0000-4000-8000-00000000000c', '59200000-0000-4000-8000-00000000000c', '59200000-0000-4000-8000-00000000000c', 'Leistung K');
-- kostentraeger_ik hat einen Fremdschluessel: erste vorhandene IK aus dem Seed nehmen.
INSERT INTO public.abrechnung(id, owner_id, kostentraeger_ik, status)
SELECT v.id::uuid, '59200000-0000-4000-8000-00000000000a', (SELECT ik FROM public.kostentraeger ORDER BY ik LIMIT 1), v.status
FROM (VALUES ('59500000-0000-4000-8000-00000000000a', 'erstellt'), ('59500000-0000-4000-8000-0000000000a2', 'gesendet')) v(id, status);

CREATE FUNCTION pg_temp.als(id uuid) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', COALESCE(id::text, ''), true) $$;
GRANT EXECUTE ON FUNCTION pg_temp.als(uuid) TO authenticated, anon, service_role;
CREATE TEMP TABLE erg(fall text PRIMARY KEY, ist text);
GRANT ALL ON erg TO authenticated, anon, service_role;

-- Fuehrt eine Anweisung aus und liefert 'ok' oder den Fehlertext/SQLSTATE.
CREATE FUNCTION pg_temp.versuch(sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  EXECUTE sql;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN 'ok:' || n;
EXCEPTION WHEN OTHERS THEN
  RETURN CASE WHEN SQLERRM = 'PRAXIS_NUR_LESEN' THEN 'nur_lesen' ELSE SQLSTATE END;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.versuch(text) TO authenticated, anon, service_role;

-- 1. Struktur
DO $$
DECLARE fehlend text;
BEGIN
  SELECT string_agg(t, ',') INTO fehlend FROM unnest(ARRAY['leads','services','bookings','prescriptions','abrechnung']) t
  WHERE NOT EXISTS (SELECT 1 FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid
                    WHERE c.relname = t AND g.tgname = 'nur_lesen_sperre' AND NOT g.tgisinternal);
  IF fehlend IS NOT NULL THEN RAISE EXCEPTION 'FAIL: Trigger fehlt auf %', fehlend; END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid
             WHERE c.relname IN ('profiles','user_preferences','email_logs') AND g.tgname = 'nur_lesen_sperre') THEN
    RAISE EXCEPTION 'FAIL: Ausnahmetabelle hat Trigger'; END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('abrechnung','abrechnung_zeile','belegliste')
             AND cmd IN ('INSERT','DELETE','ALL')) THEN
    RAISE EXCEPTION 'FAIL: Abrechnungstabellen haben noch INSERT/DELETE/ALL-Policies'; END IF;
  IF has_table_privilege('authenticated', 'public.abrechnung_zeile', 'INSERT')
     OR has_table_privilege('authenticated', 'public.belegliste', 'INSERT')
     OR has_table_privilege('authenticated', 'public.abrechnung', 'INSERT')
     OR has_table_privilege('authenticated', 'public.abrechnung', 'DELETE')
     OR has_table_privilege('authenticated', 'public.belegliste', 'TRUNCATE')
     OR has_table_privilege('anon', 'public.abrechnung', 'SELECT')
     OR has_table_privilege('anon', 'public.belegliste', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL: Schreib-/anon-Rechte auf Abrechnungstabellen'; END IF;
  IF NOT has_table_privilege('authenticated', 'public.abrechnung', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.abrechnung', 'status', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.abrechnung', 'kostentraeger_ik', 'UPDATE') THEN
    RAISE EXCEPTION 'FAIL: abrechnung Lese-/Statusrechte falsch'; END IF;
  IF has_function_privilege('anon', 'public.mandant_schreibbar()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.mandant_schreibbar()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.nur_lesen_sperre()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: Funktionsrechte falsch'; END IF;
  IF to_regclass('storage.objects') IS NOT NULL AND (SELECT count(*) FROM pg_policies
       WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'nur_lesen_gekuendigt_%'
         AND permissive = 'RESTRICTIVE') <> 3 THEN
    RAISE EXCEPTION 'FAIL: storage.objects RESTRICTIVE-Policies fehlen'; END IF;
  RAISE NOTICE 'PASS: Struktur und Rechte';
END $$;

-- 2. Gekuendigte Praxis K: Inhaber:in
SELECT pg_temp.als('59200000-0000-4000-8000-00000000000c');
SET LOCAL ROLE authenticated;
INSERT INTO erg VALUES ('k_lesen_leads', (SELECT count(*)::text FROM public.leads WHERE id::text LIKE '59300000-%'));
INSERT INTO erg VALUES ('k_insert_lead', pg_temp.versuch($q$INSERT INTO public.leads(owner_id, title) VALUES ('59200000-0000-4000-8000-00000000000c', 'neu')$q$));
INSERT INTO erg VALUES ('k_update_service', pg_temp.versuch($q$UPDATE public.services SET title = 'x' WHERE id = '59400000-0000-4000-8000-00000000000c'$q$));
INSERT INTO erg VALUES ('k_delete_lead', pg_temp.versuch($q$DELETE FROM public.leads WHERE id = '59300000-0000-4000-8000-00000000000c'$q$));
INSERT INTO erg VALUES ('k_profil', pg_temp.versuch($q$UPDATE public.profiles SET deletion_consent_at = now() WHERE id = '59200000-0000-4000-8000-00000000000c'$q$));
RESET ROLE;

-- 3. Gekuendigte Praxis K: Mitarbeiter
SELECT pg_temp.als('59200000-0000-4000-8000-0000000000c1');
SET LOCAL ROLE authenticated;
INSERT INTO erg VALUES ('k1_insert_lead', pg_temp.versuch($q$INSERT INTO public.leads(owner_id, title) VALUES ('59200000-0000-4000-8000-00000000000c', 'neu')$q$));
RESET ROLE;

-- 4. Aktive Praxis A
SELECT pg_temp.als('59200000-0000-4000-8000-00000000000a');
SET LOCAL ROLE authenticated;
INSERT INTO erg VALUES ('a_insert_lead', pg_temp.versuch($q$INSERT INTO public.leads(owner_id, title) VALUES ('59200000-0000-4000-8000-00000000000a', 'neu')$q$));
INSERT INTO erg VALUES ('a_update_service', pg_temp.versuch($q$UPDATE public.services SET title = 'y' WHERE id = '59400000-0000-4000-8000-00000000000a'$q$));
-- 0169: Abrechnungstabellen
INSERT INTO erg VALUES ('a_abr_heruntergeladen', pg_temp.versuch($q$UPDATE public.abrechnung SET status = 'heruntergeladen' WHERE id = '59500000-0000-4000-8000-00000000000a' AND status = 'erstellt'$q$));
INSERT INTO erg VALUES ('a_abr_zurueck', pg_temp.versuch($q$UPDATE public.abrechnung SET status = 'heruntergeladen' WHERE id = '59500000-0000-4000-8000-0000000000a2'$q$));
INSERT INTO erg VALUES ('a_abr_anderer_status', pg_temp.versuch($q$UPDATE public.abrechnung SET status = 'paid' WHERE id = '59500000-0000-4000-8000-00000000000a'$q$));
INSERT INTO erg VALUES ('a_abr_ik', pg_temp.versuch($q$UPDATE public.abrechnung SET kostentraeger_ik = '109999999' WHERE id = '59500000-0000-4000-8000-00000000000a'$q$));
INSERT INTO erg VALUES ('a_abr_insert', pg_temp.versuch($q$INSERT INTO public.abrechnung(owner_id, kostentraeger_ik) SELECT '59200000-0000-4000-8000-00000000000a', ik FROM public.kostentraeger LIMIT 1$q$));
INSERT INTO erg VALUES ('a_abr_delete', pg_temp.versuch($q$DELETE FROM public.abrechnung WHERE id = '59500000-0000-4000-8000-0000000000a2'$q$));
INSERT INTO erg VALUES ('a_zeile_insert', pg_temp.versuch($q$INSERT INTO public.abrechnung_zeile(abrechnung_id, owner_id) VALUES ('59500000-0000-4000-8000-00000000000a', '59200000-0000-4000-8000-00000000000a')$q$));
INSERT INTO erg VALUES ('a_beleg_insert', pg_temp.versuch($q$INSERT INTO public.belegliste(owner_id) VALUES ('59200000-0000-4000-8000-00000000000a')$q$));
INSERT INTO erg VALUES ('a_abr_lesen', (SELECT count(*)::text FROM public.abrechnung WHERE id::text LIKE '59500000-%'));
RESET ROLE;

-- 5. Oeffentlich buchbar
INSERT INTO erg VALUES ('buchbar_a', public.services_oeffentlich_buchbar('59200000-0000-4000-8000-0000000000a1')::text);
INSERT INTO erg VALUES ('buchbar_k', public.services_oeffentlich_buchbar('59200000-0000-4000-8000-00000000000c')::text);
SELECT pg_temp.als(NULL);
SET LOCAL ROLE anon;
INSERT INTO erg VALUES ('anon_services', (SELECT COALESCE(string_agg(right(id::text, 1), ',' ORDER BY id), '') FROM public.services WHERE id::text LIKE '59400000-%'));
RESET ROLE;

-- 6. service_role (Backend) bleibt unberuehrt
SELECT pg_temp.als('59200000-0000-4000-8000-00000000000c');
SET LOCAL ROLE service_role;
INSERT INTO erg VALUES ('service_role_k', pg_temp.versuch($q$UPDATE public.leads SET title = 'z' WHERE id = '59300000-0000-4000-8000-00000000000c'$q$));
RESET ROLE;

-- 7. Box (kein SaaS-Marker): keine Sperre, gekuendigte Praxis bleibt buchbar
DELETE FROM public.praxura_betrieb;
SELECT pg_temp.als('59200000-0000-4000-8000-00000000000c');
SET LOCAL ROLE authenticated;
INSERT INTO erg VALUES ('box_k_insert_lead', pg_temp.versuch($q$INSERT INTO public.leads(owner_id, title) VALUES ('59200000-0000-4000-8000-00000000000c', 'box')$q$));
RESET ROLE;
INSERT INTO erg VALUES ('box_buchbar_k', public.services_oeffentlich_buchbar('59200000-0000-4000-8000-00000000000c')::text);

-- 8. Erwartungen
DO $$
DECLARE
  r record; fehler int := 0;
  soll jsonb := jsonb_build_object(
    'k_lesen_leads', '1',
    'k_insert_lead', 'nur_lesen',
    'k_update_service', 'nur_lesen',
    'k_delete_lead', 'nur_lesen',
    'k_profil', 'ok:1',
    'k1_insert_lead', 'nur_lesen',
    'a_insert_lead', 'ok:1',
    'a_update_service', 'ok:1',
    'a_abr_heruntergeladen', 'ok:1',
    'a_abr_zurueck', 'ok:0',
    'a_abr_anderer_status', 'ok:0',
    'a_abr_ik', '42501',
    'a_abr_insert', '42501',
    'a_abr_delete', '42501',
    'a_zeile_insert', '42501',
    'a_beleg_insert', '42501',
    'a_abr_lesen', '2',
    'buchbar_a', 'true',
    'buchbar_k', 'false',
    'anon_services', 'a',
    'service_role_k', 'ok:1',
    'box_k_insert_lead', 'ok:1',
    'box_buchbar_k', 'true');
BEGIN
  FOR r IN SELECT key, value #>> '{}' AS soll, e.ist FROM jsonb_each(soll) LEFT JOIN erg e ON e.fall = key ORDER BY key LOOP
    IF r.ist IS DISTINCT FROM r.soll THEN
      RAISE WARNING 'FAIL: % ist=% soll=%', r.key, r.ist, r.soll; fehler := fehler + 1;
    ELSE
      RAISE NOTICE 'PASS: % = %', r.key, r.ist;
    END IF;
  END LOOP;
  IF fehler > 0 THEN RAISE EXCEPTION 'FAIL: % Abweichungen', fehler; END IF;
END $$;

ROLLBACK;
