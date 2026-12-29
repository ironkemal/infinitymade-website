import test from 'node:test';
import assert from 'node:assert/strict';
import { beiblattDaten, beiblattHtml, druckeBeiblatt, hatBeiblatt, ladeBeiblatt, massnahme } from './ergo-beiblatt.js';

const JETZT = new Date('2026-12-29T12:00:00Z');
const sitzung = (nr, tag, mehr = {}) => ({ id: 's' + nr, session_number: nr, status: 'done', done_at: `${tag}T09:00:00Z`, booking_id: null, heilmittel_index: 0, bookings: null, ...mehr });
const verordnung = (mehr = {}) => ({
  id: 'r1', owner_id: 'o1', therapie_bereich: 'ergo', rezeptart: 'kassen', ausstellungsdatum: '2026-12-01', anzahl_einheiten: 6,
  heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: 'X4102', heilmittel_items: null, doppelbehandlung: false,
  leads: { first_name: 'Berta', last_name: '<b>Beispiel</b>', geburtsdatum: '1980-01-01' }, prescription_sessions: [], ...mehr,
});
const texte = (rx) => beiblattDaten(rx, JETZT).zeilen.map((z) => z.text);

test('nur Kassenverordnungen der Ergotherapie, nicht Blanko', () => {
  assert.equal(hatBeiblatt({ therapie_bereich: 'ergo', rezeptart: 'kassen' }), true);
  for (const rx of [null, { therapie_bereich: 'physio', rezeptart: 'kassen' }, { therapie_bereich: 'ergo', rezeptart: 'privat' }, { therapie_bereich: 'ergo', rezeptart: 'bg' }, { therapie_bereich: 'ergo', rezeptart: 'kassen', is_blanko: true }]) {
    assert.equal(hatBeiblatt(rx), false);
  }
});

test('Maßnahmen: Wortlaut und Abkürzung nach Fragen-Antworten-Katalog Nr. 30, Analyse nie', () => {
  const kurz = (c, b) => massnahme(c, b)?.kurz ?? null;
  assert.deepEqual([kurz('54102'), kurz('X4103'), kurz('54104'), kurz('54105')], ['MFB', 'SPB', 'HLT', 'PFB']);
  assert.equal(kurz('54104', 'Neuropsychologisch orientierte Behandlung'), 'NOB');
  assert.equal(kurz('54108'), 'SPB (Beratung im Umfeld)');
  assert.equal(kurz('54210'), 'SPB (Gruppe)');
  assert.equal(kurz('54122'), 'MFB + TM');
  assert.equal(kurz('', 'Hirnleistungstraining'), 'HLT');
  assert.equal(kurz('54002', 'Analyse des ergotherapeutischen Bedarfs'), null);
});

test('erster Termin im Wortlaut, danach abgekürzt, dann leere Zeilen; Hausbesuch und TA stehen dabei', () => {
  const rx = verordnung({ ergaenzendes_heilmittel: 'Thermische Anwendung', prescription_sessions: [
    sitzung(2, '2026-12-10', { booking_id: 'b', bookings: { hausbesuch: true, status: 'done' }, ergaenzend_erbracht: true }),
    sitzung(1, '2026-12-08'),
  ] });
  const d = beiblattDaten(rx, JETZT);
  assert.deepEqual(d.zeilen.map((z) => z.datum), ['08.12.2026', '10.12.2026', '', '', '', '']);
  assert.deepEqual(d.zeilen.slice(0, 2).map((z) => z.text), ['Motorisch-funktionelle Behandlung', 'MFB + TA + HB']);
});

test('Nicht erschienen, abgesagt, geplant, ohne Abschlusstag oder in der Zukunft: kein Datum auf dem Blatt', () => {
  const rx = verordnung({ prescription_sessions: [
    sitzung(1, '2026-12-08', { bookings: { no_show: true } }), sitzung(2, '2026-12-09', { bookings: { status: 'cancelled' } }),
    sitzung(3, '2026-12-10', { status: 'planned' }), sitzung(4, '2026-12-11', { done_at: null }), sitzung(5, '2027-01-04'),
  ] });
  assert.ok(beiblattDaten(rx, JETZT).zeilen.every((z) => !z.datum && !z.text));
  assert.equal(beiblattDaten(rx, JETZT).zeilen.length, 6);
});

