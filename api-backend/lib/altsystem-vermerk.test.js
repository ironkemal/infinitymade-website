// Der Vermerk über Einheiten aus dem alten System: Lesen, Erhalten beim Speichern, gleiche Lesart im Browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { altsystemEinheiten, altsystemVermerkFehler, hinweiseFuerPatch, leseAltsystemVermerk } from './altsystem-vermerk.js';
import { altsystemEinheiten as altImBrowser, altsystemVermerkFehler as fehlerImBrowser, ohneAltsystem, terminZielToplam } from '../../module/sitzung-abgleich.js';
import { fixture } from './rezept-erfassung.harness.mjs';

const UEBERNOMMEN = 'Aus Altsystem übernommen am 20.10.2026 (VO-Nr. 17).';
const EINE = `${UEBERNOMMEN} Teilweise im Altsystem erbracht: 3 Einheit(en), zuletzt am 12.10.2026.`;
const ZWEI = `${UEBERNOMMEN} Teilweise im Altsystem erbracht: 3 Einheit(en) (Zeile 1: 2, Zeile 2: 1), zuletzt am 12.10.2026.`;

test('liest Übernahmetag, Einheiten je Zeile und letzten Tag', () => {
  assert.deepEqual(leseAltsystemVermerk(ZWEI), { uebernommen: true, uebernommenAm: '2026-10-20', einheiten: 3, jeZeile: [2, 1], letzterTag: '2026-10-12' });
  assert.deepEqual(leseAltsystemVermerk(EINE).jeZeile, [3]);
  assert.deepEqual(leseAltsystemVermerk(null), { uebernommen: false, uebernommenAm: null, einheiten: 0, jeZeile: [], letzterTag: null });
});

const HEUTE = '2026-10-30';
/** @param {string} hinweise @param {any} [extra] */
const ergo = (hinweise, extra = {}) => ({ therapie_bereich: 'ergo', anzahl_einheiten: 10, heilmittel_items: [], behandlungsbeginn: '2026-10-05', hinweise, ...extra });
const ZWEI_ZEILEN = { heilmittel_items: [{ einheiten: 6 }, { einheiten: 4 }] };

test('Ergo: nur beide Sätze am Anfang zählen, ein einzelner Satz ändert Geld und Planung nicht', () => {
  const nur2 = 'Teilweise im Altsystem erbracht: 3 Einheit(en), zuletzt am 12.10.2026.';
  for (const hinweise of [nur2, `Ziel: Greifen. ${nur2}`, `Ziel: Greifen. ${EINE}`, UEBERNOMMEN, `${UEBERNOMMEN} Ziel: Greifen. ${nur2}`, `${nur2} ${UEBERNOMMEN}`,
    `Aus Altsystem übernommen. ${nur2}`, `${UEBERNOMMEN} Teilweise im Altsystem erbracht: 3 Einheit(en) — Tage nachtragen.`]) {
    assert.deepEqual(altsystemEinheiten(ergo(hinweise)), [], hinweise);
    assert.equal(altsystemVermerkFehler(ergo(hinweise.replace('3 Einheit', '30 Einheit')), HEUTE), null, hinweise);
    assert.equal(terminZielToplam(ergo(hinweise)), 10, hinweise);
  }
  for (const hinweise of [EINE, `${EINE} Schiene verordnet.`, `${EINE}\nZiel: Greifen`, `\n${EINE}`, EINE.replace(' Teilweise', '\r\nTeilweise'), `${EINE} ${EINE}`,
    `${EINE} ${nur2.replace('3', '5')}`]) assert.deepEqual(altsystemEinheiten(ergo(hinweise)), [3], hinweise);
});

