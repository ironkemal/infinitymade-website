// B3 Frontend-Tests: pruefeNachschwaerzung, formatiereVorschauTextHtml, Diktat-Ausnahme & KI-Einstellungen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pruefeNachschwaerzung, formatiereVorschauTextHtml } from './ki-vorschau-dialog.js';
import { DIKTAT_LEGAL_NOTICE } from './diktat.js';
import { MAIL_KI_ENTWURF_HINWEIS } from './mail-ki.js';
import { TASK_LABELS } from './ki-nutzung.js';

test('B3 ki-vorschau-dialog: Nachschwärzungs-Regeln (3..200 Zeichen, max 30, keine Delimiter/Steuerzeichen)', () => {
  assert.equal(pruefeNachschwaerzung('ab', []).ok, false);
  assert.equal(pruefeNachschwaerzung('a'.repeat(201), []).ok, false);
  assert.equal(pruefeNachschwaerzung('abc⟦def⟧', []).ok, false);
  assert.equal(pruefeNachschwaerzung('abc<<def>>', []).ok, false);
  assert.equal(pruefeNachschwaerzung('abc\ndef', []).ok, false);
  assert.equal(pruefeNachschwaerzung('Müller', ['Müller']).ok, false);

  const dreissig = Array.from({ length: 30 }, (_, i) => `Begriff${i}`);
  assert.equal(pruefeNachschwaerzung('NeuBegriff', dreissig).ok, false);

  const ok = pruefeNachschwaerzung('  Praxis Beispiel  ', []);
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.wert, 'Praxis Beispiel');
});

test('B3 ki-vorschau-dialog: formatiereVorschauTextHtml escaped HTML/XSS und markiert Platzhalter', () => {
  const tok = `⟦NAME_${'a'.repeat(32)}_1⟧`;
  const html = formatiereVorschauTextHtml(`<script>alert(1)</script> Hallo ${tok}`);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes(`<mark class="ki-vorschau-token"`));
  assert.ok(html.includes(tok));
});

test('B3 Diktat-Ausnahme & Labels: ehrliche Rechtstexte ohne Dokumentations-Irreführung', () => {
  assert.ok(!DIKTAT_LEGAL_NOTICE.toLowerCase().includes('dokumentation'), 'Diktat-Text darf nicht von Dokumentation sprechen (legal-de)');
  assert.ok(DIKTAT_LEGAL_NOTICE.includes('Ausnahme ohne vorherige Text-Vorschau'));
  assert.ok(DIKTAT_LEGAL_NOTICE.includes('Schweden'));
  assert.ok(DIKTAT_LEGAL_NOTICE.includes('keine Patientennamen'));
  assert.equal(MAIL_KI_ENTWURF_HINWEIS, 'KI-Entwurf — bitte vor dem Versand prüfen.');
  assert.equal(TASK_LABELS['mail-assist'], 'E-Mail-Assistent');
});
