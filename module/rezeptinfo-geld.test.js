import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  findePosition, ermittleGeldstand, euroZustand, zahlerTyp, preisAusLeistung,
  rendereGeldzeile,
} from './rezeptinfo-geld.js';

const KATALOG = [
  { code: 'X0501', title: 'Krankengymnastik', price: 30 },
  { code: 'X1201', title: 'Manuelle Therapie', price: 40 },
];
const POS = { preis: 30, zuzahlung: null, frei: false };

// ── Wer zahlt? ─────────────────────────────────────────────────────────────
// Raten kostet in beide Richtungen Geld, deshalb gibt es „unbekannt" als
// eigenen Zustand — und nicht als stille Vorgabe.

test('die Verordnung schlägt den Patientenstamm', () => {
  assert.equal(zahlerTyp({ insurance_type: 'gkv' }, { rezeptart: 'privat' }), 'privat');
  assert.equal(zahlerTyp({ insurance_type: 'privat' }, { rezeptart: 'kassen' }), 'gkv');
});

test('ohne Angabe an der Verordnung entscheidet der Patient', () => {
  assert.equal(zahlerTyp({ insurance_type: 'privat' }, {}), 'privat');
  assert.equal(zahlerTyp({ insurance_type: 'gkv' }, {}), 'gkv');
});

test('selbstzahler und BG laufen wie privat', () => {
  assert.equal(zahlerTyp(null, { rezeptart: 'selbstzahler' }), 'privat');
  assert.equal(zahlerTyp(null, { rezeptart: 'bg' }), 'privat');
});

test('steht nirgends etwas, wird nicht geraten', () => {
  assert.equal(zahlerTyp(null, null), 'unbekannt');
  assert.equal(zahlerTyp({}, {}), 'unbekannt');
  assert.equal(zahlerTyp({ insurance_type: null }, { rezeptart: null }), 'unbekannt');
});

// ── Position finden ────────────────────────────────────────────────────────

test('Position wird in beiden Schreibweisen gefunden', () => {
  assert.equal(findePosition({ heilmittel_position: 'X0501' }, { katalog: KATALOG }).preis, 30);
  assert.equal(findePosition({ heilmittel_position: '20501' }, { katalog: KATALOG }).preis, 30);
});

test('unbekannte Position wird nicht geraten', () => {
  assert.equal(findePosition({ heilmittel_position: '99999' }, { katalog: KATALOG }), null);
  assert.equal(findePosition({}, { katalog: KATALOG }), null);
});

test('der Podologie-Katalog hat Vorrang und bringt die Zuzahlung mit', () => {
  const karte = new Map([['78010', { preis: 25, zuzahlung: 2.5 }]]);
  const p = findePosition({ heilmittel_position: '78010' }, { podoKarte: karte, katalog: KATALOG });
  assert.equal(p.quelle, 'podologie');
  assert.equal(p.zuzahlung, 2.5);
  assert.equal(p.frei, false);
});

// `zuzahlung: null` heisst im Podologie-Katalog „zuzahlungsfrei" (78220, 78530)
// — nicht „unbekannt". Die beiden dürfen nicht ineinanderlaufen.
test('zuzahlungsfreie Podologie-Position wird als frei erkannt', () => {
  const karte = new Map([['78220', { preis: 12, zuzahlung: null }]]);
  assert.equal(findePosition({ heilmittel_position: '78220' }, { podoKarte: karte }).frei, true);
});

// ── GKV: 10 % je Einheit + 10 € je Verordnung (§ 61 SGB V) ─────────────────

test('sechs Einheiten à 30 € ergeben 18 € Anteil plus 10 € Pauschale', () => {
  const st = ermittleGeldstand({ rx: { anzahl_einheiten: 6 }, erbracht: 6, zahler: 'gkv', position: POS });
  assert.equal(st.brutto, 180);
  assert.equal(st.gesamt, 28);
});

test('Mehrfach-Heilmittel: X0501x6 + X1201x6 ergibt Summe beider Posten, Einzelfall bleibt alt', () => {
  const rx = {
    anzahl_einheiten: 12,
    heilmittel_items: [
      { code: 'X0501', einheiten: 6 },
      { code: 'X1201', einheiten: 6 },
    ],
  };
  const st = ermittleGeldstand({ rx, erbracht: 0, zahler: 'gkv', katalog: KATALOG });
  // Posten 1: 6 × 30 € = 180 € (10 % = 18,00 €)
  // Posten 2: 6 × 40 € = 240 € (10 % = 24,00 €)
  // Brutto: 420,00 €
  // Prozent: 42,00 €
  // Pauschale: 10,00 €
  // Gesamt: 52,00 €
  assert.equal(st.brutto, 420);
  assert.equal(st.prozent, 42);
  assert.equal(st.pauschale, 10);
  assert.equal(st.gesamt, 52);

  // Einzelnes Heilmittel: altes Ergebnis
  const rxAlt = { anzahl_einheiten: 6 };
  const stAlt = ermittleGeldstand({ rx: rxAlt, erbracht: 6, zahler: 'gkv', position: POS });
  assert.equal(stAlt.brutto, 180);
  assert.equal(stAlt.gesamt, 28);
});