test('Unmögliche Angaben: Grund im Klartext, keine Termine; Berichtigung auf 2 oder 0 ist möglich', () => {
  /** @type {Array<[string, any, RegExp | null]>} */
  const faelle = [
    [EINE, {}, null],
    [EINE.replace('3 Einheit(en)', '2 Einheit(en)'), {}, null],
    [EINE.replace('3 Einheit(en)', '0 Einheit(en)'), {}, null],
    [EINE.replace('3 Einheit(en)', '10 Einheit(en)'), {}, null],
    [EINE.replace('3 Einheit(en)', '30 Einheit(en)'), {}, /30 Einheiten.*verordnet sind 10/],
    [EINE.replace('3 Einheit(en)', '3000000000 Einheit(en)'), { anzahl_einheiten: null }, /höchstens 60/],
    [ZWEI, ZWEI_ZEILEN, null],
    [ZWEI, {}, /2 Zeilen.*nur 1 Heilmittel/],
    [ZWEI.replace('Zeile 2: 1', 'Zeile 2: 2'), ZWEI_ZEILEN, /Zeilen ergeben 4 Einheiten, angegeben sind 3/],
    [ZWEI.replace('3 Einheit(en)', '0 Einheit(en)'), ZWEI_ZEILEN, /Zeilen ergeben 3 Einheiten, angegeben sind 0/],
    [ZWEI.replace('3 Einheit(en)', '3 Einheit(en)').replace('Zeile 1: 2, Zeile 2: 1', 'Zeile 2: 1, Zeile 1: 2'), ZWEI_ZEILEN, /nummeriert/],
    [ZWEI.replace('3 Einheit(en) (Zeile 1: 2, Zeile 2: 1)', '7 Einheit(en) (Zeile 1: 2, Zeile 2: 5)'), ZWEI_ZEILEN, /Zeile 2: 5 .*verordnet sind 4/],
    [EINE.replace('12.10.2026', '04.10.2026'), {}, /letzte Behandlungstag \(04\.10\.2026\) liegt vor dem ersten \(05\.10\.2026\)/],
    [EINE.replace('12.10.2026', '31.10.2026'), {}, /liegt in der Zukunft/],
    [EINE.replace('12.10.2026', '31.02.2026'), {}, /31\.02\.2026.*gibt es nicht/],
  ];
  for (const [hinweise, extra, erwartet] of faelle) {
    const rx = ergo(hinweise, extra), fehler = altsystemVermerkFehler(rx, HEUTE);
    if (erwartet) assert.match(String(fehler), erwartet, hinweise); else assert.equal(fehler, null, hinweise);
    assert.equal(fehlerImBrowser(rx, HEUTE), fehler, hinweise);
    if (fehler) {
      const rest = ohneAltsystem(rx, HEUTE);
      assert.equal(rest.anzahl_einheiten, 0, hinweise);
      assert.ok(rest.heilmittel_items.every((/** @type {any} */ it) => it.einheiten === 0), hinweise);
    }
    for (const bereich of ['physio', 'podo', 'logo', null]) assert.equal(altsystemVermerkFehler({ ...rx, therapie_bereich: bereich }, HEUTE), null);
  }
});

test('Browser und Server lesen jeden Vermerk gleich', () => {
  for (const hinweise of [EINE, ZWEI, UEBERNOMMEN, `Ziel: Greifen. ${EINE} Bitte Schiene mitbringen.`, null, '', `${EINE}\nZiel`, `${EINE} ${ZWEI}`, EINE.replace('. T', '.\nT'),
    'Teilweise im Altsystem erbracht: 4', 'Teilweise im Altsystem erbracht: 0 Einheit(en).', 'Teilweise im Altsystem erbracht: 3 Einheit(en) — Tage nachtragen.']) {
    for (const therapie_bereich of ['ergo', 'physio', 'podo', 'logo']) {
      assert.deepEqual(altImBrowser(/** @type {any} */ ({ therapie_bereich, hinweise })), altsystemEinheiten({ therapie_bereich, hinweise }), `${therapie_bereich}: ${hinweise}`);
    }
  }
});

test('Speichern setzt den Vermerk im Format des Imports wieder an den Anfang', () => {
  const rx = { therapie_bereich: 'ergo', hinweise: `${EINE} Ziel: Greifen.` };
  const zwei = 'Teilweise im Altsystem erbracht: 2 Einheit(en), zuletzt am 12.10.2026.';
  // verschoben, nur ein Satz übrig, Zeilenumbruch im Satz, doppelt
  assert.equal(hinweiseFuerPatch(`Ziel: Greifen. ${EINE}`, rx), `${EINE} Ziel: Greifen.`);
  assert.equal(hinweiseFuerPatch(`Ziel: Greifen. ${zwei}`, rx), `${UEBERNOMMEN} ${zwei} Ziel: Greifen.`);
  assert.equal(hinweiseFuerPatch(`${UEBERNOMMEN} Ziel: Greifen.`, rx), `${EINE} Ziel: Greifen.`);
  assert.equal(hinweiseFuerPatch(EINE.replace('zuletzt am', 'zuletzt\nam'), rx), EINE);
  assert.equal(hinweiseFuerPatch(`Ziel. ${EINE} ${EINE}`, rx), `${EINE} Ziel.`);
  for (const text of [`${EINE} ${zwei}`, `${UEBERNOMMEN} Teilweise im Altsystem erbracht: 2`]) {
    assert.throws(() => hinweiseFuerPatch(text, rx), (/** @type {any} */ e) => e.status === 422 && /Vermerk/.test(e.message), text);
  }
  // Nicht übernommen: Der Satz ist gewöhnlicher Text, er bleibt und verschwindet wie jeder andere.
  assert.equal(hinweiseFuerPatch(zwei, { therapie_bereich: 'ergo', hinweise: null }), zwei);
  assert.equal(hinweiseFuerPatch('', { therapie_bereich: 'ergo', hinweise: zwei }), null);
});

