/**
 * behandlungsdoku-logo.test.js — Unit- und Logiktests für S9b Teil A (Logopädie-Sitzungsnotiz & „Dokumentation offen“).
 * Testnamen tragen die Fallnummern aus review/S9bA/abnahmefaelle.md.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DOKU_OFFEN_TAGE,
  WIRKUNG_OPTIONEN,
  baueEintraege,
  berichtText,
  darfAendern,
  dokuTabelleDa,
  datumVorTagenBerlin,
  fehlerText,
  formatiereLogoNotiz,
  gruppiere,
  inBloecken,
  ladeOffeneDoku,
  massnahmenAusNotiz,
  offeneDokuAuswerten,
  speichereEintrag,
} from './behandlungsdoku-daten.js';
import { terminIstLogo } from './behandlungsdoku.js';
import { dokuOffenAbrechnungHinweis, dokuOffenKarteHtml, dokuOffenZeitraumText } from './doku-offen.js';
import { akteEintraege } from './akte-aktionen.js';

const OWNER = '10000000-0000-4000-8000-000000000001';
const EMP1 = '10000000-0000-4000-8000-000000000002';
const EMP2 = '10000000-0000-4000-8000-000000000003';

/** Kleine Attrappe für Supabase-Abfragen mit range()/in()/eq()/is(). */
function erstelleSbMock(tabellen, { fehlerJeTabelle = {}, zaehler = {}, abfragen = [], gleich = [] } = {}) {
  return {
    from(tabelle) {
      zaehler[tabelle] = (zaehler[tabelle] || 0) + 1;
      const filters = [];
      let bereich = null;
      const q = {
        select() { return q; },
        eq(col, val) { gleich.push(`${tabelle}.${col}=${val}`); filters.push((r) => getPath(r, col) === val); return q; },
        neq(col, val) { filters.push((r) => getPath(r, col) !== val); return q; },
        gte(col, val) { filters.push((r) => getPath(r, col) >= val); return q; },
        lte(col, val) { filters.push((r) => getPath(r, col) <= val); return q; },
        is(col, val) { gleich.push(`${tabelle}.${col}=${val}`); filters.push((r) => (val === null ? getPath(r, col) == null : getPath(r, col) === val)); return q; },
        in(col, vals) {
          const set = new Set(vals);
          filters.push((r) => set.has(getPath(r, col)));
          return q;
        },
        or(ausdruck) { abfragen.push([tabelle, ausdruck]); const ab = /done_at\.gte\.([^,]+)/.exec(ausdruck)?.[1]; filters.push((r) => r.done_at == null || r.done_at >= ab); return q; },
        order() { return q; },
        limit() { return q; },
        range(von, bis) { bereich = [von, bis]; return q; },
        then(resolve, reject) {
          const roh = fehlerJeTabelle[tabelle], err = typeof roh === 'function' ? roh(zaehler[tabelle]) : roh;
          if (err) return Promise.resolve({ data: null, error: err }).then(resolve, reject);
          let rows = (tabellen[tabelle] || []).filter((r) => filters.every((f) => f(r)));
          if (bereich) rows = rows.slice(bereich[0], bereich[1] + 1);
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        },
      };
      return q;
    },
  };
}

function getPath(obj, path) {
  return String(path).split('.').reduce((acc, part) => (acc == null ? undefined : acc[part]), obj);
}

const mkRx = (o = {}) => ({
  id: 'rx-1',
  owner_id: OWNER,
  patient_id: 'lead-1',
  therapie_bereich: 'stimme',
  status: 'in_therapy',
  abrechnung_status: null,
  heilmittel: 'SP1 45',
  leads: { id: 'lead-1', first_name: 'Anna', last_name: 'Beispiel' },
  ...o,
});

const mkSitz = (o = {}) => ({
  id: 's-1',
  prescription_id: 'rx-1',
  booking_id: 'b-1',
  session_number: 1,
  status: 'done',
  done_at: '2026-12-20T10:00:00Z',
  notes: null,
  bookings: { id: 'b-1', start_time: '2026-12-20T09:00:00Z', user_id: EMP1, status: 'completed' },
  prescriptions: mkRx(),
  ...o,
});