// Die Pauschale hängt an der Verordnung, nicht an der Sitzung — beim Abbruch
// sinkt nur der Prozentanteil.
test('Abbruch nach drei Sitzungen senkt den Anteil, nicht die Pauschale', () => {
  const st = ermittleGeldstand({ rx: { anzahl_einheiten: 6 }, erbracht: 3, zahler: 'gkv', position: POS });
  assert.equal(st.brutto, 90);
  assert.equal(st.pauschale, 10);
  assert.equal(st.gesamt, 19);
});

test('Befreiung setzt alles auf null', () => {
  const st = ermittleGeldstand({
    rx: { anzahl_einheiten: 6, zuzahlung_befreit: true }, erbracht: 6, zahler: 'gkv', position: POS });
  assert.equal(st.gesamt, 0);
  assert.equal(st.befreit, true);
});

// ── Privat: die volle Leistung, aus den EIGENEN Preisen ────────────────────
// Der GKV-Satz wäre hier die falsche Zahl — privat wird frei kalkuliert und
// liegt in der Regel höher. Wer den Kassensatz übernimmt, rechnet unter Wert ab.

test('privat zählt die eigene Summe, ohne Prozentanteil und ohne Pauschale', () => {
  const st = ermittleGeldstand({
    rx: { anzahl_einheiten: 6 }, erbracht: 6, zahler: 'privat',
    privat: { summe: 285, positionen: 6, offenePreise: 0 },
  });
  assert.equal(st.gesamt, 285);
  assert.equal(st.brutto, 285);
  assert.equal(st.unbekannt, false);
});

test('privat ohne hinterlegte Preise meldet eine Lücke statt 0,00 €', () => {
  const st = ermittleGeldstand({
    rx: { anzahl_einheiten: 6 }, erbracht: 6, zahler: 'privat',
    privat: { summe: 0, positionen: 6, offenePreise: 6 },
  });
  assert.equal(st.unbekannt, true);
  assert.equal(st.offenePreise, 6);
});

test('Preis kommt erst aus price, sonst aus der ersten aktiven Dauer', () => {
  assert.equal(preisAusLeistung({ price: '32.50' }), 32.5);
  assert.equal(preisAusLeistung({ price: 0, price_config: { durations: {
    20: { active: false, price: '20.00' }, 30: { active: true, price: '45.00' } } } }), 45);
  assert.equal(preisAusLeistung(null), 0);
});

// ── Was der Knopf anbietet ─────────────────────────────────────────────────

test('GKV mit offenem Betrag bietet Kassieren an', () => {
  const rx = { anzahl_einheiten: 6 };
  const st = ermittleGeldstand({ rx, erbracht: 6, zahler: 'gkv', position: POS });
  const zz = euroZustand(rx, st);
  assert.equal(zz.aktion, 'kassieren');
  assert.equal(zz.label, 'Zuzahlung');
  assert.match(zz.text, /28,00/);
});

test('nach dem Kassieren führt der Knopf zum Beleg, nicht noch einmal zur Kasse', () => {
  const rx = { anzahl_einheiten: 6, zuzahlung_kassiert_am: '2026-09-03T10:00:00Z' };
  const st = ermittleGeldstand({ rx, erbracht: 6, zahler: 'gkv', position: POS });
  assert.equal(euroZustand(rx, st).aktion, 'beleg');
});

test('privat führt zum Rechnungsentwurf über den vollen Betrag', () => {
  const rx = { anzahl_einheiten: 6 };
  const st = ermittleGeldstand({ rx, erbracht: 6, zahler: 'privat', privat: { summe: 285, positionen: 6, offenePreise: 0 } });
  const zz = euroZustand(rx, st);
  assert.equal(zz.aktion, 'rechnung');
  assert.equal(zz.label, 'Rechnungsbetrag');
  assert.match(zz.text, /285,00/);
});

