import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FACHBEREICHE, normalizeBereich, fachbereichKanon, fachbereichAusSektor, fachbereichDerVerordnung,
  sektorDerVerordnung, therapieBereichFuer, abrechnungscodeFuerBereich, positionsnummerFuer, findeBereichPosition,
  fachbereichAusAbrechnungscode, gemeinsamerSektor,
} from './fachbereich.js';
import { PHYSIO_PREISFENSTER, findPosition, resolvePositionsnummer } from './physio_positions.js';
import { ERGO_PREISFENSTER } from './ergo_positions.js';
import { LOGO_PREISFENSTER } from './logo_positions.js';

test('jede Schreibweise der drei Tabellen führt auf denselben Fachbereich und zurück', () => {
  for (const [kanon, f] of Object.entries(FACHBEREICHE)) {
    for (const wert of [kanon, f.sektor, f.therapieBereich, f.anamnese, f.sektor.toUpperCase()]) {
      assert.equal(fachbereichKanon(wert), kanon, wert);
    }
    assert.equal(fachbereichAusSektor(f.sektor), kanon);
    assert.equal(therapieBereichFuer(f.sektor), f.therapieBereich);
  }
  assert.deepEqual(['stimme', 'logo', 'logopaedie'].map(fachbereichKanon), ['logo', 'logo', 'logo']);
  assert.equal(FACHBEREICHE.logo.therapieBereich, 'stimme');
  assert.equal(normalizeBereich('ernaehrung'), 'ernaehrung');
});

test('kein Fachbereich: leer und unbekannt', () => {
  for (const w of ['', null, undefined, 'praxis', 'massage', 'ernaehrung', 'xyz']) assert.equal(fachbereichKanon(w), null, String(w));
});

test('leerer Sektor und Altsektoren gelten als Physio, ein unbekannter Sektor wirft 422', () => {
  for (const s of ['', null, undefined, 'praxis', 'other', 'massage', 'spa', 'gym', 'beauty', 'barber', 'nails', 'tattoo']) {
    assert.equal(fachbereichAusSektor(s), 'physio', String(s));
  }
  for (const s of ['gaertnerei', 'ernaehrung']) {
    assert.throws(() => fachbereichAusSektor(s), { status: 422, code: 'FACHBEREICH_UNBEKANNT' }, s);
  }
});

test('Bereich der Verordnung geht vor, fehlt er, gilt der Sektor der Praxis', () => {
  assert.equal(fachbereichDerVerordnung({ therapie_bereich: 'stimme' }, 'physiotherapy'), 'logo');
  assert.equal(fachbereichDerVerordnung({ therapie_bereich: 'ergo' }, null), 'ergo');
  for (const leer of [null, undefined, '', '  ']) {
    assert.equal(fachbereichDerVerordnung({ therapie_bereich: leer }, 'ergotherapie'), 'ergo');
    assert.equal(fachbereichDerVerordnung({ therapie_bereich: leer }, 'logopaedie'), 'logo');
    assert.equal(fachbereichDerVerordnung({ therapie_bereich: leer }, 'praxis'), 'physio');
    assert.equal(fachbereichDerVerordnung({ therapie_bereich: leer }, null), 'physio');
  }
  assert.equal(fachbereichDerVerordnung(null, 'logopaedie'), 'logo');
  assert.throws(() => fachbereichDerVerordnung({ therapie_bereich: 'ernaehrung' }, 'physiotherapy'), { status: 422, code: 'FACHBEREICH_UNBEKANNT' });
});

test('sektorDerVerordnung reicht den Sektor unverändert durch, solange der Fachbereich passt', () => {
  for (const s of ['physiotherapy', 'praxis', null, undefined, 'massage']) {
    assert.equal(sektorDerVerordnung({ therapie_bereich: 'physio' }, s), s);
    assert.equal(sektorDerVerordnung({}, s), s);
  }
  assert.equal(sektorDerVerordnung({ therapie_bereich: 'stimme' }, 'logopaedie'), 'logopaedie');
  assert.equal(sektorDerVerordnung({ therapie_bereich: 'stimme' }, 'physiotherapy'), 'logopaedie');
  assert.equal(sektorDerVerordnung({ therapie_bereich: 'ergo' }, 'praxis'), 'ergotherapie');
});

test('Standard-Abrechnungscode je Bereich', () => {
  assert.equal(abrechnungscodeFuerBereich('physio'), '22');
  assert.equal(abrechnungscodeFuerBereich('ergo'), '26');
  assert.equal(abrechnungscodeFuerBereich('logo'), '23');
  assert.equal(abrechnungscodeFuerBereich('podo'), '71');
  assert.equal(abrechnungscodeFuerBereich('logo', { qualifikation: 'sprachheilpaedagoge' }), '24');
  assert.equal(abrechnungscodeFuerBereich('logo', { status: 'KH' }), '27');
});

