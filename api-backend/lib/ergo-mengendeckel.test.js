// Ergotherapie, mehr verordnet als zulässig (E6e): gespeichert wie ausgestellt, alles Weitere mit der zulässigen Zahl.
// Quelle: Vertrag nach § 125 SGB V Ergotherapie, Anlage 3 f). Erfundene Daten, Beträge von Hand gerechnet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bereichsRegeln } from '../ai/validators/katalogRules.js';
import { validateRezept } from '../ai/validators/validate.js';
import { itemsMitDeckel, itemsNachAenderung, mengenDeckel } from './mengendeckel.js';
import { altsystemVermerkFehler, pruefeAltsystemVermerk } from './altsystem-vermerk.js';
import { entwurfStand, pruefungNachArt } from './rezept-felder.js';
import { physioLeistungszeilen, teileLeistungen, verordneteLeistungszeilen } from '../billing/codes/physio-leistungszeilen.js';
import { haltBeiHoechstmengeErgo } from '../billing/codes/ergo-hoechstmenge.js';
import { haltBeiKreuzOhneAnspruch } from '../billing/codes/lhb-anspruch.js';
import { mitAltsystemSitzungen } from '../billing/zuzahlung/altsystem-sitzungen.js';

const MFB = { code: '54102', bezeichnung: 'Motorisch-funktionelle Behandlung' };
const SPB = { code: '54103', bezeichnung: 'Sensomotorisch-perzeptive Behandlung' };
const ANALYSE = { code: 'X4002', bezeichnung: 'Analyse des ergotherapeutischen Bedarfs' };
const RX = { id: '00000000-0000-4000-8000-000000000001', therapie_bereich: 'ergo', rezeptart: 'kassen', diagnosegruppe: 'SB1', icd10: 'M19.04', frequenz: '1x wöchentlich',
  heilmittel: MFB.bezeichnung, heilmittel_position: MFB.code, anzahl_einheiten: 12, ausstellungsdatum: '2026-12-01', heilmittel_items: null, leads: { geburtsdatum: '1970-05-05' } };
const termine = (/** @type {number} */ n, index = 0) => Array.from({ length: n }, (_, i) => ({ id: `s${index}-${i + 1}`, status: 'done', heilmittel_index: index,
  done_at: `2026-12-${String(i + 2).padStart(2, '0')}T09:00:00.000Z`, bookings: { hausbesuch: false } }));
const summe = (/** @type {any[]} */ zeilen) => zeilen.filter((z) => z.art === 'vorrangig').reduce((a, z) => a + z.anzahl, 0);

test('Schalter Ergotherapie: nur Mengendeckel und Bestätigung', () => {
  assert.deepEqual({ ...bereichsRegeln('ergotherapie') },
    { mengendeckel: true, mengeBestaetigen: true, pauseNurWarnung: false, gueltigkeitAbAusstellung: false, vertragsHinweise: false });
});

test('12 bei SB1: gespeichert 12, zulässig 10, ohne Ablaufdatum', () => {
  assert.deepEqual(mengenDeckel(RX, 'ergo'), { verordnet: 12, max: 10, ueber: true, zeilen: [10], gueltigBis: null });
  assert.deepEqual(itemsMitDeckel(RX, 'ergo'), [{ ...MFB, einheiten: 12, doppelbehandlung: false, einheiten_zulaessig: 10 }]);
  assert.equal(itemsMitDeckel({ ...RX, anzahl_einheiten: 10 }, 'ergo'), null, 'an der Grenze keine Zeile');
  assert.equal(mengenDeckel({ ...RX, diagnosegruppe: 'PS2', anzahl_einheiten: 22 }, 'ergo')?.max, 20);
});

test('Mehrere Heilmittel: Die Summe zählt, verteilt wie in der Logopädie', () => {
  const rx = { ...RX, heilmittel_items: [{ ...MFB, einheiten: 6 }, { ...SPB, einheiten: 6 }] };
  assert.deepEqual(itemsMitDeckel(rx, 'ergo')?.map((it) => [it.einheiten, it.einheiten_zulaessig]), [[6, 5], [6, 5]]);
  const ungleich = { ...RX, anzahl_einheiten: 13, heilmittel_items: [{ ...MFB, einheiten: 8 }, { ...SPB, einheiten: 5 }] };
  assert.deepEqual(mengenDeckel(ungleich, 'ergo')?.zeilen, [6, 4]);
  assert.deepEqual(itemsMitDeckel(ungleich, 'ergo', [7, 3])?.map((it) => it.einheiten_zulaessig), [7, 3], 'Wahl der Praxis');
  assert.deepEqual(itemsMitDeckel(ungleich, 'ergo', [8, 2])?.map((it) => it.einheiten_zulaessig), [6, 4], 'außerhalb des Verhältnisses');
});

