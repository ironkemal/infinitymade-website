// § 302 — Gesamtrechnungs-Gruppierung je Karten-IK (Ops #283).
//   node --test api-backend/billing/dta/gesamtrechnung.test.js
//
// Worum es geht: eine DTA-Datei gilt genau einer Datenannahmestelle und einer
// Kassenart (Anlage 1 TP5 V21, Kap. 5.3.1). Innerhalb dieser Datei ist jede
// Karten-IK eine eigene Gesamtrechnung mit eigener SLGA und eigenen
// GES-Summen. Vorher nahm der Builder prescriptions[0] fuer die ganze Datei
// und rechnete die GES ueber alle Rezepte — bei zwei Karten-IK sah jede Kasse
// die Summe der anderen mit.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { buildDtaFile } from './builder.js';
import { buildSLGA_FKT } from './segments.js';
import { physioFixture, podoFixture } from './fixtures.js';

const HIER = dirname(fileURLToPath(import.meta.url));

// --- Hilfen ---------------------------------------------------------------

/** @param {unknown} dta @returns {import('./preflight.js').DtaInput} */
const asDta = (dta) => /** @type {import('./preflight.js').DtaInput} */ (dta);

/** @param {string} inhalt */
const segmente = (inhalt) => inhalt.split("'").slice(0, -1).map(s => s.trim()).filter(Boolean);

/**
 * Zerlegt den Datenstrom in Nachrichten: [{ art, segmente[] }]
 * @param {string} inhalt
 * @returns {Array<{ art: string, segmente: string[] }>}
 */
function nachrichten(inhalt) {
  /** @type {Array<{ art: string, segmente: string[] }>} */
  const out = [];
  /** @type {{ art: string, segmente: string[] } | null} */
  let aktuell = null;
  for (const seg of segmente(inhalt)) {
    if (seg.startsWith('UNH+')) {
      aktuell = { art: seg.split('+')[2].split(':')[0], segmente: [] };
      continue;
    }
    if (seg.startsWith('UNT+')) { if (aktuell) out.push(aktuell); aktuell = null; continue; }
    if (aktuell) aktuell.segmente.push(seg);
  }
  return out;
}

/** @param {string} seg */
const felder = (seg) => seg.split('+');
/** @param {{ segmente: string[] }} nachricht */
const gesZeilen = (nachricht) => nachricht.segmente.filter(s => s.startsWith('GES+')).map(felder);
/** @param {{ segmente: string[] }} nachricht */
const fktVon    = (nachricht) => {
  const seg = nachricht.segmente.find(s => s.startsWith('FKT+'));
  assert.ok(seg);
  return felder(seg);
};
/** @param {{ segmente: string[] }} nachricht */
const recVon    = (nachricht) => {
  const seg = nachricht.segmente.find(s => s.startsWith('REC+'));
  assert.ok(seg);
  return felder(seg);
};
/** Sammelrechnungs-SLGA: FKT Feld 2 = J. @param {{ art: string, segmente: string[] }} m */
const istSammelSlga = (m) => m.art === 'SLGA' && fktVon(m)[2] === 'J';
/** @param {string} s */
const cent = (s) => Math.round(Number(s.replace(/\./g, '').replace(',', '.')) * 100);
/** Rechnungsnummern der Nachrichten in Dateireihenfolge. @param {string} inhalt */
const nummern = (inhalt) => nachrichten(inhalt).map(m => `${istSammelSlga(m) ? 'Sammel-' : ''}${m.art} ${recVon(m)[1].split(':')[1]}`);

