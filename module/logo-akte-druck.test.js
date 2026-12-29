/** Ausdruck der Behandlungsdokumentation (AK). Fallnummern aus review/AK/abnahmefaelle.md. Nur erfundene Daten, feste Tage. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { druckHtml, druckeAkte, ladeAkte, ohneFehlzuordnung, waehleAus } from './logo-akte-druck.js';

const OWNER = 'praxis-a', PAT = 'pat-1';
const JETZT = new Date('2026-12-20T09:30:00Z');
const wer = { ownerId: OWNER, leadId: PAT };

/** Datenbank-Attrappe: wendet Filter und Seiten wirklich an, sonst fiele eine fehlende Grenze nicht auf. */
function sbMit(tabellen, { fehler = {}, abfragen = [] } = {}) {
  const pfad = (z, p) => p.split('.').reduce((o, k) => o?.[k], z);
  return { from(t) {
    abfragen.push(t);
    let zeilen = [...(tabellen[t] || [])], einzeln = false, seite = null;
    const nur = (f) => { zeilen = zeilen.filter(f); return q; };
    const q = {
      select: () => q, order: () => q,
      eq: (k, w) => nur((z) => pfad(z, k) === w), neq: (k, w) => nur((z) => z[k] !== w), is: (k, w) => nur((z) => (z[k] ?? null) === w),
      lte: (k, w) => nur((z) => z[k] <= w), not: (k) => nur((z) => z[k] != null), in: (k, l) => nur((z) => l.includes(z[k])),
      or: (a) => nur((z) => a.split(',').some((x) => { const [k, , w] = x.split('.'); return z[k] === w; })),
      limit: (n) => { zeilen = zeilen.slice(0, n); return q; }, range: (a, b) => { seite = [a, b]; return q; }, maybeSingle: () => { einzeln = true; return q; },
      then(ok, nein) {
        let f;
        try { f = typeof fehler[t] === 'function' ? fehler[t](seite) : fehler[t]; } catch (e) { return Promise.reject(e).then(ok, nein); }
        if (f) return Promise.resolve({ data: null, error: f }).then(ok, nein);
        const aus = (seite ? zeilen.slice(seite[0], seite[1] + 1) : zeilen).slice(0, 1000);
        return Promise.resolve({ data: einzeln ? aus[0] || null : aus, error: null }).then(ok, nein);
      },
    };
    return q;
  } };
}

const notiz = (o = {}) => ({ id: 'n1', eintrag_id: 'e1', version: 1, ist_aktuell: true, owner_id: OWNER, lead_id: PAT, booking_id: null, prescription_id: null,
  datum: '2026-12-10', kategorie: 'behandlung', text: 'Atemübung', wichtig: false, verfasst_von: 'anna', created_at: '2026-12-10T09:00:00Z', storniert_am: null, ...o });
const DREI = [
  notiz({ ist_aktuell: false, text: 'Erster Stand' }),
  notiz({ id: 'n2', version: 2, ist_aktuell: false, text: 'Zweiter Stand', kategorie: 'befund', verfasst_von: OWNER, created_at: '2026-12-11T10:15:00Z' }),
  notiz({ id: 'n3', version: 3, text: 'Dritter Stand', created_at: '2026-12-12T08:00:00Z' }),
];
const tabellen = (o = {}) => ({
  profiles: [{ id: OWNER, role: 'owner', owner_first_name: 'Olga', owner_last_name: 'Inhaber', business_name: 'Erfundene Praxis', street: 'Musterweg', house_number: '1', plz: '53721', city: 'Siegburg' },
    { id: 'anna', owner_id: OWNER, role: 'employee', business_name: 'Anna Beispiel' }, { id: 'fremd', owner_id: 'praxis-b', role: 'employee', business_name: 'Fremde Kraft' }],
  leads: [{ id: PAT, owner_id: OWNER, first_name: 'Toni', last_name: 'Test', geburtsdatum: '2019-05-04' }, { id: 'pat-2', owner_id: OWNER, first_name: 'Nina', last_name: 'Nachbar' }],
  behandlungsnotizen: [notiz()], prescription_sessions: [], bookings: [], patient_dokumente: [], patient_notes: [], ...o,
});
const html = async (o, wahl = {}) => druckHtml(await ladeAkte(sbMit(tabellen(o)), wer), { jetzt: JETZT, ...wahl });
const text = (h) => h.replace(/<style>[\s\S]*?<\/style>|<script>[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const eintraegeIm = (h) => (h.match(/<tr class="e[ "]/g) || []).length;

function fensterMit(blockiert = false) {
  const w = { text: '', closed: false, close() { w.closed = true; }, document: { open() { w.text = ''; }, write(t) { w.text += t; }, close() {} } };
  return { w, fenster: { offen: 0, open() { this.offen++; return blockiert ? null : w; } } };
}
const drucke = (sb, o = {}) => druckeAkte({ supabase: sb, ...wer, darf: () => true, jetzt: JETZT, ...o });
const still = async (fn) => { const alt = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = alt; } };

