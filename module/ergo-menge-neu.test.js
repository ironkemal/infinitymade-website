// E6e Korrektur 2 im Browser: „Einheiten korrigieren“ rechnet die zulässige Menge neu, ein Fehlschlag bleibt sichtbar und
// wiederholbar, und bis dahin wird nichts geplant oder zugeordnet. Dazu: zulässig 0 zählt als 0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { oeffnePhysioEinheitenDialog } from './verordnung-einheiten.js';
import { berechneMengeNeu, mengeVeraltetHtml, mountKlaerung } from './verordnung-klaerung.js';
import { bindeSitzungenAnTermin } from './sitzung-bindung.js';
import { aufZulaessigeMenge, MENGE_VERALTET_TEXT, planbareSitzungen, restEinheitSatz, zaehlerMenge } from './sitzung-abgleich.js';
import { verordnungDetailHtml } from './verordnung-detail.js';
import { erbrachteEinheiten } from './zuzahlung-korrektur.js';
import { sitzungVonMenge } from './sitzung-nummer.js';

const zeile = (/** @type {string} */ code, /** @type {number} */ einheiten, /** @type {number} */ einheiten_zulaessig, mehr = {}) =>
  ({ code, bezeichnung: 'Behandlung', einheiten, einheiten_zulaessig, doppelbehandlung: false, ...mehr });
const BASIS = { id: 'rx1', therapie_bereich: 'ergo', status: 'confirmed', diagnosegruppe: 'SB1', rezeptart: 'kassen', hinweise: '', behandlungsbeginn: null, warnings: [], ausstellungsdatum: '2026-12-01', prescription_sessions: [] };
/** 6 + 6 (zulässig 5 + 5), danach auf 4 + 6 korrigiert: die alte zulässige Menge steht noch da. */
const VERALTET = { ...BASIS, anzahl_einheiten: 10, heilmittel_items: [zeile('54102', 4, 5), zeile('54103', 6, 5)] };
const DOPPELT = { ...BASIS, anzahl_einheiten: 12, heilmittel_items: [zeile('54102', 6, 5, { doppelbehandlung: true }), zeile('54103', 6, 5)] };
const NEU = [{ code: '54102', einheiten: 4 }, { code: '54103', einheiten: 6 }];

/** Supabase-Doppelgänger mit Filtern, Upsert und RPC. @param {Record<string, any[]>} tabellen */
function sb(tabellen = {}) {
  /** @type {any[]} */
  const rufe = [];
  const from = (/** @type {string} */ name) => {
    /** @type {((z: any) => boolean)[]} */
    const filter = [];
    /** @type {any} */
    let aendern = null;
    const treffer = () => (tabellen[name] || []).filter((z) => filter.every((f) => f(z)));
    /** @type {any} */
    const q = {
      select: () => q, order: () => q, limit: () => q,
      eq: (/** @type {string} */ k, /** @type {any} */ v) => { filter.push((z) => z[k] === v); return q; },
      in: (/** @type {string} */ k, /** @type {any[]} */ v) => { filter.push((z) => v.includes(z[k])); return q; },
      update: (/** @type {any} */ v) => { aendern = v; return q; },
      maybeSingle: async () => ({ data: treffer()[0] || null, error: null }),
      upsert: async (/** @type {any[]} */ z) => { (tabellen[name] ||= []).push(...z); return { error: null }; },
      then: (/** @type {any} */ ok) => { const data = treffer(); if (aendern) for (const z of data) Object.assign(z, aendern); return Promise.resolve({ data, error: null }).then(ok); },
    };
    return q;
  };
  return { from, tabellen, rufe, auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) },
    rpc: async (/** @type {string} */ fn, /** @type {any} */ p) => { rufe.push([fn, p]); return { data: { neu: p.p_neu, termin_offen: [] }, error: null }; } };
}
/** @param {{ ok: boolean, json: any }[]} antworten  der Reihe nach @returns {any[]} */
function server(antworten) {
  /** @type {any[]} */
  const anfragen = [];
  globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ o) => {
    anfragen.push([o.method, url]);
    const a = antworten.shift();
    return { ok: a?.ok, status: a?.ok ? 200 : 500, json: async () => a?.json };
  });
  return anfragen;
}
/** Elemente entstehen beim ersten Suchen und bleiben dieselben. */
function element() {
  /** @type {Record<string, any>} */
  const teile = {};
  /** @type {any} */
  const el = { style: {}, innerHTML: '', textContent: '', value: '', disabled: false, hidden: true, dataset: {}, h: /** @type {any} */ ({}), teile,
    addEventListener: (/** @type {string} */ n, /** @type {any} */ f) => { el.h[n] = f; }, removeEventListener: () => {}, remove: () => {}, focus: () => {}, appendChild: () => {},
    querySelector: (/** @type {string} */ s) => (teile[s] ||= element()), querySelectorAll: () => [] };
  return el;
}