test('Bedarfsanalyse und ergänzendes Heilmittel zählen nicht mit', () => {
  const an = (/** @type {number} */ n) => ({ ...RX, anzahl_einheiten: n + 1, heilmittel_items: [{ ...SPB, einheiten: n }, { ...ANALYSE, einheiten: 1 }] });
  assert.equal(mengenDeckel(an(10), 'ergo')?.ueber, false);
  assert.deepEqual(mengenDeckel(an(12), 'ergo')?.zeilen, [10, 1]);
  assert.deepEqual(itemsMitDeckel(an(12), 'ergo', [11, 0])?.map((it) => it.einheiten_zulaessig), [10, 1], 'die Analyse lässt sich nicht gegen eine Behandlung tauschen');
  const codes = (/** @type {any} */ rx) => validateRezept({ ...rx, leitsymptomatik: '1000', patient_geburtsdatum: '1970-05-05' }).warnings.map((w) => w.code);
  assert.ok(!codes(an(10)).includes('OVER_HOECHSTMENGE'));
  assert.ok(codes(an(12)).includes('OVER_HOECHSTMENGE'));
  const erg = { ...RX, anzahl_einheiten: 10, ergaenzend_position: '54301', ergaenzend_einheiten: 10 };
  assert.equal(mengenDeckel(erg, 'ergo')?.ueber, false);
});

test('Doppelbehandlung: 12 verordnet sind 5 Termine zu je 2 Einheiten', () => {
  const rx = { ...RX, doppelbehandlung: true };
  const { zeilen, nicht } = teileLeistungen(rx, termine(6), 'ergo');
  assert.deepEqual(zeilen.map((z) => z.anzahl), [2, 2, 2, 2, 2]);
  assert.deepEqual(nicht.map((n) => [n.sessionId, n.einheiten, n.grund]), [['s0-6', 2, 'menge']]);
});

test('LHB/BVB, Blanko und Privat', () => {
  const lhb = { ...RX, icd10: 'G35.0', diagnosegruppe: 'EN2', is_lhb_bvb: true };
  assert.equal(mengenDeckel({ ...lhb, frequenz: '1x wöchentlich' }, 'ergo')?.ueber, false, '12 Wochen × 1');
  assert.deepEqual([mengenDeckel({ ...lhb, frequenz: '2x wöchentlich', anzahl_einheiten: 30 }, 'ergo')?.max], [24]);
  assert.equal(mengenDeckel({ ...RX, is_blanko: true }, 'ergo'), null);
  assert.equal(mengenDeckel({ ...RX, rezeptart: 'privat' }, 'ergo'), null);
});

test('Eine vorhandene Einzelzeile ohne Deckel geht beim Ändern nicht verloren', () => {
  const alt = [{ ...SPB, einheiten: 8, doppelbehandlung: false }];
  assert.deepEqual(itemsNachAenderung({ rx: { ...RX, anzahl_einheiten: 8 }, bereich: 'ergo', gesendet: undefined, gespeichert: alt }).heilmittel_items, alt);
  // Die Zeile, die nur den Deckel trägt, folgt der neuen Menge.
  const deckel = itemsMitDeckel(RX, 'ergo');
  assert.equal(itemsNachAenderung({ rx: { ...RX, anzahl_einheiten: 9 }, bereich: 'ergo', gesendet: undefined, gespeichert: deckel }).heilmittel_items, null);
  assert.deepEqual(itemsNachAenderung({ rx: { ...RX, anzahl_einheiten: 14 }, bereich: 'ergo', gesendet: undefined, gespeichert: deckel }).heilmittel_items,
    [{ ...MFB, einheiten: 14, doppelbehandlung: false, einheiten_zulaessig: 10 }]);
});

test('Trotzdem 12 erbracht: gerechnet werden 10, die Kassendatei hält an', () => {
  const zeilen = verordneteLeistungszeilen(RX, termine(12), 'ergo');
  assert.equal(summe(zeilen), 12);
  assert.equal(summe(physioLeistungszeilen(RX, termine(12), 'ergo')), 10);
  assert.throws(() => haltBeiHoechstmengeErgo({ rx: RX, zeilen, geburtsdatum: '1970-05-05' }), { status: 422, code: 'ERGO_UEBER_HOECHSTMENGE' });
  haltBeiHoechstmengeErgo({ rx: RX, zeilen: verordneteLeistungszeilen(RX, termine(10), 'ergo'), geburtsdatum: '1970-05-05' });
});