const mkNotiz = (o = {}) => ({
  id: 'n-1',
  eintrag_id: 'e-1',
  version: 1,
  owner_id: OWNER,
  lead_id: 'lead-1',
  booking_id: 'b-1',
  prescription_id: 'rx-1',
  datum: '2026-12-20',
  kategorie: 'behandlung',
  text: 'Maßnahmen: Atmung\nWirkung: besser',
  wichtig: false,
  ist_aktuell: true,
  verfasst_von: EMP1,
  created_at: '2026-12-20T10:00:00Z',
  storniert_am: null,
  ...o,
});

test('Fall 01: terminIstLogo nutzt zuerst den Verordnungsbereich, sonst den Praxis-Sektor', () => {
  assert.equal(terminIstLogo({ prescription_sessions: [{ prescriptions: { therapie_bereich: 'stimme' } }] }, 'physiotherapy'), true);
  assert.equal(terminIstLogo({ prescription_sessions: [{ prescriptions: { therapie_bereich: 'physio' } }] }, 'logopaedie'), false);
  assert.equal(terminIstLogo({ prescription_sessions: [{ prescriptions: { therapie_bereich: 'ergo' } }] }, 'logopaedie'), false);
  assert.equal(terminIstLogo({ prescription_sessions: [{ prescriptions: { therapie_bereich: 'podo' } }] }, 'logopaedie'), false);
  assert.equal(terminIstLogo({ prescription_sessions: [] }, 'logopaedie'), true);
  assert.equal(terminIstLogo({ prescription_sessions: [] }, 'physiotherapy'), false);
  assert.equal(terminIstLogo({ prescription_sessions: [] }, 'ergotherapie'), false);
  assert.equal(terminIstLogo({ prescription_sessions: [] }, 'podologie'), false);
  assert.deepEqual(WIRKUNG_OPTIONEN.map(([k]) => k), ['besser', 'gleich', 'schlechter']);
});

