// Der Physio-Mapper baut die Verordnung für Erstrechnung, Vorprüfung und Korrektur (VKZ 04). Darum sitzen der
// BG-/Privat-Riegel und die strenge Therapiefrequenz hier und nicht nur in einer Route (gkv-302, 27.12.2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
process.env.SUPABASE_URL ||= 'http://127.0.0.1:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test';
const { mapPrescriptionToDtaShape } = await import('./abrechnung.routes.js');

const lead = { first_name: 'Erika', last_name: 'Probe', geburtsdatum: '1980-05-05', versichertennummer: 'A123456780', versichertenstatus: '1000000', patientennummer: 7 };
const bilde = (/** @type {any} */ rx) => mapPrescriptionToDtaShape({
  id: '11111111-aaaa', kostentraeger_ik: '109999999', krankenkasse_ik: '109999999', verordnungsnummer: 3, ausstellungsdatum: '2026-12-10',
  behandlungsbeginn: null, icd10: 'M54.5', diagnosegruppe: 'WS', anzahl_einheiten: 6, entlassmanagement: false, zuzahlung_befreit: false,
  befreiungen: [], heilmittel_position: 'X0501',
  prescription_sessions: [{ id: 's0', session_number: 1, status: 'done', done_at: '2026-12-15T09:00:00Z', heilmittel_index: 0 }], ...rx,
}, lead, null, null, 'physiotherapy');

test('BG, Privat und Selbstzahler halten im Mapper an, Kasse und Altzeilen nicht', () => {
  for (const rezeptart of ['bg', 'privat', 'selbstzahler']) {
    assert.throws(() => bilde({ rezeptart }), { status: 422, code: 'NICHT_GKV_ABRECHENBAR' }, rezeptart);
  }
  for (const rezeptart of ['kassen', 'gkv', null, undefined]) assert.ok(bilde({ rezeptart }), String(rezeptart));
});

test('Physio: Abstand ist keine Anzahl je Woche, Unlesbares hält an', () => {
  for (const [text, soll] of [['1x alle 4–6 Wochen', '1'], ['Flex (1–8 Wochen)', '1'], ['1–3x pro Woche', '3'], ['Täglich', '7'], ['', '0']]) {
    assert.equal(bilde({ frequenz: text }).verordnung.therapiefrequenz, soll, text);
  }
  assert.throws(() => bilde({ frequenz: 'nach Bedarf' }), { status: 422, code: 'THERAPIEFREQUENZ_UNLESBAR' });
  assert.throws(() => bilde({ frequenz: '2x täglich' }), { status: 422, code: 'THERAPIEFREQUENZ_MEHRMALS_TAEGLICH' });
});

test('Vorprüfung lädt rezeptart, sonst zählt undefined als Kasse', () => {
  const quelle = readFileSync(new URL('./abrechnung.routes.js', import.meta.url), 'utf8');
  const abfragen = [...quelle.matchAll(/\.select\(`([\s\S]*?)`\)/g)].map((m) => m[1]).filter((s) => /\bprescription_sessions \(/.test(s) && !/^\s*\*/.test(s));
  assert.ok(abfragen.length >= 2, 'Abfragen gefunden');
  for (const s of abfragen) assert.match(s, /\brezeptart\b/, s.slice(0, 80));
});
