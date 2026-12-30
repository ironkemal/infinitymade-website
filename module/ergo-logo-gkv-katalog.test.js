// Spiegelprüfung: der Ergo-/Logo-Katalog der Oberfläche gegen die Abrechnungsliste des Servers, dazu
// die Fachbereichs-Zuordnungen der Oberfläche gegen die zentrale Zuordnung (codes/fachbereich.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ERGO_PREISFENSTER } from '../api-backend/billing/codes/ergo_positions.js';
import { LOGO_PREISFENSTER } from '../api-backend/billing/codes/logo_positions.js';
import { fachbereichAusSektor as serverBereich } from '../api-backend/billing/codes/fachbereich.js';
import { ERGO_GKV_KATALOG, LOGO_GKV_KATALOG } from './ergo-logo-gkv-katalog.js';
import { normalizeBereich as zeilenBereich } from './heilmittel-zeilen.js?v=20261230of5';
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
  const AUSGELASSEN = /grupp|parallel|telemed|video|hausbesuch|bericht|schiene|wegegeld|patient/i;
  for (const [name, katalog, fenster] of PAARE) {
    const drin = new Set(katalog.map(e => e.code));
    const fehlt = fenster.at(-1).positionen.filter((/** @type {any} */ p) => !drin.has(p.x) && !AUSGELASSEN.test(`${p.label} ${p.kat}`));
    assert.deepEqual(fehlt.map((/** @type {any} */ p) => `${p.x} ${p.label}`), [], name);
    for (const e of katalog) assert.ok(!AUSGELASSEN.test(e.title), `${e.code} ist keine Einzelleistung`);
  }
});

test('dashboard.js: Ergo und Logo bekommen den eigenen Katalog, nie Physio-Leistungen', () => {
  const block = dashboard.slice(dashboard.indexOf('const GKV_LEISTUNGSKATALOG = {'), dashboard.indexOf('function applyGueltigePreise'));
  assert.match(block, /ergotherapie: ERGO_GKV_KATALOG,/);
  assert.match(block, /logopaedie: LOGO_GKV_KATALOG,/);
  assert.match(dashboard, /const catalog = GKV_LEISTUNGSKATALOG\[sector\];/);
  for (const e of [...ERGO_GKV_KATALOG, ...LOGO_GKV_KATALOG]) assert.match(e.code, /^X[34]\d{3}$/);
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
