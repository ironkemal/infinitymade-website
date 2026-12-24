-- Nachweis fuer 0190_behandlungsnotizen.sql.
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
\set ON_ERROR_STOP on
BEGIN;

-- a = Inhaber, b = fremder Inhaber, c = Therapeut mit 'notes', d = Kollege mit 'notes', e = Empfang ohne 'notes'.
INSERT INTO auth.users(id) SELECT ('90000000-0000-4000-8000-00000000000' || k)::uuid FROM unnest(ARRAY['a','b','c','d','e']) k;
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('90000000-0000-4000-8000-00000000000a', 'owner', NULL, true), ('90000000-0000-4000-8000-00000000000b', 'owner', NULL, true)
ON CONFLICT (id) DO UPDATE SET role = 'owner', owner_id = NULL, is_active = true;
INSERT INTO public.profiles(id, role, owner_id, is_active)
  SELECT ('90000000-0000-4000-8000-00000000000' || k)::uuid, 'employee', '90000000-0000-4000-8000-00000000000a', true FROM unnest(ARRAY['c','d','e']) k
ON CONFLICT (id) DO UPDATE SET role = 'employee', owner_id = EXCLUDED.owner_id, is_active = true;
INSERT INTO public.businesses(id, owner_id, business_name, is_default) VALUES
  ('90100000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-00000000000a', 'T0190 A', true),
  ('90100000-0000-4000-8000-000000000002', '90000000-0000-4000-8000-00000000000b', 'T0190 B', true)
ON CONFLICT DO NOTHING;
INSERT INTO public.employee_scope_overrides(employee_id, business_id, module, has_access)
  SELECT ('90000000-0000-4000-8000-00000000000' || k)::uuid, b.id, 'notes', k <> 'e'
    FROM unnest(ARRAY['c','d','e']) k, public.businesses b WHERE b.owner_id = '90000000-0000-4000-8000-00000000000a' AND b.is_default;
INSERT INTO public.leads(id, owner_id, title, last_name) VALUES
  ('90200000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-00000000000a', 'Eins', 'T0190'),
  ('90200000-0000-4000-8000-000000000002', '90000000-0000-4000-8000-00000000000a', 'Zwei', 'T0190'),
  ('90200000-0000-4000-8000-000000000003', '90000000-0000-4000-8000-00000000000b', 'Fremd', 'T0190');