test('Fall 01: kein Wort „intern“ für Besonderheiten in behandlungsdoku-daten.js, behandlungsdoku.js, doku-offen.js', () => {
  for (const datei of ['./behandlungsdoku-daten.js', './behandlungsdoku.js', './doku-offen.js']) {
    const src = readFileSync(new URL(datei, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /\bintern(e|en|er|es)?\b/i, `${datei} darf „intern“ nicht verwenden`);
  }
  const ui = readFileSync(new URL('./behandlungsdoku.js', import.meta.url), 'utf8');
  assert.match(ui, /Erscheint nicht im Arztbericht, gehört aber zur Akte\./);
});

test('Fall 02, 11, 12: formatiereLogoNotiz & berichtText trennen Maßnahmen/Wirkung von Besonderheiten/Übung', () => {
  assert.equal(formatiereLogoNotiz({ massnahmen: '  ', wirkung: '', wirkungText: '  ' }), '');
  assert.equal(
    formatiereLogoNotiz({ massnahmen: 'Artikulation /s/', wirkung: 'besser', wirkungText: 'deutlich klarer', besonderheit: 'DARF NICHT REIN', eigenuebung: 'DARF AUCH NICHT' }),
    'Maßnahmen: Artikulation /s/\nWirkung: besser — deutlich klarer',
  );
  assert.equal(formatiereLogoNotiz({ massnahmen: 'Stimmübung' }), 'Maßnahmen: Stimmübung');
  assert.equal(formatiereLogoNotiz({ wirkung: 'gleich' }), 'Wirkung: gleich');
  assert.equal(formatiereLogoNotiz({ wirkung: 'ungueltig', wirkungText: 'ruhig' }), 'Wirkung: ruhig');

  const eintraege = baueEintraege([
    mkNotiz({ id: 'n1', eintrag_id: 'e1', kategorie: 'behandlung', text: 'Maßnahmen: Artikulation /s/\nWirkung: besser — stabil' }),
    mkNotiz({ id: 'n2', eintrag_id: 'e2', kategorie: 'besonderheit', text: 'Kind heute sehr müde' }),
    mkNotiz({ id: 'n3', eintrag_id: 'e3', kategorie: 'eigenuebung', text: 'Zungenübung 3× täglich' }),
  ]);
  const bericht = berichtText(gruppiere({ eintraege }));
  assert.match(bericht, /Artikulation \/s\//);
  assert.match(bericht, /Wirkung: besser/);
  assert.doesNotMatch(bericht, /sehr müde/);
  assert.doesNotMatch(bericht, /Zungenübung/);
});

test('Fall 13: massnahmenAusNotiz übernimmt nur Maßnahmen, nie Wirkung', () => {
  assert.equal(massnahmenAusNotiz('Maßnahmen: Artikulation /s/\nWirkung: besser — stabil'), 'Artikulation /s/');
  assert.equal(massnahmenAusNotiz('Maßnahmen: Zeile 1\nZeile 2\nWirkung: gleich'), 'Zeile 1\nZeile 2');
  assert.equal(massnahmenAusNotiz('Wirkung: schlechter — heiser'), '');
  assert.equal(massnahmenAusNotiz('Freier Alttext ohne Label'), 'Freier Alttext ohne Label');
  assert.equal(massnahmenAusNotiz(''), '');
});

test('Fall 17: mit Recht „Notizen“ eigener Eintrag änderbar, fremder nicht', () => {
  const [e] = baueEintraege([mkNotiz({ verfasst_von: EMP1 })]);
  assert.equal(darfAendern(e, { userId: EMP1, ownerId: OWNER }), true);
  assert.equal(darfAendern(e, { userId: EMP2, ownerId: OWNER }), false);
  assert.equal(darfAendern(e, { userId: OWNER, ownerId: OWNER }), true);
});

test('Fall 18: fehlerText übersetzt PRAXIS_NUR_LESEN wörtlich', () => {
  assert.equal(
    fehlerText({ code: 'P0001', message: 'PRAXIS_NUR_LESEN' }),
    'Die Praxis ist auf „Nur Lesen“ gestellt. Es wurde nichts gespeichert.',
  );
});

test('Fall 19: fehlende Tabelle 0190 (42P01 / PGRST205) liefert verfuegbar=false ohne Falschmeldung', async () => {
  for (const code of ['42P01', 'PGRST205']) {
    const sb = erstelleSbMock(
      { prescriptions: [mkRx()], prescription_sessions: [mkSitz()], behandlungsnotizen: [] },
      { fehlerJeTabelle: { behandlungsnotizen: { code, message: 'fehlt' } } },
    );
    const res = await ladeOffeneDoku(sb, { ownerId: OWNER, heuteIso: '2026-12-25' });
    assert.deepEqual([res.verfuegbar, res.fehler, res.eintraege.length], [false, false, 0]);
    assert.equal(dokuOffenKarteHtml(res), '');
    assert.equal(dokuOffenAbrechnungHinweis(res, 'rx-1'), null);
  }
});

test('Fall 20: Akte „+ Hinzufügen“ trennt doku (Logo/Physio/Ergo) von notizen (Podologie)', () => {
  const mkDeps = (sector) => ({
    kontext: () => ({ role: 'owner', uid: OWNER, ownerId: OWNER, leadId: 'lead-1', businessId: null, sharing: true, sector }),
    darfPanel: () => true,
    reiterSichtbar: () => true,
    oeffnen: () => {},
  });
  for (const sector of ['logopaedie', 'physiotherapy', 'ergotherapie']) {
    const arten = akteEintraege(mkDeps(sector)).map((a) => a.art);
    assert.ok(arten.includes('doku'), `${sector} braucht doku`);
    assert.ok(!arten.includes('notizen'), `${sector} darf kein notizen (patient_notes) haben`);
  }
  const podoArten = akteEintraege(mkDeps('podologie')).map((a) => a.art);
  assert.ok(podoArten.includes('notizen'));
  assert.ok(!podoArten.includes('doku'));
});

test('Fall 21–26: offeneDokuAuswerten (keine Doku, nur befund/ziel, alt-notes, Nachtrag, Storno, billed)', () => {
  const heuteIso = '2026-12-25';
  const basis = [
    mkSitz({ id: 's-offen', booking_id: 'b-offen', notes: null }),
    mkSitz({ id: 's-befund', booking_id: 'b-befund', notes: null }),
    mkSitz({ id: 's-ziel', booking_id: 'b-ziel', notes: null }),
    mkSitz({ id: 's-bes', booking_id: 'b-bes', notes: null }),
    mkSitz({ id: 's-alt', booking_id: 'b-alt', notes: 'Früher erfasst' }),
    mkSitz({ id: 's-doku', booking_id: 'b-doku', notes: null }),
    mkSitz({ id: 's-storno', booking_id: 'b-storno', notes: null }),
    mkSitz({ id: 's-billed', booking_id: 'b-billed', notes: null, prescription_id: 'rx-billed', prescriptions: mkRx({ id: 'rx-billed', status: 'billed', abrechnung_status: 'abgerechnet' }) }),
  ];
  const notizen = [
    mkNotiz({ booking_id: 'b-befund', kategorie: 'befund' }),
    mkNotiz({ booking_id: 'b-ziel', kategorie: 'ziel' }),
    mkNotiz({ booking_id: 'b-bes', kategorie: 'besonderheit' }),
    mkNotiz({ booking_id: 'b-doku', kategorie: 'behandlung', text: 'Nachtrag' }),
    mkNotiz({ booking_id: 'b-storno', kategorie: 'behandlung', storniert_am: '2026-12-21T10:00:00Z' }),
  ];
  const out = offeneDokuAuswerten({ sitzungen: basis, notizen, heuteIso });
  const ids = out.map((x) => x.sessionId).sort();
  assert.deepEqual(ids, ['s-befund', 's-bes', 's-billed', 's-offen', 's-storno', 's-ziel']);
  const hinweis = dokuOffenAbrechnungHinweis({ verfuegbar: true, fehler: false, eintraege: out }, 'rx-1');
  assert.equal(hinweis?.art, 'warn');
  assert.match(String(hinweis?.text), /5 erbrachte Einheiten/);
  assert.equal(out.find((x) => x.sessionId === 's-billed')?.abgerechnet, true);
});

test('Fall 27 & E51: 90-Tage-Zeitraum (genannt im Text) und Mitarbeiter-Filter (nur eigene Termine)', () => {
  assert.equal(DOKU_OFFEN_TAGE, 90);
  assert.equal(dokuOffenZeitraumText(), 'letzte 90 Tage');
  const sitzungen = [
    mkSitz({ id: 's-innen', booking_id: 'b-1', done_at: '2026-09-26T10:00:00Z', bookings: { id: 'b-1', start_time: '2026-09-26T09:00:00Z', user_id: EMP1 } }),
    mkSitz({ id: 's-aussen', booking_id: 'b-2', done_at: '2026-09-25T10:00:00Z', bookings: { id: 'b-2', start_time: '2026-09-25T09:00:00Z', user_id: EMP1 } }),
    mkSitz({ id: 's-fremd', booking_id: 'b-3', done_at: '2026-12-20T10:00:00Z', bookings: { id: 'b-3', start_time: '2026-12-20T09:00:00Z', user_id: EMP2 } }),
  ];
  const alle = offeneDokuAuswerten({ sitzungen, notizen: [], heuteIso: '2026-12-25', tage: 90, nurUserId: null });
  assert.deepEqual(alle.map((x) => x.sessionId).sort(), ['s-fremd', 's-innen']);
  const nurEmp1 = offeneDokuAuswerten({ sitzungen, notizen: [], heuteIso: '2026-12-25', tage: 90, nurUserId: EMP1 });
  assert.deepEqual(nurEmp1.map((x) => x.sessionId), ['s-innen']);
  const ohneGrenze = offeneDokuAuswerten({ sitzungen, notizen: [], heuteIso: '2026-12-25', ohneZeitgrenze: true });
  assert.equal(ohneGrenze.length, 3);
  const html = dokuOffenKarteHtml({ verfuegbar: true, fehler: false, eintraege: nurEmp1, tage: 90 }, { nurEigene: true });
  assert.match(html, /letzte 90 Tage/i);
  assert.match(html, /nur Ihre Termine/);
});

test('Fall 28: ladeOffeneDoku blättert über 1000 Sitzungen und Notizen (alleSeiten + inBloecken)', async () => {
  assert.equal(inBloecken(Array.from({ length: 205 }, (_, i) => i), 100).length, 3);
  const rx = mkRx();
  const sitzungen = Array.from({ length: 1005 }, (_, i) => mkSitz({
    id: `s-${i + 1}`,
    booking_id: `b-${i + 1}`,
    session_number: i + 1,
    notes: null,
    done_at: '2026-12-20T10:00:00Z',
    bookings: { id: `b-${i + 1}`, start_time: '2026-12-20T09:00:00Z', user_id: EMP1 },
  }));
  // Erste 1004 haben gültige Behandlungsnotiz, nur Nr. 1005 fehlt
  const notizen = Array.from({ length: 1004 }, (_, i) => mkNotiz({
    id: `n-${i + 1}`,
    eintrag_id: `e-${i + 1}`,
    booking_id: `b-${i + 1}`,
  }));
  const sb = erstelleSbMock({ prescriptions: [rx], prescription_sessions: sitzungen, behandlungsnotizen: notizen });
  const res = await ladeOffeneDoku(sb, { ownerId: OWNER, heuteIso: '2026-12-25' });
  assert.equal(res.verfuegbar, true);
  assert.equal(res.fehler, false);
  assert.deepEqual(res.eintraege.map((x) => x.sessionId), ['s-1005']);
});

test('Fall 29: Europe/Berlin Datum und DST-Tage (29.03. / 25.10.) ohne UTC-Versatz', () => {
  assert.equal(datumVorTagenBerlin('2026-10-25', 90), '2026-07-27');
  assert.equal(datumVorTagenBerlin('2026-03-29', 90), '2025-12-29');
  // 2026-10-24T22:30:00Z ist in Berlin bereits 25.10.2026 00:30 CEST
  const sitz = mkSitz({
    id: 's-dst',
    booking_id: 'b-dst',
    done_at: '2026-10-24T22:30:00Z',
    bookings: { id: 'b-dst', start_time: '2026-10-24T22:30:00Z', user_id: EMP1 },
  });
  const res = offeneDokuAuswerten({ sitzungen: [sitz], notizen: [], heuteIso: '2027-01-23', tage: 90 });
  assert.equal(res.length, 1);
  assert.equal(res[0].datum, '2026-10-25');
  assert.equal(res[0].datumDe, '25.10.2026');
  // Ein Tag später fällt sie aus dem 90-Tage-Fenster
  const raus = offeneDokuAuswerten({ sitzungen: [sitz], notizen: [], heuteIso: '2027-01-24', tage: 90 });
  assert.equal(raus.length, 0);
});

test('Fall 30: Ladefehler in prescription_sessions oder behandlungsnotizen meldet Fehler statt „0“', async () => {
  for (const tabelle of ['prescription_sessions', 'behandlungsnotizen']) {
    const sb = erstelleSbMock(
      { prescriptions: [mkRx()], prescription_sessions: [mkSitz()], behandlungsnotizen: [] },
      { fehlerJeTabelle: { [tabelle]: { code: '57014', message: 'timeout' } } },
    );
    const res = await ladeOffeneDoku(sb, { ownerId: OWNER, heuteIso: '2026-12-25' });
    assert.deepEqual([res.verfuegbar, res.fehler], [true, true]);
    const html = dokuOffenKarteHtml(res);
    assert.match(html, /konnte nicht geprüft werden/i);
    assert.doesNotMatch(html, /alles dokumentiert/i);
    const hinweis = dokuOffenAbrechnungHinweis(res, 'rx-1');
    assert.equal(hinweis?.art, 'warn');
    assert.match(String(hinweis?.text), /konnte nicht geprüft werden/i);
  }
});

test('Fall 31, 32, 33: Physio, Ergo und Podologie erscheinen nie unter „Dokumentation offen“', () => {
  const sitzungen = ['physio', 'ergo', 'podo'].map((b, i) => mkSitz({
    id: `s-${b}`,
    booking_id: `b-${i}`,
    prescriptions: mkRx({ id: `rx-${b}`, therapie_bereich: b }),
  }));
  const res = offeneDokuAuswerten({ sitzungen, notizen: [], heuteIso: '2026-12-25' });
  assert.deepEqual(res, []);
});

test('Fall 16, 17, 27 & legal d: Zeitraum und eigene Termine stehen in der Abfrage, nicht nur im Filter danach', async () => {
  const jeUser = (id, user, tag) => mkSitz({ id, booking_id: `b-${id}`, done_at: `${tag}T09:00:00Z`, bookings: { id: `b-${id}`, start_time: `${tag}T09:00:00Z`, user_id: user } });
  const alles = { prescriptions: [mkRx()], behandlungsnotizen: [],
    prescription_sessions: [jeUser('neu', EMP1, '2026-12-20'), jeUser('fremd', EMP2, '2026-12-20'), jeUser('alt', EMP1, '2026-01-10')] };
  const abfragen = [], gleich = [];
  const inhabung = await ladeOffeneDoku(erstelleSbMock(alles, { abfragen, gleich }), { ownerId: OWNER, heuteIso: '2026-12-25' });
  assert.deepEqual(inhabung.eintraege.map((e) => e.sessionId).sort(), ['fremd', 'neu']);
  assert.deepEqual(abfragen, [['prescription_sessions', 'done_at.gte.2026-09-25T00:00:00Z,done_at.is.null']]);
  assert.ok(!gleich.some((g) => g.includes('user_id')), 'Inhabung sieht alle Termine');
  const eigene = await ladeOffeneDoku(erstelleSbMock(alles, { gleich }), { ownerId: OWNER, heuteIso: '2026-12-25', nurUserId: EMP1 });
  assert.deepEqual(eigene.eintraege.map((e) => e.sessionId), ['neu']);
  assert.ok(gleich.includes(`prescription_sessions.bookings.user_id=${EMP1}`), 'fremde Termine werden gar nicht erst geladen');
  const rechnung = [];
  const ganz = await ladeOffeneDoku(erstelleSbMock(alles, { abfragen: rechnung }), { ownerId: OWNER, heuteIso: '2026-12-25', ohneZeitgrenze: true, prescriptionIds: ['rx-1'] });
  assert.equal(ganz.eintraege.length, 3, 'Abrechnung: alle erbrachten Einheiten der Verordnung');
  assert.deepEqual(rechnung, []);
});

test('Fall 24, 25: Nachtrag „behandlung“ schließt die Lücke, Storno öffnet sie beim nächsten Laden wieder (Liste und Abrechnung)', async () => {
  const notizen = [];
  const sb = erstelleSbMock({ prescriptions: [mkRx()], prescription_sessions: [mkSitz()], behandlungsnotizen: notizen });
  const stand = async () => {
    const liste = await ladeOffeneDoku(sb, { ownerId: OWNER, heuteIso: '2026-12-25' });
    const abr = await ladeOffeneDoku(sb, { ownerId: OWNER, heuteIso: '2026-12-25', ohneZeitgrenze: true, prescriptionIds: ['rx-1'] });
    return [liste.eintraege.length, !!dokuOffenAbrechnungHinweis(abr, 'rx-1')];
  };
  assert.deepEqual(await stand(), [1, true]);
  notizen.push(mkNotiz());
  assert.deepEqual(await stand(), [0, false]);
  notizen[0].storniert_am = '2026-12-21T08:00:00Z';
  assert.deepEqual(await stand(), [1, true]);
});

test('Fall 24, 25: Eintrag und Storno melden sich, Startseite und Überblick hören zu', () => {
  const quelle = (d) => readFileSync(new URL(d, import.meta.url), 'utf8');
  assert.equal((quelle('./behandlungsdoku.js').match(/meldeAenderung\(\);/g) || []).length, 2);
  assert.match(quelle('./behandlungsdoku.js'), /emit\('behandlungsnotizen:changed'\)/);
  assert.match(quelle('./startseite-ansicht.js'), /'behandlungsnotizen:changed'/);
  assert.match(quelle('./ueberblick-ansicht.js'), /on\('behandlungsnotizen:changed'/);
});

// Termin gelöscht: ON DELETE SET NULL leert booking_id in prescription_sessions und behandlungsnotizen.
const OHNE = { booking_id: null, bookings: null };
const ladeOhneTermin = (/** @type {any[]} */ behandlungsnotizen, sitzungen = [mkSitz(OHNE)], mehr = {}) =>
  ladeOffeneDoku(erstelleSbMock({ prescription_sessions: sitzungen, behandlungsnotizen }, mehr), { ownerId: OWNER, heuteIso: '2026-12-25' });

test('Fall 21, 24: Termin gelöscht und dokumentiert → nicht offen; ein Eintrag deckt zwei Einheiten desselben Tages', async () => {
  assert.equal((await ladeOhneTermin([])).eintraege.length, 1, 'ohne Eintrag offen');
  assert.deepEqual((await ladeOhneTermin([mkNotiz({ booking_id: null })])).eintraege, []);
  assert.deepEqual((await ladeOhneTermin([mkNotiz({ booking_id: null })], [mkSitz(OHNE), mkSitz({ ...OHNE, id: 's-2' })])).eintraege, []);
});

test('Fall 24, 29: ohne Termin zählt der Berliner Tag, nicht der UTC-Tag', async () => {
  const spaet = [mkSitz({ ...OHNE, done_at: '2026-12-19T23:30:00Z' })];   // Berlin: 20.12.
  assert.deepEqual((await ladeOhneTermin([mkNotiz({ booking_id: null, datum: '2026-12-20' })], spaet)).eintraege, []);
  assert.equal((await ladeOhneTermin([mkNotiz({ booking_id: null, datum: '2026-12-19' })], spaet)).eintraege.length, 1);
});

test('Fall 21: ohne Termin, Eintrag an anderem Tag → offen', async () => {
  // zweite Einheit am 22.12. hält den Abfragezeitraum weit genug, damit der Vergleich selbst geprüft wird
  const r = await ladeOhneTermin([mkNotiz({ booking_id: null, datum: '2026-12-21' })], [mkSitz(OHNE), mkSitz({ ...OHNE, id: 's-2', done_at: '2026-12-22T10:00:00Z' })]);
  assert.deepEqual(r.eintraege.map((e) => e.datum), ['2026-12-22', '2026-12-20']);
});

test('Fall 21: ohne Termin, Eintrag eines anderen Patienten → offen', async () => {
  const andere = mkSitz({ ...OHNE, id: 's-2', prescriptions: mkRx({ id: 'rx-2', patient_id: 'lead-2' }) });
  const r = await ladeOhneTermin([mkNotiz({ booking_id: null, lead_id: 'lead-2' })], [mkSitz(OHNE), andere]);
  assert.deepEqual(r.eintraege.map((e) => e.sessionId), ['s-1']);
});

test('Fall 25: ohne Termin, stornierter Eintrag → offen', async () => {
  const storno = mkNotiz({ booking_id: null, storniert_am: '2026-12-21T08:00:00Z' });
  assert.equal((await ladeOhneTermin([storno])).eintraege.length, 1);
  assert.equal(offeneDokuAuswerten({ sitzungen: [mkSitz(OHNE)], notizen: [storno], heuteIso: '2026-12-25' }).length, 1);
});

test('Fall 21: Eintrag am selben Tag zu einem anderen Termin → offen; Einheiten mit Termin bleiben streng am Termin', async () => {
  const fremd = mkNotiz({ booking_id: 'b-9' }), lose = mkNotiz({ id: 'n-2', booking_id: null });
  assert.equal((await ladeOhneTermin([fremd])).eintraege.length, 1);
  assert.equal(offeneDokuAuswerten({ sitzungen: [mkSitz(OHNE)], notizen: [fremd], heuteIso: '2026-12-25' }).length, 1);
  const beide = await ladeOhneTermin([lose], [mkSitz(), mkSitz({ ...OHNE, id: 's-2' })]);
  assert.deepEqual(beide.eintraege.map((e) => e.sessionId), ['s-1'], 'loser Eintrag deckt nur die Einheit ohne Termin');
});

test('Fall 28, 30: Einträge ohne Termin — Ladefehler meldet Fehler, Abfrage nur bei Bedarf, mit owner_id und geblättert', async () => {
  const zaehler = {};
  const kaputt = await ladeOhneTermin([mkNotiz()], [mkSitz(), mkSitz({ ...OHNE, id: 's-2' })],
    { zaehler, fehlerJeTabelle: { behandlungsnotizen: (/** @type {number} */ n) => (n === 2 ? { code: '57014', message: 'timeout' } : null) } });
  assert.deepEqual([zaehler.behandlungsnotizen, kaputt.fehler, kaputt.eintraege.length], [2, true, 0]);

  const nurTermine = {}, gleich = [];
  await ladeOhneTermin([mkNotiz()], [mkSitz()], { zaehler: nurTermine, gleich });
  assert.equal(nurTermine.behandlungsnotizen, 1, 'keine zusätzliche Abfrage, wenn alle Einheiten einen Termin haben');
  assert.ok(!gleich.includes('behandlungsnotizen.booking_id=null'));
  const lose = [];
  await ladeOhneTermin([], [mkSitz(OHNE)], { gleich: lose });
  assert.ok(lose.includes('behandlungsnotizen.booking_id=null') && lose.includes(`behandlungsnotizen.owner_id=${OWNER}`));

  const viele = Array.from({ length: 1005 }, (_, i) => mkRx({ id: `rx-${i}`, patient_id: `lead-${i}` }));
  const r = await ladeOhneTermin([...Array.from({ length: 1004 }, (_, i) => mkNotiz({ id: `x-${i}`, booking_id: null, lead_id: 'lead-0' })), mkNotiz({ booking_id: null, lead_id: 'lead-50' }), mkNotiz({ id: 'x-spaet', booking_id: null, lead_id: 'lead-1004' })],
    viele.map((prescriptions, i) => mkSitz({ ...OHNE, id: `s-${i}`, prescriptions })));
  assert.equal(r.eintraege.length, 1002);
  assert.ok(!r.eintraege.some((e) => ['lead-0', 'lead-50', 'lead-1004'].includes(e.leadId)), 'auch Seite 2 und der letzte Patientenblock zählen');
});

test('Fall 16: Einheiten einer fremden Praxis erscheinen nie, auch wenn die Datenbank sie liefern würde', async () => {
  const fremd = mkRx({ id: 'rx-fremd', owner_id: '20000000-0000-4000-8000-000000000001', patient_id: 'lead-fremd' });
  const r = await ladeOhneTermin([], [mkSitz(), mkSitz({ ...OHNE, id: 's-fremd', prescriptions: fremd }), mkSitz({ id: 's-fremd-2', prescriptions: fremd })]);
  assert.deepEqual(r.eintraege.map((e) => e.sessionId), ['s-1']);
});

test('Fall 27: mehr als 25 Lücken bleiben alle erreichbar', () => {
  const eintraege = Array.from({ length: 30 }, (_, i) => ({ sessionId: `s${i}`, leadId: `lead-${i}`, patientName: `Test ${i}`, datumDe: '20.12.2026', heilmittel: 'ST' }));
  for (const kontext of /** @type {const} */ (['neu', 'alt'])) {
    const html = dokuOffenKarteHtml({ eintraege, tage: 90 }, { kontext });
    for (let i = 0; i < 30; i++) assert.ok(html.includes(`data-doku-offen-lead="lead-${i}"`));
    assert.match(html, /<summary>Weitere 5 anzeigen<\/summary>/);
  }
});

test('Fall 31, 32: Physio und Ergo sehen weder „wird geprüft“ noch einen Ladefehler; Logopädie sieht beides', () => {
  for (const sektor of ['physiotherapy', 'ergotherapie']) {
    assert.equal(dokuOffenKarteHtml({ laden: true }, { sektor }), '');
    assert.equal(dokuOffenKarteHtml({ fehler: true }, { sektor }), '');
  }
  assert.equal(dokuOffenKarteHtml({ laden: true }, { sektor: 'praxis' }), '');
  assert.match(dokuOffenKarteHtml({ fehler: true }, { sektor: 'praxis' }), /konnte nicht geprüft werden/);
  assert.match(dokuOffenKarteHtml({ laden: true }, { sektor: 'logopaedie' }), /wird geprüft/);
  assert.match(dokuOffenKarteHtml({ fehler: true }, { sektor: 'logopaedie' }), /konnte nicht geprüft werden/);
  // Zeigte die Praxis schon Lücken, darf ein Fehler nicht wie „alles dokumentiert“ aussehen.
  assert.match(dokuOffenKarteHtml({ fehler: true, bekannt: true }, { sektor: 'physiotherapy' }), /konnte nicht geprüft werden/);
});

test('Fall 05, 07: unklarer Ausgang ist gekennzeichnet, gleiche ID und gleicher Text gelten als gespeichert', async () => {
  const eintrag = { id: 'n-1', ownerId: OWNER, leadId: 'lead-1', datum: '2026-12-20', kategorie: 'besonderheit', text: 'müde', wichtig: false };
  const mit = (fehler, da) => ({ from: () => ({ insert: async () => ({ error: fehler }), select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: da }) }) }) }) });
  assert.deepEqual(await speichereEintrag(mit({ code: '23505' }, { id: 'n-1', text: 'müde', kategorie: 'besonderheit', wichtig: false }), eintrag), { ok: true });
  const anders = await speichereEintrag(mit({ code: '23505' }, { id: 'n-1', text: 'wach', kategorie: 'besonderheit', wichtig: false }), eintrag);
  assert.deepEqual([anders.ok, anders.unklar], [false, false]);
  const weg = await speichereEintrag({ from: () => ({ insert: async () => { throw new TypeError('Failed to fetch'); } }) }, eintrag);
  assert.deepEqual([weg.ok, weg.unklar], [false, true]);
  const abgelehnt = await speichereEintrag(mit({ code: '42501' }, null), eintrag);
  assert.deepEqual([abgelehnt.ok, abgelehnt.unklar], [false, false]);
});

test('Fall 19: dokuTabelleDa — nur ein sicheres „fehlt“ zählt als Nein', async () => {
  const sb = (error) => erstelleSbMock({ behandlungsnotizen: [] }, { fehlerJeTabelle: error ? { behandlungsnotizen: error } : {} });
  assert.equal(await dokuTabelleDa(sb({ code: '42P01' }), OWNER), false);
  assert.equal(await dokuTabelleDa(sb({ code: 'PGRST205' }), OWNER), false);
  assert.equal(await dokuTabelleDa(sb({ code: '57014' }), OWNER), true);
  assert.equal(await dokuTabelleDa(sb(null), OWNER), true);
});