test('Abrechnungscode → erste Ziffer der Positionsnummer', () => {
  for (const code of ['23', '24', '25']) assert.equal(positionsnummerFuer('logo', 'X3102', code), '33102');
  assert.equal(positionsnummerFuer('logo', 'X3102', '27'), '63102');
  assert.equal(positionsnummerFuer('logo', 'X3102', '28'), '83102');
  assert.equal(positionsnummerFuer('ergo', 'X4102', '26'), '54102');
  assert.equal(positionsnummerFuer('ergo', 'X4102', '27'), '64102');
  assert.equal(positionsnummerFuer('ergo', 'X4102', '28'), '84102');
  assert.equal(positionsnummerFuer('ergo', 'X4102'), '54102');
  assert.equal(positionsnummerFuer('logo', 'X3102'), '33102');
  assert.equal(positionsnummerFuer('ergo', '54102', '26'), '54102');
  for (const [b, c] of [['ergo', '22'], ['ergo', '23'], ['logo', '26'], ['logo', '22']]) {
    assert.throws(() => positionsnummerFuer(b, 'X4102', c), { status: 422, code: 'ABRECHNUNGSCODE_FALSCHER_BEREICH' }, b + c);
  }
  assert.throws(() => positionsnummerFuer('ergo', 'E', '26'), { status: 422, code: 'POSITIONSNUMMER_UNGUELTIG' });
});

test('Physio läuft unverändert über physio_positions.js', () => {
  assert.equal(positionsnummerFuer('physio', 'X0501', '21'), resolvePositionsnummer('X0501', '21'));
  assert.deepEqual(findeBereichPosition('physio', '20501', '22', '2026-08-10'), findPosition('20501', '22', '2026-08-10'));
  assert.throws(() => positionsnummerFuer('physio', 'X0501', '26'), /Unknown Heilmittel-Abrechnungscode/);
});

test('Suche: nur eigene Codes, nur eigene erste Ziffer', () => {
  const fenster = { physio: PHYSIO_PREISFENSTER, ergo: ERGO_PREISFENSTER, logo: LOGO_PREISFENSTER };
  for (const ziel of /** @type {const} */ (['ergo', 'logo'])) {
    for (const [quelle, liste] of Object.entries(fenster)) {
      for (const p of liste.at(-1)?.positionen || []) {
        assert.equal(!!findeBereichPosition(ziel, p.x, undefined, '2026-08-10'), quelle === ziel, `${p.x} in ${ziel}`);
      }
    }
  }
  assert.equal(findeBereichPosition('ergo', '24102', '26', '2026-08-10'), null);
  assert.equal(findeBereichPosition('logo', '53102', '23', '2026-08-10'), null);
  assert.equal(findeBereichPosition('ergo', '64102', '27', '2026-08-10')?.positionsnummer, '64102');
});

test('Tag vor dem ersten Fenster ist als ausserhalb markiert', () => {
  assert.equal(findeBereichPosition('ergo', 'X4102', '26', '2026-06-30')?.ausserhalb_preisfenster, true);
  assert.equal(findeBereichPosition('ergo', 'X4102', '26', '2026-07-01')?.ausserhalb_preisfenster, false);
});

test('Abrechnungscode einer Datei → Fachbereich, alte Ersatzwerte 41/31 bleiben lesbar', () => {
  for (const [code, bereich] of [['22', 'physio'], ['26', 'ergo'], ['23', 'logo'], ['24', 'logo'], ['25', 'logo'], ['71', 'podo'], ['72', 'podo'], ['41', 'ergo'], ['31', 'logo'], ['27', null], ['', null], [null, null]]) {
    assert.equal(fachbereichAusAbrechnungscode(code), bereich, String(code));
  }
});

test('eine Abrechnung hat einen Fachbereich', () => {
  assert.equal(gemeinsamerSektor([{ therapie_bereich: 'stimme' }, { therapie_bereich: null }], 'logopaedie'), 'logopaedie');
  assert.equal(gemeinsamerSektor([{ therapie_bereich: 'ergo' }], 'physiotherapy'), 'ergotherapie');
  assert.equal(gemeinsamerSektor([], 'praxis'), 'praxis');
  assert.throws(() => gemeinsamerSektor([{ therapie_bereich: 'ergo' }, { therapie_bereich: 'physio' }], 'praxis'), { status: 400, code: 'FACHBEREICH_GEMISCHT' });
});