test('Fall 04: Kopf und Eintrag mit Datum, Kategorie, Verfasser, Erfassungszeit; älteste zuerst; Endzeile mit Anzahl', async () => {
  const h = await html({ behandlungsnotizen: [notiz(), notiz({ id: 'x', eintrag_id: 'x', datum: '2026-11-02', kategorie: 'absprache', text: 'Früher', created_at: '2026-11-02T09:00:00Z' })] });
  const t = text(h);
  assert.match(t, /Behandlungsdokumentation Toni Test , geb\. 04\.05\.2019 Zeitraum: gesamte Dokumentation · 2 Einträge Gedruckt am 20\.12\.2026, 10:30 Uhr/);
  assert.match(t, /Erfundene Praxis Musterweg 1 53721 Siegburg/);
  assert.match(t, /02\.11\.2026 · Absprache Verfasst von Anna Beispiel · erfasst am 02\.11\.2026, 10:00 Uhr Früher[\s\S]*10\.12\.2026 · Behandlung/);
  assert.match(t, /Ende der Behandlungsdokumentation: 2 Einträge\./);
  assert.match(h, /<thead>[\s\S]*Toni Test[\s\S]*<\/thead>/);
  assert.match(h, /counter\(page\) " von " counter\(pages\)/);
  assert.doesNotMatch(h, /fälschungssicher|revisionssicher|vollständige (Patienten)?akte/i);
});

test('Fall 05, 09: drei Fassungen in Reihenfolge, jede mit Zeitpunkt, Person und Kategorie; nur die letzte gilt', async () => {
  const h = await html({ behandlungsnotizen: [DREI[2], DREI[0], DREI[1]] });
  assert.match(text(h), /Verfasst von Anna Beispiel · erfasst am 10\.12\.2026, 10:00 Uhr Fassung 1 von 3: frühere Fassung · Behandlung · 10\.12\.2026, 10:00 Uhr · Anna Beispiel Erster Stand Fassung 2 von 3: frühere Fassung · Befund · 11\.12\.2026, 11:15 Uhr · Olga Inhaber Zweiter Stand Fassung 3 von 3: gültige Fassung · Behandlung · 12\.12\.2026, 09:00 Uhr · Anna Beispiel Dritter Stand/);
  assert.equal((h.match(/class="f gilt"/g) || []).length, 1);
  assert.match(h, /class="f gilt">[\s\S]*?Dritter Stand/);
  assert.equal(eintraegeIm(h), 1);
});

test('Fall 06: ohne frühere Fassungen steht da, dass und wie viele es gibt', async () => {
  const t = text(await html({ behandlungsnotizen: DREI }, { mitFassungen: false }));
  assert.match(t, /Es gibt 2 frühere Fassungen zu 1 Eintrag\. Sie sind hier nicht abgedruckt\./);
  assert.match(t, /zuletzt geändert am 12\.12\.2026, 09:00 Uhr von Anna Beispiel · 2 frühere Fassungen nicht abgedruckt Dritter Stand/);
  assert.doesNotMatch(t, /Erster Stand|Zweiter Stand/);
  assert.doesNotMatch(text(await html({}, { mitFassungen: false })), /frühere Fassung/);
});