// Unbekannter Zahler: der Knopf fragt, statt eine Vorgabe zu wählen.
test('ohne Kassenstatus fragt der Knopf nach', () => {
  const rx = { anzahl_einheiten: 6 };
  const st = { ...ermittleGeldstand({ rx, erbracht: 6, zahler: 'gkv', position: POS }), zahler: 'unbekannt' };
  const zz = euroZustand(rx, st);
  assert.equal(zz.aktion, 'fragen');
  assert.equal(zz.text, '?');
});

// Ohne Preis darf der Knopf NICHTS anbieten — jeder Betrag wäre geraten, und
// der Patient zahlt ihn.
test('ohne Katalogpreis bleibt der GKV-Knopf ohne Handlung', () => {
  const rx = { anzahl_einheiten: 6 };
  const st = ermittleGeldstand({ rx, erbracht: 6, zahler: 'gkv', position: null });
  const zz = euroZustand(rx, st);
  assert.equal(zz.aktion, 'keine');
  assert.equal(zz.text, '—');
});

test('ohne eigene Preise bleibt der Privat-Knopf ohne Handlung', () => {
  const rx = { anzahl_einheiten: 6 };
  const st = ermittleGeldstand({ rx, erbracht: 6, zahler: 'privat', privat: { summe: 0, positionen: 3, offenePreise: 3 } });
  assert.equal(euroZustand(rx, st).aktion, 'keine');
});

test('gar keine Verordnung ergibt keine Handlung statt eines Absturzes', () => {
  assert.equal(euroZustand(null, null).aktion, 'keine');
});

// ── Renderer: Klinische Statusachse vs. Abrechnungsachse ────────────────────

function erstelleMockElement() {
  return {
    innerHTML: '',
    querySelector(selector) {
      if (selector === '#bkRxEuroBtn') {
        return { disabled: false, onclick: null };
      }
      return null;
    },
  };
}

test('rendereGeldzeile: status billed mit abrechnung_status gesendet zeigt Abgerechnet', () => {
  const el = erstelleMockElement();
  const rx = { status: 'billed', abrechnung_status: 'gesendet', anzahl_einheiten: 6 };
  const stand = ermittleGeldstand({ rx, erbracht: 6, zahler: 'gkv', position: POS });

  rendereGeldzeile(el, { rx, stand });

  assert.ok(el.innerHTML.includes('Abgerechnet'), 'klinischer Status "Abgerechnet" wird angezeigt');
  assert.ok(!el.innerHTML.includes('gesendet'), 'Abrechnungsstatus darf nicht in den klinischen Badge rutschen');
  assert.ok(!el.innerHTML.includes('In Behandlung'), 'darf nie als in_therapy/unbekannt interpretiert werden');
  assert.ok(el.innerHTML.includes('#7c3aed'), 'Farbe von Abgerechnet (#7c3aed)');
  // Abrechnungs-/Geldberechnung bleibt unberührt
  assert.equal(stand.gesamt, 28);
  assert.equal(stand.brutto, 180);
});

test('rendereGeldzeile: status billed mit abrechnung_status in_abrechnung zeigt Abgerechnet', () => {
  const el = erstelleMockElement();
  const rx = { status: 'billed', abrechnung_status: 'in_abrechnung', anzahl_einheiten: 6 };
  const stand = ermittleGeldstand({ rx, erbracht: 6, zahler: 'gkv', position: POS });

  rendereGeldzeile(el, { rx, stand });

  assert.ok(el.innerHTML.includes('Abgerechnet'), 'klinischer Status "Abgerechnet" wird angezeigt');
  assert.ok(!el.innerHTML.includes('in_abrechnung'), 'abrechnung_status wird nicht im Badge angezeigt');
  assert.ok(!el.innerHTML.includes('In Behandlung'));
  assert.equal(stand.gesamt, 28);
});

test('rendereGeldzeile: echtes klinisches rejected bleibt Abgelehnt', () => {
  const el = erstelleMockElement();
  const rx = { status: 'rejected', abrechnung_status: 'gesendet', anzahl_einheiten: 6 };
  const stand = ermittleGeldstand({ rx, erbracht: 6, zahler: 'gkv', position: POS });

  rendereGeldzeile(el, { rx, stand });

  assert.ok(el.innerHTML.includes('Abgelehnt'), 'klinischer Status "Abgelehnt" bleibt erhalten');
  assert.ok(!el.innerHTML.includes('Abgerechnet'));
  assert.ok(!el.innerHTML.includes('gesendet'));
  assert.ok(el.innerHTML.includes('#a21caf'), 'Farbe von Abgelehnt (#a21caf)');
  assert.equal(stand.gesamt, 28);
});