// Zwei Rezepte, EIN Kostenträger, ZWEI Karten-IK. Unterschiedliche Betraege,
// damit eine Vermischung der Summen sofort sichtbar wird (100,00 vs. 40,00 —
// waere der alte Fehler noch da, stuende in beiden GES 140,00).
/** @returns {import('./preflight.js').DtaInput} */
function zweiKartenIk() {
  const basis = structuredClone(asDta(podoFixture));
  const rezept = basis.prescriptions[0];

  const a = structuredClone(rezept);
  a.patient.belegnummer = '0000010';
  a.verordnung.kostentraegerIk = '101000000';
  a.verordnung.krankenkasseIk  = '101000001';
  a.sessions = [{ positionsnummer: '78010', datumLeistung: '2026-08-28', anzahl: 1, einzelbetrag: 100.00 }];

  const b = structuredClone(rezept);
  b.patient.belegnummer = '0000011';
  b.patient.nachname = 'Brandt';
  b.verordnung.kostentraegerIk = '101000000';
  b.verordnung.krankenkasseIk  = '101000002';
  b.sessions = [{ positionsnummer: '78010', datumLeistung: '2026-08-29', anzahl: 1, einzelbetrag: 40.00 }];

  return { ...basis, prescriptions: [a, b] };
}

// --- T8: Regression. Zuerst, weil alles andere wertlos ist, wenn der heutige
//         Ein-Kassen-Fall sich veraendert hat. Die Golden-Dateien stammen aus
//         dem Commit VOR dem Umbau und werden nicht neu erzeugt.
// -------------------------------------------------------------------------

for (const [name, fixture] of /** @type {const} */ ([['physio', physioFixture], ['podo', podoFixture]])) {
  test(`T8 ${name}: Ein-Kassen-Fall bleibt zeichengleich zum Stand vor dem Umbau`, () => {
    const r = buildDtaFile(structuredClone(asDta(fixture)));
    const goldEdi  = readFileSync(join(HIER, '__golden__', `${name}.edi`), 'latin1');
    const goldMeta = JSON.parse(readFileSync(join(HIER, '__golden__', `${name}.json`), 'utf8'));

    assert.equal(r.content, goldEdi, 'DTA-Inhalt weicht vom eingefrorenen Stand ab');
    assert.equal(r.filename,     goldMeta.filename);
    assert.equal(r.segmentCount, goldMeta.segmentCount);
    assert.equal(r.messageCount, goldMeta.messageCount);
    assert.equal(r.byteLength,   goldMeta.byteLength);
    assert.deepEqual(r.totals,   goldMeta.totals);
  });
}

test('T8b: der Ein-Kassen-Fall meldet genau eine Gesamtrechnung', () => {
  const r = buildDtaFile(structuredClone(asDta(podoFixture)));
  assert.equal(r.gruppen.length, 1);
  assert.equal(r.gruppen[0].kartenIk, '101000000');
  assert.equal(r.gruppen[0].prescriptionCount, 1);
});

// --- T1: zwei Karten-IK unter einem Kostenträger --------------------------
//
// Bis 24.12.2026 erwartete T1 hier zweimal die Rechnungsnummer „…:0". Genau das ist unzulässig: Die Rechnungsnummer muss für
// die Krankenkasse ohne weitere Merkmale eindeutig sein (Anlage 1 TP5 V21, Kap. 5.5.2). Werden Gesamtrechnungen verschiedener
// Krankenkassen-IK unter einer Kostenträger-IK zusammengefasst, gehört eine Sammelrechnung dazu (Kap. 5.3.2), und erst mit ihr
// darf die Einzelrechnungsnummer gefüllt sein.

