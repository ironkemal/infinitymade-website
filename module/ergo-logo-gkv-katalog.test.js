// Spiegelprüfung: der Ergo-/Logo-Katalog der Oberfläche gegen die Abrechnungsliste des Servers, dazu
// die Fachbereichs-Zuordnungen der Oberfläche gegen die zentrale Zuordnung (codes/fachbereich.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ERGO_PREISFENSTER } from '../api-backend/billing/codes/ergo_positions.js';
import { LOGO_PREISFENSTER } from '../api-backend/billing/codes/logo_positions.js';
import { fachbereichAusSektor as serverBereich } from '../api-backend/billing/codes/fachbereich.js';
import { ERGO_GKV_KATALOG, LOGO_GKV_KATALOG, logoHeilmittel } from './ergo-logo-gkv-katalog.js';
import { logoSperre } from '../api-backend/billing/codes/logo-sperre.js';
import { normalizeBereich as zeilenBereich } from './heilmittel-zeilen.js?v=20261228za';
import { bereichSchluessel } from './verordnung-regeln.js';
import { fachbereichAusSektor as anamneseBereich } from './anamnese-formulare.js';
import { normalizeBereich as sucheBereich } from '../katalog-suche.js';

const dashboard = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
/** @type {Array<[string, any[], any[]]>} */
const PAARE = [['ergo', ERGO_GKV_KATALOG, ERGO_PREISFENSTER], ['logo', LOGO_GKV_KATALOG, LOGO_PREISFENSTER]];

test('Katalog = Abrechnungsliste: Code, Titel, Dauer und Preis in jedem Preisfenster', () => {
  for (const [name, katalog, fenster] of PAARE) {
    assert.ok(katalog.length >= 3, name);
    for (const e of katalog) {
      assert.deepEqual(Object.keys(e.preise).sort(), fenster.map(f => f.gueltig_ab).sort(), `${e.code}: Preisfenster`);
      for (const f of fenster) {
        const p = f.positionen.find((/** @type {any} */ x) => x.x === e.code);
        assert.ok(p, `${e.code} fehlt ab ${f.gueltig_ab}`);
        assert.equal(e.preise[f.gueltig_ab], p.preis, `${e.code} @ ${f.gueltig_ab}`);
        assert.equal(e.title, p.label, e.code);
        assert.equal(e.duration, p.dauer == null ? null : Number(p.dauer), e.code);
      }
      assert.ok(e.price > 0 && e.price_min === e.price && e.price_max === e.price && e.locked === true, e.code);
    }
    assert.equal(new Set(katalog.map(e => e.code)).size, katalog.length, 'Code doppelt');
    assert.equal(new Set(katalog.map(e => e.kuerzel)).size, katalog.length, 'Kürzel doppelt');
  }
});

test('Jede Einzelbehandlung der Liste steht im Katalog; ausgelassen sind nur die benannten Arten', () => {
  // Gruppe/parallel, Telemedizin, Hausbesuch, Bericht und Schiene sind bewusst keine Karten im Leistungskatalog.
  // Seit S2a führt die Logopädie alle Positionen (eigener Test unten); die Regel gilt nur noch für Ergo.
  const AUSGELASSEN = /grupp|parallel|telemed|video|hausbesuch|bericht|schiene|wegegeld|patient/i;
  for (const [name, katalog, fenster] of PAARE.filter(([n]) => n === 'ergo')) {
    const drin = new Set(katalog.map(e => e.code));
    const fehlt = fenster.at(-1).positionen.filter((/** @type {any} */ p) => !drin.has(p.x) && !AUSGELASSEN.test(`${p.label} ${p.kat}`));
    assert.deepEqual(fehlt.map((/** @type {any} */ p) => `${p.x} ${p.label}`), [], name);
    for (const e of katalog) assert.ok(!AUSGELASSEN.test(e.title), `${e.code} ist keine Einzelleistung`);
  }
});

