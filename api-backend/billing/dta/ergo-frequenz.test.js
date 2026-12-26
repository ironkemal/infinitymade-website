// ZHE Feld 17 Therapiefrequenz (n1), Anlage 1 TP5 V21 und V22, Kap. 5.5.3.3: bei einer Spanne der höchste Wert,
// ohne Frequenzangabe „0“. Ergo und Logo lesen streng; Physio und Podologie bleiben unverändert.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { therapiefrequenzErgoLogo } from './zhe-kennzeichen.js';

test('leer oder fehlend → „0“', () => {
  for (const f of ['', '   ', null, undefined]) assert.equal(therapiefrequenzErgoLogo(f), '0', String(f));
});

test('lesbare Angaben, wie die Auswahlliste und die Importvorlagen sie liefern', () => {
  for (const [text, soll] of [
    ['1x pro Woche', '1'], ['5x pro Woche', '5'], ['3', '3'], ['1-3x wöchentlich', '3'], ['1–2x pro Woche', '2'], ['4–5x pro Woche', '5'],
    ['1-2x wtl.', '2'], ['2 x wöchentlich', '2'], ['1 bis 3x wöchentlich', '3'], ['2-3 mal pro Woche', '3'], ['Täglich', '7'],
    ['1x alle 2 Wochen', '1'], ['1x alle 8 Wochen', '1'], ['monatlich', '1'], ['wöchentlich', '1'], ['einmal wöchentlich', '1'],
  ]) assert.equal(therapiefrequenzErgoLogo(text), soll, text);
});

test('E53: mehrmals täglich hat in der Kassendatei keinen Wert, nie „9“, sondern Halt mit dem Text aus S3-gkv302', () => {
  for (const text of ['2x täglich', '2 x täglich', '2× täglich', '2X TÄGLICH', '2x tägl.', '2x tgl.', '2 mal täglich', 'zweimal täglich', '3x täglich', '1-2x täglich', '1 bis 2x täglich', 'täglich 2x', 'täglich, 2x',
    '2x am Tag', '2x pro Tag', '2x/Tag', 'mehrmals täglich', 'mehrmals am Tag', 'mehrere Einheiten pro Tag', 'täglich, bis zu mehreren Einheiten pro Tag', ' 2x täglich ']) {
    assert.throws(() => therapiefrequenzErgoLogo(text), { status: 422, code: 'THERAPIEFREQUENZ_MEHRMALS_TAEGLICH',
      message: `Für ‚${text.trim()}‘ ist in der Kassendatei kein Wert festgelegt. Die Behandlung kann weitergehen, die Abrechnung wartet. `
        + 'Bitte den Wert bei der Datenannahmestelle der Krankenkasse erfragen.' }, text);
  }
  // Einmal am Tag ist nicht mehrmals: „täglich“ bleibt „7“ (Annahme bis zur Antwort des GKV-Spitzenverbands).
  for (const text of ['täglich', 'Täglich', '1x täglich', '1 x tägl.']) assert.equal(therapiefrequenzErgoLogo(text), '7', text);
});

test('„alle N–M Wochen“ ist ein Abstand, keine Anzahl je Woche', () => {
  for (const text of ['1x alle 4–6 Wochen', '1x in 4-6 Wochen', '14-tägig', '1x alle 14 Tage']) assert.equal(therapiefrequenzErgoLogo(text), '1', text);
});

test('unlesbar → 422 mit Klartext statt still „1“', () => {
  for (const text of ['nach Bedarf', 'xyz', '?', '12x pro Woche', '6 Einheiten', '0x', '4-6 Wochen', '3-1', '2-wöchentlich', '12x täglich', '1x alle 0 Wochen',
    '1x alle 2 Tage', '1x alle 6 Tage', 'alle 5-8 Tage', '3-tägig', '1x in 3 Tagen',
    // Lesbares Stück in mehrdeutigem Freitext, Spanne rückwärts
    '14-tägig oder 2x pro Woche', 'alle 2 Wochen (2x)', 'nicht 2x täglich', '2x täglich + 1x', 'nicht 14-tägig', '1x alle 14 Tage, dann 2x',
    'Flex (2–1 Wochen)', 'Flex (0–8 Wochen)', 'Flex (2 Wochen)', '1x alle 6–4 Wochen', '1x alle 14-7 Tage']) {
    assert.throws(() => therapiefrequenzErgoLogo(text), (/** @type {any} */ e) =>
      e.status === 422 && e.code === 'THERAPIEFREQUENZ_UNLESBAR' && e.message.includes(text) && /Verordnung/.test(e.message), text);
  }
});

test('Kurzformen aus Muster 13 und TA1', () => {
  for (const [text, soll] of [
    ['0', '0'], ['1-3', '3'], ['1–3', '3'], ['1 bis 3', '3'], ['2x/Woche', '2'], ['1-3x/Woche', '3'], ['1-3/Woche', '3'], ['2x / Woche', '2'],
    ['2x/Wo.', '2'], ['2x/Wo', '2'], ['1x täglich', '7'], ['1 x tägl.', '7'], ['3 pro Woche', '3'],
  ]) assert.equal(therapiefrequenzErgoLogo(text), soll, text);
});

test('Abstand: „Flex (1–8 Wochen)“ und ab 7 Tagen „1“, kürzere Tagesabstände halten an', () => {
  for (const text of ['Flex (1–8 Wochen)', 'Flex (1-8 Wochen)', '1x alle 7 Tage', 'alle 10 Tage', '1x alle 7-10 Tage', '7-tägig', '10-tägig', '14 tägig', '1x 14-tägig', '1x in 14 Tagen', 'Flex (2–2 Wochen)']) {
    assert.equal(therapiefrequenzErgoLogo(text), '1', text);
  }
});

test('jeder Wert der Auswahlliste (dashboard.js FREQUENZ_OPTIONS) ist lesbar, „2x täglich“ hält an (E53)', () => {
  const quelle = readFileSync(new URL('../../../dashboard.js', import.meta.url), 'utf8');
  const block = quelle.match(/const FREQUENZ_OPTIONS = \[([\s\S]*?)\n\];/)?.[1] || '';
  const werte = [...block.matchAll(/items: \[([^\]]*)\]/g)].flatMap(m => [...m[1].matchAll(/'([^']+)'/g)].map(w => w[1]));
  const lies = (/** @type {string} */ w) => { try { return therapiefrequenzErgoLogo(w); } catch (e) { return /** @type {any} */ (e).code; } };
  assert.deepEqual(Object.fromEntries(werte.map(w => [w, lies(w)])), {
    '1x pro Woche': '1', '2x pro Woche': '2', '3x pro Woche': '3', '4x pro Woche': '4', '5x pro Woche': '5',
    '1–2x pro Woche': '2', '1–3x pro Woche': '3', '2–3x pro Woche': '3', '3–4x pro Woche': '4', '4–5x pro Woche': '5',
    'Täglich': '7', '2x täglich': 'THERAPIEFREQUENZ_MEHRMALS_TAEGLICH', '1x alle 2 Wochen': '1', '1x alle 3 Wochen': '1', '1x alle 4 Wochen': '1', '1x alle 4–6 Wochen': '1',
    '1x alle 6 Wochen': '1', '1x alle 8 Wochen': '1', 'Flex (1–8 Wochen)': '1',
  });
});
