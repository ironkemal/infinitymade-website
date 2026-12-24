import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindeSitzungenAnTermin, bindungsFehlerText } from './sitzung-bindung.js';
import { gleicheSitzungenAb } from './sitzung-abgleich.js';

/** Minimaler Supabase-Doppelgänger: `.from().update().in().select()`. */
function sbAttrappe({ data = null, error = null, protokoll = {} } = {}) {
  return {
    from(tabelle) {
      protokoll.tabelle = tabelle;
      return {
        update(werte) {
          protokoll.werte = werte;
          return {
            in(spalte, ids) {
              protokoll.ids = ids;
              return { select: async () => ({ data, error }) };
            },
          };
        },
      };
    },
  };
}

test('der Kombi-Fall — zwei Einheiten, beide gebunden', async () => {
  const protokoll = {};
  const sb = sbAttrappe({ data: [{ id: 's1' }, { id: 's2' }], protokoll });
  const r = await bindeSitzungenAnTermin(sb, 'b1', ['s1', 's2']);
  assert.equal(r.ok, true);
  assert.equal(r.gebunden, 2);
  assert.deepEqual(r.fehlend, []);
  assert.equal(r.meldung, '');
  assert.equal(protokoll.tabelle, 'prescription_sessions');
  assert.equal(protokoll.werte.booking_id, 'b1');
  // Gebunden heisst geplant, nicht erbracht.
  assert.equal(protokoll.werte.status, 'planned');
});

// Der eigentliche Befund der Karte: der Index schlägt zu, KEINE der beiden
// Zeilen wird gebunden — und bis zum 16.09.2026 meldete die Maske trotzdem
// „gespeichert".
test('Indexverletzung — Fehler wird durchgereicht, nicht verschluckt', async () => {
  const sb = sbAttrappe({ error: { message: 'duplicate key value violates unique constraint' } });
  const r = await bindeSitzungenAnTermin(sb, 'b1', ['s1', 's2']);
  assert.equal(r.ok, false);
  assert.equal(r.gebunden, 0);
  assert.deepEqual(r.fehlend, ['s1', 's2']);
  assert.match(r.meldung, /NICHT zugeordnet/);
  assert.match(r.meldung, /duplicate key/);
});

// PostgREST meldet keinen Fehler, wenn das UPDATE null Zeilen trifft. Ohne
// Nachzählen wäre das wieder ein stiller Verlust.
test('kein Fehler, aber keine Zeile getroffen — gilt als Fehlschlag', async () => {
  const sb = sbAttrappe({ data: [] });
  const r = await bindeSitzungenAnTermin(sb, 'b1', ['s1']);
  assert.equal(r.ok, false);
  assert.equal(r.gebunden, 0);
  assert.deepEqual(r.fehlend, ['s1']);
});

test('teilweise gebunden — die Zahl steht in der Meldung', async () => {
  const sb = sbAttrappe({ data: [{ id: 's1' }] });
  const r = await bindeSitzungenAnTermin(sb, 'b1', ['s1', 's2']);
  assert.equal(r.ok, false);
  assert.equal(r.gebunden, 1);
  assert.deepEqual(r.fehlend, ['s2']);
  assert.match(r.meldung, /nur 1 von 2/);
});

test('doppelte Ids werden einmal gezählt', async () => {
  const protokoll = {};
  const sb = sbAttrappe({ data: [{ id: 's1' }], protokoll });
  const r = await bindeSitzungenAnTermin(sb, 'b1', ['s1', 's1', null]);
  assert.equal(r.ok, true);
  assert.equal(r.erwartet, 1);
  assert.deepEqual(protokoll.ids, ['s1']);
});

// Ohne vorgemerkte Sitzung ist nichts zu tun — und das ist kein Fehler.
test('nichts vorgemerkt — stiller Erfolg, kein Datenbankzugriff', async () => {
  let beruehrt = false;
  const sb = { from() { beruehrt = true; return {}; } };
  const r = await bindeSitzungenAnTermin(sb, 'b1', []);
  assert.equal(r.ok, true);
  assert.equal(r.erwartet, 0);
  assert.equal(beruehrt, false);
});

