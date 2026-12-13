import test from 'node:test';
import assert from 'node:assert/strict';
import { beobachteMaske, erstelleVerwerfenSchutz, darfVerwerfen } from './verwerfen-schutz.js';

function maskeFixture() {
  const feld = { id: 'rzIcd', value: '', checked: false, type: 'text' };
  const kasten = { className: 'm13-chk' };
  const wurzel = {
    dataset: { rezeptart: 'kassen' },
    contains: (el) => el === feld || el === kasten,
    querySelectorAll: (sel) => (sel === '.m13-chk' ? [kasten] : [feld]),
  };
  const zuhoerer = [];
  let aenderung;
  class Observer { constructor(fn) { aenderung = fn; } observe() {} }
  const modal = { hidden: true, addEventListener: (art, fn) => zuhoerer.push([art, fn]) };
  const setze = (hidden) => { modal.hidden = hidden; aenderung(); };
  const bediene = (target = feld) => zuhoerer.filter(([a]) => a === 'pointerdown').forEach(([, fn]) => fn({ target }));
  return { feld, kasten, modal, wurzel, setze, bediene, Observer };
}

test('Öffnen und automatisch gefüllte Felder gelten nicht als Eingabe', () => {
  const f = maskeFixture();
  const w = beobachteMaske({ modal: f.modal, maske: () => f.wurzel, Observer: f.Observer });
  f.setze(false);
  f.feld.value = 'M54.5';                         // Vorbelegung nach dem Öffnen
  assert.equal(w.geaendert(), false);
  f.bediene();                                     // nur hineingeklickt
  assert.equal(w.geaendert(), false);
});

test('Feld und Papierkästchen zählen, zurückgenommene Eingabe nicht', () => {
  const f = maskeFixture();
  const w = beobachteMaske({ modal: f.modal, maske: () => f.wurzel, Observer: f.Observer });
  f.setze(false); f.bediene();
  f.feld.value = 'M54.5'; assert.equal(w.geaendert(), true);
  f.feld.value = ''; assert.equal(w.geaendert(), false);
  f.kasten.className = 'm13-chk on'; assert.equal(w.geaendert(), true);
});

test('Klick auf X allein setzt keinen Vergleichsstand; neues Öffnen beginnt von vorn', () => {
  const f = maskeFixture();
  const w = beobachteMaske({ modal: f.modal, maske: () => f.wurzel, Observer: f.Observer });
  f.setze(false); f.bediene({});                   // außerhalb der Maske
  f.feld.value = 'x'; assert.equal(w.geaendert(), false);
  f.bediene(); f.feld.value = 'y'; assert.equal(w.geaendert(), true);
  f.setze(true); assert.equal(w.geaendert(), false);
  f.setze(false); assert.equal(w.geaendert(), false);
});

test('Scan-Ergebnis gilt ohne Bedienung als Eingabe', () => {
  const f = maskeFixture();
  const w = beobachteMaske({ modal: f.modal, maske: () => f.wurzel, immerGeaendert: () => true, Observer: f.Observer });
  f.setze(false); assert.equal(w.geaendert(), true);
});

test('Schließen: ohne Wächter und ohne Änderung synchron und ohne Frage', () => {
  const zu = []; let fragen = 0;
  const s = erstelleVerwerfenSchutz({ closeModal: (id) => zu.push(id), frage: async () => { fragen++; return true; } });
  s.schuetze('rezeptModal', { geaendert: () => false, was: 'Die Verordnung' });
  s.schliesse('confirmModal'); s.schliesse('rezeptModal');
  assert.deepEqual(zu, ['confirmModal', 'rezeptModal']); assert.equal(fragen, 0);
});

test('Schließen mit Änderung: „Weiter bearbeiten“ hält offen, „Verwerfen“ räumt auf und schließt', async () => {
  const zu = []; const texte = []; let antwort = false; let geraeumt = 0;
  const s = erstelleVerwerfenSchutz({ closeModal: (id) => zu.push(id), frage: async (o) => { texte.push(o.message); return antwort; } });
  s.schuetze('patientDetailModal', { geaendert: () => true, was: 'Der Befund', verwerfen: () => { geraeumt++; } });
  await s.schliesse('patientDetailModal');
  assert.deepEqual(zu, []); assert.equal(geraeumt, 0); assert.match(texte[0], /^Der Befund ist noch nicht gespeichert/);
  antwort = true; await s.schliesse('patientDetailModal');
  assert.deepEqual(zu, ['patientDetailModal']); assert.equal(geraeumt, 1);
});

test('Ohne Dialog oder mit drittem Knopf wird nie verworfen', async () => {
  assert.equal(await darfVerwerfen(undefined), false);
  assert.equal(await darfVerwerfen(async () => 'extra'), false);
});
