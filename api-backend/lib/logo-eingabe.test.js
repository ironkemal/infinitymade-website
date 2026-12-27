import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOGO_TEXT, logoPosition, logoZeile, logoZeit, mehrereAmTag, nurEinzelText, pruefeLogoZeilen } from '../ai/validators/logoZeilenRegeln.js';
import { validateRezept } from '../ai/validators/validate.js';
import { rezeptEingabe } from '../ai/validators/rezept-eingabe.js';
import { LOGO_POSITIONS_2026 } from '../billing/codes/logo_positions.js';
import { mitLogoZeiten } from './logo-eingabe.js';
import { pruefeHeilmittelItems } from './heilmittel-items-pruefen.js';
import { itemsMitDeckel } from './mengendeckel.js';
import { entwurfStand } from './rezept-felder.js';

const texte = (/** @type {any[]} */ liste) => liste.map((b) => b.msg);
const zeile = (/** @type {string | null} */ code, /** @type {number | null} */ einheiten, extra = {}) => ({ code, einheiten, doppelbehandlung: false, ...extra });
const EINZEL_45 = '33103'; const EINZEL_30 = '33102';

test('Die Zeiten der Regeldatei sind die der Vergütungsliste, in beiden Kopien', () => {
  for (const p of LOGO_POSITIONS_2026) {
    const erwartet = p.kat === 'behandlung' || p.kat === 'diagnostik' || logoZeit(p.hpnr) ? { minuten: Number(p.dauer), gruppe: !!p.gruppe } : null;
    assert.deepEqual(logoZeit(p.hpnr), erwartet, `${p.hpnr} ${p.label}`);
    assert.deepEqual(logoZeit(p.x), erwartet, p.x);
    if (p.dauer) assert.ok(logoZeit(p.hpnr), `${p.hpnr} hat eine Dauer`);
  }
  const lies = (/** @type {string} */ pfad) => readFileSync(new URL(`../../${pfad}`, import.meta.url), 'utf8');
  assert.equal(lies('module/logo-zeilen-regeln.js'), lies('api-backend/ai/validators/logoZeilenRegeln.js'));
  assert.equal(logoPosition('33103'), logoPosition('x3103'));
  assert.equal(logoPosition('54103'), null);
});

test('Fall 09: Einzel ohne Zeit gilt als 30 Minuten und ist markiert, Gruppe ohne Zeit nie', () => {
  for (const [bezeichnung, code, angenommen, klaerung] of /** @type {const} */ ([
    ['Sprachtherapie', EINZEL_30, true, null],
    ['Stimmtherapie Einzel', EINZEL_30, true, null],
    ['10x Sprachtherapie', EINZEL_30, true, null],
    ['Sprachtherapie Einzel 45 Min.', EINZEL_45, false, null],
    ['Sprech- und Sprachtherapie 60 Minuten', '33104', false, null],
    ['Sprachtherapie Einzel 20 Min', null, false, 'zeitEinzel'],
    ['Sprachtherapie Gruppe', null, false, 'gruppeOhneZeit'],
    ['Gruppentherapie 60 Min', null, false, 'zeitGruppe'],
    ['Gruppentherapie 45 Min', null, false, 'gruppenGroesse'],
    ['Gruppentherapie 90 Min', null, false, 'gruppenGroesse'],
  ])) {
    const z = logoZeile({ bezeichnung });
    assert.deepEqual([z?.position, z?.angenommen, z?.klaerung], [code, angenommen, klaerung], bezeichnung);
  }
  assert.equal(logoZeile({ bezeichnung: 'Logopädische Erstdiagnostik' }), null);
  assert.equal(logoZeile({ code: '33102', bezeichnung: 'Gruppe' })?.gruppe, false, 'die Position geht dem Text vor');
});

