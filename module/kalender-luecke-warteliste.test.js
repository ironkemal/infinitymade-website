// #395: freie Lücke im Kalender → passende Wartende in der Terminmaske. Kein jsdom: kleine Element-Attrappe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lueckeAusMaske, lueckenHinweisText, holeLueckenWartende, slotFuerEintrag, terminFehlerText, mountLueckeWarteliste,
} from './kalender-luecke-warteliste.js';

const EMP = '0aaaaaaa-0000-4000-8000-000000000001';
const BIZ = '0bbbbbbb-0000-4000-8000-000000000001';

test('lueckeAusMaske: nur neuer Termin mit Startzeit und eindeutiger Person, Berliner Zeit', () => {
  assert.deepEqual(lueckeAusMaske({ id: '', start: '2027-02-09T09:00', empId: EMP, businessId: BIZ }),
    { start_time: '2027-02-09T08:00:00.000Z', user_id: EMP, business_id: BIZ });
  // Sommerzeit: 09:00 Berlin = 07:00Z
  assert.equal(lueckeAusMaske({ start: '2027-07-06T09:00', empId: EMP })?.start_time, '2027-07-06T07:00:00.000Z');
  assert.equal(lueckeAusMaske({ start: '2027-02-09T09:00', empId: EMP, businessId: 'kein-uuid' })?.business_id, null);
  assert.equal(lueckeAusMaske({ id: 'bestehend', start: '2027-02-09T09:00', empId: EMP }), null);
  assert.equal(lueckeAusMaske({ start: '2027-02-09T09:00', empId: '' }), null);       // Wochenansicht ohne eindeutige Person
  assert.equal(lueckeAusMaske({ start: '', empId: EMP }), null);
});

test('Hinweistext Einzahl/Mehrzahl', () => {
  assert.equal(lueckenHinweisText(1), '1 Person auf der Warteliste passt in diese Lücke.');
  assert.equal(lueckenHinweisText(3), '3 Personen auf der Warteliste passen in diese Lücke.');
});

test('holeLueckenWartende: schickt nur die Lücke, wirft bei HTTP-Fehler', async () => {
  /** @type {any[]} */
  const aufrufe = [];
  const fetchFn = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ opt) => {
    aufrufe.push({ url, opt });
    return new Response(JSON.stringify({ candidates: [{ id: 'w1' }], total: 1 }), { status: 200 });
  });
  const luecke = { start_time: '2027-02-09T08:00:00.000Z', user_id: EMP, business_id: null };
  assert.deepEqual(await holeLueckenWartende({ apiBase: '/api', token: 't', luecke, fetchFn }), { candidates: [{ id: 'w1' }], total: 1 });
  assert.equal(aufrufe[0].url, '/api/warteliste/match');
  assert.deepEqual(JSON.parse(aufrufe[0].opt.body), { luecke });
  assert.equal(aufrufe[0].opt.headers.Authorization, 'Bearer t');
  const kaputt = /** @type {any} */ (async () => new Response('{}', { status: 503 }));
  await assert.rejects(holeLueckenWartende({ apiBase: '/api', token: 't', luecke, fetchFn: kaputt }), /HTTP 503/);
});

test('slotFuerEintrag: ab Lückenstart für die benötigte Dauer, Leistung aus dem Wunsch', () => {
  const luecke = { start_time: '2027-02-09T08:00:00.000Z', user_id: EMP, business_id: BIZ };
  assert.deepEqual(slotFuerEintrag(luecke, { benoetigt_min: 45, service_id: 's1' }), {
    user_id: EMP, business_id: BIZ, service_id: 's1', start_time: '2027-02-09T08:00:00.000Z', end_time: '2027-02-09T08:45:00.000Z',
  });
  assert.equal(slotFuerEintrag(luecke, {}).end_time, '2027-02-09T08:30:00.000Z');
});

test('terminFehlerText: Überschneidung verständlich, sonst Originaltext', () => {
  assert.match(terminFehlerText({ code: '23P01' }), /inzwischen belegt/);
  assert.match(terminFehlerText({ message: 'conflicting key value violates exclusion constraint "no_overlapping_bookings"' }), /inzwischen belegt/);
  assert.equal(terminFehlerText({ message: 'x' }), 'x');
  assert.equal(terminFehlerText(null), 'Termin konnte nicht angelegt werden.');
});

// ── Maske: Attrappe ──────────────────────────────────────────────────────────────────────────────────────────────
function element(/** @type {Record<string, any>} */ felder = {}) {
  /** @type {Record<string, Function[]>} */
  const hoerer = {};
  return {
    hidden: false, value: '', textContent: '', innerHTML: '', onclick: null, ...felder,
    addEventListener(/** @type {string} */ typ, /** @type {Function} */ fn) { (hoerer[typ] ||= []).push(fn); },
    feuern(/** @type {string} */ typ) { for (const fn of hoerer[typ] || []) fn({ type: typ }); },
  };
}
const warte = (/** @type {number} */ ms) => new Promise(r => setTimeout(r, ms));

