import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  berlinIsoTag,
  erstelleLaufWaechter,
  tagVerschiebenDatum,
  terminStartFuerTag,
  tageszeitGruss,
  dauerKurzText,
  terminAnzahlText,
  heroLeerStatusTexte,
  buchungenFuerTagAufbereiten,
  lueckenFiltern,
  zeitleisteZusammenfuehren,
  handlungsbedarfZusammenfassen,
} from './tageszentrale-logik.js';

test('tageszeitGruss wählt Morgen, Tag und Abend korrekt in Europe/Berlin', () => {
  assert.equal(tageszeitGruss(new Date('2026-11-20T08:15:00+01:00')), 'Guten Morgen');
  assert.equal(tageszeitGruss(new Date('2026-11-20T13:00:00+01:00')), 'Guten Tag');
  assert.equal(tageszeitGruss(new Date('2026-11-20T20:47:00+01:00')), 'Guten Abend');
  assert.equal(dauerKurzText(225), '3 h 45 min');
  assert.equal(dauerKurzText(60), '1 h');
  assert.equal(dauerKurzText(45), '45 min');
});

test('buchungenFuerTagAufbereiten erkennt laufenden und nächsten Termin, Fortschritt und Hausbesuche', () => {
  const jetzt = new Date('2026-11-20T09:42:00+01:00');
  const teamMap = new Map([['u1', 'Melih'], ['u2', 'Laura']]);
  const bookings = [
    { id: 'b1', user_id: 'u1', start_time: '2026-11-20T08:30:00+01:00', end_time: '2026-11-20T09:00:00+01:00', customer_name: 'Lukas Berger · 1951-03-14', status: 'completed', services: { title: 'KG' }, prescription_sessions: [{ id: 's6', session_number: 6, prescriptions: { anzahl_einheiten: 6, diagnosegruppe: 'WS2' } }] },
    { id: 'b2', user_id: 'u1', start_time: '2026-11-20T09:30:00+01:00', end_time: '2026-11-20T10:00:00+01:00', customer_name: 'Änne Größer', status: 'confirmed', services: { title: 'KG-ZNS' }, prescriptions: { anzahl_einheiten: 6, diagnosegruppe: 'ZN2', prescription_sessions: [{ status: 'done' }, { status: 'done' }] } },
    { id: 'b3', user_id: 'u2', start_time: '2026-11-20T10:00:00+01:00', end_time: '2026-11-20T10:30:00+01:00', customer_name: 'Bernd Weber', status: 'confirmed', hausbesuch: true, services: { title: 'MT' } },
    { id: 'b4', user_id: 'u1', start_time: '2026-11-20T11:00:00+01:00', end_time: '2026-11-20T11:30:00+01:00', customer_name: 'Abgesagt', status: 'cancelled' },
    { id: 'b5', user_id: 'u1', start_time: '2026-11-20T09:30:00+01:00', end_time: '2026-11-20T10:00:00+01:00', customer_name: 'Gruppenkind', group_parent_id: 'b2', status: 'confirmed' },
  ];

  const erg = buchungenFuerTagAufbereiten(bookings, { heuteIso: '2026-11-20', zielIso: '2026-11-20', jetzt, teamMap, istOwner: true });
  assert.equal(erg.gesamt, 3);
  assert.equal(erg.alle[0].patient, 'Lukas Berger');
  assert.equal(erg.alle[0].vo, 'WS2 · VO 6/6');
  assert.equal(erg.erledigt, 1);
  assert.equal(erg.offen, 2);
  assert.equal(erg.hausbesuche, 1);
  assert.equal(erg.prozent, 33);
  assert.equal(erg.aktuell?.id, 'b2');
  assert.equal(erg.aktuell?.restMin, 18);
  assert.equal(erg.aktuell?.vo, 'ZN2 · VO 2/6');
  assert.equal(erg.naechster?.id, 'b3');
  assert.equal(erg.naechster?.inMin, 18);
  assert.equal(erg.behandlerChips.length, 2);
});

