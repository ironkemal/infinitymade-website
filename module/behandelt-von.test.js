import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  behandeltVonErmitteln, behandeltVonFeldHtml, behandeltVonLesen, behandeltVonFehlerText,
} from './behandelt-von.js';

const team = [
  { id: 'o', business_name: 'Inhaber', ist_behandler: true },
  { id: 'e1', business_name: 'Empfang', ist_behandler: false },
  { id: 'e2', business_name: 'Therapeut <b>', ist_behandler: true },
];

test('Behandler:in: automatisch selbst, keine Auswahl', () => {
  const e = behandeltVonErmitteln({ sessionId: 'e2', selbstBehandler: true, members: team });
  assert.deepEqual({ id: e.id, a: e.brauchtAuswahl }, { id: 'e2', a: false });
  assert.equal(behandeltVonFeldHtml({ entscheidung: e, id: 'x' }), '');
});

test('Unbekanntes Flag zaehlt wie Behandler:in (DB bleibt Netz)', () => {
  const e = behandeltVonErmitteln({ sessionId: 'e2', selbstBehandler: undefined, members: team });
  assert.equal(e.id, 'e2');
  assert.equal(e.brauchtAuswahl, false);
});

test('Empfang: Auswahl Pflicht, nur Behandler:innen als Kandidaten', () => {
  const e = behandeltVonErmitteln({ sessionId: 'e1', selbstBehandler: false, members: team });
  assert.equal(e.brauchtAuswahl, true);
  assert.equal(e.id, null);
  assert.deepEqual(e.kandidaten.map((m) => m.id), ['o', 'e2']);
});

test('Feld-HTML maskiert Namen und enthaelt Platzhalter', () => {
  const e = behandeltVonErmitteln({ sessionId: 'e1', selbstBehandler: false, members: team });
  const html = behandeltVonFeldHtml({ entscheidung: e, id: 'bvSel' });
  assert.match(html, /id="bvSel"/);
  assert.match(html, /Bitte wählen/);
  assert.ok(!html.includes('<b>'));
  assert.ok(html.includes('Therapeut &lt;b&gt;'));
  assert.ok(!html.includes('value="e1"'));
});

test('Lesen: Behandler:in -> id; Empfang ohne Wahl -> fehlt; mit Wahl -> id', () => {
  const b = behandeltVonErmitteln({ sessionId: 'e2', selbstBehandler: true, members: team });
  assert.deepEqual(behandeltVonLesen(b, null), { id: 'e2', fehlt: false });
  const r = behandeltVonErmitteln({ sessionId: 'e1', selbstBehandler: false, members: team });
  assert.deepEqual(behandeltVonLesen(r, { value: '' }), { id: null, fehlt: true });
  assert.deepEqual(behandeltVonLesen(r, null), { id: null, fehlt: true });
  assert.deepEqual(behandeltVonLesen(r, { value: 'o' }), { id: 'o', fehlt: false });
});

test('Fehlertext nur fuer TRAEGER_KEIN_BEHANDLER', () => {
  assert.match(behandeltVonFehlerText({ message: 'TRAEGER_KEIN_BEHANDLER' }, 'x'), /Empfang/);
  assert.match(behandeltVonFehlerText({ message: 'BEHANDELT_VON_FEHLT' }, 'x'), /behandelnde Person/);
  assert.match(behandeltVonFehlerText({ message: 'TRAEGER_FREMD' }, 'x'), /nicht zu dieser Praxis/);
  assert.equal(behandeltVonFehlerText({ message: 'anderes' }, 'rueck'), 'rueck');
  assert.equal(behandeltVonFehlerText(null, 'rueck'), 'rueck');
});
