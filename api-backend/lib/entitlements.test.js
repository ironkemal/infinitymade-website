import test from 'node:test';
import assert from 'node:assert/strict';
import { entitlementsFuer, mitarbeiterLimitFuerRpc, SAAS_MITARBEITER_LIMITS } from './entitlements.js';

test('SaaS: Mitarbeitergrenze nach Plan wie bisher (starter 2, professional 8, klinik 15)', () => {
  assert.equal(entitlementsFuer({ istKutu: false, plan: 'starter' }).max_mitarbeiter, 2);
  assert.equal(entitlementsFuer({ istKutu: false, plan: 'Professional' }).max_mitarbeiter, 8);
  assert.equal(entitlementsFuer({ istKutu: false, plan: 'klinik' }).max_mitarbeiter, 15);
});

test('SaaS: enterprise unbegrenzt (null), unbekannter oder fehlender Plan faellt auf starter', () => {
  assert.equal(entitlementsFuer({ istKutu: false, plan: 'enterprise' }).max_mitarbeiter, null);
  assert.equal(entitlementsFuer({ istKutu: false, plan: 'gibtsnicht' }).max_mitarbeiter, SAAS_MITARBEITER_LIMITS.starter);
  assert.equal(entitlementsFuer({ istKutu: false }).max_mitarbeiter, 2);
});

test('SaaS: mehrere Standorte nur Enterprise mit trial/active/past_due', () => {
  assert.equal(entitlementsFuer({ istKutu: false, plan: 'enterprise', planStatus: 'active' }).mehrere_standorte, true);
  assert.equal(entitlementsFuer({ istKutu: false, plan: 'enterprise', planStatus: 'canceled' }).mehrere_standorte, false);
  assert.equal(entitlementsFuer({ istKutu: false, plan: 'professional', planStatus: 'active' }).mehrere_standorte, false);
});

test('Box ohne Lizenz: nichts gesperrt, Modus ohne_lizenz', () => {
  const e = entitlementsFuer({ istKutu: true, plan: 'professional', planStatus: 'active' });
  assert.equal(e.modus, 'ohne_lizenz');
  assert.equal(e.max_mitarbeiter, null);
  assert.equal(e.max_behandler, null);
  assert.equal(e.mehrere_standorte, true);
  assert.equal(mitarbeiterLimitFuerRpc(e), null);
});

test('Box mit Lizenz: Paket, max_behandler, Standorte (Vorgabe 1), Modus aus stand', () => {
  const l = { paket: 'praxis', max_behandler: 5, stand: 'aktiv' };
  const e = entitlementsFuer({ istKutu: true, lizenz: l });
  assert.deepEqual([e.quelle, e.paket, e.max_behandler, e.max_standorte, e.mehrere_standorte, e.modus], ['lizenz', 'praxis', 5, 1, false, 'voll']);
  assert.equal(entitlementsFuer({ istKutu: true, lizenz: { ...l, max_standorte: 3 } }).mehrere_standorte, true);
  assert.equal(entitlementsFuer({ istKutu: true, lizenz: { ...l, stand: 'mahnung' } }).modus, 'ohne_neue');
  assert.equal(entitlementsFuer({ istKutu: true, lizenz: { ...l, stand: 'beendet' } }).modus, 'nur_lesen');
});

test('Box mit Lizenz: profiles.plan wird ignoriert (Lizenz ist die Quelle)', () => {
  const e = entitlementsFuer({ istKutu: true, plan: 'enterprise', planStatus: 'active', lizenz: { paket: 'solo', max_behandler: 1, stand: 'aktiv' } });
  assert.equal(e.paket, 'solo');
  assert.equal(e.max_behandler, 1);
  assert.equal(e.mehrere_standorte, false);
});

test('mitarbeiterLimitFuerRpc: SaaS-Zahl durchreichen', () => {
  assert.equal(mitarbeiterLimitFuerRpc(entitlementsFuer({ istKutu: false, plan: 'professional' })), 8);
});
