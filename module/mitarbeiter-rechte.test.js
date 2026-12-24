import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RBAC_MODULES, hatRecht, gesperrteAkteReiter, renderRbacModulZeilen, berechneScopeOverrides } from './mitarbeiter-rechte.js';

const ids = { employeeId: 'e', businessId: 'b' };
/** Alle Checkboxen so, wie sie das Formular ohne Änderung zeigt. @param {Record<string, boolean>} gruppe */
const unveraendert = (gruppe) => Object.fromEntries([...renderRbacModulZeilen({}, gruppe, { ausfallFrei: true })
  .matchAll(/data-perm="([a-z0-9_]+)" (checked)?/g)].map((m) => [m[1], !!m[2]]));

test('Unterrecht ohne eigene Zeile folgt dem Hauptrecht (Bestand verliert nichts)', () => {
  for (const [unter, haupt] of [['warteliste', 'calendar'], ['aerzte', 'prescriptions'], ['rechnungen', 'abrechnung'], ['fussbefund', 'anamnese']]) {
    assert.equal(hatRecht({ [haupt]: true }, unter), true, unter);
    assert.equal(hatRecht({ [haupt]: true, [unter]: false }, unter), false, unter);
  }
});

test('Unterrecht erweitert nie: Hauptrecht aus = aus, auch mit eigener true-Zeile', () => {
  assert.equal(hatRecht({ abrechnung: false, rechnungen: true }, 'rechnungen'), false);
  assert.equal(hatRecht({ rechnungen: true }, 'rechnungen'), false);
});

test('Hauptrechte bleiben streng; Anatomiekarten offen bis abgewählt; ohne Rechte-Antwort alles zu', () => {
  assert.equal(hatRecht({}, 'calendar'), false);
  assert.equal(hatRecht({ calendar: /** @type {any} */ ('true') }, 'calendar'), false);
  assert.equal(hatRecht({}, 'anatomiekarten'), true);
  assert.equal(hatRecht({ anatomiekarten: false }, 'anatomiekarten'), false);
  assert.equal(hatRecht(null, 'anatomiekarten'), false);
});

test('Speichern ohne Änderung schreibt keine Zeile; Unterrechte nur als „aus“', () => {
  const gruppe = { calendar: true, prescriptions: true };
  const felder = unveraendert(gruppe);
  assert.deepEqual(berechneScopeOverrides({ checkedMap: felder, groupAccess: gruppe, ...ids }), []);
  assert.deepEqual(berechneScopeOverrides({ checkedMap: { ...felder, warteliste: false }, groupAccess: gruppe, ...ids }),
    [{ employee_id: 'e', business_id: 'b', module: 'warteliste', has_access: false }]);
});

test('Bezeichnungen wie in der Seitenleiste, kein B2B/B2C/OVERRIDE; jede ID nur einmal', () => {
  const html = renderRbacModulZeilen({ calendar: true }, {});
  assert.doesNotMatch(html, /B2B|B2C|OVERRIDE/);
  assert.match(html, /Zuweiser/); assert.match(html, /Patientenpost/);
  assert.equal(new Set(RBAC_MODULES.map((m) => m.id)).size, RBAC_MODULES.length);
});

test('jedes Panel-Recht aus dashboard.js steht im Katalog', () => {
  const s = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  const block = s.slice(s.indexOf('const SIDEBAR_TO_MODULE'), s.indexOf('async function renderSidebar'));
  const ziele = [...block.replace(/\/\/.*$/gm, '').matchAll(/:\s*'([a-z0-9_]+)'/g)].map((m) => m[1]).filter((z) => z !== 'settings');
  assert.ok(ziele.length > 15);
  for (const z of ziele) assert.ok(RBAC_MODULES.some((m) => m.id === z), z);
});

test('Akte: abgewählte Unterrechte und fehlendes Recht „Notizen“ blenden Reiter aus', () => {
  assert.deepEqual(gesperrteAkteReiter(null), []);
  assert.deepEqual(gesperrteAkteReiter({ notes: true, abrechnung: false, anamnese: false }), []);
  assert.deepEqual(gesperrteAkteReiter({ anamnese: true }), ['notes']);
  assert.deepEqual(gesperrteAkteReiter({ notes: true, abrechnung: true, rechnungen: false, fussbefund: false }), ['rechnungen', 'fussbefund']);
});
