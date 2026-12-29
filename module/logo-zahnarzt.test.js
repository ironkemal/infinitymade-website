// S6-vorab: Diagnosetext und zahnärztliche Diagnosegruppen in der Verordnungsmaske (nur Logopädie).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pruefeVerordnung } from './verordnung-pruefung.js';
import { regelnFuerBereich } from './verordnung-regeln.js';
import { diagnosetextZaehler, zahnarztSperrgrund } from './logo-zeilen-regeln.js';
import { LOGO_GKV_KATALOG } from './ergo-logo-gkv-katalog.js';

const HEUTE = { heute: '2026-08-10' };
const SATZ = regelnFuerBereich('logopaedie', [{ code: 'SP1', label: 'SP1', hoechstmenge: 10 }]);
const vo = (/** @type {Record<string, any>} */ extra) => ({ bereich: 'stimme', diagnosegruppe: 'SP1', icd: 'F80.1', diagnosetext: '', leitsymptomatik: 'a', heilmittel: 'Einzel 45 Min',
  heilmittelPosition: 'X3103', anzahl: 10, frequenz: '1x wöchentlich', ausstellungsdatum: '2026-08-03', versichertennummer: 'A123456780', kasseIk: '108310400',
  arztLanr: '999999900', arztBsnr: '180000700', rezeptart: 'kassen', ...extra });
const pruefe = (/** @type {Record<string, any>} */ extra) => pruefeVerordnung(vo(extra), SATZ, HEUTE).befunde;
const hat = (/** @type {any[]} */ b, /** @type {string} */ code) => b.find((x) => x.code === code);

test('Zähler: nur ohne ICD, zählt Zeichen, ab 71 mit Meldung', () => {
  assert.equal(diagnosetextZaehler(['F80.1', ''], 'x'.repeat(90)), null);
  assert.equal(diagnosetextZaehler(['', 'R47.0'], 'x'), null);
  assert.equal(diagnosetextZaehler(['', ' '], '  '), null);
  assert.deepEqual(diagnosetextZaehler(['', ''], 'Störung'), { text: '7 von 70 Zeichen', zuLang: false });
  assert.deepEqual(diagnosetextZaehler([], 'x'.repeat(70)), { text: '70 von 70 Zeichen', zuLang: false });
  assert.deepEqual(diagnosetextZaehler([], ` ${'x'.repeat(71)} `), { zuLang: true,
    text: 'Der Diagnosetext hat 71 Zeichen, in die Kassendatei passen 70. Bitte sinngleich kürzen. Die Verordnung selbst nicht ändern.' });
});

test('Prüfung der Maske: zu langer Text nur Logopädie, nur Kasse, nur ohne ICD', () => {
  const lang = { icd: '', diagnosetext: 'x'.repeat(71) };
  assert.equal(hat(pruefe(lang), 'DIAGNOSETEXT_ZU_LANG')?.schwere, 'warnung');
  assert.equal(hat(pruefe({ ...lang, icd: 'F80.1' }), 'DIAGNOSETEXT_ZU_LANG'), undefined);
  assert.equal(hat(pruefe({ ...lang, rezeptart: 'privat' }), 'DIAGNOSETEXT_ZU_LANG'), undefined);
  for (const bereich of ['physiotherapy', 'ergotherapie', 'podologie']) {
    assert.equal(hat(pruefeVerordnung(vo({ ...lang, bereich }), regelnFuerBereich(bereich, []), HEUTE).befunde, 'DIAGNOSETEXT_ZU_LANG'), undefined, bereich);
  }
});

test('Ohne ICD, mit Text: in der Logopädie kein Hinweis auf fehlenden ICD, in der Physiotherapie weiter', () => {
  assert.equal(hat(pruefe({ icd: '', diagnosetext: 'Late Talker' }), 'ICD_FEHLT'), undefined);
  assert.ok(hat(pruefe({ icd: '' }), 'ICD_FEHLT'));
  assert.ok(hat(pruefeVerordnung(vo({ bereich: 'physiotherapy', icd: '', diagnosetext: 'Text' }), regelnFuerBereich('physiotherapy', []), HEUTE).befunde, 'ICD_FEHLT'));
});

