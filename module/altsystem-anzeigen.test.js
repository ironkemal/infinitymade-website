// Übernommene, schon begonnene Ergo-Verordnung in den Anzeigen (E11a, Korrektur 1): „erbracht“ zählt die Einheiten aus dem
// alten System mit, Sitzungsnummern zählen nur Praxura-Termine, zu viel Kassiertes steht in der Geldzeile.
// Beispiel: 10 verordnet, 3 im alten System, 2 in Praxura → 5 von 10; der nächste Termin ist der 3. von 7.
import test from 'node:test';
import assert from 'node:assert/strict';

const VERMERK = 'Aus Altsystem übernommen am 20.10.2026. Teilweise im Altsystem erbracht: 3 Einheit(en), zuletzt am 12.10.2026.';
/** @type {Map<string, any>} */
const elemente = new Map();
const element = () => ({ style: {}, hidden: false, textContent: '', dataset: {}, classList: { add() {}, remove() {}, toggle() {} } });
globalThis.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => elemente.get(id) || null, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: element, body: element(), head: { appendChild() {} }, documentElement: element() });
globalThis.window = /** @type {any} */ (globalThis.window || { addEventListener() {}, location: { hostname: 'localhost', search: '' }, matchMedia: () => ({ matches: false, addEventListener() {} }) });

const { altsystemSumme, altsystemLetzterTag } = await import('./sitzung-abgleich.js');
const { physioZaehler } = await import('./verordnung-uebersicht.js');
const { umsatzRetterAufbereiten } = await import('./ueberblick-listen.js');
const { erbrachteEinheiten } = await import('./zuzahlung-korrektur.js');
const { pruefePhysioMenge } = await import('./verordnung-einheiten.js');
const { zeichneRezeptFortschritt } = await import('./termin-aktionen.js');
const { euroZustand, warnzeileStand } = await import('./rezeptinfo-geld.js');
const { blockInhalt } = await import('./kalender-block.js');

/** @param {any} [extra] */
const rx = (extra = {}) => ({ id: 'v', therapie_bereich: 'ergo', anzahl_einheiten: 10, hinweise: VERMERK, behandlungsbeginn: '2026-10-05', status: 'in_therapy',
  prescription_sessions: [{ status: 'done' }, { status: 'done' }, { status: 'planned' }], ...extra });
const PHYSIO = { therapie_bereich: 'physio' };

test('Summe und letzter Tag aus dem Vermerk, nur bei Ergo', () => {
  assert.deepEqual([altsystemSumme(rx()), altsystemLetzterTag(rx())], [3, '2026-10-12']);
  assert.deepEqual([altsystemSumme(rx(PHYSIO)), altsystemLetzterTag(rx(PHYSIO))], [0, null]);
  assert.equal(altsystemLetzterTag(rx({ hinweise: 'Teilweise im Altsystem erbracht: 3 Einheit(en). Termin, zuletzt am 01.01.2026' })), null);
});

test('Akte und Liste: 5 von 10 erbracht, Physio weiter 2 von 10', () => {
  assert.deepEqual(physioZaehler(rx()), { erbracht: 5, verordnet: 10 });
  assert.deepEqual(physioZaehler(rx(PHYSIO)), { erbracht: 2, verordnet: 10 });
});

test('Terminpanel: Fortschritt 5 von 10; „letzte Behandlung“ bei 3 alten und 6 neuen', () => {
  for (const id of ['bkRxRemainingWrap', 'bkRxLetzterTermin', 'bkRxRemainingFill', 'bkRxRemainingText']) elemente.set(id, element());
  const zeichne = (/** @type {any} */ r, /** @type {number} */ current) => { zeichneRezeptFortschritt({ rx: r, total: 10, current }); return [elemente.get('bkRxRemainingText').textContent, elemente.get('bkRxLetzterTermin').hidden]; };
  assert.deepEqual(zeichne(rx(), 2), ['5 von 10 Behandlungen erbracht — noch 5 offen', true]);
  assert.equal(zeichne(rx(), 6)[1], false);
  assert.deepEqual(zeichne(rx(PHYSIO), 2), ['2 von 10 Behandlungen erbracht — noch 8 offen', true]);
});

