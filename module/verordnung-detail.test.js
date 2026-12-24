import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verordnungDetailHtml, sitzungZielZahl } from './verordnung-detail.js';

// Warum es diese Datei gibt:
// `verordnungDetailHtml` ist absichtlich eine reine Funktion — Zeile rein,
// HTML raus, kein DOM, kein Supabase. Genau deshalb lässt sich das nachprüfen,
// was beim Umbau der Seite in zwei Hälften (31.08.2026) am leichtesten still
// kaputtgeht: dass beide Verordnungstöpfe dieselbe Ansicht bekommen, obwohl
// ihre Spalten verschieden heissen. `anzahl_einheiten` ↔ `behandlungseinheiten`,
// `is_dringend` ↔ `dringend`, `icd10` als Spalte ↔ `icd10` als text[].
// Ein Feld an der falschen Stelle abgefragt ergibt kein Fehlschlagen, sondern
// ein stilles „—" auf dem Bildschirm.

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const PHYSIO = {
  id: 'rx1',
  status: 'in_therapy',
  ausstellungsdatum: '2026-08-01',
  anzahl_einheiten: 6,
  frequenz: '2x pro Woche',
  heilmittel: 'KG',
  icd10: 'M54.5',
  diagnosegruppe: 'WS2',
  is_dringend: true,
  verordnungsnummer: 3,
  leads: { id: 'p1', first_name: 'Anna', last_name: 'Berger', patientennummer: 12 },
  aerzte: { arzt_name: 'Dr. Schmitt', lanr: '123456789' },
  prescription_sessions: [
    { id: 's1', session_number: 1, status: 'done',    booking_id: 'b1', bookings: { start_time: '2026-08-05T09:00:00Z' } },
    { id: 's2', session_number: 2, status: 'planned', booking_id: 'b2', bookings: { start_time: '2026-08-07T09:00:00Z' } },
    { id: 's3', session_number: 3, status: 'planned', booking_id: null,  bookings: null },
  ],
};

const PODO = {
  id: 'v1',
  status: 'aktiv',
  ausstellungsdatum: '2026-08-02',
  behandlungseinheiten: 6,
  therapiefrequenz: '1x pro Woche',
  diagnosegruppe: 'DF2',
  icd10: ['E11.40', 'E11.74'],
  dringend: true,
  verordnungsnummer: 4,
  lead_id: 'p1',
  heilmittel_items: [{ code: '78010', bezeichnung: 'Podologische Behandlung', anzahl: 1 }],
  leads: { id: 'p1', first_name: 'Anna', last_name: 'Berger', patientennummer: 12 },
  aerzte: { arzt_name: 'Dr. Schmitt', lanr: '123456789' },
  podologie_behandlungen: [
    { id: 'b1', behandlungsdatum: '2026-08-03', hpnr_codes: ['78010', '78030'], betrag_gkv: 38.63 },
  ],
};

test('Entwurf ist bei Physio und Podologie sichtbar, ohne Abrechnungsstatus-Knopf', () => {
  for (const [rx, quelle] of [[{...PHYSIO,status:'parsed'},'physio'],[{...PODO,bearbeitung_status:'parsed'},'podologie']]) {
    const html=verordnungDetailHtml(rx,{escapeHtml:esc,quelle});
    assert.match(html,/Entwurf/);assert.match(html,/noch zu prüfen/);
    assert.doesNotMatch(html,/data-status-btn/);
  }
});

/* ── Kopf: Name, Nummer, Status ───────────────────────────────────────────── */

test('Kopfzeile trägt Name, Belegnummer und Status — in beiden Töpfen', () => {
  const p = verordnungDetailHtml(PHYSIO, { escapeHtml: esc, quelle: 'physio' });
  assert.match(p, /Anna Berger/);
  assert.match(p, /12-3/);              // Patienten-Nr. + Verordnungs-Nr.
  assert.match(p, /In Behandlung/);     // aus dem gemeinsamen Vokabular

  const v = verordnungDetailHtml(PODO, { escapeHtml: esc, quelle: 'podologie' });
  assert.match(v, /Anna Berger/);
  assert.match(v, /12-4/);
  assert.match(v, /In Behandlung/);
});

