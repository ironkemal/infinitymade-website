-- Nachweis (R3, Stand main 0192) für 0202_logo_ergo_tabellen und 0204_sitzungsfunktionen (beide müssen angewandt sein).
-- N = Notiz in behandlungsnotizen, S1-S7 = Angriff je Sicherheitsauflage (schema-guvenlik.md P1-P7).
-- Nur Wegwerf-PostgreSQL nach der vollen Kette; niemals eine Live-Datenbank. Synthetische Daten, alles per ROLLBACK zurück.
\set ON_ERROR_STOP on
BEGIN;
-- a = Inhaber, c = Therapeut bei a mit Recht 'notes', d = Teamkonto bei a ohne 'notes', b = fremder Inhaber
INSERT INTO auth.users(id) SELECT ('96000000-0000-4000-8000-00000000000'||x)::uuid FROM unnest(ARRAY['a','b','c','d']) x;
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('96000000-0000-4000-8000-00000000000a','owner',NULL,true), ('96000000-0000-4000-8000-00000000000b','owner',NULL,true),
  ('96000000-0000-4000-8000-00000000000c','employee','96000000-0000-4000-8000-00000000000a',true),
  ('96000000-0000-4000-8000-00000000000d','employee','96000000-0000-4000-8000-00000000000a',true)
ON CONFLICT (id) DO UPDATE SET role=EXCLUDED.role, owner_id=EXCLUDED.owner_id, is_active=true;

INSERT INTO public.businesses(id,owner_id,business_name,is_default) VALUES ('96500000-0000-4000-8000-000000000001','96000000-0000-4000-8000-00000000000a','TSR A',true) ON CONFLICT DO NOTHING;
INSERT INTO public.employee_scope_overrides(employee_id,business_id,module,has_access)
  SELECT ('96000000-0000-4000-8000-00000000000'||k)::uuid, b.id, 'notes', k='c' FROM unnest(ARRAY['c','d']) k, public.businesses b WHERE b.owner_id='96000000-0000-4000-8000-00000000000a' AND b.is_default;
