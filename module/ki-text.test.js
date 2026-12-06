import { test } from 'node:test';
import assert from 'node:assert/strict';

import { bereinigeKiNachricht, baueMailVorschau } from './ki-text.js';

test('entfernt Anrede und Grußblock, behält den Fließtext', () => {
  const roh = 'Sehr geehrte/r Erika Muster,\n\nwir können Ihnen am Dienstag einen Termin anbieten.\nBitte bestätigen Sie kurz.\n\nMit freundlichen Grüßen\nIhr Praxisteam';
  assert.equal(
    bereinigeKiNachricht(roh),
    'wir können Ihnen am Dienstag einen Termin anbieten.\nBitte bestätigen Sie kurz.',
  );
});

test('Anrede und Text in einer Zeile: nur das Präfix fällt weg', () => {
  assert.equal(
    bereinigeKiNachricht('Sehr geehrte Frau Muster, wir schlagen Dienstag 10 Uhr vor.'),
    'Wir schlagen Dienstag 10 Uhr vor.',
  );
  assert.equal(bereinigeKiNachricht('Guten Tag\nTermin steht.'), 'Termin steht.');
});

test('lässt Text ohne Anrede/Gruß unverändert', () => {
  const t = 'Bitte bringen Sie das Rezept mit.';
  assert.equal(bereinigeKiNachricht(t), t);
});

test('Hallo/Guten Tag/Liebe werden erkannt, Fließtext mit "Hallo" mitten im Satz nicht', () => {
  assert.equal(bereinigeKiNachricht('Hallo Frau Muster,\n\nTermin steht.'), 'Termin steht.');
  assert.equal(bereinigeKiNachricht('Guten Tag,\nTermin steht.'), 'Termin steht.');
  const mitten = 'Wir sagen Hallo und freuen uns.';
  assert.equal(bereinigeKiNachricht(mitten), mitten);
});

test('schneidet keinen langen Text ab, der nach einer Grußzeile weitergeht', () => {
  const roh = 'Freundliche Grüße aus der Praxis sind uns wichtig.\nZeile 2\nZeile 3\nZeile 4\nZeile 5';
  assert.equal(bereinigeKiNachricht(roh), roh);
});

test('Grußzeile im Text mit viel Folgetext bleibt erhalten', () => {
  const roh = 'Text eins.\nBeste Grüße\nName\nPosition\nStraße 1\nPLZ Ort';
  assert.equal(bereinigeKiNachricht(roh), roh);
});

test('CRLF und leere Eingabe', () => {
  assert.equal(bereinigeKiNachricht('Hallo,\r\n\r\nText.\r\n\r\nBeste Grüße'), 'Text.');
  assert.equal(bereinigeKiNachricht(''), '');
  assert.equal(bereinigeKiNachricht(null), '');
});

test('baueMailVorschau setzt Hallo {Vorname}, wie der Server davor', () => {
  assert.equal(baueMailVorschau({ text: ' Termin steht. ', vorname: 'Erika' }), 'Hallo Erika,\n\nTermin steht.');
  assert.equal(baueMailVorschau({ text: 'X' }), 'Hallo,\n\nX');
});
