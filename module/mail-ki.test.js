// B3 Frontend-Tests: pruefeNachschwaerzung, formatiereVorschauTextHtml, Diktat-Ausnahme & KI-Einstellungen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pruefeNachschwaerzung, formatiereVorschauTextHtml, formatiereVorschauTextLesbar, leseVorschauFelder, leseTerminFelder } from './ki-vorschau-dialog.js';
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

test('ki-vorschau-dialog: leseVorschauFelder zerlegt mail-assist und fällt bei Unbekanntem auf null (nichts bleibt verborgen)', () => {
  const vorspann = 'Bearbeite die folgenden Praxis-E-Mail-Daten gemäß der Systemanweisung:\n';
  assert.deepEqual(
    leseVorschauFelder(vorspann + JSON.stringify({ aktion: 'verbessern', betreff: 'Termin', text: 'Hallo' }, null, 2)),
    { aktion: 'verbessern', betreff: 'Termin', text: 'Hallo', anweisung: '', termine: [] }
  );
  assert.deepEqual(leseVorschauFelder(JSON.stringify({ aktion: 'schreiben', anweisung: 'Absage', gepruefte_freie_termine: ['Mo'] }))?.termine, ['Mo']);
  for (const unbekannt of [
    'Auftrag des Nutzers: Hallo',
    `Anderer Vorspann ${JSON.stringify({ aktion: 'verbessern', text: 'Hallo' })}`,
    JSON.stringify({ aktion: 'verbessern', text: 'Hallo', notiz: 'neu' }),
    JSON.stringify({ aktion: 'anders', text: 'Hallo' }),
    JSON.stringify({ aktion: 'verbessern', text: { a: 1 } }),
    JSON.stringify({ aktion: 'verbessern' }),
    JSON.stringify([1]), 'null', ''
  ]) assert.equal(leseVorschauFelder(unbekannt), null, unbekannt);
});

test('ki-vorschau-dialog: leseTerminFelder zerlegt die Terminbestätigung und fällt bei Unbekanntem auf null', () => {
  const gut = { patient: { name: 'A', email: '' }, service: { title: 'B' }, slots: [{ date: 'C', time: 'D', employeeName: 'E' }, { date: 'F', time: 'G' }], owner_info: { city: 'H' } };
  assert.deepEqual(leseTerminFelder(JSON.stringify(gut)), [
    { titel: 'Patient', zeilen: [[['Name', 'A']]] },
    { titel: 'Leistung', zeilen: [[['Leistung', 'B']]] },
    { titel: 'Termine', zeilen: [[['Datum', 'C'], ['Uhrzeit', 'D'], ['Behandler', 'E']], [['Datum', 'F'], ['Uhrzeit', 'G']]] },
    { titel: 'Praxis', zeilen: [[['Ort', 'H']]] }
  ]);
  for (const schlecht of [
    { ...gut, notiz: 'neu' }, { ...gut, patient: { name: 'A', diagnose: 'x' } }, { ...gut, patient: 'A' }, { ...gut, service: { title: { a: 1 } } },
    { ...gut, slots: [] }, { ...gut, slots: ['x'] }, { patient: { name: 'A' } }, [gut], null
  ]) assert.equal(leseTerminFelder(JSON.stringify(schlecht)), null, JSON.stringify(schlecht));
  assert.equal(leseTerminFelder('Auftrag des Nutzers: Hallo'), null);
});

test('ki-vorschau-dialog: formatiereVorschauTextLesbar kürzt Platzhalter, nummeriert nur Mehrfache und escaped HTML', () => {
  const tok = (typ, nr) => `⟦${typ}_${'a'.repeat(32)}_${nr}⟧`;
  const html = formatiereVorschauTextLesbar(`<b>${tok('NAME', 1)} ${tok('NAME', 2)} ${tok('PHONE', 1)} ${tok('NEUE_ART', 1)}`);
  assert.ok(html.startsWith('&lt;b&gt;'));
  for (const label of ['>Name 1<', '>Name 2<', '>Telefon<', '>Angabe<']) assert.ok(html.includes(label), label);
  assert.ok(!html.includes('⟦'));
  assert.ok(formatiereVorschauTextLesbar(tok('NAME', 1), `${tok('NAME', 1)}${tok('NAME', 2)}`).includes('>Name 1<'));
});

test('B3 Diktat-Ausnahme & Labels: ehrliche Rechtstexte ohne Dokumentations-Irreführung', () => {
  assert.ok(!DIKTAT_LEGAL_NOTICE.toLowerCase().includes('dokumentation'), 'Diktat-Text darf nicht von Dokumentation sprechen (legal-de)');
  assert.ok(DIKTAT_LEGAL_NOTICE.includes('Ausnahme ohne vorherige Text-Vorschau'));
  assert.ok(DIKTAT_LEGAL_NOTICE.includes('Schweden'));
  assert.ok(DIKTAT_LEGAL_NOTICE.includes('keine Patientennamen'));
  assert.equal(MAIL_KI_ENTWURF_HINWEIS, 'KI-Entwurf — bitte vor dem Versand prüfen.');
  assert.equal(TASK_LABELS['mail-assist'], 'E-Mail-Assistent');
});
