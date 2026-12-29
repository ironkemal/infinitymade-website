/**
 * Ergo-Befund im Rahmen von physio-befund.js: Bereichsfilter, Mandant, HTML-Maskierung.
 * Ausführung: node --test module/ergo-befund.test.js
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { befundBereich, ordneBefunde, ladeBefundStand } from './physio-befund.js';
import { fachbereichAusVerordnung } from './anamnese-formulare.js';
import { neuerErgoZustand, baueErgoDaten } from './ergo-befund-logik.js';
import { ergoFormularHtml, ergoLeseHtml, ergoDruckHtml } from './ergo-befund-ansicht.js';

describe('Zuordnung Verordnung/Praxis → Fachbereich', () => {
  for (const [rxBereich, sektor, soll] of [
    ['ergo', 'physiotherapy', 'ergo'], ['physio', 'ergotherapie', 'physio'], ['stimme', 'praxis', 'logo'],
    ['podo', 'praxis', 'podo'], [null, 'ergotherapie', 'ergo'], [null, 'physiotherapy', 'physio'], [null, 'praxis', 'physio'],
  ]) {
    it(`${rxBereich ?? '—'} / ${sektor} → ${soll}`, () => {
      assert.equal(fachbereichAusVerordnung(rxBereich ? { therapie_bereich: rxBereich } : null, sektor), soll);
    });
  }

  it('Bereiche ohne eigene Vorlage (Logo, Podo) nutzen weiter die Physio-Vorlage', () => {
    assert.equal(befundBereich({ therapie_bereich: 'stimme' }, 'logopaedie'), 'physio');
    assert.equal(befundBereich(null, 'podologie'), 'physio');
    assert.equal(befundBereich({ therapie_bereich: 'ergo' }, 'praxis'), 'ergo');
  });
});

describe('ordneBefunde', () => {
  const rxs = [{ id: 'rx-e', therapie_bereich: 'ergo' }, { id: 'rx-p', therapie_bereich: 'physio' }];
  const b = (id, fachbereich, prescription_id = null) => ({ id, fachbereich, prescription_id });

  it('trennt nach Bereich; ohne Kennzeichen ist Physio', () => {
    const r = ordneBefunde([b('1', 'ergo', 'rx-e'), b('2', undefined, 'rx-p'), b('3', 'physio')], rxs, 'physiotherapy');
    assert.deepEqual(r.map((x) => [x.id, x.ansicht, x.alt]), [['1', 'ergo', false], ['2', 'physio', false], ['3', 'physio', false]]);
  });

  it('Physio-Vorlage an einer Ergo-Verordnung steht als alter Befund in der Ergo-Ansicht', () => {
    const [x] = ordneBefunde([b('1', 'physio', 'rx-e')], rxs, 'physiotherapy');
    assert.equal(x.ansicht, 'ergo');
    assert.equal(x.alt, true);
  });

  it('ohne Verordnung entscheidet in der Ergo-Praxis der Praxissektor', () => {
    const [x] = ordneBefunde([b('1', 'physio')], rxs, 'ergotherapie');
    assert.deepEqual([x.ansicht, x.alt], ['ergo', true]);
  });
});

/** Attrappe, die jede Abfrage mit ihren Filtern mitschreibt. */
function attrappe(tabellen) {
  const abfragen = [];
  return {
    abfragen,
    from(table) {
      const filter = [];
      abfragen.push({ table, filter });
      const kette = {
        select: () => kette,
        eq: (k, v) => { filter.push([k, v]); return kette; },
        in: () => kette, is: () => kette, order: () => kette,
        then: (ok, nein) => Promise.resolve({ data: tabellen[table] || [], error: null }).then(ok, nein),
      };
      return kette;
    },
  };
}

describe('Mandant', () => {
  it('jede Abfrage des Befund-Reiters trägt owner_id', async () => {
    const supabase = attrappe({
      physio_befunde: [{ id: 'b1', fachbereich: 'ergo', befundart: 'erst' }],
      prescriptions: [{ id: 'rx', therapie_bereich: 'ergo', status: 'confirmed' }],
      messreihen: [],
    });
    const stand = await ladeBefundStand(supabase, { ownerId: 'praxis-1', leadId: 'pat-1' });
    assert.equal(stand.befunde.length, 1);
    assert.deepEqual(supabase.abfragen.map((a) => a.table).sort(), ['messreihen', 'physio_befunde', 'prescriptions']);
    for (const a of supabase.abfragen) {
      assert.ok(a.filter.some(([k, v]) => k === 'owner_id' && v === 'praxis-1'), `${a.table} ohne owner_id`);
    }
  });

  it('ein Abfragefehler wird geworfen, nie als „keine Befunde“ angezeigt', async () => {
    const supabase = { from: () => { const k = { select: () => k, eq: () => k, in: () => k, is: () => k, order: () => k, then: (ok) => ok({ data: null, error: { message: 'kaputt' } }) }; return k; } };
    await assert.rejects(ladeBefundStand(supabase, { ownerId: 'o', leadId: 'l' }));
  });
});

