// Scheibe S10: Leistungsnachweis zum Unterschreiben. „Fall NN“ = review/S10/abnahmefaelle.md. Alle Daten erfunden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ladeNachweis, nachweisDaten, nachweisHtml, druckeLeistungsnachweis, kuerzelImTeam } from './logo-leistungsnachweis.js?v=20261227e64';
import { druckenMenueHtml } from './rechnung-zur-verordnung.js?v=20261227s10';
import { verordnungDetailHtml } from './verordnung-detail.js?v=20261227s2c';

const OWNER = '10000000-0000-4000-8000-000000000001';
const RXID = '50000000-0000-4000-8000-000000000001';
const JETZT = new Date('2026-12-27T12:00:00+01:00');
const TEAM = [
  { id: OWNER, role: 'owner', owner_first_name: 'Olga', owner_last_name: 'Inhaber', business_name: 'Praxis Erfunden', street: 'Musterweg', house_number: '1', plz: '53721', city: 'Siegburg', phone: '000', ik_number: '123456789' },
  { id: 't2', role: 'employee', business_name: 'Berta Beispiel' },
  { id: 't3', role: 'employee', business_name: 'Bernd Bauer' },
  { id: 't4', role: 'employee', business_name: 'mail.adresse' },
  { id: 't5', role: 'employee', business_name: 'x@example.invalid' },
];

let lauf = 0;
const sitzung = (tag, o = {}) => {
  const n = ++lauf;
  const wann = tag ? `${tag}T09:00:00Z` : null;
  const { b, ...rest } = o;
  return { id: `s${n}`, session_number: n, status: 'done', done_at: wann, booking_id: `b${n}`, heilmittel_index: 0,
    bookings: { start_time: wann, status: 'confirmed', no_show: false, hausbesuch: false, user_id: 't2', ...b }, ...rest };
};
const offen = () => sitzung(null, { status: 'planned', booking_id: null, bookings: null });

const rxMit = (o = {}) => ({
  id: RXID, owner_id: OWNER, therapie_bereich: 'stimme', ausstellungsdatum: '2026-10-01', anzahl_einheiten: 10, doppelbehandlung: false,
  heilmittel: 'Stimmtherapie 45', heilmittel_position: '33103', heilmittel_items: [], belegnummer: null, verordnungsnummer: 3,
  leads: { first_name: 'Mia', last_name: 'Muster', geburtsdatum: '2018-03-04', patientennummer: 7 },
  prescription_sessions: [], ...o,
});

const html = (rx, team = TEAM, jetzt = JETZT) => nachweisHtml({ rx, team, jetzt });
const zeilen = (rx, team = TEAM, jetzt = JETZT) => nachweisDaten(rx, team, jetzt).zeilen;
const mitDatum = (z) => z.filter((r) => r.datum);

test('Fall 01: Druckmenü „Leistungsnachweis“ nur bei stimme', () => {
  const h = druckenMenueHtml({ id: 'a', rezeptart: 'kassen', bereich: 'stimme' });
  assert.match(h, /data-type="leistungsnachweis"[^>]*min-height:44px/);
  assert.match(h, /Leistungsnachweis/);
});

test('Fall 36/37/38: Physio, Ergo, Podologie ohne Eintrag, Menü unverändert (Vergleich)', () => {
  for (const rezeptart of ['kassen', 'privat']) {
    const ohne = druckenMenueHtml({ id: 'a', rezeptart });
    for (const bereich of ['physio', 'ergo', 'podo', null, undefined]) {
      assert.equal(druckenMenueHtml({ id: 'a', rezeptart, bereich }), ohne, `${bereich}`);
    }
    assert.doesNotMatch(ohne, /leistungsnachweis/i);
  }
});

test('Fall 36/37/38: Knopf im Verordnungsdetail nur bei stimme, andere Bereiche unverändert', () => {
  const detail = (b, quelle = 'physio') => verordnungDetailHtml({ id: RXID, therapie_bereich: b, rezeptart: 'kassen', status: 'confirmed', leads: {} }, { escapeHtml: String, quelle, leadId: OWNER });
  assert.match(detail('stimme'), /data-leistungsnachweis[^>]*min-height:44px/);
  for (const b of ['physio', 'ergo', null]) assert.doesNotMatch(detail(b), /data-leistungsnachweis/);
  assert.doesNotMatch(detail('podo', 'podologie'), /data-leistungsnachweis/);
});

