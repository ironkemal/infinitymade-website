import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gleicheFachwoerterAn } from './diktat-fachwoerter.js';

/** @param {string} t */
const neu = (t) => gleicheFachwoerterAn(t).text;

test('gleicht Hörfehler an und meldet jede Ersetzung', () => {
  const r = gleicheFachwoerterAn('Lasege positiv, Hinweis auf Polineuropathie. Kreuzband Plastik rechts, Ulceration am Musculus piformis.');
  assert.equal(r.text, 'Lasègue positiv, Hinweis auf Polyneuropathie. Kreuzbandplastik rechts, Ulzeration am Musculus piriformis.');
  assert.deepEqual(r.korrekturen.map((k) => k.gehoert), ['Lasege', 'Polineuropathie', 'Kreuzband Plastik', 'Ulceration', 'Musculus piformis']);
});

test('Zahlen, Seiten, Verneinung und Alltagstext bleiben unberührt', () => {
  for (const t of ['Flexion 90 Grad links, nicht rechts, kein Erguss, 2 von 10.', 'Bitte den Termin am Dienstag um 14.30 Uhr absagen.', 'Wagner Stadium 1, D2 rechts, I70.24', '']) {
    assert.deepEqual(gleicheFachwoerterAn(t), { text: t, korrekturen: [] });
  }
});

test('im Zweifel nichts: Gegensatzpaare und ähnliche richtige Wörter', () => {
  for (const w of ['Aduktion', 'Abduktion', 'Adduktion', 'Supination', 'Pronation', 'Innenrotation', 'Hypokeratose', 'Nephropathie', 'Mononeuropathie',
    'Dystonie', 'Dysphonie', 'Dysphagie', 'Monoparese', 'Reflexion', 'Tendopathie', 'Kontraktion', 'Kontrakturen', 'Hyperkeratosenbildung']) {
    assert.equal(neu(w), w);
  }
});

test('Gegentest: amtliche ICD-10-Titel werden nicht verfälscht (nur Schreibvarianten desselben Wortes)', () => {
  const sql = fs.readFileSync(new URL('../db/migrations/0013_seed_icd10_titles.sql', import.meta.url), 'utf8');
  const folgen = new Set();
  for (const m of sql.matchAll(/'((?:[^']|'')*)'/g)) {
    const w = m[1].split(/\s+/);
    for (let i = 0; i < w.length; i++) { folgen.add(w[i]); if (i + 1 < w.length) folgen.add(`${w[i]} ${w[i + 1]}`); }
  }
  assert.ok(folgen.size > 10000);
  const geaendert = new Set();
  for (const f of folgen) for (const k of gleicheFachwoerterAn(f).korrekturen) geaendert.add(`${k.gehoert} → ${k.ersetzt}`);
  assert.deepEqual([...geaendert].sort(), ['Epicondylitis → Epikondylitis', 'Hyperkeratosis → Hyperkeratose', 'Impingement-Syndrom → Impingementsyndrom',
    'Koxarthrose → Coxarthrose', 'Neuropathia → Neuropathie', 'Onychogryposis → Onychogrypose']);
});
