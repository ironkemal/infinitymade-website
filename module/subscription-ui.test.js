// subscription-ui.js: auf der Box keine Cloud-Plananzeige neben der Lizenz (Boxtest 09.12.2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wireAboButtons } from './subscription-ui.js';

const IDS = ['setPlanValue', 'setStatusValue', 'accPlanBadge', 'settingsPaketSection', 'subPortalBtn', 'subUpgradeBtn'];
/** Kleiner Ersatz für document: merkt sich, was entfernt wurde. */
function seite() {
  const weg = new Set();
  const el = (id) => ({
    remove: () => weg.add(id),
    closest: () => ({ remove: () => weg.add(id) }),
    insertAdjacentHTML: () => {},
    addEventListener: () => {},
  });
  globalThis.document = /** @type {any} */ ({ getElementById: (id) => (IDS.includes(id) && !weg.has(id) ? el(id) : null) });
  return weg;
}

test('Box: Plan, Status, Badge, Paketinhalt und Portal-Knopf weg, Anfrage-Knopf bleibt', () => {
  const weg = seite();
  wireAboButtons({ istKutu: true, portalRedirect: () => {}, anfrageOeffnen: () => {} });
  assert.deepEqual([...weg].sort(), ['accPlanBadge', 'setPlanValue', 'setStatusValue', 'settingsPaketSection', 'subPortalBtn']);
});

test('SaaS: nichts wird entfernt', () => {
  const weg = seite();
  wireAboButtons({ istKutu: false, portalRedirect: () => {}, anfrageOeffnen: () => {} });
  assert.equal(weg.size, 0);
});
