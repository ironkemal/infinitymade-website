// Phase F (09.12.2026): Textbausteine für Behandlungsnotizen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEXTBAUSTEINE, bausteineFuer, sucheBausteine, fuegeEin, normalisiere, hatOffenePlatzhalter, bausteinKnopfHtml } from './textbausteine.js';

test('Suche: umlaut-unabhängig, alle Wörter müssen passen, Gruppenname zählt', () => {
  assert.equal(normalisiere('Fußpulse Ü'), 'fusspulse ue');
  const behandlung = bausteineFuer('podo', 'behandlung');
  assert.ok(sucheBausteine(behandlung, 'fuss puls').length >= 1);
  assert.ok(sucheBausteine(behandlung, 'nagelspange').length >= 4, 'Gruppenname findet die Gruppe');
  assert.equal(sucheBausteine(behandlung, 'gibtesnicht').length, 0);
  assert.equal(sucheBausteine(behandlung, '').length, behandlung.flatMap((g) => g.texte).length);
});

test('Orte: Fußbefund ohne Maßnahmen-Sätze (podoloji)', () => {
  const befund = bausteineFuer('podo', 'befund').map((g) => g.gruppe);
  for (const g of ['Hornhautabtragung', 'Nagelbearbeitung', 'Nagelspange']) assert.ok(!befund.includes(g), g);
  assert.ok(befund.includes('Sensibilität'));
  assert.equal(bausteinKnopfHtml('x', 'physio', 'behandlung'), '', 'ohne Liste kein Knopf');
  assert.match(bausteinKnopfHtml('podBehNotizen'), /data-tb-ziel="podBehNotizen"/);
});

test('Fachliche Sperren: kein vorgefertigter Normalbefund, keine Diagnose/Stadien', () => {
  const alle = Object.values(TEXTBAUSTEINE).flat().flatMap((g) => g.texte).join('\n');
  for (const verboten of [/intakt/i, /tastbar/i, /unveränd/i, /wagner/i, /\bICD\b/, /\bUI ?[12]\b/, /\b78\d{3}\b/]) {
    assert.doesNotMatch(alle, verboten);
  }
  for (const t of bausteineFuer('podo', 'befund').flatMap((g) => g.texte).filter((x) => /Monofilament|Stimmgabel|Fußpulse/.test(x))) {
    assert.ok(hatOffenePlatzhalter(t), `Messergebnis offen lassen: ${t}`);
  }
});

test('fuegeEin: an der Cursorstelle mit Trennern, Cursor dahinter', () => {
  assert.deepEqual(fuegeEin('', 0, 0, 'A.'), { wert: 'A.', cursor: 2 });
  assert.deepEqual(fuegeEin('Vorher.', 7, 7, 'B.'), { wert: 'Vorher. B.', cursor: 10 });
  assert.deepEqual(fuegeEin('X Y', 1, 1, 'B'), { wert: 'X B Y', cursor: 3 });
  assert.deepEqual(fuegeEin('alt', 0, 3, 'neu'), { wert: 'neu', cursor: 3 }, 'Markierung wird ersetzt');
});
