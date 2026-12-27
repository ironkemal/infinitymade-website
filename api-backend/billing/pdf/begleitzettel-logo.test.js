// S11 Fall 09/34: Hausbesuch-Positionen im Begleitzettel je Fachbereich; Fall 20/21: Vorlagen-Zusatz beim Druck.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderBegleitzettel } from './begleitzettel.template.js';
import { praxisZusatzFuer } from '../../lib/vorlagen-logo.js';

const zettel = (bereich) => renderBegleitzettel({ praxis: {}, abrechnung: {}, belege: [], bereich });

test('Fall 09: Logo nennt 39901, nicht die Physio-Nummern', () => {
  assert.match(zettel('logo'), /Hausbesuch-Pauschalen \(39901\)/);
  assert.doesNotMatch(zettel('logo'), /X99/);
});
test('Fall 33/34: Physio und Ergo unverändert', () => {
  assert.match(zettel('physio'), /\(X9922\/X9950\/X9951\)/);
  assert.match(zettel(null), /\(X9922\/X9950\/X9951\)/);
  assert.match(zettel('ergo'), /\(X9952\/X9953\)/);
});
test('Fall 20/21: Rezeptvorderseite druckt bei Logo nie den unveränderten Physio-Standard', () => {
  const alt = 'Physiotherapie & Manuelle Therapie';
  assert.equal(praxisZusatzFuer(alt, 'logopaedie'), 'Logopädie');
  assert.equal(praxisZusatzFuer('Stimme & Sprache', 'logopaedie'), 'Stimme & Sprache');
  assert.equal(praxisZusatzFuer(alt, 'physiotherapy'), alt);
  assert.equal(praxisZusatzFuer(undefined, 'logopaedie'), null);
  assert.match(readFileSync(new URL('../api/abrechnung.routes.js', import.meta.url), 'utf8'), /praxisZusatz: praxisZusatzFuer\(cj\.praxis_zusatz, /);
});
