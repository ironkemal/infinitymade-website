// Anamnese Logopädie Fassung 2 (S9): Kind und Erwachsene, Hören nur einmal, Fassung 1 geht nicht verloren.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from './anamnese-formulare.js';
import { formHtml, merkeAntworten, rohAusRow } from './anamnese.js';
import { vorlageFuerNeu, kurzZeilen, vergleicheFassungen, NICHT_ERFASST } from './anamnese-verlauf.js';

const logo = F.FORMULARE.logo;
const ids = (art) => F.fuerArt(logo, art).felder.map((f) => f.id);
const label = (art, id) => F.fuerArt(logo, art).felder.find((f) => f.id === id)?.label;
const optionen = (art, id) => F.fuerArt(logo, art).felder.find((f) => f.id === id)?.optionen.map((o) => o.l);
const V1 = { id: 'v1', form_version: 1, version: 1, arzt_name: 'Dr. Erfunden', felder: { hauptanliegen: 'Heiserkeit', vorerkrankungen: 'Asthma', medikamente: 'Erfundin', allergien: 'Latex', einschraenkungen: 'Treppe',
  bereiche: ['stimme', 'schlucken'], hoerstatus: 'eingeschraenkt', hoergeraet: 'ja', muttersprache: 'Türkisch', bemerkungen: 'ruhig' } };

test('Fassung 2 ist abgestimmt, kennt Kind und Erwachsene und behält Fassung 1', () => {
  assert.equal(logo.version, 2); assert.equal(logo.entwurf, false);
  assert.deepEqual(logo.arten, F.FORMULARARTEN); assert.equal(logo.frueher.version, 1); assert.equal(logo.frueher.entwurf, true);
  assert.equal(F.defFuerRow(logo, V1), logo.frueher);
});

test('Kern-, Ärzte- und gemeinsame Felder stehen in beiden Bögen', () => {
  for (const art of ['kind', 'erwachsen']) for (const id of ['hauptanliegen', 'seit', 'hoerstatus', 'hoerhilfe', 'fruehere_therapie', 'fruehere_therapie_text', 'vorerkrankungen', 'medikamente', 'allergien', 'einschraenkungen', 'hausarzt', 'bemerkungen']) {
    assert.ok(ids(art).includes(id), `${art}: ${id}`);
    assert.equal(ids(art).filter((x) => x === id).length, 1, `${art}: ${id} einmal`);
  }
  assert.equal(label('kind', 'hauptanliegen'), 'Anlass / Sorge in eigenen Worten');
});

test('Hören wird nur einmal erfasst: ein Status, eine Hörhilfe', () => {
  for (const art of ['kind', 'erwachsen']) {
    assert.equal(F.fuerArt(logo, art).felder.filter((f) => /h(oe|ö)r/i.test(`${f.id} ${f.label}`)).length, 2, art);
    assert.deepEqual(optionen(art, 'hoerstatus'), ['unauffällig', 'eingeschränkt', 'unbekannt']);
    assert.deepEqual(optionen(art, 'hoerhilfe'), ['keine', 'Hörgerät', 'Cochlea-Implantat']);
  }
});

test('Eigene Felder je Art', () => {
  const nurKind = ['erste_woerter', 'erste_saetze', 'deutsch_seit', 'dolmetscher', 'einrichtung', 'gewohnheiten'];
  const nurErw = ['ursache', 'ursache_datum', 'beruf', 'wohnen', 'schlucken_auffaellig', 'lungenentzuendung'];
  assert.deepEqual(nurKind.filter((id) => !ids('kind').includes(id) || ids('erwachsen').includes(id)), []);
  assert.deepEqual(nurErw.filter((id) => !ids('erwachsen').includes(id) || ids('kind').includes(id)), []);
  assert.equal(label('kind', 'muttersprache'), 'Familiensprachen'); assert.equal(label('erwachsen', 'muttersprache'), 'Muttersprache, weitere Sprachen');
  assert.deepEqual(optionen('kind', 'erste_woerter'), ['bis 18 Monate', 'später', 'unbekannt']);
  assert.deepEqual(optionen('kind', 'erste_saetze'), ['bis 30 Monate', 'später', 'unbekannt']);
  assert.deepEqual(optionen('erwachsen', 'wohnen'), ['allein', 'mit Angehörigen', 'Heim']);
});

test('Nur der Anlass ist Pflicht (Abnahmefall 02)', () => {
  assert.deepEqual(F.validiere(logo, { hauptanliegen: 'x' }).map((f) => f.id), ['formularart']);
  for (const art of ['kind', 'erwachsen']) {
    assert.deepEqual(F.validiere(logo, { formularart: art }).map((f) => f.id), ['hauptanliegen']);
    assert.deepEqual(F.validiere(logo, { formularart: art, hauptanliegen: '   ' }).map((f) => f.id), ['hauptanliegen']);
    assert.deepEqual(F.validiere(logo, { formularart: art, hauptanliegen: 'Aussprache' }), []);
    assert.deepEqual(F.validiere(logo, { formularart: art, hauptanliegen: 'x', fruehere_therapie: 'ja', ursache: 'y' }), [], 'auch Unterfelder nie Pflicht');
  }
});