/** Dialog öffnen, Menge und Begründung eintragen, „Korrigieren“ drücken. @param {any} rx @param {string} mengenFehler */
async function korrigiere(rx, mengenFehler, hinweis = '') {
  const overlay = element(), vorher = globalThis.document, supabase = sb({ prescriptions: [{ id: 'rx1', anzahl_einheiten: 10 }] });
  globalThis.document = /** @type {any} */ ({ getElementById: () => null, createElement: () => overlay, body: { appendChild: () => {} }, addEventListener: () => {}, removeEventListener: () => {} });
  /** @type {any[]} */
  const spur = [];
  try {
    await oeffnePhysioEinheitenDialog({ supabase, rx, rolle: 'owner', apiBase: '/api', toast: (/** @type {string} */ t, /** @type {string} */ art) => spur.push([art, t]),
      mengeNeu: async (/** @type {(t: string) => void} */ beiHinweis) => { spur.push(['neu', supabase.rufe.length]); if (hinweis) beiHinweis(hinweis); return mengenFehler; }, onFertig: async () => { spur.push(['fertig']); } });
    const knopf = Object.values(overlay.teile).find((/** @type {any} */ t) => typeof t.onclick === 'function' && /async/.test(String(t.onclick)));
    for (const [s, t] of Object.entries(overlay.teile)) { if (/neu/i.test(s)) t.value = '4'; if (/grund/i.test(s)) t.value = 'Übertragungsfehler'; }
    await /** @type {any} */ (knopf).onclick();
  } finally { globalThis.document = vorher; }
  return { spur, rufe: supabase.rufe };
}

test('Dialog: Nach der Korrektur rechnet der Server die Menge neu, erst dann lädt die Ansicht', async () => {
  const rx = { ...BASIS, anzahl_einheiten: 12, heilmittel_items: [zeile('54102', 6, 5), zeile('54103', 6, 5)] };
  const { spur, rufe } = await korrigiere(rx, '');
  assert.equal(rufe.length, 1);
  assert.deepEqual(spur, [['neu', 1], ['success', 'Einheiten erfolgreich korrigiert.'], ['fertig']]);
});

test('Dialog: Scheitert das Neurechnen, steht das da, und korrigiert wird nicht noch einmal', async () => {
  const rx = { ...BASIS, anzahl_einheiten: 12, heilmittel_items: [zeile('54102', 6, 5), zeile('54103', 6, 5)] };
  const { spur, rufe } = await korrigiere(rx, 'Keine Verbindung.');
  assert.equal(rufe.length, 1);
  assert.deepEqual([spur[1][0], spur[2]], ['warning', ['fertig']]);
  assert.match(spur[1][1], /noch die alte: Keine Verbindung\. .*„Neu berechnen“/);
});

test('Dialog: Physiotherapie ruft kein Neurechnen auf', async () => {
  const { spur } = await korrigiere({ ...BASIS, therapie_bereich: 'physio', anzahl_einheiten: 6, heilmittel_items: null }, '');
  assert.deepEqual(spur, [['success', 'Einheiten erfolgreich korrigiert.'], ['fertig']]);
});

test('Neu berechnen: Server rechnet, die fehlenden Sitzungen kommen dazu; ein Fehler kommt als Text zurück', async () => {
  const supabase = sb({ prescription_sessions: [1, 2, 3, 4].map((n) => ({ prescription_id: 'rx1', session_number: n, heilmittel_index: 0, status: 'planned' })).concat([5, 6, 7, 8, 9].map((n) => ({ prescription_id: 'rx1', session_number: n, heilmittel_index: 1, status: 'planned' }))) });
  const anfragen = server([{ ok: true, json: { success: true, anzahl_einheiten: 10, heilmittel_items: NEU } }, { ok: false, json: { error: 'Bitte neu laden.' } }]);
  assert.equal(await berechneMengeNeu({ supabase, apiBase: '/api', rx: VERALTET }), '');
  assert.deepEqual(anfragen, [['POST', '/api/rezept/rx1/menge-neu-rechnen']]);
  assert.deepEqual(supabase.tabellen.prescription_sessions.filter((s) => s.heilmittel_index === 1).length, 6, '4 + 6 statt 4 + 5');
  assert.equal(await berechneMengeNeu({ supabase, apiBase: '/api', rx: VERALTET }), 'Bitte neu laden.');
});