test('der Text sagt, dass der Termin trotzdem steht', () => {
  const t = bindungsFehlerText({ erwartet: 1, gebunden: 0, dbMeldung: '' });
  assert.match(t, /Termin gespeichert/);
  assert.match(t, /von Hand zuordnen/);
  assert.doesNotMatch(t, /undefined/);
});

test('bindeSitzungenAnTermin #339: Termin vor Ausstellungsdatum wird blockiert und kein UPDATE ausgeführt', async () => {
  let updateAufgerufen = false;
  const sb = {
    from() {
      return {
        update() {
          updateAufgerufen = true;
          return { in() { return { select: async () => ({ data: [{ id: 's1' }], error: null }) }; } };
        },
      };
    },
  };

  const r = await bindeSitzungenAnTermin(sb, 'b1', ['s1'], {
    terminZeit: '2026-10-05T09:00:00Z',
    ausstellungsdatum: '2026-10-10',
  });

  assert.equal(r.ok, false);
  assert.equal(r.gebunden, 0);
  assert.deepEqual(r.fehlend, ['s1']);
  assert.equal(r.meldung, 'Dieser Termin liegt vor dem Ausstellungsdatum der Verordnung und ist nicht abrechenbar.');
  assert.equal(updateAufgerufen, false, 'UPDATE darf nicht aufgerufen werden!');
});

test('bindeSitzungenAnTermin #339: Termin am selben Tag wie Ausstellung ist zulässig', async () => {
  const sb = sbAttrappe({ data: [{ id: 's1' }] });
  const r = await bindeSitzungenAnTermin(sb, 'b1', ['s1'], {
    terminZeit: '2026-10-10T09:00:00Z',
    ausstellungsdatum: '2026-10-10',
  });
  assert.equal(r.ok, true);
  assert.equal(r.gebunden, 1);
});

// Nummern berichtigt (SB): `gleicheSitzungenAb` zählt über alle Zeilen durch. Zeile 1 hat 6 Einheiten,
// also trägt Zeile 2 die Nummern 7 bis 11 und die überzählige die 12. Mit Nummern ab 1 blieb unbemerkt,
// dass schon die ERSTE Einheit der zweiten Zeile abgelehnt wurde.
test('bindeSitzungenAnTermin: Seans sayısı Einheit aşınca (MT 6. seans, 5 verilmiş) bağlama engellenir', async () => {
  let updateAufgerufen = false;
  const sb = {
    from(tab) {
      if (tab === 'prescription_sessions') {
        return {
          select() {
            return {
              in(col, vals) {
                return Promise.resolve({
                  data: [{
                    id: 's6',
                    prescription_id: 'rx1',
                    session_number: 12,
                    heilmittel_index: 1,
                    status: 'planned',
                    booking_id: null,
                  }],
                });
              },
              eq(col, val) {
                return Promise.resolve({
                  data: [
                    { id: 's1', session_number: 7, heilmittel_index: 1, status: 'done', booking_id: 'b1' },
                    { id: 's2', session_number: 8, heilmittel_index: 1, status: 'done', booking_id: 'b2' },
                    { id: 's3', session_number: 9, heilmittel_index: 1, status: 'planned', booking_id: 'b3' },
                    { id: 's4', session_number: 10, heilmittel_index: 1, status: 'planned', booking_id: 'b4' },
                    { id: 's5', session_number: 11, heilmittel_index: 1, status: 'planned', booking_id: 'b5' },
                    { id: 's6', session_number: 12, heilmittel_index: 1, status: 'planned', booking_id: null },
                  ],
                });
              },
            };
          },
          update() {
            updateAufgerufen = true;
            return { in() { return { select: async () => ({ data: [{ id: 's6' }], error: null }) }; } };
          },
        };
      }
      if (tab === 'prescriptions') {
        return {
          select() {
            return {
              eq() {
                return {
                  maybeSingle: async () => ({
                    data: {
                      id: 'rx1',
                      anzahl_einheiten: 11,
                      heilmittel_items: [
                        { code: 'X0501', einheiten: 6 },
                        { code: 'X1201', einheiten: 5 }, // MT: nur 5 verordnet!
                      ],
                    },
                  }),
                };
              },
            };
          },
        };
      }
      return {};
    },
  };

  const r = await bindeSitzungenAnTermin(sb, 'bNew', ['s6']);
  assert.equal(r.ok, false);
  assert.equal(r.gebunden, 0);
  assert.match(r.meldung, /alle 5 Einheiten vergeben/);
  assert.match(r.meldung, /Keine offene Einheit mehr verfügbar/);
  assert.equal(updateAufgerufen, false, 'UPDATE darf bei Überschreitung nicht laufen');
});


