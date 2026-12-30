-- 0200_patient_rufname_verstorben.sql — Rufname und „verstorben“ am Patienten
-- SaaS: angewandt 30.12.2026 (Ledger 20261230183127)
-- Test: db/tests/0200_patient_rufname_verstorben.test.sql
-- Rufname nur zur Ansprache im Team, nie in Abrechnung oder Dokumenten. „verstorben“ stoppt Erinnerung, Warteliste,
-- Mahnung und Ausfallrechnung; löscht nichts. Zwei Felder, weil der Sterbetag unbekannt sein kann.
-- Reihenfolge: zuerst diese Migration, dann der Code (er liest die Spalten).
-- ZAEHLER: unverändert

ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS rufname text,
  ADD COLUMN IF NOT EXISTS verstorben boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS verstorben_am date;

ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS leads_rufname_check;
ALTER TABLE public.leads ADD CONSTRAINT leads_rufname_check
  CHECK (rufname IS NULL OR (rufname = btrim(rufname) AND char_length(rufname) BETWEEN 1 AND 80));
ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS leads_verstorben_am_check;
ALTER TABLE public.leads ADD CONSTRAINT leads_verstorben_am_check
  CHECK (verstorben_am IS NULL OR verstorben);

COMMENT ON COLUMN public.leads.rufname IS 'Rufname zur Ansprache im Team. Nie in Abrechnung, Rechnung, Mahnung, Leistungsnachweis oder Therapiebericht: dort nur first_name/last_name.';
COMMENT ON COLUMN public.leads.verstorben IS 'true: keine Erinnerung, keine Warteliste, keine Mahnung, keine Ausfallrechnung ab Sterbetag. Löst keine Löschung aus (§ 630f Abs. 3 BGB).';
COMMENT ON COLUMN public.leads.verstorben_am IS 'Sterbetag, NULL = unbekannt. Nur zusammen mit verstorben = true.';