test('Podologie ohne Patientenakte fällt auf den Freitextnamen zurück', () => {
  // Altbestand: `lead_id` fehlt, also gibt es keinen Verbund und keine Nummer.
  const html = verordnungDetailHtml(
    { ...PODO, leads: null, lead_id: null, verordnungsnummer: null, patient_name: 'Werner Müller' },
    { escapeHtml: esc, quelle: 'podologie' },
  );
  assert.match(html, /Werner Müller/);
  assert.doesNotMatch(html, /12-/);
});

/* ── Die Spaltenfallen zwischen den Töpfen ───────────────────────────────── */

test('verordnete Menge wird je Topf aus der richtigen Spalte gelesen', () => {
  // `anzahl_einheiten` ↔ `behandlungseinheiten`. Beim Umschreiben die
  // wahrscheinlichste Verwechslung — und sie fällt nicht auf, weil ein
  // fehlender Wert nur als „—" erscheint.
  assert.match(verordnungDetailHtml(PHYSIO, { escapeHtml: esc, quelle: 'physio' }),
    /Behandlungseinheiten[\s\S]{0,200}?6/);
  assert.match(verordnungDetailHtml(PODO, { escapeHtml: esc, quelle: 'podologie' }),
    /Behandlungseinheiten[\s\S]{0,400}?6/);
});

test('Dringlichkeit wird je Topf aus der richtigen Spalte gelesen', () => {
  // `is_dringend` (Physio) ↔ `dringend` (Podologie).
  assert.match(verordnungDetailHtml(PHYSIO, { escapeHtml: esc, quelle: 'physio' }), /Dringlicher Behandlungsbedarf/);
  assert.match(verordnungDetailHtml(PODO,   { escapeHtml: esc, quelle: 'podologie' }), /Dringlicher Behandlungsbedarf/);

  const ruhig = verordnungDetailHtml({ ...PODO, dringend: false }, { escapeHtml: esc, quelle: 'podologie' });
  assert.doesNotMatch(ruhig, /Dringlicher Behandlungsbedarf/);
});

test('Podologie-icd10 ist ein text[] und darf nicht als [object Object] landen', () => {
  const html = verordnungDetailHtml(PODO, { escapeHtml: esc, quelle: 'podologie' });
  assert.match(html, /E11\.40 · E11\.74/);
  assert.doesNotMatch(html, /object Object/);
});

/* ── Rechte Spalte ────────────────────────────────────────────────────────── */

test('Physio: Termine sind in vergeben und unvergeben getrennt', () => {
  const html = verordnungDetailHtml(PHYSIO, { escapeHtml: esc, quelle: 'physio' });
  assert.match(html, /vergeben/);
  assert.match(html, /unvergeben/);
  assert.match(html, /ohne Termin/);   // die Zeile ohne booking_id
});

test('Physio: ein abgesagter Termin erscheint nicht in der Liste vergebener Termine', () => {
  const rx = { ...PHYSIO, prescription_sessions: [
    { id: 'alt', session_number: 1, status: 'planned', booking_id: 'storno', bookings: { status: 'cancelled', start_time: '2026-09-09T10:00:00Z' } },
    { id: 'frei', session_number: 2, status: 'planned', booking_id: null },
  ] };
  const html = verordnungDetailHtml(rx, { escapeHtml: esc, quelle: 'physio' });
  assert.doesNotMatch(html, /09\.09\.2026/);
  assert.match(html, />0<\/span>\s*<span[^>]*> vergeben/);
  assert.match(html, />1<\/span>\s*<span[^>]*> unvergeben/);
});

test('Podologie: Verschreibung zeigt Summe und Zuzahlung, wenn sie gerechnet wurde', () => {
  const summe = { brutto: 38.63, prozent: 3.87, pauschale: 10, gesamt: 13.87, befreit: false, unbekannt: [] };
  const html = verordnungDetailHtml(PODO, { escapeHtml: esc, quelle: 'podologie', summe });
  assert.match(html, /Gesamt/);
  assert.match(html, /38,63 €/);
  assert.match(html, /13,87 €/);
});

