// @ts-check
// „Abschluss zurücknehmen" (Ops #419, B-18): Sichtbarkeit, Rückfrage, Ablauf. Sperren und Rechte prüft 0182 in SQL.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { ruecknahmeSichtbar, rueckfrage, nimmAbschlussZurueck, pruefeRuecknahmeSperre } from './sitzung-zuruecknehmen.js';

const formatEur = (/** @type {number} */ n) => `${n.toFixed(2).replace('.', ',')} €`;
const T = { id: 't1', status: 'completed', start_time: '2026-12-14T09:00:00.000Z', user_id: 'ich' };

test('Sichtbar nur am erledigten Termin: eigener von heute oder Inhaber, nie Podologie', () => {
  const ich = { userId: 'ich', heute: '2026-12-14' };
  assert.equal(ruecknahmeSichtbar(T, ich), true);
  assert.equal(ruecknahmeSichtbar(T, { ...ich, heute: '2026-12-15' }), false);
  assert.equal(ruecknahmeSichtbar(T, { ...ich, userId: 'kollege' }), false);
  assert.equal(ruecknahmeSichtbar(T, { userId: 'chef', isOwner: true, heute: '2026-12-20' }), true);
  assert.equal(ruecknahmeSichtbar(T, { ...ich, isOwner: true, podologie: true }), false);
  for (const status of ['confirmed', 'no_show', 'cancelled', null]) assert.equal(ruecknahmeSichtbar({ ...T, status }, { ...ich, isOwner: true }), false);
  assert.equal(ruecknahmeSichtbar(null, ich), false);
});

test('Ohne verknüpfte Verordnungseinheit gibt es nichts zurückzunehmen: kein Knopf, der nur scheitern kann', () => {
  const chef = { userId: 'chef', isOwner: true, heute: '2026-12-14' };
  assert.equal(ruecknahmeSichtbar({ ...T, prescription_sessions: [] }, chef), false);
  assert.equal(ruecknahmeSichtbar({ ...T, prescription_sessions: [{ id: 's1' }] }, chef), true);
  assert.equal(ruecknahmeSichtbar(T, chef), true, 'Join nicht geladen: anzeigen, die Datenbank entscheidet');
});

test('Sichtbar: Tagesgrenze gilt in Berliner Zeit', () => {
  const spaet = { ...T, start_time: '2026-12-13T23:30:00.000Z' };   // 14.12. 00:30 in Berlin
  assert.equal(ruecknahmeSichtbar(spaet, { userId: 'ich', heute: '2026-12-14' }), true);
  assert.equal(ruecknahmeSichtbar(spaet, { userId: 'ich', heute: '2026-12-13' }), false);
});

test('Rückfrage nennt kassierte Zuzahlung und bleibende Notiz nur, wenn vorhanden', () => {
  const voll = rueckfrage({ kassiert_eur: 18.88, notiz_bleibt: true, rechnung_entwurf: true, verordnungen: [] }, { datum: '14.12.2026', formatEur });
  assert.match(voll.text, /18,88 € sind kassiert und bleiben gebucht/);
  assert.match(voll.text, /Sitzungsnotiz bleibt/);
  assert.match(voll.text, /offenen Rechnungsentwurf/);
  assert.equal(voll.warnung, false);
  const leer = rueckfrage({ kassiert_eur: 0, notiz_bleibt: false, verordnungen: [] }, { datum: '14.12.2026', formatEur });
  assert.doesNotMatch(leer.text, /Zuzahlung|Sitzungsnotiz|Rechnungsentwurf/);
});

test('Rückfrage warnt nur bei der ersten Sitzung und verletzter Frist', () => {
  const v = { ausstellungsdatum: '2026-11-01', is_dringend: false, erste_sitzung: true, naechster_beginn: '2026-12-01' };
  const deps = { datum: '20.11.2026', formatEur };
  assert.equal(rueckfrage({ verordnungen: [v] }, deps).warnung, true);
  assert.match(rueckfrage({ verordnungen: [v] }, deps).text, /29\.11\.2026/);
  assert.equal(rueckfrage({ verordnungen: [{ ...v, erste_sitzung: false }] }, deps).warnung, false);
  assert.equal(rueckfrage({ verordnungen: [{ ...v, naechster_beginn: '2026-11-29' }] }, deps).warnung, false);
  assert.equal(rueckfrage({ verordnungen: [{ ...v, is_dringend: true, naechster_beginn: '2026-11-16' }] }, deps).warnung, true);
});

const echt = globalThis.fetch;
afterEach(() => { globalThis.fetch = echt; });