test('Fall 01: Logopädie führt alle 19 Positionen der Vertragsliste, Telemedizin eingeschlossen', () => {
  const liste = LOGO_PREISFENSTER.at(-1)?.positionen || [];
  assert.equal(liste.length, 19);
  assert.deepEqual(LOGO_GKV_KATALOG.map((e) => e.code).sort(), liste.map((/** @type {any} */ p) => p.x).sort());
});

test('Fall 02, 03: nicht automatisch angelegt werden genau Berichte, Hausbesuch und Telemedizin; gesperrt wie im Server', () => {
  const liste = /** @type {any[]} */ (LOGO_PREISFENSTER.at(-1)?.positionen);
  const soll = liste.filter((p) => p.telemed || p.hausbesuch || p.kat === 'Bericht').map((p) => p.x).sort();
  assert.deepEqual(LOGO_GKV_KATALOG.filter((e) => e.nichtAnlegen).map((e) => e.code).sort(), soll);
  for (const e of LOGO_GKV_KATALOG) {
    const sperre = logoSperre(liste.find((p) => p.x === e.code));
    assert.equal(e.gesperrt, sperre?.message, e.code);
    assert.equal(e.hinweis, sperre?.message, e.code);
  }
  assert.ok(ERGO_GKV_KATALOG.every((e) => !e.nichtAnlegen && !e.gesperrt));
  // Die Vorlage gibt es inzwischen. Offen sind Anforderung und Jahreszähler.
  assert.match(String(logoSperre({ hpnr: '33303' })?.message), /Anforderung \(Anhang B\).*Kalenderjahr/);
  assert.match(dashboard, /const missing = catalog\.filter\(entry => !entry\.nichtAnlegen && !existingCodes\.has\(entry\.code\)\);/);
  assert.match(dashboard, /if \(entry\.gesperrt\) return showToast\(entry\.gesperrt, 'error'\);/);
  assert.ok(logoHeilmittel().every((h) => !LOGO_GKV_KATALOG.find((e) => e.code === h.code)?.nichtAnlegen), 'Verordnungsmaske ohne Telemedizin');
  assert.equal(new Set(logoHeilmittel().map((h) => h.code)).size, logoHeilmittel().length);
});

test('dashboard.js: Ergo und Logo bekommen den eigenen Katalog, nie Physio-Leistungen', () => {
  const block = dashboard.slice(dashboard.indexOf('const GKV_LEISTUNGSKATALOG = {'), dashboard.indexOf('function applyGueltigePreise'));
  assert.match(block, /ergotherapie: ERGO_GKV_KATALOG,/);
  assert.match(block, /logopaedie: LOGO_GKV_KATALOG,/);
  assert.match(dashboard, /const catalog = GKV_LEISTUNGSKATALOG\[sector\];/);
  for (const e of [...ERGO_GKV_KATALOG, ...LOGO_GKV_KATALOG]) assert.match(e.code, /^(X[34]\d{3}|X9901)$/);
});

test('Zuordnungen der Oberfläche nennen denselben Fachbereich wie der Server', () => {
  const LANG = { physio: 'physiotherapy', ergo: 'ergotherapie', logo: 'logopaedie', podo: 'podologie' };
  for (const wert of ['physio', 'ergo', 'stimme', 'podo', 'physiotherapy', 'ergotherapie', 'logopaedie', 'podologie', 'logo']) {
    const kanon = /** @type {keyof typeof LANG} */ (serverBereich(wert));
    assert.equal(zeilenBereich(wert), kanon, `heilmittel-zeilen: ${wert}`);
    assert.equal(bereichSchluessel(wert), LANG[kanon], `verordnung-regeln: ${wert}`);
    assert.equal(sucheBereich(wert), LANG[kanon], `katalog-suche: ${wert}`);
  }
  // Die Anamnese bekommt nur den Praxis-Sektor, nie therapie_bereich.
  for (const sektor of ['physiotherapy', 'ergotherapie', 'logopaedie', 'podologie']) assert.equal(anamneseBereich(sektor), serverBereich(sektor), sektor);
});
