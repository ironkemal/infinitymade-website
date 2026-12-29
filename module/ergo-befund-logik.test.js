/**
 * Ergo-Befund: reine Logik (Vorgabe „nicht geprüft“, Pflichtfelder, Blockwahl, Übernahme, Daten).
 * Ausführung: node --test module/ergo-befund-logik.test.js
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BLOECKE, NICHT_GEPRUEFT } from './ergo-befund-katalog.js';
import {
  neuerErgoZustand, blockWahl, verordnungsVorgaben, wendeVerordnungAn,
  uebernehmeVonErgoVorbefund, alleUnauffaellig, validiereErgo, baueErgoDaten,
} from './ergo-befund-logik.js';

const rx = (diagnosegruppe, extra = {}) => ({ id: 'rx', therapie_bereich: 'ergo', diagnosegruppe, ...extra });

/** Ausgefüllter Pflichtstand. */
function vollstaendig() {
  const s = neuerErgoZustand({ datum: '2026-12-24' });
  s.anliegen = 'Möchte wieder selbst frühstücken';
  s.probleme[0].betaetigung = 'Brot schmieren';
  s.ziele[0].text = 'Brot selbst schmieren';
  s.therapieplan.massnahme = 'Motorisch-funktionelle Behandlung';
  return s;
}

describe('Vorgabe „nicht geprüft“', () => {
  it('jedes Skalenfeld aller Blöcke beginnt ungeprüft, nie unauffällig', () => {
    const s = neuerErgoZustand({ datum: '2026-12-24' });
    for (const block of BLOECKE) {
      for (const feld of block.skala) assert.equal(s[block.id][feld.id], NICHT_GEPRUEFT, `${block.id}.${feld.id}`);
    }
    assert.equal(s.neuro.tonus, null);
    assert.equal(s.hand.schmerz, null);
  });

  it('„alles unauffällig“ füllt nur noch nicht geprüfte Felder des Blocks', () => {
    const s = neuerErgoZustand({ datum: '2026-12-24' });
    s.neuro.koordination = 'deutlich';
    s.neuro.tonus = 'erhoeht';
    alleUnauffaellig(s, 'neuro');
    assert.equal(s.neuro.koordination, 'deutlich');
    assert.equal(s.neuro.tonus, 'erhoeht');
    assert.equal(s.neuro.gleichgewicht, 'unauffaellig');
    assert.equal(s.psyche.antrieb, NICHT_GEPRUEFT, 'andere Blöcke bleiben unberührt');
    assert.equal(s.hand.schmerz, null, 'Zahlenwerte werden nie erfunden');
  });
});

describe('Blockwahl nach Diagnosegruppe', () => {
  for (const [dg, hand, neuro, psyche] of [
    ['SB1', true, false, false], ['SB3', true, false, false],
    ['EN1', false, true, false], ['EN3', false, true, false],
    ['PS2', false, false, true], ['ps4', false, false, true],
    ['', false, false, false], ['WS', false, false, false],
  ]) {
    it(`${dg || '(leer)'}`, () => assert.deepEqual(blockWahl(dg), { hand, neuro, psyche }));
  }

  it('Wechsel der Verordnung wählt neu, solange niemand selbst geschaltet hat', () => {
    const s = neuerErgoZustand({ datum: '2026-12-24', verordnung: rx('SB1') });
    assert.equal(s.bloecke.hand, true);
    wendeVerordnungAn(s, rx('EN1'));
    assert.deepEqual(s.bloecke, { hand: false, neuro: true, psyche: false });
    s.angefasst.bloecke = true;
    s.bloecke.psyche = true;
    wendeVerordnungAn(s, rx('SB1'));
    assert.deepEqual(s.bloecke, { hand: false, neuro: true, psyche: true });
  });
});

describe('Therapieplan aus der Verordnung', () => {
  it('übernimmt Heilmittel, Frequenz und Einzel/Gruppe', () => {
    assert.deepEqual(
      verordnungsVorgaben(rx('EN1', { heilmittel: 'Motorisch-funktionelle Behandlung: Einzelbehandlung', frequenz: '1-2x pro Woche' })),
      { massnahme: 'Motorisch-funktionelle Behandlung: Einzelbehandlung', frequenz: '1-2x pro Woche', sozialform: 'einzel' },
    );
    assert.equal(verordnungsVorgaben(rx('PS1', { heilmittel: 'Psychisch-funktionelle Behandlung: Gruppe' })).sozialform, 'gruppe');
    assert.deepEqual(verordnungsVorgaben(null), { massnahme: '', frequenz: '', sozialform: null });
  });

  it('überschreibt keine eigene Eingabe', () => {
    const s = neuerErgoZustand({ datum: '2026-12-24', verordnung: rx('EN1', { heilmittel: 'A' }) });
    s.therapieplan.massnahme = 'eigene Maßnahme';
    s.angefasst.therapieplan = true;
    wendeVerordnungAn(s, rx('EN1', { heilmittel: 'B' }));
    assert.equal(s.therapieplan.massnahme, 'eigene Maßnahme');
  });
});