test('lueckenFiltern schneidet vergangene Minuten heute ab und filtert Mini-Lücken (<15 Min)', () => {
  const jetzt = new Date('2026-11-20T09:42:00+01:00');
  const erg = lueckenFiltern([
    { start: '08:00', end: '09:00' }, // vorbei
    { start: '09:30', end: '10:30' }, // läuft → ab 09:45 (45 Min)
    { start: '11:00', end: '11:10' }, // zu kurz (10 Min)
    { start: '14:00', end: '15:30' }, // voll (90 Min)
  ], { istHeute: true, jetzt });

  assert.equal(erg.luecken.length, 2);
  assert.equal(erg.luecken[0].start, '09:45');
  assert.equal(erg.luecken[0].min, 45);
  assert.equal(erg.luecken[1].start, '14:00');
  assert.equal(erg.gesamtMin, 135);
});

test('zeitleisteZusammenfuehren sortiert Termine + Lücken chronologisch und respektiert Filter', () => {
  const termine = [
    { id: 't1', behandlerId: 'u1', startMin: 9 * 60 },
    { id: 't2', behandlerId: 'u2', startMin: 13 * 60 },
  ];
  const luecken = [{ start: '11:15', end: '12:30', startMin: 11 * 60 + 15, endMin: 12 * 60 + 30, min: 75 }];

  const alle = zeitleisteZusammenfuehren(termine, luecken);
  assert.deepEqual(alle.map((z) => z.typ), ['termin', 'luecke', 'termin']);

  const nurLuecken = zeitleisteZusammenfuehren(termine, luecken, { nurLuecken: true });
  assert.equal(nurLuecken.length, 1);
  assert.equal(nurLuecken[0].typ, 'luecke');

  const nurU1 = zeitleisteZusammenfuehren(termine, luecken, { behandlerFilter: 'u1' });
  assert.deepEqual(nurU1.map((z) => z.typ), ['termin', 'luecke']);
});

test('handlungsbedarfZusammenfassen priorisiert überfällige Fristen, Anfragen, Berichte und Warteliste auf max. 4 Zeilen', () => {
  const erg = handlungsbedarfZusammenfassen({
    fristen: [{ rxId: 'r1', schwere: 'danger', patientName: 'Karin', fristText: 'Überfällig', leistung: 'MT' }],
    anfragen: [{ id: 'a1', name: 'Lea', wunschText: 'Di 10:30', leistung: 'KG' }],
    berichte: [{ leadId: 'l1', patientName: 'Lukas', detail: 'Bericht fällig' }],
    warteliste: [{ id: 'w1', name: 'Maren', leistung: 'Massage', prioText: 'Dringend' }],
  });
  assert.equal(erg.counts.gesamt, 4);
  assert.equal(erg.counts.fristenUeberfaellig, 1);
  assert.equal(erg.eintraege.length, 4);
  assert.equal(erg.eintraege[0].kategorie, 'frist');
  assert.equal(erg.eintraege[1].kategorie, 'anfrage');
});

test('F-05 erstelleLaufWaechter & tagVerschiebenDatum: schnelle Klicks ohne Versatz und veraltete Antworten verwerfen', () => {
  const w = erstelleLaufWaechter();
  const l1 = w.start();
  const l2 = w.start();
  const l3 = w.start();
  assert.equal(w.istAktuell(l1), false);
  assert.equal(w.istAktuell(l2), false);
  assert.equal(w.istAktuell(l3), true);
  assert.equal(w.aktuell(), l3);

  // Heute (Sa 21.11.2026) + 3x "‹" ohne Pause -> Mi 18.11.2026
  const heute = new Date('2026-11-21T14:00:00+01:00');
  let d = tagVerschiebenDatum(heute, 0, heute);
  d = tagVerschiebenDatum(d, -1, heute);
  d = tagVerschiebenDatum(d, -1, heute);
  d = tagVerschiebenDatum(d, -1, heute);
  assert.equal(berlinIsoTag(d), '2026-11-18');

  // DST-Wechsel März (29.03.2026): 30.03. - 2 Tage = 28.03.
  const dst = new Date('2026-03-30T12:00:00+02:00');
  assert.equal(berlinIsoTag(tagVerschiebenDatum(tagVerschiebenDatum(dst, -1), -1)), '2026-03-28');
});