test('Fall 02: sieben Spalten, 6 erbracht mit Datum, 4 leere Zeilen, künftiger Termin ohne Datum', () => {
  const s = ['2026-11-02', '2026-11-04', '2026-11-09', '2026-11-11', '2026-11-16', '2026-11-18'].map((t) => sitzung(t));
  s.push(sitzung('2027-01-05', { status: 'planned' }), offen(), offen(), offen());
  const rx = rxMit({ prescription_sessions: s });
  const z = zeilen(rx);
  assert.equal(z.length, 10);
  assert.deepEqual(z.map((r) => r.datum), ['02.11.2026', '04.11.2026', '09.11.2026', '11.11.2026', '16.11.2026', '18.11.2026', '', '', '', '']);
  const h = html(rx);
  const kopf = [...h.matchAll(/<th scope="col"[^>]*>(.*?)<\/th>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));
  assert.deepEqual(kopf, ['Datum', 'Leistung (Therapie, ED, BD)', 'Regel&shy;behandlungs&shy;zeit', 'Haus&shy;besuch', 'Kürzel der Behandelnden', 'TML', 'Unterschrift']);
  assert.doesNotMatch(h, /05\.01\.2027/);
  assert.match(h, /Einzeltherapie/);
  assert.match(h, /45 Min/);
});

test('Fall 02: done in der Zukunft ist nicht erbracht', () => {
  const rx = rxMit({ prescription_sessions: [sitzung('2026-12-28')] });
  assert.equal(mitDatum(zeilen(rx)).length, 0);
});

test('Fall 06: nicht erschienen, storniert, zurückgenommen nie mit Datum', () => {
  const rx = rxMit({ prescription_sessions: [
    sitzung('2026-11-02', { b: { no_show: true } }),
    sitzung('2026-11-03', { b: { status: 'no_show' } }),
    sitzung('2026-11-04', { b: { status: 'cancelled' } }),
    sitzung('2026-11-05', { status: 'cancelled' }),
    sitzung('2026-11-06', { status: 'no_show' }),
    sitzung('2026-11-09', { status: 'planned', done_at: null }),
    sitzung('2026-11-10', { status: 'planned' }),
  ] });
  const z = zeilen(rx);
  assert.equal(mitDatum(z).length, 0);
  assert.equal(z.length, 10);
  assert.doesNotMatch(html(rx), /\d\d\.11\.2026/);
});

test('Fall 04: Doppelbehandlung = zwei Zeilen je Termin, ungerade Menge endet einfach, wörtlicher Hinweis', () => {
  const rx = rxMit({ anzahl_einheiten: 5, doppelbehandlung: true, prescription_sessions: [sitzung('2026-11-02'), sitzung('2026-11-04'), sitzung('2026-11-09')] });
  assert.deepEqual(zeilen(rx).map((r) => r.datum), ['02.11.2026', '02.11.2026', '04.11.2026', '04.11.2026', '09.11.2026']);
  assert.match(html(rx), /Doppelbehandlung: Bitte zwei Zeilen auf der Verordnung ausfüllen und beide unterschreiben lassen\./);
  assert.doesNotMatch(html(rxMit()), /Doppelbehandlung: Bitte zwei Zeilen/);
});

test('S3: mehrere Heilmittel — jede Einheit zeigt ihre eigene Leistung, Doppelbehandlung je Zeile', () => {
  const rx = rxMit({ anzahl_einheiten: 7, heilmittel_items: [
    { code: '33102', einheiten: 3 }, { code: '33222', einheiten: 4, doppelbehandlung: true },
  ], prescription_sessions: [sitzung('2026-11-02'), sitzung('2026-11-03', { heilmittel_index: 1 })] });
  assert.deepEqual(zeilen(rx).map((r) => [r.datum, r.leistung, r.zeit]), [
    ['02.11.2026', 'Einzeltherapie', '30 Min'],
    ['03.11.2026', 'Gruppentherapie', '45 Min'], ['03.11.2026', 'Gruppentherapie', '45 Min'],
    ['', '', ''], ['', '', ''], ['', '', ''], ['', '', ''],
  ]);
});

test('Fall 05 (soweit ohne Tabelle): Position X3010/X3011 heißt ED/BD', () => {
  const rx = rxMit({ heilmittel_position: '33010', prescription_sessions: [sitzung('2026-11-02')] });
  assert.equal(zeilen(rx)[0].leistung, 'ED');
  assert.equal(zeilen(rx)[0].zeit, '60 Min');
  assert.equal(zeilen(rxMit({ heilmittel_position: 'X3011', prescription_sessions: [sitzung('2026-11-02')] }))[0].leistung, 'BD');
});

