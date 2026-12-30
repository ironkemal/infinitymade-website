import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { baueEintraege, berichtText, darfAendern, fehlerText, filtere, gruppiere, kurzfassung, ladeBerichtDoku, ladeDoku, speichereEintrag } from './behandlungsdoku-daten.js';
import { eintragHtml, filterAuswahl, letzterEintrag, oeffneEintrag, schliesseSitzungAb } from './behandlungsdoku.js';

const zeile = (o = {}) => ({ id: 'n1', eintrag_id: 'e1', version: 1, ist_aktuell: true, kategorie: 'behandlung', text: 'MT LWS', wichtig: false,
  booking_id: 'b1', prescription_id: 'r1', datum: '2026-12-01', verfasst_von: 'anna', created_at: '2026-12-01T09:00:00Z', storniert_am: null, ...o });
const sitzung = (o = {}) => ({ id: 's1', prescription_id: 'r1', booking_id: 'b1', session_number: 3, status: 'done', done_at: '2026-12-01T09:00:00Z', notes: null,
  prescriptions: { id: 'r1', heilmittel: 'KG', anzahl_einheiten: 6 }, bookings: { id: 'b1', start_time: '2026-12-01T08:00:00Z' }, ...o });

test('Fassungen: aktuelle sichtbar, Erstverfasser bleibt, Korrektor und frühere Fassung getrennt', () => {
  const [e, ...rest] = baueEintraege([zeile({ id: 'n2', version: 2, text: 'MT HWS', verfasst_von: 'chef', created_at: '2026-12-02T10:00:00Z' }), zeile({ ist_aktuell: false })],
    [{ id: 'd1', notiz_id: 'n1' }, { id: 'd2', notiz_id: 'fremd' }]);
  assert.equal(rest.length, 0);
  assert.deepEqual([e.id, e.text, e.verfasser, e.geaendertVon, e.version], ['n2', 'MT HWS', 'anna', 'chef', 2]);
  assert.deepEqual(e.fassungen.map((f) => f.text), ['MT LWS']);
  assert.deepEqual(e.anhaenge.map((d) => d.id), ['d1'], 'Anhang der alten Fassung bleibt am Eintrag');
});

test('Zeitleiste: mehrere Einträge je Termin, alte Sitzungsnotiz einmal, neueste Gruppe oben, Tag in Berliner Zeit', () => {
  const eintraege = baueEintraege([zeile(), zeile({ id: 'n3', eintrag_id: 'e3', kategorie: 'befund', created_at: '2026-12-01T09:05:00Z' }),
    zeile({ id: 'n4', eintrag_id: 'e4', booking_id: null, datum: '2026-12-10' })]);
  const alt = sitzung({ id: 's0', booking_id: 'b0', notes: 'früher', bookings: { id: 'b0', start_time: '2026-11-30T23:30:00Z' }, done_at: '2026-12-01T00:10:00Z' });
  const g = gruppiere({ eintraege, sitzungen: [sitzung(), alt, { ...alt, id: 's9', prescription_id: 'r2' }] });
  assert.deepEqual(g.map((x) => [x.datum, x.eintraege.length]), [['2026-12-10', 1], ['2026-12-01', 2], ['2026-12-01', 1]]);
  assert.equal(g[0].titel, 'Ohne Termin');
  assert.match(g[1].titel, /Einheit 3 von 6/);
  assert.equal(g[2].eintraege[0].alt, true);
});

test('Filter und Suche; storniert zählt nicht als wichtig', () => {
  const g = gruppiere({ eintraege: baueEintraege([zeile({ wichtig: true, text: 'Marcumar!' }),
    zeile({ id: 'n2', eintrag_id: 'e2', wichtig: true, storniert_am: '2026-12-02T10:00:00Z', storno_grund: 'falsch' })]) });
  assert.equal(filtere(g, { filter: 'wichtig' })[0].eintraege.length, 1);
  assert.equal(filtere(g, { suche: 'marcumar' })[0].eintraege.length, 1);
  assert.equal(filtere(g, { filter: 'ziel' }).length, 0);
  assert.deepEqual(filterAuswahl(g).map(([k]) => k), ['alle', 'wichtig', 'behandlung']);
  assert.equal(kurzfassung(g).gesamt, 1);
});