test('Speichern: Fassung 2 mit Art, Anlass in der festen Spalte, verborgene Unterfelder fallen weg', () => {
  const { felder, spalten } = F.antwortAusForm(logo, { formularart: 'erwachsen', hauptanliegen: 'Heiser', fruehere_therapie: 'nein', fruehere_therapie_text: 'alt', ursache: '', ursache_datum: '2026-01-01', erste_woerter: 'spaeter' });
  assert.equal(felder.formularart, 'erwachsen'); assert.equal(spalten.hauptbeschwerde, 'Heiser');
  for (const id of ['fruehere_therapie_text', 'ursache_datum', 'erste_woerter']) assert.equal(id in felder, false, id);
  assert.equal(F.baueInsert({ def: logo, felder, spalten }).form_version, 2);
});

test('Umschalten verliert keine Eingabe', () => {
  const kind = F.fuerArt(logo, 'kind'); const erw = F.fuerArt(logo, 'erwachsen');
  let werte = merkeAntworten(kind, { hauptanliegen: 'Aussprache', muttersprache: 'Türkisch', hoerhilfe: 'ci', dolmetscher: 'ja', gewohnheiten: ['ohrinfekte'] }, {});
  werte = merkeAntworten(erw, { hauptanliegen: 'Aussprache', muttersprache: 'Türkisch', hoerhilfe: 'ci', beruf: 'Lehrer' }, werte);
  werte = merkeAntworten(kind, { hauptanliegen: 'Aussprache', muttersprache: 'Türkisch', hoerhilfe: 'ci', dolmetscher: 'ja', gewohnheiten: ['ohrinfekte'] }, werte);
  assert.deepEqual([werte.beruf, werte.dolmetscher, werte.hoerhilfe, werte.gewohnheiten, werte.muttersprache], ['Lehrer', 'ja', 'ci', ['ohrinfekte'], 'Türkisch']);
});

test('Bogen: ohne Geburtsdatum erst die Auswahl, kein Entwurfshinweis, Kiosk zeigt dieselben Felder', () => {
  const ohne = formHtml(logo, { art: null }); assert.match(ohne, /value="kind"/); assert.doesNotMatch(ohne, /data-anf-feld="hauptanliegen"/);
  for (const art of ['kind', 'erwachsen']) {
    const felder = (h) => [...h.matchAll(/data-anf-feld="(\w+)"/g)].map((m) => m[1]);
    assert.doesNotMatch(formHtml(logo, { art }), /Entwurf/);
    assert.deepEqual(felder(formHtml(logo, { art, kiosk: true })), felder(formHtml(logo, { art })));
  }
});

test('Aus Fassung 1 geht nichts verloren und nichts wird geraten', () => {
  const kopie = JSON.stringify(V1); const neu = vorlageFuerNeu(logo, V1);
  assert.equal(neu.felder.hauptanliegen, undefined);
  for (const id of ['vorerkrankungen', 'medikamente', 'allergien', 'einschraenkungen', 'hoerstatus', 'muttersprache']) assert.equal(neu.felder[id], V1.felder[id], id);
  assert.equal(neu.felder.hoerhilfe, 'hoergeraet'); assert.equal('hoergeraet' in neu.felder, false); assert.equal('bereiche' in neu.felder, false);
  assert.match(neu.felder.bemerkungen, /^ruhig\nBeschwerden betreffen: Stimme, Schlucken$/);
  assert.equal(JSON.stringify(V1), kopie, 'Original unverändert');
  for (const art of ['kind', 'erwachsen']) assert.equal(rohAusRow(F.fuerArt(logo, art), neu).muttersprache, 'Türkisch');
  // „Hörgerät: nein" sagt nichts über ein Cochlea-Implantat: nicht als „keine" eintragen.
  const nein = F.hebeAn(logo, { felder: { hoergeraet: 'nein' } });
  assert.equal(nein.felder.hoerhilfe, undefined); assert.equal(nein.felder.bemerkungen, 'Hörgerät: nein');
});

test('Übersicht und Vergleich lesen beide Fassungen', () => {
  for (const art of ['kind', 'erwachsen']) {
    const z = kurzZeilen(logo, { felder: { formularart: art, hauptanliegen: 'Aussprache', hoerstatus: 'eingeschraenkt' } });
    assert.ok(z.length <= 7); assert.equal(z[0].text, 'Aussprache'); assert.ok(z.some((x) => x.label === 'Hörstatus' && x.text === 'eingeschränkt'));
    assert.ok(z.some((x) => x.text === NICHT_ERFASST));
  }
  const d = vergleicheFassungen(logo, V1, { version: 2, felder: { formularart: 'erwachsen', hauptanliegen: 'Heiserkeit', hoerstatus: 'eingeschraenkt', hoerhilfe: 'hoergeraet' } });
  assert.ok(d.some((x) => x.label === 'Hörhilfe' && x.neu === 'Hörgerät')); assert.ok(d.some((x) => x.label === 'Hörgerät' && x.alt === 'ja'));
  assert.ok(!d.some((x) => x.id === 'hoerstatus'));
});
