-- Nachweis für 0210: Termine je Zeile, gleich wie zeilenTermine() in module/sitzung-abgleich.js. Reine Funktion, keine Daten.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.n(p_bereich text, p_item jsonb, p_alt integer[] DEFAULT '{}') RETURNS text LANGUAGE sql AS
  $$ SELECT string_agg(sitzungen::text, ',' ORDER BY platz) FROM public.heilmittel_sitzungen(p_bereich, jsonb_build_array(p_item), NULL, NULL, p_alt) $$;
CREATE TEMP TABLE erg AS SELECT fall, ist IS NOT DISTINCT FROM soll AS ok, ist, soll FROM (VALUES
  ('E1 6 verordnet, 5 zulässig, doppelt', pg_temp.n('ergo','{"einheiten":6,"einheiten_zulaessig":5,"doppelbehandlung":true}'), '2'),
  ('E2 12/10, 3 im alten System, doppelt', pg_temp.n('ergo','{"einheiten":12,"einheiten_zulaessig":10,"doppelbehandlung":true}','{3}'), '3'),
  ('E3 gerade gekürzt bleibt', pg_temp.n('ergo','{"einheiten":12,"einheiten_zulaessig":10,"doppelbehandlung":true}'), '5'),
  ('E4 ungekürzt rundet auf', pg_temp.n('ergo','{"einheiten":5,"doppelbehandlung":true}'), '3'),
  ('E5 zulässig gleich verordnet rundet auf', pg_temp.n('ergo','{"einheiten":5,"einheiten_zulaessig":5,"doppelbehandlung":true}'), '3'),
  ('E6 einfach gekürzt', pg_temp.n('ergo','{"einheiten":6,"einheiten_zulaessig":5}'), '5'),
  ('E7 unlesbarer Wert bricht nicht ab', pg_temp.n('ergo','{"einheiten":5,"einheiten_zulaessig":"x","doppelbehandlung":true}'), '3'),
  ('E8 Logopädie unverändert', pg_temp.n('stimme','{"einheiten":6,"einheiten_zulaessig":5,"doppelbehandlung":true}'), '3'),
  ('E9 Physio unverändert', pg_temp.n('physio','{"einheiten":5,"einheiten_zulaessig":3,"doppelbehandlung":true}'), '3'),
  ('E10 Rechte', concat_ws('/',has_function_privilege('anon','public.heilmittel_sitzungen(text,jsonb,integer,boolean,integer[])','EXECUTE'),has_function_privilege('authenticated','public.heilmittel_sitzungen(text,jsonb,integer,boolean,integer[])','EXECUTE')), 'f/t')
) v(fall, ist, soll);
SELECT CASE WHEN ok THEN 'PASS ' ELSE 'FAIL ' END || fall || CASE WHEN ok THEN '' ELSE ' ist=' || coalesce(ist,'NULL') || ' soll=' || soll END FROM erg;
DO $$ BEGIN IF EXISTS (SELECT FROM erg WHERE ok IS NOT TRUE) THEN RAISE EXCEPTION '0210: Test fehlgeschlagen'; END IF; END $$;
ROLLBACK;