CREATE TEMP TABLE erg(nr serial, fall text PRIMARY KEY, ok boolean NOT NULL, ist text, soll text);
GRANT ALL ON erg, erg_nr_seq TO authenticated, service_role;
CREATE FUNCTION pg_temp.fall(p_fall text, p_ist text, p_soll text) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO erg(fall,ok,ist,soll) VALUES (p_fall, p_ist IS NOT DISTINCT FROM p_soll, p_ist, p_soll) $$;
CREATE FUNCTION pg_temp.als(kurz text) RETURNS text LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub','96000000-0000-4000-8000-00000000000'||kurz,true) $$;
CREATE FUNCTION pg_temp.b(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('96200000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
CREATE FUNCTION pg_temp.v(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('96100000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
CREATE FUNCTION pg_temp.d(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('96300000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
CREATE FUNCTION pg_temp.l(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('96600000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
CREATE FUNCTION pg_temp.t0() RETURNS timestamptz LANGUAGE sql STABLE AS
  $$ SELECT date_trunc('day', statement_timestamp() AT TIME ZONE 'Europe/Berlin') AT TIME ZONE 'Europe/Berlin' $$;
CREATE FUNCTION pg_temp.q(p text) RETURNS text LANGUAGE plpgsql AS
  $$ DECLARE n bigint; BEGIN EXECUTE p; GET DIAGNOSTICS n = ROW_COUNT; RETURN 'ok'||n; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE||':'||SQLERRM; END $$;
CREATE FUNCTION pg_temp.w(p text) RETURNS text LANGUAGE plpgsql AS
  $$ DECLARE r text; BEGIN EXECUTE p INTO r; RETURN r; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE||':'||SQLERRM; END $$;
CREATE FUNCTION pg_temp.ab(n int, p_notiz text DEFAULT NULL, p_leistungen jsonb DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$ BEGIN
  PERFORM public.sitzung_abschliessen(pg_temp.b(n),(SELECT start_time FROM public.bookings WHERE id=pg_temp.b(n)),p_notiz,p_leistungen); RETURN 'ok';
  EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE||':'||SQLERRM; END $$;
CREATE FUNCTION pg_temp.zu(n int, p_pruefen boolean DEFAULT false) RETURNS text LANGUAGE plpgsql AS $$ DECLARE r jsonb; BEGIN
  PERFORM pg_temp.als('a');   -- ältere Tage nimmt nur der Inhaber zurück
  PERFORM public.sitzung_zuruecknehmen(pg_temp.b(n),(SELECT start_time FROM public.bookings WHERE id=pg_temp.b(n)),'Testgrund',p_pruefen);
  PERFORM pg_temp.als('c');
  RETURN 'ok';
  EXCEPTION WHEN OTHERS THEN PERFORM pg_temp.als('c'); RETURN SQLSTATE||':'||SQLERRM; END $$;
-- Ganze Gruppe zurück: geoeffnet/abgerechnet
CREATE FUNCTION pg_temp.gz(n int, p_pruefen boolean DEFAULT false, p_wer text DEFAULT 'a', p_grund text DEFAULT 'Testgrund') RETURNS text LANGUAGE plpgsql AS $$ DECLARE r jsonb; BEGIN
  PERFORM pg_temp.als(p_wer);
  r := public.gruppe_zuruecknehmen(pg_temp.b(n),(SELECT start_time FROM public.bookings WHERE id=pg_temp.b(n)),p_grund,p_pruefen);
  PERFORM pg_temp.als('c'); RETURN (r->>'geoeffnet')||'/'||(r->>'abgerechnet');
  EXCEPTION WHEN OTHERS THEN PERFORM pg_temp.als('c'); RETURN SQLSTATE||':'||SQLERRM; END $$;
-- [Kind, Art]: j = erschienen, n = nicht erschienen, o = erschienen ohne Einheit, p = wie o, mit Notiz, m = wie n, mit Notiz. p_text: derselbe Text für alle
CREATE FUNCTION pg_temp.gr(n int, p_liste text, p_text text DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$ DECLARE r jsonb; det text; BEGIN
  r := public.gruppe_abschliessen(pg_temp.b(n),(SELECT start_time FROM public.bookings WHERE id=pg_temp.b(n)),
    (SELECT coalesce(jsonb_agg(jsonb_build_object('booking_id',pg_temp.b(split_part(x,':',1)::int),'erschienen',split_part(x,':',2) NOT IN ('n','m'),
       'ohne_einheit',split_part(x,':',2) IN ('o','p'),'notiz',CASE WHEN split_part(x,':',2) NOT IN ('o','n') THEN coalesce(p_text,'Notiz '||split_part(x,':',1)) END)),'[]')
     FROM unnest(string_to_array(nullif(p_liste,''),',')) x));
  RETURN (r->>'anwesend')||'/'||jsonb_array_length(r->'verordnungen')||'/'||(r->>'abgerechnet_abweichend');
  EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS det = PG_EXCEPTION_DETAIL; RETURN SQLSTATE||':'||SQLERRM||coalesce(':'||right(nullif(det,''),2),''); END $$;
CREATE FUNCTION pg_temp.vo(n int) RETURNS text LANGUAGE plpgsql VOLATILE AS $$ BEGIN RETURN (SELECT concat_ws('/',status,coalesce(abrechnung_status,'-'),
  coalesce((pg_temp.t0() AT TIME ZONE 'Europe/Berlin')::date-behandlungsbeginn,-1)) FROM public.prescriptions WHERE id=pg_temp.v(n)); END $$;
CREATE FUNCTION pg_temp.zahl(n int) RETURNS text LANGUAGE plpgsql VOLATILE AS $$ BEGIN RETURN (SELECT string_agg(coalesce(s.gruppe_teilnehmer::text,'-'),',' ORDER BY b.id)
  FROM public.bookings b JOIN public.prescription_sessions s ON s.booking_id=b.id WHERE b.group_parent_id=pg_temp.b(n)); END $$;
CREATE FUNCTION pg_temp.termine(n int) RETURNS text LANGUAGE plpgsql VOLATILE AS $$ BEGIN RETURN (SELECT string_agg(status,',' ORDER BY (group_parent_id IS NOT NULL), id)
  FROM public.bookings WHERE id=pg_temp.b(n) OR group_parent_id=pg_temp.b(n)); END $$;

INSERT INTO public.rooms(owner_id,name) SELECT '96000000-0000-4000-8000-00000000000a','TSR-'||g FROM generate_series(1,3) g;
CREATE FUNCTION pg_temp.rx(n int, p_bereich text, p_einheiten int DEFAULT 3, p_items jsonb DEFAULT NULL, p_owner text DEFAULT 'a') RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.leads(id,owner_id,title,last_name) VALUES (pg_temp.l(n),('96000000-0000-4000-8000-00000000000'||p_owner)::uuid,'P'||n,'TSR');
  INSERT INTO public.prescriptions(id,owner_id,patient_id,status,rezeptart,therapie_bereich,anzahl_einheiten,ausstellungsdatum,heilmittel_items)
  VALUES (pg_temp.v(n),('96000000-0000-4000-8000-00000000000'||p_owner)::uuid,pg_temp.l(n),'confirmed','kassen',p_bereich,p_einheiten,(pg_temp.t0()-interval '60 days')::date,p_items) $$;
CREATE FUNCTION pg_temp.termin(n int, p_tage int, p_kopf int DEFAULT NULL, p_gruppe boolean DEFAULT false) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.bookings(id,owner_id,user_id,start_time,end_time,customer_name,is_group,group_parent_id)
  VALUES (pg_temp.b(n),'96000000-0000-4000-8000-00000000000a','96000000-0000-4000-8000-00000000000c',pg_temp.t0()-make_interval(days=>p_tage),
    pg_temp.t0()-make_interval(days=>p_tage)+interval '1 minute','TSR Synthetisch',p_gruppe,CASE WHEN p_kopf IS NOT NULL THEN pg_temp.b(p_kopf) END) $$;
CREATE FUNCTION pg_temp.binden(p_rx int, p_nr int, p_termin int) RETURNS text LANGUAGE sql AS
  $$ UPDATE public.prescription_sessions SET booking_id=pg_temp.b(p_termin) WHERE prescription_id=pg_temp.v(p_rx) AND session_number=p_nr RETURNING 'ok' $$;

-- ── 3. Plan und Beginn ──
SELECT pg_temp.rx(1,'stimme'), pg_temp.rx(2,'ergo'), pg_temp.rx(3,'physio'), pg_temp.rx(4,'stimme',12,'[{"code":"33110","einheiten":12,"einheiten_zulaessig":10}]'), pg_temp.rx(5,'podo');
SELECT pg_temp.fall('P1 Plan: stimme/ergo/physio/gedeckelt/podo', (SELECT string_agg((SELECT count(*) FROM public.prescription_sessions s WHERE s.prescription_id=pg_temp.v(n))::text,'/' ORDER BY n) FROM generate_series(1,5) n), '3/3/3/10/0');
SELECT pg_temp.rx(50,'ergo',12,'[{"einheiten":6,"einheiten_zulaessig":3},{"einheiten":6,"einheiten_zulaessig":3}]'),
  pg_temp.rx(51,'physio',12,'[{"einheiten":6,"einheiten_zulaessig":3},{"einheiten":6,"einheiten_zulaessig":3}]'),
  pg_temp.rx(52,'ergo',12,'[{"einheiten":12,"einheiten_zulaessig":6,"doppelbehandlung":true}]'),
  pg_temp.rx(53,'stimme',12,'[{"einheiten":12,"einheiten_zulaessig":"viel"}]');
CREATE FUNCTION pg_temp.plan(n int) RETURNS text LANGUAGE sql AS $$ SELECT string_agg(heilmittel_index::text,'' ORDER BY session_number) FROM public.prescription_sessions WHERE prescription_id=pg_temp.v(n) $$;
SELECT pg_temp.fall('P2 zwei Heilmittel gekürzt 3+3, nicht 6+0', pg_temp.plan(50), '000111');
SELECT pg_temp.fall('P3 Physio ignoriert die zulässige Menge', pg_temp.plan(51), '000000111111');
SELECT pg_temp.fall('P4 6 zulässige Einheiten als Doppelbehandlung = 3 Termine', pg_temp.plan(52), '000');
SELECT pg_temp.fall('P5 unlesbarer Wert deckelt nicht', length(pg_temp.plan(53))::text, '12');
-- Begonnene Verordnungen aus dem alten System (E11a): der Plan nennt nur, was hier noch zu erbringen ist.
CREATE FUNCTION pg_temp.alt(n int, p_bereich text, p_einheiten int, p_items jsonb, p_hinweise text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.leads(id,owner_id,title,last_name) VALUES (pg_temp.l(n),'96000000-0000-4000-8000-00000000000a','P'||n,'TSR');
  INSERT INTO public.prescriptions(id,owner_id,patient_id,status,rezeptart,therapie_bereich,anzahl_einheiten,ausstellungsdatum,heilmittel_items,hinweise)
  VALUES (pg_temp.v(n),'96000000-0000-4000-8000-00000000000a',pg_temp.l(n),'confirmed','kassen',p_bereich,p_einheiten,(pg_temp.t0()-interval '60 days')::date,p_items,p_hinweise) $$;
SELECT pg_temp.alt(700,'ergo',10,NULL,'Aus Altsystem übernommen am 20.10.2026 (VO-Nr. 17). Teilweise im Altsystem erbracht: 8 Einheit(en), zuletzt am 12.10.2026.'),
  pg_temp.alt(701,'ergo',10,'[{"einheiten":6},{"einheiten":4}]',E'Aus Altsystem übernommen am 20.10.2026.\nTeilweise im Altsystem erbracht: 3 Einheit(en) (Zeile 1: 2, Zeile 2: 1), zuletzt am 12.10.2026.'),
  pg_temp.alt(702,'ergo',12,'[{"einheiten":12,"einheiten_zulaessig":10}]','Aus Altsystem übernommen am 20.10.2026. Teilweise im Altsystem erbracht: 3 Einheit(en).'),
  pg_temp.alt(703,'ergo',10,'[{"einheiten":10,"doppelbehandlung":true}]','Aus Altsystem übernommen am 20.10.2026. Teilweise im Altsystem erbracht: 4 Einheit(en).'),
  pg_temp.alt(704,'ergo',10,NULL,'Aus Altsystem übernommen am 20.10.2026. Teilweise im Altsystem erbracht: 30 Einheit(en).'),
  pg_temp.alt(705,'ergo',6,NULL,'Bitte beachten. Aus Altsystem übernommen am 20.10.2026. Teilweise im Altsystem erbracht: 3 Einheit(en).'),
  pg_temp.alt(706,'physio',6,NULL,'Aus Altsystem übernommen am 20.10.2026. Teilweise im Altsystem erbracht: 3 Einheit(en).'),
  pg_temp.alt(707,'ergo',6,NULL,'Aus Altsystem übernommen am 20.10.2026.');
SELECT pg_temp.fall('P6 Altsystem 8 von 10 = 2 Termine', pg_temp.plan(700), '00');
SELECT pg_temp.fall('P7 Altsystem je Zeile 2+1 von 6+4', pg_temp.plan(701), '0000111');
SELECT pg_temp.fall('P8 Altsystem geht von der zulässigen Menge ab', pg_temp.plan(702), '0000000');
SELECT pg_temp.fall('P9 Altsystem mit Doppelbehandlung: 6 Einheiten = 3 Termine', pg_temp.plan(703), '000');
SELECT pg_temp.fall('P10 mehr als verordnet: kein Termin', pg_temp.plan(704), NULL);
SELECT pg_temp.fall('P11 Vermerk nicht am Anfang, Physio, nur übernommen: voller Plan', concat_ws('/',length(pg_temp.plan(705)),length(pg_temp.plan(706)),length(pg_temp.plan(707))), '6/6/6');
SELECT pg_temp.fall('P12 Lesefunktion nicht für anon', concat_ws('/',has_function_privilege('anon','public.altsystem_einheiten(text,text)','EXECUTE'),has_function_privilege('authenticated','public.altsystem_einheiten(text,text)','EXECUTE')), 'f/t');
SELECT pg_temp.termin(n,30-n) FROM generate_series(1,9) n;
SELECT pg_temp.binden(1,1,2), pg_temp.binden(2,1,3), pg_temp.binden(3,1,4);

SELECT pg_temp.fall('R1 EXECUTE nur authenticated', (SELECT string_agg(has_function_privilege(r,f,'EXECUTE')::text,'/' ORDER BY f,r)
  FROM unnest(ARRAY['anon','authenticated','service_role']) r, unnest(ARRAY['public.gruppe_abschliessen(uuid,timestamptz,jsonb)','public.gruppe_zuruecknehmen(uuid,timestamptz,text,boolean)','public.sitzung_abschliessen(uuid,timestamptz,text,jsonb)','public.sitzung_zuruecknehmen(uuid,timestamptz,text,boolean)']) f),
  'false/true/false/false/true/false/false/true/false/false/true/false');
SELECT pg_temp.fall('R2 nur eine Fassung von sitzung_abschliessen', (SELECT count(*)::text FROM pg_proc WHERE proname='sitzung_abschliessen'), '1');
SELECT pg_temp.fall('R3 anon ohne Tabellenrecht', (SELECT bool_or(has_table_privilege('anon','public.'||t,p))::text FROM unnest(ARRAY['prescription_diagnostik','prescription_unterbrechungen']) t, unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p), 'false');
SELECT pg_temp.fall('R4 keine zweite Notizablage', (SELECT count(*)::text FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid WHERE c.relnamespace='public'::regnamespace AND (c.relname LIKE 'sitzungsnotiz%' OR a.attname IN ('notiz_felder','notiz_von','notiz_am') OR (c.relname='prescription_diagnostik' AND a.attname='notes'))), '0');

SELECT pg_temp.fall('R5 Triggerfunktionen für niemanden aufrufbar', (SELECT string_agg(p.proname,',') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace, unnest(ARRAY['anon','authenticated']) r
  WHERE n.nspname='public' AND p.prorettype='trigger'::regtype AND has_function_privilege(r,p.oid,'EXECUTE') AND (p.proname LIKE 'prescription\_%' OR p.proname='abrechnung_absender_fest')), NULL);
SELECT pg_temp.fall('R6 alle neuen Funktionen mit festem search_path', (SELECT string_agg(p.proname,',') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND (p.proname LIKE 'gruppe\_%' OR p.proname LIKE 'sitzung\_%' OR p.proname LIKE 'prescription\_%' OR p.proname='heilmittel_sitzungen') AND NOT coalesce('search_path=""'=ANY(p.proconfig),false)), NULL);
SELECT pg_temp.als('c');
SET LOCAL ROLE authenticated;
-- ── 1. Diagnostik ──
SELECT pg_temp.fall('D1 Erstdiagnostik anlegen', pg_temp.q(format('INSERT INTO public.prescription_diagnostik(id,prescription_id,booking_id,art) VALUES (%L,%L,%L,''erst'')',pg_temp.d(1),pg_temp.v(1),pg_temp.b(1))), 'ok1');
SELECT pg_temp.fall('D2 zweite Erstdiagnostik', left(pg_temp.q(format('INSERT INTO public.prescription_diagnostik(prescription_id,art) VALUES (%L,''erst'')',pg_temp.v(1))),5), '23505');
SELECT pg_temp.fall('D3 Logo-Art bei Physio', pg_temp.q(format('INSERT INTO public.prescription_diagnostik(prescription_id,art) VALUES (%L,''erst'')',pg_temp.v(3))), 'PT409:DIAGNOSTIK_BEREICH');
SELECT pg_temp.fall('D4 abschließen', pg_temp.ab(1,'Befund',NULL), 'ok');
SELECT pg_temp.fall('D5 Beginn gesetzt, in Behandlung, nicht fertig', pg_temp.vo(1), 'in_therapy/-/29');
SELECT pg_temp.fall('D6 keine Einheit verbraucht', (SELECT count(*)::text FROM public.prescription_sessions WHERE prescription_id=pg_temp.v(1) AND status='done'), '0');
SELECT pg_temp.fall('D7 Therapie danach: Beginn bleibt', pg_temp.ab(2)||pg_temp.vo(1), 'okin_therapy/-/29');
SELECT pg_temp.fall('D8 Diagnostik zurück', pg_temp.zu(1), 'ok');
SELECT pg_temp.fall('D9 Beginn fällt auf erste Therapie', pg_temp.vo(1), 'in_therapy/-/28');
SELECT pg_temp.fall('D10 erneut abschließen', pg_temp.ab(1)||pg_temp.vo(1), 'okin_therapy/-/29');
SELECT pg_temp.fall('D11 Client löscht erledigte Diagnostik', pg_temp.q(format('DELETE FROM public.prescription_diagnostik WHERE id=%L',pg_temp.d(1))), '42501:DOKUMENTATION_UNLOESCHBAR');
SELECT pg_temp.fall('D12 Ergo: Analyse und Einheit am selben Termin', pg_temp.q(format('INSERT INTO public.prescription_diagnostik(prescription_id,booking_id,art) VALUES (%L,%L,''analyse'')',pg_temp.v(2),pg_temp.b(3)))||pg_temp.ab(3)||pg_temp.vo(2), 'ok1okin_therapy/-/27');
SELECT pg_temp.fall('D13 beides erledigt', (SELECT (SELECT count(*) FROM public.prescription_sessions WHERE booking_id=pg_temp.b(3) AND status='done')||'/'||(SELECT count(*) FROM public.prescription_diagnostik WHERE booking_id=pg_temp.b(3) AND status='done')), '1/1');
SELECT pg_temp.fall('D14 Bedarfsdiagnostik geplant', pg_temp.q(format('INSERT INTO public.prescription_diagnostik(id,prescription_id,booking_id,art) VALUES (%L,%L,%L,''bedarf'')',pg_temp.d(2),pg_temp.v(1),pg_temp.b(9))), 'ok1');
SELECT pg_temp.fall('D15 Absage gibt sie frei', pg_temp.q(format('UPDATE public.bookings SET status=''cancelled'' WHERE id=%L',pg_temp.b(9)))||(pg_temp.w(format('SELECT coalesce(booking_id::text,''frei'')||''/''||status FROM public.prescription_diagnostik WHERE id=%L',pg_temp.d(2)))), 'ok1frei/planned');
SELECT pg_temp.fall('D16 Physio wie bisher', pg_temp.ab(4)||pg_temp.vo(3), 'okin_therapy/-/26');
SELECT pg_temp.fall('D17 Aufruf mit drei benannten Angaben (alte Boxen)', pg_temp.w(format('SELECT cardinality(public.sitzung_abschliessen(p_booking_id=>%L,p_startzeit=>(SELECT start_time FROM public.bookings WHERE id=%L),p_notiz=>NULL))',pg_temp.b(4),pg_temp.b(4))), '1');
RESET ROLE; SELECT pg_temp.als('b'); SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('D18 fremde Praxis sieht nichts', (SELECT count(*)::text FROM public.prescription_diagnostik), '0');
SELECT pg_temp.fall('D19 fremde Praxis schreibt nicht', left(pg_temp.q(format('INSERT INTO public.prescription_diagnostik(prescription_id,art) VALUES (%L,''bedarf'')',pg_temp.v(1))),5), 'PT409');
RESET ROLE; SELECT pg_temp.als('c');

-- ── 5. Notiz: Eintrag in behandlungsnotizen, auch zur Diagnostik ohne Einheit (Termine tragen keinen Patienten) ──
-- Einträge eines Termins, wie das angemeldete Konto sie sieht: Text/Fassung/Verfasser/Patient/Verordnung
CREATE FUNCTION pg_temp.no(n int) RETURNS text LANGUAGE sql VOLATILE AS $$ SELECT coalesce(string_agg(concat_ws('/',text,version,right(verfasst_von::text,1),right(lead_id::text,3)::int,coalesce(right(prescription_id::text,3)::int::text,'-')),',' ORDER BY created_at,text,version),'nichts')
  FROM public.behandlungsnotizen WHERE booking_id=pg_temp.b(n) $$;
CREATE FUNCTION pg_temp.en(n int, p_lead int, p_text text, p_mehr text DEFAULT '', p_werte text DEFAULT '') RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT pg_temp.q(format('INSERT INTO public.behandlungsnotizen(owner_id,lead_id,booking_id,datum,text%s) VALUES (''96000000-0000-4000-8000-00000000000a'',%L,%L,current_date,%L%s)',p_mehr,pg_temp.l(p_lead),pg_temp.b(n),p_text,p_werte)) $$;
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('N1 Abschluss der Diagnostik: genau ein Eintrag, richtiger Patient', pg_temp.no(1), 'Befund/1/c/1/1');
SELECT pg_temp.fall('N2 gleicher Aufruf noch einmal: kein zweiter', pg_temp.ab(1,'Befund')||' '||pg_temp.no(1), 'ok Befund/1/c/1/1');
SELECT pg_temp.fall('N3 Korrektur ist neue Fassung, alte bleibt', pg_temp.en(1,1,'Befund neu',',eintrag_id,version',(SELECT format(',%L,2',eintrag_id) FROM public.behandlungsnotizen WHERE booking_id=pg_temp.b(1)))||' '||pg_temp.no(1), 'ok1 Befund/1/c/1/1,Befund neu/2/c/1/1');
SELECT pg_temp.fall('N4 Nachtrag am Diagnostiktermin: richtiger Patient ja, anderer nein', pg_temp.en(1,1,'Nachtrag')||' '||pg_temp.en(1,2,'fremd'), 'ok1 23514:behandlungsnotizen: booking_id gehoert nicht zu Mandant und Patient');
SELECT pg_temp.fall('N5 Analyse und Einheit am selben Termin: ein Eintrag', pg_temp.ab(3,'Analyse')||' '||pg_temp.no(3), 'ok Analyse/1/c/2/2');
RESET ROLE; SELECT pg_temp.rx(8,'stimme'), pg_temp.rx(9,'stimme'), pg_temp.termin(10,300), pg_temp.termin(11,301), pg_temp.termin(12,302), pg_temp.binden(9,1,11);
INSERT INTO public.prescription_diagnostik(id,prescription_id,booking_id,art) VALUES (pg_temp.d(8),pg_temp.v(8),pg_temp.b(10),'erst'), (pg_temp.d(9),pg_temp.v(8),pg_temp.b(12),'bedarf');
CREATE FUNCTION pg_temp.sn(n int) RETURNS text LANGUAGE sql VOLATILE AS $$ SELECT coalesce(string_agg(status||':'||coalesce(notes,'-'),',' ORDER BY id),'nichts') FROM public.prescription_sessions WHERE booking_id=pg_temp.b(n) $$;
SELECT pg_temp.als('d'); SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('N6 ohne Recht notes, reiner Diagnostiktermin: angehalten, nichts geändert', pg_temp.ab(10,'Verloren')||' '||(SELECT status FROM public.prescription_diagnostik WHERE id=pg_temp.d(8))||' '||(SELECT status FROM public.bookings WHERE id=pg_temp.b(10)), 'PT409:NOTIZ_NICHT_SPEICHERBAR planned confirmed');
SELECT pg_temp.fall('N7 ... ohne Notiz geht der Abschluss', pg_temp.ab(10)||' '||pg_temp.w(format('SELECT status FROM public.prescription_diagnostik WHERE id=%L',pg_temp.d(8))), 'ok done');
SELECT pg_temp.fall('N8 Logo ohne Recht notes, offene Einheit: angehalten, nichts geändert', pg_temp.ab(11,'Empfang')||' '||pg_temp.sn(11)||' '||pg_temp.no(11)||' '||(SELECT status FROM public.bookings WHERE id=pg_temp.b(11)), 'PT409:NOTIZ_NICHT_SPEICHERBAR planned:- nichts confirmed');
SELECT pg_temp.fall('N8b ... ohne Text geht der Abschluss', pg_temp.ab(11)||' '||pg_temp.w('SELECT pg_temp.sn(11)'), 'ok done:-');
SELECT pg_temp.als('c');
SELECT pg_temp.fall('N9 zu lange Notiz am Diagnostiktermin', pg_temp.ab(12,repeat('x',8001)), 'PT409:NOTIZ_NICHT_SPEICHERBAR');
SELECT pg_temp.fall('N10 Rücknahme lässt den Eintrag stehen; gleicher Text kein zweiter, anderer Text zweiter Eintrag', pg_temp.ab(12,'Eins')||pg_temp.zu(12)||' '||pg_temp.no(12)||' '||pg_temp.ab(12,'Eins')||' '||pg_temp.no(12)||' '||pg_temp.zu(12)||pg_temp.ab(12,'Zwei')||' '||pg_temp.no(12), 'okok Eins/1/c/8/8 ok Eins/1/c/8/8 okok Eins/1/c/8/8,Zwei/1/c/8/8');
RESET ROLE; SELECT pg_temp.als('b'); SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('N11 fremde Praxis: liest nichts, schreibt nicht an den Diagnostiktermin', pg_temp.no(1)||' '||(pg_temp.en(1,1,'x') !~ '^ok')::text, 'nichts true');
RESET ROLE; SELECT pg_temp.als('c');

-- ── 2. Gruppe: Kopf 20 mit Kindern 21-24 (Logo) und 25 (ohne Einheit), Kopf 30 mit 31-32 ──
SELECT pg_temp.rx(20+n,'stimme') FROM generate_series(1,4) n;
SELECT pg_temp.termin(20,12,NULL,true);
SELECT pg_temp.termin(20+n,12,20) FROM generate_series(1,5) n;
SELECT pg_temp.binden(20+n,1,20+n) FROM generate_series(1,4) n;
SELECT pg_temp.rx(31,'stimme'), pg_temp.rx(32,'stimme'), pg_temp.termin(30,11,NULL,true);
SELECT pg_temp.termin(31,11,30), pg_temp.termin(32,11,30);
SELECT pg_temp.binden(31,1,31), pg_temp.binden(32,1,32);
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('G0 derselbe Text bei allen', pg_temp.gr(20,'21:j,22:j,23:j,24:n,25:o','Alle geübt')||' '||pg_temp.termine(20), 'PT409:NOTIZ_GRUPPENTEXT confirmed,confirmed,confirmed,confirmed,confirmed,confirmed');
SELECT pg_temp.fall('G1 Kind fehlt in der Liste', pg_temp.gr(20,'21:j,22:j,23:j,24:n'), 'PT409:TEILNEHMER_GEAENDERT');
SELECT pg_temp.fall('G2 Kind ohne Einheit nur ausdrücklich, mit Termin-ID', pg_temp.gr(20,'21:j,22:j,23:j,24:n,25:j'), 'PT409:KEINE_SITZUNG:25');
SELECT pg_temp.fall('G3 alles zurückgerollt', pg_temp.termine(20)||(SELECT count(*) FROM public.prescription_sessions WHERE prescription_id=pg_temp.v(21) AND status='done'), 'confirmed,confirmed,confirmed,confirmed,confirmed,confirmed0');
SELECT pg_temp.fall('G4 Einheit vorhanden, aber ohne_einheit', pg_temp.gr(20,'21:o,22:j,23:j,24:n,25:o'), 'PT409:EINHEIT_VORHANDEN:21');
SELECT pg_temp.fall('G5 5 Kinder, eines fehlt', pg_temp.gr(20,'21:j,22:j,23:j,24:n,25:o'), '4/3/0');
SELECT pg_temp.fall('G6 Status', pg_temp.termine(20), 'completed,completed,completed,completed,no_show,completed');
SELECT pg_temp.fall('G7 Zahl je Einheit', pg_temp.zahl(20), '4,4,4');
SELECT pg_temp.fall('G8 je Person ein eigener Eintrag, keiner am Kopf oder am fehlenden Kind', pg_temp.no(21)||' '||pg_temp.no(22)||' '||pg_temp.no(23)||' '||pg_temp.no(24)||' '||pg_temp.no(20), 'Notiz 21/1/c/21/21 Notiz 22/1/c/22/22 Notiz 23/1/c/23/23 nichts nichts');
SELECT pg_temp.fall('G9 Einheit des fehlenden Kindes frei', (SELECT count(*)::text FROM public.prescription_sessions WHERE prescription_id=pg_temp.v(24) AND status='planned' AND booking_id IS NULL), '3');
SELECT pg_temp.fall('G10 Wiederholung ändert nichts', pg_temp.gr(20,'')||' '||pg_temp.zahl(20), '4/0/0 4,4,4');
SELECT pg_temp.fall('G11 einzelnes Kind geht nicht zurück', pg_temp.zu(22), 'PT409:GRUPPE_GANZ');
SELECT pg_temp.fall('G12 Vorschau ganze Gruppe schreibt nicht', pg_temp.gz(20,true)||' '||pg_temp.zahl(20), '4/0 4,4,4');
SELECT pg_temp.fall('G13 Therapeut an älterem Tag', pg_temp.gz(20,false,'c'), 'PT403:NUR_INHABER');
SELECT pg_temp.fall('G14 ohne Grund', pg_temp.gz(20,false,'a',NULL), 'PT409:GRUND');
SELECT pg_temp.fall('G15 ganze Gruppe zurück', pg_temp.gz(20)||' '||pg_temp.termine(20)||' '||pg_temp.zahl(20), '4/0 confirmed,confirmed,confirmed,confirmed,no_show,confirmed -,-,-');
SELECT pg_temp.fall('G16 Protokoll für Kopf und jedes Kind', (SELECT count(*)::text FROM public.booking_status_korrekturen WHERE grund LIKE '%zurückgenommen%' AND booking_id IN (pg_temp.b(20),pg_temp.b(21),pg_temp.b(22),pg_temp.b(23),pg_temp.b(25))), '5');
SELECT pg_temp.fall('G17 neu: ein Kind war doch nicht da', pg_temp.gr(20,'21:j,22:n,23:j,25:o')||' '||pg_temp.zahl(20), '3/2/0 3,3');
RESET ROLE;
SELECT pg_temp.fall('G18 Rechnung für Kind 21', pg_temp.q(format('UPDATE public.prescriptions SET belegnummer=''TSR-1'', status=''billed'' WHERE id=%L',pg_temp.v(21))), 'ok1');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('G19a Rücknahme lässt abgerechnetes Kind stehen', pg_temp.gz(20)||' '||pg_temp.termine(20)||' '||pg_temp.zahl(20), '2/1 confirmed,completed,no_show,confirmed,no_show,confirmed 3,-');
SELECT pg_temp.fall('G19b Abweichung wird gemeldet, abgerechnete Zahl bleibt', pg_temp.gr(20,'23:j,25:n')||' '||pg_temp.zahl(20), '2/1/1 3,2');
SELECT pg_temp.fall('G19c abgerechnetes Kind selbst gesperrt', pg_temp.zu(21), 'PT409:GRUPPE_GANZ');
SELECT pg_temp.fall('G19 niemand da', pg_temp.gr(30,'31:n,32:n')||' '||pg_temp.termine(30), '0/0/0 no_show,no_show,no_show');
SELECT pg_temp.fall('G23 „Doch behandelt“ danach, Gruppe neu zählen', pg_temp.q(format('UPDATE public.bookings SET status=''completed'', no_show=false WHERE id=%L',pg_temp.b(31)))||' '||pg_temp.gr(30,'')||' '||pg_temp.termine(30), 'ok1 1/0/0 completed,completed,no_show');
RESET ROLE;
SELECT pg_temp.rx(131,'stimme'), pg_temp.rx(132,'stimme'), pg_temp.rx(141,'stimme'), pg_temp.termin(130,221,NULL,true), pg_temp.termin(140,222,NULL,true);
SELECT pg_temp.termin(131,221,130), pg_temp.termin(132,221,130), pg_temp.termin(141,222,140);
SELECT pg_temp.binden(131,1,131), pg_temp.binden(132,1,132), pg_temp.binden(141,1,141);
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('G24 Kopf direkt erledigt, Kind offen: kein Abschluss, keine Zahl', pg_temp.q(format('UPDATE public.bookings SET status=''completed'' WHERE id=%L',pg_temp.b(140)))||' '||pg_temp.gr(140,'')||' '||pg_temp.zahl(140), 'ok1 PT409:TEILNEHMER_GEAENDERT -');
SELECT pg_temp.fall('G25 direkt nach dem Abschluss, gleiche Transaktion: Zahl ändern', pg_temp.gr(130,'131:j,132:j')||' '||pg_temp.q(format('UPDATE public.prescription_sessions SET gruppe_teilnehmer=5 WHERE booking_id=%L',pg_temp.b(131)))||' '||pg_temp.zahl(130), '2/2/0 PT409:GRUPPE_FEST 2,2');
SELECT set_config('praxura.gruppe',pg_temp.b(130)::text,true);
SELECT pg_temp.fall('G26 falsche Zahl selbst mit gesetztem Ausweis', pg_temp.q(format('UPDATE public.prescription_sessions SET gruppe_teilnehmer=5 WHERE booking_id=%L',pg_temp.b(131)))||' '||pg_temp.zahl(130), 'PT409:GRUPPE_FEST 2,2');
SELECT set_config('praxura.gruppe','',true);
RESET ROLE;
INSERT INTO public.invoices(owner_id,patient_name,prescription_id,status,line_items) VALUES ('96000000-0000-4000-8000-00000000000a','TSR Synthetisch',pg_temp.v(131),'sent','[]');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('G27 Privatrechnung für ein Kind: Kind und Zahl bleiben', pg_temp.gz(130)||' '||pg_temp.termine(130)||' '||pg_temp.zahl(130), '1/1 confirmed,completed,confirmed 2,-');
SELECT pg_temp.fall('G20 kein Gruppenkopf', pg_temp.gr(5,''), 'PT409:KEINE_GRUPPE');
SELECT pg_temp.fall('G21 defekte Liste', pg_temp.w(format('SELECT public.gruppe_abschliessen(%L,now(),''[{"booking_id":"x","erschienen":true}]'')',pg_temp.b(20))), 'PT409:TEILNEHMER_UNGUELTIG');
-- Teilnehmer ohne Einheit mit Notiz: 161 mit Patient am Termin, 162 ohne
RESET ROLE; SELECT pg_temp.rx(161,'stimme'), pg_temp.termin(160,310,NULL,true), pg_temp.termin(161,310,160), pg_temp.termin(162,310,160);
UPDATE public.bookings SET lead_id=pg_temp.l(161) WHERE id=pg_temp.b(161);
SELECT pg_temp.als('d'); SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('G28 ohne Einheit, ohne Recht notes: angehalten', pg_temp.gr(160,'161:p,162:o'), 'PT409:NOTIZ_NICHT_SPEICHERBAR:61');
SELECT pg_temp.als('c');
SELECT pg_temp.fall('G29 ohne Einheit und ohne Patient: angehalten, alles offen', pg_temp.gr(160,'161:p,162:p')||' '||pg_temp.termine(160)||' '||pg_temp.no(161), 'PT409:NOTIZ_NICHT_SPEICHERBAR:62 confirmed,confirmed,confirmed nichts');
SELECT pg_temp.fall('G30 ohne Einheit mit Patient: eigener Eintrag', pg_temp.gr(160,'161:p,162:o')||' '||pg_temp.no(161), '2/0/0 Notiz 161/1/c/161/-');
RESET ROLE; SELECT pg_temp.als('b'); SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('G22 fremde Praxis', pg_temp.w(format('SELECT public.gruppe_abschliessen(%L,now(),''[]'')',pg_temp.b(20))), 'PT404:TERMIN_FEHLT');
RESET ROLE; SELECT pg_temp.als('c');

-- ── 4. Unterbrechung ──
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('U1 eintragen, Verfasser gesetzt', pg_temp.q(format('INSERT INTO public.prescription_unterbrechungen(prescription_id,von,bis,grund,dokumentiert_von) VALUES (%L,''2026-01-01'',''2026-01-20'',''K'',%L)',pg_temp.v(1),'96000000-0000-4000-8000-00000000000b'))||pg_temp.w('SELECT max(right(dokumentiert_von::text,1)) FROM public.prescription_unterbrechungen'), 'ok1c');
SELECT pg_temp.fall('U2 Grund X', left(pg_temp.q(format('INSERT INTO public.prescription_unterbrechungen(prescription_id,von,bis,grund) VALUES (%L,''2026-02-01'',''2026-02-20'',''X'')',pg_temp.v(1))),5), '23514');
SELECT pg_temp.fall('U3 bis vor von', left(pg_temp.q(format('INSERT INTO public.prescription_unterbrechungen(prescription_id,von,bis,grund) VALUES (%L,''2026-02-01'',''2026-02-01'',''K'')',pg_temp.v(1))),5), '23514');
SELECT pg_temp.fall('U5 Grund U: Logo nein, Ergo ja', pg_temp.q(format('INSERT INTO public.prescription_unterbrechungen(prescription_id,von,bis,grund) VALUES (%L,''2026-02-01'',''2026-02-20'',''U'')',pg_temp.v(1)))||' '||pg_temp.q(format('INSERT INTO public.prescription_unterbrechungen(prescription_id,von,bis,grund) VALUES (%L,''2026-02-01'',''2026-02-20'',''U'')',pg_temp.v(2))), 'PT409:GRUND_NUR_ERGO ok1');
SELECT pg_temp.fall('U4 Client ändert nicht', left(pg_temp.q('UPDATE public.prescription_unterbrechungen SET grund=''F'''),5), '42501');
RESET ROLE;

-- ── Festschreibung ──
SELECT pg_temp.fall('F1 Rechnung für Verordnung 1', pg_temp.q(format('UPDATE public.prescriptions SET belegnummer=''TSR-2'', status=''billed'' WHERE id=%L',pg_temp.v(1))), 'ok1');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('F2 Diagnostiktermin nicht zurücknehmbar', pg_temp.zu(1), 'PT409:ABGERECHNET');
SELECT pg_temp.fall('F3 Status fest', pg_temp.q(format('UPDATE public.prescription_diagnostik SET status=''planned'', done_at=NULL WHERE id=%L',pg_temp.d(1))), 'PT409:ABGERECHNET');
SELECT pg_temp.fall('F4 Nachtrag nach der Abrechnung', pg_temp.en(1,1,'Nachtrag 2'), 'ok1');
SELECT pg_temp.fall('F5 keine neue Diagnostik', pg_temp.q(format('INSERT INTO public.prescription_diagnostik(prescription_id,art) VALUES (%L,''bedarf'')',pg_temp.v(1))), 'PT409:ABGERECHNET');
SELECT pg_temp.fall('F6 Unterbrechung fest', pg_temp.q(format('DELETE FROM public.prescription_unterbrechungen WHERE prescription_id=%L',pg_temp.v(1))), 'PT409:ABGERECHNET');
RESET ROLE;

-- ── Deckel ──
SELECT pg_temp.rx(6,'stimme',4,'[{"einheiten":4,"einheiten_zulaessig":2}]'), pg_temp.binden(6,1,5), pg_temp.binden(6,2,6);
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('M1 zulässig 2 von 4: nach 2 fertig', pg_temp.ab(5)||pg_temp.ab(6)||pg_temp.vo(6), 'okokcompleted/bereit/25');
SELECT pg_temp.fall('M2 Client hebt die zulässige Menge an', left(pg_temp.q(format('UPDATE public.prescriptions SET heilmittel_items=''[{"einheiten":12,"einheiten_zulaessig":12}]'' WHERE id=%L',pg_temp.v(4))),5), '42501');
SELECT pg_temp.fall('M3 Client setzt geänderte Frequenz', left(pg_temp.q(format('UPDATE public.prescriptions SET frequenz_geaendert=''1x'', frequenz_geaendert_am=''2026-01-01'' WHERE id=%L',pg_temp.v(4))),5), '42501');
RESET ROLE; SET LOCAL ROLE service_role;
SELECT pg_temp.fall('M4 Backend setzt beides', pg_temp.q(format('UPDATE public.prescriptions SET frequenz_geaendert=''1x'', frequenz_geaendert_am=''2026-01-01'' WHERE id=%L',pg_temp.v(4))), 'ok1');
SELECT pg_temp.fall('M5 Datum fehlt', left(pg_temp.q(format('UPDATE public.prescriptions SET frequenz_geaendert_am=NULL WHERE id=%L',pg_temp.v(4))),5), '23514');
SELECT pg_temp.q(format('UPDATE public.prescriptions SET belegnummer=''TSR-4'' WHERE id=%L',pg_temp.v(4)));
SELECT pg_temp.fall('M6 nach der Rechnung fest, auch für das Backend', left(pg_temp.q(format('UPDATE public.prescriptions SET frequenz_geaendert=''2x'' WHERE id=%L',pg_temp.v(4))),5), 'P0001');
RESET ROLE;

-- ── Sicherheitsauflagen ──
-- S1 (P1): erbrachte oder dokumentierte Einheiten
SELECT pg_temp.rx(60,'stimme'), pg_temp.termin(60,40), pg_temp.termin(61,41), pg_temp.termin(62,42), pg_temp.binden(60,1,60);
SET LOCAL ROLE authenticated;
SELECT pg_temp.ab(60,'Notiz');
SELECT pg_temp.fall('S1a erbrachte Einheit umhängen', pg_temp.q(format('UPDATE public.prescription_sessions SET prescription_id=%L, session_number=99 WHERE booking_id=%L',pg_temp.v(6),pg_temp.b(60))), '42501:DOKUMENTATION_UNVERAENDERBAR');
SELECT pg_temp.fall('S1b geplante Einheit mit alter Notiz löschen, leere geplante schon', pg_temp.q(format('UPDATE public.prescription_sessions SET notes=''alt'' WHERE prescription_id=%L AND session_number=2',pg_temp.v(60)))||' '||pg_temp.q(format('DELETE FROM public.prescription_sessions WHERE prescription_id=%L AND session_number=2',pg_temp.v(60)))||' '||pg_temp.q(format('DELETE FROM public.prescription_sessions WHERE prescription_id=%L AND session_number=3',pg_temp.v(60))), 'ok1 42501:DOKUMENTATION_UNLOESCHBAR ok1');
SELECT pg_temp.fall('S1d erbrachte Einheit ohne Notiz', pg_temp.q(format('DELETE FROM public.prescription_sessions WHERE booking_id=%L AND status=''done''',pg_temp.b(4))), '42501:DOKUMENTATION_UNLOESCHBAR');
SELECT pg_temp.q(format('INSERT INTO public.prescription_diagnostik(id,prescription_id,booking_id,art) VALUES (%L,%L,%L,''bedarf'')',pg_temp.d(60),pg_temp.v(60),pg_temp.b(61)));
SELECT pg_temp.ab(61,'Befund');
SELECT pg_temp.zu(61);
SELECT pg_temp.fall('S1e Diagnostik öffnen und löschen: Eintrag bleibt', pg_temp.q(format('DELETE FROM public.prescription_diagnostik WHERE id=%L',pg_temp.d(60)))||' '||pg_temp.no(61), 'ok1 Befund/1/c/60/60');

-- S2 (P2): Teilnehmerzahl, Einheit 21 ist abgerechnet (Zahl 3), Einheit 23 nicht (Zahl 2)
CREATE FUNCTION pg_temp.ps(n int, p_set text) RETURNS text LANGUAGE sql AS $$ SELECT pg_temp.q(format('UPDATE public.prescription_sessions SET %s WHERE prescription_id=%L AND session_number=1', p_set, pg_temp.v(n))) $$;
SELECT pg_temp.fall('S2a Zahl direkt ändern', pg_temp.ps(21,'gruppe_teilnehmer=2')||' '||pg_temp.ps(23,'gruppe_teilnehmer=5'), 'PT409:ABGERECHNET PT409:GRUPPE_FEST');
SELECT pg_temp.fall('S2b über booking_id', pg_temp.ps(21,'booking_id=NULL')||' '||pg_temp.ps(23,'booking_id=NULL'), 'PT409:GRUPPE_FEST PT409:GRUPPE_FEST');
SELECT pg_temp.fall('S2c über status', pg_temp.ps(21,'status=''planned''')||' '||pg_temp.ps(23,'status=''planned'''), 'PT409:GRUPPE_FEST PT409:GRUPPE_FEST');
SELECT pg_temp.fall('S2d Zahl an Einzeltermin erfinden', pg_temp.ps(3,'gruppe_teilnehmer=1'), 'PT409:GRUPPE_FEST');
RESET ROLE; SET LOCAL ROLE service_role;
SELECT pg_temp.fall('S2f auch das Backend ändert die abgerechnete Zahl nicht', pg_temp.ps(21,'gruppe_teilnehmer=2'), 'PT409:ABGERECHNET');
RESET ROLE;

-- S3 (P3): Kopf 70 direkt erledigt, während Kinder offen sind; später Kind umhängen
SELECT pg_temp.rx(70+n,'stimme') FROM generate_series(1,3) n;
SELECT pg_temp.termin(70,10,NULL,true);
SELECT pg_temp.termin(70+n,10,70) FROM generate_series(1,3) n;
SELECT pg_temp.binden(70+n,1,70+n) FROM generate_series(1,3) n;
SET LOCAL ROLE authenticated;
SELECT pg_temp.ab(71);
SELECT pg_temp.fall('S3a Kopf vorab erledigt: keine Zahl', pg_temp.q(format('UPDATE public.bookings SET status=''completed'' WHERE id=%L',pg_temp.b(70)))||' '||pg_temp.zahl(70), 'ok1 -,-,-');
SELECT pg_temp.fall('S3b Abschluss verlangt trotzdem alle offenen Kinder', pg_temp.gr(70,'72:j'), 'PT409:TEILNEHMER_GEAENDERT');
SELECT pg_temp.fall('S3c mit allen Kindern', pg_temp.gr(70,'72:j,73:j')||' '||pg_temp.zahl(70), '3/2/0 3,3,3');
SELECT pg_temp.fall('S2e Kind-Termin oder Kopf löschen', pg_temp.q(format('DELETE FROM public.bookings WHERE id=%L',pg_temp.b(72)))||' '||pg_temp.q(format('DELETE FROM public.bookings WHERE id=%L',pg_temp.b(70))), 'PT409:GRUPPE_FEST PT409:GRUPPE_FEST');
SELECT pg_temp.fall('S3d Kind nachträglich gelöst: Zahl bleibt', pg_temp.q(format('UPDATE public.bookings SET group_parent_id=NULL WHERE id=%L',pg_temp.b(73)))||' '||pg_temp.w(format('SELECT gruppe_teilnehmer FROM public.prescription_sessions WHERE booking_id=%L',pg_temp.b(71))), 'ok1 3');
SELECT pg_temp.fall('S3e danach neu zählen nur über Rücknahme', pg_temp.gr(70,''), 'PT409:GRUPPE_GEAENDERT');
RESET ROLE; SELECT pg_temp.als('b'); SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('S3f fremde Praxis hängt Termin an die Gruppe', left(pg_temp.q(format('INSERT INTO public.bookings(owner_id,user_id,start_time,end_time,customer_name,status,group_parent_id) VALUES (%L,%L,pg_temp.t0(),pg_temp.t0()+interval ''1 minute'',''X'',''cancelled'',%L)','96000000-0000-4000-8000-00000000000b','96000000-0000-4000-8000-00000000000b',pg_temp.b(70))),5), '23514');
SELECT pg_temp.fall('S3g fremde Praxis nimmt Gruppe zurück', pg_temp.w(format('SELECT public.gruppe_zuruecknehmen(%L,now(),''abc'',false)',pg_temp.b(70))), 'PT404:TERMIN_FEHLT');
RESET ROLE; SELECT pg_temp.als('c');

-- S4 (P4): Diagnostik direkt aus dem Browser
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('S4a erbracht ohne Termin', pg_temp.q(format('INSERT INTO public.prescription_diagnostik(prescription_id,art,status,done_at) VALUES (%L,''erst'',''done'',now())',pg_temp.v(60))), 'PT409:TERMIN_FEHLT');
RESET ROLE; SELECT pg_temp.termin(63,-3); SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('S4b erbracht in der Zukunft', pg_temp.q(format('INSERT INTO public.prescription_diagnostik(prescription_id,booking_id,art,status,done_at) SELECT %L,id,''erst'',''done'',start_time FROM public.bookings WHERE id=%L',pg_temp.v(60),pg_temp.b(63))), 'PT409:TERMIN_FEHLT');
SELECT pg_temp.fall('S4c anderes Datum als der Termin', pg_temp.q(format('INSERT INTO public.prescription_diagnostik(prescription_id,booking_id,art,status,done_at) SELECT %L,id,''erst'',''done'',start_time-interval ''1 day'' FROM public.bookings WHERE id=%L',pg_temp.v(60),pg_temp.b(62))), 'PT409:TERMIN_FEHLT');
SELECT pg_temp.q(format('INSERT INTO public.prescription_diagnostik(id,prescription_id,booking_id,art) VALUES (%L,%L,%L,''erst'')',pg_temp.d(61),pg_temp.v(60),pg_temp.b(62)));
SELECT pg_temp.ab(62);
RESET ROLE;
INSERT INTO public.invoices(owner_id,patient_name,prescription_id,status,line_items)
  SELECT '96000000-0000-4000-8000-00000000000a','TSR Synthetisch',pg_temp.v(60),'sent','[]';
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('S4d nach Privatrechnung gesperrt', pg_temp.q(format('UPDATE public.prescription_diagnostik SET status=''planned'', done_at=NULL WHERE id=%L',pg_temp.d(61))), 'PT409:RECHNUNG');
SELECT pg_temp.fall('S4e Termin mit erbrachter Diagnostik löschen', pg_temp.q(format('DELETE FROM public.bookings WHERE id=%L',pg_temp.b(62))), '42501:DOKUMENTATION_UNLOESCHBAR');
RESET ROLE;

-- S5 (P5): Leistungen Blanko-Ergo
SELECT pg_temp.rx(80,'ergo',NULL,'[{"code":"54105"},{"code":"54104"}]'), pg_temp.rx(81,'physio',NULL);
UPDATE public.prescriptions SET is_blanko=true WHERE id IN (pg_temp.v(80),pg_temp.v(81));
SELECT pg_temp.termin(80+n,60+n) FROM generate_series(0,4) n;
INSERT INTO public.prescription_sessions(prescription_id,session_number,booking_id) SELECT pg_temp.v(80),n+1,pg_temp.b(80+n) FROM generate_series(0,2) n;
INSERT INTO public.prescription_sessions(prescription_id,session_number,booking_id,heilmittel_index) VALUES (pg_temp.v(80),4,pg_temp.b(82),1), (pg_temp.v(81),1,pg_temp.b(83),0), (pg_temp.v(2),9,pg_temp.b(84),0);
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('S5a gültig, Verordnung bleibt offen (Blanko nie fertig)', pg_temp.ab(80,NULL,'[{"heilmittel_index":0,"intervalle":3,"vor_nachbereitung":true},{"heilmittel_index":1,"intervalle":2}]')||pg_temp.vo(80), 'okin_therapy/-/60');
SELECT pg_temp.fall('S5b gleicher Aufruf noch einmal', pg_temp.ab(80,NULL,'[{"heilmittel_index":0,"intervalle":3,"vor_nachbereitung":true},{"heilmittel_index":1,"intervalle":2}]'), 'ok');
SELECT pg_temp.fall('S5c nach dem Abschluss ändern', pg_temp.q(format('UPDATE public.prescription_sessions SET leistungen=''[{"heilmittel_index":0,"intervalle":12}]'' WHERE booking_id=%L',pg_temp.b(80))), 'PT409:LEISTUNGEN_FEST');
SELECT pg_temp.fall('S5d Betrag oder Position vom Client', pg_temp.ab(81,NULL,'[{"heilmittel_index":0,"intervalle":3,"betrag":99}]')||' '||pg_temp.q(format('UPDATE public.prescription_sessions SET status=''done'', done_at=now(), leistungen=''[{"heilmittel_index":0,"intervalle":3,"positionsnummer":"54105"}]'' WHERE booking_id=%L',pg_temp.b(81))), 'PT409:LEISTUNGEN_UNGUELTIG PT409:LEISTUNGEN_UNGUELTIG');
SELECT pg_temp.fall('S5e nicht verordnetes Heilmittel, doppelt, 13 Intervalle', pg_temp.ab(81,NULL,'[{"heilmittel_index":2,"intervalle":3}]')||' '||pg_temp.ab(81,NULL,'[{"heilmittel_index":0,"intervalle":2},{"heilmittel_index":0,"intervalle":2}]')||' '||pg_temp.ab(81,NULL,'[{"heilmittel_index":0,"intervalle":13}]'), 'PT409:LEISTUNGEN_UNGUELTIG PT409:LEISTUNGEN_UNGUELTIG PT409:LEISTUNGEN_UNGUELTIG');
SELECT pg_temp.fall('S5f zwei Einheiten am Termin, Funktion und direkt', pg_temp.ab(82,NULL,'[{"heilmittel_index":0,"intervalle":3}]')||' '||pg_temp.q(format('UPDATE public.prescription_sessions SET status=''done'', done_at=now(), leistungen=''[{"heilmittel_index":0,"intervalle":3}]'' WHERE prescription_id=%L AND session_number=4',pg_temp.v(80))), 'PT409:LEISTUNGEN_MEHRDEUTIG PT409:LEISTUNGEN_MEHRDEUTIG');
SELECT pg_temp.fall('S5g Physio-Blanko und Ergo ohne Blanko', pg_temp.ab(83,NULL,'[{"heilmittel_index":0,"intervalle":3}]')||' '||pg_temp.ab(84,NULL,'[{"heilmittel_index":0,"intervalle":3}]'), 'PT409:LEISTUNGEN_BEREICH PT409:LEISTUNGEN_BEREICH');
SELECT pg_temp.fall('S5h Rücknahme leert die Leistungen', pg_temp.zu(80)||pg_temp.w(format('SELECT coalesce(leistungen::text,''leer'') FROM public.prescription_sessions WHERE booking_id=%L',pg_temp.b(80))), 'okleer');
SELECT pg_temp.fall('S5i Physio-Blanko wie bisher (sofort bereit, GO offen)', pg_temp.ab(83)||pg_temp.vo(81), 'okcompleted/bereit/63');
RESET ROLE;
-- E1: abgerechnete Leistungen. 101 Kassenbeleg, 102 Abrechnung, 103 extern, 104 billed, 105 Rechnung ohne Sitzungsbezug,
-- 106 Teilrechnung nur über Einheit 1, 107 nicht abgerechnet. Einheit 1 erbracht mit 2 Intervallen, Einheit 2 noch geplant.
SELECT pg_temp.rx(n,'ergo',NULL,'[{"code":"54105"},{"code":"54104"}]') FROM generate_series(101,107) n;
UPDATE public.prescriptions SET is_blanko=true WHERE id IN (SELECT pg_temp.v(n) FROM generate_series(101,107) n);
SELECT pg_temp.termin(n,100+n), pg_temp.termin(n+10,100+n+10) FROM generate_series(101,107) n;
SELECT pg_temp.termin(127,230);
INSERT INTO public.prescription_sessions(prescription_id,session_number,booking_id) SELECT pg_temp.v(n),1,pg_temp.b(n) FROM generate_series(101,107) n
  UNION ALL SELECT pg_temp.v(n),2,pg_temp.b(n+10) FROM generate_series(101,107) n UNION ALL SELECT pg_temp.v(107),3,pg_temp.b(127);
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('S5j sieben Einheiten mit 2 Intervallen erbracht', (SELECT string_agg(pg_temp.ab(n,NULL,'[{"heilmittel_index":0,"intervalle":2}]'),',' ORDER BY n) FROM generate_series(101,107) n), 'ok,ok,ok,ok,ok,ok,ok');
RESET ROLE;
INSERT INTO public.abrechnung(id,owner_id,kostentraeger_ik,status) VALUES ('96400000-0000-4000-8000-000000000009','96000000-0000-4000-8000-00000000000a','109519005','erstellt');
UPDATE public.prescriptions SET belegnummer='TSR-101' WHERE id=pg_temp.v(101);
UPDATE public.prescriptions SET abrechnung_id='96400000-0000-4000-8000-000000000009' WHERE id=pg_temp.v(102);
UPDATE public.prescriptions SET extern_abgerechnet_am=now() WHERE id=pg_temp.v(103);
UPDATE public.prescriptions SET status='billed' WHERE id=pg_temp.v(104);
INSERT INTO public.invoices(owner_id,patient_name,prescription_id,status,line_items) VALUES
  ('96000000-0000-4000-8000-00000000000a','TSR Synthetisch',pg_temp.v(105),'sent','[]'),
  ('96000000-0000-4000-8000-00000000000a','TSR Synthetisch',pg_temp.v(106),'paid',(SELECT jsonb_build_array(jsonb_build_object('sitzung_ids',jsonb_build_array(id))) FROM public.prescription_sessions WHERE booking_id=pg_temp.b(106)));
CREATE FUNCTION pg_temp.e1(n int, p_set text) RETURNS text LANGUAGE sql AS
  $$ SELECT pg_temp.q(format('UPDATE public.prescription_sessions SET %s WHERE booking_id=%L',p_set,pg_temp.b(n))) $$;
CREATE FUNCTION pg_temp.li(n int) RETURNS text LANGUAGE sql VOLATILE AS
  $$ SELECT coalesce(string_agg(coalesce(leistungen->0->>'intervalle','leer'),','),'weg') FROM public.prescription_sessions WHERE booking_id=pg_temp.b(n) $$;
SELECT pg_temp.als('c'); SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('S5k Teamkonto sieht keine Rechnung (Prüfung läuft trotzdem)', (SELECT count(*)::text FROM public.invoices), '0');
SELECT pg_temp.fall('S5l E1 zurück auf geplant: '||x.art, pg_temp.e1(x.n,'status=''planned''')||' '||pg_temp.li(x.n), x.soll||' 2')
  FROM (VALUES (101,'Kassenbeleg','PT409:ABGERECHNET'),(102,'Abrechnung','PT409:ABGERECHNET'),(103,'extern','PT409:ABGERECHNET'),(104,'billed','PT409:ABGERECHNET'),
    (105,'Privatrechnung','PT409:RECHNUNG'),(106,'Teilrechnung','PT409:RECHNUNG')) x(n,art,soll) ORDER BY x.n;
SELECT pg_temp.fall('S5m E1 auf abgesagt: extern und Privatrechnung', pg_temp.e1(103,'status=''cancelled''')||' '||pg_temp.e1(105,'status=''cancelled''')||' '||pg_temp.li(103)||pg_temp.li(105), 'PT409:ABGERECHNET PT409:RECHNUNG 22');
SELECT pg_temp.fall('S5n E1 zurück und Termin im selben Schritt lösen', pg_temp.e1(105,'status=''planned'', booking_id=NULL')||' '||pg_temp.li(105), 'PT409:RECHNUNG 2');
SELECT pg_temp.fall('S5o E1 neu eintragen mit 12: '||x.art, pg_temp.e1(x.n+10,'status=''done'', done_at=now(), leistungen=''[{"heilmittel_index":0,"intervalle":12}]''')||' '||pg_temp.li(x.n+10), x.soll||' leer')
  FROM (VALUES (101,'Kassenbeleg','PT409:ABGERECHNET'),(102,'Abrechnung','PT409:ABGERECHNET'),(103,'extern','PT409:ABGERECHNET'),(104,'billed','PT409:ABGERECHNET'),
    (105,'Privatrechnung','PT409:RECHNUNG')) x(n,art,soll) ORDER BY x.n;
SELECT pg_temp.fall('S5p E1 neu eintragen über die Funktion: extern, Privatrechnung', pg_temp.ab(113,NULL,'[{"heilmittel_index":0,"intervalle":12}]')||' '||pg_temp.ab(115,NULL,'[{"heilmittel_index":0,"intervalle":12}]'), 'PT409:ABGERECHNET PT409:RECHNUNG');
SELECT pg_temp.fall('S5q Teilrechnung über Einheit 1 sperrt Einheit 2 nicht', pg_temp.ab(116,NULL,'[{"heilmittel_index":0,"intervalle":4}]')||' '||pg_temp.li(116), 'ok 4');
RESET ROLE;
SELECT pg_temp.q(format('UPDATE public.prescription_sessions SET status=''planned'', done_at=NULL WHERE booking_id=%L',pg_temp.b(106)));
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('S5r berechnete Einheit steht auf geplant: andere Werte abgelehnt', pg_temp.li(106)||' '||pg_temp.e1(106,'status=''done'', done_at=now(), leistungen=''[{"heilmittel_index":0,"intervalle":12}]'''), 'leer PT409:RECHNUNG');
SELECT pg_temp.fall('S5s nicht abgerechnet: zurück und neu geht weiter', pg_temp.zu(107)||' '||pg_temp.li(107)||' '||pg_temp.ab(107,NULL,'[{"heilmittel_index":0,"intervalle":5}]')||' '||pg_temp.li(107), 'ok leer ok 5');
RESET ROLE; SELECT pg_temp.als('b'); SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('S5t fremde Praxis hängt keine Leistungen an', pg_temp.q(format('INSERT INTO public.prescription_sessions(prescription_id,session_number,status,done_at,leistungen) VALUES (%L,9,''done'',now(),''[{"heilmittel_index":0,"intervalle":2}]'')',pg_temp.v(107))), 'PT409:VERORDNUNG_FEHLT');
RESET ROLE; SELECT pg_temp.als('c'); SET LOCAL ROLE service_role;
SELECT pg_temp.fall('S5u Backend leert abgerechnete Kassenleistungen auch nicht', pg_temp.e1(101,'status=''planned''')||' '||pg_temp.e1(103,'status=''planned'''), 'PT409:ABGERECHNET PT409:ABGERECHNET');
RESET ROLE; SET LOCAL ROLE authenticated;
-- Intervalle je Termin (gkv-302): 2 bis 12 über alle Heilmittel, Vor-/Nachbereitung 0 oder 1 zusätzlich, 0 je Eintrag erlaubt.
SELECT pg_temp.fall('S5v Intervalle abgelehnt: '||x.art, pg_temp.ab(117,NULL,x.l::jsonb), 'PT409:LEISTUNGEN_UNGUELTIG')
  FROM (VALUES (1,'nur 0','[{"heilmittel_index":0,"intervalle":0}]'),(2,'0 und 1','[{"heilmittel_index":0,"intervalle":0},{"heilmittel_index":1,"intervalle":1}]'),
    (3,'0 und 1 mit Vorbereitung','[{"heilmittel_index":0,"intervalle":0},{"heilmittel_index":1,"intervalle":1,"vor_nachbereitung":true}]'),
    (4,'12 und 1','[{"heilmittel_index":0,"intervalle":12},{"heilmittel_index":1,"intervalle":1}]'),
    (5,'Vorbereitung zweimal','[{"heilmittel_index":0,"intervalle":2,"vor_nachbereitung":true},{"heilmittel_index":1,"intervalle":2,"vor_nachbereitung":true}]'),
    (6,'leere Liste','[]')) x(nr,art,l) ORDER BY x.nr;
SELECT pg_temp.fall('S5w Schiene ohne Intervall neben 2 Intervallen', pg_temp.ab(117,NULL,'[{"heilmittel_index":1,"intervalle":0},{"heilmittel_index":0,"intervalle":2}]')||' '||pg_temp.li(117), 'ok 0');
SELECT pg_temp.fall('S5x 12 Intervalle und Vor-/Nachbereitung', pg_temp.ab(127,NULL,'[{"heilmittel_index":0,"intervalle":12,"vor_nachbereitung":true}]')||' '||pg_temp.li(127), 'ok 12');
RESET ROLE;

-- S6 (P6): Suche der DSGVO-Löschung findet zurückgenommene, dokumentierte Einheiten
SELECT pg_temp.rx(90,'stimme'), pg_temp.rx(91,'stimme'), pg_temp.termin(90,70), pg_temp.binden(90,1,90);
SET LOCAL ROLE authenticated;
SELECT pg_temp.ab(90,'Verlauf'), pg_temp.zu(90);
RESET ROLE; SET LOCAL ROLE service_role;
SELECT pg_temp.fall('S6a heutige Suche (nur erledigt) übersieht sie', (SELECT count(*)::text FROM public.prescription_sessions WHERE prescription_id=pg_temp.v(90) AND status='done'), '0');
SELECT pg_temp.fall('S6b Suche von main (behandlungsnotizen) findet sie, die unbehandelte nicht', (SELECT string_agg(DISTINCT right(prescription_id::text,2),',') FROM public.behandlungsnotizen WHERE prescription_id IN (pg_temp.v(90),pg_temp.v(91))), '90');
RESET ROLE;

-- S7 (P7 und V1): Liste der DEFINER-Funktionen; Client löscht behandelte Verordnung weiterhin nicht
SELECT pg_temp.fall('S7a DEFINER unter den neuen Funktionen', (SELECT string_agg(p.proname,',' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prosecdef
  AND (p.proname LIKE 'gruppe\_%' OR p.proname LIKE 'sitzung\_%' OR p.proname LIKE 'prescription\_%' OR p.proname='heilmittel_sitzungen')), 'prescription_sessions_leistungen_pruefen,sitzung_ruecknahme_sperre');
SELECT pg_temp.fall('S7c davon für Clients aufrufbar', (SELECT string_agg(proname::text,',' ORDER BY proname) FROM pg_proc WHERE pronamespace='public'::regnamespace AND prosecdef AND (proname LIKE 'sitzung\_%' OR proname LIKE 'prescription\_sessions\_%') AND has_function_privilege('authenticated',oid,'EXECUTE')), 'sitzung_ruecknahme_sperre');
SELECT pg_temp.fall('S7d nichts davon ohne Anmeldung', (SELECT count(*)::text FROM pg_proc WHERE pronamespace='public'::regnamespace AND (proname LIKE 'sitzung\_%' OR proname LIKE 'gruppe\_%') AND has_function_privilege('anon',oid,'EXECUTE')), '0');
SELECT pg_temp.als('a'); SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('S7b Client löscht behandelte Verordnung', left(pg_temp.q(format('DELETE FROM public.prescriptions WHERE id=%L',pg_temp.v(3))),5), '23503');
RESET ROLE; SELECT pg_temp.als('c');

-- ── V. Kein stiller Verlust (legal-de, 24.12.2026) ──
-- 301 Physio, 302 Ergo, 303 Logo, 304 Physio abgerechnet, 305 Physio mit fremdem Patienten am Termin, 306 Logo ebenso, 307 Logo zu langer Text
SELECT pg_temp.rx(301,'physio'), pg_temp.rx(302,'ergo'), pg_temp.rx(303,'stimme'), pg_temp.rx(304,'physio'), pg_temp.rx(305,'physio'), pg_temp.rx(306,'stimme'), pg_temp.rx(307,'stimme');
SELECT pg_temp.termin(n,20+n) FROM generate_series(301,307) n;
SELECT pg_temp.binden(n,1,n) FROM generate_series(301,307) n;
UPDATE public.bookings SET lead_id=pg_temp.l(301) WHERE id IN (pg_temp.b(305),pg_temp.b(306));
CREATE FUNCTION pg_temp.st(n int) RETURNS text LANGUAGE sql VOLATILE AS $$ SELECT pg_temp.sn(n)||'|'||(SELECT status FROM public.bookings WHERE id=pg_temp.b(n))||'|'||pg_temp.no(n) $$;
CREATE FUNCTION pg_temp.oz(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT replace(regexp_replace(p,'[0-9]{2}[.][0-9]{2}[.][0-9]{4} [0-9]{2}:[0-9]{2}','ZEIT','g'),chr(10),'~') $$;
CREATE FUNCTION pg_temp.pb(n int, p_set text) RETURNS text LANGUAGE sql AS $$ SELECT pg_temp.q(format('UPDATE public.prescription_sessions SET %s WHERE booking_id=%L', p_set, pg_temp.b(n))) $$;
CREATE FUNCTION pg_temp.db(n int) RETURNS text LANGUAGE sql AS $$ SELECT pg_temp.q(format('DELETE FROM public.prescription_sessions WHERE booking_id=%L', pg_temp.b(n))) $$;
SELECT pg_temp.als('d'); SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('V1a Physio ohne Recht, offene Einheit: Text an der Einheit wie auf main', pg_temp.ab(301,'Text')||' '||pg_temp.w('SELECT pg_temp.st(301)'), 'ok done:Text|completed|nichts');
SELECT pg_temp.fall('V1b Ergo ebenso', pg_temp.ab(302,'Text')||' '||pg_temp.w('SELECT pg_temp.st(302)'), 'ok done:Text|completed|nichts');
SELECT pg_temp.fall('V2 wiederholter Aufruf mit demselben Text geht', pg_temp.ab(301,'Text')||pg_temp.ab(302,'Text')||' '||pg_temp.w('SELECT pg_temp.st(301)'), 'okok done:Text|completed|nichts');
SELECT pg_temp.fall('V3a Physio, erbrachte Einheit, neuer Text: angehalten, nichts geändert', pg_temp.ab(301,'Neuer Text')||' '||pg_temp.w('SELECT pg_temp.st(301)'), 'PT409:NOTIZ_NICHT_SPEICHERBAR done:Text|completed|nichts');
SELECT pg_temp.fall('V3b Ergo ebenso', pg_temp.ab(302,'Neuer Text')||' '||pg_temp.w('SELECT pg_temp.st(302)'), 'PT409:NOTIZ_NICHT_SPEICHERBAR done:Text|completed|nichts');
SELECT pg_temp.fall('V4 erbrachte Einheit ohne Text geht', pg_temp.ab(301)||' '||pg_temp.ab(302,'  '), 'ok ok');
SELECT pg_temp.fall('V5 Logo ohne Recht, offene Einheit', pg_temp.ab(303,'Text')||' '||pg_temp.w('SELECT pg_temp.st(303)'), 'PT409:NOTIZ_NICHT_SPEICHERBAR planned:-|confirmed|nichts');
SELECT pg_temp.fall('V6 Logo ohne Text geht, danach Text: angehalten', pg_temp.ab(303)||' '||pg_temp.ab(303,'Text')||' '||pg_temp.w('SELECT pg_temp.st(303)'), 'ok PT409:NOTIZ_NICHT_SPEICHERBAR done:-|completed|nichts');
SELECT pg_temp.zu(302), pg_temp.als('d');
SELECT pg_temp.fall('V7 zurückgenommen, erneut mit Text, wiederholt: nur einmal angehängt', pg_temp.ab(302,'Neu')||pg_temp.ab(302,'Neu')||' '||pg_temp.oz(pg_temp.w('SELECT pg_temp.sn(302)')), 'okok done:Text~Abschluss zurückgenommen ZEIT~Erneut abgeschlossen ZEIT: Neu');
-- „gut“ steckt in „Dehnung: gut“, ist aber ein neuer Text; ebenso die erste Zeile eines mehrzeiligen Textes
RESET ROLE; SELECT pg_temp.rx(n,'physio'), pg_temp.termin(n,20+n) FROM generate_series(308,309) n; SELECT pg_temp.binden(n,1,n) FROM generate_series(308,309) n; SET LOCAL ROLE authenticated;
SELECT pg_temp.ab(308,'Dehnung: gut'), pg_temp.ab(309,E'Dehnung\ngut');
SELECT pg_temp.fall('V15 Teiltext gilt nicht als gespeichert', pg_temp.ab(308,'gut')||' '||pg_temp.ab(308,'Dehnung')||' '||pg_temp.w('SELECT pg_temp.sn(308)'), 'PT409:NOTIZ_NICHT_SPEICHERBAR PT409:NOTIZ_NICHT_SPEICHERBAR done:Dehnung: gut');
SELECT pg_temp.fall('V16 erste oder letzte Zeile gilt nicht als gespeichert', pg_temp.ab(309,'Dehnung')||' '||pg_temp.ab(309,'gut')||' '||pg_temp.oz(pg_temp.w('SELECT pg_temp.sn(309)')), 'PT409:NOTIZ_NICHT_SPEICHERBAR PT409:NOTIZ_NICHT_SPEICHERBAR done:Dehnung~gut');
SELECT pg_temp.fall('V17 Wiederholung nach abgebrochener Verbindung: gleicher Text, auch mehrzeilig', pg_temp.ab(308,'Dehnung: gut')||' '||pg_temp.ab(309,E'Dehnung\ngut')||' '||pg_temp.w('SELECT pg_temp.sn(308)'), 'ok ok done:Dehnung: gut');
SELECT pg_temp.zu(308), pg_temp.zu(309), pg_temp.als('d');
SELECT pg_temp.fall('V18 zurückgenommen, gleicher Text erneut, wiederholt', pg_temp.ab(308,'Dehnung: gut')||pg_temp.ab(308,'Dehnung: gut')||' '||pg_temp.oz(pg_temp.w('SELECT pg_temp.sn(308)')), 'okok done:Dehnung: gut~Abschluss zurückgenommen ZEIT~Erneut abgeschlossen ZEIT');
SELECT pg_temp.fall('V19 zurückgenommen, „Kraft: gut“, wiederholt; danach „gut“', pg_temp.ab(309,'Kraft: gut')||pg_temp.ab(309,'Kraft: gut')||' '||pg_temp.ab(309,'gut')||' '||pg_temp.oz(pg_temp.w('SELECT pg_temp.sn(309)')), 'okok PT409:NOTIZ_NICHT_SPEICHERBAR done:Dehnung~gut~Abschluss zurückgenommen ZEIT~Erneut abgeschlossen ZEIT: Kraft: gut');
RESET ROLE; SELECT pg_temp.rx(314,'physio'), pg_temp.termin(314,334); SELECT pg_temp.binden(314,1,314); UPDATE public.prescription_sessions SET notes='Alt' WHERE booking_id=pg_temp.b(314); SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('V20 Ergänzung zu alter Notiz, wiederholt', pg_temp.ab(314,'Neu')||pg_temp.ab(314,'Neu')||' '||pg_temp.oz(pg_temp.w('SELECT pg_temp.sn(314)')), 'okok done:Alt~Ergänzung ZEIT: Neu');
SELECT pg_temp.als('c');
SELECT pg_temp.fall('V8 mit Recht: Text zu erbrachter Einheit wird Eintrag', pg_temp.ab(303,'Nachher')||' '||pg_temp.w('SELECT pg_temp.st(303)'), 'ok done:-|completed|Nachher/1/c/303/303');
SELECT pg_temp.fall('V9 Patient nicht zuordenbar: Physio wie main, Logo angehalten', pg_temp.ab(305,'Text')||' '||pg_temp.w('SELECT pg_temp.st(305)')||' '||pg_temp.ab(306,'Text')||' '||pg_temp.w('SELECT pg_temp.st(306)'), 'ok done:Text|completed|nichts PT409:NOTIZ_NICHT_SPEICHERBAR planned:-|confirmed|nichts');
SELECT pg_temp.fall('V10 Logo, Text über 8000 Zeichen', pg_temp.ab(307,repeat('x',8001))||' '||pg_temp.w('SELECT pg_temp.st(307)'), 'PT409:NOTIZ_NICHT_SPEICHERBAR planned:-|confirmed|nichts');
SELECT pg_temp.ab(304);
RESET ROLE; UPDATE public.prescriptions SET belegnummer='TSR-304', status='billed' WHERE id=pg_temp.v(304); SELECT pg_temp.als('d'); SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('V11 abgerechnete Verordnung: mit Text angehalten, ohne Text wie main', pg_temp.ab(304,'Text')||' '||pg_temp.ab(304), 'PT409:NOTIZ_NICHT_SPEICHERBAR ok');
RESET ROLE; SELECT pg_temp.als('c');
SELECT pg_temp.rx(n,'stimme') FROM generate_series(311,313) n; SELECT pg_temp.termin(310,340,NULL,true); SELECT pg_temp.termin(n,340,310) FROM generate_series(311,313) n; SELECT pg_temp.binden(n,1,n) FROM generate_series(311,313) n;
SELECT pg_temp.als('d'); SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('V12 Gruppe ohne Recht: angehalten mit Termin-ID, alles offen', pg_temp.gr(310,'311:j,312:j,313:n')||' '||pg_temp.w('SELECT pg_temp.termine(310)'), 'PT409:NOTIZ_NICHT_SPEICHERBAR:11 confirmed,confirmed,confirmed,confirmed');
SELECT pg_temp.als('c');
SELECT pg_temp.fall('V13 Gruppe, Text bei „nicht erschienen“: angehalten, alles offen', pg_temp.gr(310,'311:j,312:j,313:m')||' '||pg_temp.w('SELECT pg_temp.termine(310)'), 'PT409:NOTIZ_NICHT_SPEICHERBAR:13 confirmed,confirmed,confirmed,confirmed');
SELECT pg_temp.fall('V14 Gruppe mit Recht', pg_temp.gr(310,'311:j,312:j,313:n')||' '||pg_temp.w('SELECT pg_temp.termine(310)'), '2/2/0 completed,completed,completed,no_show');

-- ── W. Schutz der Einheit, auch in zwei Schritten (guvenlik B3) ──
RESET ROLE; SELECT pg_temp.rx(321,'physio',4), pg_temp.rx(322,'physio');
SELECT pg_temp.termin(n,30+n) FROM generate_series(321,326) n; SELECT pg_temp.binden(321,n-320,n) FROM generate_series(321,324) n; SELECT pg_temp.binden(322,1,325);
UPDATE public.prescription_sessions SET notes='Alt' WHERE booking_id=pg_temp.b(321);
SET LOCAL ROLE authenticated;
SELECT pg_temp.ab(321), pg_temp.ab(322);
SELECT pg_temp.fall('W1a Notiz auf NULL setzen', pg_temp.pb(321,'notes=NULL'), '42501:DOKUMENTATION_UNVERAENDERBAR');
SELECT pg_temp.fall('W1b leeren, ersetzen, kürzen', pg_temp.pb(321,$$notes=''$$)||' '||pg_temp.pb(321,$$notes='Neu'$$)||' '||pg_temp.pb(321,$$notes='Al'$$), '42501:DOKUMENTATION_UNVERAENDERBAR 42501:DOKUMENTATION_UNVERAENDERBAR 42501:DOKUMENTATION_UNVERAENDERBAR');
SELECT pg_temp.als('a');
SELECT pg_temp.fall('W1c auch die Inhabung nicht', pg_temp.pb(321,'notes=NULL'), '42501:DOKUMENTATION_UNVERAENDERBAR');
SELECT pg_temp.als('c');
SELECT pg_temp.fall('W2 verlängern geht, ergänzend und done_at wie bisher', pg_temp.pb(321,$$notes=notes||' und mehr'$$)||' '||pg_temp.pb(321,'ergaenzend_erbracht=true')||' '||pg_temp.pb(321,$$status='done', done_at=now()$$), 'ok1 ok1 ok1');
SELECT pg_temp.fall('W3 Angriff in zwei Schritten: öffnen und leeren, dann löschen', pg_temp.pb(321,$$status='planned', notes=NULL$$)||' '||pg_temp.db(321), '42501:DOKUMENTATION_UNVERAENDERBAR 42501:DOKUMENTATION_UNLOESCHBAR');
SELECT pg_temp.fall('W4 erbracht ohne Notiz: nicht direkt öffnen, absagen oder löschen', pg_temp.pb(322,$$status='planned', done_at=NULL$$)||' '||pg_temp.pb(322,$$status='cancelled'$$)||' '||pg_temp.db(322), '42501:DOKUMENTATION_UNVERAENDERBAR 42501:DOKUMENTATION_UNVERAENDERBAR 42501:DOKUMENTATION_UNLOESCHBAR');
SELECT pg_temp.fall('W5 über die Rücknahme geht es, danach ist die leere Einheit löschbar', pg_temp.zu(322)||' '||pg_temp.w('SELECT pg_temp.sn(322)')||' '||pg_temp.db(322), 'ok planned:- ok1');
SELECT pg_temp.fall('W6 Ausweis gilt nur in der Rücknahme', pg_temp.ab(323)||' '||pg_temp.zu(323)||' '||pg_temp.ab(323)||' '||pg_temp.pb(323,$$status='planned'$$), 'ok ok ok 42501:DOKUMENTATION_UNVERAENDERBAR');
SELECT pg_temp.fall('W7 Rücknahme mit Notiz: Notiz bleibt, Einheit bleibt unlöschbar', pg_temp.zu(321)||' '||pg_temp.oz(pg_temp.w('SELECT pg_temp.sn(321)'))||' '||pg_temp.db(321), 'ok planned:Alt und mehr~Abschluss zurückgenommen ZEIT 42501:DOKUMENTATION_UNLOESCHBAR');
-- Altbestand: erbrachte Einheit an offenem Termin. „Nicht erschienen“ gibt sie frei wie auf main.
RESET ROLE; UPDATE public.prescription_sessions SET status='done', done_at=now() WHERE booking_id IN (pg_temp.b(324),pg_temp.b(325)); SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('W8 nicht erschienen löst erbrachte Einheit (Altbestand)', pg_temp.w(format('SELECT public.termin_nicht_erschienen(%L,(SELECT start_time FROM public.bookings WHERE id=%L))->>''freigegeben''',pg_temp.b(324),pg_temp.b(324)))
  ||' '||pg_temp.w(format('SELECT status||''/''||coalesce(booking_id::text,''frei'') FROM public.prescription_sessions WHERE prescription_id=%L AND session_number=4',pg_temp.v(321))), '1 planned/frei');
SELECT pg_temp.fall('W9a erbrachte Einheit umhängen oder lösen', pg_temp.pb(325,format('booking_id=%L',pg_temp.b(322)))||' '||pg_temp.pb(325,'booking_id=NULL'), '42501:DOKUMENTATION_UNVERAENDERBAR 42501:DOKUMENTATION_UNVERAENDERBAR');
SELECT pg_temp.fall('W9b Termin mit erbrachter Einheit löschen: nein, leerer Termin wie bisher', pg_temp.q(format('DELETE FROM public.bookings WHERE id=%L',pg_temp.b(325)))||' '||pg_temp.q(format('DELETE FROM public.bookings WHERE id=%L',pg_temp.b(326))), '42501:DOKUMENTATION_UNVERAENDERBAR ok1');
SELECT pg_temp.fall('W9c geplante Einheit umhängen und lösen geht', pg_temp.pb(321,format('booking_id=%L',pg_temp.b(301)))||' '||pg_temp.pb(301,'booking_id=booking_id')||' '||pg_temp.q(format('UPDATE public.prescription_sessions SET booking_id=%L WHERE prescription_id=%L AND session_number=1',pg_temp.b(321),pg_temp.v(321))), 'ok1 ok2 ok1');
RESET ROLE; UPDATE public.prescription_sessions SET booking_id=NULL WHERE booking_id=pg_temp.b(325); SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('W9d erbrachte Einheit ohne Termin (Altbestand): nicht öffnen, nicht anhängen', pg_temp.ps(322,$$status='planned'$$)||' '||pg_temp.ps(322,format('booking_id=%L',pg_temp.b(325))), '42501:DOKUMENTATION_UNVERAENDERBAR 42501:DOKUMENTATION_UNVERAENDERBAR');
RESET ROLE; SET LOCAL ROLE service_role;
SELECT pg_temp.fall('W10 Backend bleibt frei', pg_temp.q(format('UPDATE public.prescription_sessions SET status=''planned'', notes=NULL WHERE prescription_id=%L',pg_temp.v(321))), 'ok3');
RESET ROLE; SELECT pg_temp.als('c');

-- ── X. Erbrachte Diagnostik wie eine Einheit (E50) ──
SELECT pg_temp.rx(331,'stimme'), pg_temp.rx(332,'ergo'); SELECT pg_temp.termin(n,30+n) FROM generate_series(331,334) n; SELECT pg_temp.termin(335,360,NULL,true), pg_temp.rx(336,'stimme'); SELECT pg_temp.termin(336,360,335);
INSERT INTO public.prescription_diagnostik(id,prescription_id,booking_id,art) VALUES (pg_temp.d(331),pg_temp.v(331),pg_temp.b(331),'erst'), (pg_temp.d(332),pg_temp.v(332),pg_temp.b(332),'analyse'), (pg_temp.d(333),pg_temp.v(331),pg_temp.b(333),'bedarf'), (pg_temp.d(336),pg_temp.v(336),pg_temp.b(336),'erst');
SELECT pg_temp.binden(332,1,332);
CREATE FUNCTION pg_temp.pd(n int, p_set text) RETURNS text LANGUAGE sql AS $$ SELECT pg_temp.q(format('UPDATE public.prescription_diagnostik SET %s WHERE id=%L', p_set, pg_temp.d(n))) $$;
CREATE FUNCTION pg_temp.sd(n int) RETURNS text LANGUAGE sql VOLATILE AS $$ SELECT status||'/'||art||'/'||coalesce(right(booking_id::text,3),'frei') FROM public.prescription_diagnostik WHERE id=pg_temp.d(n) $$;
SET LOCAL ROLE authenticated; SELECT pg_temp.als('c');
SELECT pg_temp.ab(331), pg_temp.ab(332), pg_temp.gr(335,'336:j');
SELECT pg_temp.fall('X1 öffnen, absagen', pg_temp.pd(331,$$status='planned', done_at=NULL$$)||' '||pg_temp.pd(331,$$status='cancelled', done_at=NULL$$), '42501:DOKUMENTATION_UNVERAENDERBAR 42501:DOKUMENTATION_UNVERAENDERBAR');
SELECT pg_temp.fall('X2 Termin, Art, Zeit', pg_temp.pd(331,format('booking_id=%L, done_at=(SELECT start_time FROM public.bookings WHERE id=%L)',pg_temp.b(334),pg_temp.b(334)))||' '||pg_temp.pd(331,$$art='bedarf'$$)||' '||pg_temp.pd(331,'done_at=now()'), '42501:DOKUMENTATION_UNVERAENDERBAR 42501:DOKUMENTATION_UNVERAENDERBAR 42501:DOKUMENTATION_UNVERAENDERBAR');
SELECT pg_temp.fall('X3 löschen, Termin löschen', pg_temp.q(format('DELETE FROM public.prescription_diagnostik WHERE id=%L',pg_temp.d(331)))||' '||pg_temp.q(format('DELETE FROM public.bookings WHERE id=%L',pg_temp.b(331))), '42501:DOKUMENTATION_UNLOESCHBAR 42501:DOKUMENTATION_UNLOESCHBAR');
SELECT pg_temp.als('a');
SELECT pg_temp.fall('X4 auch die Inhabung nicht, nichts geändert', pg_temp.pd(331,$$status='planned', done_at=NULL$$)||' '||pg_temp.w('SELECT pg_temp.sd(331)'), '42501:DOKUMENTATION_UNVERAENDERBAR done/erst/331');
SELECT pg_temp.als('c');
SELECT pg_temp.fall('X5 Rücknahme der reinen Diagnostik, danach löschbar', pg_temp.zu(331)||' '||pg_temp.w('SELECT pg_temp.sd(331)')||' '||pg_temp.q(format('DELETE FROM public.prescription_diagnostik WHERE id=%L',pg_temp.d(331))), 'ok planned/erst/331 ok1');
SELECT pg_temp.fall('X6 Ergo: Rücknahme von Analyse und Einheit zusammen, erneut abschließen, wieder fest', pg_temp.zu(332)||' '||pg_temp.w('SELECT pg_temp.sd(332)')||' '||pg_temp.w('SELECT pg_temp.sn(332)')||' '||pg_temp.ab(332)||' '||pg_temp.pd(332,$$status='planned', done_at=NULL$$), 'ok planned/analyse/332 planned:- ok 42501:DOKUMENTATION_UNVERAENDERBAR');
SELECT pg_temp.fall('X7 Rücknahme in der Gruppe', pg_temp.gz(335)||' '||pg_temp.w('SELECT pg_temp.sd(336)'), '1/0 planned/erst/336');
SELECT pg_temp.fall('X8 geplante Diagnostik wie bisher änderbar', pg_temp.pd(333,'booking_id=NULL')||' '||pg_temp.pd(333,format('booking_id=%L',pg_temp.b(334)))||' '||pg_temp.pd(333,$$status='cancelled'$$), 'ok1 ok1 ok1');
RESET ROLE; SELECT pg_temp.als('c');

-- ── Löschen nach Fristablauf (service_role, Kaskade) ──
SELECT pg_temp.rx(7,'stimme'), pg_temp.binden(7,1,7);
INSERT INTO public.prescription_diagnostik(prescription_id,booking_id,art) VALUES (pg_temp.v(7),pg_temp.b(8),'erst');
INSERT INTO public.prescription_unterbrechungen(prescription_id,von,bis,grund) VALUES (pg_temp.v(7),'2026-01-01','2026-01-20','T');
SET LOCAL ROLE authenticated;
SELECT pg_temp.fall('L1 vorbereiten', pg_temp.ab(8,'Befund')||pg_temp.ab(7,'Notiz')||pg_temp.q(format('UPDATE public.prescription_sessions SET notes=''Neu'' WHERE prescription_id=%L AND session_number=1',pg_temp.v(7))), 'okokok1');
SELECT pg_temp.fall('L2 Client löscht Einheiten mit Notiz', pg_temp.q(format('DELETE FROM public.prescription_sessions WHERE prescription_id=%L',pg_temp.v(7))), '42501:DOKUMENTATION_UNLOESCHBAR');
RESET ROLE; SET LOCAL ROLE service_role;
-- Bestandsfehler seit 0113: die Kaskade scheitert an physio_v1_source_owners. Wird er behoben, hier 'ok1' erwarten.
SELECT pg_temp.fall('L3 Bestand: Verordnung mit Einheiten nicht direkt löschbar', pg_temp.q(format('DELETE FROM public.prescriptions WHERE id=%L',pg_temp.v(7))), '23503:PHYSIO_SESSION_OWNER_MISSING');
-- Einträge zuerst: das Leeren von prescription_id prüft sonst den Termin erneut, und der hat ohne Einheit keinen Patienten mehr (0190).
SELECT pg_temp.fall('L4 service_role: Einträge, Einheiten, Verordnung', pg_temp.q(format('DELETE FROM public.behandlungsnotizen WHERE lead_id=%L',pg_temp.l(7)))||pg_temp.q(format('DELETE FROM public.prescription_sessions WHERE prescription_id=%L',pg_temp.v(7)))||pg_temp.q(format('DELETE FROM public.prescriptions WHERE id=%L',pg_temp.v(7))), 'ok2ok3ok1');
RESET ROLE;

SELECT CASE WHEN ok THEN 'PASS ' ELSE 'FAIL ' END||fall||CASE WHEN ok THEN '' ELSE ' — ist '||coalesce(ist,'NULL')||', soll '||coalesce(soll,'NULL') END FROM erg ORDER BY nr;
DO $$ BEGIN IF EXISTS (SELECT FROM erg WHERE NOT ok) THEN RAISE EXCEPTION '% Fälle rot', (SELECT count(*) FROM erg WHERE NOT ok); END IF; END $$;
ROLLBACK;
