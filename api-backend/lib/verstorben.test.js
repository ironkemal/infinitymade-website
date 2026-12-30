import { test } from 'node:test';
import assert from 'node:assert/strict';
import { istVerstorben, ausfallSperreVerstorben } from './verstorben.js';
import { einteilen, GRUND_TEXT, MITTEILUNG_OPTION_TEXT } from './sondertag-mitteilung.js';
import { namensPhrasen, findePatientendaten } from './support-phi-sperre.js';

test('istVerstorben nur bei echtem true', () => {
  assert.equal(istVerstorben({ verstorben: true }), true);
  for (const l of [null, undefined, {}, { verstorben: false }, { verstorben: null }]) assert.equal(istVerstorben(l), false);
});

test('Ausfallrechnung: vor dem Sterbetag erlaubt, ab dem Sterbetag nie, ohne Datum gesperrt', () => {
  const l = { verstorben: true, verstorben_am: '2026-12-10' };
  assert.equal(ausfallSperreVerstorben(l, '2026-12-09T09:00:00Z'), null);
  assert.match(String(ausfallSperreVerstorben(l, '2026-12-10T09:00:00Z')), /Sterbetag/);
  // 23:30 UTC am 09.12. ist in Berlin schon der 10.12.
  assert.match(String(ausfallSperreVerstorben(l, '2026-12-09T23:30:00Z')), /Sterbetag/);
  assert.match(String(ausfallSperreVerstorben({ verstorben: true, verstorben_am: null }, '2026-12-01T09:00:00Z')), /fehlt/);
  assert.equal(ausfallSperreVerstorben({ verstorben: false }, '2026-12-10T09:00:00Z'), null);
});

test('Erinnerung und Sondertag: trotz Einwilligung und Adresse keine Mail, sondern Liste mit Grund', () => {
  const termin = { id: 'b1', lead_id: 'l1', start_time: '2027-01-04T09:00:00Z' };
  const einw = new Map([['l1', [{ consent_type: 'datenschutz', text_version: 'datenschutz-v6-2026-11-05', text_snapshot: `[X] ${MITTEILUNG_OPTION_TEXT}: JA`, consented_at: '2026-11-06' }]]]);
  /** @param {boolean} verstorben */
  const lauf = (verstorben) => einteilen([{ termin, tag: null }], new Map([['l1', { email: 'a@example.invalid', verstorben }]]), einw, null, true);
  assert.equal(lauf(false).mail.length, 1);
  assert.equal(lauf(true).mail.length, 0);
  assert.equal(lauf(true).anruf[0].grund, 'verstorben');
  assert.ok(GRUND_TEXT.verstorben);
});

test('Support-Sperre erkennt den Rufnamen mit Nachnamen, nicht den Rufnamen allein', () => {
  const p = namensPhrasen([{ first_name: 'Johannes', rufname: 'Hannes', last_name: 'Beispielmann', title: null }]);
  assert.equal(findePatientendaten(['Termin von Hannes Beispielmann fehlt'], p).treffer, true);
  assert.equal(findePatientendaten(['Beispielmann, Hannes'], p).treffer, true);
  assert.equal(findePatientendaten(['Kollege Hannes hat angerufen'], p).treffer, false);
});
