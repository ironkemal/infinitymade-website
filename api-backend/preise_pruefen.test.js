// Standalone smoke test for preise_pruefen.
//   node api-backend/preise_pruefen.test.js
//
// Nur die reine Parse-/Vergleichslogik wird getestet (kein Netzwerk, kein ZIP) —
// die Fixture-XML unten ist ein Ausschnitt aus einer echten GKV-Antwort, keine
// erfundene Struktur.

import { existsSync, readFileSync } from 'node:fs';
import { parseXml, vergleiche } from './preise_pruefen.mjs';
import assert from 'node:assert/strict';

let pass = 0, fail = 0;
/**
 * @param {string} name
 * @param {() => void} fn
 */
function test(name, fn) {
  try { fn(); console.log('  ok   ' + name); pass++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + (e instanceof Error ? e.message : String(e))); fail++; }
}

console.log('preise_pruefen');

// Reale HPNR/Preise aus dem heutigen podologie_positions.js (Fenster 2026) und
// physio_positions.js (Fenster 2026-01-01), plus ein paar Prüf-Fälle:
//   X8010 → passt exakt
//   X0501 → passt exakt
//   X8030 → Preis stimmt nicht (Abweichung provozieren)
//   X8999 → Code existiert bei uns nicht (unbekannt)
const FIXTURE_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<HMPRoot HMP_Version="3.0" Schema_Version="3.2">
	<HMP>
		<HMP4>X8010</HMP4>
		<Heilmittelbereich>Podologie</Heilmittelbereich>
		<Bezeichnung>Podologische Behandlung (klein)</Bezeichnung>
		<Gueltig_ab>2026-07-01</Gueltig_ab>
		<Hoechstpreis>36.1</Hoechstpreis>
	</HMP>
	<HMP>
		<HMP4>X8030</HMP4>
		<Heilmittelbereich>Podologie</Heilmittelbereich>
		<Bezeichnung>Podologische Befundung</Bezeichnung>
		<Gueltig_ab>2026-07-01</Gueltig_ab>
		<Hoechstpreis>999.99</Hoechstpreis>
	</HMP>
	<HMP>
		<HMP4>X8999</HMP4>
		<Heilmittelbereich>Podologie</Heilmittelbereich>
		<Bezeichnung>Erfundene Testposition, existiert nicht bei uns</Bezeichnung>
		<Gueltig_ab>2026-07-01</Gueltig_ab>
		<Hoechstpreis>12.34</Hoechstpreis>
	</HMP>
	<HMP>
		<HMP4>X0501</HMP4>
		<Heilmittelbereich>Physiotherapie</Heilmittelbereich>
		<Bezeichnung>Allgemeine Krankengymnastik (KG)</Bezeichnung>
		<Gueltig_ab>2026-01-01</Gueltig_ab>
		<Hoechstpreis>29.63</Hoechstpreis>
	</HMP>
	<HMP>
		<HMP4>X8010</HMP4>
		<Heilmittelbereich>Podologie</Heilmittelbereich>
		<Bezeichnung>Zukünftige Preisrunde, testweise</Bezeichnung>
		<Gueltig_ab>2099-01-01</Gueltig_ab>
		<Hoechstpreis>50</Hoechstpreis>
	</HMP>