test('Fall 07: Nachtrag erkennbar, am selben Berliner Tag keiner', async () => {
  assert.match(text(await html({ behandlungsnotizen: [notiz({ created_at: '2026-12-14T09:00:00Z' })] })), /erfasst am 14\.12\.2026, 10:00 Uhr \(Nachtrag\)/);
  assert.doesNotMatch(text(await html({ behandlungsnotizen: [notiz({ datum: '2026-12-11', created_at: '2026-12-10T23:30:00Z' })] })), /Nachtrag/);
});

test('Fall 10: Storniertes bleibt lesbar, mit Zeitpunkt, Person, Grund, und gilt nicht mehr', async () => {
  const st = { storniert_am: '2026-12-13T07:00:00Z', storniert_von: OWNER, storno_grund: 'falscher Patient' };
  const h = await html({ behandlungsnotizen: [DREI[0], DREI[1], { ...DREI[2], ...st }] }), t = text(h);
  assert.match(t, /10\.12\.2026 · Behandlung · STORNIERT/);
  assert.match(t, /Storniert am 13\.12\.2026, 08:00 Uhr von Olga Inhaber · Grund: falscher Patient/);
  assert.match(t, /Fassung 3 von 3: letzte Fassung, storniert[\s\S]*Dritter Stand/);
  assert.doesNotMatch(t, /gültige Fassung/);
  assert.match(t, /1 Eintrag, davon 1 storniert/);
  assert.doesNotMatch(h, /line-through/);
});

test('Fall 08: alte Sitzungs- und Sammelnotizen gekennzeichnet, nie mit geratenem Zeitpunkt', async () => {
  const s = (o) => ({ id: 's1', booking_id: 'b1', status: 'done', done_at: '2026-10-19T09:00:00Z', notes: 'Alte Notiz', bookings: { id: 'b1', start_time: '2026-10-19T08:00:00Z' }, prescriptions: { owner_id: OWNER, patient_id: PAT }, ...o });
  const h = await html({
    prescription_sessions: [s(), s({ id: 's2' }), s({ id: 's3', booking_id: null, done_at: null, bookings: null, notes: 'Ohne Tag' }), s({ id: 's4', booking_id: 'b4', done_at: null, bookings: null, notes: 'Termin weg' })],
    patient_notes: [{ id: 'p', owner_id: OWNER, lead_id: PAT, doctor_notes: 'Arztwort', therapist_notes: 'Sammeltext', ai_summary: 'Kurzfassung', updated_at: '2026-09-01T10:00:00Z', geaendert_von: 'anna' }],
  }), t = text(h);
  assert.match(t, /19\.10\.2026 · Ältere Notiz: Sitzungsnotiz Verfasser und Zeitpunkt nicht erfasst Alte Notiz/);
  assert.equal(t.match(/Alte Notiz/g).length, 1, 'zwei Verordnungen, ein Termin, dieselbe Notiz');
  assert.match(t, /Ohne Datum · Ältere Notiz: Sitzungsnotiz[^·]*Ohne Tag/);
  assert.match(t, /Ohne Datum · Ältere Notiz: Sitzungsnotiz[^·]*Termin weg/);
  for (const [k, w] of [['Arztnotizen', 'Arztwort'], ['Therapeutennotizen', 'Sammeltext'], ['KI-Zusammenfassung', 'Kurzfassung']]) assert.match(t, new RegExp(`Ältere Notiz: ${k} zuletzt gespeichert: 01\\.09\\.2026, 12:00 Uhr, Anna Beispiel\\. Frühere Stände dieser Notiz sind hier nicht enthalten\\. ${w}`));
  assert.match(t, /7 Einträge, davon 6 ältere Notizen/);
});