/** @param {{antworten: any[], bestaetigt?: any, eingaben?: any[]}} p */
function aufbau({ antworten, bestaetigt = true, eingaben = [] }) {
  /** @type {any} */
  const log = { koerper: [], toasts: [], dialoge: [], zu: 0 };
  globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ init) => {
    log.url = url; log.koerper.push(JSON.parse(init.body));
    const a = antworten.shift();
    if (a instanceof Error) throw a;
    return { ok: a.ok !== false, json: async () => { if (a.html) throw new SyntaxError('kein JSON'); return a.body; } };
  });
  const ctx = {
    apiBase: '/api', formatEur, supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'jwt' } } }) } },
    showToast: (/** @type {string} */ t, /** @type {string} */ art) => log.toasts.push([art, t]),
    showConfirmModal: async (/** @type {any} */ o) => { log.dialoge.push(o); return bestaetigt; },
    showInputModal: async (/** @type {any} */ o) => { log.dialoge.push(o); return eingaben.shift(); },
    schliessePanel: () => { log.zu++; },
  };
  return { ctx, log };
}
const ANGABEN = { zurueckgenommen: false, selber_tag: true, kassiert_eur: 0, notiz_bleibt: false, verordnungen: [] };

test('Ablauf am selben Tag: prüfen, eine Rückfrage, zurücknehmen', async () => {
  const { ctx, log } = aufbau({ antworten: [{ body: ANGABEN }, { body: { ...ANGABEN, zurueckgenommen: true } }] });
  const termin = { ...T, fahrt_status: 'fahrt_return_pending' };
  assert.equal(await nimmAbschlussZurueck(ctx, termin), true);
  assert.equal(log.url, '/api/booking/t1/sitzung-zuruecknehmen');
  assert.deepEqual(log.koerper, [{ startzeit: T.start_time, nurPruefen: true }, { startzeit: T.start_time, grund: null }]);
  assert.equal(log.dialoge.length, 1);
  assert.deepEqual([termin.status, termin.fahrt_status, log.zu], ['confirmed', 'fahrt_arrived', 1]);
});

test('Abbrechen schreibt nichts', async () => {
  const { ctx, log } = aufbau({ antworten: [{ body: ANGABEN }], bestaetigt: false });
  const termin = { ...T };
  assert.equal(await nimmAbschlussZurueck(ctx, termin), false);
  assert.equal(log.koerper.length, 1);
  assert.equal(termin.status, 'completed');
});

test('Späterer Tag: Grund ist Pflicht, zu kurze Eingabe fragt erneut', async () => {
  const spaeter = { ...ANGABEN, selber_tag: false };
  const { ctx, log } = aufbau({ antworten: [{ body: spaeter }, { body: { ...spaeter, zurueckgenommen: true } }], eingaben: ['  ', 'Fehlklick'] });
  assert.equal(await nimmAbschlussZurueck(ctx, { ...T }), true);
  assert.equal(log.koerper[1].grund, 'Fehlklick');
  assert.equal(log.toasts[0][0], 'warning');
  const ab = aufbau({ antworten: [{ body: spaeter }], eingaben: [null] });
  assert.equal(await nimmAbschlussZurueck(ab.ctx, { ...T }), false);
  assert.equal(ab.log.koerper.length, 1);
});

test('Sperre, Netzfehler und Nicht-JSON ändern am Termin nichts', async () => {
  for (const [antwort, text] of /** @type {Array<[any, RegExp]>} */ ([
    [{ ok: false, body: { error: 'Bitte zuerst die Rechnung stornieren.' } }, /Rechnung stornieren/],
    [new Error('offline'), /nicht bestätigt/], [{ ok: false, html: true }, /nicht bestätigt/], [{ html: true }, /nicht bestätigt/],
  ])) {
    const { ctx, log } = aufbau({ antworten: [antwort] });
    const termin = { ...T };
    assert.equal(await nimmAbschlussZurueck(ctx, termin), false);
    assert.equal(termin.status, 'completed');
    assert.equal(log.dialoge.length, 0);
    assert.equal(log.toasts[0][0], 'error');
    assert.match(log.toasts[0][1], text);
  }
});

test('Doppelklick löst nur einen Vorgang aus', async () => {
  const { ctx, log } = aufbau({ antworten: [{ body: ANGABEN }, { body: { ...ANGABEN, zurueckgenommen: true } }] });
  const [a, b] = await Promise.all([nimmAbschlussZurueck(ctx, { ...T }), nimmAbschlussZurueck(ctx, { ...T })]);
  assert.deepEqual([a, b], [true, false]);
  assert.equal(log.koerper.length, 2);
});

test('Sperrauskunft: frei, gesperrt, unbekannter Code und Lesefehler', async () => {
  const db = (/** @type {any} */ antwort) => ({ rpc: async () => antwort });
  await pruefeRuecknahmeSperre(db({ data: null, error: null }), 't1');
  await assert.rejects(pruefeRuecknahmeSperre(db({ data: 'RECHNUNG', error: null }), 't1'), /Rechnung stornieren/);
  await assert.rejects(pruefeRuecknahmeSperre(db({ data: 'NEU', error: null }), 't1'), /nicht geprüft/);
  await assert.rejects(pruefeRuecknahmeSperre(db({ data: null, error: { code: 'PGRST202' } }), 't1'), /nichts geändert/);
});
