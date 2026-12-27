import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aufZulaessigeMenge, fehlendeSitzungsnummern, gesamtMenge, gleicheSitzungenAb, ohneAltsystem, planbareSitzungen, terminZiel, terminZielToplam, zaehlerMenge } from './sitzung-abgleich.js';

// Der Fund vom 16.08.2026: Verordnung über 18 Einheiten, 13 Sitzungszeilen.
test('der Echtfall — 18 verordnet, 13 vorhanden', () => {
  const da = Array.from({ length: 13 }, (_, i) => ({ session_number: i + 1 }));
  assert.deepEqual(fehlendeSitzungsnummern(da, 18), [14, 15, 16, 17, 18]);
});

test('vollständig — nichts zu tun', () => {
  const da = Array.from({ length: 6 }, (_, i) => ({ session_number: i + 1 }));
  assert.deepEqual(fehlendeSitzungsnummern(da, 6), []);
});

// Lücken in der Mitte entstehen, wenn eine Sitzung gelöscht wurde. Sie müssen
// geschlossen werden, sonst zählt die Verordnung dauerhaft zu wenig Einheiten.
test('Lücke in der Mitte wird geschlossen', () => {
  const da = [{ session_number: 1 }, { session_number: 3 }, { session_number: 4 }];
  assert.deepEqual(fehlendeSitzungsnummern(da, 4), [2]);
});

test('gar keine Zeilen — alle werden ergänzt', () => {
  assert.deepEqual(fehlendeSitzungsnummern([], 3), [1, 2, 3]);
  assert.deepEqual(fehlendeSitzungsnummern(null, 2), [1, 2]);
});

// Überzählige Zeilen bleiben. Eine Zeile oberhalb der Sollzahl kann ein echter
// Termin sein; gelöscht würde daraus ein Abrechnungsverlust.
test('mehr Zeilen als verordnet führt zu keiner Aktion', () => {
  const da = Array.from({ length: 8 }, (_, i) => ({ session_number: i + 1 }));
  assert.deepEqual(fehlendeSitzungsnummern(da, 6), []);
});

test('unbrauchbare Sollzahl prüft nicht', () => {
  assert.deepEqual(fehlendeSitzungsnummern([], null), []);
  assert.deepEqual(fehlendeSitzungsnummern([], 0), []);
  assert.deepEqual(fehlendeSitzungsnummern([], -3), []);
  assert.deepEqual(fehlendeSitzungsnummern([], 'viele'), []);
});

// ── gleicheSitzungenAb mit einem Supabase-Doppel ───────────────────────────

/**
 * @param {{
 *   vorhandene?: Array<{ session_number: number, status?: string, heilmittel_index?: number }>,
 *   leseFehler?: { message: string } | null,
 *   schreibFehler?: { message: string } | null,
 * }} [opts]
 */
function supabaseDoppel({ vorhandene = [], leseFehler = null, schreibFehler = null } = {}) {
  /** @type {Array<{ zeilen: Array<{ session_number: number, status: string, heilmittel_index: number }>, optionen: { onConflict: string, ignoreDuplicates: boolean } }>} */
  const geschrieben = [];
  const kette = {
    select: () => kette,
    eq: () => Promise.resolve({ data: vorhandene, error: leseFehler }),
    upsert: (/** @type {Array<{ session_number: number, status: string, heilmittel_index: number }>} */ zeilen, /** @type {{ onConflict: string, ignoreDuplicates: boolean }} */ optionen) => {
      geschrieben.push({ zeilen, optionen });
      return Promise.resolve({ error: schreibFehler });
    },
  };
  return { supabase: { from: () => kette }, geschrieben };
}

