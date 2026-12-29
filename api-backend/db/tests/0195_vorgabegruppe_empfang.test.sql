-- Nachweis fuer 0195_vorgabegruppe_empfang.sql.
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.k(kurz text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('95000000-0000-4000-8000-00000000000' || kurz)::uuid $$;
CREATE TEMP TABLE erg(fall text PRIMARY KEY, ok boolean NOT NULL);
CREATE FUNCTION pg_temp.fall(p_fall text, p_ist text, p_soll text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO erg VALUES (p_fall, p_ist IS NOT DISTINCT FROM p_soll);
  RAISE NOTICE '%: % — ist %, soll %', CASE WHEN p_ist IS NOT DISTINCT FROM p_soll THEN 'PASS' ELSE 'FAIL' END, p_fall, p_ist, p_soll;
END $$;
CREATE FUNCTION pg_temp.gruppen(kurz text) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(name, ',' ORDER BY name) FROM public.employee_groups WHERE business_id = pg_temp.k(kurz) $$;
CREATE FUNCTION pg_temp.rechte(p_gruppe uuid) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(module, ',' ORDER BY module) FROM public.group_scopes WHERE group_id = p_gruppe AND has_access $$;

INSERT INTO auth.users(id) VALUES (pg_temp.k('a'));
INSERT INTO public.profiles(id, role, is_active) VALUES (pg_temp.k('a'), 'owner', true) ON CONFLICT (id) DO UPDATE SET role = 'owner', is_active = true;
INSERT INTO public.businesses(id, owner_id, business_name) SELECT pg_temp.k(x), pg_temp.k('a'), 'T0195 ' || x FROM unnest(ARRAY['1','2','3']) x;

SELECT pg_temp.fall('01 neue Praxis bekommt Empfang und Mitarbeiter', pg_temp.gruppen('1'), 'Empfang,Mitarbeiter');
SELECT pg_temp.fall('02 Rechte des Empfangs unverändert', pg_temp.rechte(id), 'b2c,calendar,customers,dashboard,hours,services,team')
  FROM public.employee_groups WHERE business_id = pg_temp.k('1') AND name = 'Empfang';

-- Altbestand nachstellen: 1 = Vorgabegruppe heißt noch „Sekreter“, 2 = daneben eigene Gruppe „ empfang“, 3 = selbst angelegte „Sekreter“
UPDATE public.employee_groups SET name = 'Sekreter' WHERE business_id IN (pg_temp.k('1'), pg_temp.k('2')) AND name = 'Empfang';
INSERT INTO public.employee_groups(business_id, name, is_default) VALUES (pg_temp.k('2'), ' empfang', false);
DELETE FROM public.employee_groups WHERE business_id = pg_temp.k('3') AND name = 'Empfang';
INSERT INTO public.employee_groups(business_id, name, is_default) VALUES (pg_temp.k('3'), 'Sekreter', false);
CREATE TEMP TABLE vorher AS SELECT id, pg_temp.rechte(id) AS rechte FROM public.employee_groups WHERE business_id = pg_temp.k('1') AND name = 'Sekreter';

\ir ../migrations/0195_vorgabegruppe_empfang.sql
SELECT pg_temp.fall('03 Altbestand umbenannt', pg_temp.gruppen('1'), 'Empfang,Mitarbeiter');
SELECT pg_temp.fall('04 dieselbe Gruppe, dieselben Rechte', g.name || ':' || (pg_temp.rechte(g.id) = v.rechte)::text, 'Empfang:true')
  FROM vorher v JOIN public.employee_groups g ON g.id = v.id;
SELECT pg_temp.fall('05 eigene Gruppe Empfang: nichts überschrieben', (SELECT count(*)::text FROM public.employee_groups WHERE business_id = pg_temp.k('2') AND name = 'Sekreter'), '1');
SELECT pg_temp.fall('06 selbst angelegte Gruppe bleibt', (SELECT count(*)::text FROM public.employee_groups WHERE business_id = pg_temp.k('3') AND name = 'Sekreter'), '1');
\ir ../migrations/0195_vorgabegruppe_empfang.sql
SELECT pg_temp.fall('07 zweiter Lauf ändert nichts', pg_temp.gruppen('1'), 'Empfang,Mitarbeiter');

DO $$ DECLARE n int; m int; BEGIN
  SELECT count(*) FILTER (WHERE NOT ok), count(*) INTO n, m FROM erg;
  IF n > 0 OR m <> 7 THEN RAISE EXCEPTION '0195: % Fehler bei % Faellen (soll 7)', n, m; END IF;
END $$;
ROLLBACK;