test('Podologie: unbekannte Position wird als unvollständige Summe gemeldet', () => {
  // Eine Position ohne Katalogtreffer geht mit 0 € ein — die Summe sähe sonst
  // vollständig aus, obwohl sie es nicht ist.
  const summe = { brutto: 35.16, prozent: 3.52, pauschale: 10, gesamt: 13.52, befreit: false, unbekannt: ['79999'] };
  const html = verordnungDetailHtml(PODO, { escapeHtml: esc, quelle: 'podologie', summe });
  assert.match(html, /79999/);
  assert.match(html, /unvollständig/);
});

test('Podologie ohne Summe bleibt stehen — die Ansicht ist die Verordnung, nicht die Rechnung', () => {
  const html = verordnungDetailHtml(PODO, { escapeHtml: esc, quelle: 'podologie' });
  assert.match(html, /Verschreibung/);
  assert.doesNotMatch(html, /Gesamt/);
});

test('Podologie: Termine-Kasten sagt „nicht erfasst" statt 0, wenn die Menge fehlt', () => {
  const html = verordnungDetailHtml(
    { ...PODO, behandlungseinheiten: null },
    { escapeHtml: esc, quelle: 'podologie', termine: { vergeben: [], kandidaten: [] } },
  );
  assert.match(html, /Einheitenzahl nicht erfasst/);
});

test('Podologie: zugeordnete und zuordenbare Termine bekommen je einen eigenen Knopf', () => {
  // Beta-1 will EINEN Termin wählen, nicht alle — also je Zeile ein Knopf.
  const html = verordnungDetailHtml(PODO, {
    escapeHtml: esc, quelle: 'podologie',
    termine: {
      vergeben:   [{ id: 'b1', start_time: '2026-08-10T08:00:00Z', status: 'confirmed' }],
      kandidaten: [{ id: 'b2', start_time: '2026-08-17T08:00:00Z', status: 'confirmed' },
                   { id: 'b3', start_time: '2026-08-24T08:00:00Z', status: 'confirmed' }],
    },
  });
  assert.equal((html.match(/data-termin-binden=/g) || []).length, 2);
  assert.equal((html.match(/data-termin-loesen=/g) || []).length, 1);
});

test('Podologie: der Stift zum Bearbeiten steht bei vergebenen UND unvergebenen Terminen', () => {
  // Kemal, 04.09.2026: „ikisinide zuordnen yapilmadan öncede degistirilebilir
  // olsun yapildiktan sonrada" — ein Termin lässt sich unabhängig davon
  // bearbeiten, ob er dieser Verordnung schon zugeordnet ist.
  const html = verordnungDetailHtml(PODO, {
    escapeHtml: esc, quelle: 'podologie',
    termine: {
      vergeben:   [{ id: 'b1', start_time: '2026-08-10T08:00:00Z', status: 'confirmed' }],
      kandidaten: [{ id: 'b2', start_time: '2026-08-17T08:00:00Z', status: 'confirmed' }],
    },
  });
  assert.equal((html.match(/data-termin-bearbeiten=/g) || []).length, 2);
});

/* ── Der Riegel ───────────────────────────────────────────────────────────── */

test('abgerechnete Verordnung bietet kein Ändern der Menge an', () => {
  // `belegnummer` gesetzt = war bei der Kasse (Anlage 1 TP5 V21 Kap. 7.3).
  const html = verordnungDetailHtml(
    { ...PODO, belegnummer: '12-4', status: 'abgerechnet' },
    { escapeHtml: esc, quelle: 'podologie' },
  );
  assert.doesNotMatch(html, /data-einheiten-aendern/);
  assert.match(html, /festgeschrieben/);
});

test('laufende Verordnung bietet das Ändern an', () => {
  const html = verordnungDetailHtml(PODO, { escapeHtml: esc, quelle: 'podologie' });
  assert.match(html, /data-einheiten-aendern/);
});

test('im Physio-Topf ist die Menge nicht änderbar — dort wäre es eine Geldänderung', () => {
  const html = verordnungDetailHtml(PHYSIO, { escapeHtml: esc, quelle: 'physio' });
  assert.doesNotMatch(html, /data-einheiten-aendern/);
});

