// S3 Abnahme Runde 2 — Fall 28 (Zeilentausch-Sperre in verordnung-detail.js):
// Während des Tauschs sind alle Auswahlfelder gesperrt, ein zweiter Tausch läuft
// nicht, und nach einem Fehler werden genau die zuvor freien Felder wieder
// entsperrt und der Wert zurückgesetzt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zeigeVerordnungDetail } from './verordnung-detail.js';

function deferred() {
  /** @type {(v: any) => void} */ let resolve = () => {};
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
}

/** @param {number} [n] */
async function flushMicrotasks(n = 8) {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

/**
 * Parst alle `<select class="vord-session-hm-swap ...">` aus dem gerenderten HTML.
 * @param {string} html
 */
function parseSwapSelects(html) {
  const re = /<select[^>]*class="[^"]*vord-session-hm-swap[^"]*"[^>]*>([\s\S]*?)<\/select>/g;
  /** @type {any[]} */
  const selects = [];
  for (const m of html.matchAll(re)) {
    const tag = m[0];
    const attr = (/** @type {string} */ name) => tag.match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? '';
    const currentIndex = attr('data-current-index');
    /** @type {Record<string, Array<(e: any) => any>>} */
    const listeners = {};
    const sel = {
      value: currentIndex,
      disabled: false,
      dataset: {
        sessionId: attr('data-session-id'),
        currentIndex,
        rxId: attr('data-rx-id'),
      },
      addEventListener(/** @type {string} */ ev, /** @type {(e: any) => any} */ fn) {
        (listeners[ev] ||= []).push(fn);
      },
      /** Simuliert Benutzereingabe: gesperrte `<select>`-Elemente nehmen keinen Wechsel an. */
      benutzerWaehlt(/** @type {string | number} */ neuWert) {
        if (sel.disabled) return false;
        sel.value = String(neuWert);
        for (const fn of listeners.change || []) fn({ target: sel });
        return true;
      },
    };
    selects.push(sel);
  }
  return selects;
}

function makeDom() {
  let html = '';
  /** @type {any[]} */
  let selects = [];
  const inhalt = {
    dataset: /** @type {Record<string, string>} */ ({}),
    style: /** @type {Record<string, string>} */ ({}),
    get innerHTML() { return html; },
    set innerHTML(val) {
      html = String(val);
      selects = parseSwapSelects(html);
    },
    querySelectorAll(/** @type {string} */ sel) {
      return sel === '.vord-session-hm-swap' ? selects : [];
    },
    querySelector() { return null; },
  };
  return { inhalt, getSelects: () => selects };
}

test('Fall 28: Zeilentausch sperrt alle Auswahlfelder, blockiert zweiten Tausch und gibt nach Fehler wieder frei', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevErr = console.error;
  /** @type {Array<[string, string | undefined]>} */
  const toasts = [];
  const dom = makeDom();

  globalThis.document = /** @type {any} */ ({
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
  });
  globalThis.window = /** @type {any} */ ({
    GKV_LEISTUNGSKATALOG: null,
    showToast: (/** @type {string} */ msg, /** @type {string | undefined} */ art) => toasts.push([msg, art]),
  });
  console.error = () => {};

  try {
    const sessions = [
      { id: 's1', prescription_id: 'rx-logo', session_number: 1, status: 'planned', booking_id: 'b1', heilmittel_index: 0, bookings: { start_time: '2026-11-10T09:00:00Z', status: 'confirmed' } },
      { id: 's2', prescription_id: 'rx-logo', session_number: 2, status: 'planned', booking_id: null, heilmittel_index: 0, bookings: null },
      { id: 's3', prescription_id: 'rx-logo', session_number: 3, status: 'planned', booking_id: null, heilmittel_index: 1, bookings: null },
      { id: 's4', prescription_id: 'rx-logo', session_number: 4, status: 'planned', booking_id: null, heilmittel_index: 1, bookings: null },
    ];
    const rxBase = {
      id: 'rx-logo',
      owner_id: 'praxis-a',
      status: 'confirmed',
      therapie_bereich: 'stimme',
      ausstellungsdatum: '2026-11-02',
      anzahl_einheiten: 4,
      heilmittel: 'Stimmtherapie',
      heilmittel_position: '33102',
      heilmittel_items: [
        { code: '33102', bezeichnung: 'Stimmtherapie 30', einheiten: 2 },
        { code: '33103', bezeichnung: 'Stimmtherapie 45', einheiten: 2 },
      ],
      icd10: 'R47.8',
      diagnosegruppe: 'SP1',
      leads: { id: 'p1', first_name: 'Clara', last_name: 'Test', patientennummer: 7 },
    };

    let upsertAufrufe = 0;
    /** @type {Array<{ resolve: (v: any) => void }>} */
    const offeneUpserts = [];

    const supabase = {
      auth: { getUser: async () => ({ data: { user: { id: 'praxis-a' } } }) },
      from(/** @type {string} */ table) {
        /** @type {any[]} */ let inIds = [];
        let op = 'select';
        /** @type {any} */ let upsertRows = null;
        const q = {
          select() { return q; },
          eq() { return q; },
          in(/** @type {string} */ _c, /** @type {any[]} */ vals) { inIds = vals; return q; },
          order() { return q; },
          upsert(/** @type {any} */ rows) { op = 'upsert'; upsertRows = rows; return q; },
          maybeSingle() {
            if (table === 'prescriptions') {
              return Promise.resolve({
                data: { ...rxBase, prescription_sessions: structuredClone(sessions) },
                error: null,
              });
            }
            return Promise.resolve({ data: { role: 'owner' }, error: null });
          },
          then(/** @type {any} */ resolve, /** @type {any} */ reject) {
            if (table === 'prescription_sessions' && op === 'select') {
              const data = sessions.filter((s) => inIds.includes(s.id)).map((s) => ({ ...s }));
              return Promise.resolve({ data, error: null }).then(resolve, reject);
            }
            if (table === 'prescription_sessions' && op === 'upsert') {
              upsertAufrufe += 1;
              const def = deferred();
              offeneUpserts.push({
                resolve: (/** @type {any} */ ergebnis) => {
                  if (!ergebnis.error && Array.isArray(upsertRows)) {
                    for (const row of upsertRows) {
                      const ziel = sessions.find((s) => s.id === row.id);
                      if (ziel) ziel.heilmittel_index = row.heilmittel_index;
                    }
                  }
                  def.resolve(ergebnis);
                },
              });
              return def.promise.then(resolve, reject);
            }
            return Promise.resolve({ data: [], error: null }).then(resolve, reject);
          },
        };
        return q;
      },
    };

    const ctx = {
      supabase,
      quelle: /** @type {const} */ ('physio'),
      verordnungId: 'rx-logo',
      inhalt: /** @type {any} */ (dom.inhalt),
      escapeHtml: String,
      rolle: 'owner',
    };

    await zeigeVerordnungDetail(ctx);
    const selects = dom.getSelects();
    assert.equal(selects.length, 4, 'Vier Sitzungs-Auswahlfelder erwartet');
    assert.ok(selects.every((s) => s.disabled === false));

    // Ein Feld ist bereits vor dem Tausch gesperrt — es darf nach Fehler nicht entsperrt werden.
    selects[3].disabled = true;

    // 1. Tausch starten: s1 (Index 0) -> 1 (tauscht mit s3)
    assert.equal(selects[0].benutzerWaehlt('1'), true);

    // Synchron sofort müssen ALLE vier Auswahlfelder gesperrt sein.
    assert.deepEqual(selects.map((s) => s.disabled), [true, true, true, true], 'Alle Auswahlfelder müssen während des Tauschs gesperrt sein');

    await flushMicrotasks();
    assert.equal(upsertAufrufe, 1, 'Erster Tausch muss genau einen upsert starten');
    assert.equal(offeneUpserts.length, 1);

    // Zweiten Tausch auf Nachbarfeldern versuchen: muss gesperrt bleiben.
    assert.equal(selects[1].benutzerWaehlt('1'), false, 'Zweiter Tausch auf s2 darf nicht starten');
    assert.equal(selects[2].benutzerWaehlt('0'), false, 'Zweiter Tausch auf s3 darf nicht starten');
    await flushMicrotasks();
    assert.equal(upsertAufrufe, 1, 'Es darf kein zweiter upsert laufen');

    // Fehler zurückliefern -> Toast, Wert zurückgesetzt, zuvor freie Felder wieder frei.
    offeneUpserts.shift()?.resolve({ data: null, error: { message: 'Netz weg' } });
    await flushMicrotasks();

    assert.equal(toasts.length, 1);
    assert.match(toasts[0][0], /Tausch fehlgeschlagen.*Netz weg/);
    assert.equal(toasts[0][1], 'error');
    assert.equal(selects[0].value, '0', 'Auswahl muss auf Ausgangswert zurückspringen');
    assert.deepEqual(
      selects.map((s) => s.disabled),
      [false, false, false, true],
      'Zuvor freie Felder müssen wieder frei sein, vorab gesperrtes Feld bleibt gesperrt'
    );
    assert.deepEqual(sessions.map((s) => s.heilmittel_index), [0, 0, 1, 1], 'Speicherstand unverändert nach Fehler');

    // 2. Danach funktioniert ein erneuter Tausch sauber.
    assert.equal(selects[0].benutzerWaehlt('1'), true);
    await flushMicrotasks();
    assert.equal(upsertAufrufe, 2);
    offeneUpserts.shift()?.resolve({ data: null, error: null });
    await flushMicrotasks(20);

    assert.deepEqual(sessions.map((s) => s.heilmittel_index), [1, 0, 0, 1], 's1 und s3 wurden getauscht');
    const neuSelects = dom.getSelects();
    assert.equal(neuSelects.length, 4);
    assert.ok(neuSelects.every((s) => s.disabled === false), 'Nach erfolgreichem Reload sind alle Auswahlfelder aktiv');
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    console.error = prevErr;
  }
});