// ── Durchgehend: Anlegen (gleicheSitzungenAb) → Binden, mit einer kleinen Tabelle im Speicher ──

/** Supabase-Doppelgänger mit echten Zeilen: select/eq/in/maybeSingle, update, upsert. */
function sbSpeicher({ rx }) {
  const tabellen = { prescriptions: [rx], prescription_sessions: [] };
  return {
    sitzungen: tabellen.prescription_sessions,
    from(name) {
      const filter = [];
      let aendern = null;
      const treffer = () => (tabellen[name] || []).filter(z => filter.every(f => f(z)));
      const q = {
        select() { return q; },
        eq(spalte, wert) { filter.push(z => z[spalte] === wert); return q; },
        in(spalte, werte) { filter.push(z => werte.includes(z[spalte])); return q; },
        update(werte) { aendern = werte; return q; },
        maybeSingle: async () => ({ data: treffer()[0] || null, error: null }),
        async upsert(zeilen) {
          for (const z of zeilen) tabellen[name].push({ id: `s${z.session_number}`, booking_id: null, ...z });
          return { error: null };
        },
        then(ok, fehler) {
          const data = treffer();
          if (aendern) for (const z of data) Object.assign(z, aendern);
          return Promise.resolve({ data, error: null }).then(ok, fehler);
        },
      };
      return q;
    },
  };
}

const TERMIN = { terminZeit: '2026-10-12T09:00:00Z', ausstellungsdatum: '2026-10-05' };
const zeilen5und5 = (extra = {}) => [
  { code: 'X3102', bezeichnung: 'Einzelbehandlung 30 Minuten', einheiten: 5 },
  { code: 'X3103', bezeichnung: 'Einzelbehandlung 45 Minuten', einheiten: 5, ...extra },
];

async function angelegt(items) {
  const sb = sbSpeicher({ rx: { id: 'rx1', anzahl_einheiten: 10, heilmittel_items: items } });
  const abgleich = () => gleicheSitzungenAb({ supabase: sb, prescriptionId: 'rx1', items });
  await abgleich();
  const vonZeile = (index) => sb.sitzungen.filter(s => s.heilmittel_index === index);
  let termin = 0;
  const binde = (s) => bindeSitzungenAnTermin(sb, `b${++termin}`, [s.id], TERMIN);
  return { sb, abgleich, vonZeile, binde };
}

test('5 × 30 + 5 × 45: jede Einheit der zweiten Zeile lässt sich zuordnen', async () => {
  const { vonZeile, binde } = await angelegt(zeilen5und5());
  assert.deepEqual(vonZeile(1).map(s => s.session_number), [6, 7, 8, 9, 10], 'Nummern laufen durch');
  for (const s of vonZeile(1)) {
    const r = await binde(s);
    assert.equal(r.meldung, '', `Nummer ${s.session_number}`);
    assert.equal(r.ok, true);
  }
  // Die erste Zeile zählt für sich: fünf vergebene 45er nehmen ihr nichts weg.
  for (const s of vonZeile(0)) assert.equal((await binde(s)).ok, true, `Nummer ${s.session_number}`);
});