test('Therapiebericht: Internes und Storniertes bleibt draußen, älteste zuerst', () => {
  const g = gruppiere({ eintraege: baueEintraege([zeile(), zeile({ id: 'n2', eintrag_id: 'e2', kategorie: 'absprache', text: 'zahlt nicht' }),
    zeile({ id: 'n3', eintrag_id: 'e3', booking_id: null, datum: '2026-11-01', kategorie: 'befund', text: 'ROM\n90°' }),
    zeile({ id: 'n4', eintrag_id: 'e4', text: 'falscher Patient', storniert_am: '2026-12-02T10:00:00Z' })]) });
  assert.equal(berichtText(g), '01.11.2026: Befund: ROM 90°\n01.12.2026: MT LWS');
});

test('Ändern: nur Verfasser oder Inhaber, nie alt oder storniert', () => {
  const [e] = baueEintraege([zeile()]);
  assert.equal(darfAendern(e, { userId: 'anna', ownerId: 'chef' }), true);
  assert.equal(darfAendern(e, { userId: 'chef', ownerId: 'chef' }), true);
  assert.equal(darfAendern(e, { userId: 'ben', ownerId: 'chef' }), false);
  assert.equal(darfAendern({ ...e, storno: { am: '', von: null, grund: '' } }, { userId: 'anna', ownerId: 'chef' }), false);
});

test('HTML: Text, Grund, Name und Dateiname sind maskiert; Nachtrag und Korrektur sichtbar', () => {
  const x = '<img src=x onerror=1>';
  const [e] = baueEintraege([zeile({ ist_aktuell: false, text: x }), zeile({ id: 'n2', version: 2, text: x, verfasst_von: 'chef', created_at: '2026-12-05T10:00:00Z', storniert_am: '2026-12-06T10:00:00Z', storniert_von: 'chef', storno_grund: x })],
    [{ id: 'd', notiz_id: 'n2', dateiname: x, mime_type: 'image/png' }]);
  const html = eintragHtml(e, { namen: { anna: x, chef: 'Chef' }, datum: '2026-11-30' });
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /nachgetragen am 01\.12\.2026 · korrigiert am 05\.12\.2026 von Chef/);
  assert.match(html, /storniert am 06\.12\.2026/);
});

const sbMit = (antworten) => ({ from: (t) => { const k = new Proxy({}, { get: (_, n) => n === 'then' ? (ok) => ok(antworten[t] || { data: [], error: null }) : () => k }); return k; } });

test('Laden: fehlende Tabelle ≠ Fehler ≠ leer', async () => {
  const wer = { ownerId: 'o', leadId: 'l' };
  assert.equal((await ladeDoku(sbMit({ behandlungsnotizen: { data: null, error: { code: '42P01' } } }), wer)).verfuegbar, false);
  const f = await ladeDoku(sbMit({ behandlungsnotizen: { data: null, error: { code: '57014' } } }), wer);
  assert.deepEqual([f.verfuegbar, f.fehler], [true, true]);
  const a = await ladeDoku(sbMit({ behandlungsnotizen: { data: [zeile()], error: null }, patient_dokumente: { data: null, error: { code: '57014' } } }), wer);
  assert.deepEqual([a.fehler, a.anhangFehler, a.gruppen.length], [false, true, 1]);
});