test('Ops #251: Physio/Ergo zeigt Inhaber den Knopf „Einheiten korrigieren", Angestellten nicht', () => {
  const rxPhysio = { ...PHYSIO, therapie_bereich: 'physio' };
  const htmlOwner = verordnungDetailHtml(rxPhysio, { escapeHtml: esc, quelle: 'physio', rolle: 'owner' });
  assert.match(htmlOwner, /data-physio-einheiten-korrigieren/);
  assert.match(htmlOwner, /Einheiten korrigieren/);

  const htmlEmp = verordnungDetailHtml(rxPhysio, { escapeHtml: esc, quelle: 'physio', rolle: 'employee' });
  assert.doesNotMatch(htmlEmp, /data-physio-einheiten-korrigieren/);
  assert.doesNotMatch(htmlEmp, /Einheiten korrigieren/);

  const rxBeleg = { ...PHYSIO, therapie_bereich: 'physio', belegnummer: '12-99' };
  const htmlBeleg = verordnungDetailHtml(rxBeleg, { escapeHtml: esc, quelle: 'physio', rolle: 'owner' });
  assert.doesNotMatch(htmlBeleg, /data-physio-einheiten-korrigieren/);
  assert.match(htmlBeleg, /festgeschrieben/);
});

/* ── Fluchtfunktion ───────────────────────────────────────────────────────── */

test('Freitextfelder werden maskiert', () => {
  const html = verordnungDetailHtml(
    { ...PODO, notizen: '<script>alert(1)</script>' },
    { escapeHtml: esc, quelle: 'podologie' },
  );
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
});