test('Verordnung: Der Knopf steht nur da, solange die Menge veraltet ist, und lässt sich nach einem Fehler wieder drücken', async () => {
  assert.match(mengeVeraltetHtml(VERALTET), /data-menge-neu/);
  for (const rx of [DOPPELT, { ...VERALTET, heilmittel_items: NEU }, { ...VERALTET, belegnummer: '1' }, { ...VERALTET, therapie_bereich: 'physio' }]) assert.equal(mengeVeraltetHtml(rx), '');
  const wurzel = element();
  const knopf = wurzel.querySelector('[data-menge-neu]'), fehler = wurzel.querySelector('[data-menge-neu-fehler]');
  let geladen = 0;
  /** @type {string[]} */
  const toasts = [];
  await mountKlaerung(wurzel, { supabase: sb({ prescription_sessions: [] }), apiBase: '/api', rx: VERALTET, toast: (t) => toasts.push(t), neuLaden: () => { geladen++; }, zeichne: () => '' });
  server([{ ok: false, json: { error: 'Keine Verbindung.' } }, { ok: true, json: { success: true, anzahl_einheiten: 10, heilmittel_items: NEU } }]);
  await knopf.h.click();
  assert.deepEqual([fehler.textContent, fehler.hidden, knopf.disabled, geladen], ['Keine Verbindung.', false, false, 0]);
  await knopf.h.click();
  assert.deepEqual([fehler.hidden, geladen, toasts], [true, 1, ['Abrechenbare Menge neu berechnet.']]);
});

test('Zuordnen: mit veralteter Menge nie, bei 6 doppelt + 6 höchstens zwei Doppeltermine mit Satz zur übrigen Einheit', async () => {
  const s = (/** @type {number} */ n, /** @type {any} */ mehr = {}) => ({ id: `s${n}`, prescription_id: 'rx1', session_number: n, heilmittel_index: 0, status: 'planned', booking_id: null, ...mehr });
  const T = { terminZeit: '2026-12-10T09:00:00Z', ausstellungsdatum: '2026-12-01' };
  const alt = await bindeSitzungenAnTermin(sb({ prescriptions: [VERALTET], prescription_sessions: [s(1)] }), 'b1', ['s1'], T);
  assert.deepEqual([alt.ok, alt.meldung], [false, MENGE_VERALTET_TEXT]);
  const db = sb({ prescriptions: [DOPPELT], prescription_sessions: [s(1), s(2), s(3)] });
  assert.equal((await bindeSitzungenAnTermin(db, 'b1', ['s1'], T)).ok, true);
  assert.equal((await bindeSitzungenAnTermin(db, 'b2', ['s2'], T)).ok, true);
  const dritte = await bindeSitzungenAnTermin(db, 'b3', ['s3'], T);
  assert.equal(dritte.ok, false);
  assert.match(dritte.meldung, /alle 2 zulässigen Termine vergeben.*höchstens 5\. 1 Einheit bleibt übrig, sie ergibt keinen ganzen Doppeltermin\.$/);
});

test('Verordnungsansicht nennt die übrige Einheit und den Knopf; ohne Kürzung steht nichts davon da', () => {
  const sitzungen = [0, 0, 1, 1, 1, 1, 1].map((heilmittel_index, i) => ({ id: `s${i}`, session_number: i + 1, heilmittel_index, status: 'planned', booking_id: null }));
  const html = (/** @type {any} */ rx) => verordnungDetailHtml({ ...rx, prescription_sessions: sitzungen }, { escapeHtml: String, quelle: 'physio', termine: [] });
  assert.match(html(DOPPELT), /data-rest-einheit[^>]*>1 Einheit bleibt übrig, sie ergibt keinen ganzen Doppeltermin\./);
  assert.doesNotMatch(html(DOPPELT), /data-menge-neu/);
  assert.match(html(VERALTET), /data-menge-neu/);
  for (const therapie_bereich of ['physio', 'stimme']) assert.doesNotMatch(html({ ...DOPPELT, therapie_bereich }), /data-rest-einheit|data-menge-neu/);
  assert.equal(restEinheitSatz({ ...DOPPELT, heilmittel_items: [zeile('54102', 6, 5, { doppelbehandlung: true }), zeile('54103', 6, 5, { doppelbehandlung: true })] }),
    '2 Einheiten bleiben übrig, je Heilmittel eine. Sie ergeben keinen ganzen Doppeltermin.');
});