const BOESE = '<img src=x onerror=alert(1)>"\'';

/** Stand, in dem jeder Freitext Schadcode trägt. */
function boeserZustand() {
  const s = neuerErgoZustand({ befundart: 'zwischen', datum: '2026-12-24' });
  s.anliegen = BOESE;
  s.probleme[0] = { betaetigung: BOESE, bereich: 'freizeit', hilfe: 'anleitung', selbsteinschaetzung: 5, uebernommen: true };
  s.ziele[0] = { text: BOESE, bis: BOESE, stand: 'offen', uebernommen: true };
  s.therapieplan = { massnahme: BOESE, frequenz: BOESE, sozialform: 'einzel', besprochen_am: BOESE };
  s.umfeld = BOESE;
  s.bloecke = { hand: true, neuro: true, psyche: true };
  s.hand.gelenkwerte = [{ gelenk: BOESE, wert: BOESE }];
  s.psyche.text = BOESE;
  s.tests = [{ verfahren: BOESE, datum: BOESE, wert: BOESE, einordnung: BOESE }];
  return s;
}

const roh = (html) => assert.ok(!html.includes('<img'), 'Freitext steht unmaskiert im HTML');

describe('HTML-Maskierung', () => {
  it('Formular', () => roh(ergoFormularHtml(boeserZustand())));
  it('Lesemodus', () => roh(ergoLeseHtml(baueErgoDaten(boeserZustand()))));
  it('Lesemodus mit fremden Werten in Auswahlfeldern', () => {
    const d = baueErgoDaten(boeserZustand());
    d.probleme[0].bereich = BOESE; d.probleme[0].hilfe = BOESE; d.probleme[0].selbsteinschaetzung = BOESE;
    d.ziele[0].stand = BOESE; d.therapieplan.sozialform = BOESE;
    d.hand.dominanz = BOESE; d.hand.schmerz = BOESE; d.hand.kraft = BOESE; d.neuro.tonus = BOESE;
    roh(ergoLeseHtml(d));
  });
  it('Druckbogen mit Patientenname', () => roh(ergoDruckHtml({ daten: baueErgoDaten(boeserZustand()), titel: BOESE, patient: BOESE, kopf: [BOESE] })));
});

describe('Ergo spricht nicht Physio', () => {
  it('Formular und Lesemodus ohne Messreihen, Körperkarte, ROM, MFT, VAS, NRS, COPM-Doppelskala', () => {
    const s = neuerErgoZustand({ datum: '2026-12-24' });
    s.bloecke = { hand: true, neuro: true, psyche: true };
    const html = ergoFormularHtml(s) + ergoLeseHtml(baueErgoDaten(s));
    assert.doesNotMatch(html, /\b(ROM|MFT|VAS|NRS|Neutral-Null|Körperkarte|Messreihe|Palpation)\b/);
    assert.match(html, /Selbsteinschätzung/);
    assert.match(html, /nicht geprüft/);
  });
});

describe('Druckbogen: Kopf der Praxis (Korrektur E4b)', () => {
  const daten = () => baueErgoDaten(neuerErgoZustand({ befundart: 'erst', datum: '2026-12-24' }));
  const bogen = (mehr) => ergoDruckHtml({ daten: daten(), titel: 'Ergotherapeutischer Befund', patient: 'Erika Erfunden', ...mehr });

  it('nennt Praxis mit Anschrift, Behandelnde, Befunddatum, Druckdatum und zählt Seiten', () => {
    const html = bogen({
      praxis: { name: 'Praxis Muster', strasse: 'Beispielweg 7', ort: '12345 Musterstadt' },
      befundDatum: '2026-12-24', behandler: 'Berta Beispiel', gedrucktAm: '2026-12-27',
    });
    for (const t of [/Praxis Muster/, /Beispielweg 7, 12345 Musterstadt/, /Behandelt von/, /Berta Beispiel/,
      /Befunddatum<\/dt><dd>24\.12\.2026/, /Gedruckt am<\/dt><dd>27\.12\.2026/, /counter\(page\)/, /counter\(pages\)/]) assert.match(html, t);
  });

  it('lässt fehlende Angaben ganz weg, ohne leere Beschriftung', () => {
    const html = bogen({ praxis: { name: '', strasse: '', ort: '' }, befundDatum: '', behandler: '', gedrucktAm: '' });
    assert.doesNotMatch(html, /Behandelt von|Befunddatum|Gedruckt am|<header|<dd><\/dd>/);
  });

  it('maskiert Praxis und Behandelnde', () => {
    const html = bogen({ praxis: { name: '<img src=x>', strasse: '<i>', ort: '<b>' }, behandler: '<u>x</u>' });
    assert.doesNotMatch(html, /<img|<i>|<b>|<u>/);
  });
});