test('Speichern: Wiederholung mit gleicher id gilt als gespeichert, geänderter Text nicht', async () => {
  const eintrag = { id: 'x', ownerId: 'o', leadId: 'l', datum: '2026-12-01', kategorie: 'behandlung', text: 'A', wichtig: false };
  const sb = (da) => ({ from: () => ({ insert: async () => ({ error: { code: '23505' } }), select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: da }) }) }) }) });
  assert.equal((await speichereEintrag(sb({ text: 'A', kategorie: 'behandlung', wichtig: false }), eintrag)).ok, true);
  assert.equal((await speichereEintrag(sb({ text: 'B', kategorie: 'behandlung', wichtig: false }), eintrag)).ok, false);
  let gesendet;
  await speichereEintrag({ from: () => ({ insert: async (z) => { gesendet = z; return { error: null }; } }) }, { ...eintrag, basis: baueEintraege([zeile({ version: 1 })])[0] });
  assert.deepEqual([gesendet.eintrag_id, gesendet.version], ['e1', 2]);
  assert.match(fehlerText({ code: 'P0001', message: 'PRAXIS_NUR_LESEN' }), /Nur Lesen/);
  assert.match(fehlerText(new TypeError('Failed to fetch')), /nicht bestätigt/);
});

test('Letzter Eintrag beim Abschließen: anderer Termin, nur Behandlung', () => {
  const g = gruppiere({ eintraege: baueEintraege([zeile({ id: 'n9', eintrag_id: 'e9', booking_id: null, datum: '2026-12-10', kategorie: 'absprache' }), zeile()]) });
  assert.equal(letzterEintrag(g, 'andere')?.text, 'MT LWS');
  assert.equal(letzterEintrag(g, 'b1'), null);
});

test('Zeitraum: beide Randtage zählen mit, offen nach einer Seite, ohne Datum nur ohne Zeitraum', () => {
  const g = [...gruppiere({ eintraege: baueEintraege(['2026-11-01', '2026-11-15', '2026-12-01'].map((datum, i) => zeile({ id: `n${i}`, eintrag_id: `e${i}`, booking_id: null, datum, text: datum }))) }),
    { schluessel: 'ohne-datum', datum: '', beginn: null, titel: 'Ohne Datum', bookingId: null, eintraege: baueEintraege([zeile({ id: 'x', eintrag_id: 'x', text: 'undatiert' })]) }];
  const tage = (f) => filtere(g, f).map((x) => x.datum);
  assert.deepEqual(tage({}), ['2026-12-01', '2026-11-15', '2026-11-01', ''], 'ohne Zeitraum fehlt nichts');
  assert.deepEqual(tage({ von: '2026-11-01', bis: '2026-11-15' }), ['2026-11-15', '2026-11-01']);
  assert.deepEqual(tage({ von: '2026-11-15' }), ['2026-12-01', '2026-11-15']);
  assert.deepEqual(tage({ bis: '2026-11-14' }), ['2026-11-01']);
  assert.deepEqual(tage({ von: '2027-01-01' }), []);
  assert.equal(berichtText(filtere(g, { von: '2026-11-15', bis: '2026-11-15' })), '15.11.2026: 2026-11-15');
});

const RX = { data: { owner_id: 'o', patient_id: 'l' }, error: null };
const FEHLT = { data: null, error: { code: '42P01' } };

test('Bericht: nur Einträge dieser Verordnung, Internes sichtbar aber nie im Text, Storniertes gar nicht', async () => {
  const d = await ladeBerichtDoku(sbMit({ prescriptions: RX, behandlungsnotizen: { data: [zeile(),
    zeile({ id: 'n2', eintrag_id: 'e2', kategorie: 'absprache', text: 'zahlt nicht' }), zeile({ id: 'n3', eintrag_id: 'e3', kategorie: 'besonderheit', text: 'Marcumar' }),
    zeile({ id: 'n4', eintrag_id: 'e4', text: 'falscher Patient', storniert_am: '2026-12-02T10:00:00Z' }),
    zeile({ id: 'n5', eintrag_id: 'e5', booking_id: 'b9', prescription_id: 'r2', text: 'andere Verordnung' })], error: null },
    prescription_sessions: { data: [sitzung()], error: null } }), 'r1');
  assert.equal(d.fehler, false);
  assert.deepEqual(d.gruppen.flatMap((g) => g.eintraege).map((e) => e.text), ['MT LWS', 'zahlt nicht', 'Marcumar']);
  assert.equal(berichtText(d.gruppen), '01.12.2026: MT LWS');
});

