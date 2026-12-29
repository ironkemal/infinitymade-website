import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pruefeHeilmittelZeilen, normalizeBereich, pruefeItemsAenderung } from './heilmittel-zeilen.js?v=20261228za';

test('normalizeBereich normalisiert Fachbereiche korrekt', () => {
  // Physio-Varianten
  assert.equal(normalizeBereich('physio'), 'physio');
  assert.equal(normalizeBereich('Physiotherapie'), 'physio');
  assert.equal(normalizeBereich('physiotherapy'), 'physio');
  assert.equal(normalizeBereich('PHYSIOTHERAPY'), 'physio');

  // Ergo-Varianten
  assert.equal(normalizeBereich('ergo'), 'ergo');
  assert.equal(normalizeBereich('Ergotherapie'), 'ergo');
  assert.equal(normalizeBereich('ergotherapy'), 'ergo');
  assert.equal(normalizeBereich('ERGOTHERAPY'), 'ergo');

  // Podo-Varianten
  assert.equal(normalizeBereich('podo'), 'podo');
  assert.equal(normalizeBereich('Podologie'), 'podo');
  assert.equal(normalizeBereich('podiatry'), 'podo');

  // Logo-Varianten
  assert.equal(normalizeBereich('stimme'), 'logo');
  assert.equal(normalizeBereich('logo'), 'logo');
  assert.equal(normalizeBereich('Logopädie'), 'logo');
  assert.equal(normalizeBereich('Logopaedie'), 'logo');
  assert.equal(normalizeBereich('logotherapy'), 'logo');

  // Ernährung-Varianten
  assert.equal(normalizeBereich('ernährung'), 'ernaehrung');
  assert.equal(normalizeBereich('ernaehrungstherapie'), 'ernaehrung');
});

test('Gültige Einzelzeile in Physio ist fehlerfrei', () => {
  const r = pruefeHeilmittelZeilen({
    bereich: 'physio',
    zeilen: [{ code: 'X0501', bezeichnung: 'KG', einheiten: 6, doppelbehandlung: false }],
  });
  assert.deepEqual(r.fehler, []);
});

test('Gültige Mehrfachzeilen in Physio und Ergo sind fehlerfrei', () => {
  const r1 = pruefeHeilmittelZeilen({
    bereich: 'physio',
    zeilen: [
      { code: 'X0501', bezeichnung: 'KG', einheiten: 6 },
      { code: 'X1201', bezeichnung: 'MT', einheiten: 6 },
    ],
  });
  assert.deepEqual(r1.fehler, []);

  const r1b = pruefeHeilmittelZeilen({
    bereich: 'physiotherapy',
    zeilen: [
      { code: 'X0501', bezeichnung: 'KG', einheiten: 6 },
      { code: 'X1201', bezeichnung: 'MT', einheiten: 6 },
    ],
  });
  assert.deepEqual(r1b.fehler, []);

  const r2 = pruefeHeilmittelZeilen({
    bereich: 'ergo',
    zeilen: [
      { code: 'X2101', bezeichnung: 'Motorisch-funktionell', einheiten: 10 },
      { code: 'X2102', bezeichnung: 'Sensomotorisch-perzeptiv', einheiten: 10 },
      { code: 'X2103', bezeichnung: 'Psychisch-funktionell', einheiten: 10 },
    ],
  });
  assert.deepEqual(r2.fehler, []);

  const r2b = pruefeHeilmittelZeilen({
    bereich: 'ergotherapy',
    zeilen: [
      { code: 'X2101', bezeichnung: 'Motorisch-funktionell', einheiten: 10 },
      { code: 'X2102', bezeichnung: 'Sensomotorisch-perzeptiv', einheiten: 10 },
    ],
  });
  assert.deepEqual(r2b.fehler, []);
});

