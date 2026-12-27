// SK1: Texte und Daten der Korrekturseite (Abnahmefälle 20–22, review/SK1/abnahmefaelle.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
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

test('Fall 22: Abgrenzung zur Nachforderung, Urbeleg; Fristen nur dort, wo belegt', () => {
  const text = korrekturHinweiseHtml([{ therapie_bereich: 'physio' }]);
  assert.match(text, /Hat die Kasse gekürzt\?/);
  assert.match(text, /Nachforderungen erstellt Praxura noch nicht/);
  assert.match(text, /Urbeleg beilegen/);
  assert.match(text, /3 Monate.*9 Monate/s);
  assert.doesNotMatch(korrekturHinweiseHtml([{ therapie_bereich: 'podo' }]), /Monate/);
});