test('T1: zwei Karten-IK ergeben ohne Vorgabe Sammel-SLGA + zwei Gesamtrechnungen, jede GES nur ihre eigene Gruppe', () => {
  const r = buildDtaFile(zweiKartenIk());
  const msgs = nachrichten(r.content);

  assert.deepEqual(msgs.map(m => m.art), ['SLGA', 'SLGA', 'SLLA', 'SLGA', 'SLLA'],
    'Sammel-SLGA zuerst, dann SLGA + zugehoerige SLLA je Gesamtrechnung');
  assert.equal(r.messageCount, 5);
  assert.ok(r.content.endsWith("UNZ+000005+00024'"), 'UNZ zaehlt alle fuenf Nachrichten: ' + r.content.slice(-20));

  const [sammel, slgaA, sllaA, slgaB, sllaB] = msgs;
  assert.deepEqual(msgs.map(istSammelSlga), [true, false, false, false, false]);

  // FKT Feld 5 traegt die Karten-IK der jeweiligen Gruppe.
  assert.equal(fktVon(slgaA)[5], '101000001');
  assert.equal(fktVon(slgaB)[5], '101000002');
  // Feld 4 bleibt ueberall der gemeinsame Kostenträger.
  for (const m of [sammel, slgaA, slgaB]) assert.equal(fktVon(m)[4], '101000000');

  // Der Kern: die GES-Summen duerfen sich nicht vermischen.
  // GES+<Status>+<Rechnungsbetrag>+<Brutto>+<Zuzahlung>
  const gesA = gesZeilen(slgaA).find(f => f[1] === '00');
  const gesB = gesZeilen(slgaB).find(f => f[1] === '00');
  assert.ok(gesA);
  assert.ok(gesB);
  assert.equal(gesA[3], '100,00', 'Gruppe A darf nur ihre eigenen 100,00 melden');
  assert.equal(gesB[3], '40,00',  'Gruppe B darf nur ihre eigenen 40,00 melden');
  // Rechnungsbetrag (Netto) = Brutto - Zuzahlung. Die Sessions hier tragen kein
  // zuzahlungProPos, also 10% Fallback + 10€-Pauschale (O-101, 14.09.2026: vor
  // der Zuzahlungskennzeichen-Korrektur rechnete der Builder fuer dieses
  // Fixture faelschlich gar keine Zuzahlung — Netto=Brutto).
  // A: 100,00 - (10,00 + 10,00 Pauschale) = 80,00
  assert.equal(gesA[2], '80,00');
  // B: 40,00 - (4,00 + 10,00 Pauschale) = 26,00
  assert.equal(gesB[2], '26,00');

  // Die Dateisumme steht in keiner Gesamtrechnung, nur in der Sammel-SLGA und im Rueckgabewert.
  for (const m of [slgaA, slgaB]) {
    for (const f of gesZeilen(m)) {
      assert.notEqual(f[3], '140,00', 'Dateisumme darf in keiner Gesamtrechnung auftauchen');
    }
  }
  assert.deepEqual(gesZeilen(sammel).find(f => f[1] === '00')?.slice(2, 4), ['106,00', '140,00']);
  assert.equal(r.totals.brutto, 140.00);

  // Jede Gesamtrechnung hat ihre eigene Nummer, die SLLA traegt die ihrer SLGA; Rechnungsart 1 bleibt ueberall.
  assert.deepEqual(msgs.map(m => recVon(m)[1]),
    ['R2026-W35-002:0', 'R2026-W35-002:1', 'R2026-W35-002:1', 'R2026-W35-002:2', 'R2026-W35-002:2']);
  assert.ok([sammel, slgaA, sllaA, slgaB, sllaB].every(m => recVon(m)[3] === '1'), 'Rechnungsart 1: Selbstabrechner');
  assert.equal(r.sammelrechnung, true);
  assert.deepEqual(r.gruppen.map(g => g.einzelRechnungsnummer), ['1', '2']);
});

test('T1b: auch ein ausdrueckliches sammelrechnung:false erzeugt nie zweimal dieselbe Rechnungsnummer', () => {
  assert.deepEqual(nummern(buildDtaFile({ ...zweiKartenIk(), sammelrechnung: false }).content),
    ['Sammel-SLGA 0', 'SLGA 1', 'SLLA 1', 'SLGA 2', 'SLLA 2']);
});

test('T1c: die Sammel-SLGA traegt immer die Einzelnummer 0, auch wenn der Aufrufer 1 vorgibt', () => {
  const f = zweiKartenIk();
  f.rechnung.einzelRechnungsnummer = '1';
  assert.deepEqual(nummern(buildDtaFile(f).content), ['Sammel-SLGA 0', 'SLGA 1', 'SLLA 1', 'SLGA 2', 'SLLA 2']);
});

for (const [version, datum] of [['21', '2026-08-31'], ['22', '2027-02-01']]) {
  test(`T1d: dieselbe Gliederung in Version ${version}`, () => {
    const f = zweiKartenIk();
    f.rechnung.datum = new Date(`${datum}T10:00:00Z`);
    const { content } = buildDtaFile(f);
    const unh = segmente(content).filter(s => s.startsWith('UNH+'));
    assert.equal(unh.length, 5);
    assert.ok(unh.every(s => felder(s)[2].split(':')[1] === version), unh.join(' '));
    assert.deepEqual(nummern(content), ['Sammel-SLGA 0', 'SLGA 1', 'SLLA 1', 'SLGA 2', 'SLLA 2']);
  });
}