test('Ergo: geleerte oder ersetzte Hinweise behalten den Vermerk, ein geänderter Vermerk gilt', () => {
  const rx = { therapie_bereich: 'ergo', hinweise: `${EINE} Ziel: Greifen.` };
  assert.equal(hinweiseFuerPatch(null, rx), EINE);
  assert.equal(hinweiseFuerPatch('Ziel: Schreiben', rx), `${EINE} Ziel: Schreiben`);
  assert.equal(hinweiseFuerPatch(rx.hinweise, rx), rx.hinweise);
  const geaendert = EINE.replace('3 Einheit(en)', '2 Einheit(en)');
  assert.equal(hinweiseFuerPatch(geaendert, rx), geaendert);
  assert.equal(hinweiseFuerPatch('Ziel: Schreiben', { therapie_bereich: 'ergo', hinweise: 'Ziel: Greifen' }), 'Ziel: Schreiben');
  assert.equal(hinweiseFuerPatch('', { therapie_bereich: 'ergo', hinweise: null }), null);
});

test('Physio, Podologie und Logopädie: Hinweise werden wie bisher ersetzt', () => {
  for (const therapie_bereich of ['physio', 'podo', 'logo', null]) {
    assert.equal(hinweiseFuerPatch(null, { therapie_bereich, hinweise: EINE }), null);
    assert.equal(hinweiseFuerPatch('neu', { therapie_bereich, hinweise: EINE }), 'neu');
  }
});

test('Speichern über PATCH mit leeren Hinweisen: Vermerk bleibt, also weiter 7 statt 10 Termine', async () => {
  /** @param {string} therapie_bereich */
  const speichere = async (therapie_bereich) => {
    const f = fixture({ existing: { id: 'synthetic-rx', owner_id: 'synthetic-tenant', rezeptart: 'kassen', therapie_bereich, hinweise: EINE, behandlungsbeginn: '2026-10-05', computed: {} } });
    const ergo = therapie_bereich === 'ergo';
    const res = await f.invoke('patch', { patient_id: 'synthetic-patient', parsed: { patient: {}, versicherung: {}, arzt: { ausstellungsdatum: '2026-10-01' }, rezept: { therapiebereich: therapie_bereich, heilmittel: ergo ? 'Motorisch-funktionelle Behandlung' : 'KG',
      heilmittel_position: ergo ? 'X4102' : 'X0501', anzahl_einheiten: 10, icd10: 'G81.0', therapieziele: '' } } });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    return f.writes.find((/** @type {any} */ q) => q.table === 'prescriptions')?.value;
  };
  const ergo = await speichere('ergo');
  assert.equal(ergo.hinweise, EINE);
  assert.equal(terminZielToplam({ therapie_bereich: 'ergo', hinweise: ergo.hinweise, anzahl_einheiten: 10 }), 7);
  assert.equal((await speichere('physio')).hinweise, null);
});

/** @param {'post' | 'patch'} weg @param {string} therapieziele @param {any} [rezept] */
async function speichereErgo(weg, therapieziele, rezept = {}) {
  const f = fixture({ existing: weg === 'patch' ? { id: 'synthetic-rx', owner_id: 'synthetic-tenant', rezeptart: 'kassen', therapie_bereich: 'ergo', hinweise: EINE, behandlungsbeginn: '2026-10-05', computed: {} } : null });
  const res = await f.invoke(weg, { patient_id: 'synthetic-patient', parsed: { patient: {}, versicherung: {}, arzt: { ausstellungsdatum: '2026-10-01' }, rezept: { therapiebereich: 'ergo', heilmittel: 'Motorisch-funktionelle Behandlung',
    heilmittel_position: 'X4102', anzahl_einheiten: 10, icd10: 'G81.0', therapieziele, ...rezept } } });
  return { res, f, hinweise: f.writes.find((/** @type {any} */ q) => q.table === 'prescriptions')?.value?.hinweise };
}