test('SPZ, SCZ, OFZ sind in der Logopädie bekannt, die Kassendatei bleibt gesperrt', () => {
  for (const diagnosegruppe of ['SPZ', 'SCZ', 'OFZ']) {
    const b = pruefe({ diagnosegruppe, leitsymptomatik: '' });
    assert.equal(hat(b, 'DG_UNBEKANNT'), undefined);
    assert.equal(hat(b, 'LS_FEHLT'), undefined, 'der Zahnarzt kreuzt keine Buchstaben an');
    assert.equal(hat(b, 'ZAHNARZT_NICHT_ABRECHENBAR')?.schwere, 'blocker');
    assert.equal(hat(pruefe({ diagnosegruppe, rezeptart: 'privat' }), 'ZAHNARZT_NICHT_ABRECHENBAR'), undefined);
    assert.match(hat(pruefe({ diagnosegruppe, anzahl: 11 }), 'UEBER_HOECHSTMENGE')?.text || '', /10/);
    // Ärztliche Diagnoseliste gilt nicht für den Zahnarzt.
    assert.equal(hat(pruefe({ diagnosegruppe, icd: 'I69.3', anzahl: 11 }), 'DG_MISMATCH_LHB'), undefined);
    assert.ok(hat(pruefeVerordnung(vo({ bereich: 'ergotherapie', diagnosegruppe }), regelnFuerBereich('ergotherapie', [{ code: 'EN2' }]), HEUTE).befunde, 'DG_UNBEKANNT'));
  }
  assert.ok(hat(pruefe({ diagnosegruppe: 'EX' }), 'DG_UNBEKANNT'));
});

test('Auswahl: bei SPZ, SCZ, OFZ jede Gruppenposition gesperrt, Einzel frei; bei ärztlichen Gruppen nichts', () => {
  const gruppen = LOGO_GKV_KATALOG.filter((e) => /gruppe/i.test(e.title));
  assert.ok(gruppen.length >= 2);
  for (const dg of ['SPZ', 'scz', ' OFZ ']) {
    for (const e of LOGO_GKV_KATALOG) {
      const grund = zahnarztSperrgrund(dg, { code: e.code, bezeichnung: e.title });
      if (gruppen.includes(e)) assert.match(grund, /^Nicht wählbar: Bei (SPZ|SCZ|OFZ) ist nur Einzeltherapie möglich\.$/, e.code);
      else assert.equal(grund, '', `${e.code} ${e.title}`);
    }
    assert.ok(zahnarztSperrgrund(dg, { code: '33220', bezeichnung: '' }), 'Nummer ohne Text');
  }
  for (const dg of ['SP1', 'SF', '']) assert.equal(zahnarztSperrgrund(dg, { code: 'X3220', bezeichnung: 'Gruppe' }), '');
});

test('Schon gespeicherte Gruppenposition bei SPZ wird gemeldet', () => {
  assert.equal(hat(pruefe({ diagnosegruppe: 'SPZ', heilmittel: 'Gruppe', heilmittelPosition: 'X3220' }), 'HM_GRUPPE_NICHT_MOEGLICH')?.schwere, 'warnung');
});

test('Maske: erste Zeile und Folgezeilen sperren, Speichern verlangt bei Logo mit Text keinen ICD', () => {
  const dash = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  const zeilen = readFileSync(new URL('./heilmittel-zeilen-ui.js', import.meta.url), 'utf8');
  assert.match(dash, /attachHeilmittelSearch\(el, supabase, \{[\s\S]{0,300}sperrgrund: heilmittelSperrgrund/);
  assert.match(zeilen, /attachHeilmittelSearch\(hmInput, _supabase, \{[\s\S]{0,300}sperrgrund: heilmittelSperrgrund/);
  assert.match(dash, /if \(!icd10 && maskeIstKasse\(\) && !diagnosetextStattIcd\(\)\) missing\.push\('ICD-10-Code'\)/);
});
