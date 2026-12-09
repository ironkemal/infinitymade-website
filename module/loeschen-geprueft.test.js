import { test } from 'node:test';
import assert from 'node:assert/strict';

import { loescheGeprueft, loeschFehlerText, NICHT_GELOESCHT, aendereMitGrund, NICHT_GEAENDERT } from './loeschen-geprueft.js';

/**
 * Attrappe einer Lösch-Abfrage: `.select('id')` liefert die vorgegebene Antwort.
 * @param {{ data: any, error: any }} antwort
 * @param {string[]} [aufrufe]
 */
function abfrage(antwort, aufrufe = []) {
  return { select: async (/** @type {string} */ s) => { aufrufe.push(s); return antwort; } };
}

/** @returns {{ toasts: (string|undefined)[][], showToast: (m: string, a?: string) => void }} */
function sammler() {
  /** @type {(string|undefined)[][]} */
  const toasts = [];
  return { toasts, showToast: (m, a) => { toasts.push([m, a]); } };
}

test('loescheGeprueft: Erfolg nur mit zurückgelesener Zeile, liest id zurück', async () => {
  /** @type {string[]} */
  const aufrufe = [];
  const { toasts, showToast } = sammler();
  assert.equal(await loescheGeprueft(abfrage({ data: [{ id: 'a' }], error: null }, aufrufe), showToast), true);
  assert.deepEqual(aufrufe, ['id']);
  assert.equal(toasts.length, 0);
});

test('loescheGeprueft: 0 Zeilen (RLS) → keine Erfolgsmeldung', async () => {
  const { toasts, showToast } = sammler();
  assert.equal(await loescheGeprueft(abfrage({ data: [], error: null }), showToast), false);
  assert.deepEqual(toasts, [[NICHT_GELOESCHT, 'error']]);
  const z = sammler();
  assert.equal(await loescheGeprueft(abfrage({ data: null, error: null }), z.showToast), false);
  assert.equal(z.toasts[0][0], NICHT_GELOESCHT);
});

test('loescheGeprueft: Fehler → Klartext, kein Server-Rohtext', async () => {
  const { toasts, showToast } = sammler();
  const alt = console.error; console.error = () => {};
  try {
    assert.equal(await loescheGeprueft(abfrage({ data: null, error: { code: '23503', message: 'update or delete on table violates foreign key' } }), showToast), false);
  } finally { console.error = alt; }
  assert.match(String(toasts[0][0]), /noch verwendet/);
  assert.equal(toasts[0][1], 'error');
});

test('loeschFehlerText: Codes', () => {
  assert.match(loeschFehlerText({ code: '23503', message: 'fk' }), /noch verwendet/);
  assert.match(loeschFehlerText({ code: '23503', message: 'PHYSIO_SOURCE_OWNER_MISSING' }), /fehlgeschlagen/);
  assert.match(loeschFehlerText({ code: 'PT409' }), /erneut versuchen/);
  assert.match(loeschFehlerText({ code: '42501' }), /nicht erlaubt/);
  assert.match(loeschFehlerText(null), /fehlgeschlagen/);
  assert.match(loeschFehlerText({ code: '42501', message: 'STANDORT_ARCHIVIEREN' }), /Standort wird bereits genutzt/);
  assert.match(loeschFehlerText({ code: '42501', message: 'STANDORT_HAT_DATEN' }), /Daten bleiben erhalten/);
  // 0165 (DSGVO-Audit B-01/B-02): Behandlungsdokumentation und Patient mit Dokumentation
  assert.match(loeschFehlerText({ code: '42501', message: 'PATIENT_HAT_DOKUMENTATION' }), /aufbewahrt/);
  assert.match(loeschFehlerText({ code: '42501', message: 'DOKUMENTATION_UNLOESCHBAR' }), /630f/);
  assert.match(loeschFehlerText({ code: '42501', message: 'DOKUMENTATION_UNVERAENDERBAR' }), /neue Fassung/);
  // 0166 (DSGVO-Audit B-02b): Beleg aufheben statt löschen, Storno/Aufheben nur mit Grund
  assert.match(loeschFehlerText({ code: '42501', message: 'BELEG_UNLOESCHBAR' }), /aufheben/);
  assert.match(loeschFehlerText({ code: '42501', message: 'BELEG_UNVERAENDERBAR' }), /anderen Patienten/);
  assert.match(loeschFehlerText({ code: '23514', message: 'STORNO_GRUND_FEHLT' }), /Grund/);
  assert.match(loeschFehlerText({ code: '23514', message: 'AUFHEBUNG_GRUND_FEHLT' }), /Grund/);
  assert.match(loeschFehlerText({ code: 'P0001', message: 'Eingereichte Verordnung ist festgeschrieben (GoBD, §302 SGB V). Offen bleiben …' }), /festgeschrieben/);
  assert.equal(loeschFehlerText({ code: '23503', message: 'fk' }, { verwendet: 'Arzt ist noch Patienten zugeordnet.' }), 'Arzt ist noch Patienten zugeordnet.');
});

test('aendereMitGrund: Abbruch, zu kurzer Grund, Erfolg, still 0 Zeilen, Fehler', async () => {
  const lauf = async ({ antwort, ergebnis }) => {
    const { toasts, showToast } = sammler();
    let gesendet = null;
    const ok = await aendereMitGrund({
      frageGrund: async () => antwort,
      titel: 'T', text: 'X', erfolg: 'Messung storniert.', showToast,
      abfrage: (grund) => { gesendet = grund; return abfrage(ergebnis); },
    });
    return { ok, toasts, gesendet };
  };
  let r = await lauf({ antwort: null, ergebnis: { data: [{ id: 1 }], error: null } });
  assert.equal(r.ok, false); assert.equal(r.gesendet, null); assert.equal(r.toasts.length, 0);
  r = await lauf({ antwort: ' x ', ergebnis: { data: [{ id: 1 }], error: null } });
  assert.equal(r.ok, false); assert.equal(r.gesendet, null); assert.match(String(r.toasts[0][0]), /Grund/);
  r = await lauf({ antwort: '  Tippfehler  ', ergebnis: { data: [{ id: 1 }], error: null } });
  assert.equal(r.ok, true); assert.equal(r.gesendet, 'Tippfehler'); assert.equal(r.toasts[0][0], 'Messung storniert.');
  r = await lauf({ antwort: 'Tippfehler', ergebnis: { data: [], error: null } });
  assert.equal(r.ok, false); assert.equal(r.toasts[0][0], NICHT_GEAENDERT);
  const alt = console.error; console.error = () => {};
  try {
    r = await lauf({ antwort: 'Tippfehler', ergebnis: { data: null, error: { code: '42501', message: 'DOKUMENTATION_UNVERAENDERBAR' } } });
  } finally { console.error = alt; }
  assert.equal(r.ok, false); assert.match(String(r.toasts[0][0]), /neue Fassung/);
});