// --- T9: mehrere Kostenträger in einer Datei ------------------------------

/** Kostenträger 101000000 mit einer Karten-IK, 102000000 mit zweien; krumme Beträge und zwei Versichertenstatus.
 * @param {boolean} zweite Karten-IK beim zweiten Kostenträger @returns {import('./preflight.js').DtaInput} */
function zweiKostentraeger(zweite) {
  const f = zweiKartenIk();
  const vorlage = f.prescriptions[0];
  const fall = (/** @type {number} */ nr, /** @type {string} */ kt, /** @type {string} */ karte, /** @type {number} */ betrag, status = '10000') => {
    const p = structuredClone(vorlage);
    p.patient.belegnummer = `000002${nr}`;
    p.patient.versichertenstatus = status;
    p.verordnung.kostentraegerIk = kt;
    p.verordnung.krankenkasseIk = karte;
    p.sessions = [{ positionsnummer: '78010', datumLeistung: '2026-08-28', anzahl: 1, einzelbetrag: betrag }];
    return p;
  };
  f.prescriptions = [
    fall(1, '101000000', '101000001', 33.33),
    fall(2, '102000000', '102000001', 47.17, '50000'),
    fall(3, '102000000', zweite ? '102000002' : '102000001', 28.95),
    fall(4, '102000000', '102000001', 19.99),
  ];
  return f;
}

test('T9: hat ein Kostentraeger zwei Karten-IK, ist die ganze Datei Sammelrechnung; Nummern laufen durch, Summen stimmen auf den Cent', () => {
  const r = buildDtaFile(zweiKostentraeger(true));
  const msgs = nachrichten(r.content);
  assert.deepEqual(nummern(r.content), [
    'Sammel-SLGA 0', 'SLGA 1', 'SLLA 1',
    // Rechnung 2 hat zwei Verordnungen: beide stehen in ihrer einen SLLA (Kap. 5.3.2, 5.5.3.3).
    'Sammel-SLGA 0', 'SLGA 2', 'SLLA 2', 'SLGA 3', 'SLLA 3',
  ], 'Einzel- und Sammelrechnungen duerfen nicht gemischt sein (Kap. 5.3.2)');
  assert.deepEqual(msgs.filter(istSammelSlga).map(m => fktVon(m)[4]), ['101000000', '102000000']);

  let brutto = 0;
  for (const sammel of msgs.filter(istSammelSlga)) {
    const teile = msgs.filter(m => m.art === 'SLGA' && !istSammelSlga(m) && fktVon(m)[4] === fktVon(sammel)[4]);
    /** @type {Record<string, number[]>} */ const summe = {};
    for (const f of teile.flatMap(gesZeilen)) summe[f[1]] = [2, 3, 4].map((i, n) => (summe[f[1]]?.[n] ?? 0) + cent(f[i]));
    assert.deepEqual(Object.fromEntries(gesZeilen(sammel).map(f => [f[1], [2, 3, 4].map(i => cent(f[i]))])), summe);
    brutto += summe['00'][1];
  }
  assert.equal(brutto, 12944);
  assert.equal(Math.round(r.totals.brutto * 100), 12944);
});

test('T9b: mehrere Kostentraeger mit je einer Karten-IK bleiben Einzelrechnungen ohne Sammel-SLGA', () => {
  const r = buildDtaFile(zweiKostentraeger(false));
  assert.deepEqual(nummern(r.content), ['SLGA 0', 'SLLA 0', 'SLGA 0', 'SLLA 0']);
  assert.deepEqual(nachrichten(r.content).filter(m => m.art === 'SLLA').map(m => m.segmente.filter(s => s.startsWith('INV+')).length), [1, 3]);
  assert.equal(r.sammelrechnung, false);
});

// --- T2 / T6: Sammelrechnung ausdruecklich vorgegeben ----------------------
//
// Rechnungsart bleibt 1 (Selbstabrechner). 3 hiesse Abrechnungsstelle mit Inkassovollmacht und hat mit der Sammelrechnung nichts
// zu tun; bis 24.12.2026 stand sie hier als Testdatum.

