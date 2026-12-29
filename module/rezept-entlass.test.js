import test from 'node:test';
import assert from 'node:assert/strict';
import { entlassFelderAusFormular, entlassFeldHtml, merkmalZuAuswahl, entlassMaskeAktualisieren, verordnerHinweis, entlassNutzlastAusMaske } from './rezept-entlass.js';
import { entlassFelderAusRezept } from '../api-backend/lib/rezept-felder.js';

const an = { schemaAktiv: true };

test('Schema aus: keine Felder, kein HTML (Alt-Verhalten)', () => {
  assert.deepEqual(entlassFelderAusFormular({ auswahl: 'ja', datum: '2026-11-01' }), { ok: true, felder: {} });
  assert.equal(entlassFeldHtml({ entlassmanagement: true }), '');
});

test('Roundtrip: jedes Formularergebnis besteht die Serverprüfung', () => {
  for (const werte of [
    { auswahl: 'ja', datum: '2026-11-01' }, { auswahl: 'nein', datum: '' }, { auswahl: '', datum: '2026-11-01' },
  ]) {
    const r = entlassFelderAusFormular(werte, an);
    assert.equal(r.ok, true);
    assert.deepEqual(entlassFelderAusRezept(r.felder), r.felder);
  }
});

test('Ja ohne/mit kaputtem Datum und Blanko+Ja werden abgelehnt; ungeprüft bleibt null, nie false', () => {
  assert.equal(entlassFelderAusFormular({ auswahl: 'ja', datum: '' }, an).ok, false);
  assert.equal(entlassFelderAusFormular({ auswahl: 'ja', datum: '2026-13-45' }, an).ok, false);
  assert.equal(entlassFelderAusFormular({ auswahl: 'ja', datum: '2026-11-01' }, { ...an, istBlanko: true }).ok, false);
  assert.equal(entlassFelderAusFormular({ auswahl: '', datum: '' }, an).felder.entlassmanagement, null);
});

test('HTML: gespeicherter Stand wird abgebildet, Datum nur bei Ja aktiv', () => {
  assert.equal(merkmalZuAuswahl(null), '');
  assert.match(entlassFeldHtml({ entlassmanagement: true, entlassungsdatum: '2026-11-01' }, an), /value="2026-11-01"/);
  assert.match(entlassFeldHtml({ entlassmanagement: false }, an), /disabled/);
});

function fakeDoc() {
  const els = { rzEntlassWrap: { innerHTML: '', hidden: true, dataset: {} }, rzEntlass: { value: '', addEventListener() {} }, rzEntlassDatum: { value: '', disabled: true } };
  return { els, getElementById: id => els[id] ?? null };
}
const fakeDb = (antwort) => ({ from: () => {
  const q = { select: () => q, eq: () => q, maybeSingle: async () => antwort, limit: async () => antwort };
  return q;
} });

test('Maske: Schema fehlt (42703) -> versteckt, keine Felder in der Nutzlast', async () => {
  const d = fakeDoc();
  assert.equal(await entlassMaskeAktualisieren(d, fakeDb({ data: null, error: { code: '42703' } }), { bereich: 'physio' }), false);
  assert.equal(d.els.rzEntlassWrap.hidden, true);
  assert.deepEqual(entlassNutzlastAusMaske(d), {});
});

test('Maske: nur Physio; Podologie bleibt leer', async () => {
  const d = fakeDoc();
  assert.equal(await entlassMaskeAktualisieren(d, fakeDb({ data: [{}], error: null }), { bereich: 'podo' }), false);
  assert.equal(d.els.rzEntlassWrap.hidden, true);
});

test('Maske: Praxis-Sektor physiotherapy zaehlt als physio (erstes Oeffnen)', async () => {
  const d = fakeDoc();
  const ok = await entlassMaskeAktualisieren(d, fakeDb({ data: [], error: null }), { bereich: 'physiotherapy' });
  assert.equal(ok, true);
  assert.equal(d.els.rzEntlassWrap.hidden, false);
});

