// E6b: Frage nach der Analyse im Abschlussfenster. Nie vorab angehakt, nie still verschwunden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseHtml, ladeAnalyseStand, leseAnalyse } from './ergo-analyse.js';

const STAND = { moeglich: true, gesetzt: false, grund: null, hinweis: null, position: '54003' };
const wurzel = (/** @type {any} */ feld) => /** @type {any} */ ({ querySelector: () => feld });

test('Häkchen ohne Vorauswahl, mit Positionsnummer; Grund und Hinweis sichtbar und entschärft', () => {
  const h = analyseHtml(STAND);
  assert.match(h, /54003/); assert.doesNotMatch(h, /checked/);
  assert.match(analyseHtml({ ...STAND, gesetzt: true }), /checked/);
  assert.match(analyseHtml({ ...STAND, hinweis: '<b>x' }), /&lt;b&gt;x/);
  assert.match(analyseHtml({ ...STAND, moeglich: false, grund: 'nur bei der ersten' }), /nur bei der ersten/);
  assert.equal(analyseHtml({ ...STAND, moeglich: false }), ''); assert.equal(analyseHtml(null), '');
});

test('Angabe an den Server nur, wenn gefragt wurde', () => {
  assert.deepEqual(leseAnalyse(wurzel({ checked: true }), STAND), { analyse: true });
  assert.deepEqual(leseAnalyse(wurzel({ checked: false }), STAND), { analyse: false });
  assert.deepEqual(leseAnalyse(wurzel(null), STAND), {});
  assert.deepEqual(leseAnalyse(wurzel(null), null), {});
});

test('Scheitert die Prüfung, sagt das Fenster es; andere Fachbereiche fragen gar nicht', async () => {
  const supabase = { auth: { getSession: async () => { throw new Error('weg'); } } };
  const s = await ladeAnalyseStand({ supabase, apiBase: '/api', bookingId: 'b', istErgo: true });
  assert.equal(s?.unklar, true); assert.match(analyseHtml(s), /konnte nicht geprüft werden/);
  assert.equal(await ladeAnalyseStand({ supabase, apiBase: '/api', bookingId: 'b', istErgo: false }), null);
});

test('Hinweis zur Beratung im Umfeld steht im Fenster, auch wenn keine Analyse möglich ist', () => {
  const stand = { gesetzt: false, grund: null, hinweis: null, umfeld: 'Beratung im Umfeld <54107>', position: '54002' };
  assert.match(analyseHtml({ ...stand, moeglich: false }), /data-umfeld-hinweis>Beratung im Umfeld &lt;54107&gt;/);
  assert.match(analyseHtml({ ...stand, moeglich: true }), /data-umfeld-hinweis/);
});