// Korrektur 1: Der Vertrag kürzt je Heilmittel (V-49). Passt die Summe, ein Heilmittel aber nicht, ließ der Deckel still etwas weg.
const zeilenRx = (/** @type {[any, number, any?][]} */ ...z) => ({ ...RX, anzahl_einheiten: z.reduce((a, [, n]) => a + n, 0),
  heilmittel_items: z.map(([hm, einheiten, mehr]) => ({ ...hm, einheiten, ...mehr })) });
const HLT = { code: '54104', bezeichnung: 'Hirnleistungstraining' };
/** @type {[string, any, any[], { inDatei: number, halt: RegExp | null }][]} */
const JE_HEILMITTEL = [
  ['6 + 4', zeilenRx([MFB, 6], [SPB, 6]), [...termine(6), ...termine(4, 1)], { inDatei: 9, halt: /„Motorisch-funktionelle Behandlung“ sind 6 Einheiten erbracht, abrechenbar sind höchstens 5\./ }],
  ['4 + 6', zeilenRx([MFB, 6], [SPB, 6]), [...termine(4), ...termine(6, 1)], { inDatei: 9, halt: /„Sensomotorisch-perzeptive Behandlung“ sind 6 Einheiten erbracht, abrechenbar sind höchstens 5\./ }],
  ['5 + 5', zeilenRx([MFB, 6], [SPB, 6]), [...termine(5), ...termine(5, 1)], { inDatei: 10, halt: null }],
  ['drei Zeilen, 5 + 3 + 2 von 4 + 3 + 3', zeilenRx([MFB, 5], [SPB, 4], [HLT, 4]), [...termine(5), ...termine(3, 1), ...termine(2, 2)], { inDatei: 9, halt: /sind 5 Einheiten erbracht, abrechenbar sind höchstens 4\./ }],
  ['drei Zeilen, 4 + 3 + 3', zeilenRx([MFB, 5], [SPB, 4], [HLT, 4]), [...termine(4), ...termine(3, 1), ...termine(3, 2)], { inDatei: 10, halt: null }],
  ['ergänzendes Heilmittel an jedem Termin', { ...zeilenRx([MFB, 6], [SPB, 6]), ergaenzend_position: '54301', ergaenzend_einheiten: 12 },
    [...termine(6), ...termine(4, 1)].map((s) => ({ ...s, ergaenzend_erbracht: true })), { inDatei: 9, halt: /sind 6 Einheiten erbracht/ }],
  ['mit Bedarfsanalyse, 6 + 4 + 1', zeilenRx([MFB, 6], [SPB, 6], [ANALYSE, 1]), [...termine(6), ...termine(4, 1), ...termine(1, 2)], { inDatei: 10, halt: /sind 6 Einheiten erbracht.* zusammen 10 Einheiten/ }],
  ['mit Bedarfsanalyse, 5 + 5 + 1', zeilenRx([MFB, 6], [SPB, 6], [ANALYSE, 1]), [...termine(5), ...termine(5, 1), ...termine(1, 2)], { inDatei: 11, halt: null }],
  ['Doppelbehandlung, 3 Termine zu 2 und 4 einzelne', zeilenRx([MFB, 6, { doppelbehandlung: true }], [SPB, 6]), [...termine(3), ...termine(4, 1)], { inDatei: 9, halt: /sind 6 Einheiten erbracht, abrechenbar sind höchstens 5\./ }],
  ['Doppelbehandlung, 4 Termine zu 2 von 8', zeilenRx([MFB, 10, { doppelbehandlung: true }], [SPB, 2]), [...termine(4), ...termine(2, 1)], { inDatei: 10, halt: null }],
];
for (const [name, rx, sitzungen, { inDatei, halt }] of JE_HEILMITTEL) {
  test(`Je Heilmittel: ${name} ${halt ? 'hält an' : 'läuft durch'}`, () => {
    assert.equal(summe(physioLeistungszeilen(rx, sitzungen, 'ergo')), inDatei);
    const pruefe = () => haltBeiHoechstmengeErgo({ rx, zeilen: verordneteLeistungszeilen(rx, sitzungen, 'ergo'), geburtsdatum: '1970-05-05' });
    if (!halt) { assert.equal(teileLeistungen(rx, sitzungen, 'ergo').nicht.length, 0); assert.doesNotThrow(pruefe); return; }
    assert.throws(pruefe, (/** @type {any} */ e) => e.status === 422 && e.code === 'ERGO_ANTEIL_UEBERSCHRITTEN' && halt.test(e.message)
      && /anteilig/.test(e.message) && /Arztpraxis oder der Krankenkasse klären/.test(e.message) && !/nicht erbracht/.test(e.message));
  });
}