test('Speichern: 3 → 30 wird abgelehnt, ohne etwas zu schreiben; 3 → 2 und 3 → 0 gehen', async () => {
  for (const weg of /** @type {const} */ (['patch', 'post'])) {
    const zuViel = await speichereErgo(weg, EINE.replace('3 Einheit(en)', '30 Einheit(en)'));
    assert.deepEqual([zuViel.res.statusCode, zuViel.res.body.code], [422, 'ALTSYSTEM_VERMERK_UNMOEGLICH'], weg);
    assert.match(zuViel.res.body.error, /30 Einheiten.*verordnet sind 10/);
    assert.deepEqual([zuViel.f.writes, zuViel.f.doctors], [[], []], `${weg}: nichts geschrieben, kein Arzt angelegt`);
    for (const n of [2, 0]) {
      const text = EINE.replace('3 Einheit(en)', `${n} Einheit(en)`), r = await speichereErgo(weg, text);
      assert.deepEqual([r.res.statusCode, r.hinweise], [200, text], `${weg} ${n}: ${JSON.stringify(r.res.body)}`);
    }
  }
  // Die Menge sinkt unter das schon Erbrachte, oder der erste Tag rückt hinter den letzten.
  assert.equal((await speichereErgo('patch', EINE, { anzahl_einheiten: 2 })).res.statusCode, 422);
  assert.equal((await speichereErgo('patch', EINE, { behandlungsbeginn: '2026-10-13' })).res.statusCode, 422);
  assert.equal((await speichereErgo('patch', 'Teilweise im Altsystem erbracht: 2')).res.body.code, 'ALTSYSTEM_VERMERK_UNLESBAR');
  assert.equal((await speichereErgo('post', 'Teilweise im Altsystem erbracht: 30 Einheit(en).')).res.statusCode, 200, 'einzelner Satz ohne Import: nur Text');
});

test('Mehr alte Einheiten als zulässig: Browser und Server halten gleich an, auch je Zeile', () => {
  const N = (/** @type {string} */ text) => EINE.replace('3 Einheit(en)', text), eine = [{ einheiten: 12, einheiten_zulaessig: 10 }], zwei = [{ einheiten: 6, einheiten_zulaessig: 5 }, { einheiten: 6, einheiten_zulaessig: 5 }];
  const tabelle = /** @type {Array<[string, any[], boolean]>} */ ([[N('10 Einheit(en)'), eine, false], [N('11 Einheit(en)'), eine, true], [N('10 Einheit(en) (Zeile 1: 5, Zeile 2: 5)'), zwei, false],
    [N('7 Einheit(en) (Zeile 1: 6, Zeile 2: 1)'), zwei, true]]);
  for (const [hinweise, heilmittel_items, haelt] of tabelle) {
    const rx = ergo(hinweise, { anzahl_einheiten: 12, heilmittel_items }), server = altsystemVermerkFehler(rx, HEUTE);
    assert.equal(server !== null, haelt, hinweise);
    assert.deepEqual(fehlerImBrowser(rx, HEUTE), server, hinweise);
    if (haelt) assert.match(JSON.stringify(server), /höchstens/);
    for (const therapie_bereich of ['physio', 'podo', 'logo']) assert.equal(altsystemVermerkFehler({ ...rx, therapie_bereich }, HEUTE), null);
  }
});

test('Speichern über der Höchstmenge mit alten Einheiten: 3 geht, 11 von zulässig 10 wird ohne Schreiben abgelehnt', async () => {
  const SB1 = { anzahl_einheiten: 12, icd10: 'M18.1', diagnosegruppe: 'SB1', frequenz: '1x wöchentlich' };
  for (const weg of /** @type {const} */ (['patch', 'post'])) {
    const gut = await speichereErgo(weg, EINE, SB1), zeile = gut.f.writes.find((/** @type {any} */ q) => q.table === 'prescriptions')?.value;
    assert.equal(gut.res.statusCode, 200, `${weg}: ${JSON.stringify(gut.res.body)}`);
    assert.deepEqual([zeile.anzahl_einheiten, zeile.heilmittel_items[0].einheiten, zeile.heilmittel_items[0].einheiten_zulaessig, terminZielToplam({ ...zeile, therapie_bereich: 'ergo', behandlungsbeginn: '2026-10-05' })], [12, 12, 10, 7], weg);
    const zuViel = await speichereErgo(weg, EINE.replace('3 Einheit(en)', '11 Einheit(en)'), SB1);
    assert.deepEqual([zuViel.res.statusCode, zuViel.res.body.code], [422, 'ALTSYSTEM_UEBER_ZULAESSIG'], weg);
    assert.match(zuViel.res.body.error, /11 Einheiten.*höchstens 10/);
    assert.deepEqual([zuViel.f.writes, zuViel.f.doctors], [[], []], `${weg}: nichts geschrieben`);
  }
});