test('rendereGeldzeile: fehlender klinischer Status wird nicht aus Abrechnung erraten', () => {
  const el = erstelleMockElement();
  const rx = { abrechnung_status: 'in_abrechnung', anzahl_einheiten: 6 };
  const stand = ermittleGeldstand({ rx, erbracht: 6, zahler: 'gkv', position: POS });

  rendereGeldzeile(el, { rx, stand });

  // Da rx.status fehlt (undefined), darf kein Status-Badge mit "in_abrechnung" geraten werden
  assert.ok(!el.innerHTML.includes('in_abrechnung'), 'Abrechnungsstatus wird nicht als klinischer Status angezeigt');
  assert.ok(!el.innerHTML.includes('>Status<'), 'Status-Feld bleibt leer bzw. wird nicht gerendert');
  assert.equal(stand.gesamt, 28);
});

test('zahlerTyp: Rezeptart-Alias pkv zählt als privat (wie rezeptart.js, 10.10.2026)', async () => {
  const { zahlerTyp } = await import('./rezeptinfo-geld.js');
  assert.equal(zahlerTyp({ insurance_type: 'gkv' }, { rezeptart: 'pkv' }), 'privat');
});

// ── Podologie: Zuzahlung aus dokumentierten Behandlungen (gkv-302 10.10.2026) ──

test('Podologie: Geldstand folgt den dokumentierten Behandlungen, nicht den verordneten Einheiten', async () => {
  const { ladePodoZuzahlung } = await import('./rezeptinfo-geld.js');
  const karte = new Map([['78010', { preis: 36.1, zuzahlung: 3.61 }], ['78040', { preis: 23.11, zuzahlung: 2.31 }]]);
  const q = { select: () => q, eq: () => q, is: () => Promise.resolve({ data: [
    { behandlungsdatum: '2026-10-10', hpnr_codes: ['78010', '78040'], storniert_am: null },
  ], error: null }) };
  const podo = await ladePodoZuzahlung({ sb: { from: () => q }, ownerId: 'o', rx: { id: 'r' }, ladePodoPositionen: async () => karte });
  assert.equal(podo.behandlungen, 1);
  const st = ermittleGeldstand({ rx: { anzahl_einheiten: 3 }, erbracht: 0, zahler: 'gkv', position: { preis: 36.1, zuzahlung: 3.61 }, podo });
  assert.equal(st.gesamt, 15.92);      // 3,61 + 2,31 + 10 € — nicht 3 × 3,61 + 10 = 20,83
  assert.equal(st.ausBehandlungen, true);
  assert.equal(st.unbekannt, false);
});

test('Podologie ohne Behandlung: keine Podo-Summe, Schätzung bleibt', async () => {
  const { ladePodoZuzahlung } = await import('./rezeptinfo-geld.js');
  const q = { select: () => q, eq: () => q, is: () => Promise.resolve({ data: [], error: null }) };
  assert.equal(await ladePodoZuzahlung({ sb: { from: () => q }, ownerId: 'o', rx: { id: 'r' }, ladePodoPositionen: async () => null }), null);
});

// canli-test 10.10.2026 P1: Podologie Privat/BG — Betrag aus podologie_behandlungen, €-Knopf nie gesperrt.
test('ladePodoPrivatSumme: rechnet mit den Zeilen des Rechnungseditors; BG ohne Preise → 0 + offenePreise', async () => {
  const { ladePodoPrivatSumme } = await import('./rezeptinfo-geld.js');
  const beh = [{ id: 'b1', behandlungsdatum: '2026-10-01', hpnr_codes: ['78020'] }, { id: 'b2', behandlungsdatum: '2026-10-08', hpnr_codes: ['78020'] }];
  const k = { select: () => k, eq: () => k, is: () => k, order: async () => ({ data: beh, error: null }) };
  const sb = { from: (t) => { assert.equal(t, 'podologie_behandlungen'); return k; } };
  const services = [{ code: '78020', title: 'Podologische Behandlung', price: 32.5, is_active: true }];
  const privat = await ladePodoPrivatSumme({ sb, ownerId: 'o', rx: { id: 'v', rezeptart: 'privat' }, services });
  assert.equal(privat.positionen, 2);
  assert.equal(privat.summe + privat.offenePreise * 32.5, 65); // jede Zeile: Preis ODER als Lücke gezählt, nie still 0
  const bg = await ladePodoPrivatSumme({ sb, ownerId: 'o', rx: { id: 'v', rezeptart: 'bg' }, services });
  assert.deepEqual(bg, { summe: 0, positionen: 2, offenePreise: 2 });
  assert.deepEqual(await ladePodoPrivatSumme({ sb, ownerId: 'o', rx: null }), { summe: 0, positionen: 0, offenePreise: 0 });
});

