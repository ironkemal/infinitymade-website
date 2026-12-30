/**
 * Frontend-Tests für Scheibe E7:
 * - module/ergo-schiene.js (Regeln, KVA-Aufwand, 400,00 / 400,01, 10-%-Abweichung, KVA-Druckblatt)
 * - module/ergo-befund-logik.js & ergo-befund-ansicht.js (Punkt 7: freiwillige Produktangaben `daten.schiene`)
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SCHIENE_KVA_GRENZE_CENT,
  SCHIENE_HINWEIS_G30,
  leereSchiene,
  berechneKvaIntervalle,
  pruefeKvaAbweichung,
  brauchtKva,
  schieneDruckKvaHtml, schienenAbrechnungHinweis, speichereSchienen } from './ergo-schiene.js';
import { neuerErgoZustand, baueErgoDaten } from './ergo-befund-logik.js';
import { ergoFormularHtml, ergoLesenHtml, ergoDruckHtml } from './ergo-befund-ansicht.js';

test('Frontend Schiene: Grenzwerte, KVA-Intervalle, ±10 % und Druckblatt', () => {
  assert.equal(SCHIENE_KVA_GRENZE_CENT, 40000);
  assert.match(SCHIENE_HINWEIS_G30, /Kostenvoranschlag/i);

  const leer = leereSchiene();
  assert.equal(leer.betrag_cent, null, 'Betrag wird nie vorausgefüllt');
  assert.equal(leer.vorgang, 'neu');

  assert.equal(brauchtKva({ betrag_cent: 40000 }), false);
  assert.equal(brauchtKva({ betrag_cent: 40001 }), true);
  assert.equal(berechneKvaIntervalle(31), 3);
  assert.equal(pruefeKvaAbweichung(50000, 55000).ok, true);
  assert.equal(pruefeKvaAbweichung(50000, 55001).ok, false);

  const html = schieneDruckKvaHtml({
    praxis: { name: 'Praxis Ergo Test', strasse: 'Testweg 1', plzOrt: '53721 Siegburg', ik: '440000001' },
    patient: { name: 'Muster, Erika', geburtsdatum: '1960-05-10', versichertennummer: 'A123456780', krankenkasse: 'AOK Test' },
    verordnung: { ausstellungsdatum: '2026-10-01', diagnosegruppe: 'SB1', icd10: 'M18.1' },
    schiene: {
      art: 'funktion', koerperteil: 'Handgelenk', seite: 'rechts', material: 'Thermoplast 2,4 mm', minuten: 31,
      kva: { art_lokalisation: 'Funktionsschiene Handgelenk rechts', material: 'Thermoplast 2,4 mm, Klettband', minuten: 31, betrag_cent: 50000, status: 'erstellt', erstellt_am: '2026-10-05' },
    },
  });
  assert.match(html, /Kostenvoranschlag/);
  assert.match(html, /Funktionsschiene Handgelenk rechts/);
  assert.match(html, /3\s*×\s*15\s*Min|3 Intervalle/i);
  assert.match(html, /500,00/);
  assert.match(html, /Praxis Ergo Test<\/strong><br>Testweg 1, 53721 Siegburg<br>IK: 440000001/);
  assert.match(html, /Versichertennummer<\/th><td>A123456780/);
  assert.doesNotMatch(html, /MDR-konform/i);
});

test('Punkt 7: Ergo-Befund Produktangaben `daten.schiene` freiwillig, Vorgabe „offen“, keine MDR-Erklärung', () => {
  const s = neuerErgoZustand({ befundart: 'erst', datum: '2026-10-10' });
  assert.equal(s.schieneAktiv, false);
  assert.equal(s.schiene.einordnung, 'offen');

  // Ohne Aktivierung wird kein daten.schiene gespeichert
  s.anliegen = 'Greifen';
  s.probleme[0].betaetigung = 'Flasche öffnen';
  s.ziele[0].text = 'Schmerzfrei greifen';
  s.therapieplan.massnahme = 'Motorisch-funktionelle Behandlung';
  const ohneSchiene = baueErgoDaten(s);
  assert.equal(ohneSchiene.schiene, undefined);

  // Mit Aktivierung: alle Felder aus Punkt 7 werden gespeichert
  s.schieneAktiv = true;
  s.schiene.merkmale_verordnung = 'mit ergotherapeutischer Schiene';
  s.schiene.material_hersteller_charge = 'Orfit Classic, Ch. 2026-99';
  s.schiene.ce_kennzeichnung = 'ja';
  s.schiene.hergestellt_von = 'T. Therapeutin';
  s.schiene.hergestellt_am = '2026-10-10';
  s.schiene.abgegeben_am = '2026-10-10';
  s.schiene.trageanweisung_mitgegeben = true;
  s.schiene.haut_sitz_kontrolle = 'druckfrei, guter Sitz';
  s.schiene.aenderungen = 'Rand nachgeformt';
  s.schiene.vorkommnis = 'keines';
  const mitSchiene = baueErgoDaten(s);
  assert.ok(mitSchiene.schiene);
  assert.equal(mitSchiene.schiene.einordnung, 'offen');
  assert.equal(mitSchiene.schiene.ce_kennzeichnung, 'ja');
  assert.equal(mitSchiene.schiene.trageanweisung_mitgegeben, true);
  assert.equal(mitSchiene.schiene.material_hersteller_charge, 'Orfit Classic, Ch. 2026-99');

  const formHtml = ergoFormularHtml(s);
  assert.match(formHtml, /Temporäre Schiene/i);
  assert.doesNotMatch(formHtml, /MDR-konform/i);
  assert.doesNotMatch(formHtml, /Konformitätserklärung erzeugen/i);

  const lesenHtml = ergoLesenHtml(mitSchiene);
  assert.match(lesenHtml, /Orfit Classic, Ch\. 2026-99/);
  assert.doesNotMatch(lesenHtml, /MDR-konform/i);

  const druckHtml = ergoDruckHtml({ eintrag: { created_at: '2026-10-10', daten: mitSchiene }, patient: { name: 'Muster, Erika' } });
  assert.match(druckHtml, /Orfit Classic, Ch\. 2026-99/);
  assert.doesNotMatch(druckHtml, /MDR-konform/i);
});

test('Freigabe: Schiene ohne Abgabedatum hält an', () => {
  const rx = (abgegeben_am) => ({ therapie_bereich: 'ergo', schienen: [{ betrag_cent: 18000, abgegeben_am }] });
  assert.equal(schienenAbrechnungHinweis(rx('2026-11-02')).gesperrt, false);
  assert.match(schienenAbrechnungHinweis(rx('')).grund, /Abgabedatum/);
});

test('Speichern im Terminfenster: veralteter Stand oder fehlendes Recht gilt nicht als gespeichert', async () => {
  /** @type {any[]} */ const filter = [];
  const db = (/** @type {any[]} */ zeilen) => { /** @type {any} */ const k = { from: () => k, update: () => k, eq: (/** @type {string} */ s, /** @type {any} */ w) => { filter.push([s, w]); return k; }, select: async () => ({ data: zeilen, error: null }) }; return k; };
  const rx = { id: 'r1', updated_at: 'alt', therapie_bereich: 'ergo', heilmittel_position: 'X4102' };
  const liste = [{ art: 'lagerung', koerperteil: 'Hand', seite: 'rechts', material: 'Thermoplast', minuten: 30, betrag_cent: 18000, abgegeben_am: '2026-10-05', vorgang: 'neu' }];
  const nein = await speichereSchienen(db([]), rx, liste);
  assert.equal(nein.ok, false);
  assert.match(String(nein.fehler), /neu laden/);
  assert.deepEqual(filter, [['id', 'r1'], ['updated_at', 'alt']]);
  assert.equal((await speichereSchienen(db([{ id: 'r1', updated_at: 'neu' }]), rx, liste)).updated_at, 'neu');
});