test('>3 vorrangig wird sert abgewiesen', () => {
  const r = pruefeHeilmittelZeilen({
    bereich: 'physio',
    zeilen: [
      { code: 'X0501', einheiten: 6 },
      { code: 'X1201', einheiten: 6 },
      { code: 'X0502', einheiten: 6 },
      { code: 'X0503', einheiten: 6 },
    ],
  });
  assert.ok(r.fehler.some(f => f.includes('Maximal 3 vorrangige Heilmittel')));
});

test('Podologie sperrt Mehrfachzeilen sert ab', () => {
  const r1 = pruefeHeilmittelZeilen({
    bereich: 'podo',
    zeilen: [
      { code: '78010', bezeichnung: 'Behandlung', einheiten: 6 },
      { code: '78020', bezeichnung: 'Komplex', einheiten: 6 },
    ],
  });
  assert.ok(r1.fehler.some(f => f.includes('nur in der Physiotherapie und Ergotherapie')));
});

const logo = (...zeilen) => pruefeHeilmittelZeilen({ bereich: 'stimme', zeilen: zeilen.map(([code, einheiten]) => ({ code, einheiten })) }).fehler;

test('Fall 01/02/03: Logopädie nimmt bis zu drei verschiedene Heilmittel, auch Einzel und Gruppe', () => {
  assert.deepEqual(logo(['X3102', 5], ['X3103', 5]), []);
  assert.deepEqual(logo(['X3103', 6], ['X3222', 4]), []);
  assert.deepEqual(logo(['33103', 4], ['33224', 4], ['33102', 2]), []);
});

test('Fall 04: die vierte Logo-Zeile wird abgelehnt', () => {
  assert.equal(logo(['X3102', 2], ['X3103', 2], ['X3104', 2], ['X3222', 2]).length, 1);
});

test('Fall 05: dieselbe Logo-Position zweimal wird abgelehnt, auch als Zahl, Text oder X-Form', () => {
  assert.equal(logo(['X3103', 5], ['33103', 5]).length, 1);
  const r = pruefeHeilmittelZeilen({ bereich: 'logopaedie', zeilen: [
    { code: 'X3102', einheiten: 5 }, { bezeichnung: 'Sprachtherapie', einheiten: 5 },
  ] });
  assert.equal(r.fehler.length, 1, 'ohne Zeit gelten 30 Minuten, das ist dieselbe Position');
});

test('Fall 06: ein ergänzendes Heilmittel sperrt das Speichern bei Logo nicht (Klärung kommt aus pruefeLogoZeilen)', () => {
  const r = pruefeHeilmittelZeilen({ bereich: 'stimme', zeilen: [{ code: 'X3103', einheiten: 5 }], ergaenzend: { code: 'X1501', einheiten: 9 } });
  assert.deepEqual(r.fehler, []);
});

test('Aynı code iki kez girildiğinde sert red', () => {
  const r = pruefeHeilmittelZeilen({
    bereich: 'physio',
    zeilen: [
      { code: 'X0501', bezeichnung: 'KG', einheiten: 6 },
      { code: 'X0501', bezeichnung: 'KG erneut', einheiten: 6 },
    ],
  });
  assert.ok(r.fehler.some(f => f.includes('nicht mehrfach')));
});

test('Einheit <= 0 veya boş girildiğinde sert red', () => {
  const r1 = pruefeHeilmittelZeilen({
    bereich: 'physio',
    zeilen: [{ code: 'X0501', bezeichnung: 'KG', einheiten: 0 }],
  });
  assert.ok(r1.fehler.some(f => f.includes('größer als 0')));

  const r2 = pruefeHeilmittelZeilen({
    bereich: 'physio',
    zeilen: [{ code: 'X0501', bezeichnung: 'KG', einheiten: '' }],
  });
  assert.ok(r2.fehler.some(f => f.includes('größer als 0')));

  const r3 = pruefeHeilmittelZeilen({
    bereich: 'physio',
    zeilen: [{ code: 'X0501', bezeichnung: 'KG', einheiten: -2 }],
  });
  assert.ok(r3.fehler.some(f => f.includes('größer als 0')));
});