test('euroZustand: Podologie privat ohne Betrag → Rechnung bleibt erreichbar; sonst weiter „keine"', () => {
  const rx = { id: 'v', rezeptart: 'bg' };
  const st = ermittleGeldstand({ rx, zahler: 'privat', privat: { summe: 0, positionen: 2, offenePreise: 2 } });
  assert.equal(euroZustand(rx, { ...st }).aktion, 'keine');
  const z = euroZustand(rx, { ...st, rechnungOhneBetrag: true });
  assert.equal(z.aktion, 'rechnung');
  assert.equal(z.text, '—');
});

test('euroZustand: vorhandene Rechnung zeigt ihren Betrag, nicht „—" (canli-test T33)', () => {
  const rx = { id: 'v', rezeptart: 'selbstzahler' };
  const st = ermittleGeldstand({ rx, zahler: 'privat', privat: { summe: 0, positionen: 0, offenePreise: 0 } });
  const z = euroZustand(rx, { ...st, rechnungOhneBetrag: true, rechnung: { id: 'r', invoice_number: 'INV-2026-0004', total_patient: 65.21 } });
  assert.equal(z.aktion, 'rechnung');
  assert.match(z.text, /65,21/);
  assert.match(z.titel, /INV-2026-0004/);
  const ohne = euroZustand(rx, { ...st, rechnungOhneBetrag: true, rechnung: { id: 'r', invoice_number: null, total_patient: null } });
  assert.equal(ohne.text, 'vorhanden');
});

// canli-test P3 / Podologie-Vertrag § 8 (21.10.2026): nach dem ersten Kassieren kommen
// Behandlungen dazu → Rest nachkassieren; zu viel kassiert → Storno + neu kassieren.
test('euroZustand: Rest nachkassieren, zu viel kassiert, Altsystem-Abzug im Titel', () => {
  const rx = { zuzahlung_kassiert_am: '2026-10-01' };
  const rest = euroZustand(rx, { zahler: 'gkv', gesamt: 30, kassiert: 20 }, {});
  assert.equal(rest.aktion, 'kassieren');
  assert.equal(rest.betrag, 10);
  const zuViel = euroZustand(rx, { zahler: 'gkv', gesamt: 15, kassiert: 20 }, {});
  assert.equal(zuViel.aktion, 'beleg');
  assert.match(zuViel.titel, /5,00.*zu viel.*stornieren/);
  const alt = euroZustand({}, { zahler: 'gkv', gesamt: 12.22, gesamtSoll: 17.22, altsystem: 5 }, {});
  assert.match(alt.titel, /abzüglich 5,00/);
});

// canli-test 21.10.2026: Podo-VO mit Behandlungen zeigte „Bestätigt — Serie noch nicht begonnen"
// (Physio-Spalte `status`). Podologie liest ihre eigene Achse `abrechnung_status`.
test('rendereGeldzeile: Podologie zeigt den Podo-Status, nicht die Physio-Spalte', () => {
  const el = { innerHTML: '', querySelector: () => null };
  const rx = { therapie_bereich: 'podo', status: 'confirmed', abrechnung_status: null, anzahl_einheiten: 6 };
  rendereGeldzeile(el, { rx, stand: ermittleGeldstand({ rx, erbracht: 2, zahler: 'gkv', position: POS }) });
  assert.ok(!el.innerHTML.includes('Bestätigt'), el.innerHTML);
  assert.ok(el.innerHTML.includes('In Behandlung') || el.innerHTML.includes('Aktiv'), el.innerHTML);
});

// ── Physio/Ergo: voller Betrag ab dem ersten Termin (Ops #419, M-18) ───────
const { ermittleZuzahlungSoll } = await import('../api-backend/billing/zuzahlung/verordnung-soll.js');
const { istVolleMenge, ladeZuzahlungSoll, grundlageText } = await import('./rezeptinfo-geld.js');
const leereDb = { from: () => { const q = new Proxy({}, { get: (_t, n) => (n === 'then' ? (ok) => Promise.resolve({ data: [], error: null }).then(ok) : () => q) }); return q; } };