test('5 × 30 + 5 × 45: die sechste 45er wird abgelehnt, offene 30er bleiben frei', async () => {
  const { sb, vonZeile, binde } = await angelegt(zeilen5und5());
  for (const s of vonZeile(1)) assert.equal((await binde(s)).ok, true, `Nummer ${s.session_number}`);
  const sechste = { id: 's11', prescription_id: 'rx1', session_number: 11, heilmittel_index: 1, status: 'planned', booking_id: null };
  sb.sitzungen.push(sechste);
  const r = await binde(sechste);
  assert.equal(r.ok, false);
  assert.match(r.meldung, /alle 5 Einheiten vergeben/);
  assert.equal(sechste.booking_id, null, 'nichts geschrieben');
  assert.equal((await binde(vonZeile(0)[0])).ok, true);
});

test('zweite Zeile mit Doppelbehandlung: 5 Einheiten sind 3 Termine, der vierte wird abgelehnt', async () => {
  const { sb, vonZeile, binde } = await angelegt(zeilen5und5({ doppelbehandlung: true }));
  assert.deepEqual(vonZeile(1).map(s => s.session_number), [6, 7, 8]);
  for (const s of vonZeile(1)) assert.equal((await binde(s)).ok, true, `Nummer ${s.session_number}`);
  const vierte = { id: 's9', prescription_id: 'rx1', session_number: 9, heilmittel_index: 1, status: 'planned', booking_id: null };
  sb.sitzungen.push(vierte);
  assert.match((await binde(vierte)).meldung, /alle 3 Einheiten vergeben/);
});

test('zweite Zeile: abgesagte Sitzung zählt nicht, die Ersatzzeile lässt sich zuordnen', async () => {
  const { abgleich, vonZeile, binde } = await angelegt(zeilen5und5());
  for (const s of vonZeile(1)) await binde(s);
  vonZeile(1)[0].status = 'cancelled';   // booking_id bleibt stehen
  await abgleich();
  const ersatz = vonZeile(1).find(s => s.booking_id === null);
  assert.equal(ersatz.session_number, 11);
  assert.equal((await binde(ersatz)).ok, true);
});

// Umgestellt (SB, Korrektur 1): vorher wurde Nummer 6 bei Menge 5 immer abgelehnt. Nach einer Absage
// trägt aber der Ersatz die 6. Es zählt, wie viele Einheiten vergeben sind, nicht welche Nummer sie haben.
test('eine Zeile: abgelehnt wird erst, wenn fünf vergeben sind, nicht wegen der Nummer', async () => {
  const { sb, vonZeile, binde } = await angelegt([{ code: 'X3103', einheiten: 5 }]);
  assert.equal(vonZeile(0).length, 5);
  const sechste = { id: 's6', prescription_id: 'rx1', session_number: 6, heilmittel_index: 0, status: 'planned', booking_id: null };
  const [letzte, ...vier] = vonZeile(0);
  sb.sitzungen.push(sechste);
  for (const s of [sechste, ...vier]) assert.equal((await binde(s)).meldung, '', `Nummer ${s.session_number}`);
  assert.match((await binde(letzte)).meldung, /alle 5 Einheiten vergeben/);
  assert.equal(letzte.booking_id, null, 'nichts geschrieben');
});