test('Fall 02: Hausbesuch und Kürzel; ohne Termin bleiben beide leer', () => {
  const rx = rxMit({ prescription_sessions: [
    sitzung('2026-11-02', { b: { hausbesuch: true } }), sitzung('2026-11-03', { b: { user_id: OWNER } }),
    sitzung('2026-11-04', { booking_id: null, bookings: null }),
  ] });
  assert.deepEqual(zeilen(rx).slice(0, 3).map((r) => [r.hausbesuch, r.kuerzel]), [['HB', 'Beispiel'], ['–', 'OI'], ['', '']]);
});

test('E58.2: Kürzel aus Vor- und Nachname, Doppelte mit Nachname, nie Praxisname oder Mail', () => {
  const k = kuerzelImTeam(TEAM, OWNER);
  assert.equal(k.get(OWNER), 'OI');
  assert.equal(k.get('t2'), 'Beispiel');   // Berta Beispiel und Bernd Bauer: beide BB
  assert.equal(k.get('t3'), 'Bauer');
  assert.equal(k.get('t4'), undefined);
  assert.equal(k.get('t5'), undefined);
  const ohne = kuerzelImTeam([{ id: OWNER, role: 'owner', business_name: 'Praxis Am Markt' }, { id: 'e', role: 'employee', business_name: 'Praxis Am Markt' }], OWNER);
  assert.equal(ohne.size, 0);
  const gleich = kuerzelImTeam([{ id: 'a', role: 'employee', business_name: 'Anna Berg' }, { id: 'b', role: 'employee', business_name: 'Alex Berg' }], OWNER);
  assert.deepEqual([gleich.get('a'), gleich.get('b')], ['Anna Berg', 'Alex Berg']);
});

const alterZeile = (geb, tag) => zeilen(rxMit({ leads: { first_name: 'K', last_name: 'K', geburtsdatum: geb }, prescription_sessions: [sitzung(tag)] }))[0].vertretung;

test('Fall 07: Tag vor dem 7. Geburtstag — Vertretung Pflicht', () => {
  assert.match(alterZeile('2019-11-03', '2026-11-02'), /Pflicht/);
  const h = html(rxMit({ leads: { first_name: 'K', last_name: 'K', geburtsdatum: '2021-01-01' }, prescription_sessions: [sitzung('2026-11-02')] }));
  assert.match(h, /Vertretung\/Betreuungsperson \(Pflicht\), Name und Funktion/);
  assert.match(h, /Die Praxis unterschreibt nie selbst\./);
  assert.doesNotMatch(h, /Fahrdienst/);
});

test('Fall 08: am 7. Geburtstag wahlweise', () => assert.match(alterZeile('2019-11-02', '2026-11-02'), /wahlweise/));
test('Fall 09: Tag vor dem 18. Geburtstag wahlweise', () => assert.match(alterZeile('2008-11-03', '2026-11-02'), /wahlweise/));
test('Fall 10: ab 18 kein Feld je Zeile, Hinweis und Handzeile bei Unfähigkeit', () => {
  assert.equal(alterZeile('2008-11-02', '2026-11-02'), '');
  const h = html(rxMit({ leads: { first_name: 'E', last_name: 'E', geburtsdatum: '1980-01-01' } }));
  assert.match(h, /Ab 18 nur, wenn die Person nicht selbst unterschreiben kann/);
  assert.match(h, /Die Praxis unterschreibt nie selbst\./);
  assert.doesNotMatch(h, /class="v"/);
});

test('Fall 11: Stichtag ist der Behandlungstag in Berlin, nicht Druck- oder UTC-Tag', () => {
  const rx = rxMit({ leads: { first_name: 'K', last_name: 'K', geburtsdatum: '2019-11-03' }, prescription_sessions: [
    sitzung('2026-11-02'),
    sitzung('2026-11-02', { done_at: '2026-11-02T23:30:00Z' }),   // in Berlin schon der 03.11.
  ] });
  const z = zeilen(rx);
  assert.match(z[0].vertretung, /Pflicht/);
  assert.equal(z[1].datum, '03.11.2026');
  assert.match(z[1].vertretung, /wahlweise/);
  assert.match(z[2].vertretung, /wahlweise/);   // leere Zeile: Alter am Drucktag
});