test('F-03 terminStartFuerTag: Zukunft, Heute und Ausweichen bei Vergangenheitstag mit Hinweis', () => {
  const jetzt = new Date('2026-11-21T14:22:00+01:00');
  // Zukunft mit freier Lücke
  const zukLuecke = terminStartFuerTag('2026-11-24', { heuteIso: '2026-11-21', luecken: [{ start: '10:30' }], jetzt });
  assert.equal(zukLuecke.startIso, '2026-11-24T10:30');
  assert.equal(zukLuecke.aufHeuteAusgewichen, false);
  assert.equal(zukLuecke.hinweis, null);
  // Zukunft ohne Lücken (z. B. Wochenende) -> 09:00
  const zukLeer = terminStartFuerTag('2026-11-22', { heuteIso: '2026-11-21', luecken: [], jetzt });
  assert.equal(zukLeer.startIso, '2026-11-22T09:00');
  assert.equal(zukLeer.aufHeuteAusgewichen, false);
  // Heute mit Lücke -> bleibt heute mit Lückenbeginn
  const heuteLuecke = terminStartFuerTag('2026-11-21', { heuteIso: '2026-11-21', luecken: [{ start: '15:00' }], jetzt });
  assert.equal(heuteLuecke.startIso, '2026-11-21T15:00');
  assert.equal(heuteLuecke.aufHeuteAusgewichen, false);
  // Heute ohne Lücken -> nächste 15-Min.-Uhrzeit in Europe/Berlin
  const heuteOhne = terminStartFuerTag('2026-11-21', { heuteIso: '2026-11-21', luecken: [], jetzt });
  assert.equal(heuteOhne.startIso, '2026-11-21T14:30');
  assert.equal(heuteOhne.aufHeuteAusgewichen, false);
  // Vergangenheit -> weicht auf heute + nächste freie Zeit aus, mit Hinweis
  const verg = terminStartFuerTag('2026-11-19', { heuteIso: '2026-11-21', luecken: [], jetzt });
  assert.equal(verg.startIso, '2026-11-21T14:30');
  assert.equal(verg.aufHeuteAusgewichen, true);
  assert.match(verg.hinweis || '', /heute/i);
});