test('Fall 09: Speichern füllt Einzel ohne Zeit auf und merkt es sich, auch bei einer einzelnen Zeile', () => {
  const basis = { therapiebereich: 'logopaedie', heilmittel: 'Sprachtherapie', heilmittel_position: null, anzahl_einheiten: 10 };
  const neu = mitLogoZeiten(basis);
  assert.equal(neu.heilmittel_position, EINZEL_30);
  assert.equal(/** @type {any} */ (neu).heilmittel_items[0].minuten_angenommen, true);
  const items = pruefeHeilmittelItems(/** @type {any} */ (neu).heilmittel_items, { therapie_bereich: 'stimme' });
  assert.equal(items.ok, true);
  const gespeichert = itemsMitDeckel({ ...neu, heilmittel_items: items.items, diagnosegruppe: 'SP1', ausstellungsdatum: '2026-09-01' }, 'stimme');
  assert.equal(gespeichert?.[0].minuten_angenommen, true, 'die Marke übersteht das Zusammenfassen');
  const v = validateRezept(rezeptEingabe({ ...neu, therapie_bereich: 'stimme', diagnosegruppe: 'SP1', heilmittel_items: gespeichert }, { ausstellungsdatum: '2026-09-01' }, '1980-01-01'));
  assert.ok(texte(/** @type {any} */ (v).hinweise).includes(LOGO_TEXT.zeitAngenommen));

  // Ändern ohne Zeilen: die Marke bleibt, bis die Praxis eine andere Position wählt.
  const alt = { therapie_bereich: 'stimme', rezeptart: 'kassen', heilmittel_items: gespeichert };
  assert.ok(/** @type {any} */ (mitLogoZeiten({ heilmittel_position: EINZEL_30, heilmittel: 'X', anzahl_einheiten: 10 }, alt)).heilmittel_items);
  assert.equal(/** @type {any} */ (mitLogoZeiten({ heilmittel_position: EINZEL_45, heilmittel: 'X', anzahl_einheiten: 10 }, alt)).heilmittel_items, undefined);
  // Eine Gruppe ohne Zeit bekommt nie eine Position.
  const gruppe = mitLogoZeiten({ ...basis, heilmittel: 'Sprachtherapie Gruppe' });
  assert.equal(gruppe.heilmittel_position, null);
  assert.equal(/** @type {any} */ (gruppe).heilmittel_items, undefined);
});

test('Fall 10: der Kopf trägt die Position der ersten Zeile', () => {
  const r = mitLogoZeiten({ therapiebereich: 'logo', heilmittel_position: '33104', heilmittel_items: [zeile('X3103', 5), zeile(EINZEL_30, 5)] });
  assert.equal(r.heilmittel_position, 'X3103');
});

test('Fall 29 bis 31: andere Bereiche, Privat und Blanko bleiben, wie sie sind', () => {
  for (const r of [
    { therapiebereich: 'physio', heilmittel: 'Gruppentherapie', heilmittel_position: null, anzahl_einheiten: 6 },
    { therapiebereich: 'ergo', heilmittel: 'Einzeltherapie', heilmittel_position: '54102', heilmittel_items: [zeile('54102', 5, { minuten_angenommen: true })] },
    { therapiebereich: 'podo', heilmittel: 'x', heilmittel_position: '78010' },
    { therapiebereich: 'logo', rezeptart: 'privat', heilmittel: 'Sprachtherapie', heilmittel_position: null, anzahl_einheiten: 6 },
    { therapiebereich: 'logo', is_blanko: true, heilmittel: 'Sprachtherapie', heilmittel_position: null },
  ]) assert.equal(mitLogoZeiten(r), r);
  const ergo = pruefeHeilmittelItems([zeile('54102', 5, { minuten_angenommen: true })], { therapie_bereich: 'ergo' });
  assert.equal('minuten_angenommen' in /** @type {any} */ (ergo).items[0], false);
});

test('Fall 01, 03, 04, 05: bis zu drei verschiedene Heilmittel, nie dasselbe zweimal', () => {
  const pruefe = (/** @type {any[]} */ items) => pruefeHeilmittelItems(items, { therapie_bereich: 'stimme' });
  const zwei = pruefe([zeile(EINZEL_30, 5), zeile(EINZEL_45, 5)]);
  assert.equal(zwei.ok, true);
  assert.equal(/** @type {any} */ (zwei).summeEinheiten, 10);
  assert.equal(pruefe([zeile(EINZEL_45, 4), zeile('33224', 4), zeile(EINZEL_30, 2)]).ok, true);
  const vier = /** @type {any} */ (pruefe([zeile(EINZEL_30, 1), zeile(EINZEL_45, 1), zeile('33104', 1), zeile('33224', 1)]));
  assert.deepEqual([vier.status, vier.error], [422, LOGO_TEXT.zuViele]);
  for (const zweite of [EINZEL_45, 'X3103']) {
    const doppelt = /** @type {any} */ (pruefe([zeile(EINZEL_45, 5), zeile(zweite, 5)]));
    assert.equal(doppelt.status, 422);
    assert.match(doppelt.error, /nicht mehrfach/);
  }
  assert.match(/** @type {any} */ (pruefeHeilmittelItems([zeile('78010', 1), zeile('78030', 1)], { therapie_bereich: 'podo' })).error, /Mehrere vorrangige/);
});