test('Fall 07: leere Zeilen bei Kind unter 7 nennen die Pflicht; ohne Geburtsdatum Hinweis', () => {
  const klein = zeilen(rxMit({ leads: { first_name: 'K', last_name: 'K', geburtsdatum: '2022-01-01' } }));
  assert.match(klein[0].vertretung, /unter 7 Pflicht/);
  const h = html(rxMit({ leads: { first_name: 'K', last_name: 'K', geburtsdatum: null } }));
  assert.match(h, /Geburtsdatum fehlt/);
});

test('Fall 14/15: nur der Name des Kindes, kein Notiztext, alles aus der Datenbank escaped', () => {
  const rx = rxMit({
    leads: { first_name: '<img src=x>', last_name: 'Muster', geburtsdatum: '2018-03-04', therapist_notes: 'GEHEIMNOTIZ' },
    heilmittel: '<script>alert(1)</script>', heilmittel_position: null,
    prescription_sessions: [sitzung('2026-11-02', { notes: 'GEHEIMNOTIZ', b: { customer_name: 'Anderes Kind', notes: 'GEHEIMNOTIZ' } })],
  });
  const h = html(rx, [{ ...TEAM[0], business_name: '<b>Praxis</b>', street: '"><i>', owner_first_name: '<u>', owner_last_name: '<s>' }, TEAM[1]]);
  assert.doesNotMatch(h, /GEHEIMNOTIZ|Anderes Kind|<img src=x>|<script>alert|<b>Praxis|<i>/);
  assert.match(h, /&lt;img src=x&gt;/);
});