CREATE TEMP TABLE erg(fall text PRIMARY KEY, ok boolean NOT NULL, detail text);
GRANT ALL ON erg TO authenticated;
CREATE FUNCTION pg_temp.fall(p_fall text, p_ist text, p_soll text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO erg VALUES (p_fall, p_ist IS NOT DISTINCT FROM p_soll, p_ist);
  IF p_ist IS NOT DISTINCT FROM p_soll THEN RAISE NOTICE 'PASS: %', p_fall;
  ELSE RAISE NOTICE 'FAIL: % — ist %, soll %', p_fall, p_ist, p_soll; END IF;
END $$;
CREATE FUNCTION pg_temp.als(kurz text) RETURNS text LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-00000000000' || kurz, true) $$;
CREATE FUNCTION pg_temp.u(art text, n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('90' || art || '00000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid $$;
-- Führt SQL aus und meldet 'ok', die Zeilenzahl oder den Fehler; ein Fehler verwirft nur diesen Schritt.
CREATE FUNCTION pg_temp.tu(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN EXECUTE p_sql; GET DIAGNOSTICS n = ROW_COUNT; RETURN 'zeilen=' || n;
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || ':' || CASE WHEN SQLERRM ~ '^[A-Z_]+$' THEN SQLERRM WHEN SQLERRM LIKE 'behandlungsnotizen: %' OR SQLERRM LIKE 'patient_dokumente: %' THEN split_part(SQLERRM,' ',2) ELSE '' END; END $$;
CREATE FUNCTION pg_temp.wert(p_sql text) RETURNS text LANGUAGE plpgsql VOLATILE AS $$ DECLARE t text; BEGIN EXECUTE p_sql INTO t; RETURN t; END $$;
-- Neuer Eintrag n; Zusatzspalten als Text.
CREATE FUNCTION pg_temp.neu(n int, p_text text, p_lead int DEFAULT 1, p_spalten text DEFAULT '', p_werte text DEFAULT '', p_owner text DEFAULT 'a') RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.tu(format('INSERT INTO public.behandlungsnotizen(id,owner_id,lead_id,datum,text%s) VALUES (%L,%L,%L,DATE ''2026-12-01'',%L%s)',
    p_spalten, pg_temp.u('3',n), '90000000-0000-4000-8000-00000000000' || p_owner, pg_temp.u('2',p_lead), p_text, p_werte)) $$;

-- Termine: 1 = Patient 1 mit einer VO, 2 = zwei VOs, 3 = Patient ohne Termin-Verknüpfung, 4 = Patient 2, 5 = Empfang schließt ab, 6 = fremde Praxis.
INSERT INTO public.rooms(owner_id, name) VALUES ('90000000-0000-4000-8000-00000000000a', 'T0190');
CREATE FUNCTION pg_temp.termin(n int, p_lead int, p_verknuepft boolean, VARIADIC p_rx int[]) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r int; beginn timestamptz := date_trunc('day', now()) - interval '10 days' + n * interval '1 hour';
BEGIN
  INSERT INTO public.bookings(id, owner_id, user_id, start_time, end_time, customer_name, lead_id)
    VALUES (pg_temp.u('4',n), '90000000-0000-4000-8000-00000000000a', '90000000-0000-4000-8000-00000000000c', beginn, beginn + interval '20 minutes', 'T0190',
      CASE WHEN p_verknuepft THEN pg_temp.u('2',p_lead) END);
  FOREACH r IN ARRAY p_rx LOOP
    INSERT INTO public.prescriptions(id, owner_id, patient_id, status, rezeptart, therapie_bereich, anzahl_einheiten, ausstellungsdatum)
      VALUES (pg_temp.u('5',r), '90000000-0000-4000-8000-00000000000a', pg_temp.u('2',p_lead), 'confirmed', 'kassen', 'physio', 6, (beginn - interval '5 days')::date);
    INSERT INTO public.prescription_sessions(prescription_id, session_number, booking_id) VALUES (pg_temp.u('5',r), 1, pg_temp.u('4',n))
      ON CONFLICT (prescription_id, session_number) DO UPDATE SET booking_id = EXCLUDED.booking_id;
  END LOOP;
END $$;
SELECT pg_temp.termin(1, 1, true, 1); SELECT pg_temp.termin(2, 1, true, 2, 3); SELECT pg_temp.termin(3, 1, false, 4);
SELECT pg_temp.termin(4, 2, true, 5); SELECT pg_temp.termin(5, 1, true, 6);
INSERT INTO public.bookings(id, owner_id, user_id, start_time, end_time, customer_name, lead_id)
  VALUES (pg_temp.u('4',6), '90000000-0000-4000-8000-00000000000b', '90000000-0000-4000-8000-00000000000b', now() - interval '3 days', now() - interval '3 days' + interval '20 minutes', 'T0190', pg_temp.u('2',3));
CREATE FUNCTION pg_temp.ab(n int, p_notiz text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN PERFORM public.sitzung_abschliessen(pg_temp.u('4',n), (SELECT start_time FROM public.bookings WHERE id=pg_temp.u('4',n)), p_notiz); RETURN 'ok';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || ':' || SQLERRM; END $$;

SELECT pg_temp.fall('01 anon hat kein Tabellenrecht', has_table_privilege('anon','public.behandlungsnotizen','SELECT')::text, 'false');
SELECT pg_temp.fall('02 anon darf Rechtefunktion nicht', has_function_privilege('anon','public.modulzugriff_erlaubt(text,uuid)','EXECUTE')::text, 'false');
SELECT pg_temp.fall('03 authenticated kann nicht loeschen/leeren', (has_table_privilege('authenticated','public.behandlungsnotizen','DELETE') OR has_table_privilege('authenticated','public.behandlungsnotizen','TRUNCATE'))::text, 'false');

SET LOCAL ROLE authenticated;
SELECT pg_temp.als('c');
SELECT pg_temp.fall('10 Therapeut legt Eintrag an', pg_temp.neu(1,'Text 1'), 'zeilen=1');
SELECT pg_temp.fall('11 Verfasser/Version setzt die DB', pg_temp.neu(2,'Text 2',1,',verfasst_von,version,created_at,storniert_von',
  ',''90000000-0000-4000-8000-00000000000d'',7,''2020-01-01'',''90000000-0000-4000-8000-00000000000d'''), 'zeilen=1');
SELECT pg_temp.fall('12 ... wirklich', pg_temp.wert(format('SELECT concat_ws(''/'',right(verfasst_von::text,1),version,created_at>''2026-01-01'',storniert_von IS NULL,business_id IS NOT NULL,eintrag_id=id) FROM public.behandlungsnotizen WHERE id=%L',pg_temp.u('3',2))), 'c/1/t/t/t/t');
SELECT pg_temp.fall('13 gleiche id nochmal = 23505', left(pg_temp.neu(1,'Text 1'),5), '23505');
SELECT pg_temp.fall('14 fremder Patient', pg_temp.neu(3,'x',3), '23514:lead_id');
SELECT pg_temp.fall('15 fremde Praxis als owner', left(pg_temp.neu(3,'x',3,'','','b'),5), '23514');
SELECT pg_temp.fall('16 Termin anderer Patient', pg_temp.neu(3,'x',1,',booking_id',format(',%L',pg_temp.u('4',4))), '23514:booking_id');
SELECT pg_temp.fall('17 Termin fremde Praxis', left(pg_temp.neu(3,'x',1,',booking_id',format(',%L',pg_temp.u('4',6))),5), '23514');
SELECT pg_temp.fall('17b ... nichts gespeichert', pg_temp.wert(format('SELECT count(*) FROM public.behandlungsnotizen WHERE id=%L',pg_temp.u('3',3))), '0');
SELECT pg_temp.fall('18 Verordnung anderer Patient', pg_temp.neu(3,'x',1,',prescription_id',format(',%L',pg_temp.u('5',5))), '23514:prescription_id');
SELECT pg_temp.fall('19 Standort fremde Praxis', left(pg_temp.neu(3,'x',1,',business_id',',''90100000-0000-4000-8000-000000000002'''),5), '23514');
SELECT pg_temp.fall('20 leerer Text', left(pg_temp.neu(3,'   '),5), '23514');
SELECT pg_temp.fall('21 unbekannte Kategorie', left(pg_temp.neu(3,'x',1,',kategorie',',''quatsch'''),5), '23514');
SELECT pg_temp.fall('22 Datum in der Zukunft', pg_temp.tu(format('INSERT INTO public.behandlungsnotizen(owner_id,lead_id,datum,text) VALUES (%L,%L,current_date+3,''x'')','90000000-0000-4000-8000-00000000000a',pg_temp.u('2',1))), '23514:NOTIZ_ZUKUNFT');

-- Fassungen
SELECT pg_temp.fall('31 Korrektur = neue Fassung', pg_temp.neu(11,'Text 1 neu',1,',eintrag_id,version',format(',%L,2',pg_temp.u('3',1))), 'zeilen=1');
SELECT pg_temp.fall('32 alte Fassung bleibt lesbar', pg_temp.wert(format('SELECT string_agg(version||'':''||text||'':''||ist_aktuell,''|'' ORDER BY version) FROM public.behandlungsnotizen WHERE eintrag_id=%L',pg_temp.u('3',1))), '1:Text 1:false|2:Text 1 neu:true');
SELECT pg_temp.fall('33 veraltete Fassung', pg_temp.neu(12,'spaet',1,',eintrag_id,version',format(',%L,2',pg_temp.u('3',1))), '23514:NOTIZ_VERALTET');
SELECT pg_temp.fall('34 Fassung fuer anderen Patienten', pg_temp.neu(12,'x',2,',eintrag_id,version',format(',%L,3',pg_temp.u('3',1))), '42501:NOTIZ_FREMDER_EINTRAG');
SELECT pg_temp.als('d');
SELECT pg_temp.fall('35 Kollege liest', pg_temp.wert('SELECT count(*) FROM public.behandlungsnotizen WHERE ist_aktuell'), '2');
SELECT pg_temp.fall('36 Kollege korrigiert nicht', pg_temp.neu(12,'x',1,',eintrag_id,version',format(',%L,3',pg_temp.u('3',1))), '42501:NOTIZ_NUR_VERFASSER');
SELECT pg_temp.fall('37 Kollege storniert nicht', pg_temp.tu(format('UPDATE public.behandlungsnotizen SET storno_grund=''Test'' WHERE id=%L',pg_temp.u('3',11))), '42501:NOTIZ_NUR_VERFASSER');

-- Unveränderbarkeit und Storno
SELECT pg_temp.als('c');
SELECT pg_temp.fall('40 Text ueberschreiben', pg_temp.tu(format('UPDATE public.behandlungsnotizen SET text=''x'' WHERE id=%L',pg_temp.u('3',2))), '42501:DOKUMENTATION_UNVERAENDERBAR');
SELECT pg_temp.fall('41 ist_aktuell abwaehlen', pg_temp.tu(format('UPDATE public.behandlungsnotizen SET ist_aktuell=false WHERE id=%L',pg_temp.u('3',2))), '42501:DOKUMENTATION_UNVERAENDERBAR');
SELECT pg_temp.fall('42 loeschen', left(pg_temp.tu(format('DELETE FROM public.behandlungsnotizen WHERE id=%L',pg_temp.u('3',2))),5), '42501');
SELECT pg_temp.fall('43 Storno ohne echten Grund', left(pg_temp.tu(format('UPDATE public.behandlungsnotizen SET storno_grund=''  '' WHERE id=%L',pg_temp.u('3',2))),5), '23514');
SELECT pg_temp.fall('44 Storno', pg_temp.tu(format('UPDATE public.behandlungsnotizen SET storno_grund=''falscher Patient'', storniert_von=''90000000-0000-4000-8000-00000000000d'' WHERE id=%L',pg_temp.u('3',2))), 'zeilen=1');
SELECT pg_temp.fall('45 Storno: Person setzt die DB', pg_temp.wert(format('SELECT right(storniert_von::text,1)||(storniert_am IS NOT NULL) FROM public.behandlungsnotizen WHERE id=%L',pg_temp.u('3',2))), 'ctrue');
SELECT pg_temp.fall('46 kein zweiter Storno', pg_temp.tu(format('UPDATE public.behandlungsnotizen SET storno_grund=''nochmal'' WHERE id=%L',pg_temp.u('3',2))), '42501:DOKUMENTATION_UNVERAENDERBAR');
SELECT pg_temp.fall('47 keine Fassung nach Storno', pg_temp.neu(12,'x',1,',eintrag_id,version',format(',%L,2',pg_temp.u('3',2))), '42501:DOKUMENTATION_STORNIERT');
SELECT pg_temp.als('a');
SELECT pg_temp.fall('48 Inhaber korrigiert fremden Eintrag', pg_temp.neu(13,'vom Inhaber',1,',eintrag_id,version',format(',%L,3',pg_temp.u('3',1))), 'zeilen=1');

-- Recht 'notes'
SELECT pg_temp.als('e');
SELECT pg_temp.fall('50 ohne Recht: nichts lesen', pg_temp.wert('SELECT count(*) FROM public.behandlungsnotizen'), '0');
SELECT pg_temp.fall('51 ohne Recht: nicht anlegen', left(pg_temp.neu(20,'x'),5), '42501');
SELECT pg_temp.fall('52 ohne Recht: nicht stornieren', pg_temp.tu(format('UPDATE public.behandlungsnotizen SET storno_grund=''Test'' WHERE id=%L',pg_temp.u('3',13))), 'zeilen=0');
SELECT pg_temp.als('b');
SELECT pg_temp.fall('53 fremde Praxis liest nichts', pg_temp.wert('SELECT count(*) FROM public.behandlungsnotizen'), '0');

-- Anhang
CREATE FUNCTION pg_temp.dok(n int, p_lead int, p_notiz int) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.tu(format('INSERT INTO public.patient_dokumente(id,owner_id,lead_id,kategorie,storage_path,dateiname,mime_type,groesse_bytes,datei_sha256,notiz_id) VALUES (%L,%L,%L,''foto'',%L,''t.png'',''image/png'',5,repeat(''a'',64),%L)',
    pg_temp.u('6',n), '90000000-0000-4000-8000-00000000000a', pg_temp.u('2',p_lead),
    '90000000-0000-4000-8000-00000000000a/' || pg_temp.u('2',p_lead) || '/dokumente/' || n || '-t.png', pg_temp.u('3',p_notiz))) $$;
SELECT pg_temp.als('c');
SELECT pg_temp.fall('60 Foto zum Eintrag', pg_temp.dok(1,1,13), 'zeilen=1');
SELECT pg_temp.fall('61 Foto zu Eintrag eines anderen Patienten', pg_temp.dok(2,2,13), '23514:notiz_id');
SELECT pg_temp.als('e');
SELECT pg_temp.fall('62 ohne Recht: Foto unsichtbar', pg_temp.wert(format('SELECT count(*) FROM public.patient_dokumente WHERE id=%L',pg_temp.u('6',1))), '0');
SELECT pg_temp.fall('63 ohne Recht: kein Foto am Eintrag', left(pg_temp.dok(3,1,13),5), '23514');

-- Abschluss
SELECT pg_temp.als('c');
SELECT pg_temp.fall('70 Abschluss mit Notiz', pg_temp.ab(1,'MT LWS, gut vertragen'), 'ok');
SELECT pg_temp.fall('71 ... ein Eintrag, Einheit ohne Notiz', pg_temp.wert(format('SELECT (SELECT string_agg(concat_ws(''/'',kategorie,text,right(verfasst_von::text,1),prescription_id=%L,datum=(SELECT (start_time AT TIME ZONE ''Europe/Berlin'')::date FROM public.bookings WHERE id=%L)),'';'') FROM public.behandlungsnotizen WHERE booking_id=%L)||''|''||(SELECT coalesce(notes,''-'')||status FROM public.prescription_sessions WHERE booking_id=%L)',pg_temp.u('5',1),pg_temp.u('4',1),pg_temp.u('4',1),pg_temp.u('4',1))), 'behandlung/MT LWS, gut vertragen/c/t/t|-done');
SELECT pg_temp.fall('72 Wiederholung', pg_temp.ab(1,'MT LWS, gut vertragen'), 'ok');
SELECT pg_temp.fall('73 ... kein zweiter Eintrag', pg_temp.wert(format('SELECT count(*) FROM public.behandlungsnotizen WHERE booking_id=%L',pg_temp.u('4',1))), '1');
SELECT pg_temp.fall('74 zwei Verordnungen', pg_temp.ab(2,'KG und Wärme'), 'ok');
SELECT pg_temp.fall('75 ... ein Eintrag, Verordnung offen', pg_temp.wert(format('SELECT count(*)||''/''||count(prescription_id) FROM public.behandlungsnotizen WHERE booking_id=%L',pg_temp.u('4',2))), '1/0');
SELECT pg_temp.fall('76 Termin ohne Patient: Patient der Verordnung', pg_temp.ab(3,'Text')||pg_temp.wert(format('SELECT count(*) FROM public.behandlungsnotizen WHERE booking_id=%L AND lead_id=%L',pg_temp.u('4',3),pg_temp.u('2',1))), 'ok1');
SELECT pg_temp.fall('77 ohne Notiz: kein Eintrag', pg_temp.ab(4,NULL)||pg_temp.wert(format('SELECT count(*) FROM public.behandlungsnotizen WHERE booking_id=%L',pg_temp.u('4',4))), 'ok0');
SELECT pg_temp.als('e');
SELECT pg_temp.fall('78 ohne Recht: alter Weg, Abschluss klappt', pg_temp.ab(5,'Notiz Empfang')||pg_temp.wert(format('SELECT notes FROM public.prescription_sessions WHERE booking_id=%L',pg_temp.u('4',5))), 'okNotiz Empfang');

-- Löschschutz
SELECT pg_temp.als('a');
SELECT pg_temp.fall('80 Patient mit Eintrag bleibt', pg_temp.tu(format('DELETE FROM public.leads WHERE id=%L',pg_temp.u('2',1))), '42501:PATIENT_HAT_DOKUMENTATION');
SELECT pg_temp.fall('81 Termin mit Eintrag bleibt', left(pg_temp.tu(format('DELETE FROM public.bookings WHERE id=%L',pg_temp.u('4',2))),5), '42501');
RESET ROLE;
SELECT pg_temp.fall('82 Protokoll ohne Inhalt', (SELECT (count(*)>0 AND bool_and(coalesce(metadata::text,'') NOT LIKE '%LWS%'))::text FROM public.data_access_log WHERE resource='behandlungsnotizen'), 'true');
SELECT pg_temp.fall('83 nicht in Realtime', (SELECT count(*)::text FROM pg_publication_tables WHERE tablename='behandlungsnotizen'), '0');

DO $$ DECLARE n int; BEGIN SELECT count(*) INTO n FROM erg WHERE NOT ok; IF n > 0 THEN RAISE EXCEPTION '% Fälle rot', n; END IF; END $$;
ROLLBACK;