test('F-06 terminAnzahlText und heroLeerStatusTexte decken alle 6 Kombinationen ab', () => {
  assert.equal(terminAnzahlText(0), '0 Termine');
  assert.equal(terminAnzahlText(1), '1 Termin');
  assert.equal(terminAnzahlText(2), '2 Termine');

  // 1. Heute & gesamt > 0 (mit freien Lücken und ohne)
  assert.deepEqual(
    heroLeerStatusTexte({ istHeute: true, istVergangenheit: false, gesamt: 3, erledigt: 3, lueckenMin: 90, lueckenFehler: false }),
    { pill: 'Alle heutigen Termine erledigt', titel: 'Feierabend im Tagesplan', meta: '1 h 30 min buchbare Zeit verfügbar.' },
  );
  assert.deepEqual(
    heroLeerStatusTexte({ istHeute: true, istVergangenheit: false, gesamt: 3, erledigt: 3, lueckenMin: 90, lueckenFehler: true }),
    { pill: 'Alle heutigen Termine erledigt', titel: 'Feierabend im Tagesplan', meta: 'Neuen Termin anlegen oder nächsten Tag prüfen.' },
  );

  // 2. Heute & gesamt === 0
  assert.deepEqual(
    heroLeerStatusTexte({ istHeute: true, istVergangenheit: false, gesamt: 0, erledigt: 0, lueckenMin: 45, lueckenFehler: false }),
    { pill: 'Keine offenen Termine heute', titel: 'Tag ist aktuell frei', meta: '45 min buchbare Zeit verfügbar.' },
  );
  assert.deepEqual(
    heroLeerStatusTexte({ istHeute: true, istVergangenheit: false, gesamt: 0, erledigt: 0, lueckenMin: 0, lueckenFehler: false }),
    { pill: 'Keine offenen Termine heute', titel: 'Tag ist aktuell frei', meta: 'Neuen Termin anlegen oder nächsten Tag prüfen.' },
  );

  // 3. Vergangenheit & gesamt > 0 (alle erledigt vs. teilweise)
  assert.deepEqual(
    heroLeerStatusTexte({ istHeute: false, istVergangenheit: true, gesamt: 1, erledigt: 1, lueckenMin: 120, lueckenFehler: false }),
    { pill: 'Alle Termine abgeschlossen', titel: 'Tag abgeschlossen', meta: '1 Termin abgeschlossen.' },
  );
  assert.deepEqual(
    heroLeerStatusTexte({ istHeute: false, istVergangenheit: true, gesamt: 3, erledigt: 2, lueckenMin: 0, lueckenFehler: false }),
    { pill: 'Alle Termine abgeschlossen', titel: 'Tag abgeschlossen', meta: '2 von 3 Terminen abgeschlossen.' },
  );

  // 4. Vergangenheit & gesamt === 0
  assert.deepEqual(
    heroLeerStatusTexte({ istHeute: false, istVergangenheit: true, gesamt: 0, erledigt: 0, lueckenMin: 60, lueckenFehler: false }),
    { pill: 'Keine Termine an diesem Tag', titel: 'Keine Termine dokumentiert', meta: 'Nächsten Tag prüfen oder neuen Termin für heute anlegen.' },
  );

  // 5. Zukunft & gesamt > 0 (alle erledigt)
  assert.deepEqual(
    heroLeerStatusTexte({ istHeute: false, istVergangenheit: false, gesamt: 2, erledigt: 2, lueckenMin: 60, lueckenFehler: false }),
    { pill: 'Alle Termine erledigt', titel: 'Keine offenen Termine', meta: '1 h buchbare Zeit verfügbar.' },
  );

  // 6. Zukunft & gesamt === 0
  assert.deepEqual(
    heroLeerStatusTexte({ istHeute: false, istVergangenheit: false, gesamt: 0, erledigt: 0, lueckenMin: 0, lueckenFehler: false }),
    { pill: 'Keine Termine geplant', titel: 'Tag ist aktuell frei', meta: 'Neuen Termin anlegen oder nächsten Tag prüfen.' },
  );
});

test('Tageszentrale-Module enthalten keine Emojis', () => {
  const emoji = /[\u{1F300}-\u{1FAFF}]/u;
  for (const f of ['./tageszentrale-logik.js', './tageszentrale-ansicht.js']) {
    const src = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.equal(emoji.test(src), false, `Keine Emojis in ${f}`);
  }
});

