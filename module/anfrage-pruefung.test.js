import { test } from 'node:test';
import assert from 'node:assert/strict';
import { berlinZuIso, pruefAnzeige, starteAnfragePruefung } from './anfrage-pruefung.js';

test('berlinZuIso: Winter +1 h, Sommer +2 h, unabhängig von Browser-Zeitzone', () => {
  assert.equal(berlinZuIso('2026-12-08', '15:00'), '2026-12-08T14:00:00.000Z');
  assert.equal(berlinZuIso('2026-07-08', '15:00:00'), '2026-07-08T13:00:00.000Z');
  assert.equal(berlinZuIso('2026-03-29', '04:00'), '2026-03-29T02:00:00.000Z'); // nach Umstellung
  assert.equal(berlinZuIso('', '15:00'), null);
  assert.equal(berlinZuIso('2026-12-08', ''), null);
});

test('berlinZuIso: Teildatum beim Tippen (Jahr 0002) wirft nicht (B-02, Gesamttest 10.12.)', () => {
  // datetime-local liefert beim Tippen des Jahres kurz "0002-12-10T10:00".
  assert.doesNotThrow(() => berlinZuIso('0002-12-10', '10:00'));
  assert.equal(berlinZuIso('0002-12-10', '10:00'), null);
  assert.equal(berlinZuIso('0999-12-10', '10:00'), null);
  assert.equal(berlinZuIso('1900-01-01', '10:00'), '1900-01-01T09:00:00.000Z');
});

test('pruefAnzeige: frei, Hinweis (buchbar) und Sperre unterscheiden sich', () => {
  assert.equal(pruefAnzeige({ konflikte: [] }).art, 'frei');
  const h = pruefAnzeige({ konflikte: [{ grund: 'Zertifikatsnachweis fehlt (MLD).', sperre: false }] });
  assert.equal(h.art, 'hinweis');
  assert.match(h.text, /trotzdem bestätigen/);
  const s = pruefAnzeige({ konflikte: [{ grund: 'Therapeut:in ist um 15:00 belegt.', sperre: true }, { grund: 'Pause', sperre: false }] });
  assert.equal(s.art, 'sperre');
  assert.match(s.text, /^Nicht möglich: Therapeut:in ist um 15:00 belegt\./);
  assert.doesNotMatch(s.text, /Pause/);
});

function fakeHost() { return /** @type {any} */ ({ textContent: '', hidden: true, style: {} }); }

test('Prüfung sendet Leistung und Zeitpunkt, zeigt Hinweis und verwirft veraltete Antworten', async () => {
  const host = fakeHost();
  /** @type {any[]} */ const aufrufe = [];
  let freigabe1;
  const fetchFn = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ opt) => {
    aufrufe.push({ url, body: JSON.parse(opt.body) });
    if (aufrufe.length === 1) await new Promise(r => { freigabe1 = r; });
    return { ok: true, json: async () => ({ konflikte: aufrufe.length === 1 ? [{ grund: 'ALT', sperre: true }] : [] }) };
  });
  const felder = { empId: 'e1', datum: '2026-12-08', zeit: '15:00', serviceId: 's1', dauer: 45 };
  const p = starteAnfragePruefung({ host, felder: () => felder, api: 'https://x/api', getToken: async () => 't', fetchFn });
  const erste = p.pruefen();
  await new Promise(r => setTimeout(r, 5));
  const zweite = p.pruefen();
  freigabe1();
  await Promise.all([erste, zweite]);
  assert.equal(aufrufe[0].url, 'https://x/api/booking/termin-pruefen');
  assert.deepEqual(aufrufe[0].body, { empId: 'e1', startIso: '2026-12-08T14:00:00.000Z', dauer: 45, serviceIds: ['s1'] });
  assert.equal(host.textContent, 'Termin frei ✓');   // die veraltete ALT-Sperre wurde verworfen
});

test('ohne Therapeut oder Zeit bleibt der Hinweis verborgen', async () => {
  const host = fakeHost();
  const p = starteAnfragePruefung({ host, felder: () => ({ empId: '', datum: '2026-12-08', zeit: '', serviceId: '', dauer: 30 }), api: 'x', getToken: async () => 't', fetchFn: /** @type {any} */ (async () => { throw new Error('nicht aufrufen'); }) });
  await p.pruefen();
  assert.equal(host.hidden, true);
});