function aufbauen() {
  /** @type {Record<string, any>} */
  const el = {
    bookingModal: element({ hidden: false }), bkLueckeHinweis: element({ hidden: true }), bkLueckeText: element(),
    bkLueckeBtn: element(), 'bk-id': element(), bkStart: element({ value: '2027-02-09T09:00' }), bkEmployee: element({ value: EMP }),
    wlMatchModal: element({ hidden: true }), wlMatchList: element(), wlMatchSlot: element({ hidden: true }),
  };
  /** @type {Function[]} */
  const beobachter = [];
  (/** @type {any} */ (globalThis)).document = { getElementById: (/** @type {string} */ id) => el[id] || null };
  (/** @type {any} */ (globalThis)).MutationObserver = class { constructor(/** @type {Function} */ fn) { beobachter.push(fn); } observe() {} };
  /** @type {any[]} */
  const anfragen = [];
  /** @type {any} */
  let antwort = { candidates: [{ id: 'w1', benoetigt_min: 30, leads: { first_name: 'Synthetisch' } }], total: 1 };
  const altFetch = globalThis.fetch;
  globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ opt) => {
    anfragen.push(JSON.parse(opt.body));
    return new Response(JSON.stringify(antwort), { status: 200 });
  });
  /** @type {any[]} */
  const kiAufrufe = [];
  mountLueckeWarteliste({
    supabase: {}, apiBase: '/api', getToken: async () => 'tok', getOwnerId: () => 'owner', getBusinessId: () => BIZ,
    // Hält fest, ob die Karten beim Einhängen des KI-Knopfs schon im Dialog stehen.
    nachrueckerKi: (candidates, slot) => { kiAufrufe.push({ ids: candidates.map(c => c.id), slot, karten: el.wlMatchList.innerHTML.includes('wl-candidate-card') }); },
  });
  return {
    el, anfragen, kiAufrufe, setzeAntwort: (/** @type {any} */ a) => { antwort = a; },
    schliessen: () => { el.bookingModal.hidden = true; beobachter.forEach(fn => fn()); },
    aufraeumen: () => { globalThis.fetch = altFetch; delete (/** @type {any} */ (globalThis)).document; delete (/** @type {any} */ (globalThis)).MutationObserver; },
  };
}

test('Maske: Kalenderklick (change an Person) zeigt Treffer, Anzeigen öffnet den Dialog mit der Lücke', async () => {
  const t = aufbauen();
  try {
    t.el.bkEmployee.feuern('change');
    await warte(320);
    assert.deepEqual(t.anfragen, [{ luecke: { start_time: '2027-02-09T08:00:00.000Z', user_id: EMP, business_id: BIZ } }]);
    assert.equal(t.el.bkLueckeHinweis.hidden, false);
    assert.equal(t.el.bkLueckeText.textContent, '1 Person auf der Warteliste passt in diese Lücke.');
    t.el.bkLueckeBtn.feuern('click');
    assert.equal(t.el.wlMatchModal.hidden, false);
    assert.match(t.el.wlMatchList.innerHTML, /Synthetisch/);
    assert.match(t.el.wlMatchList.innerHTML, /Diesen Termin geben/);
    assert.equal(t.el.wlMatchSlot.textContent, 'Freie Lücke: Dienstag, 09.02., 09:00 Uhr');
    assert.deepEqual(t.kiAufrufe, [{ ids: ['w1'], slot: { start_time: '2027-02-09T08:00:00.000Z' }, karten: true }],
      'KI-Knopf wird nach dem Aufbau der Karten mit der Lücke eingehängt');
    // Maske schließen räumt den Hinweis weg.
    t.schliessen();
    assert.equal(t.el.bkLueckeHinweis.hidden, true);
  } finally { t.aufraeumen(); }
});

test('Maske: niemand passt, bestehender Termin oder geänderte Eingabe → kein Hinweis', async () => {
  const t = aufbauen();
  try {
    t.setzeAntwort({ candidates: [], total: 0 });
    t.el.bkStart.feuern('change');
    await warte(320);
    assert.equal(t.el.bkLueckeHinweis.hidden, true);

    t.setzeAntwort({ candidates: [{ id: 'w1' }], total: 1 });
    t.el['bk-id'].value = 'bestehender-termin';
    t.el.bkEmployee.feuern('change');
    await warte(320);
    assert.equal(t.anfragen.length, 1, 'bestehender Termin fragt nicht');
    assert.equal(t.el.bkLueckeHinweis.hidden, true);

    // Person wechselt nach dem Auslösen, ohne neues Ereignis (Antwort wäre für die alte Person) → verworfen.
    t.el['bk-id'].value = '';
    t.el.bkEmployee.feuern('change');
    t.el.bkEmployee.value = '0aaaaaaa-0000-4000-8000-000000000002';
    await warte(320);
    assert.equal(t.el.bkLueckeHinweis.hidden, true);
  } finally { t.aufraeumen(); }
});