test('T2: Sammelrechnung — Sammel-SLGA ohne UST, FKT Feld2=J und Feld5 leer, Einzelnummern 1,2', () => {
  const r = buildDtaFile({
    ...zweiKartenIk(),
    transfernummer: 24,
    sammelrechnung: true,
    ust: { steuernummer: 'DE123456789', ustBefreit: true },
  });
  const msgs = nachrichten(r.content);

  assert.deepEqual(msgs.map(m => m.art), ['SLGA', 'SLGA', 'SLLA', 'SLGA', 'SLLA'],
    'Sammel-SLGA zuerst, dann je Gesamtrechnung SLGA + SLLA');

  const sammel = msgs[0];
  const fkt = fktVon(sammel);
  assert.equal(fkt[2], 'J',  'FKT Feld 2 muss J sein');
  assert.equal(fkt[5], '',   'FKT Feld 5 (IK der Krankenkasse) muss in der Sammel-SLGA leer sein');
  assert.equal(fkt[4], '101000000');
  assert.ok(!sammel.segmente.some(s => s.startsWith('UST+')),
    'UST gehoert nicht in die Sammelrechnungs-SLGA');

  // Die Gesamtrechnungs-SLGA darf das UST dagegen fuehren.
  assert.ok(msgs[1].segmente.some(s => s.startsWith('UST+')));

  assert.ok(msgs.every(m => recVon(m)[3] === '1'), 'Rechnungsart 1');

  // Einzelrechnungsnummern zaehlen je Gesamtrechnung hoch ...
  assert.equal(recVon(msgs[1])[1], 'R2026-W35-002:1');
  assert.equal(recVon(msgs[3])[1], 'R2026-W35-002:2');
  // ... und die SLLA traegt dieselbe Nummer wie ihre SLGA.
  assert.equal(recVon(msgs[2])[1], 'R2026-W35-002:1');
  assert.equal(recVon(msgs[4])[1], 'R2026-W35-002:2');

  assert.deepEqual(r.gruppen.map(g => g.einzelRechnungsnummer), ['1', '2']);
});

test('T6: die GES der Sammel-SLGA ist die Summe der GES ihrer Gesamtrechnungen', () => {
  const r = buildDtaFile({ ...zweiKartenIk(), sammelrechnung: true });
  const msgs = nachrichten(r.content);
  /** @param {string} s */
  const betrag = (s) => Number(s.replace('.', '').replace(',', '.'));

  const sammelGes = gesZeilen(msgs[0]).find(f => f[1] === '00');
  assert.ok(sammelGes);
  const teilGes = [msgs[1], msgs[3]].map(m => {
    const g = gesZeilen(m).find(f => f[1] === '00');
    assert.ok(g);
    return g;
  });

  for (const feld of [2, 3]) {   // Rechnungsbetrag, Bruttobetrag
    assert.equal(
      betrag(sammelGes[feld]),
      +teilGes.reduce((a, f) => a + betrag(f[feld]), 0).toFixed(2),
      `GES-Feld ${feld} der Sammel-SLGA muss die Summe der Gesamtrechnungen sein`
    );
  }
  assert.equal(betrag(sammelGes[3]), 140.00);
});

// --- T3 / T4: Kreuzpruefung im Segmentbauer -------------------------------

test('T3: Sammelrechnung=J mit gefuellter Krankenkassen-IK wird abgewiesen', () => {
  assert.throws(() => buildSLGA_FKT({
    vkz: '01', sammelrechnung: 'J',
    ikLeistungserbringer: '123456789', ikKostentraeger: '101000000',
    ikKrankenkasse: '101000001', ikAbsenderDatei: '123456789',
  }), /Sammelrechnungs-SLGA.*LEER/s);
});

test('T4: Gesamtrechnungs-SLGA ohne Krankenkassen-IK wird abgewiesen', () => {
  assert.throws(() => buildSLGA_FKT({
    vkz: '01', sammelrechnung: '',
    ikLeistungserbringer: '123456789', ikKostentraeger: '101000000',
    ikKrankenkasse: '', ikAbsenderDatei: '123456789',
  }), /Gesamtrechnungs-SLGA.*Mussfeld/s);
});

