-- 0210_ergo_doppelbehandlung_abrunden.sql
-- Ergotherapie: Kürzt die zulässige Menge eine Doppelbehandlung auf eine ungerade Zahl, wird abgerundet, wie im Browser
-- (zeilenTermine() in module/sitzung-abgleich.js). 0204 rundete auf: 12 verordnet, 10 zulässig, 3 im alten System ergab
-- 4 statt 3 Termine. Die Verordnung wäre nie „fertig“ geworden, der vierte Termin nicht abrechenbar.
-- Ungekürzte Zeilen, Physio und Logopädie rechnen wie bisher. Nur CREATE OR REPLACE, Rechte bleiben. Braucht 0204.
-- SaaS: angewandt 29.12.2026 (Ledger 20261229202333)
-- Test: db/tests/0210_ergo_doppelbehandlung_abrunden.test.sql
-- ZAEHLER: unverändert

CREATE OR REPLACE FUNCTION public.heilmittel_sitzungen(p_bereich text, p_items jsonb, p_anzahl integer, p_doppel boolean, p_alt integer[] DEFAULT '{}')
 RETURNS TABLE(platz integer, sitzungen integer)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  WITH zeilen AS (
    SELECT item, nr FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_items) = 'array' THEN p_items ELSE '[]'::jsonb END) WITH ORDINALITY z(item, nr)
  ), quelle AS (
    SELECT item, nr FROM zeilen WHERE EXISTS (SELECT FROM zeilen WHERE item->>'einheiten' IS NOT NULL)
    UNION ALL
    SELECT jsonb_build_object('einheiten', greatest(0, p_anzahl - (SELECT coalesce(sum(a), 0) FROM unnest(p_alt) a)), 'doppelbehandlung', p_doppel), 1
      WHERE NOT EXISTS (SELECT FROM zeilen WHERE item->>'einheiten' IS NOT NULL)
  )
  SELECT nr::integer, CASE WHEN gekuerzt_doppelt THEN floor(termine) ELSE ceil(termine) END::integer FROM (
  SELECT nr, greatest(0, CASE WHEN p_bereich IS DISTINCT FROM 'physio' AND item->>'einheiten_zulaessig' ~ '^[0-9]{1,6}$'
      THEN least((item->>'einheiten')::numeric, (item->>'einheiten_zulaessig')::numeric) ELSE (item->>'einheiten')::numeric END
      - CASE WHEN EXISTS (SELECT FROM zeilen WHERE item->>'einheiten' IS NOT NULL) THEN coalesce(p_alt[nr::integer], 0) ELSE 0 END)
    / CASE WHEN item->>'doppelbehandlung' = 'true' THEN 2 ELSE 1 END AS termine,
    -- Der CASE hält die Umwandlung von anderem als Ziffern fern; NULL (kein zulässiger Wert) zählt als nicht gekürzt.
    p_bereich = 'ergo' AND item->>'doppelbehandlung' = 'true' AND CASE WHEN item->>'einheiten_zulaessig' ~ '^[0-9]{1,6}$'
      THEN (item->>'einheiten_zulaessig')::numeric < (item->>'einheiten')::numeric END AS gekuerzt_doppelt
  FROM quelle WHERE item->>'einheiten' ~ '^[0-9]{1,6}$') t;
$function$;