test('Kalender: erster Praxura-Termin ist 1/7, Physio 1/10', () => {
  const block = (/** @type {any} */ r) => blockInhalt({ start_time: '2026-10-26T09:00:00Z', end_time: '2026-10-26T09:45:00Z', customer_name: 'Mia Test',
    prescription_sessions: [{ session_number: 1, prescriptions: r }] }, [], { ICON: {}, escapeHtml: String });
  assert.match(block(rx()), /\b1\/7\b/);
  assert.match(block(rx(PHYSIO)), /\b1\/10\b/);
});

test('Umsatz-Hinweise: Pause zählt ab dem letzten alten Tag, Folgeverordnung nach den alten Einheiten', () => {
  const hinweis = (/** @type {any} */ r, /** @type {any[]} */ termine, /** @type {any[]} */ sitzungen, /** @type {string} */ heute) => umsatzRetterAufbereiten([r], termine, sitzungen, heute)[0]?.art;
  // 21.10.: seit dem ersten alten Tag (05.10.) 16 Tage, seit dem letzten (12.10.) nur 9.
  const zeile = umsatzRetterAufbereiten([rx()], [], [], '2026-10-21')[0];
  assert.equal(zeile.etikett, 'Unterbrechung droht');
  assert.equal(umsatzRetterAufbereiten([rx(PHYSIO)], [], [], '2026-10-21')[0].etikett, 'Unterbrechung >14 T.');
  const sieben = Array.from({ length: 7 }, (_, i) => ({ prescription_id: 'v', status: 'done', done_at: `2026-10-${20 + i}T09:00:00Z` }));
  assert.notEqual(hinweis(rx(), [], sieben, '2026-11-20'), 'unterbrechung', 'alle 10 Einheiten erbracht, keine Pause mehr');
  assert.equal(hinweis(rx(PHYSIO), [], sieben, '2026-11-20'), 'unterbrechung');
});

test('Zuzahlungskorrektur: Vorbelegung 5; Doppelbehandlung 3 alte + 2 × 2 = 7; je Heilmittelzeile gedeckelt', () => {
  assert.equal(erbrachteEinheiten(rx()), 5);
  assert.equal(erbrachteEinheiten(rx({ doppelbehandlung: true })), 7);
  assert.equal(erbrachteEinheiten(rx(PHYSIO)), 2);
  const zwei = rx({ hinweise: VERMERK.replace('3 Einheit(en)', '3 Einheit(en) (Zeile 1: 2, Zeile 2: 1)'), heilmittel_items: [{ einheiten: 6 }, { einheiten: 4 }],
    prescription_sessions: [{ status: 'done', heilmittel_index: 0 }, { status: 'done', heilmittel_index: 1 }] });
  assert.equal(erbrachteEinheiten(zwei), 5);
});

test('Menge senken: nie unter alte plus neue Einheiten', () => {
  assert.equal(pruefePhysioMenge(5, { alt: 10, erbrachteTermine: 2, altsystem: 3 }), null);
  assert.match(String(pruefePhysioMenge(4, { alt: 10, erbrachteTermine: 2, altsystem: 3 })), /3 Einheiten im alten System und 2 Termine in Praxura/);
  assert.match(String(pruefePhysioMenge(2, { alt: 10, altsystem: 3 })), /3 Einheiten im alten System schon erbracht/);
  assert.equal(pruefePhysioMenge(6, { alt: 10, erbrachteTermine: 2, doppelbehandlung: true, altsystem: 3 }), null);
});

// 3 alte Einheiten, dann Abbruch: Soll 3 × 5,93 + 10 = 27,79 €. Voll kassiert waren 69,30 € → 41,51 € zu viel.
const stand = (/** @type {any} */ extra = {}) => ({ zahler: 'gkv', gesamt: 0, gesamtSoll: 27.79, abzug: 69.3, guthaben: 0, befreit: false, unbekannt: false, kassiert: null, ...extra });
const glatt = (/** @type {string} */ t) => t.replace(/\u00a0/g, ' ');