test('Satırda Einheit var ama Heilmittel boş ise sert red', () => {
  const r = pruefeHeilmittelZeilen({
    bereich: 'physio',
    zeilen: [{ code: '', bezeichnung: '', einheiten: 6 }],
  });
  assert.ok(r.fehler.some(f => f.includes('auch ein Heilmittel an')));
});

test('>1 ergänzend Heilmittel wird sert abgewiesen', () => {
  const r = pruefeHeilmittelZeilen({
    bereich: 'physio',
    zeilen: [{ code: 'X0501', einheiten: 6 }],
    ergaenzend: [
      { code: 'X1301', einheiten: 6 },
      { code: 'X1302', einheiten: 6 },
    ],
  });
  assert.ok(r.fehler.some(f => f.includes('Maximal ein ergänzendes Heilmittel')));
});

test('Vorrangigsiz ergänzend wird sert abgewiesen', () => {
  const r = pruefeHeilmittelZeilen({
    bereich: 'physio',
    zeilen: [],
    ergaenzend: { code: 'X1301', einheiten: 6 },
  });
  assert.ok(r.fehler.some(f => f.includes('mindestens ein vorrangiges Heilmittel')));
});

test('Ergänzend Einheit > Summe vorrangig wird sert abgewiesen', () => {
  const r = pruefeHeilmittelZeilen({
    bereich: 'physio',
    zeilen: [
      { code: 'X0501', einheiten: 6 },
      { code: 'X1201', einheiten: 4 },
    ], // Summe vorrangig = 10
    ergaenzend: { code: 'X1301', einheiten: 12 }, // 12 > 10
  });
  assert.ok(r.fehler.some(f => f.includes('dürfen die Summe der vorrangigen Heilmittel nicht übersteigen')));
});

test('Ergänzendes Heilmittel mit gültiger Einheit ist erlaubt', () => {
  const r = pruefeHeilmittelZeilen({
    bereich: 'physio',
    zeilen: [
      { code: 'X0501', einheiten: 6 },
      { code: 'X1201', einheiten: 4 },
    ], // Summe vorrangig = 10
    ergaenzend: { code: 'X1301', einheiten: 10 }, // 10 <= 10
  });
  assert.deepEqual(r.fehler, []);
});

test('Doppelbehandlung bei ergänzendem Heilmittel wird sert abgewiesen', () => {
  const r = pruefeHeilmittelZeilen({
    bereich: 'physio',
    zeilen: [{ code: 'X0501', einheiten: 6 }],
    ergaenzend: { code: 'X1301', einheiten: 6, doppelbehandlung: true },
  });
  assert.ok(r.fehler.some(f => f.includes('Doppelbehandlung ist für ergänzende Heilmittel nicht zulässig')));
});

test('istEntwurf: leere Einheit ist frei, aber Einheit 0, doppelter Code und Ergänzend > Summe sperren', () => {
  // Leere Einheit im Entwurf erlaubt
  const rLeer = pruefeHeilmittelZeilen({
    bereich: 'physio',
    zeilen: [{ code: 'X0501', bezeichnung: 'KG', einheiten: '' }],
    istEntwurf: true,
  });
  assert.deepEqual(rLeer.fehler, []);

  // Einheit 0 sperrt auch im Entwurf
  const rNull = pruefeHeilmittelZeilen({
    bereich: 'physio',
    zeilen: [{ code: 'X0501', bezeichnung: 'KG', einheiten: 0 }],
    istEntwurf: true,
  });
  assert.ok(rNull.fehler.some(f => f.includes('größer als 0')));

  // Doppelter Code sperrt auch im Entwurf
  const rDoppelt = pruefeHeilmittelZeilen({
    bereich: 'physio',
    zeilen: [
      { code: 'X0501', bezeichnung: 'KG', einheiten: 6 },
      { code: 'X0501', bezeichnung: 'KG', einheiten: 6 },
    ],
    istEntwurf: true,
  });
  assert.ok(rDoppelt.fehler.some(f => f.includes('nicht mehrfach')));

  // Ergänzend > Summe sperrt auch im Entwurf
  const rErg = pruefeHeilmittelZeilen({
    bereich: 'physio',
    zeilen: [{ code: 'X0501', bezeichnung: 'KG', einheiten: 6 }],
    ergaenzend: { code: 'X1301', einheiten: 10 },
    istEntwurf: true,
  });
  assert.ok(rErg.fehler.some(f => f.includes('nicht übersteigen')));
});