test('Bericht: Tabelle fehlt oder ist leer → alte Sitzungsnotizen, auch ohne Datum; Tag in Berliner Zeit', async () => {
  const ohne = { booking_id: null, bookings: null };
  const alt = { data: [sitzung({ ...ohne, id: 'a', done_at: '2026-11-09T23:30:00Z', notes: ' NRS 6.\n Übung gezeigt ' }),
    sitzung({ ...ohne, id: 'b', done_at: '2026-11-16T08:00:00Z', notes: '  ' }), sitzung({ ...ohne, id: 'c', done_at: null, notes: 'ohne Datum' })], error: null };
  for (const behandlungsnotizen of [FEHLT, { data: [], error: null }]) {
    const d = await ladeBerichtDoku(sbMit({ prescriptions: RX, behandlungsnotizen, prescription_sessions: alt }), 'r1');
    assert.equal(berichtText(d.gruppen), 'ohne Datum\n10.11.2026: NRS 6. Übung gezeigt');
  }
  const leer = await ladeBerichtDoku(sbMit({ prescriptions: RX, behandlungsnotizen: FEHLT }), 'r1');
  assert.deepEqual([leer.fehler, leer.gruppen], [false, []]);
});

test('Bericht: gleichlautende Notiz einer anderen Verordnung am selben Tag verdrängt die eigene nicht', async () => {
  const ohne = { booking_id: null, bookings: null, notes: 'wie gehabt' };
  const eigene = sitzung({ ...ohne, id: 's2' });
  const abfragen = [{ data: [sitzung({ ...ohne, id: 's1', prescription_id: 'r2' }), eigene], error: null }, { data: [eigene], error: null }];
  const sb = sbMit({ prescriptions: RX });
  // Erste Abfrage der Sitzungen: nur diese Verordnung, zweite (ladeDoku): alle des Patienten.
  const d = await ladeBerichtDoku({ from: (t) => (t === 'prescription_sessions' ? sbMit({ [t]: abfragen.pop() }).from(t) : sb.from(t)) }, 'r1');
  assert.equal(berichtText(d.gruppen), '01.12.2026: wie gehabt');
});

test('Bericht: zwei Verordnungen am selben Termin: ausdrücklich Fremdes bleibt draußen, Eigenes und nicht Zugeordnetes bleibt', async () => {
  const doku = (rxId) => ladeBerichtDoku(sbMit({ prescriptions: RX, behandlungsnotizen: { data: [zeile(),
    zeile({ id: 'n2', eintrag_id: 'e2', prescription_id: 'r2', text: 'Knie mobilisiert' }),
    zeile({ id: 'n3', eintrag_id: 'e3', prescription_id: null, text: 'ohne Verordnung' }),
    zeile({ id: 'n4', eintrag_id: 'e4', prescription_id: null, booking_id: 'b9', text: 'anderer Termin' })], error: null },
    prescription_sessions: { data: [sitzung({ notes: 'alt eigen' }), sitzung({ id: 's2', prescription_id: 'r2', notes: 'alt fremd' })], error: null } }), rxId);
  const texte = async (rxId) => (await doku(rxId)).gruppen.flatMap((g) => g.eintraege).map((e) => e.text).sort();
  assert.deepEqual(await texte('r1'), ['MT LWS', 'alt eigen', 'ohne Verordnung']);
  assert.deepEqual(await texte('r2'), ['Knie mobilisiert', 'alt fremd', 'ohne Verordnung']);
});