describe('Pflichtfelder', () => {
  it('ein vollständiger Stand ist gültig', () => {
    assert.deepEqual(validiereErgo(vollstaendig()), { ok: true, fehler: [], ziel: null });
  });

  it('nennt alles Fehlende im Klartext und zeigt auf das erste Feld', () => {
    const s = neuerErgoZustand({ datum: '' });
    s.befundart = '';
    const p = validiereErgo(s);
    assert.equal(p.ok, false);
    const text = p.fehler.join('\n');
    for (const wort of ['Befundart', 'Datum', 'Anliegen', 'Betätigungsproblem', 'Ziel', 'Therapieplan']) assert.match(text, new RegExp(wort));
    assert.equal(p.ziel, '#pdInpDatum');
  });

  for (const [name, leere, ziel] of [
    ['Anliegen', (s) => { s.anliegen = '  '; }, '#ergoAnliegen'],
    ['Betätigungsproblem', (s) => { s.probleme[0].betaetigung = ''; }, '#ergoProblemText0'],
    ['Ziel', (s) => { s.ziele[0].text = ''; }, '#ergoZielText0'],
    ['Therapieplan', (s) => { s.therapieplan.massnahme = ''; }, '#ergoPlanMassnahme'],
  ]) {
    it(`fehlt nur ${name}`, () => {
      const s = vollstaendig();
      leere(s);
      const p = validiereErgo(s);
      assert.equal(p.fehler.length, 1);
      assert.match(p.fehler[0], new RegExp(name));
      assert.equal(p.ziel, ziel);
    });
  }

  it('halb ausgefüllte Zeilen gehen nicht still verloren', () => {
    const s = vollstaendig();
    s.probleme.push({ betaetigung: '', bereich: 'freizeit', hilfe: null, selbsteinschaetzung: null, uebernommen: false });
    s.ziele.push({ text: '', bis: '2027-01-01', stand: null, uebernommen: false });
    s.tests[0].wert = '12';
    const p = validiereErgo(s);
    assert.equal(p.fehler.length, 3);
    assert.match(p.fehler[0], /Betätigungsproblem 2/);
    assert.match(p.fehler[1], /Ziel 2/);
    assert.match(p.fehler[2], /Testergebnis 1/);
  });
});

describe('Übernahme in Zwischen- und Abschlussbefund', () => {
  const vorDaten = {
    anliegen: 'alt',
    probleme: [{ betaetigung: 'Anziehen', bereich: 'selbstversorgung', hilfe: 'teilweise', selbsteinschaetzung: 3 }],
    ziele: [{ text: 'Jacke schließen', bis: '2027-01-15', stand: 'teilweise' }],
    bloecke: ['neuro'],
    neuro: { koordination: 'deutlich', tonus: 'erhoeht' },
    umfeld: 'Treppe',
    tests: [{ verfahren: 'COPM', datum: '2026-10-01', wert: '4', einordnung: 'x' }],
  };

  it('übernimmt Ziele und Probleme mit Kennzeichnung, keine Wertungen', () => {
    const s = uebernehmeVonErgoVorbefund({ befundart: 'zwischen', datum: '2026-12-24', vorDaten });
    assert.equal(s.befundart, 'zwischen');
    assert.deepEqual(s.probleme, [{ betaetigung: 'Anziehen', bereich: 'selbstversorgung', hilfe: null, selbsteinschaetzung: null, uebernommen: true }]);
    assert.deepEqual(s.ziele, [{ text: 'Jacke schließen', bis: '2027-01-15', stand: null, uebernommen: true }]);
    assert.equal(s.anliegen, '');
    assert.equal(s.umfeld, '');
    assert.equal(s.neuro.koordination, NICHT_GEPRUEFT);
    assert.equal(s.neuro.tonus, null);
    assert.equal(s.tests[0].wert, '');
    assert.equal(s.bloecke.neuro, true, 'der zuletzt genutzte Block bleibt zugeschaltet');
  });

  it('Vorbefund ohne Inhalt ergibt leere Startzeilen', () => {
    const s = uebernehmeVonErgoVorbefund({ befundart: 'abschluss', datum: '2026-12-24', vorDaten: {} });
    assert.equal(s.probleme.length, 1);
    assert.equal(s.ziele.length, 1);
    assert.equal(s.probleme[0].uebernommen, false);
  });
});

describe('baueErgoDaten', () => {
  it('speichert nur gefüllte Zeilen und zugeschaltete Blöcke', () => {
    const s = vollstaendig();
    s.probleme.push({ betaetigung: ' ', bereich: null, hilfe: null, selbsteinschaetzung: null, uebernommen: false });
    s.bloecke.hand = true;
    s.hand.kraft = 'leicht';
    s.hand.schmerz = 4;
    s.hand.gelenkwerte = [{ gelenk: 'Daumen', wert: '30°' }, { gelenk: '', wert: '' }];
    s.psyche.antrieb = 'leicht'; // Block nicht zugeschaltet
    const d = baueErgoDaten(s);
    assert.equal(d.probleme.length, 1);
    assert.deepEqual(d.bloecke, ['hand']);
    assert.equal(d.hand.kraft, 'leicht');
    assert.equal(d.hand.sensibilitaet, NICHT_GEPRUEFT);
    assert.deepEqual(d.hand.gelenkwerte, [{ gelenk: 'Daumen', wert: '30°' }]);
    assert.equal('psyche' in d, false);
    assert.equal('neuro' in d, false);
    assert.deepEqual(d.tests, []);
  });

  it('liefert dem Bericht Ziele, Betätigungsprobleme und Maßnahme — keine Messwerte', () => {
    const s = vollstaendig();
    s.ziele[0].stand = 'erreicht';
    const d = baueErgoDaten(s);
    assert.deepEqual(d.bericht, {
      betaetigungsprobleme: ['Brot schmieren'],
      ziele: [{ text: 'Brot selbst schmieren', erreicht: 'erreicht' }],
      massnahmen: ['Motorisch-funktionelle Behandlung'],
    });
    assert.equal('regionen' in d, false);
  });
});
