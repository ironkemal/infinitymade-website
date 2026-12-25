import { test } from 'node:test';
import assert from 'node:assert/strict';

import { paymentMethodFuerZahlart } from './rechnung-zahlung.js';

// Regressionstest (Ops-Meldung, 10.09.2026): 'paypal' wurde in prescriptions/
// belegliste ergänzt, aber ZAHLART_ZU_PAYMENT_METHOD hier vergessen — eine
// per PayPal bezahlte Rechnung verlor ihren payment_method lautlos (undefined
// -> || null in markiereRechnungBezahlt()). invoices.payment_method hat
// keinen eigenen 'paypal'-Wert (CHECK-Constraint), fällt deshalb auf
// 'sonstiges' zurück statt auf null.

test('bekannte Zahlarten werden 1:1 oder auf das passende Pendant abgebildet', () => {
  assert.equal(paymentMethodFuerZahlart('bar'), 'bar');
  assert.equal(paymentMethodFuerZahlart('ec'), 'karte');
  assert.equal(paymentMethodFuerZahlart('ueberweisung'), 'ueberweisung');
  assert.equal(paymentMethodFuerZahlart('sonstiges'), 'sonstiges');
});

test('paypal faellt auf sonstiges, nicht auf null', () => {
  assert.equal(paymentMethodFuerZahlart('paypal'), 'sonstiges');
});

test('unbekannte/fehlende Zahlart -> null, nicht undefined', () => {
  assert.equal(paymentMethodFuerZahlart('bitcoin'), null);
  assert.equal(paymentMethodFuerZahlart(undefined), null);
  assert.equal(paymentMethodFuerZahlart(null), null);
});

test('markiereRechnungBezahlt: meldet UPDATE-Fehler statt ihn zu verschlucken (onprem §7AI iii)', async () => {
  const { markiereRechnungBezahlt } = await import('./rechnung-zahlung.js');
  const sb = (antwort) => ({ from: () => ({ update: () => ({ eq: async () => antwort }) }) });
  assert.deepEqual(await markiereRechnungBezahlt(sb({ error: null }), 'inv-1', 'bar'), { ok: true, meldung: null });
  // KHS §6 2 (vi): der Datenbanktext (Trigger 0080) kommt beim Aufrufer an
  assert.deepEqual(await markiereRechnungBezahlt(sb({ error: { message: 'Rechnung RE-1 kann nicht ausgestellt werden' } }), 'inv-1', 'bar'), { ok: false, meldung: 'Rechnung RE-1 kann nicht ausgestellt werden' });
  const wirft = { from: () => ({ update: () => ({ eq: async () => { throw new Error('netz'); } }) }) };
  assert.deepEqual(await markiereRechnungBezahlt(wirft, 'inv-1', 'bar'), { ok: false, meldung: 'netz' });
});

// KHS §6 2 (vi): Fake-Supabase für frageZahlungsstatus — invoices (Snapshot-Prüfung + Update) und prescriptions.
function zahlungsSb({ rechnung, rx = null, updateFehler = null }) {
  const updates = [];
  const sb = {
    from: (tab) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: tab === 'invoices' ? rechnung : rx, error: null }) }) }),
      update: (werte) => {
        let recorded = false;
        const q = {
          eq: () => q,
          then: (res, rej) => {
            if (!recorded) { recorded = true; updates.push({ tab, werte }); }
            return Promise.resolve({ error: tab === 'invoices' ? updateFehler : null }).then(res, rej);
          },
        };
        return q;
      },
    }),
  };
  return { sb, updates };
}

test('frageZahlungsstatus: Entwurf ohne Snapshot → kein Kassieren, Hinweis (vi)', async () => {
  const { frageZahlungsstatus } = await import('./rechnung-zahlung.js');
  const { sb, updates } = zahlungsSb({ rechnung: { status: 'draft', aussteller_snapshot: { v: 1 }, empfaenger_snapshot: null }, rx: { id: 'rx', zuzahlung_eur: 10 } });
  let kassiert = false; const toasts = [];
  await frageZahlungsstatus('inv-1', { supabase: sb, prescriptionId: 'rx', kassiere: async () => { kassiert = true; return true; }, toast: (m, t) => toasts.push({ m, t }) });
  assert.equal(kassiert, false);
  assert.equal(updates.length, 0);
  assert.equal(toasts[0].t, 'error');
  assert.match(toasts[0].m, /erneut speichern/);
});

