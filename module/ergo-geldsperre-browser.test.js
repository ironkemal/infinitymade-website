// E18b: Zwei Browserwege buchten bzw. exportierten eine gesperrte Ergo-Verordnung am Server vorbei.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { frageZahlungsstatus } from './rechnung-zahlung.js';
import { downloadDmrzForInvoice } from './rechnung-dmrz.js';

const SPERRE = { status: 422, body: { code: 'ERGO_BLANKO_NICHT_ABRECHENBAR', error: 'Blankoverordnungen der Ergotherapie können noch nicht abgerechnet werden.' } };
const FREI = { status: 200, body: { forderung: 0, soll: 15.93 } };
/** @type {any} */ let antwort;
/** @type {string[]} */ let anfragen;
const echt = { fetch: globalThis.fetch, document: globalThis.document, create: URL.createObjectURL, revoke: URL.revokeObjectURL };
beforeEach(() => {
  anfragen = [];
  globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ url) => {
    anfragen.push(String(url));
    if (antwort === null) throw new Error('offline');
    return { ok: antwort.status === 200, status: antwort.status, json: async () => antwort.body };
  });
  globalThis.document = /** @type {any} */ ({ createElement: () => ({ click() {}, remove() {} }), body: { appendChild() {} } });
  URL.createObjectURL = () => 'blob:x'; URL.revokeObjectURL = () => {};
});
afterEach(() => { globalThis.fetch = echt.fetch; globalThis.document = echt.document; URL.createObjectURL = echt.create; URL.revokeObjectURL = echt.revoke; });

/** @param {any} rx */
function sb(rx) {
  /** @type {any[]} */ const updates = [];
  const rechnung = { id: 'i', status: 'sent', snapshot_patient_name: 'x', prescription_id: 'rx', patient_id: 'p', invoice_number: 'R-1', line_items: [] };
  const supabase = { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) }, from: (/** @type {string} */ tab) => {
    /** @type {any} */ const q = { select: () => q, eq: () => q, update: (/** @type {any} */ w) => { updates.push([tab, Object.keys(w)]); return q; },
      maybeSingle: async () => ({ data: tab === 'prescriptions' ? { id: 'rx', ...rx } : tab === 'invoices' ? rechnung : null, error: null }),
      then: (/** @type {any} */ ok) => ok({ data: [], error: null }) };
    return q;
  } };
  return { supabase, updates };
}
const bezahlt = async (/** @type {any} */ rx) => {
  const { supabase, updates } = sb({ zuzahlung_kassiert_am: '2026-12-01', zuzahlung_zahlart: 'bar', ...rx }); /** @type {string[]} */ const texte = [];
  await frageZahlungsstatus('i', { supabase, prescriptionId: 'rx', apiBasis: '/api', toast: (/** @type {string} */ m) => texte.push(m) });
  return { updates: updates.map((u) => u[0]), text: texte.join(' ') };
};
const dmrz = async (/** @type {any} */ rx) => {
  const { supabase, updates } = sb(rx); /** @type {string[]} */ const texte = [];
  await downloadDmrzForInvoice({ supabase, apiBase: '/api', invoiceId: () => 'i', getOwnerId: () => 'o', profile: () => ({}), showToast: (/** @type {string} */ m) => texte.push(m), showConfirmModal: async () => true });
  return { updates: updates.map((u) => u[0]), text: texte.join(' ') };
};

for (const [name, weg, ziel] of /** @type {[string, any, string][]} */ ([['„Schon kassiert“ → bezahlt', bezahlt, 'invoices'], ['DMRZ-Export', dmrz, 'prescriptions']])) {
  test(`${name}: gesperrte Ergo-Verordnung hält mit dem Satz des Servers an, nichts wird geschrieben`, async () => {
    antwort = SPERRE;
    assert.deepEqual(await weg({ therapie_bereich: 'ergo', rezeptart: 'kassen' }), { updates: [], text: SPERRE.body.error });
    assert.deepEqual(anfragen, ['/api/billing/zuzahlung/soll/rx']);
  });
  test(`${name}: freie Ergo-Verordnung läuft wie bisher, ohne Netz hält Ergo an`, async () => {
    antwort = FREI;
    assert.deepEqual((await weg({ therapie_bereich: 'ergo', rezeptart: 'kassen' })).updates, [ziel]);
    antwort = null;
    const ohneNetz = await weg({ therapie_bereich: 'ergo', rezeptart: 'kassen' });
    assert.deepEqual(ohneNetz.updates, []);
    assert.match(ohneNetz.text, /konnte nicht geprüft werden/);
  });
  test(`${name}: andere Bereiche, Privat und BG fragen nichts an und laufen wie bisher`, async () => {
    antwort = SPERRE;
    for (const rx of [{ therapie_bereich: 'physio', rezeptart: 'kassen' }, { therapie_bereich: 'podo', rezeptart: 'kassen' }, { therapie_bereich: 'ergo', rezeptart: 'privat' }, { therapie_bereich: 'ergo', rezeptart: 'bg' }]) {
      assert.deepEqual((await weg(rx)).updates, [ziel], JSON.stringify(rx));
    }
    assert.deepEqual(anfragen, []);
  });
}
