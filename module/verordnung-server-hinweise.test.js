// S0: Hinweise des Servers bleiben lesbar, ohne die Verordnung als „noch zu prüfen“ zu zeigen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ausTopf } from './verordnung-topf.js';
import { serverHinweise, hinweisAnhang } from './verordnung-speichern-hinweise.js';
import { verordnungDetailHtml } from './verordnung-detail.js';

const BEFREIT = { code: 'ZUZAHLUNG_BEFREIT', art: 'hinweis', msg: 'Patient ist unter 18 Jahre alt — Zuzahlung entfällt.' };
const KLAERUNG = { code: 'OVER_HOECHSTMENGE', art: 'klaerung', msg: 'Über Höchstmenge' };
const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');

test('nur Hinweise, nie Klärungen oder alte Zeilen ohne art', () => {
  assert.deepEqual(serverHinweise([BEFREIT, KLAERUNG, { code: 'ALT', msg: 'alt' }]), [BEFREIT.msg]);
  assert.deepEqual(serverHinweise(null), []);
  assert.equal(hinweisAnhang([KLAERUNG]), '');
  assert.equal(hinweisAnhang([BEFREIT]), ` · ${BEFREIT.msg}`);
  assert.equal(hinweisAnhang([BEFREIT, { art: 'hinweis', msg: 'x'.repeat(200) }]), ' · Hinweise stehen in der Verordnung unter „Zur Information“.');
});

test('Detailansicht zeigt den Hinweis neutral', () => {
  const rx = { id: 'r1', status: 'confirmed', warnings: [BEFREIT], leads: {}, prescription_sessions: [] };
  const html = verordnungDetailHtml(rx, { escapeHtml: esc, quelle: 'physio' });
  assert.match(html, /Zur Information/);
  assert.match(html, /Zuzahlung entfällt/);
  assert.doesNotMatch(html, /noch zu prüfen/);
  assert.doesNotMatch(verordnungDetailHtml({ ...rx, warnings: [KLAERUNG] }, { escapeHtml: esc, quelle: 'physio' }), /Zur Information/);
});

// Der Weg bis zur Meldung: Maske gibt den Text zurück, dashboard.js zeigt ihn an.
const maske = readFileSync(new URL('./verordnung-maske.js', import.meta.url), 'utf8');
const dashboard = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');

async function schreibe(/** @type {string|null} */ editId) {
  const start = maske.indexOf('export async function schreibeVerordnung(');
  const ende = maske.indexOf('\n/**', start);
  const json = { prescription_id: 'r1', status: 'confirmed', validation: { warnings: [BEFREIT, KLAERUNG] } };
  const bekannt = {
    _bearbeitung: editId ? { id: editId } : null, hinweisAnhang,
    sendeAnServer: async () => json,
    pruefeSertHeilmittelFehler: () => [], nutzlastAusMaske: () => ({}),
  };
  const leer = () => null;
  const welt = new Proxy(bekannt, {
    has: (_ziel, name) => typeof name === 'string' && !(name in globalThis) && !['welt', 'supabase', 'v'].includes(name),
    get: (ziel, name) => name in ziel ? ziel[/** @type {keyof typeof ziel} */ (name)] : leer,
  });
  const quelle = maske.slice(start, ende).replace('export ', '');
  const fn = new Function('welt', `with (welt) { ${quelle}\nreturn schreibeVerordnung; }`)(welt);
  return fn(null, {});
}

for (const [wie, id] of /** @type {const} */ ([['Anlegen', null], ['Ändern', 'r1']])) {
  test(`${wie}: der Hinweis kommt bis in die Erfolgsmeldung`, async () => {
    const rx = await schreibe(id);
    assert.equal(rx.hinweis, ` · ${BEFREIT.msg}`);
    const zeilen = dashboard.split('\n').filter(z => z.includes('showToast(entwurf ? entwurfMeldung(rx, overridden)'));
    assert.equal(zeilen.length, 2);
    for (const zeile of zeilen) {
      let text = '';
      new Function('sitzAbgl', 'entwurf', 'tb', 'rx', 'entwurfMeldung', 'overridden', 'showToast', zeile)(null, false, null, rx, null, false, (/** @type {string} */ t) => { text = t; });
      assert.ok(text.endsWith(BEFREIT.msg), text);
    }
  });
}

test('Podologie (ausTopf): Block „Zur Information“, HTML maskiert', () => {
  const rx = { id: 'r1', therapie_bereich: 'podo', status: 'confirmed', anzahl_einheiten: 6, warnings: [{ art: 'hinweis', msg: '<img src=x>' }], leads: {}, prescription_sessions: [] };
  const html = verordnungDetailHtml(ausTopf(rx), { escapeHtml: esc, quelle: 'podologie' });
  assert.match(html, /Zur Information/);
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /<img src=x/);
});

test('„Noch zu klären“ steht über „Zur Information“, nur Klärungen', () => {
  const rx = { id: 'r1', status: 'parsed', warnings: [BEFREIT, KLAERUNG], leads: {}, prescription_sessions: [] };
  for (const quelle of ['physio', 'podologie']) {
    const html = verordnungDetailHtml(quelle === 'podologie' ? ausTopf(rx) : rx, { escapeHtml: esc, quelle });
    assert.match(html, /Noch zu klären/);
    assert.ok(html.indexOf('Noch zu klären') < html.indexOf('Zur Information'));
    assert.ok(html.indexOf(KLAERUNG.msg) < html.indexOf('Zur Information'));
    assert.doesNotMatch(html, /prüft neu/);
  }
});

test('alte Entwürfe ohne art: kein Block, ein Satz; bestätigte: weder noch', () => {
  const alt = { id: 'r1', status: 'parsed', warnings: [{ code: 'X', msg: 'alt' }], leads: {}, prescription_sessions: [] };
  const html = verordnungDetailHtml(alt, { escapeHtml: esc, quelle: 'physio' });
  assert.doesNotMatch(html, /Noch zu klären/);
  assert.match(html, /Öffnen und speichern prüft neu\./);
  assert.doesNotMatch(verordnungDetailHtml({ ...alt, status: 'confirmed' }, { escapeHtml: esc, quelle: 'physio' }), /prüft neu|Noch zu klären/);
});

test('Podologie-Entwurf ohne art (Bearbeitungsstatus aus ausTopf): Satz erscheint', () => {
  const rx = { id: 'r1', therapie_bereich: 'podo', status: 'parsed', warnings: [], leads: {}, prescription_sessions: [] };
  assert.match(verordnungDetailHtml(ausTopf(rx), { escapeHtml: esc, quelle: 'podologie' }), /Öffnen und speichern prüft neu\./);
});
