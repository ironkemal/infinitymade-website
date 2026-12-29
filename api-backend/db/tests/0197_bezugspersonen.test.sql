-- Nachweis fuer 0197_bezugspersonen.sql.
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.k(kurz text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('97000000-0000-4000-8000-00000000000' || kurz)::uuid $$;
CREATE TEMP TABLE erg(fall text PRIMARY KEY, ok boolean NOT NULL);
GRANT ALL ON erg TO authenticated, anon;
CREATE FUNCTION pg_temp.fall(p_fall text, p_ist text, p_soll text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO erg VALUES (p_fall, p_ist IS NOT DISTINCT FROM p_soll);
  RAISE NOTICE '%: % — ist %, soll %', CASE WHEN p_ist IS NOT DISTINCT FROM p_soll THEN 'PASS' ELSE 'FAIL' END, p_fall, p_ist, p_soll;
END $$;
-- 'ok <Zeilen>', der Name des CHECK oder der SQLSTATE
CREATE FUNCTION pg_temp.versuch(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE c text; s text; n integer;
BEGIN
  EXECUTE p_sql; GET DIAGNOSTICS n = ROW_COUNT; RETURN 'ok ' || n;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS c = CONSTRAINT_NAME, s = RETURNED_SQLSTATE; RETURN coalesce(nullif(c, ''), s);
END $$;
CREATE FUNCTION pg_temp.person(p_owner text, p_lead text, p_name text, p_rolle text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.versuch(format('INSERT INTO public.patient_bezugspersonen(owner_id, lead_id, name, rolle) VALUES (%L, %L, %L, %L)', pg_temp.k(p_owner), pg_temp.k(p_lead), p_name, p_rolle)) $$;
CREATE FUNCTION pg_temp.als(p_wer text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.k(p_wer), 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', pg_temp.k(p_wer)::text, true);
END $$;

INSERT INTO auth.users(id) VALUES (pg_temp.k('a')), (pg_temp.k('b'));
INSERT INTO public.profiles(id, role, is_active) VALUES (pg_temp.k('a'), 'owner', true), (pg_temp.k('b'), 'owner', true)
  ON CONFLICT (id) DO UPDATE SET role = 'owner', is_active = true;
INSERT INTO public.leads(id, owner_id, title) VALUES (pg_temp.k('1'), pg_temp.k('a'), 'T0197 A'), (pg_temp.k('2'), pg_temp.k('b'), 'T0197 B');

-- Praxis A: eigene Patienten ja, fremde nein
SELECT pg_temp.als('a');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('01 eigene Person anlegen', pg_temp.person('a', '1', 'Erika Beispiel', 'mutter'), 'ok 1');
SELECT pg_temp.fall('02 fremder Patient abgelehnt', pg_temp.person('a', '2', 'X', 'mutter'), '42501');
SELECT pg_temp.fall('03 fremde Praxis als Eigentuemer abgelehnt', pg_temp.person('b', '2', 'X', 'mutter'), '42501');
SELECT pg_temp.fall('04 leerer Name abgelehnt', pg_temp.person('a', '1', '  ', 'mutter'), 'patient_bezugspersonen_name_check');
SELECT pg_temp.fall('05 unbekannte Rolle abgelehnt', pg_temp.person('a', '1', 'X', 'nachbar'), 'patient_bezugspersonen_rolle_check');
SELECT pg_temp.fall('06 Vorgabe: Vertretung ungeklaert, nicht abholberechtigt',
  (SELECT vertretungsberechtigt || '/' || abholberechtigt FROM public.patient_bezugspersonen), 'ungeklaert/false');
SELECT pg_temp.fall('07 zu lange Telefonnummer abgelehnt', pg_temp.versuch(format('UPDATE public.patient_bezugspersonen SET telefon = %L', repeat('1', 41))), 'patient_bezugspersonen_kontakt_check');
SELECT pg_temp.fall('08 Umhaengen an fremden Patienten abgelehnt', pg_temp.versuch(format('UPDATE public.patient_bezugspersonen SET lead_id = %L', pg_temp.k('2'))), '42501');

-- Praxis B sieht und aendert nichts davon
SELECT pg_temp.als('b');
SELECT pg_temp.fall('09 fremde Praxis liest nichts', (SELECT count(*)::text FROM public.patient_bezugspersonen), '0');
SELECT pg_temp.fall('10 fremde Praxis loescht nichts', pg_temp.versuch('DELETE FROM public.patient_bezugspersonen'), 'ok 0');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT pg_temp.fall('11 ohne Anmeldung kein Zugriff', pg_temp.versuch('SELECT 1 FROM public.patient_bezugspersonen'), '42501');
RESET ROLE;

-- Einwilligung: Schweigepflicht nur vollstaendig, danach unveraenderlich
CREATE FUNCTION pg_temp.einw(p_art text, p_empf text, p_name text, p_rolle text) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.versuch(format('INSERT INTO public.patient_consents(owner_id, patient_id, consent_type, text_version, text_sha256, text_snapshot, signature_path, signed_name, signed_rolle, empfaenger) VALUES (%L,%L,%L,''v1'',%L,''Text'',%L,%L,%L,%L)',
    pg_temp.k('a'), pg_temp.k('1'), p_art, repeat('a', 64), pg_temp.k('a') || '/t.png', p_name, p_rolle, p_empf)) $$;
SELECT pg_temp.fall('12 bisherige Einwilligung ohne neue Felder', pg_temp.einw('datenschutz', NULL, NULL, NULL), 'ok 1');
SELECT pg_temp.fall('13 Schweigepflicht ohne Empfaenger abgelehnt', pg_temp.einw('schweigepflicht', NULL, 'Erika Beispiel', 'gesetzliche_vertretung'), 'patient_consents_schweigepflicht_chk');
SELECT pg_temp.fall('14 Schweigepflicht ohne Funktion abgelehnt', pg_temp.einw('schweigepflicht', 'Kita', 'Erika Beispiel', NULL), 'patient_consents_schweigepflicht_chk');
SELECT pg_temp.fall('15 Schweigepflicht vollstaendig', pg_temp.einw('schweigepflicht', 'Kita', 'Erika Beispiel', 'gesetzliche_vertretung'), 'ok 1');
SELECT pg_temp.fall('16 Empfaenger spaeter unveraenderlich', pg_temp.versuch('UPDATE public.patient_consents SET empfaenger = ''Schule'' WHERE consent_type = ''schweigepflicht'''), '23514');
SELECT pg_temp.fall('17 Widerruf bleibt moeglich', pg_temp.versuch('UPDATE public.patient_consents SET revoked_at = now() WHERE consent_type = ''schweigepflicht'''), 'ok 1');

DO $$ DECLARE n integer; BEGIN
  SELECT count(*) INTO n FROM erg WHERE NOT ok;
  IF n > 0 THEN RAISE EXCEPTION 'FAIL: % Faelle', n; END IF;
END $$;
ROLLBACK;