test('eine Zeile, durchgehend: nach einer Absage lässt sich der Ersatz binden, danach keine weitere', async () => {
  const { sb, abgleich, vonZeile, binde } = await angelegt([{ code: 'X3103', einheiten: 5 }]);
  for (const s of vonZeile(0)) assert.equal((await binde(s)).ok, true, `Nummer ${s.session_number}`);
  vonZeile(0)[0].status = 'cancelled';   // booking_id bleibt stehen
  await abgleich();
  const ersatz = vonZeile(0).find(s => s.booking_id === null);
  assert.equal(ersatz.session_number, 6);
  assert.equal((await binde(ersatz)).meldung, '');
  await abgleich();
  assert.equal(sb.sitzungen.length, 6, 'der Abgleich legt nichts mehr nach');
  const weitere = { id: 's7', prescription_id: 'rx1', session_number: 7, heilmittel_index: 0, status: 'planned', booking_id: null };
  sb.sitzungen.push(weitere);
  assert.match((await binde(weitere)).meldung, /alle 5 Einheiten vergeben/);
  assert.equal(weitere.booking_id, null, 'nichts geschrieben');
});

test('eine Zeile: eine übrig gebliebene Einheit mit fremdem Index umgeht die Menge nicht', async () => {
  // Die Verordnung hatte zwei Zeilen und wurde auf eine gekürzt, die Einheit der zweiten Zeile blieb stehen.
  const { sb, vonZeile, binde } = await angelegt([{ code: 'X3103', einheiten: 5 }]);
  Object.assign((await sb.from('prescriptions').select().maybeSingle()).data, { anzahl_einheiten: 5 });
  for (const s of vonZeile(0)) assert.equal((await binde(s)).ok, true, `Nummer ${s.session_number}`);
  const rest = { id: 's6', prescription_id: 'rx1', session_number: 6, heilmittel_index: 1, status: 'planned', booking_id: null };
  sb.sitzungen.push(rest);
  assert.match((await binde(rest)).meldung, /alle 5 Einheiten vergeben/);
});

test('mehrere Zeilen: Einheit ohne passende Zeile wird abgelehnt, statt gegen die Gesamtzahl zu zählen', async () => {
  for (const [nummer, index] of [[11, 2], [8, 2], [11, -1]]) {
    const { sb, binde } = await angelegt(zeilen5und5());
    const fremd = { id: 'fremd', prescription_id: 'rx1', session_number: nummer, heilmittel_index: index, status: 'planned', booking_id: null };
    sb.sitzungen.push(fremd);
    const r = await binde(fremd);
    assert.equal(r.ok, false, `Nummer ${nummer}, Index ${index}`);
    assert.match(r.meldung, /passt zu keinem Heilmittel der Verordnung/);
    assert.equal(fremd.booking_id, null, 'nichts geschrieben');
  }
});

test('mehrere Zeilen: Altbestand ohne Index zählt wie bisher zur ersten Zeile', async () => {
  const { sb, binde } = await angelegt(zeilen5und5());
  for (const s of sb.sitzungen) s.heilmittel_index = null;
  for (const s of sb.sitzungen.slice(0, 5)) assert.equal((await binde(s)).ok, true, `Nummer ${s.session_number}`);
  assert.match((await binde(sb.sitzungen[5])).meldung, /alle 5 Einheiten vergeben/);
});

test('zwei Einheiten derselben Zeile in einem Aufruf zählen beide', async () => {
  for (const [items, index] of [[zeilen5und5(), 1], [[{ code: 'X3103', einheiten: 5 }], 0]]) {
    const { sb, vonZeile, binde } = await angelegt(items);
    const sechste = { id: 'sechste', prescription_id: 'rx1', session_number: 11, heilmittel_index: index, status: 'planned', booking_id: null };
    sb.sitzungen.push(sechste);
    const [a, b, c, d, fuenfte] = vonZeile(index);
    for (const s of [a, b, c]) assert.equal((await binde(s)).ok, true);
    const vorher = structuredClone(sb.sitzungen);
    // Drei vergeben, drei in einem Aufruf: eine zu viel. Es wird keine gebunden.
    const zuViel = await bindeSitzungenAnTermin(sb, 'zusammen', [d.id, fuenfte.id, sechste.id], TERMIN);
    assert.match(zuViel.meldung, /alle 5 Einheiten vergeben/);
    assert.deepEqual(sb.sitzungen, vorher, 'nichts geschrieben');
    // Drei vergeben, zwei in einem Aufruf: passt genau.
    assert.equal((await bindeSitzungenAnTermin(sb, 'zusammen', [d.id, fuenfte.id], TERMIN)).meldung, '');
    // Auch ein zweiter Aufruf für DENSELBEN Termin bekommt keine sechste.
    assert.match((await bindeSitzungenAnTermin(sb, 'zusammen', [sechste.id], TERMIN)).meldung, /alle 5 Einheiten vergeben/);
  }
});

