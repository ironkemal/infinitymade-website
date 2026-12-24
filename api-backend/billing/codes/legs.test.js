// Tests für den Leistungserbringergruppenschlüssel (LEGS).
//   node api-backend/billing/codes/legs.test.js
//
// Die erwarteten Werte stehen NICHT hier zur Diskussion — sie sind aus den
// §125-Verträgen abgeschrieben. Fundstellen im Kopf von legs.js.

import {
  legsFuer, LE_STATUS, GUELTIGE_LEGS, istGueltigerLegs,
  abrechnungscodeAusLegs, tarifkennzeichenAusLegs,
} from './legs.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
/** @param {string} name @param {() => void} fn */
function test(name, fn) {
  try { fn(); console.log('  ok   ' + name); pass++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + (e instanceof Error ? e.message : String(e))); fail++; }
}

console.log('legs');

// ── Regelfall je Fachbereich (ZL ohne weitere Angabe) ──────────────────────

test('Podologie ZL → 7100501', () =>
  assert.equal(legsFuer('podologie'), '7100501'));

test('Physio ZL → 2200501 (Physiotherapeut, nicht Masseur)', () =>
  assert.equal(legsFuer('physiotherapy'), '2200501'));

test('Ergo ZL → 2600501', () =>
  assert.equal(legsFuer('ergotherapie'), '2600501'));

test('Ergo Blankoverordnung → 2600502 (§ 125a), nur bei Zulassung nach § 124 Abs. 1', () => {
  assert.equal(legsFuer('ergotherapie', { blanko: true }), '2600502');
  assert.equal(legsFuer('ergotherapie', { blanko: false }), '2600501');
  assert.equal(istGueltigerLegs('2600502'), true);
  for (const status of [LE_STATUS.KH, LE_STATUS.KUR]) {
    assert.throws(() => legsFuer('ergotherapie', { blanko: true, status }), /Blankoverordnung/, status);
  }
  for (const bereich of ['physiotherapy', 'logopaedie', 'podologie']) {
    assert.throws(() => legsFuer(bereich, { blanko: true }), /Blankoverordnung/, bereich);
  }
});

test('Ergo kennt keine sonstige Einrichtung: 2900531 steht nicht im geltenden Vertrag', () => {
  assert.equal(istGueltigerLegs('2900531'), false);
  assert.throws(() => legsFuer('ergotherapie', { status: LE_STATUS.SON }), /vertraglich nicht vorgesehen/);
  assert.equal(legsFuer('physiotherapy', { status: LE_STATUS.SON }), '2900511', 'Physio unverändert');
});

test('Logopädie ZL → 2300501', () =>
  assert.equal(legsFuer('logopaedie'), '2300501'));

// ── Qualifikationsvarianten ────────────────────────────────────────────────

test('Podologie med. Fußpfleger → 7200501', () =>
  assert.equal(legsFuer('podologie', { qualifikation: 'med_fusspfleger' }), '7200501'));

test('Physio Masseur → 2100501', () =>
  assert.equal(legsFuer('physiotherapy', { qualifikation: 'masseur' }), '2100501'));

// Quelle: wissensbank/gemeinsam/302-tp5/Anlage_3_TP5_V21_20250919.txt Z. 464-468 (gleich in
// V22_20260923 Z. 435-439) und Anlage 2 SSSST Abschnitt 4:
//   23 = Logopäde, Atem-, Sprech- und Stimmlehrer, staatl. anerkannter Sprachtherapeut
//   24 = Sprachheilpädagoge, Dipl. Pädagoge
//   25 = Sonstiger Sprachtherapeut
test('Logopäde (auch Atem-, Sprech- und Stimmlehrer) → 2300501', () =>
  assert.equal(legsFuer('logopaedie', { qualifikation: 'logopaede' }), '2300501'));

test('Sprachheilpädagoge → 2400501', () =>
  assert.equal(legsFuer('logopaedie', { qualifikation: 'sprachheilpaedagoge' }), '2400501'));

test('Sonstiger Sprachtherapeut → 2500501', () =>
  assert.equal(legsFuer('logopaedie', { qualifikation: 'sonstiger_sprachtherapeut' }), '2500501'));

