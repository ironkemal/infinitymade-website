-- 0152_praxis_ueberschreibung.sql
-- SaaS: angewandt 07.12.2026 (Management-API, Melih-GO)
--
-- Zweck: Der Betreiber kann pro Praxis (SaaS) die Mitarbeitergrenze und die Standort-Freigabe
-- setzen, ohne den Plan zu aendern (Plan "Betreiber-Verwaltung", Schritt 4). Bisher ist
-- SAAS_MITARBEITER_LIMITS im Code fest, und eine Ausnahme ging nur per SQL.
--
--   * praxis_ueberschreibung: eine Zeile je Inhaber:in, nur service_role (RLS an, keine Policy,
--     alle Rechte fuer anon/authenticated entzogen). Die Ops-Route schreibt, das Backend liest.
--   * max_mitarbeiter NULL = keine Ueberschreibung; mitarbeiter_unbegrenzt = true hebt die Grenze auf.
--   * mehrere_standorte = true gibt Standorte frei, auch wenn der Plan es nicht tut.
--   * Aenderungen werden NICHT hier, sondern im Backend in data_access_log protokolliert
--     (resource betreiber_ueberschreibung, vorher/nachher/Grund).
--
-- Box: Die Tabelle bleibt dort leer und ungelesen (Cockpit laeuft nur im SaaS, Box-Grenzen kommen
-- aus der Lizenz). Reine Ergaenzung; nichts umbenannt oder geloescht (:beta/:stable laufen parallel).

CREATE TABLE IF NOT EXISTS public.praxis_ueberschreibung (
  owner_id uuid PRIMARY KEY REFERENCES public.profiles(id),
  max_mitarbeiter integer CHECK (max_mitarbeiter IS NULL OR (max_mitarbeiter >= 0 AND max_mitarbeiter <= 1000)),
  mitarbeiter_unbegrenzt boolean NOT NULL DEFAULT false,
  mehrere_standorte boolean NOT NULL DEFAULT false,
  notiz text CHECK (notiz IS NULL OR char_length(notiz) <= 300),
  gesetzt_von text,
  gesetzt_am timestamp with time zone NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.praxis_ueberschreibung IS '0152: Betreiber-Ausnahmen je Praxis (Mitarbeitergrenze, Standort-Freigabe). Nur service_role; Aenderungen stehen in data_access_log.';

ALTER TABLE public.praxis_ueberschreibung ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.praxis_ueberschreibung FROM PUBLIC;
REVOKE ALL ON TABLE public.praxis_ueberschreibung FROM anon;
REVOKE ALL ON TABLE public.praxis_ueberschreibung FROM authenticated;
GRANT ALL ON TABLE public.praxis_ueberschreibung TO service_role;
