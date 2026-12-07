import { test } from 'node:test';
import assert from 'node:assert/strict';

import { katalogOffen, anzahlEinzahl, leistungLoeschFehlerText, loescheLeistung } from './leistungen-feinschliff.js';

test('katalogOffen: offen nur, solange nichts eingerichtet ist', () => {
  assert.equal(katalogOffen({ eingerichtet: 0, gesamt: 13, gewaehlt: null }), true);
  assert.equal(katalogOffen({ eingerichtet: 3, gesamt: 13, gewaehlt: null }), false);
  assert.equal(katalogOffen({ eingerichtet: 13, gesamt: 13, gewaehlt: null }), false);
  assert.equal(katalogOffen({ eingerichtet: 0, gesamt: 0, gewaehlt: null }), false);
});

test('katalogOffen: die Wahl der Person gewinnt', () => {
  assert.equal(katalogOffen({ eingerichtet: 3, gesamt: 13, gewaehlt: false }), false);
  assert.equal(katalogOffen({ eingerichtet: 13, gesamt: 13, gewaehlt: true }), true);
});

test('anzahlEinzahl: nur genau eine Leistung wird Einzahl', () => {
  assert.equal(anzahlEinzahl('1 Leistungen'), '1 Leistung');
  assert.equal(anzahlEinzahl('0 von 1 Leistungen'), '0 von 1 Leistung');
  assert.equal(anzahlEinzahl('11 Leistungen'), '11 Leistungen');
  assert.equal(anzahlEinzahl('1 von 21 Leistungen'), '1 von 21 Leistungen');
  assert.equal(anzahlEinzahl('2 Leistungen'), '2 Leistungen');
  assert.equal(anzahlEinzahl(''), '');
});

test('leistungLoeschFehlerText: Terminbezug nur bei echtem Fremdschlüssel', () => {
  assert.match(leistungLoeschFehlerText({ code: '23503', message: 'update or delete on table "services" violates foreign key constraint' }), /in Terminen verwendet/);
  assert.equal(leistungLoeschFehlerText({ code: '23503', message: 'PHYSIO_SOURCE_OWNER_MISSING' }), 'Leistung konnte nicht gelöscht werden.');
  assert.match(leistungLoeschFehlerText({ code: '40001', message: 'PHYSIO_SOURCE_OWNER_BUSY' }), /erneut versuchen/);
  assert.match(leistungLoeschFehlerText({ code: 'PT409' }), /erneut versuchen/);
  assert.equal(leistungLoeschFehlerText(null), 'Leistung konnte nicht gelöscht werden.');
});

/**
 * Attrappe: from('services').delete().eq().select() → { data, error }
 * @param {{ data: any, error: any }} antwort
 * @param {any[][]} [aufrufe]
 */
function sbAttrappe(antwort, aufrufe = []) {
  return { from: (/** @type {string} */ t) => ({ delete: () => ({ eq: (/** @type {string} */ k, /** @type {string} */ v) => ({ select: async (/** @type {string} */ s) => { aufrufe.push([t, k, v, s]); return antwort; } }) }) }) };
}

test('loescheLeistung: Erfolg nur mit zurückgelesener Zeile', async () => {
  /** @type {string[]} */
  const toasts = [];
  /** @type {any[][]} */
  const aufrufe = [];
  const ok = await loescheLeistung({ supabase: sbAttrappe({ data: [{ id: 's1' }], error: null }, aufrufe), id: 's1', showToast: (m) => toasts.push(m) });
  assert.equal(ok, true);
  assert.deepEqual(aufrufe, [['services', 'id', 's1', 'id']]);
  assert.equal(toasts.length, 0);
});

test('loescheLeistung: 0 Zeilen (RLS) meldet fehlende Berechtigung', async () => {
  /** @type {(string|undefined)[][]} */ const toasts = [];
  const ok = await loescheLeistung({ supabase: sbAttrappe({ data: [], error: null }), id: 's1', showToast: (m, art) => toasts.push([m, art]) });
  assert.equal(ok, false);
  assert.match(String(toasts[0][0]), /keine Berechtigung/);
  assert.equal(toasts[0][1], 'error');
});

test('loescheLeistung: Fremdschlüssel meldet Terminbezug', async () => {
  /** @type {string[]} */ const toasts = []; const alt = console.error; console.error = () => {};
  try {
    const ok = await loescheLeistung({ supabase: sbAttrappe({ data: null, error: { code: '23503', message: 'fk' } }), id: 's1', showToast: (m) => toasts.push(m) });
    assert.equal(ok, false);
    assert.match(toasts[0], /in Terminen verwendet/);
  } finally { console.error = alt; }
});