test('Fall 03 / E58: leere Handzeilen für Vermerke, keine Haken-, Pausen- oder Diagnostik-Vorgriffe', () => {
  const h = html(rxMit());
  for (const t of ['Wechsel Einzel/Gruppe', 'Wechsel doppelt/einfach', 'Geänderte Frequenz', 'Abbruch']) assert.match(h, new RegExp(t));
  assert.doesNotMatch(h, /liegt unterschrieben vor|Pause|Diagnostiktag/);
  assert.match(h, /@page\s*\{\s*size:\s*A4/);
  assert.match(h, /thead\s*\{\s*display:\s*table-header-group/);
});

/* ── Laden ── */
function sbMit({ rx = rxMit(), team = TEAM, fehler = null, rpc = [] } = {}) {
  return {
    log: rpc,
    from(tabelle) {
      const q = {
        select(spalten) { rpc.push({ tabelle, spalten }); return q; },
        eq() { return q; }, or() { return q; },
        maybeSingle: async () => (fehler === tabelle ? { data: null, error: { message: 'weg' } } : { data: rx, error: null }),
        then: (ok, nein) => Promise.resolve(fehler === tabelle ? { data: null, error: { message: 'weg' } } : { data: team, error: null }).then(ok, nein),
      };
      return q;
    },
  };
}

test('Fall 15: die Abfrage holt weder Notizen noch Terminnamen noch Mailadressen', async () => {
  const sb = sbMit();
  await ladeNachweis(sb, RXID);
  const alles = sb.log.map((l) => l.spalten).join(' ');
  assert.doesNotMatch(alles, /notes|customer|email|\*/);
});

test('Fall 33: Ladefehler bei Verordnung/Einheiten/Terminen, Team oder Praxis = kein Blatt', async () => {
  for (const fall of [
    { fehler: 'prescriptions' }, { fehler: 'profiles' }, { rx: null }, { team: [] }, { team: null },
    { rx: rxMit({ leads: null }) },
    { rx: rxMit({ prescription_sessions: null }) },
    { rx: rxMit({ prescription_sessions: [sitzung('2026-11-02', { bookings: null })] }) },   // Termin nicht lesbar
    { rx: rxMit({ therapie_bereich: 'physio' }) },
    { rx: rxMit({ anzahl_einheiten: null }) },
  ]) await assert.rejects(ladeNachweis(sbMit(fall), RXID), undefined, JSON.stringify(Object.keys(fall)));
});

/** Fenster-Attrappe */
function fensterMit({ blockiert = false } = {}) {
  const w = { text: '', zu: false, document: { write(t) { w.text += t; }, open() { w.text = ''; }, close() {} }, close() { w.zu = true; } };
  return { w, fenster: { open: () => (blockiert ? null : w) } };
}

test('Fall 33: beim Ladefehler Meldung, Fenster zu, nichts gedruckt', async () => {
  const meldungen = [];
  const { w, fenster } = fensterMit();
  const ok = await druckeLeistungsnachweis({ supabase: sbMit({ fehler: 'profiles' }), rxId: RXID, toast: (m) => meldungen.push(m), fenster, jetzt: JETZT });
  assert.equal(ok, false);
  assert.equal(w.zu, true);
  assert.doesNotMatch(w.text, /<table/);
  assert.match(meldungen[0], /konnte nicht geladen werden/);
});

test('Fall 34: Pop-up-Blocker — klare Meldung', async () => {
  const meldungen = [];
  const { fenster } = fensterMit({ blockiert: true });
  assert.equal(await druckeLeistungsnachweis({ supabase: sbMit(), rxId: RXID, toast: (m) => meldungen.push(m), fenster, jetzt: JETZT }), false);
  assert.match(meldungen[0], /Popup wurde blockiert/);
});

test('Fall 02: Drucken schreibt das Blatt und öffnet das Fenster vor dem Laden', async () => {
  const { w, fenster } = fensterMit();
  let geoeffnetVorLaden = null;
  const sb = sbMit();
  const from = sb.from.bind(sb);
  sb.from = (t) => { geoeffnetVorLaden ??= w.text !== ''; return from(t); };
  assert.equal(await druckeLeistungsnachweis({ supabase: sb, rxId: RXID, fenster, jetzt: JETZT }), true);
  assert.equal(geoeffnetVorLaden, true);
  assert.match(w.text, /Leistungsnachweis/);
  assert.match(w.text, /window\.print/);
});

test('E58.3: beide Menü-Aufrufer geben den Bereich mit, belegOeffnen kennt den Typ', () => {
  const lies = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(lies('../dashboard.js'), /druckenMenueHtml\(\{[^}]*bereich: rx\.therapie_bereich/);
  assert.match(lies('../dashboard.js'), /if \(typ !== 'rechnung'\) return oeffneBelegDruck\(\{ rxId, typ \}/);
  assert.match(lies('./beleg-druck.js'), /if \(typ === 'leistungsnachweis'\) return druckeLeistungsnachweis\(\{ supabase, rxId, toast: showToast \}\);\s+if \(istRechnungsartig/);
  assert.match(lies('./verordnung-uebersicht.js'), /druckenMenueHtml\(\{[^}]*bereich: v\.bereich/);
  assert.match(lies('./verordnung-uebersicht.js'), /bereich: rx\.therapie_bereich/);
  // Auf der Aktenkarte hieße das Menü sonst „Zuzahlung“ und niemand fände den Leistungsnachweis darin.
  assert.match(lies('./verordnung-uebersicht.js'), /label: v\.bereich === 'stimme' \? 'Drucken' : istKasse\(v\.rezeptart\) \? 'Zuzahlung' : 'Rechnung'/);
});

test('E64: Fußblock ist die letzte Tabellenzeile, damit jede Seite Name und Verordnung trägt', () => {
  const h = html(rxMit({ anzahl_einheiten: 24 }));
  assert.match(h, /<tr class="unten"><td colspan="7">[\s\S]*Die Praxis unterschreibt nie selbst[\s\S]*<\/td><\/tr><\/tbody>\s*<\/table>/);
});

test('E64: erledigte Einheit ohne Abschlusstag bekommt nie das Datum des Termins', () => {
  const z = zeilen(rxMit({ prescription_sessions: [sitzung('2026-11-02', { done_at: null }), sitzung('2026-11-09')] }));
  assert.deepEqual(mitDatum(z).map((r) => r.datum), ['09.11.2026']);
  assert.equal(z.length, 10);
});

test('E64: eine Behandlung heißt „1 Behandlung“', () => {
  assert.match(html(rxMit({ anzahl_einheiten: 1 })), / 1 Behandlung</);
  assert.match(html(rxMit({ anzahl_einheiten: 10 })), / 10 Behandlungen</);
});

test('E64: Handzeile auch, wenn der 18. Geburtstag im nächsten Jahr liegt, sonst bei Kindern nicht', () => {
  const mit = (geburtsdatum) => html(rxMit({ leads: { ...rxMit().leads, geburtsdatum } }));
  assert.match(mit('2009-01-25'), /Ab 18, falls nicht selbst unterschrieben/);
  assert.match(mit('1980-01-01'), /Ab 18, falls nicht selbst unterschrieben/);
  assert.doesNotMatch(mit('2010-06-01'), /Ab 18, falls nicht selbst unterschrieben/);
});
