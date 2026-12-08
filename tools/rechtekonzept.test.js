import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kreisAus, parse, markdown } from './rechtekonzept.mjs';

const RLS = `-- LAST MIGRATION:     20261208144830 0164_x
ALTER TABLE public.notiz ENABLE ROW LEVEL SECURITY;

CREATE POLICY owner_only ON public.notiz
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING ((auth.uid() = owner_id));

CREATE POLICY "Team liest" ON public.notiz
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING ((EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = auth.uid()) AND (p.owner_id = notiz.owner_id)))));

CREATE TRIGGER notiz_schutz_trg BEFORE DELETE OR UPDATE ON notiz FOR EACH ROW EXECUTE FUNCTION notiz_schutz();
`;

test('Kreis: Inhaber, Team, Sonderregel', () => {
  assert.deepEqual(kreisAus('USING ((auth.uid() = owner_id))'), ['Inhaber:in']);
  assert.ok(kreisAus('FROM profiles p WHERE p.owner_id = x.owner_id').includes('Team derselben Praxis'));
  assert.deepEqual(kreisAus('USING ((status = 1))'), ['Sonderregel']);
});

test('Parse: Policies je Befehl, FOR ALL zählt überall, Trigger-Sperre', () => {
  const tab = parse(RLS);
  const n = tab.get('notiz');
  assert.equal(n.rls, true);
  assert.equal(n.policies.length, 2);
  assert.deepEqual(n.sperren, ['notiz_schutz_trg (delete or update)']);
  const md = markdown(tab, '0164_x');
  const zeile = md.split('\n').find((z) => z.startsWith('| `notiz`'));
  assert.match(zeile, /Team derselben Praxis \(`Team liest`\)/);
  assert.match(zeile.split('|')[6], /Inhaber:in \(`owner_only`, PUBLIC\)/); // DELETE-Spalte aus FOR ALL
});
