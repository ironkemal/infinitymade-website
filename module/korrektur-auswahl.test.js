// SK1: Texte und Daten der Korrekturseite (Abnahmefälle 20–22, review/SK1/abnahmefaelle.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HEILBARKEIT, korrekturHinweiseHtml } from './korrektur-auswahl.js';

test('Fall 20: Logopädie trennt heilbar von „nur vor der Einreichung"', () => {
  assert.ok(HEILBARKEIT.stimme.nachher.includes('Frequenz'));
  assert.ok(HEILBARKEIT.stimme.nachher.some(t => t.startsWith('Doppelbehandlung')));
  assert.ok(HEILBARKEIT.stimme.vorher.includes('Arztstempel und -unterschrift'));
  assert.ok(HEILBARKEIT.stimme.vorher.includes('Unterschrift der versicherten Person'));
  assert.match(korrekturHinweiseHtml([{ therapie_bereich: 'stimme' }]), /abKorBeanstandung/);
});

test('Fall 21: für Physio, Ergo und Podologie steht keine Heilbarkeits-Aussage da', () => {
  for (const therapie_bereich of ['physio', 'ergo', 'podo']) {
    assert.doesNotMatch(korrekturHinweiseHtml([{ therapie_bereich }]), /heilbar|abKorBeanstandung/i, therapie_bereich);
  }
});

test('Fall 22: Abgrenzung zur Nachforderung, Urbeleg in allen Bereichen', () => {
  for (const therapie_bereich of ['physio', 'ergo', 'podo', 'stimme']) {
    const text = korrekturHinweiseHtml([{ therapie_bereich }]);
    assert.match(text, /Hat die Kasse gekürzt\?/);
    assert.match(text, /Dafür gibt es darunter „Vergessene Leistung nachfordern“ \(VKZ 02\)/);
    assert.match(text, /Urbeleg beilegen:<\/strong> Zur Korrektur gehört ein Beleg: die berichtigte Verordnung \(Original oder Kopie\), ein Fax der Arztpraxis oder die nachgeholte Unterschrift\./);
    assert.match(text, /Widerspruch: 9 Monate ab Bekanntgabe, in Textform\. Rechnen Sie ab dem Schreiben der Kasse\./);
    assert.doesNotMatch(text, /ist sicher/);
  }
});

test('N4: drei Monate nur bei Logopädie, Physio und Podologie; Ergo verweist auf das Schreiben', () => {
  for (const therapie_bereich of ['physio', 'podo', 'stimme', 'logo']) {
    const text = korrekturHinweiseHtml([{ therapie_bereich }]);
    assert.match(text, /Berichtigung der Verordnung: 3 Monate, nur einmal\./, therapie_bereich);
    assert.doesNotMatch(text, /Frist im Schreiben/, therapie_bereich);
  }
  const ergo = korrekturHinweiseHtml([{ therapie_bereich: 'ergo' }]);
  assert.match(ergo, /Frist im Schreiben der Kasse beachten\./);
  assert.doesNotMatch(ergo, /3 Monate/);
  const gemischt = korrekturHinweiseHtml([{ therapie_bereich: 'physio' }, { therapie_bereich: 'ergo' }]);
  assert.match(gemischt, /3 Monate, nur einmal\. Ergotherapie: Frist im Schreiben der Kasse beachten\./);
});

test('N4: vor der Einreichung Heilbares bleibt dem Widerspruch', () => {
  assert.match(readFileSync(new URL('./korrektur-auswahl.js', import.meta.url), 'utf8'),
    /Eine Berichtigung hilft hier nicht\. War die Kürzung falsch, bleibt der Widerspruch\./);
});

test('G5: „Erneut versuchen“ ist 44 px hoch; während einer Rückfrage kein roter Fehlertext', () => {
  const css = readFileSync(new URL('../dashboard.css', import.meta.url), 'utf8');
  assert.match(css, /\[data-termine-neu\][^{]*\{[^}]*min-height:\s*44px/);
  const quelle = readFileSync(new URL('./abrechnung-detail.js', import.meta.url), 'utf8');
  for (const merkmal of ['betragBestaetigt: true }); },', 'restBestaetigt: true }); },']) {
    const ab = quelle.indexOf(merkmal, quelle.indexOf('async function _erstelleKorrektur'));
    assert.match(quelle.slice(ab, ab + 220), /\}\);\s*return ruhe\(\);/, merkmal);
  }
});