test('Tag nach deutscher Zeit, nicht UTC', () => {
  const rx = verordnung({ prescription_sessions: [sitzung(1, '', { done_at: '2026-12-08T23:30:00Z' })] });
  assert.equal(beiblattDaten(rx, JETZT).zeilen[0].datum, '09.12.2026');
});

test('Doppelbehandlung ist genannt; 5 Einheiten sind zwei Doppeltermine und ein einfacher', () => {
  const rx = verordnung({ anzahl_einheiten: 5, doppelbehandlung: true, prescription_sessions: [1, 2, 3].map((n) => sitzung(n, `2026-12-0${n + 1}`)) });
  assert.deepEqual(texte(rx), ['Motorisch-funktionelle Behandlung, Doppelbehandlung', 'MFB, Doppelbehandlung', 'MFB']);
});

test('mehrere Heilmittel: jede Maßnahme zuerst ausgeschrieben', () => {
  const rx = verordnung({ heilmittel_items: [{ code: 'X4102', einheiten: 2 }, { code: 'X4104', einheiten: 2 }],
    prescription_sessions: [sitzung(1, '2026-12-02'), sitzung(2, '2026-12-03', { heilmittel_index: 1 }), sitzung(3, '2026-12-04', { heilmittel_index: 1 })] });
  assert.deepEqual(texte(rx), ['Motorisch-funktionelle Behandlung', 'Hirnleistungstraining', 'HLT', '']);
});

test('unter 10 Jahren je Tag gerechnet; Serienbestätigung nur dann', () => {
  const kind = verordnung({ leads: { first_name: 'K', last_name: 'B', geburtsdatum: '2016-12-10' }, prescription_sessions: [sitzung(1, '2026-12-09'), sitzung(2, '2026-12-10')] });
  assert.deepEqual(beiblattDaten(kind, JETZT).zeilen.slice(0, 3).map((z) => z.unter10), [true, false, false]);
  assert.match(beiblattHtml({ rx: kind, praxis: {}, jetzt: JETZT }), /am Ende der Serie einmal/);
  const html = beiblattHtml({ rx: verordnung(), praxis: { business_name: 'P & P' }, jetzt: JETZT });
  assert.doesNotMatch(html, /am Ende der Serie|<b>Beispiel/);
  assert.match(html, /&lt;b&gt;Beispiel&lt;\/b&gt;/);
  assert.match(beiblattHtml({ rx: verordnung({ leads: { first_name: 'X' } }), praxis: {}, jetzt: JETZT }), /Geburtsdatum fehlt/);
});

const sb = (rx, praxis = { id: 'o1' }) => ({ from: (t) => ({ select() { return this; }, eq() { return this; }, maybeSingle: async () => (t === 'prescriptions' ? { data: rx, error: null } : { data: praxis, error: null }) }) });

test('fehlt ein Teil, gibt es kein Blatt', async () => {
  await assert.rejects(ladeBeiblatt(sb(null), 'r1'), /Verordnung konnte nicht/);
  await assert.rejects(ladeBeiblatt(sb(verordnung({ is_blanko: true })), 'r1'), /Blankoverordnungen/);
  await assert.rejects(ladeBeiblatt(sb(verordnung({ prescription_sessions: [sitzung(1, '2026-12-08', { booking_id: 'weg' })] })), 'r1'), /nicht vollständig/);
  await assert.rejects(ladeBeiblatt(sb(verordnung(), null), 'r1'), /Praxisdaten/);
  const w = { document: { write() {}, open() {}, close() {} }, zu: false, close() { this.zu = true; } }, rufe = [];
  assert.equal(await druckeBeiblatt({ supabase: sb(null), rxId: 'r1', toast: (t) => rufe.push(t), fenster: { open: () => w } }), false);
  assert.equal(w.zu, true); assert.equal(rufe.length, 1);
  assert.equal(await druckeBeiblatt({ supabase: sb(verordnung()), rxId: 'r1', toast: (t) => rufe.push(t), fenster: { open: () => null } }), false);
  assert.match(rufe[1], /blockiert/);
});