test('Physio: Vorab-Anzeige und Server nennen nach jeder Sitzung denselben Betrag', async () => {
  const katalog = [{ code: 'X0501', price: 29.63 }, { code: 'X1201', price: 35.59 }];
  const tag = (i) => `2026-12-0${5 + i}T09:00:00Z`;
  for (const basis of [{ anzahl_einheiten: 3 }, { anzahl_einheiten: 4, heilmittel_items: [{ code: 'X0501', einheiten: 2 }, { code: 'X1201', einheiten: 2 }] }]) {
    for (let n = 0; n <= basis.anzahl_einheiten; n++) {
      const rx = { id: 'rx', therapie_bereich: 'physio', heilmittel_position: 'X0501', ausstellungsdatum: '2026-12-01', leads: { geburtsdatum: '1980-01-01' }, ...basis,
        prescription_sessions: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, status: 'done', done_at: tag(i), heilmittel_index: basis.heilmittel_items && i > 1 ? 1 : 0 })) };
      const vorne = ermittleGeldstand({ rx, erbracht: n, zahler: 'gkv', position: findePosition(rx, { katalog }), katalog });
      const hinten = await ermittleZuzahlungSoll({ supabase: leereDb, rx, tenantId: 't', sector: 'physiotherapy', heute: '2026-12-14' });
      assert.equal(vorne.gesamt, hinten.forderung, `${basis.anzahl_einheiten} verordnet, ${n} erbracht`);
      assert.equal(vorne.einheiten, hinten.einheiten);
    }
  }
});

test('istVolleMenge: Positivliste, Praxis-Fachbereich nur ohne Angabe an der Verordnung', () => {
  assert.equal(istVolleMenge({ therapie_bereich: 'physio' }), true);
  assert.equal(istVolleMenge({ therapie_bereich: 'ergo' }), true);
  assert.equal(istVolleMenge({}, 'physiotherapy'), true);
  for (const b of ['podo', 'stimme', 'ernaehrung']) assert.equal(istVolleMenge({ therapie_bereich: b }, 'physiotherapy'), false, b);
  assert.equal(istVolleMenge({}, 'logopaedie'), false);
});

test('Serverwert: bis er da ist, wird gezeigt, aber nicht kassiert; danach mit Grundlage', () => {
  const rx = { therapie_bereich: 'physio', anzahl_einheiten: 3 };
  const vorab = euroZustand(rx, { zahler: 'gkv', gesamt: 18.88, vorlaeufig: true }, {});
  assert.equal(vorab.aktion, 'keine');
  assert.match(vorab.text, /18,88/);
  assert.notEqual(euroZustand({ zuzahlung_kassiert_am: 'x' }, { zahler: 'gkv', gesamt: 18.88, kassiert: 10, vorlaeufig: true }, {}).aktion, 'kassieren');
  assert.doesNotMatch(euroZustand({ zuzahlung_kassiert_am: 'x' }, { zahler: 'gkv', gesamt: 18.88, kassiert: 24.5, vorlaeufig: true }, {}).titel, /zu viel/);

  const soll = { quelle: 'verordnet', einheiten: 3, soll: 18.88, abzug: 0, forderung: 18.88, guthaben: 0, brutto: 88.89, prozent: 8.88, pauschale: 10, befreit: false, unbekannt: false };
  const st = ermittleGeldstand({ rx, erbracht: 1, zahler: 'gkv', soll });
  assert.match(grundlageText(st), /^fällig am 1\. Behandlungstag, 3 Einheiten \+ 10,00/);
  const zz = euroZustand(rx, st, {});
  assert.equal(zz.aktion, 'kassieren');
  assert.match(zz.titel, /3 Einheiten \+ 10,00/);
});

test('Abbruch mit gutgeschriebenem Guthaben fordert keinen Storno zusätzlich', () => {
  const rx = { zuzahlung_kassiert_am: '2026-12-07' };
  const gut = euroZustand(rx, { zahler: 'gkv', gesamt: 12.96, kassiert: 18.88, guthaben: 5.92 }, {});
  assert.match(gut.titel, /5,92.*Guthaben/);
  assert.doesNotMatch(gut.titel, /stornieren/);
  assert.match(euroZustand(rx, { zahler: 'gkv', gesamt: 12.96, kassiert: 18.88, guthaben: 0 }, {}).titel, /stornieren/);
});

test('ladeZuzahlungSoll: Fehler kommt als Ladefehler zurück und sperrt das Kassieren', async () => {
  const sb = { auth: { getSession: async () => ({ data: { session: { access_token: 'synthetisch' } } }) } };
  const echt = globalThis.fetch;
  try {
    globalThis.fetch = async (url, o) => { assert.equal(url, '/api/billing/zuzahlung/soll/rx'); assert.equal(o.headers.Authorization, 'Bearer synthetisch'); return { ok: true, json: async () => ({ forderung: 18.88 }) }; };
    assert.equal((await ladeZuzahlungSoll({ sb, apiBase: '/api', rxId: 'rx' })).forderung, 18.88);
    globalThis.fetch = async () => ({ ok: false, json: async () => ({ error: 'über Menge' }) });
    assert.equal((await ladeZuzahlungSoll({ sb, apiBase: '/api', rxId: 'rx' })).ladefehler.message, 'über Menge');
    globalThis.fetch = async () => { throw new Error('offline'); };
    assert.equal((await ladeZuzahlungSoll({ sb, apiBase: '/api', rxId: 'rx' })).ladefehler.message, 'offline');
  } finally { globalThis.fetch = echt; }
});