test('frageZahlungsstatus: Altbeleg (sent) ohne Snapshot bleibt zahlbar; DB-Meldung wird angezeigt (vi)', async () => {
  const { frageZahlungsstatus } = await import('./rechnung-zahlung.js');
  const { sb } = zahlungsSb({ rechnung: { status: 'sent', aussteller_snapshot: null, empfaenger_snapshot: null }, rx: { id: 'rx', zuzahlung_kassiert_am: '2026-10-10', zuzahlung_zahlart: 'bar' }, updateFehler: { message: 'Trigger sagt nein' } });
  const toasts = [];
  await frageZahlungsstatus('inv-1', { supabase: sb, prescriptionId: 'rx', toast: (m, t) => toasts.push({ m, t }) });
  assert.deepEqual(toasts, [{ m: 'Trigger sagt nein', t: 'error' }]);
});

test('markiereZuBelegBezahlt: ohne supabase oder rxId -> true (no-op)', async () => {
  const { markiereZuBelegBezahlt } = await import('./rechnung-zahlung.js');
  assert.equal(await markiereZuBelegBezahlt(null, 'rx-1', 'bar'), true);
  assert.equal(await markiereZuBelegBezahlt({}, '', 'bar'), true);
});

test('markiereZuBelegBezahlt: kein ZU-Beleg vorhanden -> true', async () => {
  const { markiereZuBelegBezahlt } = await import('./rechnung-zahlung.js');
  const fakeSb = {
    from(table) {
      assert.equal(table, 'invoices');
      return {
        select() { return this; },
        eq() { return this; },
        is() { return this; },
        neq() { return this; },
        async maybeSingle() {
          return { data: null, error: null };
        },
      };
    },
  };
  assert.equal(await markiereZuBelegBezahlt(fakeSb, 'rx-none', 'bar'), true);
});

test('markiereZuBelegBezahlt: bereits bezahlt -> true ohne Update', async () => {
  const { markiereZuBelegBezahlt } = await import('./rechnung-zahlung.js');
  let updateCalled = false;
  const fakeSb = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        is() { return this; },
        neq() { return this; },
        async maybeSingle() {
          return { data: { id: 'zu-1', status: 'paid', payment_status: 'paid' }, error: null };
        },
        update() {
          updateCalled = true;
          return { eq: async () => ({ error: null }) };
        },
      };
    },
  };
  assert.equal(await markiereZuBelegBezahlt(fakeSb, 'rx-paid', 'bar'), true);
  assert.equal(updateCalled, false);
});

test('markiereZuBelegBezahlt: offener ZU-Beleg -> setzt paid und mapped Zahlart', async () => {
  const { markiereZuBelegBezahlt } = await import('./rechnung-zahlung.js');
  let updatePayload = null;
  let updatedId = null;
  const fakeSb = {
    from() {
      return {
        select() { return this; },
        eq(col, val) {
          if (col === 'id') updatedId = val;
          return this;
        },
        is() { return this; },
        neq() { return this; },
        async maybeSingle() {
          return { data: { id: 'zu-42', status: 'sent', payment_status: 'pending' }, error: null };
        },
        update(payload) {
          updatePayload = payload;
          return this;
        },
      };
    },
  };
  const res = await markiereZuBelegBezahlt(fakeSb, 'rx-42', 'ec');
  assert.equal(res, true);
  assert.equal(updatedId, 'zu-42');
  assert.equal(updatePayload.status, 'paid');
  assert.equal(updatePayload.payment_status, 'paid');
  assert.equal(updatePayload.payment_method, 'karte');
  assert.ok(typeof updatePayload.paid_at === 'string');
});

test('markiereZuBelegBezahlt: DB-Fehler meldet false', async () => {
  const { markiereZuBelegBezahlt } = await import('./rechnung-zahlung.js');
  const fakeSbSelectErr = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        is() { return this; },
        neq() { return this; },
        async maybeSingle() {
          return { data: null, error: { message: 'DB down' } };
        },
      };
    },
  };
  assert.equal(await markiereZuBelegBezahlt(fakeSbSelectErr, 'rx-err', 'bar'), false);

  const fakeSbUpdateErr = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        is() { return this; },
        neq() { return this; },
        async maybeSingle() {
          return { data: { id: 'zu-1', status: 'sent', payment_status: 'pending' }, error: null };
        },
        update() {
          return { eq: async () => ({ error: { message: 'update failed' } }) };
        },
      };
    },
  };
  assert.equal(await markiereZuBelegBezahlt(fakeSbUpdateErr, 'rx-err2', 'bar'), false);
});

test('Parität: ZAHLART_ZU_PAYMENT_METHOD in api-backend/billing/zuzahlung/zu-beleg.js ist ein Spiegel (10.10.2026)', async () => {
  const front = await import('./rechnung-zahlung.js');
  const back = await import('../api-backend/billing/zuzahlung/zu-beleg.js');
  assert.deepEqual(back.ZAHLART_ZU_PAYMENT_METHOD, front.ZAHLART_ZU_PAYMENT_METHOD);
});