test('T4b: ein anderer Wert als "" oder "J" wird abgewiesen', () => {
  assert.throws(() => buildSLGA_FKT({
    vkz: '01', sammelrechnung: /** @type {''} */ (/** @type {unknown} */ ('N')),
    ikLeistungserbringer: '123456789', ikKostentraeger: '101000000',
    ikKrankenkasse: '101000001', ikAbsenderDatei: '123456789',
  }), /ungültig/);
});

// --- T5: Dateieinheit DAV × Kassenart -------------------------------------

test('T5: zwei Datenannahmestellen in einer Datei werden abgewiesen', () => {
  const f = zweiKartenIk();
  f.prescriptions[0].verordnung.davIk = '660500345';
  f.prescriptions[1].verordnung.davIk = '661430035';
  assert.throws(() => buildDtaFile(f), /mehrere Datenannahmestellen/);
});

test('T5b: zwei Kassenarten in einer Datei werden abgewiesen', () => {
  const f = zweiKartenIk();
  f.prescriptions[0].verordnung.kassenart = 'AO';
  f.prescriptions[1].verordnung.kassenart = 'EK';
  assert.throws(() => buildDtaFile(f), /mehrere Kassenarten/);
});

test('T5c: ein Rezept, das der uebergebenen Dateieinheit widerspricht, wird abgewiesen', () => {
  const f = zweiKartenIk();
  f.prescriptions[0].verordnung.davIk = '660500345';
  f.prescriptions[1].verordnung.davIk = '660500345';
  assert.doesNotThrow(() => buildDtaFile({ ...f, davIk: '660500345', kassenart: 'AO' }));
  assert.throws(() => buildDtaFile({ ...f, davIk: '661430035', kassenart: 'AO' }),
    /mehrere Datenannahmestellen/);
});

// --- T7: Begleitzettel-Grundlage ------------------------------------------
//
// Den Begleitzettel selbst erzeugt abrechnung.routes.js. Geprueft wird hier,
// dass der Builder die dafuer noetige Aufstellung liefert: eine Zeile je
// Gesamtrechnung mit der Karten-IK DIESER Gruppe.

test('T7: gruppen liefert eine Zeile je Gesamtrechnung mit korrekter Karten-IK', () => {
  const r = buildDtaFile(zweiKartenIk());
  const anzahlSlga = nachrichten(r.content).filter(m => m.art === 'SLGA' && !istSammelSlga(m)).length;

  assert.equal(r.gruppen.length, anzahlSlga);
  assert.deepEqual(r.gruppen.map(g => g.kartenIk), ['101000001', '101000002']);
  assert.deepEqual(r.gruppen.map(g => g.kostentraegerIk), ['101000000', '101000000']);
  assert.deepEqual(r.gruppen.map(g => g.totals.brutto), [100.00, 40.00]);
  assert.deepEqual(r.gruppen.map(g => g.prescriptionIndices), [[0], [1]]);

  // Jedes Rezept taucht in genau einer Gruppe auf, und die Indizes zeigen
  // weiterhin in das unveraenderte Eingabe-Array.
  const alle = r.gruppen.flatMap(g => g.prescriptionIndices).sort();
  assert.deepEqual(alle, [0, 1]);
});

test('T7b: Rezepte derselben Karten-IK bleiben in Eingabereihenfolge in einer Gruppe', () => {
  const f = zweiKartenIk();
  const drittes = structuredClone(f.prescriptions[0]);
  drittes.patient.belegnummer = '0000012';
  drittes.sessions = [{ positionsnummer: '78010', datumLeistung: '2026-08-30', anzahl: 1, einzelbetrag: 10.00 }];
  f.prescriptions = [f.prescriptions[0], f.prescriptions[1], drittes];   // A, B, A

  const r = buildDtaFile(f);
  assert.equal(r.gruppen.length, 2);
  assert.deepEqual(r.gruppen[0].prescriptionIndices, [0, 2]);
  assert.deepEqual(r.gruppen[1].prescriptionIndices, [1]);
  assert.equal(r.gruppen[0].totals.brutto, 110.00);
  assert.equal(r.gruppen[1].totals.brutto, 40.00);
  assert.equal(r.totals.brutto, 150.00);
  assert.equal(r.messageCount, 5);   // Sammel-SLGA + 2 SLGA + 2 SLLA (die erste mit zwei Verordnungen)
});