test('Geldzeile Physio: kassiert genau den Serverbetrag, vorher gesperrt, bei Serverfehler gar nicht', async () => {
  const { verdrahteGeldzeile } = await import('./rezeptinfo-geld.js');
  const rx = { id: 'rx', patient_id: 'p', rezeptart: 'kassen', therapie_bereich: 'physio', heilmittel_position: 'X0501', anzahl_einheiten: 3 };
  const lauf = async (antwort) => {
    const knopf = {}; const gebucht = []; let fertig;
    const soll = new Promise(r => { fertig = r; });
    const el = { isConnected: true, innerHTML: '', querySelector: () => knopf };
    verdrahteGeldzeile({ el, rx, erbracht: 1, deps: {
      sb: { from: leereDb.from }, ownerId: 'o', sector: 'physiotherapy', katalog: [{ code: 'X0501', price: 29.63 }],
      ladeSoll: () => soll, kassieren: async (a) => { gebucht.push(a.betragEur); return true; }, nachKassieren: async () => {},
    } });
    assert.equal(knopf.disabled, true);
    assert.match(el.innerHTML, /18,88/);
    fertig(antwort);
    await new Promise(r => setTimeout(r, 5));
    if (!knopf.disabled) await knopf.onclick();
    return { knopf, gebucht, html: el.innerHTML };
  };
  const mitHausbesuch = await lauf({ quelle: 'verordnet', einheiten: 3, soll: 24.5, abzug: 0, forderung: 24.5, guthaben: 0, brutto: 145, prozent: 14.5, pauschale: 10, befreit: false, unbekannt: false });
  assert.deepEqual(mitHausbesuch.gebucht, [24.5]);
  assert.match(mitHausbesuch.html, /fällig am 1\. Behandlungstag, 3 Einheiten/);
  const kaputt = await lauf({ ladefehler: { message: 'gerade nicht ermittelbar' } });
  assert.equal(kaputt.knopf.disabled, true);
  assert.deepEqual(kaputt.gebucht, []);
  assert.match(kaputt.html, /gerade nicht ermittelbar/);
});

// Gesamttest 14.12.2026 + gkv-302: Extern abgerechnete VO zählt wie ein Abschluss (nur Erbrachtes).
// Praxura kennt die externe Abrechnung aber nicht — statt „stornieren und neu kassieren“ ein
// Abgleich-Hinweis, der beide Beträge nennt (eine Überzahlung bleibt sichtbar).
test('euroZustand: extern abgerechnete VO — Abgleich statt Storno-Anweisung', () => {
  const rx = { zuzahlung_kassiert_am: '2026-12-14', extern_abgerechnet_am: '2026-12-14' };
  const z = euroZustand(rx, { zahler: 'gkv', gesamt: 15.92, kassiert: 27.76 }, {});
  assert.equal(z.aktion, 'beleg');
  assert.match(z.titel, /extern abgerechnet/i);
  assert.match(z.titel, /27,76/);
  assert.match(z.titel, /15,92/);
  assert.match(z.titel, /abgleichen/);
  assert.doesNotMatch(z.titel, /neu kassieren/);
  // Ohne Markierung bleibt der bisherige Rat.
  const ohne = euroZustand({ zuzahlung_kassiert_am: '2026-12-14' }, { zahler: 'gkv', gesamt: 15.92, kassiert: 27.76 }, {});
  assert.match(ohne.titel, /zu viel.*stornieren.*neu kassieren/);
});