test('fehlende Zeilen werden ergänzt', async () => {
  const { supabase, geschrieben } = supabaseDoppel({
    vorhandene: Array.from({ length: 13 }, (_, i) => ({ session_number: i + 1 })),
  });
  const r = await gleicheSitzungenAb({ supabase, prescriptionId: 'rx-1', anzahlEinheiten: 18 });
  assert.equal(r.ergaenzt, 5);
  assert.equal(r.fehler, null);
  assert.deepEqual(geschrieben[0].zeilen.map(z => z.session_number), [14, 15, 16, 17, 18]);
  assert.equal(geschrieben[0].zeilen[0].status, 'planned');
});

// Zwei Mitarbeiter öffnen dieselbe Verordnung gleichzeitig: der Eindeutigkeits-
// schlüssel muss den zweiten ins Leere laufen lassen, nicht in ein Duplikat.
test('Schreibvorgang läuft über den Eindeutigkeitsschlüssel', async () => {
  const { supabase, geschrieben } = supabaseDoppel({ vorhandene: [] });
  await gleicheSitzungenAb({ supabase, prescriptionId: 'rx-1', anzahlEinheiten: 2 });
  assert.equal(geschrieben[0].optionen.onConflict, 'prescription_id,session_number');
  assert.equal(geschrieben[0].optionen.ignoreDuplicates, true);
});

test('nichts zu tun heisst kein Schreibvorgang', async () => {
  const { supabase, geschrieben } = supabaseDoppel({
    vorhandene: [{ session_number: 1 }, { session_number: 2 }],
  });
  const r = await gleicheSitzungenAb({ supabase, prescriptionId: 'rx-1', anzahlEinheiten: 2 });
  assert.equal(r.ergaenzt, 0);
  assert.equal(geschrieben.length, 0);
});

// Der Abgleich hängt an einer Anzeige — ein Fehler darf sie nie verhindern.
test('Lesefehler wird gemeldet, nicht geworfen', async () => {
  const { supabase } = supabaseDoppel({ leseFehler: { message: 'boom' } });
  const r = await gleicheSitzungenAb({ supabase, prescriptionId: 'rx-1', anzahlEinheiten: 6 });
  assert.equal(r.ergaenzt, 0);
  assert.equal(r.fehler, 'boom');
});

test('Schreibfehler wird gemeldet, nicht geworfen', async () => {
  const { supabase } = supabaseDoppel({ vorhandene: [], schreibFehler: { message: 'rls' } });
  const r = await gleicheSitzungenAb({ supabase, prescriptionId: 'rx-1', anzahlEinheiten: 6 });
  assert.equal(r.ergaenzt, 0);
  assert.equal(r.fehler, 'rls');
});

// Im Bestand steckt eine bereits abgerechnete Verordnung ohne Sitzungszeilen.
// Legte der Abgleich ihr offene Sitzungen nach, stünde sie wieder als
// „in Behandlung" da.
test('abgeschlossene Verordnungen werden nicht angefasst', async () => {
  for (const status of ['parsed', 'completed', 'billed', 'cancelled']) {
    const { supabase, geschrieben } = supabaseDoppel({ vorhandene: [] });
    const r = await gleicheSitzungenAb({ supabase, prescriptionId: 'rx-1', anzahlEinheiten: 6, status });
    assert.equal(r.ergaenzt, 0, status);
    assert.equal(geschrieben.length, 0, status);
  }
});

test('aktive Verordnungen werden ergänzt', async () => {
  for (const status of ['confirmed', 'in_therapy', null]) {
    const { supabase, geschrieben } = supabaseDoppel({ vorhandene: [] });
    const r = await gleicheSitzungenAb({ supabase, prescriptionId: 'rx-1', anzahlEinheiten: 2, status });
    assert.equal(r.ergaenzt, 2, String(status));
    assert.equal(geschrieben.length, 1, String(status));
  }
});

test('ohne prescriptionId passiert nichts', async () => {
  const { supabase, geschrieben } = supabaseDoppel({ vorhandene: [] });
  const r = await gleicheSitzungenAb({ supabase, prescriptionId: null, anzahlEinheiten: 6 });
  assert.equal(r.ergaenzt, 0);
  assert.equal(geschrieben.length, 0);
});

