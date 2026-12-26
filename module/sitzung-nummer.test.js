import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sitzungVonMenge } from './sitzung-nummer.js';
import { heilmittelText } from './heilmittel-anzeige.js';

test('sitzungVonMenge: bis zur verordneten Menge wie bisher, darüber nur die Nummer', () => {
  assert.equal(sitzungVonMenge(4, 6), '4/6');
  assert.equal(sitzungVonMenge(5, 5), '5/5');
  assert.equal(sitzungVonMenge(4, 6, ' von '), '4 von 6');
  assert.equal(sitzungVonMenge(6, 5), 'Nr. 6');
  assert.equal(sitzungVonMenge(6, 5, ' von '), 'Nr. 6');
  assert.equal(sitzungVonMenge('10', '9'), 'Nr. 10', 'als Zahl verglichen, nicht als Text');
  assert.equal(sitzungVonMenge('9', '10'), '9/10');
  assert.equal(sitzungVonMenge(6, '?'), '6/?', 'Menge unbekannt: unverändert');
});

test('Titel der Terminmaske (dashboard.js): Ersatz Nr. 6 von 5 steht dort nur als „Nr. 6“', async () => {
  const quelle = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  const [funktion] = quelle.match(/async function decorateBookingTitleWithSession\(bookingId\) \{[\s\S]*?\n\}/) || [];
  assert.ok(funktion);
  const titel = async (/** @type {number} */ session_number, /** @type {number | null} */ anzahl_einheiten) => {
    const el = { textContent: 'Termin' };
    /** @type {any} */
    const kette = { select: () => kette, eq: () => kette, maybeSingle: async () => ({ data: { session_number, prescriptions: { anzahl_einheiten, heilmittel: 'KG' } } }) };
    await new Function('supabase', 'document', 'sitzungVonMenge', 'heilmittelText', 'fb', `${funktion}; return decorateBookingTitleWithSession('b1');`)(
      { from: () => kette }, { getElementById: () => el }, sitzungVonMenge, heilmittelText, (/** @type {string} */ t) => t);   // fb: Physio-Wortlaut unverändert (E3)
    return el.textContent;
  };
  assert.equal(await titel(4, 6), 'Termin — Sitzung 4/6 · KG');
  assert.equal(await titel(6, null), 'Termin — Sitzung 6/? · KG');
  assert.equal(await titel(6, 5), 'Termin — Sitzung Nr. 6 · KG');
});