test('Kombi-Termin: je eine Einheit aus zwei Zeilen in einem Aufruf zählt nur in der eigenen Zeile', async () => {
  const { sb, vonZeile, binde } = await angelegt(zeilen5und5());
  for (const s of [...vonZeile(0).slice(0, 4), ...vonZeile(1).slice(0, 4)]) assert.equal((await binde(s)).ok, true);
  const r = await bindeSitzungenAnTermin(sb, 'kombi', [vonZeile(0)[4].id, vonZeile(1)[4].id], TERMIN);
  assert.equal(r.meldung, '');
  assert.equal(r.gebunden, 2);
});

/** Verordnung mit frei gewählten Sitzungen: `indizes` je Sitzung, alle geplant und ohne Termin. */
function mitSitzungen(rx, indizes) {
  const sb = sbSpeicher({ rx: { id: 'rx1', ...rx } });
  indizes.forEach((heilmittel_index, i) => sb.sitzungen.push({
    id: `s${i + 1}`, prescription_id: 'rx1', session_number: i + 1, heilmittel_index, status: 'planned', booking_id: null,
  }));
  const meldungen = async () => {
    const alle = [];
    for (const s of sb.sitzungen) alle.push((await bindeSitzungenAnTermin(sb, `b-${s.id}`, [s.id], TERMIN)).meldung);
    return alle;
  };
  return { sb, meldungen };
}

test('genau eine Zeile gilt auch bei ungültigem Index: Menge und Doppelbehandlung kommen aus ihr', async () => {
  // Die Verordnung selbst sagt 6 Einzelne, die Zeile 6 Einheiten als Doppelbehandlung = 3 Termine.
  const rx = { anzahl_einheiten: 6, doppelbehandlung: false, heilmittel_items: [{ code: 'X0501', einheiten: 6, doppelbehandlung: true }] };
  for (const indizes of [[0, 0, 0, 0], [99, 99, 99, 99], [0, 0, 0, 99], [-1, 1, null, 99]]) {
    const { sb, meldungen } = mitSitzungen(rx, indizes);
    const m = await meldungen();
    assert.deepEqual(m.slice(0, 3), ['', '', ''], String(indizes));
    assert.match(m[3], /alle 3 Einheiten vergeben/, String(indizes));
    assert.equal(sb.sitzungen[3].booking_id, null, 'nichts geschrieben');
  }
});

test('Altbestand ohne `einheiten` je Heilmittel: es gilt die Menge der Verordnung', async () => {
  for (const heilmittel_items of [['KG', 'MT'], ['KG'], [{ code: 'X0501' }, { code: 'X1201' }]]) {
    for (const indizes of [[0, 0, 0, 0, 0, 0], [0, 1, 0, 1, 0, 1], [0, 0, 0, 0, 0, 7]]) {
      const was = `${JSON.stringify(heilmittel_items)} ${indizes}`;
      const m = await mitSitzungen({ anzahl_einheiten: 5, heilmittel_items }, indizes).meldungen();
      assert.deepEqual(m.slice(0, 5), ['', '', '', '', ''], was);
      assert.match(m[5], /alle 5 Einheiten vergeben/, was);
    }
    const doppelt = await mitSitzungen({ anzahl_einheiten: 6, doppelbehandlung: true, heilmittel_items }, [0, 0, 0, 0]).meldungen();
    assert.deepEqual(doppelt.slice(0, 3), ['', '', '']);
    assert.match(doppelt[3], /alle 3 Einheiten vergeben/);
  }
});