// --- Karten-IK vs. Kostenträger-IK Pflicht & Trennung (gkv-302, 30.09.2026) ---

test('krankenkasseIk fehlt -> buildDtaFile wirft 422 Error (/Versichertenkarte/), auch wenn kostentraegerIk gefüllt ist', () => {
  const f = structuredClone(asDta(podoFixture));
  f.prescriptions[0].verordnung.kostentraegerIk = '101000000';
  f.prescriptions[0].verordnung.krankenkasseIk = '';

  assert.throws(
    () => buildDtaFile(f),
    (/** @type {Error & { status?: number }} */ err) => {
      assert.equal(err.status, 422);
      assert.match(err.message, /Versichertenkarte/);
      return true;
    }
  );

  const f2 = structuredClone(asDta(podoFixture));
  f2.prescriptions[0].verordnung.kostentraegerIk = '101000000';
  delete f2.prescriptions[0].verordnung.krankenkasseIk;

  assert.throws(
    () => buildDtaFile(f2),
    (/** @type {Error & { status?: number }} */ err) => {
      assert.equal(err.status, 422);
      assert.match(err.message, /Versichertenkarte/);
      return true;
    }
  );
});

test('krankenkasseIk != kostentraegerIk: SLGA und SLLA FKT tragen Karten-IK und Kostenträger-IK in getrennten Feldern', () => {
  const f = structuredClone(asDta(podoFixture));
  const ktIk = '104212505';      // Kostenträger-IK
  const kartenIk = '101575519';  // Karten-IK (weicht von Kostenträger-IK ab)
  f.prescriptions[0].verordnung.kostentraegerIk = ktIk;
  f.prescriptions[0].verordnung.krankenkasseIk = kartenIk;

  const r = buildDtaFile(f);
  const msgs = nachrichten(r.content);
  const slga = msgs.find(m => m.art === 'SLGA');
  const slla = msgs.find(m => m.art === 'SLLA');
  assert.ok(slga, 'SLGA vorhanden');
  assert.ok(slla, 'SLLA vorhanden');

  // SLGA FKT: [FKT, vkz, sammel, ikLeistungserbringer, ikKostentraeger, ikKrankenkasse, ikAbsenderDatei]
  const fktSlga = fktVon(slga);
  assert.equal(fktSlga[4], ktIk, 'SLGA FKT Feld 4 ist Kostenträger-IK');
  assert.equal(fktSlga[5], kartenIk, 'SLGA FKT Feld 5 ist Karten-IK');

  // SLLA FKT: [FKT, vkz, freifeld, ikLeistungserbringer, ikKostentraeger, ikKrankenkasse, ikRechnungssteller]
  const fktSlla = fktVon(slla);
  assert.equal(fktSlla[4], ktIk, 'SLLA FKT Feld 4 ist Kostenträger-IK');
  assert.equal(fktSlla[5], kartenIk, 'SLLA FKT Feld 5 ist Karten-IK');

  // Segment-Text direkt verifizieren:
  const slgaFktText = slga.segmente.find(s => s.startsWith('FKT+'));
  assert.ok(slgaFktText, 'SLGA FKT-Segment gefunden');
  assert.ok(
    slgaFktText.includes(`+${ktIk}+${kartenIk}+`),
    `SLGA FKT-Segment "${slgaFktText}" muss +${ktIk}+${kartenIk}+ enthalten`
  );

  const sllaFktText = slla.segmente.find(s => s.startsWith('FKT+'));
  assert.ok(sllaFktText, 'SLLA FKT-Segment gefunden');
  assert.ok(
    sllaFktText.includes(`+${ktIk}+${kartenIk}`),
    `SLLA FKT-Segment "${sllaFktText}" muss +${ktIk}+${kartenIk} enthalten`
  );
});