test('Zulässig 0 zählt als 0: 20 + 1 bei höchstens 10, erbracht 5 + 1, vorbelegt sind 5', () => {
  const fertig = (/** @type {number} */ n, /** @type {number} */ heilmittel_index) => Array.from({ length: n }, () => ({ status: 'done', heilmittel_index }));
  const rx = { ...BASIS, anzahl_einheiten: 21, heilmittel_items: [zeile('54102', 20, 10), zeile('54103', 1, 0)], prescription_sessions: [...fertig(5, 0), ...fertig(1, 1)] };
  assert.equal(erbrachteEinheiten(rx), 5);
  // Zeilen ohne Menge zählen weiter, was erbracht ist.
  assert.equal(erbrachteEinheiten({ ...rx, anzahl_einheiten: null, heilmittel_items: null }), 6);
});

test('Zuzahlung im Browser: 6 doppelt + 6 kassiert neun Einheiten; ist der dritte Doppeltermin schon erbracht, zählt die zehnte', () => {
  const mengen = (/** @type {any} */ rx) => { const r = aufZulaessigeMenge(rx); return [r.anzahl_einheiten, r.heilmittel_items.map((/** @type {any} */ it) => it.einheiten)]; };
  assert.deepEqual(mengen(DOPPELT), [9, [4, 5]]);
  assert.deepEqual(mengen({ ...DOPPELT, prescription_sessions: [1, 2, 3].map((n) => ({ status: 'done', done_at: `2026-12-0${n}T09:00:00Z`, heilmittel_index: 0 })) }), [10, [5, 5]]);
  // Logopädie bleibt, wie sie war.
  assert.deepEqual(mengen({ ...DOPPELT, therapie_bereich: 'stimme' }), [10, [5, 5]]);
});

test('Zähler 0 ist eine Angabe: Alles Zulässige lag im alten System, die nächste Sitzung ist „Nr. 1“ und nicht „1 von 12“', () => {
  const rx = { ...BASIS, anzahl_einheiten: 12, hinweise: 'Aus Altsystem übernommen am 01.12.2026. Teilweise im Altsystem erbracht: 10 Einheit(en).', heilmittel_items: [zeile('54102', 12, 10)] };
  assert.equal(zaehlerMenge(rx), 0);
  assert.equal(sitzungVonMenge(1, zaehlerMenge(rx) ?? 12), 'Nr. 1');
});

// ── Korrektur 3 ────────────────────────────────────────────────────────────────
const HALT = 'Von „Behandlung“ sind 3 Einheiten erbracht und höchstens 2 abrechenbar: Die Kassendatei wird anhalten, bitte mit der Arztpraxis oder der Krankenkasse klären.';

test('Passt keine Aufteilung zum Erbrachten, steht das gleich nach der Korrektur da: im Dialog und am Knopf', async () => {
  const { spur } = await korrigiere({ ...BASIS, anzahl_einheiten: 17, heilmittel_items: [zeile('54102', 5, 3), zeile('54103', 12, 7)] }, '', HALT);
  assert.deepEqual(spur, [['neu', 1], ['warning', `Einheiten korrigiert. ${HALT}`], ['fertig']]);

  const wurzel = element();
  /** @type {any[]} */
  const toasts = [];
  await mountKlaerung(wurzel, { supabase: sb({ prescription_sessions: [] }), apiBase: '/api', rx: VERALTET, toast: (t, art) => toasts.push([art, t]), neuLaden: () => {}, zeichne: () => '' });
  server([{ ok: true, json: { success: true, anzahl_einheiten: 10, heilmittel_items: NEU, hinweis: HALT } }]);
  await wurzel.querySelector('[data-menge-neu]').h.click();
  assert.deepEqual(toasts, [['warning', `Abrechenbare Menge neu berechnet. ${HALT}`]]);
});

/** Eine Funktion aus einer Quelldatei, mit den Namen aus `kontext`. @param {string} datei @param {string} kopf @param {any} kontext */
function ausQuelle(datei, kopf, kontext) {
  const quelle = readFileSync(new URL(datei, import.meta.url), 'utf8'), start = quelle.indexOf(kopf);
  assert.ok(start >= 0, kopf);
  return runInNewContext(`${quelle.slice(start, quelle.indexOf('\n}\n', start) + 2)}\n${/function (\w+)/.exec(kopf)?.[1]}`, { console: { error: () => {}, warn: () => {} }, fb: String, ...kontext });
}