test('Maske: Bearbeiten laedt gespeicherten Stand; Nutzlast-Paar besteht die Serverpruefung', async () => {
  const d = fakeDoc();
  const ok = await entlassMaskeAktualisieren(d, fakeDb({ data: { entlassmanagement: true, entlassungsdatum: '2026-11-01' }, error: null }), { rxId: 'r1', bereich: 'physio' });
  assert.equal(ok, true);
  assert.equal(d.els.rzEntlassWrap.hidden, false);
  assert.match(d.els.rzEntlassWrap.innerHTML, /value="2026-11-01"/);
  // Markup-IDs muessen zu den getElementById-Abfragen passen (live-Fund 10.11.: rx* vs rz*)
  assert.match(d.els.rzEntlassWrap.innerHTML, /id="rzEntlass"/);
  assert.match(d.els.rzEntlassWrap.innerHTML, /id="rzEntlassDatum"/);
  d.els.rzEntlass.value = 'ja'; d.els.rzEntlassDatum.value = '2026-11-01';
  const felder = entlassNutzlastAusMaske(d);
  assert.deepEqual(entlassFelderAusRezept(felder), felder);
  d.els.rzEntlass.value = '';
  assert.deepEqual(entlassNutzlastAusMaske(d), { entlassmanagement: null, entlassungsdatum: null });
});

test('Nutzlast: Ja ohne Datum und Ja+Blanko werden unvollstaendig gesendet -> Server lehnt ab (kein stilles Speichern)', async () => {
  const d = fakeDoc();
  await entlassMaskeAktualisieren(d, fakeDb({ data: [{}], error: null }), { bereich: 'physio' });
  d.els.rzEntlass.value = 'ja';
  const f1 = entlassNutzlastAusMaske(d);
  assert.throws(() => entlassFelderAusRezept(f1), e => e.code === 'ENTLASSDATEN_UNGUELTIG');
  d.els.rzEntlassDatum.value = '2026-11-01';
  const f2 = entlassNutzlastAusMaske(d, { istBlanko: true });
  assert.throws(() => entlassFelderAusRezept(f2), e => e.code === 'ENTLASSDATEN_UNGUELTIG');
});

test('Veraltete Antwort (zweiter Aufruf gestartet) zeichnet nicht', async () => {
  const d = fakeDoc();
  let freigeben;
  const langsam = { from: () => { const q = { select: () => q, eq: () => q, maybeSingle: () => new Promise(r => { freigeben = () => r({ data: { entlassmanagement: false, entlassungsdatum: null }, error: null }); }), limit: async () => ({ data: [{}], error: null }) }; return q; } };
  const erste = entlassMaskeAktualisieren(d, langsam, { rxId: 'r1', bereich: 'physio' });
  await entlassMaskeAktualisieren(d, fakeDb({ data: [{}], error: null }), { bereich: 'physio' });
  freigeben();
  assert.equal(await erste, false);
});

test('Chip-Wechsel auf Podologie blendet den Block aus, zurueck auf Physio zeigt ihn wieder; Nutzlast bleibt leer', async () => {
  const d = fakeDoc();
  d.els.rzTherapieBereich = { value: 'physio' };
  let klick;
  d.addEventListener = (art, fn) => { if (art === 'click') klick = fn; };
  const chip = { closest: (sel) => (sel === '.m13-chk[data-th]' ? chip : null) };
  const db = fakeDb({ data: [{}], error: null });
  assert.equal(await entlassMaskeAktualisieren(d, db, { bereich: 'physio' }), true);
  assert.equal(d.els.rzEntlassWrap.dataset.entlassAktiv, '1');
  d.els.rzTherapieBereich.value = 'podo';
  klick({ target: chip });
  assert.equal(d.els.rzEntlassWrap.hidden, true);
  assert.equal(d.els.rzEntlassWrap.dataset.entlassAktiv, undefined);
  d.els.rzEntlassWrap.dataset.entlassAktiv = '1';
  assert.deepEqual(entlassNutzlastAusMaske(d), {});
  delete d.els.rzEntlassWrap.dataset.entlassAktiv;
  d.els.rzTherapieBereich.value = 'physio';
  klick({ target: chip });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(d.els.rzEntlassWrap.dataset.entlassAktiv, '1');
});

for (const bereich of ['ergo', 'ergotherapie', 'stimme', 'logo', 'logopaedie']) {
  test(`Maske: ${bereich} bekommt die Entlassfrage, Antwort geht in die Nutzlast`, async () => {
    const d = fakeDoc();
    assert.equal(await entlassMaskeAktualisieren(d, fakeDb({ data: [], error: null }), { bereich }), true);
    assert.equal(d.els.rzEntlassWrap.hidden, false);
    d.els.rzTherapieBereich = { value: bereich };
    d.els.rzEntlass.value = 'nein';
    assert.deepEqual(entlassNutzlastAusMaske(d), { entlassmanagement: false, entlassungsdatum: null });
    d.els.rzEntlass.value = '';
    assert.deepEqual(entlassNutzlastAusMaske(d), { entlassmanagement: null, entlassungsdatum: null });
  });
}

