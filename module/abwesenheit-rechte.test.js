import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// Gleiche URL wie die Module selbst, sonst entstünde eine zweite Instanz mit eigenem Rollenstand.
import { setzeGrundSichtbar, setzeAbwesenheitVerwaltung, ABWESENHEIT_NUR_LEITUNG } from './abwesenheit.js?v=20261129ab1';
import { abwesenheitKnopfHtml, abwesenheitBereichHtml, loescheAbwesenheit } from './abwesenheit-team.js';

/** @param {'inhaber' | 'mitarbeiter'} rolle */
function alsRolle(rolle) {
  setzeGrundSichtbar(id => rolle === 'inhaber' || id === 'ich');
  setzeAbwesenheitVerwaltung(() => rolle === 'inhaber');
}

test('Teamkarte: Inhaber verwaltet alle', () => {
  alsRolle('inhaber');
  assert.match(abwesenheitKnopfHtml('kollege'), /emp-urlaub-toggle/);
  assert.match(abwesenheitBereichHtml('kollege'), /emp-urlaub-save/);
});

test('Teamkarte: Mitarbeiter sieht sich selbst nur lesend und Kollegen gar nicht', () => {
  alsRolle('mitarbeiter');
  assert.match(abwesenheitKnopfHtml('ich'), /emp-urlaub-toggle/);
  assert.match(abwesenheitBereichHtml('ich'), /Praxisleitung/);
  assert.doesNotMatch(abwesenheitBereichHtml('ich'), /emp-urlaub-(save|type)/);
  assert.equal(abwesenheitKnopfHtml('kollege') + abwesenheitBereichHtml('kollege'), '');
});

/** @param {any} antwort */
function loeschClient(antwort) {
  const z = { aufrufe: 0 };
  const sb = { from() { z.aufrufe++; return this; }, delete() { return this; }, eq() { return this; }, select: async () => antwort };
  return { z, sb };
}

test('Löschen: Mitarbeiter wird vor der Datenbank gestoppt', async () => {
  alsRolle('mitarbeiter');
  /** @type {string[]} */ const toasts = [];
  const { z, sb } = loeschClient({ data: [{ id: 't' }], error: null });
  assert.equal(await loescheAbwesenheit({ supabase: sb, id: 't', showToast: m => { toasts.push(m); } }), false);
  assert.equal(z.aufrufe, 0);
  assert.deepEqual(toasts, [ABWESENHEIT_NUR_LEITUNG]);
});

test('Löschen: 0 Zeilen (RLS) ist kein Erfolg, 1 Zeile schon', async () => {
  alsRolle('inhaber');
  /** @type {string[]} */ const toasts = [];
  const showToast = (/** @type {string} */ m) => { toasts.push(m); };
  assert.equal(await loescheAbwesenheit({ supabase: loeschClient({ data: [], error: null }).sb, id: 't', showToast }), false);
  assert.match(toasts[0], /nicht gelöscht/);
  assert.equal(await loescheAbwesenheit({ supabase: loeschClient({ data: [{ id: 't' }], error: null }).sb, id: 't', showToast }), true);
  assert.equal(toasts.length, 1);
});

test('Verdrahtung: Kalenderknopf startet verborgen, jeder Schreibweg hat die Freigabe davor', () => {
  const html = readFileSync(new URL('../dashboard.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  assert.match(html, /id="calAddLeaveBtn"[^>]* hidden>/);
  const teile = js.split("from('time_offs').insert(");
  assert.equal(teile.length, 4, 'neuer Schreibweg? Freigabe prüfen');
  for (const davor of teile.slice(0, -1)) assert.match(davor.slice(-400), /if \(!await abwesenheitFreigeben\(/);
  assert.doesNotMatch(js, /from\('time_offs'\)\s*\.(select\('\*'\)|delete\()/);
});

test('Überblick: Nicht-Inhaber lesen nur über die RPC; ein Fehler fällt nicht auf time_offs zurück', () => {
  const src = readFileSync(new URL('./ueberblick-ansicht.js', import.meta.url), 'utf8');
  const i = src.indexOf('  if (!istOwner) {', src.indexOf('async function ladeAbwesenheitenUndTeam('));
  const zweig = src.slice(i, src.indexOf('\n  }\n', i));
  assert.match(zweig, /team_abwesenheiten/);
  assert.match(zweig, /throw rpcErr/);
  assert.doesNotMatch(zweig, /from\('time_offs'\)/);
});