// ── Doppelbehandlung (0089, gkv-302 27.10.2026): ein Termin = zwei Einheiten ──

test('terminZiel: Doppelbehandlung halbiert, ungerade rundet auf', () => {
  assert.equal(terminZiel(6, false), 6);
  assert.equal(terminZiel(6, true), 3);
  assert.equal(terminZiel(7, true), 4);
  assert.equal(terminZiel(null, true), null);
});

test('gleicheSitzungenAb legt bei Doppelbehandlung nur halb so viele Zeilen an', async () => {
  const { supabase, geschrieben } = supabaseDoppel({ vorhandene: [] });
  const r = await gleicheSitzungenAb({ supabase, prescriptionId: 'rx-1', anzahlEinheiten: 6, doppelbehandlung: true });
  assert.equal(r.ergaenzt, 3);
  assert.deepEqual(geschrieben[0].zeilen.map(z => z.session_number), [1, 2, 3]);
});

test('gleicheSitzungenAb: Mehrere Heilmittel-Items verteilen session_number und heilmittel_index ardışık', async () => {
  const { supabase, geschrieben } = supabaseDoppel({ vorhandene: [] });
  const items = [
    { code: 'X0501', einheiten: 6, doppelbehandlung: false },
    { code: 'X1201', einheiten: 6, doppelbehandlung: false },
  ];
  const r = await gleicheSitzungenAb({ supabase, prescriptionId: 'rx-1', items });
  assert.equal(r.ergaenzt, 12);
  const zeilen = geschrieben[0].zeilen;
  assert.equal(zeilen.length, 12);
  // Sitzungen 1..6 haben heilmittel_index 0
  for (let i = 0; i < 6; i++) {
    assert.equal(zeilen[i].session_number, i + 1);
    assert.equal(zeilen[i].heilmittel_index, 0);
  }
  // Sitzungen 7..12 haben heilmittel_index 1
  for (let i = 6; i < 12; i++) {
    assert.equal(zeilen[i].session_number, i + 1);
    assert.equal(zeilen[i].heilmittel_index, 1);
  }
});

