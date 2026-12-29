import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ergoBerichtHtml, baueErgoAnfrage } from './ergo-bericht.js';
import { therapieberichteAufbereiten } from './ueberblick-listen.js';

test('ergoBerichtHtml: Ergo-Vorlage mit Befundzielen, Fortsetzung ja/nein, D-25-Hinweis ohne Kreuz, keine Preise', () => {
  const html = ergoBerichtHtml({
    patient: { name: 'Erika Muster', geburtsdatum: '1965-03-14' },
    arzt: { name: 'Dr. Test', email: 'arzt@example.invalid' },
    verordnung: {
      bereich: 'ergo', ausstellungsdatum: '2026-10-01', diagnosegruppe: 'SB1',
      icd: ['S52.50'], heilmittel: 'MFB Einzel', einheiten_verordnet: 10,
      bericht_angefordert: false, is_blanko: false,
    },
    behandlungen: [{ datum: '2026-10-05' }],
    befund_ziele: { befund_datum: '2026-10-05', ziele: [{ text: 'Brot schmieren', stand: 'teilweise' }] },
    angaben: {},
  });

  assert.match(html, /Brot schmieren/);
  assert.match(html, /teilweise/);
  assert.match(html, /Fortsetzung nötig/);
  assert.match(html, /Prognose/);
  assert.match(html, /Änderungsvorschläge/);
  // D-25 Hinweis wenn bericht_angefordert false
  assert.match(html, /Einvernehmen/);
  // Keine Preise im Text
  assert.doesNotMatch(html, /1,25|€|EUR/);
});

test('ergoBerichtHtml: Blanko-Bericht zeigt Unvollstaendig mit Klartext', () => {
  const html = ergoBerichtHtml({
    patient: { name: 'Erika Muster', geburtsdatum: '1965-03-14' },
    arzt: { name: 'Dr. Test' },
    verordnung: {
      bereich: 'ergo', ausstellungsdatum: '2026-10-01', diagnosegruppe: 'SB1',
      heilmittel: 'BLANKOVERORDNUNG', bericht_angefordert: true, is_blanko: true,
    },
    behandlungen: [],
    befund_ziele: null,
    angaben: {
      blanko_pflicht: {
        vollstaendig: false,
        status: 'unvollstaendig',
        fehlend: ['Zeitintervalle fehlen', 'Ergebnis der Behandlung fehlt'],
        ziel: '',
        ergebnis: '',
        heilmittel_termine: [],
        zeitintervalle: null,
        frequenz: '',
      },
    },
  });

  assert.match(html, /unvollständig/i);
  assert.match(html, /Zeitintervalle fehlen/);
  assert.match(html, /Ergebnis der Behandlung fehlt/);
  assert.match(html, /Ergebnis der Behandlung/);
});

test('baueErgoAnfrage: schickt bei fortsetzung_noetig false leere Prognose und Aenderungsvorschlaege', () => {
  const q = baueErgoAnfrage({
    aktion: 'druck',
    rxId: '11111111-2222-3333-4444-555555555555',
    werte: {
      art: 'abschlussbericht',
      verlauf: 'Gut',
      an_email: ' arzt@example.invalid ',
      fortsetzung_noetig: false,
      prognose: 'Ignorieren',
      aenderungsvorschlaege: 'Ignorieren',
      ziel: '',
      ergebnis: '',
    },
  });
  assert.equal(q.vorlage, 'ergo');
  assert.equal(q.angaben.fortsetzung_noetig, false);
  assert.equal(q.angaben.prognose, '');
  assert.equal(q.angaben.aenderungsvorschlaege, '');
});

test('D-23 Erinnerung bei letzten Terminen in therapieberichteAufbereiten', () => {
  const rezepte = [
    {
      id: 'rx-frueh', patient_id: 'p1', therapie_bereich: 'ergo', ausstellungsdatum: '2026-10-01',
      heilmittel: 'MFB', diagnosegruppe: 'SB1', anzahl_einheiten: 10,
      bericht_angefordert: true, bericht_status: 'offen',
      leads: { id: 'p1', first_name: 'Anna', last_name: 'Anfang' },
    },
    {
      id: 'rx-ende', patient_id: 'p2', therapie_bereich: 'ergo', ausstellungsdatum: '2026-10-01',
      heilmittel: 'MFB', diagnosegruppe: 'SB1', anzahl_einheiten: 10,
      bericht_angefordert: true, bericht_status: 'offen',
      leads: { id: 'p2', first_name: 'Zora', last_name: 'Vorletzter' },
    },
    {
      id: 'rx-erledigt', patient_id: 'p3', therapie_bereich: 'ergo', ausstellungsdatum: '2026-10-01',
      heilmittel: 'MFB', diagnosegruppe: 'SB1', anzahl_einheiten: 10,
      bericht_angefordert: true, bericht_status: 'erledigt',
      leads: { id: 'p3', first_name: 'Egon', last_name: 'Fertig' },
    },
  ];
  const sitzungen = [
    ...Array.from({ length: 3 }, (_, i) => ({ prescription_id: 'rx-frueh', status: 'done', done_at: `2026-10-0${i + 1}T09:00:00Z` })),
    ...Array.from({ length: 8 }, (_, i) => ({ prescription_id: 'rx-ende', status: 'done', done_at: `2026-10-${String(i + 1).padStart(2, '0')}T09:00:00Z` })),
  ];

  const liste = therapieberichteAufbereiten(rezepte, sitzungen);
  assert.equal(liste.length, 2);
  // rx-ende (8 von 10 -> 2 Termine uebrig = vorletzter Termin) steht oben mit Erinnerung!
  assert.equal(liste[0].rxId, 'rx-ende');
  assert.equal(liste[0].gegenEnde, true);
  assert.equal(liste[0].restTermine, 2);
  assert.match(liste[0].hinweis, /Bericht/i);
  // rx-frueh (3 von 10 -> 7 uebrig) noch nicht gegenEnde
  assert.equal(liste[1].rxId, 'rx-frueh');
  assert.equal(liste[1].gegenEnde, false);
});

test('Stand der Ziele: Der Bericht kennt jede Kennung aus dem Ergo-Befund und schreibt das Wort', async () => {
  const { ZIEL_STAND } = await import('./ergo-befund-katalog.js');
  const { ZIEL_STAND_TEXT, baueErgoSnapshot } = await import('../api-backend/lib/ergo-bericht.js');
  assert.deepEqual(ZIEL_STAND_TEXT, Object.fromEntries(ZIEL_STAND.map((s) => [s.id, s.label])));
  const ziele = [...ZIEL_STAND.map((s) => ({ text: s.id, erreicht: s.id })), { text: 'alt', erreicht: true }, { text: 'offen', erreicht: '' }];
  const snap = baueErgoSnapshot({ rx: { id: 'rx', therapie_bereich: 'ergo' },
    ergoBefunde: [{ prescription_id: 'rx', fachbereich: 'ergo', befund_datum: '2026-11-01', daten: { bericht: { ziele } } }] });
  assert.deepEqual(snap.befund_ziele?.ziele.map((z) => z.stand), [...ZIEL_STAND.map((s) => s.label), ZIEL_STAND_TEXT.erreicht, '']);
});