test('Hilfetext, kein stilles Nein, Entlassdatum vorbelegt, beide Fristen', async () => {
  const html = entlassFeldHtml({}, an);
  assert.match(html, /„Entlassmanagement“ aufgedruckt/);
  assert.match(html, /04 oder 14/);
  assert.match(html, /<option value="" selected>Nicht geprüft/);
  assert.match(entlassFeldHtml({ entlassmanagement: true, entlassungsdatum: '2026-12-28' }, an), /Beginn bis 04\.01\.2027.*letzte Behandlung bis 09\.01\.2027/);

  const d = fakeDoc();
  const hoerer = {};
  const fristen = { textContent: '' };
  d.els.rzEntlass.addEventListener = (art, fn) => { hoerer[art] = fn; };
  d.els.rzEntlassDatum.addEventListener = (art, fn) => { hoerer[`datum-${art}`] = fn; };
  d.els.rzAusstDate = { value: '2026-11-02' };
  d.els.rzEntlassFristen = fristen;
  await entlassMaskeAktualisieren(d, fakeDb({ data: [], error: null }), { bereich: 'ergo' });
  d.els.rzEntlass.value = 'ja';
  hoerer.change();
  assert.equal(d.els.rzEntlassDatum.value, '2026-11-02');
  assert.equal(d.els.rzEntlassDatum.disabled, false);
  assert.match(fristen.textContent, /09\.11\.2026.*14\.11\.2026/);
  d.els.rzEntlassDatum.value = '2026-11-05';
  hoerer['datum-input']();
  assert.match(fristen.textContent, /12\.11\.2026.*17\.11\.2026/);
  d.els.rzEntlass.value = 'nein';
  hoerer.change();
  assert.equal(d.els.rzEntlassDatum.value, '');
  assert.equal(fristen.textContent, '');
});

test('Verordnet von: Hinweise nur bei Kasse, zahnärztlich immer, psychotherapeutisch je Diagnosegruppe (E11b)', () => {
  assert.match(verordnerHinweis('zahnarzt'), /keine Ergotherapie/);
  assert.equal(verordnerHinweis('zahnarzt', { kasse: false }), '');
  for (const dg of ['PS1', 'PS4', 'EN1', '']) assert.equal(verordnerHinweis('psychotherapeut', { diagnosegruppe: dg, heilmittel: 'Hirnleistungstraining' }), '', dg);
  for (const dg of ['SB1', 'EN2', 'en3']) assert.match(verordnerHinweis('psychotherapeut', { diagnosegruppe: dg }), /PS1 bis PS4 und EN1/, dg);
  assert.match(verordnerHinweis('psychotherapeut', { diagnosegruppe: 'EN1', heilmittel: 'Motorisch-funktionelle Behandlung' }), /motorisch-funktionelle/);
  assert.equal(verordnerHinweis('arzt', { diagnosegruppe: 'SB1' }), '');
});

test('Verordnet von: sichtbar und in der Nutzlast nur bei Ergotherapie, gespeicherter Wert ist gewählt', async () => {
  const d = fakeDoc();
  d.els.rzVerordner = { value: 'psychotherapeut', dataset: {}, addEventListener() {} };
  await entlassMaskeAktualisieren(d, fakeDb({ data: { verordner_art: 'psychotherapeut' }, error: null }), { rxId: 'r1', bereich: 'ergo' });
  assert.match(d.els.rzEntlassWrap.innerHTML, /<option value="psychotherapeut" selected>/);
  assert.doesNotMatch(d.els.rzEntlassWrap.innerHTML, /rzVerordnerGruppe" hidden/);
  d.els.rzTherapieBereich = { value: 'ergo' };
  assert.equal(entlassNutzlastAusMaske(d).verordner_art, 'psychotherapeut');
  assert.match(d.els.rzEntlassWrap.innerHTML, /data-gesetzt="1"/);
  d.els.rzVerordner.value = '';
  assert.equal(entlassNutzlastAusMaske(d).verordner_art, null, 'gespeicherter Wert wird gelöscht');
  d.els.rzVerordner = { value: '', dataset: { gesetzt: '' }, addEventListener() {} };
  assert.equal('verordner_art' in entlassNutzlastAusMaske(d), false, 'nie angegeben: Feld bleibt unberührt');
  d.els.rzTherapieBereich.value = 'physio';
  assert.equal('verordner_art' in entlassNutzlastAusMaske(d), false);
  await entlassMaskeAktualisieren(d, fakeDb({ data: [{}], error: null }), { bereich: 'physio' });
  assert.match(d.els.rzEntlassWrap.innerHTML, /rzVerordnerGruppe" hidden/);
});