test('Zeitraum: beide Tage zählen, Notizen ohne Datum werden genannt statt still weggelassen', async () => {
  const n = (id, datum) => notiz({ id, eintrag_id: id, datum, text: `T${datum}`, created_at: `${datum}T09:00:00Z` });
  const o = { behandlungsnotizen: [n('a', '2026-11-30'), n('b', '2026-12-01'), n('c', '2026-12-05'), n('d', '2026-12-06')], patient_notes: [{ owner_id: OWNER, lead_id: PAT, therapist_notes: 'Sammeltext' }] };
  const t = text(await html(o, { von: '2026-12-01', bis: '2026-12-05' }));
  assert.match(t, /Zeitraum: 01\.12\.2026 bis 05\.12\.2026 · 2 Einträge/);
  assert.match(t, /T2026-12-01[\s\S]*T2026-12-05/);
  assert.doesNotMatch(t, /T2026-11-30|T2026-12-06|Sammeltext/);
  assert.match(t, /1 ältere Notiz ohne Datum ist wegen des Zeitraums nicht enthalten/);
  assert.match(text(await html(o, { von: '2026-12-06' })), /Zeitraum: ab 06\.12\.2026 · 1 Eintrag/);
  assert.match(text(await html(o)), /5 Einträge[\s\S]*Sammeltext/);
});

test('Fall 19: über 1000 Einträge und über 200 Termine vollständig', async () => {
  const viele = Array.from({ length: 2101 }, (_, i) => notiz({ id: `n${i}`, eintrag_id: `e${i}`, booking_id: i < 260 ? `b${i}` : null, text: `Nr-${i}-` }));
  const bookings = Array.from({ length: 260 }, (_, i) => ({ id: `b${i}`, owner_id: OWNER, lead_id: PAT, status: 'confirmed', start_time: '2026-12-10T08:00:00Z' }));
  const h = await html({ behandlungsnotizen: viele, bookings });
  assert.equal(eintraegeIm(h), 2101);
  for (const i of [0, 259, 999, 1000, 1001, 2100]) assert.ok(h.includes(`Nr-${i}-`), String(i));
  assert.match(text(h), /Ende der Behandlungsdokumentation: 2101 Einträge/);
});

test('Fall 18: jeder Ladefehler bricht ab, auch auf der zweiten Seite; nie ein halber Ausdruck', async () => {
  const weg = { code: '57014', message: 'timeout' };
  const viele = Array.from({ length: 1001 }, (_, i) => notiz({ id: `n${i}`, eintrag_id: `e${i}` }));
  const faelle = [...['behandlungsnotizen', 'prescription_sessions', 'bookings', 'patient_dokumente', 'patient_notes', 'leads', 'profiles'].map((t) => [t, { [t]: weg }]),
    ['zweite Seite', { behandlungsnotizen: (s) => (s?.[0] >= 1000 ? weg : null) }], ['Tabelle fehlt', { behandlungsnotizen: { code: '42P01' } }]];
  await still(async () => {
    for (const [name, fehler] of faelle) {
      const { w, fenster } = fensterMit();
      const meldung = await drucke(sbMit(tabellen({ behandlungsnotizen: viele }), { fehler }), { fenster });
      assert.match(meldung, /^Es wurde nichts gedruckt\. .*konnten? nicht .*geladen werden/, name);
      assert.equal(w.closed, true, name);
      assert.doesNotMatch(w.text, /<table/, name);
    }
    const { w, fenster } = fensterMit();
    assert.match(await drucke(sbMit(tabellen(), { fehler: { profiles: () => { throw new TypeError('Failed to fetch'); } } }), { fenster }), /nichts gedruckt/);
    assert.equal(w.closed, true);
  });
});

test('Fehlt die Praxiszeile oder die Teamliste, sagt die Meldung das', async () => {
  await assert.rejects(ladeAkte(sbMit(tabellen({ profiles: [] })), wer), /Praxis- und Teamdaten/);
  await assert.rejects(ladeAkte(sbMit(tabellen(), { fehler: { profiles: { code: '57014' } } }), wer), /Praxis- und Teamdaten/);
});

test('Fehlende Fassung: kein Ausdruck', async () => {
  for (const zeilen of [[DREI[0], DREI[2]], [DREI[1], DREI[2]], [DREI[0], { ...DREI[1], ist_aktuell: true }, { ...DREI[2], ist_aktuell: false }]]) {
    await assert.rejects(ladeAkte(sbMit(tabellen({ behandlungsnotizen: zeilen })), wer), /nicht vollständig/);
  }
});