test('Podologie, Privat/Selbstzahler/BG: Gesamtbetrag ja, Kassenzuzahlung nein (Live-Nachtest N5-a)', () => {
  const summe = { brutto: 103.84, prozent: 10.38, pauschale: 10, gesamt: 20.38, befreit: false, unbekannt: [] };
  for (const art of ['privat', 'selbstzahler', 'bg']) {
    const html = verordnungDetailHtml({ ...PODO, rezeptart: art }, { escapeHtml: esc, quelle: 'podologie', summe });
    assert.match(html, /Gesamt/, art);
    assert.doesNotMatch(html, /Zuzahlung \(/, art);
  }
  const kasse = verordnungDetailHtml({ ...PODO, rezeptart: 'kassen' }, { escapeHtml: esc, quelle: 'podologie', summe });
  assert.match(kasse, /Zuzahlung \(/);
});

test('Multi-Heilmittel Zähler zeigt Kurznamen und erledigte Einheiten (KG 0/5 · MT 0/5)', () => {
  const rxMulti = {
    ...PHYSIO,
    therapie_bereich: 'physio',
    heilmittel_items: [
      { code: 'X0501', einheiten: 5 },
      { code: 'X1201', einheiten: 5 },
    ],
    prescription_sessions: [],
  };
  const mockKatalog = {
    physiotherapy: [
      { code: 'X0501', kuerzel: 'KG' },
      { code: 'X1201', kuerzel: 'MT' },
    ],
  };
  const html = verordnungDetailHtml(rxMulti, { escapeHtml: esc, quelle: 'physio', katalog: mockKatalog });
  assert.match(html, /KG 0\/5 · MT 0\/5/);
});

test('Sitzungen: x von N schließt stornierte Sitzungen (status: cancelled) aus', () => {
  const rx = {
    ...PHYSIO,
    anzahl_einheiten: 4,
    prescription_sessions: [
      { id: 's1', session_number: 1, status: 'done', booking_id: 'b1' },
      { id: 's2', session_number: 2, status: 'planned', booking_id: 'b2' },
      { id: 's3', session_number: 3, status: 'planned', booking_id: 'b3' },
      { id: 's4', session_number: 4, status: 'planned', booking_id: 'b4' },
      { id: 's5', session_number: 5, status: 'cancelled', booking_id: null },
      { id: 's6', session_number: 6, status: 'cancelled', booking_id: null },
    ],
  };
  const html = verordnungDetailHtml(rx, { escapeHtml: esc, quelle: 'physio' });
  assert.match(html, /1 von 4 erledigt/);
});

test('Sitzung satırı überzählig: Warn-Badge wenn Sitzung über Soll an Termin hängt', () => {
  const rx = {
    ...PHYSIO,
    anzahl_einheiten: 4,
    prescription_sessions: [
      { id: 's1', session_number: 1, status: 'done', booking_id: 'b1', bookings: { start_time: '2026-08-01T09:00:00Z' } },
      { id: 's2', session_number: 2, status: 'planned', booking_id: 'b2', bookings: { start_time: '2026-08-02T09:00:00Z' } },
      { id: 's3', session_number: 3, status: 'planned', booking_id: 'b3', bookings: { start_time: '2026-08-03T09:00:00Z' } },
      { id: 's4', session_number: 4, status: 'planned', booking_id: 'b4', bookings: { start_time: '2026-08-04T09:00:00Z' } },
      { id: 's5', session_number: 5, status: 'planned', booking_id: 'b5', bookings: { start_time: '2026-08-05T09:00:00Z' } },
    ],
  };
  const html = verordnungDetailHtml(rx, { escapeHtml: esc, quelle: 'physio' });
  assert.match(html, /überzählig – Termin absagen oder verschieben/);
});

// Umgestellt (SB, Korrektur 2): gezählt werden vergebene Einheiten, nicht die Nummer. Der Ersatz für eine
// abgesagte Sitzung trägt die Nummer 6 von 5 und ist trotzdem nicht zu viel.
const warnungen = (/** @type {Record<string, any>} */ rx, /** @type {string[]} */ stati, /** @type {(n: number) => number} */ index = () => 0) => {
  const html = verordnungDetailHtml({ ...PHYSIO, ...rx, prescription_sessions: stati.map((status, i) => ({
    id: `s${i + 1}`, session_number: i + 1, heilmittel_index: index(i + 1), status: status === 'offen' ? 'planned' : status,
    booking_id: ['offen', 'cancelled'].includes(status) ? null : `b${i + 1}`,
    bookings: ['offen', 'cancelled'].includes(status) ? null : { start_time: `2026-08-${String(i + 1).padStart(2, '0')}T09:00:00Z` },
  })) }, { escapeHtml: esc, quelle: 'physio' });
  return (html.match(/class="badge-ueberzaehlig"/g) || []).length;
};

test('überzählig bei einer Zeile: Ersatz Nr. 6 von 5 nicht, eine echte sechste vergebene Einheit schon', () => {
  const [p, d, c, o] = ['planned', 'done', 'cancelled', 'offen'];
  for (const heilmittel_items of [null, [{ code: 'X0501', einheiten: 5 }]]) {
    const rx = { anzahl_einheiten: 5, heilmittel_items };
    assert.equal(warnungen(rx, [p, p, p, p, c, p]), 0, 'Ersatz für die abgesagte Nr. 5');
    assert.equal(warnungen(rx, [d, d, c, p, p, p]), 0, 'erbrachte zählen mit, abgesagte nicht');
    assert.equal(warnungen(rx, [p, p, p, p, p, p]), 1, 'sechste vergebene');
    assert.equal(warnungen(rx, [d, d, p, p, c, p, p]), 1, 'sechste vergebene trotz Absage');
    assert.equal(warnungen(rx, [o, p, p, p, p, p]), 0, 'eine offene Zeile ist nicht vergeben');
  }
});

test('überzählig bei mehreren Zeilen: abgesagte zählen nicht mit, eine echte sechste schon', () => {
  const rx = { anzahl_einheiten: 10, heilmittel_items: [{ code: 'X0501', einheiten: 5 }, { code: 'X1201', einheiten: 5 }] };
  const zeile = (/** @type {number} */ n) => (n <= 5 ? 0 : 1);
  const p = 'planned', c = 'cancelled';
  assert.equal(warnungen(rx, [p, p, p, p, p, p, p, p, p, c, p], zeile), 0, 'Ersatz Nr. 11 für die abgesagte Nr. 10');
  assert.equal(warnungen(rx, [p, p, p, p, p, p, p, p, p, p, p], zeile), 1, 'sechste der zweiten Zeile');
});

test('sitzungZielZahl: liefert terminZielToplam als verlässliche Quelle für Gesamtmenge', () => {
  const rx = {
    anzahl_einheiten: 4,
    prescription_sessions: [
      { id: 's1', session_number: 1, status: 'done' },
      { id: 's2', session_number: 2, status: 'planned' },
      { id: 's3', session_number: 3, status: 'planned' },
      { id: 's4', session_number: 4, status: 'planned' },
      { id: 's5', session_number: 5, status: 'planned' },
      { id: 's6', session_number: 6, status: 'planned' },
    ],
  };
  // Obwohl noch 6 Sessions im Array hängen, ist das verordnete Ziel 4
  assert.equal(sitzungZielZahl(rx), 4);
});

test('Sitzung satırı heilmittel_index: Sitzung 7 (Index 1, MT) zeigt MT als Kürzel', () => {
  const rx = {
    ...PHYSIO,
    anzahl_einheiten: 10,
    heilmittel: 'X0501 – Allgemeine Krankengymnastik (KG) Einzel',
    heilmittel_position: '20501',
    heilmittel_items: [
      { code: 'X0501', bezeichnung: 'Allgemeine Krankengymnastik (KG) Einzel', einheiten: 6 },
      { code: 'X1201', bezeichnung: 'Manuelle Therapie (MT)', einheiten: 4 },
    ],
    prescription_sessions: [
      { id: 's7', session_number: 7, heilmittel_index: 1, status: 'planned', booking_id: null },
    ],
  };
  const html = verordnungDetailHtml(rx, { escapeHtml: esc, quelle: 'physio' });
  // In der Zeile der Sitzung 7 soll MT ausgewählt sein
  assert.match(html, /<option value="1" selected>MT<\/option>/);
});


// F3 (Abnahme 14.12.2026): ein umdatierter Serientermin behielt seinen Platz (29.12., 19.01., 05.01.)
// und die Sitzungsnummer 2. Liste und Ausdruck folgen dem Datum, die Nummer auch.
test('Physio: vergebene Termine nach Datum, Nummer nach Datum', () => {
  const rx = { ...PHYSIO, prescription_sessions: [
    { id: 'a', session_number: 1, status: 'planned', booking_id: 'b1', bookings: { start_time: '2026-12-29T09:00:00Z' } },
    { id: 'b', session_number: 2, status: 'planned', booking_id: 'b2', bookings: { start_time: '2027-01-19T09:00:00Z' } },
    { id: 'c', session_number: 3, status: 'planned', booking_id: 'b3', bookings: { start_time: '2027-01-05T09:00:00Z' } },
    { id: 'd', session_number: 4, status: 'planned', booking_id: null },
  ] };
  const html = verordnungDetailHtml(rx, { escapeHtml: esc, quelle: 'physio' });
  const reihe = [...html.matchAll(/>(\d)\.<\/span>[\s\S]*?(\d{2}\.\d{2}\.\d{2}|ohne Termin)/g)].map(m => m[1] + ' ' + m[2]);
  assert.deepEqual(reihe, ['1 29.12.26', '2 05.01.27', '3 19.01.27', '4 ohne Termin']);
});

// F3-Nachtrag: die Spalte „Verschreibung“ (erbrachte Sitzungen) nummeriert wie die Spalte „Termine“,
// sonst trägt derselbe umdatierte Termin in einer Ansicht zwei Nummern.
test('Physio: erbrachte Sitzungen tragen dieselbe Datumsnummer wie die Terminliste', () => {
  const rx = { ...PHYSIO, prescription_sessions: [
    { id: 'a', session_number: 1, status: 'done', booking_id: 'b1', bookings: { start_time: '2026-12-29T09:00:00Z' } },
    { id: 'b', session_number: 2, status: 'done', booking_id: 'b2', bookings: { start_time: '2027-01-19T09:00:00Z' } },
    { id: 'c', session_number: 3, status: 'done', booking_id: 'b3', bookings: { start_time: '2027-01-05T09:00:00Z' } },
  ] };
  const html = verordnungDetailHtml(rx, { escapeHtml: esc, quelle: 'physio' });
  const reihe = [...html.matchAll(/(\d)\. Sitzung[\s\S]*?(\d{2}\.\d{2}\.\d{4}|\d{2}\.\d{2}\.\d{2})/g)].map(m => m[1] + ' ' + m[2].slice(0, 5));
  assert.deepEqual(reihe, ['1 29.12', '2 05.01', '3 19.01']);
});