const pruefeVo = (/** @type {Record<string, any>} */ r) => {
  const v = validateRezept(rezeptEingabe({ therapie_bereich: 'stimme', icd10: 'R47.0', diagnosegruppe: 'SP5', frequenz: '1-3x wöchentlich', leitsymptomatik: ['a'], anzahl_einheiten: 10, ...r },
    { ausstellungsdatum: '2026-09-01' }, '1980-01-01'));
  return { v: /** @type {any} */ (v), entwurf: entwurfStand({ proceedAnyway: false, validation: v }).entwurf };
};

test('Fall 02, 03: Einzel und Gruppe gemischt sind bei SP5 in Ordnung', () => {
  const { v, entwurf } = pruefeVo({ heilmittel_items: [zeile(EINZEL_45, 4), zeile('33224', 4), zeile(EINZEL_30, 2)], heilmittel_position: EINZEL_45 });
  assert.deepEqual(texte(v.warnings), []);
  assert.equal(entwurf, false);
});

test('Gruppe bei einer reinen Einzeldiagnose ist zu klären', () => {
  for (const dg of ['SF', 'SC', 'SPZ', 'SCZ', 'OFZ']) {
    const { v, entwurf } = pruefeVo({ diagnosegruppe: dg, heilmittel_items: [zeile(EINZEL_45, 5), zeile('33220', 5)] });
    assert.ok(texte(v.warnings).includes(nurEinzelText(dg)), dg);
    assert.equal(entwurf, true, dg);
  }
});

test('Fall 06: ergänzendes Heilmittel ist zu klären, kein Speicherstopp', () => {
  for (const extra of [{ ergaenzendes_heilmittel: 'Wärmetherapie' }, { ergaenzend_position: '33102' }, { anzahl_ergaenzend: 5 }]) {
    const { v, entwurf } = pruefeVo({ heilmittel: 'Sprachtherapie 45 Min', heilmittel_position: EINZEL_45, ...extra });
    assert.equal(v.ok, true);
    assert.ok(texte(v.warnings).includes(LOGO_TEXT.ergaenzend), JSON.stringify(extra));
    assert.equal(entwurf, true);
  }
});

test('Fehlende Menge einer Zeile, Gruppe ohne Zeit und Import ohne Zeit bleiben Entwurf', () => {
  const faelle = /** @type {[string, any][]} */ ([
    [LOGO_TEXT.mengeFehlt, { heilmittel_items: [zeile(EINZEL_45, 5), zeile(EINZEL_30, null)] }],
    [LOGO_TEXT.gruppeOhneZeit, { heilmittel_items: [zeile(EINZEL_45, 5), zeile(null, 5, { bezeichnung: 'Gruppentherapie' })] }],
    [LOGO_TEXT.zeitEinzel, { heilmittel: 'Sprachtherapie Einzel 20 Min' }],
    [LOGO_TEXT.zeitImport, { aus_import: true, heilmittel_items: [zeile(EINZEL_30, 10, { minuten_angenommen: true })] }],
  ]);
  for (const [meldung, r] of faelle) {
    if (r.heilmittel_items) assert.equal(pruefeHeilmittelItems(r.heilmittel_items, { therapie_bereich: 'stimme' }).ok, true, meldung);
    const { v, entwurf } = pruefeVo(r);
    assert.ok(texte(v.warnings).includes(meldung), meldung);
    assert.equal(entwurf, true, meldung);
  }
  // Die Gruppengröße steht nie auf der Verordnung: Hinweis, kein Entwurf.
  const g = pruefeVo({ heilmittel: 'Gruppentherapie 45 Min' });
  assert.ok(texte(g.v.hinweise).includes(LOGO_TEXT.gruppenGroesse));
  assert.equal(g.entwurf, false);
});

test('Fall 18, 19: ungerade Doppelbehandlung ist ein Hinweis, zwei am Tag gehen nur doppelt oder bei ST3', () => {
  const h = texte(pruefeLogoZeilen({ heilmittelItems: [zeile(EINZEL_45, 5, { doppelbehandlung: true }), zeile(EINZEL_30, 4)] }).hinweise);
  assert.ok(h.includes('Doppelbehandlung mit 5 Einheiten: 2 doppelte Termine und 1 einfacher Termin.'));
  assert.ok(h.includes(LOGO_TEXT.empfang));
  assert.equal(mehrereAmTag({ diagnosegruppe: 'SP1' }), false);
  assert.equal(mehrereAmTag({ diagnosegruppe: 'ST3' }), true);
  assert.equal(mehrereAmTag({ diagnosegruppe: 'SP1', doppelbehandlung: true }), true);
});