test('Je Heilmittel gilt für jede Verteilung: Halt genau dann, wenn der Deckel etwas weglässt', () => {
  for (const [a, b] of [[6, 6], [8, 5], [9, 3], [7, 7]]) for (let i = 0; i <= a; i++) for (let j = 0; j <= b; j++) {
    const rx = zeilenRx([MFB, a], [SPB, b]), sitzungen = [...termine(i), ...termine(j, 1)];
    let angehalten = false;
    try { haltBeiHoechstmengeErgo({ rx, zeilen: verordneteLeistungszeilen(rx, sitzungen, 'ergo'), geburtsdatum: '1970-05-05' }); } catch { angehalten = true; }
    assert.equal(angehalten, teileLeistungen(rx, sitzungen, 'ergo').nicht.length > 0, `${a}+${b} verordnet, ${i}+${j} erbracht`);
  }
});

const vermerk = (/** @type {string} */ was) => `Aus Altsystem übernommen am 20.12.2026 (VO-Nr. 17). Teilweise im Altsystem erbracht: ${was}, zuletzt am 12.12.2026.`;
const alt = (/** @type {string} */ was, mehr = {}) => ({ ...RX, hinweise: vermerk(was), behandlungsbeginn: '2026-12-02', prescription_sessions: [], ...mehr });

test('Begonnen im alten System: alte Einheiten gehen von der zulässigen Menge ab', () => {
  const rx = mitAltsystemSitzungen(alt('3 Einheit(en)', { prescription_sessions: termine(9).map((s) => ({ ...s, done_at: s.done_at.replace('-12-0', '-12-2') })) }), '2026-12-27');
  const { zeilen, nicht } = teileLeistungen(rx, rx.prescription_sessions, 'ergo');
  assert.equal(summe(zeilen), 10, '3 alte und 7 neue');
  assert.equal(nicht.reduce((a, n) => a + n.einheiten, 0), 2);
});

test('Alte und neue Einheiten je Heilmittel: 3 + 3 alt, dazu 3 + 1 neu sind 6 + 4', () => {
  const zwei = (/** @type {number} */ a, /** @type {number} */ b) => mitAltsystemSitzungen(alt('6 Einheit(en) (Zeile 1: 3, Zeile 2: 3)', { heilmittel_items: [{ ...MFB, einheiten: 6 }, { ...SPB, einheiten: 6 }],
    prescription_sessions: [...termine(a), ...termine(b, 1)].map((s) => ({ ...s, done_at: s.done_at.replace('-12-0', '-12-2') })) }), '2026-12-27');
  const pruefe = (/** @type {any} */ rx) => () => haltBeiHoechstmengeErgo({ rx, zeilen: verordneteLeistungszeilen(rx, rx.prescription_sessions, 'ergo'), geburtsdatum: '1970-05-05' });
  assert.throws(pruefe(zwei(3, 1)), { status: 422, code: 'ERGO_ANTEIL_UEBERSCHRITTEN' });
  assert.doesNotThrow(pruefe(zwei(2, 2)));
});

test('Mehr alte Einheiten als zulässig: Halt mit Klartext', () => {
  const rx = alt('11 Einheit(en)');
  assert.throws(() => pruefeAltsystemVermerk(rx, '2026-12-27', mengenDeckel(rx, 'ergo')), (/** @type {any} */ e) => e.status === 422
    && e.code === 'ALTSYSTEM_UEBER_ZULAESSIG' && /11 Einheiten/.test(e.message) && /höchstens 10/.test(e.message));
  assert.throws(() => mitAltsystemSitzungen(rx, '2026-12-27'), { status: 422, code: 'ALTSYSTEM_UEBER_ZULAESSIG' }, 'auch ohne gespeicherten Deckel');
  assert.match(String(altsystemVermerkFehler({ ...rx, heilmittel_items: itemsMitDeckel(rx, 'ergo') }, '2026-12-27')), /höchstens 10/);
  const genau = alt('10 Einheit(en)');
  assert.equal(altsystemVermerkFehler({ ...genau, heilmittel_items: itemsMitDeckel(genau, 'ergo') }, '2026-12-27'), null);
  const zwei = alt('6 Einheit(en) (Zeile 1: 6, Zeile 2: 0)', { heilmittel_items: [{ ...MFB, einheiten: 6 }, { ...SPB, einheiten: 6 }] });
  assert.throws(() => mitAltsystemSitzungen(zwei, '2026-12-27'), (/** @type {any} */ e) => e.code === 'ALTSYSTEM_UEBER_ZULAESSIG' && /Zeile 1/.test(e.message));
});