test('frühere, falsch belegte Logo-Schlüssel sind keine stillen Aliase', () => {
  for (const alt of ['logopaedie', 'sprachtherapie', 'atem_stimme']) {
    assert.throws(() => legsFuer('logopaedie', { qualifikation: alt }), /Unbekannte Qualifikation/, alt);
  }
});

// ── § 124 Abs. 5 — Sondertarif je Fachbereich verschieden ──────────────────

test('Physio KH → 2700511', () =>
  assert.equal(legsFuer('physiotherapy', { status: LE_STATUS.KH }), '2700511'));

test('Ergo KH → 2700531 (anderer Sondertarif als Physio)', () =>
  assert.equal(legsFuer('ergotherapie', { status: LE_STATUS.KH }), '2700531'));

// Anlage 2 SSSST i. d. F. vom 12.02.2026, Abschnitt 4 (Krankenhaus, Kurbetrieb).
test('Logopädie KH → 2700521, Kur → 2800521', () => {
  assert.equal(legsFuer('logopaedie', { status: LE_STATUS.KH }), '2700521');
  assert.equal(legsFuer('logopaedie', { status: LE_STATUS.KUR }), '2800521');
});

test('Podologie KH → 2700541 (wieder anderer)', () =>
  assert.equal(legsFuer('podologie', { status: LE_STATUS.KH }), '2700541'));

test('Podologie Kur → 2800541', () =>
  assert.equal(legsFuer('podologie', { status: LE_STATUS.KUR }), '2800541'));

// ── Vertraglich nicht vorgesehene Kombinationen müssen scheitern ───────────

test('Logopädie kennt kein SON — wirft', () =>
  assert.throws(() => legsFuer('logopaedie', { status: LE_STATUS.SON }),
    /vertraglich nicht vorgesehen/));

test('Podologie kennt kein SON — wirft', () =>
  assert.throws(() => legsFuer('podologie', { status: LE_STATUS.SON }),
    /vertraglich nicht vorgesehen/));

test('unbekannter Fachbereich wirft', () =>
  assert.throws(() => legsFuer('kosmetik'), /Unbekannter Fachbereich/));

test('unbekannte Qualifikation wirft', () =>
  assert.throws(() => legsFuer('podologie', { qualifikation: 'fusspflege_kosmetisch' }),
    /Unbekannte Qualifikation/));

// ── Struktur: alles ist bundeseinheitlich ('00' an Stelle 3–4) ────────────

test('jeder LEGS ist 7-stellig numerisch', () => {
  for (const l of GUELTIGE_LEGS) assert.match(l, /^\d{7}$/, `${l} ist nicht 7-stellig`);
});

test('Tarifbereich ist überall 00 (bundeseinheitlich)', () => {
  for (const l of GUELTIGE_LEGS) {
    assert.equal(l.slice(2, 4), '00', `${l} hat Tarifbereich ${l.slice(2, 4)} statt 00`);
  }
});

test('Sondertarif ist immer 501/511/521/531/541, 502 nur bei Ergo-Blanko', () => {
  for (const l of GUELTIGE_LEGS) {
    assert.ok(['501', '511', '521', '531', '541'].includes(l.slice(4)) || l === '2600502',
      `${l} hat unerwarteten Sondertarif ${l.slice(4)}`);
  }
});

// ── Zerlegung ──────────────────────────────────────────────────────────────

test('Abrechnungscode aus LEGS', () =>
  assert.equal(abrechnungscodeAusLegs('7100501'), '71'));

test('Tarifkennzeichen aus LEGS', () =>
  assert.equal(tarifkennzeichenAusLegs('7100501'), '00501'));

// ── Die Regression, die diese Datei ausgelöst hat ─────────────────────────

test('REGRESSION: 7108000 (aus PLZ abgeleitet) ist KEIN gültiger LEGS', () =>
  assert.equal(istGueltigerLegs('7108000'), false));

test('REGRESSION: 2208000 (Physio aus PLZ) ist KEIN gültiger LEGS', () =>
  assert.equal(istGueltigerLegs('2208000'), false));

test('kein gültiger LEGS endet auf 000', () => {
  for (const l of GUELTIGE_LEGS) assert.notEqual(l.slice(4), '000');
});

test('7100501 ist gültig', () =>
  assert.equal(istGueltigerLegs('7100501'), true));

