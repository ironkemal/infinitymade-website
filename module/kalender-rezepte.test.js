// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { bereitePlanungsListeAuf, verplantText, fristHinweis } from './kalender-rezepte.js';

const HEUTE = '2026-12-27';

test('bereitePlanungsListeAuf filtert Entwürfe, Ruhendes, Unbekanntes und voll Verplantes', () => {
  const input = [
    { id: 'entwurf', quelle: 'physio', status: 'parsed', entwurf: true, verordnet: 6, erbracht: 0, offen: 6 },
    { id: 'abgerechnet', quelle: 'physio', status: 'billed', verordnet: 6, erbracht: 6, offen: 0 },
    { id: 'podo-zu', quelle: 'podologie', status: 'storniert', verordnet: 3, erbracht: 0, offen: 3 },
    { id: 'extern', quelle: 'physio', status: 'extern_abgerechnet', verordnet: 6, erbracht: 0, offen: 6 },
    { id: 'voll', quelle: 'physio', status: 'in_therapy', verordnet: 6, erbracht: 2, offen: 0 },
    { id: 'unbekannt', quelle: 'podologie', status: 'aktiv', verordnet: 3, erbracht: 0, offen: null },
    { id: 'physio-offen', quelle: 'physio', status: 'confirmed', verordnet: 6, erbracht: 0, offen: 6, nachname: 'Meier', vorname: 'Anna', rezeptart: 'kassen', datum: '2026-12-20' },
    { id: 'podo-offen', quelle: 'podologie', status: 'aktiv', verordnet: 3, erbracht: 1, offen: 1, nachname: 'Schulz', vorname: 'Ben', rezeptart: 'privat', datum: '2026-12-10' },
  ];
  const { eintraege, gesamt } = bereitePlanungsListeAuf(input, { heute: HEUTE });
  assert.equal(gesamt, 2);
  assert.deepEqual(eintraege.map((e) => e.id), ['physio-offen', 'podo-offen']);
  assert.equal(verplantText(eintraege[0]), '0/6 verplant');
  assert.equal(verplantText(eintraege[1]), '2/3 verplant');
});

test('Sortierung: eilig/Frist zuerst, dann 0/X vor teilweise verplant, dann älteres Ausstellungsdatum', () => {
  const input = [
    { id: 'teil-alt', quelle: 'physio', status: 'in_therapy', verordnet: 6, erbracht: 2, offen: 2, datum: '2026-12-01', nachname: 'A' },
    { id: 'null-neu', quelle: 'physio', status: 'confirmed', verordnet: 6, erbracht: 0, offen: 6, datum: '2026-12-22', nachname: 'B' },
    { id: 'null-alt', quelle: 'physio', status: 'confirmed', verordnet: 6, erbracht: 0, offen: 6, datum: '2026-12-15', nachname: 'C' },
    { id: 'dringend', quelle: 'physio', status: 'in_therapy', verordnet: 6, erbracht: 1, offen: 5, datum: '2026-12-26', dringend: true, nachname: 'D' },
    { id: 'frist-knapp', quelle: 'physio', status: 'confirmed', verordnet: 6, erbracht: 0, offen: 6, datum: '2026-12-02', rezeptart: 'kassen', nachname: 'E' },
  ];
  const { eintraege } = bereitePlanungsListeAuf(input, { heute: HEUTE });
  assert.deepEqual(eintraege.map((e) => e.id), ['frist-knapp', 'dringend', 'null-alt', 'null-neu', 'teil-alt']);
});

test('Standortfilter behält praxisweite Zeilen (NULL) und Suche lässt gesamt unverändert', () => {
  const input = [
    { id: 's1', quelle: 'physio', status: 'confirmed', verordnet: 6, erbracht: 0, offen: 6, leadId: 'l1', standortId: 'A', nachname: 'Alpha', titel: 'KG' },
    { id: 's2', quelle: 'physio', status: 'confirmed', verordnet: 6, erbracht: 0, offen: 6, leadId: 'l2', standortId: 'B', nachname: 'Beta', titel: 'MT' },
    { id: 'all', quelle: 'physio', status: 'confirmed', verordnet: 6, erbracht: 0, offen: 6, leadId: 'l3', standortId: null, nachname: 'Gamma', titel: 'KG' },
  ];
  const mitStandort = bereitePlanungsListeAuf(input, { heute: HEUTE, standortId: 'A' });
  assert.equal(mitStandort.gesamt, 2);
  assert.deepEqual(mitStandort.eintraege.map((e) => e.id), ['s1', 'all']);

  const mitSuche = bereitePlanungsListeAuf(input, { heute: HEUTE, standortId: 'A', suche: 'gamma' });
  assert.equal(mitSuche.gesamt, 2);
  assert.deepEqual(mitSuche.eintraege.map((e) => e.id), ['all']);
});

test('fristHinweis unterscheidet überfällig, heute, knapp, normal und fehlend', () => {
  assert.deepEqual(fristHinweis({ frist: '2026-12-26' }, HEUTE), { text: 'Beginn überfällig', eilig: true });
  assert.deepEqual(fristHinweis({ frist: '2026-12-27' }, HEUTE), { text: 'Beginn heute', eilig: true });
  assert.deepEqual(fristHinweis({ frist: '2026-12-30' }, HEUTE), { text: 'Beginn bis 30.12.', eilig: true });
  assert.deepEqual(fristHinweis({ frist: '2027-01-10' }, HEUTE), { text: 'Beginn bis 10.01.', eilig: false });
  assert.deepEqual(fristHinweis({ frist: null, dringend: true }, HEUTE), { text: '', eilig: true });
  assert.deepEqual(fristHinweis({}, HEUTE), { text: '', eilig: false });
});

test('Doppelbehandlung mit 6 Einheiten: 0/3 statt 3/6, sortiert als ungeplant; Podologie zählt Einheiten wie bisher', () => {
  const basis = { status: 'confirmed', erbracht: 0, verordnet: 6 };
  const { eintraege } = bereitePlanungsListeAuf([
    { ...basis, id: 'einzeln', quelle: 'physio', bereich: 'physio', termineZiel: 6, offen: 5, datum: '2026-12-15' },
    { ...basis, id: 'doppel', quelle: 'physio', bereich: 'physio', termineZiel: 3, offen: 3, datum: '2026-12-20' },
    { ...basis, id: 'ergo', quelle: 'physio', bereich: 'ergo', termineZiel: 3, offen: 1, datum: '2026-12-21' },
    { ...basis, id: 'podo', quelle: 'podologie', status: 'aktiv', offen: 4, datum: '2026-12-22' },
  ], { heute: HEUTE });
  assert.deepEqual(eintraege.map((e) => [e.id, verplantText(e)]), [['doppel', '0/3 verplant'], ['einzeln', '1/6 verplant'], ['ergo', '2/3 verplant'], ['podo', '2/6 verplant']]);
});
