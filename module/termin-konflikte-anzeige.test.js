import { test } from 'node:test';
import assert from 'node:assert/strict';
import { konfliktAnzeige } from './termin-konflikte.js';

// Befund B4 (01.12.2026): Der Grund gehörte zur gewählten Zeit, stand aber unter jedem Vorschlag.
test('Konflikt: Grund einmal mit Bezug auf die gewählte Zeit, Vorschläge ohne fremden Grund', () => {
  const a = konfliktAnzeige({ konflikte: [{ grund: 'Termin liegt außerhalb der Arbeitszeit.' }],
    vorschlaege: [{ label: '02.12.2026 · 09:00', startIso: '2026-12-02T08:00:00.000Z' }, { label: 'Raum 2' }] });
  assert.equal(a.text, 'Gewählte Zeit: Termin liegt außerhalb der Arbeitszeit.');
  assert.equal(a.frei, false);
  assert.deepEqual(a.knoepfe.map((k) => k.text), ['Stattdessen 02.12.2026 · 09:00 übernehmen', 'Vorschlag: Raum 2 übernehmen']);
  assert.ok(a.knoepfe.every((k) => !k.text.includes('Arbeitszeit')));
  assert.equal(a.knoepfe[0].v.startIso, '2026-12-02T08:00:00.000Z');
});

test('Kein Konflikt: „Termin frei.“, keine Knöpfe', () => {
  const a = konfliktAnzeige({ konflikte: [], vorschlaege: [] });
  assert.equal(a.text, 'Termin frei.');
  assert.equal(a.frei, true);
  assert.equal(a.knoepfe.length, 0);
});