test('Bericht: dieselbe alte Notiz an beiden Verordnungen eines Termins steht in beiden Berichten genau einmal', async () => {
  const beide = { data: [sitzung({ notes: 'wie gehabt' }), sitzung({ id: 's2', prescription_id: 'r2', notes: 'wie gehabt' })], error: null };
  for (const rxId of ['r1', 'r2']) assert.equal(berichtText((await ladeBerichtDoku(sbMit({ prescriptions: RX, prescription_sessions: beide }), rxId)).gruppen), '01.12.2026: wie gehabt', rxId);
});

test('Bericht: jeder Lesefehler heißt „unbekannt“, nie „nichts dokumentiert“', async () => {
  const weg = { data: null, error: { code: '57014' } };
  for (const t of ['prescriptions', 'prescription_sessions', 'behandlungsnotizen', 'bookings']) {
    assert.equal((await ladeBerichtDoku(sbMit({ prescriptions: RX, [t]: weg }), 'r1')).fehler, true, t);
  }
  assert.equal((await ladeBerichtDoku({ from: () => { throw new Error('offline'); } }, 'r1')).fehler, true);
});

/* ── Lokales Diktat in beiden Fenstern (28.12.2026) ── */

// Dieselbe Modul-Instanz wie behandlungsdoku.js: Node trennt Module nach ?v=.
const { setzeDiktatLokal } = await import(`./diktat.js${/diktat\.js(\?v=\w+)/.exec(readFileSync(new URL('./behandlungsdoku.js', import.meta.url), 'utf8'))[1]}`);

