import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { BEFUND_ART, befundArt, mitBefundArt } from '../befund-art.js';
import { entwurfStand } from '../../../lib/rezept-felder.js';
import { validateRezept } from '../validate.js';

/** Weg der Speicherrouten: Einteilung, dann entwurfStand. */
const brauchtKlaerung = (/** @type {any} */ validation, /** @type {any} */ rezept) => entwurfStand({ validation: mitBefundArt(validation, rezept) }).entwurf;
const ORDNER = new URL('../', import.meta.url);

/** Alle Befundcodes im Quelltext der Validatoren. */
function codesImQuelltext() {
  const codes = new Set();
  for (const datei of readdirSync(ORDNER).filter(f => f.endsWith('.js') && f !== 'befund-art.js')) {
    const text = readFileSync(new URL(datei, ORDNER), 'utf8');
    // `warne('CODE', …)` in katalogRules.js; `notiere(…)` landet in `hinweise`, nicht in `warnings`.
    for (const m of text.matchAll(/(?:\b(?:code|afterDeadlineCode)\s*[:=]|\bwarne\()\s*['"]([A-Z][A-Z0-9_]+)['"]/g)) codes.add(m[1]);
  }
  return [...codes].sort();
}

test('jeder Code der Validatoren ist ausdrücklich eingeteilt', () => {
  const codes = codesImQuelltext();
  assert.ok(codes.includes('ZUZAHLUNG_BEFREIT') && codes.includes('BLANKO_BEGIN_AFTER_28D') && codes.includes('START_AFTER_DEADLINE'), codes.join());
  assert.deepEqual(codes.filter(c => !Object.hasOwn(BEFUND_ART, c)), [], 'Neuer Code: in befund-art.js als hinweis oder klaerung eintragen');
  assert.deepEqual(Object.keys(BEFUND_ART).filter(c => !codes.includes(c)), [], 'Eintrag ohne Code im Validator');
  for (const art of Object.values(BEFUND_ART)) assert.ok(art === 'hinweis' || art === 'klaerung' || typeof art === 'function');
});

test('kein Code entsteht an einer Stelle, die der Sammeltest nicht liest', () => {
  for (const datei of readdirSync(ORDNER).filter(f => f.endsWith('.js') && f !== 'befund-art.js')) {
    const text = readFileSync(new URL(datei, ORDNER), 'utf8').replace(/\/\*\*[\s\S]*?\*\//g, '');
    for (const m of text.matchAll(/\bwarne\(\s*([^\s'][^,]*),/g)) assert.fail(`${datei}: Code nicht als Zeichenkette: ${m[0]}`);
    for (const m of text.matchAll(/\bcode\s*:\s*([^\s'",}][^,\n}]*)/g)) {
      assert.equal(m[1].trim(), 'afterDeadlineCode', `${datei}: Code nicht als Zeichenkette: ${m[0]}`);
    }
  }
});

test('unbekannt = Klärung; Blocker = Klärung auch ohne Warnung', () => {
  assert.equal(befundArt({ code: 'GIBT_ES_NICHT' }), 'klaerung');
  assert.equal(befundArt({ code: 'toString' }), 'klaerung');
  assert.equal(befundArt(undefined), 'klaerung');
  assert.equal(brauchtKlaerung({ ok: false, warnings: [] }), true);
  assert.equal(brauchtKlaerung({ ok: true, warnings: [] }), false);
  assert.equal(brauchtKlaerung({ ok: true, warnings: [{ code: 'ZUZAHLUNG_BEFREIT' }] }), false);
  assert.equal(brauchtKlaerung({ ok: true, warnings: [{ code: 'ZUZAHLUNG_BEFREIT' }, { code: 'GIBT_ES_NICHT' }] }), true);
  // Ein mitgebrachtes Feld entscheidet nicht, nur der Code.
  assert.equal(brauchtKlaerung({ ok: true, warnings: [{ code: 'GIBT_ES_NICHT', art: 'hinweis' }] }), true);
});

test('mitBefundArt kennzeichnet jede Warnung, ohne vorhandene Felder zu ändern', () => {
  const roh = { ok: true, blockers: [], warnings: [{ code: 'ZUZAHLUNG_BEFREIT', msg: 'm' }, { code: 'LHB_BVB_HINWEIS', hinweis: 'Text' }] };
  const r = mitBefundArt(roh);
  assert.deepEqual(r.warnings, [{ code: 'ZUZAHLUNG_BEFREIT', msg: 'm', art: 'hinweis' }, { code: 'LHB_BVB_HINWEIS', hinweis: 'Text', art: 'klaerung' }]);
  assert.equal(roh.warnings[0].art, undefined);
});

test('bedingte Codes: ohne Angaben zur Verordnung bleibt es Klärung, wo die Bedingung sie braucht', () => {
  const voll = { heilmittel: 'KG', anzahl_einheiten: 6, frequenz: '2x pro Woche' };
  assert.equal(befundArt({ code: 'BLANKO_HINT' }), 'klaerung');
  assert.equal(befundArt({ code: 'BLANKO_HINT' }, voll), 'hinweis');
  assert.equal(befundArt({ code: 'BLANKO_HINT' }, { ...voll, frequenz: ' ' }), 'klaerung');
  assert.equal(befundArt({ code: 'DG_MISMATCH_LHB' }), 'klaerung');
  assert.equal(befundArt({ code: 'DG_MISMATCH_LHB' }, voll), 'hinweis');
  assert.equal(befundArt({ code: 'DG_MISMATCH_LHB' }, { ...voll, is_lhb_bvb: true }), 'klaerung');
  assert.equal(befundArt({ code: 'LHB_BVB_HINWEIS', alter_erfuellt: false }, { ...voll, is_lhb_bvb: true }), 'klaerung');
  assert.equal(befundArt({ code: 'LHB_BVB_HINWEIS', alter_erfuellt: false }, voll), 'hinweis');
  assert.equal(befundArt({ code: 'LHB_BVB_HINWEIS', alter_erfuellt: true }, { ...voll, is_lhb_bvb: true }), 'hinweis');
});

test('12-Wochen-Grenze kommt aus der verordneten Frequenz, nie mit „ärztlicher Bestätigung“', () => {
  const rx = { icd10: 'G80.0', diagnosegruppe: 'ZN', anzahl_einheiten: 20, ausstellungsdatum: '2026-11-02' };
  const befund = (/** @type {Record<string, unknown>} */ extra) => validateRezept({ ...rx, ...extra }).warnings.find(w => w.code === 'OVER_12_WEEKS_HEURISTIC');
  assert.equal(befund({ frequenz: '1x pro Woche' })?.msg, 'Von 20 verordneten Einheiten sind höchstens 12 abrechenbar, bei einer Behandlung pro Woche passen 12 in 12 Wochen. Die Verordnung bleibt gültig.');
  assert.equal(befund({ frequenz: '1x pro Woche' })?.heuristic_max, 12);
  assert.equal(befund({ frequenz: '2x pro Woche' }), undefined);
  assert.equal(befund({ frequenz: '1–2x pro Woche' }), undefined);
  assert.match(befund({ frequenz: '2x pro Woche', anzahl_einheiten: 30 })?.msg || '', /höchstens 24 .*bis zu 2 Behandlungen pro Woche/);
  assert.equal(befund({ frequenz: '1x alle 2 Wochen' })?.msg, 'Von 20 verordneten Einheiten sind höchstens 10 abrechenbar, bei dieser Frequenz passen 6 in 12 Wochen. 10 ist die Höchstmenge der Diagnosegruppe. Die Verordnung bleibt gültig.');
  // Leer: Empfehlung des Katalogs, 12 × 3.
  assert.equal(befund({ frequenz: '', anzahl_einheiten: 36 }), undefined);
  assert.equal(befund({ frequenz: '', anzahl_einheiten: 40 })?.msg, 'Es ist keine Frequenz angegeben. Dann gilt die Empfehlung des Heilmittelkatalogs. Von 40 verordneten Einheiten sind danach höchstens 36 abrechenbar. Die Verordnung bleibt gültig.');
  // Nicht lesbar: nur über der Regel-Höchstmenge nachfragen, ohne errechnete Zahl.
  assert.equal(befund({ frequenz: 'nach Bedarf', anzahl_einheiten: 10 }), undefined);
  for (const frequenz of ['nach Bedarf', 'täglich 2x pro Woche']) {
    assert.equal(befund({ frequenz })?.msg, 'Die angegebene Frequenz ist als Zahl je Woche nicht lesbar. Ob alle 20 verordneten Einheiten in 12 Wochen passen, lässt sich so nicht bestimmen. Bitte Frequenz nachtragen. Die Verordnung bleibt gültig.');
    assert.equal(befund({ frequenz })?.heuristic_max, null);
  }
  // „Täglich“: 60 sind sicher zulässig, darüber nachfragen statt kürzen.
  assert.equal(befund({ frequenz: 'Täglich', anzahl_einheiten: 60 }), undefined);
  const taeglich = befund({ frequenz: 'Täglich', anzahl_einheiten: 61 });
  assert.deepEqual([taeglich?.heuristic_max, taeglich?.field], [null, 'frequenz']);
  assert.match(taeglich?.msg || '', /Sicher zulässig sind 60 Einheiten, verordnet sind 61\. Bitte bei der Arztpraxis nachfragen/);
});

test('12-Wochen-Grenze je Bereich: Logopädie sinkt unter die Regel-Höchstmenge, die übrigen nicht', () => {
  const grenze = (/** @type {string} */ icd10, /** @type {string} */ diagnosegruppe, /** @type {number} */ anzahl_einheiten, /** @type {string} */ frequenz) => {
    const eingabe = { icd10, diagnosegruppe, anzahl_einheiten, frequenz, ausstellungsdatum: '2026-11-02', patient_geburtsdatum: '1950-01-01' };
    const v = validateRezept(eingabe);
    const w = v.warnings.find(x => x.code === 'OVER_12_WEEKS_HEURISTIC');
    return w ? { max: w.heuristic_max, art: w.art, msg: w.msg } : null;
  };
  // Vertrag Logopädie, Anlage 3a f: Einheiten, die nicht in 12 Wochen passen, dürfen nicht abgegeben werden.
  assert.deepEqual(grenze('I69.3', 'SP5', 20, '1x pro Woche'), { max: 12, art: 'klaerung', msg: 'Von 20 verordneten Einheiten sind höchstens 12 abrechenbar, bei einer Behandlung pro Woche passen 12 in 12 Wochen. Die Verordnung bleibt gültig.' });
  assert.equal(grenze('I69.3', 'SP5', 20, '2x pro Woche'), null);
  // Ohne Angabe ist die Katalogempfehlung in allen drei Verträgen verbindlich.
  for (const [icd, dg] of [['I69.3', 'SP5'], ['G80.0', 'ZN'], ['G20.2', 'EN1']]) {
    assert.equal(grenze(icd, dg, 36, ''), null, dg);
    const w = grenze(icd, dg, 37, '');
    assert.deepEqual([w?.max, w?.art], [36, 'klaerung'], dg);
  }
  assert.equal(grenze('F41.1', 'PS2', 20, '1x pro Woche'), null);
  const ergo = grenze('F41.1', 'PS2', 30, '1x pro Woche');
  assert.equal(ergo?.max, 20);
  assert.match(ergo?.msg || '', /höchstens 20 abrechenbar, .* passen 12 in 12 Wochen\. 20 ist die Höchstmenge der Diagnosegruppe\./);
});