// ── Vollständigkeit ───────────────────────────────────────────────────────

test('18 vertragliche LEGS insgesamt', () => {
  // Physio 2 ZL + 3 (511) · Ergo 1 + Blanko 1 (502) + 2 (531) · Logo 3 + 2 (521) · Podo 2 + 2 (541)
  // 2700511/2800511/2900511, 2700531/2800531, 2700521/2800521, 2700541/2800541
  assert.equal(GUELTIGE_LEGS.length, 18);
});

// ── Bauart: bewacht den PRODUKTIONSPFAD, nicht nur die Tabelle ────────────
//
// Die Tests oben prüfen legs.js gegen die Verträge. Sie bleiben aber auch
// dann grün, wenn abrechnung.routes.js den LEGS wieder aus der PLZ ableitet —
// genau das war der Fehler. Der Smoke-Test hilft hier nicht: er übergibt
// `tarif` als hartkodiertes Fixture und rührt den Produktionspfad nicht an.
// Deshalb hier ein Quelltext-Test auf die eine Eigenschaft, deren Verlust
// wieder ungültige Dateien erzeugen würde. (29.08.2026)

const routesQuelle = readFileSync(
  new URL('../api/abrechnung.routes.js', import.meta.url), 'utf8');

test('BAUART: routes leitet das Tarifkennzeichen aus dem LEGS ab', () => {
  const treffer = routesQuelle.match(/tarifkennzeichen:\s*([^\n,]+)/g) || [];
  assert.ok(treffer.length >= 2, `Erwartet mindestens 2 tarif-Bloecke, gefunden ${treffer.length}`);
  for (const t of treffer) {
    assert.match(t, /tarifkennzeichenAusLegs\(/,
      `"${t.trim()}" — Tarifkennzeichen muss aus legsFuer()/tarifkennzeichenAusLegs() kommen, ` +
      'nicht aus einer zweiten Quelle. Beide Haelften des LEGS aus einem Stueck.');
  }
});

test('BAUART: routes leitet nichts mehr aus dem Bundesland ins Tarifkennzeichen', () => {
  assert.equal(/buildTarifkennzeichen/.test(routesQuelle), false,
    'buildTarifkennzeichen ist entfernt — sie erzeugte den ungueltigen LEGS "7108000".');
});

test('BAUART: keine Preisabfrage mehr über Bundesland/heilmittel_tarif (O-96)', () => {
  // Bis 13.09.2026 speiste das Bundesland eine heilmittel_tarif-Preisabfrage
  // (getBundeslandFromPlz → bundeslandDerPraxis, Karte 178, 04.09.2026). Die
  // Prämisse "Verguetungen sind regional" stimmte für Physio nicht (Anlage 2
  // §125 Physio kennt keine Bundesland-Dimension, gkv-302-Review) — Override
  // entfernt (resolver.js Kopf, onprem/REGISTER.md O-96). Dieser Test bewacht
  // jetzt das Gegenteil: kein Aufruf, keine Abfrage, dürfen nicht zurückkommen.
  const zeilen = routesQuelle.split('\n');
  const rufe = zeilen.filter(z => z.includes('bundeslandDerPraxis(') && !z.trim().startsWith('//'));
  assert.equal(rufe.length, 0, 'bundeslandDerPraxis() darf nicht mehr aufgerufen werden — kein Preis-Override mehr.');
  assert.equal(/from\(['"]heilmittel_tarif['"]\)/.test(routesQuelle), false,
    'heilmittel_tarif darf hier nicht mehr abgefragt werden — der Katalog ist die einzige Preisquelle.');
});

test('BAUART: buildTarifkennzeichen ist nirgends mehr exportiert', () => {
  const anlage3 = readFileSync(new URL('./anlage3_v22.js', import.meta.url), 'utf8');
  assert.equal(/export function buildTarifkennzeichen/.test(anlage3), false,
    'Als Export ist sie eine geladene Waffe: der Naechste findet sie und der Fehler ist zurueck.');
  assert.equal(/BUNDESLAND_TO_TARIFBEREICH\s*=/.test(anlage3), false,
    'Die Tabelle war die einzige Quelle von buildTarifkennzeichen und faellt mit ihr.');
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