// Punkt 4: Kreuz ohne Beleg, für Ergo und Physio gleich.
const KREUZ = { rezept_typ: 'standard', is_lhb_bvb: true, anzahl_einheiten: 6, frequenz: '1x wöchentlich', ausstellungsdatum: '2026-12-14', behandlungsbeginn: '2026-12-16', leitsymptomatik: '1000' };
const FAELLE = /** @type {const} */ ([
  ['Ergo', { ...KREUZ, therapie_bereich: 'ergo', diagnosegruppe: 'EN2', icd10: 'M47.02', heilmittel: MFB.bezeichnung, heilmittel_position: '54102' }],
  ['Physio', { ...KREUZ, therapie_bereich: 'physio', diagnosegruppe: 'WS', icd10: 'M47.02', heilmittel: 'KG', heilmittel_position: '20501' }],
]);
for (const [name, rezept] of FAELLE) {
  test(`Kreuz ohne Pflicht-Zweitcode (${name}): Rückfrage beim Speichern, Halt in der Kassendatei`, () => {
    const stand = (/** @type {any} */ r) => {
      const v = pruefungNachArt(validateRezept({ ...r, patient_geburtsdatum: '1970-05-05' }), { rezeptart: 'kassen', anzahl: 6 });
      return { entwurf: entwurfStand({ proceedAnyway: false, validation: v }).entwurf, treffer: v.warnings.filter((w) => w.code === 'LHB_BVB_HINWEIS' && w.art === 'klaerung') };
    };
    const halt = (/** @type {any} */ r) => () => haltBeiKreuzOhneAnspruch({ rx: r, bereich: r.therapie_bereich, geburtsdatum: '1970-05-05' });
    const ohne = stand(rezept);
    assert.deepEqual([ohne.entwurf, ohne.treffer.length], [true, 1]);
    assert.match(ohne.treffer[0].msg, /zweite ICD-10-Code/);
    assert.throws(halt(rezept), { status: 422, code: 'LHB_KREUZ_OHNE_ANSPRUCH' });
    assert.throws(halt({ ...rezept, belegnummer: '1' }), /zweite ICD-10-Code fehlt/);
    assert.equal(stand({ ...rezept, icd10_2: 'G99.2' }).treffer.length, 0);
    assert.doesNotThrow(halt({ ...rezept, icd10_2: 'G99.2' }));
    assert.equal(stand({ ...rezept, is_lhb_bvb: false }).treffer.length, 0);
  });
}

// Liste: „ab vollendetem 70. Lebensjahr“. Ohne Geburtsdatum lässt sich das nicht prüfen.
for (const [name, rezept] of /** @type {const} */ ([
  ['Ergo', { ...FAELLE[0][1], diagnosegruppe: 'PS4', icd10: 'F03', heilmittel: 'Hirnleistungstraining', heilmittel_position: '54104' }],
  ['Physio', { ...FAELLE[1][1], diagnosegruppe: 'SO3', icd10: 'R26.0' }],
])) {
  test(`Kreuz ohne Geburtsdatum (${name}): Rückfrage beim Speichern, Halt in der Kassendatei`, () => {
    const klaerung = (/** @type {string | null} */ geb) => pruefungNachArt(validateRezept({ ...rezept, patient_geburtsdatum: geb }), { rezeptart: 'kassen', anzahl: 6 })
      .warnings.filter((w) => w.code === 'LHB_BVB_HINWEIS' && w.art === 'klaerung');
    const halt = (/** @type {string | null} */ geburtsdatum) => () => haltBeiKreuzOhneAnspruch({ rx: rezept, bereich: rezept.therapie_bereich, geburtsdatum });
    assert.equal(klaerung(null).length, 1);
    assert.match(klaerung(null)[0].msg, /Geburtsdatum/);
    assert.throws(halt(null), { status: 422, code: 'LHB_KREUZ_OHNE_ANSPRUCH' });
    assert.equal(klaerung('1940-05-05').length, 0);
    assert.doesNotThrow(halt('1940-05-05'));
    assert.throws(halt('1990-05-05'), /Altersbedingung/);
  });
}
