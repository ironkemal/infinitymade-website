-- Nachweis fuer 0180_rechnung_abschluss_e6.sql (Ops #419, B-08..B-10, Paket 2B Phase 1).
-- Nur Wegwerf-PostgreSQL nach der vollen Kette (tools/db-vollkette); niemals eine Live-Datenbank.
-- Synthetische Daten, alles wird per ROLLBACK zurueckgerollt.
--
-- Prueft E6 (Melih 13.12.2026): Privat-/Selbstzahler-/BG-Entwuerfe bekommen KEINE Nummer; die
-- INV-Nummer und das Ausstellungsdatum (heute, Europe/Berlin) entstehen beim Verlassen von 'draft' —
-- auf jedem Weg (Client-UPDATE, RPC rechnung_abschliessen, rechnung_zahlung_buchen). gkv/NULL-Typ,
-- ZU-Belege und Gegenbelege nummerieren wie bisher beim INSERT.
-- Bis 0179 muss dieser Test ROT sein, nach 0180 gruen. Jeder Fall meldet PASS oder FAIL; am Ende
-- bricht der Test ab, wenn ein Fall FAIL ist.
\set ON_ERROR_STOP on
BEGIN;

-- Fixture: Inhaber A (Praxis), Inhaber B (fremd), eine Verordnung von A fuer den ZU-Beleg.
INSERT INTO auth.users(id) VALUES
  ('80000000-0000-4000-8000-00000000000a'), ('80000000-0000-4000-8000-00000000000b');
INSERT INTO public.profiles(id, role, owner_id, is_active) VALUES
  ('80000000-0000-4000-8000-00000000000a', 'owner', NULL, true),
  ('80000000-0000-4000-8000-00000000000b', 'owner', NULL, true)
ON CONFLICT (id) DO UPDATE SET role = 'owner', owner_id = NULL;
INSERT INTO public.prescriptions(id, owner_id, status, rezeptart, therapie_bereich) VALUES
  ('80100000-0000-4000-8000-000000000001', '80000000-0000-4000-8000-00000000000a', 'confirmed', 'kassen', 'physio');

CREATE TEMP TABLE erg(fall text PRIMARY KEY, ok boolean NOT NULL, detail text);
CREATE TEMP TABLE ctx(k text PRIMARY KEY, v uuid);

CREATE FUNCTION pg_temp.fall(p_fall text, p_ok boolean, p_detail text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO erg VALUES (p_fall, COALESCE(p_ok, false), p_detail);
  IF COALESCE(p_ok, false) THEN RAISE NOTICE 'PASS: %', p_fall;
  ELSE RAISE NOTICE 'FAIL: % — %', p_fall, p_detail; END IF;
END $$;

-- Fuehrt SQL aus; Rueckgabe 'ok' oder der SQLSTATE (Aenderungen eines Fehlschlags werden zurueckgerollt).
CREATE FUNCTION pg_temp.state(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN 'ok';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLSTATE;
END $$;

CREATE FUNCTION pg_temp.heute() RETURNS date LANGUAGE sql STABLE AS
  $$ SELECT (now() AT TIME ZONE 'Europe/Berlin')::date $$;

CREATE FUNCTION pg_temp.letzte_nr(p_owner uuid, p_jahr int) RETURNS bigint LANGUAGE sql STABLE AS
  $$ SELECT COALESCE((SELECT last_nr FROM public.nummernkreise
                       WHERE owner_id = p_owner AND kreis = 'rechnung' AND jahr = p_jahr), 0) $$;

-- Entwurf fuer A anlegen. p_snap: beide Snapshots als JSON-Objekt. p_nr: Nummer, die der Client mitschickt.
CREATE FUNCTION pg_temp.entwurf(p_id uuid, p_typ text, p_issued date DEFAULT NULL, p_snap boolean DEFAULT true,
                                p_total numeric DEFAULT 100, p_nr text DEFAULT NULL, p_rnr bigint DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.invoices(id, owner_id, patient_name, invoice_type, status, payment_status, total_patient,
                              issued_at, invoice_number, rechnung_nr, aussteller_snapshot, empfaenger_snapshot)
  VALUES (p_id, '80000000-0000-4000-8000-00000000000a', 'T0180 Synthetisch', p_typ, 'draft', 'pending', p_total,
          COALESCE(p_issued, pg_temp.heute()), p_nr, p_rnr,
          CASE WHEN p_snap THEN '{"name":"T0180 Praxis"}'::jsonb END,
          CASE WHEN p_snap THEN '{"name":"T0180 Empfaenger"}'::jsonb END);
END $$;

-- Prueft eine abgeschlossene Rechnung: INV-Nummer passend zu rechnung_nr, Jahr = Jahr(issued_at), issued_at = heute.
CREATE FUNCTION pg_temp.abgeschlossen(p_id uuid) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r record; y int;
BEGIN
  SELECT * INTO r FROM public.invoices WHERE id = p_id;
  IF NOT FOUND THEN RETURN 'Zeile fehlt'; END IF;
  IF r.issued_at IS DISTINCT FROM pg_temp.heute() THEN
    RETURN format('issued_at=%s, erwartet %s', r.issued_at, pg_temp.heute()); END IF;
  y := EXTRACT(YEAR FROM r.issued_at)::int;
  IF r.rechnung_nr IS NULL OR r.invoice_number IS DISTINCT FROM 'INV-' || y || '-' || lpad(r.rechnung_nr::text, 4, '0') THEN
    RETURN format('invoice_number=%s rechnung_nr=%s, erwartet INV-%s-nnnn', r.invoice_number, r.rechnung_nr, y); END IF;
  RETURN 'ok';
END $$;

-- T1 INSERT Entwurf privat/selbstzahler/bg → keine Nummer (auch wenn der Client eine schickt), kein Verbrauch im Nummernkreis
DO $$
DECLARE vor bigint; nach bigint; bad text;
BEGIN
  vor := pg_temp.letzte_nr('80000000-0000-4000-8000-00000000000a', EXTRACT(YEAR FROM pg_temp.heute())::int);
  PERFORM pg_temp.entwurf('81800000-0000-4000-8000-000000000011', 'privat', NULL, true, 100, 'X-T0180-11', 911);
  PERFORM pg_temp.entwurf('81800000-0000-4000-8000-000000000012', 'selbstzahler');
  PERFORM pg_temp.entwurf('81800000-0000-4000-8000-000000000013', 'bg', NULL, true, 100, 'X-T0180-13', NULL);
  nach := pg_temp.letzte_nr('80000000-0000-4000-8000-00000000000a', EXTRACT(YEAR FROM pg_temp.heute())::int);
  SELECT string_agg(invoice_type || '=' || COALESCE(invoice_number, '∅') || '/' || COALESCE(rechnung_nr::text, '∅'), ', ')
    INTO bad FROM public.invoices
   WHERE id IN ('81800000-0000-4000-8000-000000000011', '81800000-0000-4000-8000-000000000012',
                '81800000-0000-4000-8000-000000000013')
     AND (invoice_number IS NOT NULL OR rechnung_nr IS NOT NULL);
  PERFORM pg_temp.fall('T1 Entwurf privat/selbstzahler/bg ohne Nummer', bad IS NULL AND vor = nach,
    format('mit Nummer: %s; Nummernkreis %s -> %s', COALESCE(bad, '-'), vor, nach));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('T1 Entwurf privat/selbstzahler/bg ohne Nummer', false, SQLSTATE || ' ' || SQLERRM);
END $$;

-- T2 INSERT Entwurf gkv und NULL-Typ → INV-Nummer wie bisher (Regression)
DO $$
DECLARE bad text;
BEGIN
  PERFORM pg_temp.entwurf('81800000-0000-4000-8000-000000000021', 'gkv');
  PERFORM pg_temp.entwurf('81800000-0000-4000-8000-000000000022', NULL);
  SELECT string_agg(COALESCE(invoice_type, 'NULL') || '=' || COALESCE(invoice_number, '∅'), ', ') INTO bad
    FROM public.invoices
   WHERE id IN ('81800000-0000-4000-8000-000000000021', '81800000-0000-4000-8000-000000000022')
     AND (invoice_number IS NULL OR invoice_number !~ '^INV-[0-9]{4}-[0-9]{4,}$' OR rechnung_nr IS NULL);
  PERFORM pg_temp.fall('T2 Entwurf gkv/NULL-Typ nummeriert beim INSERT', bad IS NULL, 'falsch: ' || COALESCE(bad, '-'));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('T2 Entwurf gkv/NULL-Typ nummeriert beim INSERT', false, SQLSTATE || ' ' || SQLERRM);
END $$;

-- T2b/T10 Browser (Rolle authenticated, Inhaber A): Nummer nie vom Client; nur Entwuerfe einfuegen (guvenlik K-0180)
CREATE FUNCTION pg_temp.als(id uuid) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('request.jwt.claim.sub', id::text, true) $$;
CREATE TEMP TABLE browser(k text PRIMARY KEY, v text);
GRANT ALL ON browser TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.state(text) TO authenticated;
SELECT pg_temp.als('80000000-0000-4000-8000-00000000000a');
SET LOCAL ROLE authenticated;
INSERT INTO browser VALUES ('t2b', pg_temp.state($q$
  INSERT INTO public.invoices(id, owner_id, patient_name, invoice_type, status, payment_status, total_patient,
                              invoice_number, rechnung_nr)
  VALUES ('81800000-0000-4000-8000-000000000023', '80000000-0000-4000-8000-00000000000a', 'T0180 Synthetisch',
          'gkv', 'draft', 'pending', 100, 'X-T0180-23', 923) $q$));
INSERT INTO browser VALUES ('t10', pg_temp.state($q$
  INSERT INTO public.invoices(id, owner_id, patient_name, invoice_type, status, payment_status, total_patient,
                              aussteller_snapshot, empfaenger_snapshot)
  VALUES ('81800000-0000-4000-8000-000000000101', '80000000-0000-4000-8000-00000000000a', 'T0180 Synthetisch',
          'privat', 'sent', 'pending', 100, '{"name":"T0180 Praxis"}', '{"name":"T0180 Empfaenger"}') $q$));
RESET ROLE;

DO $$
DECLARE s text; r record; kreis bigint;
BEGIN
  SELECT v INTO s FROM browser WHERE k = 't2b';
  SELECT invoice_number, rechnung_nr, issued_at INTO r FROM public.invoices WHERE id = '81800000-0000-4000-8000-000000000023';
  kreis := pg_temp.letzte_nr('80000000-0000-4000-8000-00000000000a', EXTRACT(YEAR FROM r.issued_at)::int);
  PERFORM pg_temp.fall('T2b Browser-INSERT gkv: Nummer aus dem Kreis, nicht vom Client',
    s = 'ok' AND r.rechnung_nr = kreis AND r.rechnung_nr <> 923
      AND r.invoice_number = 'INV-' || EXTRACT(YEAR FROM r.issued_at)::int || '-' || lpad(r.rechnung_nr::text, 4, '0'),
    format('insert=%s invoice_number=%s rechnung_nr=%s Kreisstand=%s', s, r.invoice_number, r.rechnung_nr, kreis));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('T2b Browser-INSERT gkv: Nummer aus dem Kreis, nicht vom Client', false, SQLSTATE || ' ' || SQLERRM);
END $$;

DO $$
DECLARE s text; n int;
BEGIN
  SELECT v INTO s FROM browser WHERE k = 't10';
  SELECT count(*) INTO n FROM public.invoices WHERE id = '81800000-0000-4000-8000-000000000101';
  PERFORM pg_temp.fall('T10 Browser-INSERT status sent abgelehnt (42501)', s = '42501' AND n = 0,
    format('sqlstate=%s zeilen=%s', s, n));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('T10 Browser-INSERT status sent abgelehnt (42501)', false, SQLSTATE || ' ' || SQLERRM);
END $$;

-- T3 UPDATE draft→draft (privat) mit Client-Nummer → bleibt ohne Nummer
DO $$
DECLARE r record;
BEGIN
  PERFORM pg_temp.entwurf('81800000-0000-4000-8000-000000000031', 'privat');
  UPDATE public.invoices SET invoice_number = 'X-T0180-31', rechnung_nr = 931, notes = 'T0180 geaendert'
   WHERE id = '81800000-0000-4000-8000-000000000031';
  SELECT status, invoice_number, rechnung_nr INTO r FROM public.invoices WHERE id = '81800000-0000-4000-8000-000000000031';
  PERFORM pg_temp.fall('T3 draft->draft behaelt keine Client-Nummer',
    r.status = 'draft' AND r.invoice_number IS NULL AND r.rechnung_nr IS NULL,
    format('status=%s invoice_number=%s rechnung_nr=%s', r.status, r.invoice_number, r.rechnung_nr));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('T3 draft->draft behaelt keine Client-Nummer', false, SQLSTATE || ' ' || SQLERRM);
END $$;

-- T4 UPDATE draft→sent (privat, ohne Nummer, Entwurfsdatum in der Vergangenheit) → INV-Nummer aus naechste_nummer, issued_at = heute
DO $$
DECLARE pruef text; r record; kreis bigint;
BEGIN
  PERFORM pg_temp.entwurf('81800000-0000-4000-8000-000000000041', 'privat', DATE '2025-12-30');
  UPDATE public.invoices SET status = 'sent', payment_status = 'pending'
   WHERE id = '81800000-0000-4000-8000-000000000041';
  pruef := pg_temp.abgeschlossen('81800000-0000-4000-8000-000000000041');
  SELECT status, rechnung_nr, issued_at INTO r FROM public.invoices WHERE id = '81800000-0000-4000-8000-000000000041';
  kreis := pg_temp.letzte_nr('80000000-0000-4000-8000-00000000000a', EXTRACT(YEAR FROM r.issued_at)::int);
  PERFORM pg_temp.fall('T4 draft->sent vergibt Nummer + Datum',
    pruef = 'ok' AND r.status = 'sent' AND r.rechnung_nr = kreis,
    format('%s; status=%s rechnung_nr=%s Kreisstand=%s', pruef, r.status, r.rechnung_nr, kreis));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('T4 draft->sent vergibt Nummer + Datum', false, SQLSTATE || ' ' || SQLERRM);
END $$;

-- T5 UPDATE draft→sent bei Alt-Entwurf MIT Nummer (vor 0180 angelegt) → Nummer bleibt, issued_at = heute
SET LOCAL session_replication_role = replica;  -- Alt-Entwurf ohne Trigger anlegen, wie er heute live steht
INSERT INTO public.invoices(id, owner_id, patient_name, invoice_type, status, payment_status, total_patient,
                            issued_at, invoice_number, rechnung_nr, aussteller_snapshot, empfaenger_snapshot)
VALUES ('81800000-0000-4000-8000-000000000051', '80000000-0000-4000-8000-00000000000a', 'T0180 Synthetisch', 'privat',
        'draft', 'pending', 100, DATE '2025-11-01', 'INV-2025-0777', 777,
        '{"name":"T0180 Praxis"}', '{"name":"T0180 Empfaenger"}');
SET LOCAL session_replication_role = origin;
DO $$
DECLARE r record;
BEGIN
  UPDATE public.invoices SET status = 'sent', payment_status = 'pending'
   WHERE id = '81800000-0000-4000-8000-000000000051';
  SELECT status, invoice_number, rechnung_nr, issued_at INTO r FROM public.invoices WHERE id = '81800000-0000-4000-8000-000000000051';
  PERFORM pg_temp.fall('T5 Alt-Entwurf behaelt Nummer, Datum = heute',
    r.status = 'sent' AND r.invoice_number = 'INV-2025-0777' AND r.rechnung_nr = 777 AND r.issued_at = pg_temp.heute(),
    format('status=%s invoice_number=%s rechnung_nr=%s issued_at=%s', r.status, r.invoice_number, r.rechnung_nr, r.issued_at));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('T5 Alt-Entwurf behaelt Nummer, Datum = heute', false, SQLSTATE || ' ' || SQLERRM);
END $$;

-- T6 UPDATE draft→paid (Client-Weg markiereRechnungBezahlt) → Nummer + Datum
DO $$
DECLARE pruef text; st text;
BEGIN
  PERFORM pg_temp.entwurf('81800000-0000-4000-8000-000000000061', 'selbstzahler', DATE '2025-12-30');
  UPDATE public.invoices SET status = 'paid', payment_status = 'paid', paid_at = now(), payment_method = 'bar'
   WHERE id = '81800000-0000-4000-8000-000000000061';
  pruef := pg_temp.abgeschlossen('81800000-0000-4000-8000-000000000061');
  SELECT status INTO st FROM public.invoices WHERE id = '81800000-0000-4000-8000-000000000061';
  PERFORM pg_temp.fall('T6 draft->paid vergibt Nummer + Datum', pruef = 'ok' AND st = 'paid', format('%s; status=%s', pruef, st));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('T6 draft->paid vergibt Nummer + Datum', false, SQLSTATE || ' ' || SQLERRM);
END $$;

-- T9 Regression: ZU-Beleg nummeriert ZU-JJJJ-nnnn beim INSERT; Gegenbeleg aus rechnung_stornieren bekommt INV-Nummer
DO $$
DECLARE nr text;
BEGIN
  INSERT INTO public.invoices(id, owner_id, patient_name, invoice_type, status, payment_status, total_patient, prescription_id)
  VALUES ('81800000-0000-4000-8000-000000000091', '80000000-0000-4000-8000-00000000000a', 'T0180 Synthetisch', 'zuzahlung',
          'sent', 'pending', 10, '80100000-0000-4000-8000-000000000001')
  RETURNING invoice_number INTO nr;
  INSERT INTO ctx VALUES ('zu', '81800000-0000-4000-8000-000000000091');
  PERFORM pg_temp.fall('T9a ZU-Beleg ZU-JJJJ-nnnn', nr ~ ('^ZU-' || EXTRACT(YEAR FROM pg_temp.heute())::int || '-[0-9]{4,}$'),
    'invoice_number=' || COALESCE(nr, '∅'));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('T9a ZU-Beleg ZU-JJJJ-nnnn', false, SQLSTATE || ' ' || SQLERRM);
END $$;

DO $$
DECLARE res jsonb; orig record; gegen record;
BEGIN
  PERFORM pg_temp.entwurf('81800000-0000-4000-8000-000000000092', 'privat');
  UPDATE public.invoices SET status = 'sent', payment_status = 'pending'
   WHERE id = '81800000-0000-4000-8000-000000000092';
  res := public.rechnung_stornieren('81800000-0000-4000-8000-000000000092', '80000000-0000-4000-8000-00000000000a',
                                    '80000000-0000-4000-8000-00000000000a', 'T0180 Regression');
  SELECT status, invoice_number INTO orig FROM public.invoices WHERE id = '81800000-0000-4000-8000-000000000092';
  SELECT id, invoice_number, status INTO gegen FROM public.invoices WHERE storno_von = '81800000-0000-4000-8000-000000000092';
  INSERT INTO ctx VALUES ('gegenbeleg', gegen.id);
  PERFORM pg_temp.fall('T9b Gegenbeleg bekommt INV-Nummer',
    orig.status = 'cancelled' AND gegen.invoice_number ~ '^INV-[0-9]{4}-[0-9]{4,}$'
      AND gegen.invoice_number IS DISTINCT FROM orig.invoice_number AND res->>'gegenbeleg_nummer' = gegen.invoice_number,
    format('original=%s/%s gegenbeleg=%s', orig.status, orig.invoice_number, gegen.invoice_number));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('T9b Gegenbeleg bekommt INV-Nummer', false, SQLSTATE || ' ' || SQLERRM);
END $$;

-- T7 RPC rechnung_abschliessen(p_invoice_id, p_owner_id, p_user_id) → jsonb {id, invoice_number, issued_at}
DO $$
DECLARE res jsonb; r record; pruef text;
BEGIN
  PERFORM pg_temp.entwurf('81800000-0000-4000-8000-000000000071', 'privat', DATE '2025-12-30');
  EXECUTE $q$ SELECT public.rechnung_abschliessen('81800000-0000-4000-8000-000000000071'::uuid,
            '80000000-0000-4000-8000-00000000000a'::uuid, '80000000-0000-4000-8000-00000000000a'::uuid) $q$ INTO res;
  pruef := pg_temp.abgeschlossen('81800000-0000-4000-8000-000000000071');
  SELECT status, payment_status, invoice_number, issued_at INTO r FROM public.invoices WHERE id = '81800000-0000-4000-8000-000000000071';
  PERFORM pg_temp.fall('T7a rechnung_abschliessen: Entwurf -> sent/pending mit Nummer + Datum',
    pruef = 'ok' AND r.status = 'sent' AND r.payment_status = 'pending'
      AND res->>'id' = '81800000-0000-4000-8000-000000000071' AND res->>'invoice_number' = r.invoice_number
      AND (res->>'issued_at')::date = r.issued_at,
    format('%s; status=%s/%s rueckgabe=%s', pruef, r.status, r.payment_status, res));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('T7a rechnung_abschliessen: Entwurf -> sent/pending mit Nummer + Datum', false, SQLSTATE || ' ' || SQLERRM);
END $$;

DO $$
DECLARE
  rpc constant text := 'SELECT public.rechnung_abschliessen(%L::uuid, %L::uuid, %L::uuid)';
  a constant uuid := '80000000-0000-4000-8000-00000000000a';
  b constant uuid := '80000000-0000-4000-8000-00000000000b';
  s1 text; s2 text; s3 text; s4 text; s5 text; s6 text; r record;
BEGIN
  PERFORM pg_temp.entwurf('81800000-0000-4000-8000-000000000072', 'privat', NULL, false);
  UPDATE public.invoices SET empfaenger_snapshot = '{"name":"T0180 Empfaenger"}' WHERE id = '81800000-0000-4000-8000-000000000072';
  PERFORM pg_temp.entwurf('81800000-0000-4000-8000-000000000073', 'privat');
  UPDATE public.invoices SET empfaenger_snapshot = '[]' WHERE id = '81800000-0000-4000-8000-000000000073';
  PERFORM pg_temp.entwurf('81800000-0000-4000-8000-000000000074', 'privat');
  s1 := pg_temp.state(format(rpc, '81800000-0000-4000-8000-000000000072', a, a));   -- ohne Aussteller-Snapshot
  s2 := pg_temp.state(format(rpc, '81800000-0000-4000-8000-000000000073', a, a));   -- Empfaenger kein Objekt
  s3 := pg_temp.state(format(rpc, '81800000-0000-4000-8000-000000000074', b, b));   -- fremder Inhaber
  s4 := pg_temp.state(format(rpc, '81800000-0000-4000-8000-000000000041', a, a));   -- schon 'sent' (T4)
  s5 := pg_temp.state(format(rpc, (SELECT v FROM ctx WHERE k = 'zu'), a, a));         -- ZU-Beleg
  s6 := pg_temp.state(format(rpc, (SELECT v FROM ctx WHERE k = 'gegenbeleg'), a, a)); -- Gegenbeleg
  SELECT count(*) FILTER (WHERE status = 'draft' AND invoice_number IS NULL) AS offen INTO r
    FROM public.invoices WHERE id IN ('81800000-0000-4000-8000-000000000072', '81800000-0000-4000-8000-000000000073',
                                      '81800000-0000-4000-8000-000000000074');
  PERFORM pg_temp.fall('T7b rechnung_abschliessen lehnt ab (Snapshot, fremd, kein Entwurf, ZU, Gegenbeleg)',
    s1 = '23514' AND s2 = '23514' AND s3 = '42501' AND s4 = '23514' AND s5 = '23514' AND s6 = '23514' AND r.offen = 3,
    format('ohneSnap=%s keinObjekt=%s fremd=%s sent=%s zu=%s gegen=%s; unveraendert=%s/3', s1, s2, s3, s4, s5, s6, r.offen));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('T7b rechnung_abschliessen lehnt ab (Snapshot, fremd, kein Entwurf, ZU, Gegenbeleg)', false, SQLSTATE || ' ' || SQLERRM);
END $$;

DO $$
DECLARE au boolean; an boolean; sr boolean;
BEGIN
  au := has_function_privilege('authenticated', 'public.rechnung_abschliessen(uuid,uuid,uuid)', 'EXECUTE');
  an := has_function_privilege('anon', 'public.rechnung_abschliessen(uuid,uuid,uuid)', 'EXECUTE');
  sr := has_function_privilege('service_role', 'public.rechnung_abschliessen(uuid,uuid,uuid)', 'EXECUTE');
  PERFORM pg_temp.fall('T7c rechnung_abschliessen nur service_role', NOT au AND NOT an AND sr,
    format('authenticated=%s anon=%s service_role=%s', au, an, sr));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('T7c rechnung_abschliessen nur service_role', false, SQLSTATE || ' ' || SQLERRM);
END $$;

-- T8 rechnung_zahlung_buchen auf Entwurf: Abschluss zuerst, Journaltext mit der neuen Nummer
DO $$
DECLARE pruef text; r record; txt text;
BEGIN
  PERFORM pg_temp.entwurf('81800000-0000-4000-8000-000000000081', 'privat', DATE '2025-12-30');
  PERFORM public.rechnung_zahlung_buchen('81800000-0000-4000-8000-000000000081', '80000000-0000-4000-8000-00000000000a',
    '80000000-0000-4000-8000-00000000000a', 40, CURRENT_DATE, '1000', 'Kasse', 'offen', NULL, NULL, 'T0180', 'bar');
  pruef := pg_temp.abgeschlossen('81800000-0000-4000-8000-000000000081');
  SELECT status, payment_status, invoice_number INTO r FROM public.invoices WHERE id = '81800000-0000-4000-8000-000000000081';
  SELECT string_agg(reference_text, ' | ') INTO txt FROM public.belegliste WHERE invoice_id = '81800000-0000-4000-8000-000000000081';
  PERFORM pg_temp.fall('T8a Teilzahlung auf Entwurf: sent/partial, Nummer, Journaltext mit Nummer',
    pruef = 'ok' AND r.status = 'sent' AND r.payment_status = 'partial' AND r.invoice_number IS NOT NULL
      AND txt = 'Zahlungseingang Rechnung ' || r.invoice_number,
    format('%s; status=%s/%s journal="%s"', pruef, r.status, r.payment_status, txt));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('T8a Teilzahlung auf Entwurf: sent/partial, Nummer, Journaltext mit Nummer', false, SQLSTATE || ' ' || SQLERRM);
END $$;

DO $$
DECLARE s text; st text; z int; b int;
BEGIN
  PERFORM pg_temp.entwurf('81800000-0000-4000-8000-000000000082', 'privat', NULL, false);
  s := pg_temp.state($q$ SELECT public.rechnung_zahlung_buchen('81800000-0000-4000-8000-000000000082',
        '80000000-0000-4000-8000-00000000000a', '80000000-0000-4000-8000-00000000000a', 40, CURRENT_DATE,
        '1000', 'Kasse', 'offen', NULL, NULL, 'T0180', 'bar') $q$);
  SELECT status INTO st FROM public.invoices WHERE id = '81800000-0000-4000-8000-000000000082';
  SELECT count(*) INTO z FROM public.rechnung_zahlungen WHERE invoice_id = '81800000-0000-4000-8000-000000000082';
  SELECT count(*) INTO b FROM public.belegliste WHERE invoice_id = '81800000-0000-4000-8000-000000000082';
  PERFORM pg_temp.fall('T8b Zahlung auf Entwurf ohne Snapshot abgelehnt, nichts gebucht',
    s = '23514' AND st = 'draft' AND z = 0 AND b = 0, format('sqlstate=%s status=%s zahlungen=%s belege=%s', s, st, z, b));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('T8b Zahlung auf Entwurf ohne Snapshot abgelehnt, nichts gebucht', false, SQLSTATE || ' ' || SQLERRM);
END $$;

DO $$
DECLARE pruef text; r record; txt text;
BEGIN
  PERFORM pg_temp.entwurf('81800000-0000-4000-8000-000000000083', 'bg', DATE '2025-12-30');
  PERFORM public.rechnung_zahlung_buchen('81800000-0000-4000-8000-000000000083', '80000000-0000-4000-8000-00000000000a',
    '80000000-0000-4000-8000-00000000000a', 100, CURRENT_DATE, '1200', 'Bank', 'offen', NULL, NULL, 'T0180', 'ueberweisung');
  pruef := pg_temp.abgeschlossen('81800000-0000-4000-8000-000000000083');
  SELECT status, payment_status, invoice_number INTO r FROM public.invoices WHERE id = '81800000-0000-4000-8000-000000000083';
  SELECT string_agg(reference_text, ' | ') INTO txt FROM public.belegliste WHERE invoice_id = '81800000-0000-4000-8000-000000000083';
  PERFORM pg_temp.fall('T8c Vollzahlung auf Entwurf: paid, Nummer, Journaltext mit Nummer',
    pruef = 'ok' AND r.status = 'paid' AND r.payment_status = 'paid' AND txt = 'Zahlungseingang Rechnung ' || r.invoice_number,
    format('%s; status=%s/%s journal="%s"', pruef, r.status, r.payment_status, txt));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.fall('T8c Vollzahlung auf Entwurf: paid, Nummer, Journaltext mit Nummer', false, SQLSTATE || ' ' || SQLERRM);
END $$;

-- Auswertung
DO $$
DECLARE n int; f int; liste text;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE NOT ok), string_agg(fall, '; ' ORDER BY fall) FILTER (WHERE NOT ok)
    INTO n, f, liste FROM erg;
  IF n <> 16 THEN RAISE EXCEPTION 'FAIL: % statt 16 Faelle gelaufen', n; END IF;
  IF f > 0 THEN RAISE EXCEPTION 'FAIL: % von % Faellen rot: %', f, n, liste; END IF;
  RAISE NOTICE 'PASS: 0180 alle % Faelle gruen', n;
END $$;

ROLLBACK;