test('Fall 22: nichts von einer anderen Person oder Praxis', async () => {
  const s = (id, patient_id, owner_id) => ({ id, booking_id: null, done_at: '2026-10-19T09:00:00Z', notes: `GEHEIM ${id}`, prescriptions: { owner_id, patient_id } });
  const o = { behandlungsnotizen: [notiz(), notiz({ id: 'x', eintrag_id: 'x', lead_id: 'pat-2', text: 'GEHEIM Nachbar' }), notiz({ id: 'y', eintrag_id: 'y', owner_id: 'praxis-b', text: 'GEHEIM Praxis B' })],
    prescription_sessions: [s('s1', 'pat-2', OWNER), s('s2', PAT, 'praxis-b')],
    patient_notes: [{ owner_id: OWNER, lead_id: 'pat-2', therapist_notes: 'GEHEIM Sammel' }, { owner_id: 'praxis-b', lead_id: PAT, therapist_notes: 'GEHEIM Sammel B' }] };
  const h = await html(o);
  assert.equal(eintraegeIm(h), 1);
  assert.doesNotMatch(h, /GEHEIM|Nina|Nachbar|Fremde Kraft/);
  await assert.rejects(ladeAkte(sbMit(tabellen(o)), { ownerId: 'praxis-b', leadId: PAT }), /Patientendaten/);
});

test('Fall 23: ohne Recht „Notizen“ keine Abfrage und kein Fenster', async () => {
  const abfragen = [], { fenster } = fensterMit();
  assert.match(await drucke(sbMit(tabellen(), { abfragen }), { fenster, darf: () => false }), /Recht „Notizen“/);
  assert.deepEqual([abfragen, fenster.offen], [[], 0]);
});

test('Fall 15, 16: alles aus der Datenbank ist maskiert, Dateien nur mit Namen genannt', async () => {
  const x = '<script>alert(1)</script><img src=x onerror=alert(1)>';
  const t = tabellen({ behandlungsnotizen: [notiz({ ist_aktuell: false, text: x, kategorie: x }), notiz({ id: 'n2', version: 2, text: x, kategorie: x, storniert_am: '2026-12-13T07:00:00Z', storniert_von: 'anna', storno_grund: x })],
    patient_dokumente: [{ id: 'd', owner_id: OWNER, lead_id: PAT, notiz_id: 'n1', dateiname: x, geloescht_at: null }], patient_notes: [{ owner_id: OWNER, lead_id: PAT, therapist_notes: x }] });
  Object.assign(t.leads[0], { first_name: x }); Object.assign(t.profiles[0], { business_name: x }); Object.assign(t.profiles[1], { business_name: x });
  for (const mitFassungen of [true, false]) {
    const h = druckHtml(await ladeAkte(sbMit(t), wer), { jetzt: JETZT, mitFassungen });
    assert.doesNotMatch(h, /<img|<script>alert/);
    assert.match(h, /Dateien zum Eintrag, nicht abgedruckt: &lt;script/);
  }
});

test('Sehr langer Text steht ganz da und darf über die Seite laufen, kurzer bleibt zusammen', async () => {
  const lang = `ANFANG ${'Wort '.repeat(1590)}ENDE`;
  const h = await html({ behandlungsnotizen: [notiz({ text: lang }), notiz({ id: 'k', eintrag_id: 'k', text: 'Zeile 1\nZeile 2' })] });
  assert.ok(h.includes(lang) && h.includes('Zeile 1\nZeile 2'));
  assert.equal((h.match(/<tr class="e"/g) || []).length, 1);
  assert.equal((h.match(/<tr class="e kurz"/g) || []).length, 1);
  assert.match(h, /white-space: pre-wrap/);
});

test('Fall 14, 17: leere Akte, leerer Zeitraum, verdrehter Zeitraum und Popup-Blocker melden sich im Klartext', async () => {
  const leer = sbMit(tabellen({ behandlungsnotizen: [] }));
  const { w, fenster } = fensterMit();
  assert.equal(await drucke(leer, { fenster }), 'Es ist noch nichts dokumentiert.');
  assert.equal(w.closed, true); assert.doesNotMatch(w.text, /<table/);
  assert.match(await drucke(sbMit(tabellen()), { fenster: fensterMit().fenster, von: '2020-01-01', bis: '2020-02-01' }), /Im gewählten Zeitraum ist nichts dokumentiert/);
  assert.match(await drucke(sbMit(tabellen()), { fenster: fensterMit().fenster, von: '2026-12-02', bis: '2026-12-01' }), /„Von“ liegt nach „Bis“/);
  assert.match(await drucke(sbMit(tabellen()), { fenster: fensterMit(true).fenster }), /Popup wurde blockiert/);
});