// Befund B4 (01.12.2026): Um 17:23 nach Arbeitsende schlug „Neuer Termin“ 17:30 vor. Die Lücken
// waren geladen und leer — heute ist nichts mehr frei. Dann nicht stumpf aufrunden.
test('B4 terminStartFuerTag: heute geladen ohne Lücke -> morgen 09:00 mit Hinweis, Monats-/Jahreswechsel', () => {
  const abend = terminStartFuerTag('2026-12-01', { heuteIso: '2026-12-01', luecken: [], lueckenBekannt: true, jetzt: new Date('2026-12-01T17:23:00+01:00') });
  assert.equal(abend.startIso, '2026-12-02T09:00');
  assert.equal(abend.aufHeuteAusgewichen, false);
  assert.match(abend.hinweis || '', /Heute ist keine freie Zeit mehr/);
  assert.equal(terminStartFuerTag('2026-12-31', { heuteIso: '2026-12-31', luecken: [], lueckenBekannt: true, jetzt: new Date('2026-12-31T18:00:00+01:00') }).startIso, '2027-01-01T09:00');
  assert.equal(terminStartFuerTag('2026-03-28', { heuteIso: '2026-03-28', luecken: [], lueckenBekannt: true, jetzt: new Date('2026-03-28T18:00:00+01:00') }).startIso, '2026-03-29T09:00');
  // Lücke vorhanden -> bleibt bei der Lücke, kein Hinweis
  const frei = terminStartFuerTag('2026-12-01', { heuteIso: '2026-12-01', luecken: [{ start: '16:40' }], lueckenBekannt: true, jetzt: new Date('2026-12-01T16:38:00+01:00') });
  assert.equal(frei.startIso, '2026-12-01T16:40');
  assert.equal(frei.hinweis, null);
  // Lücken unbekannt (lädt noch/Fehler) -> bisheriges Verhalten, kein falsches „nichts frei“
  const unbekannt = terminStartFuerTag('2026-12-01', { heuteIso: '2026-12-01', luecken: [], jetzt: new Date('2026-12-01T17:23:00+01:00') });
  assert.equal(unbekannt.startIso, '2026-12-01T17:30');
  assert.equal(unbekannt.hinweis, null);
});

test('Verordnung am Termin: Ersatz über der verordneten Menge zeigt die Nummer, gezählter Fortschritt endet bei 100 %', () => {
  const vo = (extra) => buchungenFuerTagAufbereiten([{
    id: 'b1', start_time: '2026-11-20T09:00:00+01:00', end_time: '2026-11-20T09:30:00+01:00', customer_name: 'Erika Muster', status: 'confirmed', ...extra,
  }], { heuteIso: '2026-11-20', zielIso: '2026-11-20', jetzt: new Date('2026-11-20T08:00:00+01:00') }).alle[0].vo;
  const sitzung = (nr) => vo({ prescription_sessions: [{ session_number: nr, prescriptions: { anzahl_einheiten: 5, diagnosegruppe: 'WS' } }] });
  assert.equal(sitzung(5), 'WS · VO 5/5');
  assert.equal(sitzung(6), 'WS · VO Nr. 6');
  // Ohne Nummer wird gezählt, wie viele erbracht sind. Das ist keine Nummer: höchstens 5/5, nie „Nr. 6“.
  const erbracht = (n) => vo({ prescriptions: { anzahl_einheiten: 5, prescription_sessions: Array.from({ length: n }, () => ({ status: 'done' })) } });
  assert.equal(erbracht(2), 'VO 2/5');
  assert.equal(erbracht(6), 'VO 5/5');
  assert.equal(vo({ prescriptions: { anzahl_einheiten: 5, erledigte_einheiten: 7 } }), 'VO 5/5');
  // Ergotherapie, 3 von 10 Einheiten im alten System: erster Praxura-Termin 1/7, gezählt 3 + 2 = 5 von 10.
  const alt = { therapie_bereich: 'ergo', anzahl_einheiten: 10, hinweise: 'Aus Altsystem übernommen am 20.10.2026. Teilweise im Altsystem erbracht: 3 Einheit(en), zuletzt am 12.10.2026.' };
  assert.equal(vo({ prescription_sessions: [{ session_number: 1, prescriptions: alt }] }), 'VO 1/7');
  assert.equal(vo({ prescriptions: { ...alt, prescription_sessions: [{ status: 'done' }, { status: 'done' }] } }), 'VO 5/10');
  assert.equal(vo({ prescription_sessions: [{ session_number: 1, prescriptions: { ...alt, therapie_bereich: 'physio' } }] }), 'VO 1/10');
});