</HMPRoot>`;

test('parseXml extrahiert alle HMP-Blöcke', () => {
  const zeilen = parseXml(FIXTURE_XML);
  assert.equal(zeilen.length, 5);
  assert.equal(zeilen[0].hmp4, 'X8010');
  assert.equal(zeilen[0].bereich, 'Podologie');
  assert.equal(zeilen[0].preis, 36.1);
  assert.equal(zeilen[0].gueltig_ab, '2026-07-01');
});

test('vergleiche: exakter Treffer (Podologie X8010→78010, Physio X0501)', () => {
  const erg = vergleiche(parseXml(FIXTURE_XML));
  // beide echten Codes matchen ihr jeweiliges Fenster exakt
  assert.ok(erg.ok >= 2, `erwartet mind. 2 Treffer, war ${erg.ok}`);
});

test('vergleiche: Preisabweichung wird erkannt (X8030 mit falschem Preis)', () => {
  const erg = vergleiche(parseXml(FIXTURE_XML));
  const treffer = erg.abweichend.find(a => a.code === '78030');
  assert.ok(treffer, '78030 sollte als abweichend gemeldet werden');
  assert.equal(treffer.xmlPreis, 999.99);
});

test('vergleiche: unbekannter Code landet in fehlt, nicht in abweichend', () => {
  const erg = vergleiche(parseXml(FIXTURE_XML));
  const treffer = erg.fehlt.find(f => f.code === '78999');
  assert.ok(treffer, '78999 (aus X8999) sollte als unbekannt gemeldet werden');
});

test('vergleiche: neuere Preisrunde als unser Fenster wird als neuePreisrunde gemeldet, nicht als abweichend', () => {
  const erg = vergleiche(parseXml(FIXTURE_XML));
  const treffer = erg.neuePreisrunde.find(n => n.code === '78010' && n.xmlGueltigAb === '2099-01-01');
  assert.ok(treffer, 'ein XML-Fenster nach unserem letzten Fenster sollte als neuePreisrunde auftauchen');
  assert.equal(erg.abweichend.some(a => a.code === '78010'), false, '78010 darf wegen der 2099er Zeile nicht als abweichend zählen');
});

test('vergleiche: bekannte Codes ohne passende XML-Zeile bleiben unauffällig (keine Exception)', () => {
  // Podologie-Fenster 2025 (gueltig_ab 2025-07-01) taucht in der Fixture gar nicht auf —
  // darf weder crashen noch als Fehler gezählt werden.
  assert.doesNotThrow(() => vergleiche(parseXml(FIXTURE_XML)));
});

test('vergleiche: Logopädie (Stimm-, Sprech-Sprach- und Schlucktherapie) X3102→33102 passt exakt', () => {
  const logoXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<HMPRoot HMP_Version="3.0" Schema_Version="3.2">
	<HMP>
		<HMP4>X3102</HMP4>
		<Heilmittelbereich>Stimm-, Sprech-Sprach- und Schlucktherapie</Heilmittelbereich>
		<Bezeichnung>Einzel-Therapie 30 Minuten</Bezeichnung>
		<Gueltig_ab>2026-07-01</Gueltig_ab>
		<Hoechstpreis>57.06</Hoechstpreis>
	</HMP>
</HMPRoot>`;
  const erg = vergleiche(parseXml(logoXml));
  assert.equal(erg.ok, 1);
  assert.equal(erg.abweichend.length, 0);
  assert.equal(erg.fehlt.length, 0);
});

/** @param {Array<[string, number]>} zeilen HMP4-Code und Höchstpreis */
const ergoXml = (zeilen) => '<HMPRoot>' + zeilen.map(([code, preis]) => `<HMP><HMP4>${code}</HMP4>`
  + '<Heilmittelbereich>Ergotherapie</Heilmittelbereich><Bezeichnung>Test</Bezeichnung>'
  + `<Gueltig_ab>2026-07-01</Gueltig_ab><Hoechstpreis>${preis}</Hoechstpreis></HMP>`).join('') + '</HMPRoot>';

test('vergleiche: Ergotherapie kennt beide Verträge, § 125 (X4102) und § 125a (54142)', () => {
  const erg = vergleiche(parseXml(ergoXml([['X4102', 59.27], ['54142', 19.76]])));
  assert.deepEqual([erg.ok, erg.abweichend.length, erg.fehlt.length], [2, 0, 0]);
});

test('vergleiche: falscher § 125a-Preis wird als Abweichung gemeldet', () => {
  const erg = vergleiche(parseXml(ergoXml([['X4102', 59.27], ['54142', 60.00]])));
  assert.deepEqual([erg.ok, erg.fehlt.length], [1, 0]);
  assert.deepEqual(erg.abweichend.map((a) => [a.code, a.preis, a.xmlPreis]), [['54142', 19.76, 60]]);
});

test('vergleiche: Position ohne Festpreis passt nur, solange auch die GKV keinen Preis nennt', () => {
  assert.deepEqual([54445, 54446].map((c) => vergleiche(parseXml(ergoXml([[String(c), 0]]))).ok), [1, 1]);
  const erg = vergleiche(parseXml(ergoXml([['54445', 12.5], ['X4405', 3]])));
  assert.deepEqual(erg.abweichend.map((a) => [a.code, a.preis, a.xmlPreis]), [['54445', null, 12.5], ['54405', null, 3]]);
});

// Die amtliche Datei liegt nur lokal (gitignored). Die festen Sollwerte stehen in ergo-logo-sollwerte.test.js.
const datei = new URL('../wissensbank/gemeinsam/preisstammdatei/HMP_Stand_2026-07-01_korrigiert_2026-06-29.xml', import.meta.url);
if (!existsSync(datei)) console.log('  übersprungen: amtliche Preisstammdatei liegt hier nicht');
else test('vergleiche: amtliche Preisstammdatei Stand 01.07.2026, alle Ergo-Positionen beider Verträge passen', () => {
  const zeilen = parseXml(readFileSync(datei, 'utf8')).filter((z) => z.bereich === 'Ergotherapie');
  const erg = vergleiche(zeilen);
  assert.deepEqual([zeilen.length, erg.ok, erg.abweichend, erg.fehlt, erg.neuePreisrunde], [73, 73, [], [], []]);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