// ── E6f Punkt 4: Geldzeile und gelbe Zeile lesen denselben Stand ─────────────
const geldModul = await import('./rezeptinfo-geld.js');
const E6F_SOLL = { quelle: 'verordnet', einheiten: 10, brutto: 592.7, abzug: 0, guthaben: 0, unbekannt: false };
/** Geldzeile mit einer Attrappe; `antwort` ist das Soll des Servers. */
async function e6fGeldzeile({ el, rx, antwort, warten = 5 }) {
  const staende = [];
  const zeile = geldModul.verdrahteGeldzeile({ el, rx, erbracht: 0, deps: {
    sb: { from: leereDb.from }, ownerId: 'o', sector: 'ergotherapie', katalog: [], ladeSoll: async () => { await new Promise(r => setTimeout(r, warten)); return antwort; },
    kassieren: async () => true, nachKassieren: async () => {} } });
  zeile.beiStand((stand, lead) => staende.push(geldModul.warnzeileStand({ rx, stand, lead, heute: '2027-02-10' })));
  return { zeile, staende };
}
const e6fEl = () => ({ isConnected: true, innerHTML: '', querySelector: () => ({}) });
const E6F_KIND = { id: 'rx', patient_id: 'p', rezeptart: 'kassen', therapie_bereich: 'ergo', heilmittel_position: '54102', anzahl_einheiten: 10, zuzahlung_befreit: false };

test('E6f: Kind ohne Kennzeichen — sagt die Geldzeile „befreit“, sagt es die Zeile darunter auch', async () => {
  const el = e6fEl();
  const { staende } = await e6fGeldzeile({ el, rx: { ...E6F_KIND }, antwort: { ...E6F_SOLL, soll: 0, forderung: 0, prozent: 0, pauschale: 0, befreit: true } });
  await new Promise(r => setTimeout(r, 30));
  assert.match(el.innerHTML, /befreit/);
  assert.equal(staende.at(-1).befreit, true);
});

test('E6f: 18. Geburtstag in der Serie — teilweise befreit bleibt kassierbar', async () => {
  const el = e6fEl();
  const { staende } = await e6fGeldzeile({ el, rx: { ...E6F_KIND }, antwort: { ...E6F_SOLL, soll: 32.79, forderung: 32.79, prozent: 17.79, pauschale: 15, befreit: false } });
  await new Promise(r => setTimeout(r, 30));
  assert.match(el.innerHTML, /32,79/);
  assert.deepEqual([staende.at(-1).befreit, staende.at(-1).nurAusstellungFrei], [false, false]);
});

test('E6f: Kennzeichen, kassierte Verordnung und Privatpatient bleiben wie bisher', () => {
  const f = (rx, stand, lead = null) => { const w = geldModul.warnzeileStand({ rx: { ausstellungsdatum: '2027-01-04', ...rx }, stand, lead, heute: '2027-02-10' }); return [w.befreit, w.nurAusstellungFrei, w.bezahlt, w.ohneZuzahlung]; };
  assert.deepEqual(f({ zuzahlung_befreit: true }, { befreit: true }), [true, false, false, false]);
  // H1: Kennzeichen von 2026, heute 2027 ohne neuen Nachweis: diese Zeile schweigt, es gilt die Geldzeile.
  assert.deepEqual(f({ zuzahlung_befreit: true, ausstellungsdatum: '2026-12-01', befreiungen: [] }, { befreit: true }), [false, true, false, false]);
  assert.deepEqual(f({ zuzahlung_befreit: true }, { befreit: false }), [false, true, false, false]);
  // Schon Geld gebucht: „Rückgängig“ muss erreichbar bleiben, auch wenn der Stand „befreit“ sagt.
  assert.deepEqual(f({ zuzahlung_kassiert_am: '2027-01-12T09:00:00Z' }, { befreit: true }), [false, false, true, false]);
  assert.deepEqual(f({ rezeptart: 'privat' }, { befreit: false }), [false, false, false, true]);
});

test('E6f: späte Antwort der vorigen Verordnung überschreibt das neue Panel nicht', async () => {
  const el = e6fEl();
  const alt = await e6fGeldzeile({ el, rx: { ...E6F_KIND, id: 'alt' }, warten: 25, antwort: { ...E6F_SOLL, soll: 0, forderung: 0, befreit: true } });
  const neu = await e6fGeldzeile({ el, rx: { ...E6F_KIND, id: 'neu' }, warten: 1, antwort: { ...E6F_SOLL, soll: 74.3, forderung: 74.3, befreit: false } });
  const bisher = alt.staende.length;
  await new Promise(r => setTimeout(r, 60));
  assert.equal(alt.staende.length, bisher);
  assert.equal(neu.staende.at(-1).befreit, false);
  assert.match(el.innerHTML, /74,30/);
});

test('E6f: dashboard.js zeichnet die gelbe Zeile aus dem Stand der Geldzeile', () => {
  const d = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  const block = d.slice(d.indexOf("getElementById('bkRxZuzahlungWarn')"), d.indexOf('rzgWarnEl.hidden = false'));
  assert.match(block, /geldZeile\.beiStand\(/);
  assert.match(block, /warnzeileStand\(/);
});
