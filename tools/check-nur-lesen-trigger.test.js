// Tests für tools/check-nur-lesen-trigger.mjs (0170, onprem O-279). Synthetische SQL-Texte.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pruefe, AUSNAHMEN } from './check-nur-lesen-trigger.mjs';

const KOPF = '-- LAST MIGRATION:     20261208144830 0164_reaktivieren_und_standort_loeschschutz\n';
const SCHEMA_SQL = 'CREATE TABLE public.leads (\n);\nCREATE TABLE public.services (\n);\nCREATE TABLE public.profiles (\n);\nCREATE TABLE public."fußstatus" (\n);\n';

/** @param {string} tabelle @param {string} cmd @param {string} rollen @param {string} [art] */
const pol = (tabelle, cmd, rollen, art = 'PERMISSIVE') =>
  `CREATE POLICY p_${tabelle.replace(/"/g, "")}_${cmd.toLowerCase()} ON public.${tabelle}\n  AS ${art}\n  FOR ${cmd}\n  TO ${rollen}\n  USING (true);\n`;

test('Schreib-Policies verlangen den Trigger, Lesen und Ausnahmen nicht', () => {
  const schemaRls = KOPF + pol('leads', 'ALL', 'authenticated') + pol('services', 'SELECT', 'anon, authenticated')
    + pol('profiles', 'UPDATE', 'authenticated') + pol('"fußstatus"', 'INSERT', 'PUBLIC');
  const r = pruefe({ schemaRls, schemaSql: SCHEMA_SQL, migrationen: [] });
  assert.deepEqual(r.benoetigt, ['fußstatus', 'leads']);
  assert.deepEqual(r.fehlend, ['fußstatus', 'leads']);
  assert.ok('profiles' in AUSNAHMEN);
});

test('Liste in einer Migration deckt ab, auch mit Umlaut', () => {
  const schemaRls = KOPF + pol('leads', 'ALL', 'authenticated') + pol('"fußstatus"', 'INSERT', 'PUBLIC');
  const migrationen = [{ name: '0170_x.sql', sql: "DO $$ DECLARE nur_lesen_tabellen text[] := ARRAY['leads', 'fußstatus']; BEGIN END $$;" }];
  assert.deepEqual(pruefe({ schemaRls, schemaSql: SCHEMA_SQL, migrationen }).fehlend, []);
});

test('Trigger im Abzug deckt ab', () => {
  const schemaRls = KOPF + pol('leads', 'INSERT', 'authenticated')
    + 'CREATE TRIGGER nur_lesen_sperre BEFORE INSERT OR DELETE OR UPDATE ON leads FOR EACH STATEMENT EXECUTE FUNCTION nur_lesen_sperre();\n';
  assert.deepEqual(pruefe({ schemaRls, schemaSql: SCHEMA_SQL, migrationen: [] }).fehlend, []);
});

test('RESTRICTIVE, nur anon und fremde Schemas zaehlen nicht', () => {
  const schemaRls = KOPF + pol('leads', 'INSERT', 'authenticated', 'RESTRICTIVE') + pol('services', 'INSERT', 'anon')
    + 'CREATE POLICY s ON storage.objects AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (true);\n';
  assert.deepEqual(pruefe({ schemaRls, schemaSql: SCHEMA_SQL, migrationen: [] }).benoetigt, []);
});

test('Migration nach dem Abzug: DROP POLICY nimmt Tabelle heraus, neue Policy fuegt hinzu', () => {
  const schemaRls = KOPF + pol('leads', 'INSERT', 'authenticated');
  const migrationen = [
    { name: '0169_a.sql', sql: 'DROP POLICY IF EXISTS p_leads_insert ON public.leads;' },
    { name: '0167_b.sql', sql: 'CREATE POLICY neu ON public.services FOR UPDATE TO authenticated USING (true);' },
  ];
  const r = pruefe({ schemaRls, schemaSql: SCHEMA_SQL, migrationen });
  assert.deepEqual(r.benoetigt, ['services']);
  assert.deepEqual(r.fehlend, ['services']);
});

test('Box-Tabelle (nicht im SaaS-Abzug) aus alter Migration wird erkannt; SaaS-Tabelle aus alter Migration nicht doppelt', () => {
  const migrationen = [
    { name: '0110_box.sql', sql: 'CREATE TABLE IF NOT EXISTS public.box_only (id int);\nCREATE POLICY b ON public.box_only USING (true);' },
    { name: '0100_alt.sql', sql: 'CREATE POLICY alt ON public.leads FOR INSERT TO authenticated WITH CHECK (true);' },
  ];
  const r = pruefe({ schemaRls: KOPF, schemaSql: SCHEMA_SQL, migrationen });
  assert.deepEqual(r.benoetigt, ['box_only']);   // FOR fehlt = ALL, TO fehlt = PUBLIC
});
