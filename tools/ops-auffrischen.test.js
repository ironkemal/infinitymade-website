import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const quelle = readFileSync(new URL('../ops/app.js', import.meta.url), 'utf8');
const rumpf = quelle.match(/export function remountCurrent\(\) \{([\s\S]*?)\n\}/)?.[1] || '';

/** @param {{ offen?: boolean, feld?: any }} o */
const lauf = ({ offen = false, feld = null }) => {
  const views = { cockpit: { mounted: true } }; let gezeigt = 0;
  new Function('document', 'location', 'views', 'showView', rumpf)(
    { activeElement: feld, querySelector: () => (offen ? {} : null) }, { hash: '#cockpit' }, views, () => { gezeigt++; });
  return gezeigt;
};

test('Tabwechsel zeichnet nicht neu, solange etwas offen oder halb getippt ist', () => {
  const feld = (/** @type {string} */ value) => ({ value, matches: () => true });
  assert.equal(lauf({}), 1);
  assert.equal(lauf({ feld: feld('') }), 1);
  assert.equal(lauf({ offen: true }), 0);
  assert.equal(lauf({ feld: feld('halb') }), 0);
});