/** Kleines DOM: innerHTML wird zu einer flachen Liste, angehängte Elemente bilden einen echten Baum. */
function knoten(tag, doc, attr = {}) {
  const klassen = new Set((attr.class || '').split(' ').filter(Boolean)), hoerer = {};
  const passt = (e, s) => (s.match(/^[a-z]+|\.[\w-]+|\[[^\]]+\]|:checked|\*/g) || []).every((t) => {
    if (t[0] === '.') return e.classList.contains(t.slice(1));
    if (t === '*') return true;
    if (t === ':checked') return e.checked;
    if (t[0] === '[') { const [, n, w] = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(t); return n in e.attr && (w === undefined || e.attr[n] === w); }
    return e.tagName === t.toUpperCase();
  });
  const el = {
    tagName: tag.toUpperCase(), ownerDocument: doc, attr, children: [], parentNode: null, style: {}, hidden: 'hidden' in attr, disabled: false, readOnly: false,
    checked: 'checked' in attr, value: attr.value || '', title: '', textContent: '', selectionStart: 0, selectionEnd: 0, dataset: {},
    classList: { add: (...c) => c.forEach((x) => klassen.add(x)), remove: (...c) => c.forEach((x) => klassen.delete(x)), contains: (c) => klassen.has(c) },
    set className(v) { klassen.clear(); v.split(' ').forEach((c) => klassen.add(c)); },
    set innerHTML(html) {
      el.children = [];
      for (const [, t, a] of html.matchAll(/<([a-z]+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*>/g)) el.appendChild(knoten(t, doc, Object.fromEntries([...a.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map((m) => [m[1], m[2] || '']))));
    },
    get isConnected() { return el === doc.body || !!el.parentNode?.isConnected; },
    setAttribute: (n, w) => { attr[n] = w; }, hasAttribute: (n) => n in attr,
    addEventListener: (n, f) => { (hoerer[n] ||= []).push(f); }, dispatchEvent: (e) => { (hoerer[e.type] || []).forEach((f) => f(e)); },
    klick: () => Promise.all((hoerer.click || []).map((f) => f({ target: el, preventDefault() {}, stopPropagation() {} }))),
    appendChild: (k) => { k.remove(); k.parentNode = el; el.children.push(k); return k; }, insertBefore: (k) => el.appendChild(k),
    remove: () => { if (el.parentNode) el.parentNode.children = el.parentNode.children.filter((c) => c !== el); el.parentNode = null; },
    contains: (k) => { for (let n = k; n; n = n.parentNode) if (n === el) return true; return false; },
    closest: (s) => { for (let n = el; n; n = n.parentNode) if (s.split(', ').some((x) => passt(n, x))) return n; return null; },
    querySelectorAll: (s) => el.children.flatMap((c) => [...(s.split(', ').some((x) => passt(c, x)) ? [c] : []), ...c.querySelectorAll(s)]),
    querySelector: (s) => el.querySelectorAll(s)[0] || null, focus() {}, setSelectionRange() {}, getClientRects: () => [],
  };
  return el;
}

async function mitFenster(lokal, fn) {
  const namen = ['document', 'navigator', 'MediaRecorder', 'OfflineAudioContext', 'MutationObserver'];
  const alt = namen.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)]);
  const setze = (n, value) => Object.defineProperty(globalThis, n, { configurable: true, writable: true, value });
  const doc = { createElement: (t) => knoten(t, doc), addEventListener() {}, removeEventListener() {}, activeElement: null,
    getElementById: (id) => doc.body.querySelectorAll('*').find((e) => e.id === id || e.attr.id === id) || null };
  doc.body = knoten('body', doc);
  const stand = { gestoppt: 0, gefragt: 0, gespeichert: 0 };
  setze('document', doc);
  setze('MutationObserver', class { observe() {} disconnect() {} });
  setze('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() { stand.gestoppt++; } }] }) } });
  setze('MediaRecorder', class { state = 'inactive'; start() { this.state = 'recording'; } stop() { this.state = 'inactive'; queueMicrotask(() => { this.ondataavailable?.({ data: new Blob(['ton']) }); this.onstop?.(); }); } });
  setze('OfflineAudioContext', class { async decodeAudioData() { return { numberOfChannels: 1, getChannelData: () => new Float32Array(1600) }; } });
  const ctx = { supabase: { from: () => { stand.gespeichert++; return sbMit({}).from('x'); }, auth: { getSession: async () => { stand.gespeichert++; return { data: {} }; } } },
    getOwnerId: () => 'o', userId: () => 'o', getBusinessId: () => null, showToast() {}, frageGrund: null, darf: () => true, frage: async () => { stand.gefragt++; return true; } };
  try {
    setzeDiktatLokal({ document: doc, diktat_verfuegbar: true, diktat_lokal: lokal, getToken: async () => 't', fetchImpl: async () => Response.json({ text: 'MT LWS' }) });
    await fn({ doc, ctx, stand });
    await new Promise((r) => setTimeout(r, 60));   // verzögerter Fokus der Fenster
  } finally {
    for (const [n, d] of alt) if (d) Object.defineProperty(globalThis, n, d); else delete globalThis[n];
  }
}
const FENSTER = [
  ['dokuEintragText', '[data-speichern]', (ctx) => { oeffneEintrag(ctx, { leadId: 'l', termine: [], nachher() {} }); }],
  ['dokuAbschlussText', '[data-abschliessen]', (ctx) => { schliesseSitzungAb(ctx, { booking: { id: 'b' }, apiBase: '', findeLead: async () => null }); }],
];

test('Diktat: über die Cloud kein Mikrofon an der Dokumentation, ohne Recht „Notizen“ kein Feld', async () => {
  for (const [id, , oeffne] of FENSTER) {
    await mitFenster(false, async ({ doc, ctx }) => {
      oeffne(ctx);
      assert.ok(doc.getElementById(id), id);
      assert.equal(doc.body.querySelectorAll('.diktat-btn').length, 0, id);
    });
  }
  await mitFenster(true, async ({ doc, ctx }) => {
    schliesseSitzungAb({ ...ctx, darf: () => false }, { booking: { id: 'b' }, apiBase: '', findeLead: async () => null });
    assert.equal(doc.getElementById('dokuAbschlussText'), null);
    assert.equal(doc.body.querySelectorAll('.diktat-btn').length, 0);
  });
});