// ── P0-2: pruefeItemsAenderung (Mehrfach-VO Bearbeitungsregeln) ─────────────

test('pruefeItemsAenderung: Erlaubt Änderungen wenn keine Behandlungen erbracht oder Termine gebunden sind', () => {
  const alt = [
    { code: 'X0501', einheiten: 6 },
    { code: 'X1201', einheiten: 6 },
  ];
  const neu = [
    { code: 'X0502', einheiten: 10 },
    { code: 'X1201', einheiten: 4 },
  ];
  const sitzungen = [
    { session_number: 1, status: 'planned', booking_id: null, heilmittel_index: 0 },
    { session_number: 2, status: 'planned', booking_id: null, heilmittel_index: 1 },
  ];
  assert.equal(pruefeItemsAenderung(alt, neu, sitzungen), null);
});

test('pruefeItemsAenderung: Code darf nicht geändert werden wenn Sitzungen erbracht oder Termine gebunden sind', () => {
  const alt = [{ code: 'X0501', einheiten: 6 }];
  const neu = [{ code: 'X0502', einheiten: 6 }];
  const sitzungenErledigt = [
    { session_number: 1, status: 'done', booking_id: null, heilmittel_index: 0 },
  ];
  assert.match(pruefeItemsAenderung(alt, neu, sitzungenErledigt), /kann nicht geändert werden/);

  const sitzungenGebunden = [
    { session_number: 1, status: 'planned', booking_id: 'b-123', heilmittel_index: 0 },
  ];
  assert.match(pruefeItemsAenderung(alt, neu, sitzungenGebunden), /kann nicht geändert werden/);
});

test('pruefeItemsAenderung: Position darf nicht gelöscht werden wenn Sitzungen erbracht oder Termine gebunden sind', () => {
  const alt = [
    { code: 'X0501', einheiten: 6 },
    { code: 'X1201', einheiten: 6 },
  ];
  const neu = [
    { code: 'X0501', einheiten: 6 },
  ];
  const sitzungen = [
    { session_number: 1, status: 'planned', booking_id: null, heilmittel_index: 0 },
    { session_number: 7, status: 'done', booking_id: null, heilmittel_index: 1 },
  ];
  assert.match(pruefeItemsAenderung(alt, neu, sitzungen), /Position 2 kann nicht gelöscht werden/);
});

test('pruefeItemsAenderung: Einheiten dürfen nicht unter die Zahl der genutzten Termine fallen', () => {
  const alt = [{ code: 'X0501', einheiten: 6 }];
  const neu = [{ code: 'X0501', einheiten: 2 }];
  const sitzungen = [
    { session_number: 1, status: 'done', booking_id: null, heilmittel_index: 0 },
    { session_number: 2, status: 'done', booking_id: null, heilmittel_index: 0 },
    { session_number: 3, status: 'planned', booking_id: 'bk-1', heilmittel_index: 0 },
  ]; // 3 genutzt
  assert.match(pruefeItemsAenderung(alt, neu, sitzungen), /nicht weniger als 3 Einheiten/);
});

