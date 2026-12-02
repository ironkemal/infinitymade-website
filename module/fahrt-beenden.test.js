import test from 'node:test';
import assert from 'node:assert/strict';
import { zeigeFahrtBeenden, fahrtBeendenHinweisHtml, fahrtEndOeffnen, fahrtEndAktuell, fahrtEndAbschluss, leadIdFuerFahrt } from './fahrt-beenden.js';

test('Knopf nur mit Buchung und offener Fahrt', () => {
  assert.equal(zeigeFahrtBeenden({ bookingId: 'b1', fahrt_status: 'fahrt_return_pending' }), true);
  assert.equal(zeigeFahrtBeenden({ bookingId: 'b1', fahrt_status: 'fahrt_completed' }), false);
  assert.equal(zeigeFahrtBeenden({ bookingId: 'b1', fahrt_status: 'fahrt_arrived' }), false);
  assert.equal(zeigeFahrtBeenden({ bookingId: null, fahrt_status: 'fahrt_return_pending' }), false);
  assert.equal(zeigeFahrtBeenden(), false);
});

test('Hinweis enthält Knopf, keinen Backtick-Ärger, keine feste Farbe', () => {
  const h = fahrtBeendenHinweisHtml();
  assert.match(h, /id="podFahrtBeendenBtn"/);
  assert.match(h, /Fahrt beenden/);
  assert.doesNotMatch(h, /#fff|#f3f4f6|onclick/i);
});

test('ohne Kontext: Cache, Abschluss springt ins Fahrtenbuch (altes Verhalten)', () => {
  const cache = { id: 'c' };
  assert.equal(fahrtEndOeffnen(undefined, cache), cache);
  assert.equal(fahrtEndOeffnen({ type: 'click' }, cache), cache);
  assert.equal(fahrtEndAktuell(cache), cache);
  const calls = [];
  fahrtEndAbschluss({ closeBkActionPanel: () => calls.push('close'), showToast: () => calls.push('toast'), switchPanel: (p) => calls.push('panel:' + p) });
  assert.deepEqual(calls, ['close', 'toast', 'panel:fahrtenbuch']);
});

test('mit Kontext: eigene Buchung, bleibt in der Tagesbehandlung, onFertig einmal', () => {
  const cache = { id: 'c' }, booking = { id: 'b' };
  let fertig = 0;
  assert.equal(fahrtEndOeffnen({ booking, onFertig: () => fertig++ }, cache), booking);
  assert.equal(fahrtEndAktuell(cache), booking);
  const calls = [];
  fahrtEndAbschluss({ closeBkActionPanel: () => calls.push('close'), showToast: () => calls.push('toast'), switchPanel: () => calls.push('panel') });
  assert.deepEqual(calls, ['toast']);
  assert.equal(fertig, 1);
  assert.equal(fahrtEndAktuell(cache), cache); // Kontext verbraucht
});

test('erneutes Öffnen ohne Kontext löscht einen alten Kontext', () => {
  fahrtEndOeffnen({ booking: { id: 'x' } }, null);
  const cache = { id: 'c' };
  assert.equal(fahrtEndOeffnen(undefined, cache), cache);
  assert.equal(fahrtEndAktuell(cache), cache);
});

test('leadIdFuerFahrt: booking.lead_id zuerst, ohne Abfrage', async () => {
  const sb = { from() { throw new Error('darf nicht abfragen'); } };
  assert.equal(await leadIdFuerFahrt(sb, { lead_id: 'L1', customer_phone: '123' }), 'L1');
});

test('leadIdFuerFahrt: Telefon-Rückfall ohne Telefonnummer in der URL (P5), ohne Treffer/Nummer/Fehler null', async () => {
  const mk = (rows, boom) => ({
    from() {
      const q = {
        select: () => q,
        eq: (col) => {
          assert.notEqual(col, 'phone', 'P5: Telefonnummer darf nicht als GET-Filter gesendet werden');
          return q;
        },
        then: (res, rej) => (boom ? Promise.reject(new Error('x')).then(res, rej) : Promise.resolve({ data: rows, error: null }).then(res, rej)),
      };
      return q;
    },
  });
  assert.equal(await leadIdFuerFahrt(mk([{ id: 'L2', phone: '0123 / 456' }]), { owner_id: 'o', customer_phone: '0123-456' }), 'L2');
  assert.equal(await leadIdFuerFahrt(mk([]), { owner_id: 'o', customer_phone: '0123-456' }), null);
  assert.equal(await leadIdFuerFahrt(mk([{ id: 'L2', phone: '0123' }]), { owner_id: 'o' }), null);
  assert.equal(await leadIdFuerFahrt(mk(null, true), { owner_id: 'o', customer_phone: '0123' }), null);
  assert.equal(await leadIdFuerFahrt(null, null), null);
});