test('Drucken: schreibt das Blatt und startet den Druck; geschlossene Auswahl druckt nichts', async () => {
  const a = fensterMit();
  assert.equal(await drucke(sbMit(tabellen()), { fenster: a.fenster }), '');
  assert.match(a.w.text, /^<!DOCTYPE html>[\s\S]*Atemübung[\s\S]*window\.print/);
  assert.equal(a.w.closed, false);
  const b = fensterMit();
  assert.equal(await drucke(sbMit(tabellen()), { fenster: b.fenster, aktiv: () => false }), '');
  assert.equal(b.w.closed, true); assert.doesNotMatch(b.w.text, /Atemübung/);
});

test('Fall 11, 13: eine Stelle für Fehlzuordnungen, heute ohne Wirkung; gesperrt heißt ohne Text', async () => {
  const akte = await ladeAkte(sbMit(tabellen({ behandlungsnotizen: [notiz(), notiz({ id: 'x', eintrag_id: 'x' })] })), wer);
  assert.equal(ohneFehlzuordnung(akte.eintraege).ausgenommen, 0);
  assert.equal(waehleAus(akte).ausgenommen, 0);
  assert.deepEqual([ohneFehlzuordnung(akte.eintraege, (e) => e.eintragId === 'x')].map((r) => [r.frei.map((e) => e.eintragId), r.ausgenommen]), [[['e1'], 1]]);
  const quelle = readFileSync(new URL('./logo-akte-druck.js', import.meta.url), 'utf8');
  assert.equal((quelle.match(/ohneFehlzuordnung\(/g) || []).length, 2, 'Definition und genau ein Aufruf');
  assert.doesNotMatch(quelle, /fehlzuordnung_am/);
});

test('Gruppentermin: Titel und Namen anderer Teilnehmer ergänzt der Ausdruck nicht', async () => {
  const h = await html({ behandlungsnotizen: [notiz({ booking_id: 'g1' })],
    bookings: [{ id: 'g1', owner_id: OWNER, lead_id: PAT, is_group: true, status: 'confirmed', start_time: '2026-12-10T08:00:00Z', customer_name: 'Nina Nachbar', services: { title: 'Gruppe Nina und Otto' } }] });
  assert.doesNotMatch(h, /Nina|Otto|Gruppe/);
  assert.match(h, /Atemübung/);
});

test('Ausgeschiedene oder unbekannte Person: Klartext statt Kennung', async () => {
  const t = text(await html({ behandlungsnotizen: [notiz({ verfasst_von: 'fremd' }), notiz({ id: 'x', eintrag_id: 'x', verfasst_von: null })] }));
  assert.match(t, /Verfasst von Name nicht hinterlegt/);
  assert.match(t, /Verfasst von Person nicht erfasst/);
  const o = tabellen(); o.profiles[1].business_name = null;
  assert.match(text(druckHtml(await ladeAkte(sbMit(o), wer), { jetzt: JETZT })), /Verfasst von Name nicht hinterlegt ·/);
});

test('Knopf nur in der Logopädie und nur über der geladenen Zeitleiste', () => {
  const quelle = readFileSync(new URL('./behandlungsdoku.js', import.meta.url), 'utf8');
  assert.match(quelle, /ctx\.sektor\?\.\(\) === 'logopaedie' \? '<button type="button" class="btn-ghost" data-doku="drucken">Dokumentation drucken<\/button>' : ''/);
  assert.equal((quelle.match(/data-doku="drucken"/g) || []).length, 1);
  assert.match(quelle, /if \(doku === 'drucken'\) return oeffneDruckauswahl\(ctx, \{ leadId, baueFenster \}\)/);
});