test('Diktat lokal: laufende Aufnahme sperrt das Speichern, Text zählt als Eingabe, Schließen räumt auf', async () => {
  for (const [id, speichern, oeffne] of FENSTER) {
    await mitFenster(true, async ({ doc, ctx, stand }) => {
      oeffne(ctx);
      const ov = doc.getElementById('dokuFenster'), feld = doc.getElementById(id), mikro = ov.querySelectorAll('.diktat-btn');
      assert.equal(mikro.length, 1, id);
      await mikro[0].klick(); await new Promise((r) => setTimeout(r, 5));
      assert.equal(mikro[0].classList.contains('is-recording'), true);
      const vorher = stand.gespeichert;
      await ov.querySelector(speichern).klick();
      assert.match(ov.querySelector('[data-fehler]').textContent, /Diktat läuft noch/);
      assert.equal(stand.gespeichert, vorher, 'nichts gesendet');
      await mikro[0].klick(); await new Promise((r) => setTimeout(r, 30));
      assert.equal(feld.value, 'MT LWS');
      await ov.querySelector('[data-zu]').klick();
      assert.equal(stand.gefragt, 1, 'diktierter Text löst die Rückfrage aus');
      assert.equal(feld._diktatController, undefined);
      assert.equal(ov.querySelectorAll('.diktat-btn').length, 0);
      assert.equal(doc.getElementById('dokuFenster'), null);
    });
  }
});

test('Diktat lokal: Schließen während der Aufnahme fragt nach und schaltet das Mikrofon aus', async () => {
  await mitFenster(true, async ({ doc, ctx, stand }) => {
    FENSTER[0][2](ctx);
    const ov = doc.getElementById('dokuFenster');
    await ov.querySelector('.diktat-btn').klick(); await new Promise((r) => setTimeout(r, 5));
    await ov.querySelector('[data-zu]').klick();
    assert.deepEqual([stand.gefragt, stand.gestoppt], [1, 1]);
  });
});

test('Diktat im Logo-Abschlussfenster: Mikrofon nur an „Maßnahmen“, laufende Aufnahme sperrt, danach geht es weiter', async () => {
  const oeffne = (/** @type {any} */ ctx) => schliesseSitzungAb({ ...ctx, sektor: () => 'logopaedie' }, { booking: { id: 'b', start_time: '2026-12-01T09:00:00Z', prescription_sessions: [{ prescriptions: { therapie_bereich: 'stimme' } }] }, apiBase: '', findeLead: async () => null });
  for (const lokal of [false, true]) {
    await mitFenster(lokal, async ({ doc, ctx, stand }) => {
      oeffne(ctx); await new Promise((r) => setTimeout(r, 20));
      const ov = doc.getElementById('dokuFenster'), feld = doc.getElementById('dokuAbschlussText'), mikro = ov.querySelectorAll('.diktat-btn');
      assert.ok(ov.querySelector('[data-besonderheit]') && ov.querySelector('[data-eigenuebung]') && feld, 'Logo-Fenster');
      assert.equal(mikro.length, lokal ? 1 : 0);
      if (!lokal) return;
      await mikro[0].klick(); await new Promise((r) => setTimeout(r, 5));
      const vorher = stand.gespeichert;
      await ov.querySelector('[data-abschliessen]').klick();
      assert.match(ov.querySelector('[data-fehler]').textContent, /Diktat läuft noch/);
      assert.equal(stand.gespeichert, vorher, 'nichts gesendet');
      await mikro[0].klick(); await new Promise((r) => setTimeout(r, 30));
      assert.equal(feld.value, 'MT LWS');
      await ov.querySelector('[data-abschliessen]').klick();
      assert.ok(stand.gespeichert > vorher, 'der Knopf ist nach der Meldung nicht tot');
    });
  }
});
