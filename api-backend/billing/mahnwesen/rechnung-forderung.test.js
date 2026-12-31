import { test } from 'node:test';
import assert from 'node:assert/strict';
import { istMinderjaehrig, mahnHindernis, rechnungsRest } from './rechnung-forderung.js';

const JETZT = new Date('2027-01-10T10:00:00Z');
const inv = (/** @type {any} */ x = {}) => ({ invoice_type: 'privat', status: 'sent', payment_status: 'pending', storno_von: null, faellig_am: '2027-01-09', total_patient: 100, ...x });

test('mahnbar erst am Tag nach dem Zahlungsziel (Berliner Kalender)', () => {
  assert.equal(mahnHindernis(inv(), JETZT), null);
  assert.equal(mahnHindernis(inv({ invoice_type: 'selbstzahler', payment_status: 'partial' }), JETZT), null);
  assert.match(String(mahnHindernis(inv({ faellig_am: '2027-01-10' }), JETZT)), /noch nicht überfällig/);
  assert.equal(mahnHindernis(inv({ faellig_am: '2027-01-10' }), new Date('2027-01-10T23:30:00Z')), null, 'in Berlin ist schon der 11.');
});
test('nie mahnbar: andere Belegart, Entwurf, bezahlt, Storno, Gegenbeleg, Altbeleg', () => {
  for (const x of [{ invoice_type: 'bg' }, { invoice_type: 'gkv' }, { invoice_type: 'zuzahlung' }, { invoice_type: null }, { status: 'draft' }, { status: 'paid' },
    { status: 'cancelled' }, { payment_status: 'paid' }, { storno_von: 'x' }, { faellig_am: null }]) assert.ok(mahnHindernis(inv(x), JETZT), JSON.stringify(x));
  assert.ok(mahnHindernis(null, JETZT));
});
test('Rechnung an Dritte (0211): mit Kostenübernahme nicht mahnbar, sonst mahnt sie den Patienten', () => {
  assert.match(String(mahnHindernis(inv({ empfaenger_snapshot: { art: 'dritter', kostenuebernahme_am: '2026-12-01' } }), JETZT)), /Rechnungsempfänger/);
  assert.equal(mahnHindernis(inv({ empfaenger_snapshot: { art: 'dritter', kostenuebernahme_am: null } }), JETZT), null);
});
test('Rest: Teilzahlung, Rundung, negativer Saldo', () => {
  assert.deepEqual(rechnungsRest(inv(), 4010), { gesamt: 100, gezahlt: 40.1, rest: 59.9 });
  assert.equal(rechnungsRest(inv(), 10000).rest, 0);
  assert.equal(rechnungsRest(inv(), 12000).rest, 0);
  assert.deepEqual(rechnungsRest(inv(), -500), { gesamt: 100, gezahlt: 0, rest: 100 });
});
test('minderjährig bis zum 18. Geburtstag', () => {
  assert.equal(istMinderjaehrig('2009-01-11', '2027-01-10'), true);
  assert.equal(istMinderjaehrig('2009-01-10', '2027-01-10'), false);
  assert.equal(istMinderjaehrig(null, '2027-01-10'), false);
});