test('Geldzeile: 41,51 € zu viel statt „fällt keine Zuzahlung an“', () => {
  const z = euroZustand(rx(), stand(), null);
  assert.equal(glatt(z.text), '41,51 € zu viel');
  assert.match(glatt(z.titel), /Gezahlt 69,30 €, fällig 27,79 €: 41,51 € erstatten/);
  assert.equal(glatt(euroZustand(rx(), stand({ guthaben: 41.51 }), null).text), '69,30 €');
  assert.match(euroZustand(rx(), stand({ guthaben: 41.51 }), null).titel, /als Guthaben gutgeschrieben/);
});

test('Geldzeile: alter Betrag 40 € und 29,30 € in Praxura → 41,51 € zu viel, nicht nur 29,30 €', () => {
  assert.equal(glatt(euroZustand(rx({ zuzahlung_kassiert_am: '2026-10-26' }), stand({ abzug: 40, kassiert: 29.3 }), null).text), '41,51 € zu viel');
});

test('Gelbe Zeile: alles durch den alten Betrag gedeckt → nichts zu kassieren; offener Rest und Physio unverändert', () => {
  const offen = (/** @type {any} */ r, /** @type {any} */ s) => warnzeileStand({ rx: r, stand: s }).nichtsOffen;
  assert.equal(offen(rx(), stand()), true);
  assert.equal(offen(rx(), stand({ abzug: 27.79, gesamtSoll: 39.65, gesamt: 11.86 })), false);
  assert.equal(offen(rx({ zuzahlung_kassiert_am: '2026-10-26' }), stand()), false);
  assert.equal(offen(rx(PHYSIO), stand()), false);
});

test('Geldzeile: genau gezahlt, noch unbekannt oder Physio bleibt wie bisher', () => {
  assert.equal(euroZustand(rx(), stand({ abzug: 27.79 }), null).titel, 'Für diese Verordnung fällt keine Zuzahlung an');
  assert.equal(euroZustand(rx(), stand({ unbekannt: true }), null).text, '—');
  assert.equal(euroZustand(rx(PHYSIO), stand(), null).titel, 'Für diese Verordnung fällt keine Zuzahlung an');
});

test('Mehr verordnet als zulässig: Anzeigen zählen gegen 10, der Kalender gegen 7; Logopädie zeigt weiter 12 (E6e)', () => {
  const zwoelf = { anzahl_einheiten: 12, heilmittel_items: [{ code: 'X4102', einheiten: 12, einheiten_zulaessig: 10 }] };
  for (const id of ['bkRxRemainingWrap', 'bkRxLetzterTermin', 'bkRxRemainingFill', 'bkRxRemainingText']) elemente.set(id, element());
  const zeichne = (/** @type {any} */ r, /** @type {number} */ current) => { zeichneRezeptFortschritt({ rx: r, total: 12, current }); return [elemente.get('bkRxRemainingText').textContent, elemente.get('bkRxLetzterTermin').hidden]; };
  assert.deepEqual(zeichne(rx(zwoelf), 6), ['9 von 10 Behandlungen erbracht — noch 1 offen', false], 'die letzte Behandlung wird angesagt');
  assert.match(zeichne(rx(zwoelf), 7)[0], /^10 von 10 .*aufgebraucht/);
  assert.match(zeichne(rx({ ...zwoelf, therapie_bereich: 'logo' }), 7)[0], /^7 von 12 /);
  assert.deepEqual(physioZaehler(rx(zwoelf)), { erbracht: 5, verordnet: 10 });
  assert.deepEqual(physioZaehler(rx({ ...zwoelf, therapie_bereich: 'logo' })), { erbracht: 2, verordnet: 12 });
  const block = blockInhalt({ start_time: '2026-10-26T09:00:00Z', end_time: '2026-10-26T09:45:00Z', customer_name: 'Mia Test',
    prescription_sessions: [{ session_number: 3, prescriptions: rx(zwoelf) }] }, [], { ICON: {}, escapeHtml: String });
  assert.match(block, /\b3\/7\b/);
});