test('frageZahlungsstatus: Verordnung ohne Zuzahlungsfall → Signal für den Ledger-Dialog (canli-test 10.10.2026 P2)', async () => {
  const { frageZahlungsstatus } = await import('./rechnung-zahlung.js');
  const { sb, updates } = zahlungsSb({ rechnung: { status: 'draft', aussteller_snapshot: { v: 1 }, empfaenger_snapshot: { v: 1 } } });
  assert.equal(await frageZahlungsstatus('inv-1', { supabase: sb, prescriptionId: null }), 'ohne_zuzahlungsfall');
  assert.equal(updates.length, 0);
});

test('F-01 / K-2 (#419): schliesseRechnungAb prüft Snapshots vorab und schliesst über die Backend-Route ab (0180, kein Client-UPDATE)', async () => {
  const { schliesseRechnungAb } = await import('./rechnung-zahlung.js');
  const opts = { apiBasis: 'https://api.invalid/api/', token: async () => 'tok-a' };
  const origFetch = globalThis.fetch;
  /** @type {Array<{ url: string, method?: string, auth: string | null }>} */
  const reqs = [];
  globalThis.fetch = async (url, init = {}) => {
    reqs.push({ url: String(url), method: init.method, auth: new Headers(init.headers).get('authorization') });
    return new Response(JSON.stringify({ id: 'inv-1', invoice_number: 'INV-2026-0042', issued_at: '2026-12-13' }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const ohneSnap = zahlungsSb({ rechnung: { status: 'draft', aussteller_snapshot: null, empfaenger_snapshot: null } });
    const rSperre = await schliesseRechnungAb(ohneSnap.sb, 'inv-1', opts);
    assert.equal(rSperre.ok, false);
    assert.match(rSperre.meldung || '', /eingefroren/);
    assert.equal(reqs.length, 0, 'ohne Snapshot kein Serveraufruf');

    const mitSnap = zahlungsSb({ rechnung: { status: 'draft', aussteller_snapshot: { v: 1 }, empfaenger_snapshot: { v: 1 } } });
    const rOk = await schliesseRechnungAb(mitSnap.sb, 'inv-1', opts);
    assert.equal(rOk.ok, true);
    assert.equal(rOk.daten.invoice_number, 'INV-2026-0042');
    assert.equal(mitSnap.updates.length, 0, 'Abschluss nie mehr per Client-UPDATE (Nummer + Datum vergibt die DB)');
    assert.equal(reqs.length, 1);
    assert.equal(reqs[0].url, 'https://api.invalid/api/billing/rechnungen/inv-1/abschliessen');
    assert.equal(reqs[0].method, 'POST');
    assert.equal(reqs[0].auth, 'Bearer tok-a');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('F-01 (#419): schliesseRechnungAb meldet Serverfehler mit dessen Text', async () => {
  const { schliesseRechnungAb } = await import('./rechnung-zahlung.js');
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Nur Entwürfe können abgeschlossen werden.' }), { status: 409, headers: { 'content-type': 'application/json' } });
  try {
    const sb = zahlungsSb({ rechnung: { status: 'draft', aussteller_snapshot: { v: 1 }, empfaenger_snapshot: { v: 1 } } });
    const r = await schliesseRechnungAb(sb.sb, 'inv-1', { apiBasis: 'https://api.invalid/api', token: async () => 'tok' });
    assert.equal(r.ok, false);
    assert.equal(r.meldung, 'Nur Entwürfe können abgeschlossen werden.');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('K-1 & K-3 (#419): storniereRechnung und storniereRechnungszahlung rufen die Backend-Storno-Routen auf', async () => {
  const { storniereRechnung, storniereRechnungszahlung } = await import('./rechnung-zahlung.js');
  const origFetch = globalThis.fetch;
  /** @type {Array<{ url: string, method?: string, auth: string | null, body: any }>} */
  const reqs = [];
  globalThis.fetch = async (url, init = {}) => {
    const h = new Headers(init.headers);
    reqs.push({ url: String(url), method: init.method, auth: h.get('authorization'), body: init.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify({ gegenbeleg_nummer: 'INV-2026-0099', storno_id: 's-1' }), { status: 201, headers: { 'content-type': 'application/json' } });
  };
  try {
    const r1 = await storniereRechnung(null, 'inv-1', { grund: 'Tippfehler', apiBasis: 'https://api.invalid/api', token: async () => 'tok-1' });
    assert.equal(r1.ok, true);
    assert.equal(r1.daten.gegenbeleg_nummer, 'INV-2026-0099');
    assert.equal(reqs[0].url, 'https://api.invalid/api/billing/rechnungen/inv-1/storno');
    assert.equal(reqs[0].auth, 'Bearer tok-1');
    assert.deepEqual(reqs[0].body, { grund: 'Tippfehler' });

    const r2 = await storniereRechnungszahlung(null, 'inv-1', 'z-1', { grund: 'Doppelt', apiBasis: 'https://api.invalid/api', token: async () => 'tok-2' });
    assert.equal(r2.ok, true);
    assert.equal(reqs[1].url, 'https://api.invalid/api/billing/rechnungen/inv-1/zahlungen/z-1/storno');
    assert.equal(reqs[1].auth, 'Bearer tok-2');
    assert.deepEqual(reqs[1].body, { grund: 'Doppelt' });
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Schritt 8 (0183): erstatteRechnungszahlung prüft Eingaben und ruft POST .../erstatten auf', async () => {
  const { erstatteRechnungszahlung, istAltentwurfOhneSitzungen } = await import('./rechnung-zahlung.js');
  const origFetch = globalThis.fetch;
  /** @type {Array<{ url: string, auth: string | null, body: any }>} */
  const reqs = [];
  globalThis.fetch = async (url, init = {}) => {
    const h = new Headers(init.headers);
    reqs.push({ url: String(url), auth: h.get('authorization'), body: init.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify({ erstattung_id: 'e-1', beleg_nr: 17 }), { status: 201, headers: { 'content-type': 'application/json' } });
  };
  try {
    assert.equal((await erstatteRechnungszahlung(null, 'inv-1', 'z-1', { betrag_eur: 0, gegenkonto_code: '1200', grund: 'Kulanz', apiBasis: 'https://api.invalid/api', token: async () => 't' })).ok, false);
    assert.equal((await erstatteRechnungszahlung(null, 'inv-1', 'z-1', { betrag_eur: 25, gegenkonto_code: '1200', grund: '  ', apiBasis: 'https://api.invalid/api', token: async () => 't' })).ok, false);
    assert.equal(reqs.length, 0);

    const ok = await erstatteRechnungszahlung(null, 'inv-1', 'z-1', {
      betrag_eur: 25, erstattungsdatum: '2026-12-14', gegenkonto_code: '1200', grund: '  Kulanz  ',
      apiBasis: 'https://api.invalid/api', token: async () => 'tok-e',
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.daten.beleg_nr, 17);
    assert.equal(reqs[0].url, 'https://api.invalid/api/billing/rechnungen/inv-1/zahlungen/z-1/erstatten');
    assert.equal(reqs[0].auth, 'Bearer tok-e');
    assert.deepEqual(reqs[0].body, { betrag_eur: 25, erstattungsdatum: '2026-12-14', gegenkonto_code: '1200', grund: 'Kulanz' });

    assert.equal(istAltentwurfOhneSitzungen({ status: 'draft', prescription_id: 'rx-1', line_items: [{ title: 'KG', quantity: 1 }] }), true);
    assert.equal(istAltentwurfOhneSitzungen({ status: 'draft', prescription_id: 'rx-1', line_items: [{ title: 'KG', quantity: 1, sitzung_ids: ['s-1'] }] }), false);
    assert.equal(istAltentwurfOhneSitzungen({ status: 'draft', line_items: [{ title: 'Selbstzahler', quantity: 1 }] }), false);
    assert.equal(istAltentwurfOhneSitzungen({ status: 'sent', prescription_id: 'rx-1', line_items: [{ title: 'KG', quantity: 1 }] }), false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('frageZahlungsstatus: Verordnung nicht ladbar → nichts als bezahlt markieren (25.12.2026)', async () => {
  const { frageZahlungsstatus } = await import('./rechnung-zahlung.js');
  const updates = []; const meldungen = [];
  const supabase = { from: (tab) => { const q = { select: () => q, eq: () => q, update: (w) => { updates.push([tab, w]); return q; },
    maybeSingle: async () => (tab === 'prescriptions' ? { data: null, error: { message: 'offline' } } : { data: { id: 'i', status: 'sent', snapshot_patient_name: 'x' }, error: null }),
    then: (ok) => ok({ data: [], error: null }) }; return q; } };
  const r = await frageZahlungsstatus('i', { supabase, prescriptionId: 'rx', toast: (m, art) => meldungen.push([m, art]) });
  assert.equal(updates.length, 0);
  assert.equal(r, undefined);
  assert.match(meldungen[0]?.[0] || '', /Verordnung konnte nicht geladen werden/);
});