test('pruefeItemsAenderung: Letzte Position darf gelöscht werden wenn nur offene, ungebundene Sitzungen existieren', () => {
  const alt = [
    { code: 'X0501', einheiten: 6 },
    { code: 'X1201', einheiten: 6 },
  ];
  const neu = [
    { code: 'X0501', einheiten: 6 },
  ];
  const sitzungen = [
    { session_number: 1, status: 'done', booking_id: null, heilmittel_index: 0 },
    { session_number: 7, status: 'planned', booking_id: null, heilmittel_index: 1 },
    { session_number: 8, status: 'cancelled', booking_id: null, heilmittel_index: 1 },
  ];
  assert.equal(pruefeItemsAenderung(alt, neu, sitzungen), null);
});

test('pruefeItemsAenderung: Gekürzte Zeilen verbieten, wenn Folge-Positionen genutzte Sitzungen haben', () => {
  const alt = [
    { code: 'X0501', einheiten: 6 },
    { code: 'X1201', einheiten: 6 },
    { code: 'X1301', einheiten: 6 },
  ];
  // 3 auf 2 gekürzt, aber Index 2 hat done-Sitzungen
  const neu = [
    { code: 'X0501', einheiten: 6 },
    { code: 'X1201', einheiten: 6 },
  ];
  const sitzungen = [
    { session_number: 1, status: 'planned', booking_id: null, heilmittel_index: 0 },
    { session_number: 7, status: 'planned', booking_id: null, heilmittel_index: 1 },
    { session_number: 13, status: 'done', booking_id: null, heilmittel_index: 2 },
  ];
  assert.match(pruefeItemsAenderung(alt, neu, sitzungen), /kann nicht gelöscht werden/);
});

test('pruefeItemsAenderung: Einzelne Verordnung (20501 -> MT) mit gebundenen Terminen wird gesperrt', () => {
  const alt = [{ code: '20501', bezeichnung: 'Allgemeine Krankengymnastik (KG)' }];
  const neu = [{ code: 'X1201', bezeichnung: 'Manuelle Therapie (MT)' }];
  const sitzungen = [
    { session_number: 1, status: 'planned', booking_id: 'b1', heilmittel_index: 0 },
  ];
  assert.match(pruefeItemsAenderung(alt, neu, sitzungen), /kann nicht geändert werden/);
});

test('pruefeItemsAenderung: Einzelne Verordnung 20501 -> X0501 (selbes Heilmittel) ist erlaubt', () => {
  const alt = [{ code: '20501', bezeichnung: 'Krankengymnastik' }];
  const neu = [{ code: 'X0501', bezeichnung: 'Krankengymnastik' }];
  const sitzungen = [
    { session_number: 1, status: 'done', booking_id: 'b1', heilmittel_index: 0 },
  ];
  assert.equal(pruefeItemsAenderung(alt, neu, sitzungen), null);
});



test('Fall 23 · Logopädie: Zeile mit Behandlung bleibt, die letzte ungebundene Zeile darf weg', () => {
  const alt = [{ code: '33102', einheiten: 5 }, { code: '33103', einheiten: 5 }];
  const sitzungen = [
    { heilmittel_index: 0, status: 'done', booking_id: 'b1' }, { heilmittel_index: 0, status: 'planned', booking_id: null },
    { heilmittel_index: 1, status: 'planned', booking_id: null },
  ];
  assert.match(pruefeItemsAenderung(alt, [{ code: '33104', einheiten: 5 }, alt[1]], sitzungen) || '', /Position 1 .*kann nicht geändert werden/);
  assert.match(pruefeItemsAenderung(alt, [alt[1]], sitzungen) || '', /kann nicht geändert werden/, 'Zeile 1 gelöscht, Zeile 2 rückt nach');
  assert.equal(pruefeItemsAenderung(alt, [alt[0]], sitzungen), null);
  assert.equal(pruefeItemsAenderung(alt, [{ code: 'X3102', einheiten: 5 }], sitzungen), null, 'andere Schreibweise ist kein Wechsel');
  assert.match(pruefeItemsAenderung(alt, [alt[0]], [...sitzungen, { heilmittel_index: 1, status: 'planned', booking_id: 'b2' }]) || '', /Position 2 kann nicht gelöscht werden/);
});
