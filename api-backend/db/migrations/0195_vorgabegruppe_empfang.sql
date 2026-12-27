-- 0195_vorgabegruppe_empfang.sql — Vorgabegruppe „Sekreter“ heißt „Empfang“ (27.12.2026)
-- SaaS: angewandt 27.12.2026 (MCP, Ledger 20261227201929; Funktion live prüfsummengleich, 18 Gruppen umbenannt)
-- WAS: seed_default_groups_for_business() legt „Empfang“ statt „Sekreter“ an; bestehende Vorgabegruppen werden umbenannt.
-- WARUM: „Sekreter“ ist kein deutsches Wort und stand in jeder Praxis in der Team-Verwaltung (GO Melih 27.12.2026).
-- Nur der Name: IDs, Rechte (group_scopes) und Zuordnungen bleiben. Kein Code hängt an „Sekreter“ (db-ustasi).
-- Praxen mit eigener Gruppe „Empfang“ werden ausgelassen (UNIQUE business_id, name). Selbst angelegte Gruppen bleiben.
-- Test: db/tests/0195_vorgabegruppe_empfang.test.sql

CREATE OR REPLACE FUNCTION public.seed_default_groups_for_business()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_mit_id UUID;
  v_emp_id UUID;
  modules_mit TEXT[] := ARRAY['dashboard','calendar','customers','services','hours','notes','anamnese','prescriptions','team'];
  modules_emp TEXT[] := ARRAY['dashboard','calendar','customers','services','hours','b2c','team'];
  m TEXT;
BEGIN
  INSERT INTO public.employee_groups (business_id, name, is_default)
  VALUES (NEW.id, 'Mitarbeiter', TRUE)
  ON CONFLICT (business_id, name) DO NOTHING
  RETURNING id INTO v_mit_id;
  IF v_mit_id IS NULL THEN
    SELECT id INTO v_mit_id FROM public.employee_groups WHERE business_id = NEW.id AND name = 'Mitarbeiter';
  END IF;
  FOREACH m IN ARRAY modules_mit LOOP
    INSERT INTO public.group_scopes (group_id, module, has_access)
    VALUES (v_mit_id, m, TRUE)
    ON CONFLICT (group_id, module) DO NOTHING;
  END LOOP;

  INSERT INTO public.employee_groups (business_id, name, is_default)
  VALUES (NEW.id, 'Empfang', TRUE)
  ON CONFLICT (business_id, name) DO NOTHING
  RETURNING id INTO v_emp_id;
  IF v_emp_id IS NULL THEN
    SELECT id INTO v_emp_id FROM public.employee_groups WHERE business_id = NEW.id AND name = 'Empfang';
  END IF;
  FOREACH m IN ARRAY modules_emp LOOP
    INSERT INTO public.group_scopes (group_id, module, has_access)
    VALUES (v_emp_id, m, TRUE)
    ON CONFLICT (group_id, module) DO NOTHING;
  END LOOP;

  -- Ops legt den Standort an, die Praxis weist ihr Team ausdrücklich zu.
  IF NEW.ops_freigabe_id IS NOT NULL THEN RETURN NEW; END IF;

  -- O-251 (0130): Mitarbeiter, die vor dem ersten Standort angelegt wurden, diesem Standort zuordnen.
  INSERT INTO public.employee_business_assignments (employee_id, business_id, group_id)
  SELECT p.id, NEW.id, v_mit_id
    FROM public.profiles p
   WHERE p.owner_id = NEW.owner_id
     AND p.role = 'employee'
     AND p.is_active IS DISTINCT FROM false
     AND NOT EXISTS (SELECT 1 FROM public.employee_business_assignments e WHERE e.employee_id = p.id)
     AND NOT EXISTS (SELECT 1 FROM public.mitarbeiter_anstellung a
                      WHERE a.employee_id = p.id AND a.austritt_am IS NOT NULL AND a.austritt_am <= current_date)
  ON CONFLICT (employee_id, business_id) DO NOTHING;

  RETURN NEW;
END $function$;

UPDATE public.employee_groups g
   SET name = 'Empfang'
 WHERE g.name = 'Sekreter'
   AND g.is_default IS TRUE
   AND NOT EXISTS (
     SELECT 1 FROM public.employee_groups e
      WHERE e.business_id = g.business_id
        AND lower(btrim(e.name)) = 'empfang');