test('Heilmittel tauschen: Ein gebuchter Termin wandert nie auf eine freie Einheit über der zulässigen Menge', async () => {
  const s = (/** @type {number} */ n, /** @type {number} */ heilmittel_index, booking_id = /** @type {string | null} */ (null), status = 'planned') => ({ id: `s${n}`, session_number: n, heilmittel_index, status, booking_id });
  const tausche = async (/** @type {any[]} */ sitzungen, /** @type {string} */ id, /** @type {number} */ von, /** @type {number} */ nach) => {
    const rx = { ...BASIS, anzahl_einheiten: 14, heilmittel_items: [zeile('54102', 2, 1), zeile('54103', 12, 9)], prescription_sessions: sitzungen };
    const select = element(), db = sb({ prescription_sessions: sitzungen });
    Object.assign(select, { dataset: { sessionId: id, currentIndex: String(von) }, value: String(nach) });
    ausQuelle('./verordnung-detail.js', 'function _verdrahteSitzungsHeilmittelTausch(', { window: { showToast: () => {} }, planbareSitzungen, aktiveSitzungszeilen: (/** @type {any[]} */ z) => z.filter((e) => e.status !== 'cancelled') })(
      { querySelectorAll: () => [select] }, { supabase: db, rx, ctx: null });
    await select.h.change({ target: select });
    return sitzungen.map((e) => e.heilmittel_index);
  };
  // Zulässig 1 + 9: Die eine Einheit der ersten Zeile ist vergeben, s2 liegt darüber.
  assert.deepEqual(await tausche([s(1, 0, 'b1'), s(2, 0), s(3, 1, 'b3')], 's3', 1, 0), [1, 0, 0], 'beide gebucht: Tausch wie bisher');
  assert.deepEqual(await tausche([s(1, 0, 'b1', 'done'), s(2, 0), s(3, 1, 'b3')], 's3', 1, 0), [0, 0, 1], 'nur s2 frei, aber über der Menge: kein Tausch');
  assert.deepEqual(await tausche([s(1, 0, 'b1', 'done'), s(2, 0), s(3, 1, 'b3')], 's2', 0, 1), [0, 0, 1], 'dasselbe von der freien Seite');
  assert.deepEqual(await tausche([s(1, 0), s(2, 0), s(3, 1, 'b3')], 's3', 1, 0), [1, 0, 0], 'die planbare freie wird getauscht');
});

test('Alter Ziehweg aus der Seitenleiste bindet über den geprüften Weg: über der zulässigen Menge ohne Verordnung, mit Meldung', async () => {
  for (const [id, frei] of /** @type {[string, boolean][]} */ ([['s2', false], ['s3', true]])) {
    const rx = { ...BASIS, patient_id: 'p1', anzahl_einheiten: 14, heilmittel_items: [zeile('54102', 2, 1), zeile('54103', 12, 9)] };
    const sitzungen = [{ id: 's1', session_number: 1, heilmittel_index: 0, status: 'planned', booking_id: 'b1' }, { id: 's2', session_number: 2, heilmittel_index: 0, status: 'planned', booking_id: null }, { id: 's3', session_number: 3, heilmittel_index: 1, status: 'planned', booking_id: null }]
      .map((e) => ({ ...e, prescription_id: 'rx1', prescriptions: rx }));
    const db = sb({ prescriptions: [rx], prescription_sessions: sitzungen, leads: [{ id: 'p1', first_name: 'Erika' }] });
    const from = (/** @type {string} */ name) => { const q = db.from(name); q.single = q.maybeSingle; if (name === 'bookings') q.insert = () => ({ select: () => ({ single: async () => ({ data: { id: 'neu' }, error: null }) }) }); return q; };
    /** @type {any[]} */
    const toasts = [];
    await ausQuelle('../dashboard.js', 'async function handleSessionDrop(', { supabase: { ...db, from }, bindeSitzungenAnTermin, showToast: (/** @type {string} */ t, /** @type {string} */ art) => toasts.push([art, t]), findMatchingServiceId: async () => 'd1',
      ownerServices: [], ergoDauer: async () => null, heilmittelDerVerordnung: () => ({}), getOwnerId: () => 'o1', HAUSBESUCH_BUFFER_MIN: 0, refreshBookingViews: async () => {} })(id, '2026-12-10T09:00:00Z', 'e1');
    assert.equal(sitzungen.find((e) => e.id === id)?.booking_id, frei ? 'neu' : null, id);
    if (!frei) { assert.equal(toasts[0][0], 'warning'); assert.match(toasts[0][1], /^Termin erstellt, aber ohne Verordnung: /); }
  }
});