test('gleicheSitzungenAb: Items mit Doppelbehandlung berechnen Soll je Item und setzen heilmittel_index', async () => {
  const { supabase, geschrieben } = supabaseDoppel({ vorhandene: [] });
  const items = [
    { code: 'X0501', einheiten: 6, doppelbehandlung: false }, // 6 Termine -> 1..6 (index 0)
    { code: 'X1201', einheiten: 6, doppelbehandlung: true },  // 3 Termine -> 7..9 (index 1)
  ];
  const r = await gleicheSitzungenAb({ supabase, prescriptionId: 'rx-1', items });
  assert.equal(r.ergaenzt, 9);
  const zeilen = geschrieben[0].zeilen;
  assert.deepEqual(zeilen.map(z => z.session_number), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(zeilen.map(z => z.heilmittel_index), [0, 0, 0, 0, 0, 0, 1, 1, 1]);
});

test('gleicheSitzungenAb: Vorhandene Zeilen werden bei Items nicht überschrieben, Lücken mit passendem Index gefüllt', async () => {
  const { supabase, geschrieben } = supabaseDoppel({
    vorhandene: [{ session_number: 1 }, { session_number: 2 }, { session_number: 7 }],
  });
  const items = [
    { code: 'X0501', einheiten: 6, doppelbehandlung: false }, // 1..6
    { code: 'X1201', einheiten: 4, doppelbehandlung: false }, // 7..10
  ];
  const r = await gleicheSitzungenAb({ supabase, prescriptionId: 'rx-1', items });
  assert.equal(r.ergaenzt, 7); // 3, 4, 5, 6 (index 0) und 8, 9, 10 (index 1)
  const zeilen = geschrieben[0].zeilen;
  assert.deepEqual(zeilen.map(z => [z.session_number, z.heilmittel_index]), [
    [3, 0], [4, 0], [5, 0], [6, 0],
    [8, 1], [9, 1], [10, 1]
  ]);
});

// P0-1: KG 3 + MT 3 registriert, KG auf 5 erhöht -> 2 neue mit index 0, MT bleibt unberührt
test('gleicheSitzungenAb: KG 3 + MT 3 registriert, KG auf 5 erhöht -> 2 neue mit index 0, MT unverändert', async () => {
  const vorhandene = [
    { session_number: 1, status: 'planned', heilmittel_index: 0 },
    { session_number: 2, status: 'done',    heilmittel_index: 0 },
    { session_number: 3, status: 'planned', heilmittel_index: 0 },
    { session_number: 4, status: 'planned', heilmittel_index: 1 },
    { session_number: 5, status: 'done',    heilmittel_index: 1 },
    { session_number: 6, status: 'planned', heilmittel_index: 1 },
  ];
  const { supabase, geschrieben } = supabaseDoppel({ vorhandene });
  const items = [
    { code: 'KG', einheiten: 5, doppelbehandlung: false },
    { code: 'MT', einheiten: 3, doppelbehandlung: false },
  ];
  const r = await gleicheSitzungenAb({ supabase, prescriptionId: 'rx-1', items });
  assert.equal(r.ergaenzt, 2);
  assert.equal(geschrieben.length, 1);
  const zeilen = geschrieben[0].zeilen;
  assert.deepEqual(zeilen.map(z => ({ num: z.session_number, idx: z.heilmittel_index })), [
    { num: 7, idx: 0 },
    { num: 8, idx: 0 },
  ]);
});

test('terminZielToplam: Mehrere Items summieren Terminziele unter Berücksichtigung von Doppelbehandlung', () => {
  const rxMulti = {
    heilmittel_items: [
      { code: 'KG', einheiten: 6, doppelbehandlung: false },
      { code: 'MT', einheiten: 6, doppelbehandlung: true },
    ],
  };
  assert.equal(terminZielToplam(rxMulti), 9); // 6 + 3 = 9
});

test('terminZielToplam: Einzelne Verordnung mit und ohne Doppelbehandlung', () => {
  assert.equal(terminZielToplam({ anzahl_einheiten: 6, doppelbehandlung: true }), 3);
  assert.equal(terminZielToplam({ anzahl_einheiten: 6, doppelbehandlung: false }), 6);
  assert.equal(terminZielToplam(null), 0);
});

test('Altbestand heilmittel_items ohne einheiten: Kapazität und Sitzungen laufen über anzahl_einheiten', async () => {
  const alt = [{ code: 'X0501', bezeichnung: 'KG' }];
  assert.equal(terminZielToplam({ heilmittel_items: alt, anzahl_einheiten: 6 }), 6);
  assert.equal(terminZielToplam({ heilmittel_items: ['KG'], anzahl_einheiten: 6, doppelbehandlung: true }), 3);
  /** @type {Array<{ session_number: number, status: string, heilmittel_index: number }>} */
  const geschrieben = [];
  const supabase = { from: () => ({
    select: () => ({ eq: async () => ({ data: [], error: null }) }),
    upsert: async (/** @type {Array<{ session_number: number, status: string, heilmittel_index: number }>} */ z) => { geschrieben.push(...z); return { error: null }; },
  }) };
  const r = await gleicheSitzungenAb({ supabase, prescriptionId: 'p', anzahlEinheiten: 6, items: alt });
  assert.equal(r.ergaenzt, 6);
  assert.ok(geschrieben.every(z => z.heilmittel_index === 0));
});

// Verordnung mit EINEM Heilmittel: `heilmittel_items` bleibt NULL (Maske, Beschluss 02.11.2026). Hier wurden
// nur fehlende NUMMERN ergänzt: eine abgesagte Sitzung hielt ihre Nummer besetzt, der Ersatz kam nie.
test('ein Heilmittel ohne items: für eine abgesagte Sitzung kommt genau ein Ersatz mit der nächsten Nummer', async () => {
  const fall = async (/** @type {string[]} */ stati, /** @type {Record<string, any>} */ opt) => {
    const { supabase, geschrieben } = supabaseDoppel({ vorhandene: stati.map((status, i) => ({ session_number: i + 1, status, heilmittel_index: 0 })) });
    const r = await gleicheSitzungenAb({ supabase, prescriptionId: 'rx-1', status: 'in_therapy', ...opt });
    const nummern = geschrieben.flatMap(g => g.zeilen.map(z => z.session_number));
    assert.equal(r.ergaenzt, nummern.length);
    return nummern;
  };
  const [p, d, c] = ['planned', 'done', 'cancelled'];
  assert.deepEqual(await fall([d, p, p, p, c], { anzahlEinheiten: 5 }), [6]);
  assert.deepEqual(await fall([c, p, p, p, p], { anzahlEinheiten: 5 }), [6]);
  assert.deepEqual(await fall([p, c, p, c], { anzahlEinheiten: 5 }), [5, 6, 7], 'fehlende Nummer und zwei Ersatzzeilen');
  assert.deepEqual(await fall([p, p, c], { anzahlEinheiten: 6, doppelbehandlung: true }), [4], 'Doppelbehandlung: drei Termine');
  // Ersatz ist da, oder die Menge wurde auf 4 gesenkt: nichts anlegen.
  assert.deepEqual(await fall([p, p, p, p, c, p], { anzahlEinheiten: 5 }), []);
  assert.deepEqual(await fall([p, p, p, p, c], { anzahlEinheiten: 4 }), []);
  assert.deepEqual(await fall([c, c, p, p, p, p, p, p], { anzahlEinheiten: 5 }), [], 'mehr als verordnet: nichts anlegen');
});

// ── Ergo: mehr verordnet als zulässig, zusammen mit alten Einheiten (E6e) ──
const alt = (/** @type {string} */ einheiten) => `Aus Altsystem übernommen am 20.10.2026. Teilweise im Altsystem erbracht: ${einheiten}, zuletzt am 12.10.2026.`;
const ergoRx = (/** @type {any[]} */ heilmittel_items, /** @type {string | null} */ hinweise = null) => (/** @type {any} */ ({ therapie_bereich: 'ergo', behandlungsbeginn: '2026-10-05',
  anzahl_einheiten: heilmittel_items.reduce((a, it) => a + it.einheiten, 0), heilmittel_items, hinweise }));
const planen = (/** @type {any} */ rx) => {
  const plan = Array.from({ length: rx.anzahl_einheiten }, (_, i) => ({ id: `s${i}`, session_number: i + 1, status: 'planned', heilmittel_index: rx.heilmittel_items.length > 1 && i >= rx.heilmittel_items[0].einheiten ? 1 : 0 }));
  return planbareSitzungen(rx, /** @type {any} */ (plan)).length;
};

test('Ergo: 12 verordnet, zulässig 10, 3 im alten System → 7 Termine, einmal abgezogen', () => {
  const zeile = [{ code: 'X4102', einheiten: 12, einheiten_zulaessig: 10 }];
  assert.deepEqual([terminZielToplam(ergoRx(zeile)), planen(ergoRx(zeile))], [10, 10]);
  const rx = ergoRx(zeile, alt('3 Einheit(en)'));
  assert.deepEqual([terminZielToplam(rx), planen(rx)], [7, 7]);
  assert.deepEqual(ohneAltsystem(rx, '2026-10-30').heilmittel_items, [{ code: 'X4102', einheiten: 9, einheiten_zulaessig: 7 }]);
});

test('Ergo: zwei Heilmittel 6 + 6, zulässig 5 + 5, alt 2 + 1 → 3 + 4 Termine', () => {
  const rx = ergoRx([{ code: 'X4102', einheiten: 6, einheiten_zulaessig: 5 }, { code: 'X4103', einheiten: 6, einheiten_zulaessig: 5 }], alt('3 Einheit(en) (Zeile 1: 2, Zeile 2: 1)'));
  assert.deepEqual([terminZielToplam(rx), planen(rx)], [7, 7]);
  assert.deepEqual(ohneAltsystem(rx, '2026-10-30').heilmittel_items.map((/** @type {any} */ it) => it.einheiten_zulaessig), [3, 4]);
});

// Bis E6e Korrektur 2 stand hier 4: Vier Doppeltermine sind 8 Einheiten, abrechenbar sind nur noch 7.
test('Ergo: Doppelbehandlung, 7 übrige Einheiten sind 3 Termine', () => {
  const rx = ergoRx([{ code: 'X4102', einheiten: 12, einheiten_zulaessig: 10, doppelbehandlung: true }], alt('3 Einheit(en)'));
  assert.deepEqual([terminZielToplam(rx), planen(rx)], [3, 3]);
});

test('Ergo: mehr alte Einheiten als zulässig → nichts weiter planen', () => {
  const rx = ergoRx([{ code: 'X4102', einheiten: 12, einheiten_zulaessig: 10 }], alt('11 Einheit(en)'));
  assert.deepEqual([terminZielToplam(rx), planen(rx)], [0, 0]);
});

test('Ergo: erbracht zählen höchstens die übrigen zulässigen; ohne Deckelfeld bleibt ein Altfall wie er ist', () => {
  const done = (/** @type {number} */ n) => Array.from({ length: n }, (_, i) => ({ status: 'done', done_at: `2026-10-${14 + i}T09:00:00Z`, heilmittel_index: 0 }));
  const rx = { ...ergoRx([{ code: 'X4102', einheiten: 12, einheiten_zulaessig: 10 }], alt('3 Einheit(en)')), prescription_sessions: done(9) };
  const rechnung = aufZulaessigeMenge(rx);
  assert.deepEqual([rechnung.anzahl_einheiten, rechnung.prescription_sessions.length], [10, 7]);
  // Entwurf von früher: 12 ohne Deckelfeld. Früher bestätigt: 10. Beides wird gelesen wie gespeichert.
  for (const n of [12, 10]) {
    const altfall = /** @type {any} */ ({ therapie_bereich: 'ergo', anzahl_einheiten: n, heilmittel_items: null, hinweise: null, prescription_sessions: done(2) });
    assert.equal(terminZielToplam(altfall), n);
    assert.equal(aufZulaessigeMenge(altfall), altfall);
  }
});

test('Zähler „Sitzung 3 von …“: Ergo nennt die zulässige Zahl ohne alte Einheiten, sonst bleibt die verordnete', () => {
  const zeile = [{ code: 'X4102', einheiten: 12, einheiten_zulaessig: 10 }];
  assert.deepEqual([zaehlerMenge(ergoRx(zeile)), zaehlerMenge(ergoRx(zeile, alt('3 Einheit(en)')))], [10, 7]);
  assert.equal(zaehlerMenge(ergoRx([{ code: 'X4102', einheiten: 10 }], alt('3 Einheit(en)'))), 7);
  for (const therapie_bereich of ['logo', 'physio', 'podo']) assert.equal(zaehlerMenge({ ...ergoRx(zeile), therapie_bereich }), 12, therapie_bereich);
  assert.deepEqual([gesamtMenge(ergoRx(zeile, alt('3 Einheit(en)'))), gesamtMenge({ ...ergoRx(zeile), therapie_bereich: 'logo' }), zaehlerMenge(null)], [10, 12, undefined]);
});
