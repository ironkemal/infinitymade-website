import test from 'node:test';
import assert from 'node:assert/strict';
import { entitlementsFuer, mitarbeiterLimitFuerRpc, neuerBehandlerBlockiert, vertretungStand, SAAS_MITARBEITER_LIMITS } from './entitlements.js';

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

test('neuerBehandlerBlockiert: keine Lizenzzeile = keine Grenze', () => {
  assert.equal(neuerBehandlerBlockiert({ zeile: null, anzahl: 99 }), null);
  assert.equal(neuerBehandlerBlockiert({ zeile: undefined, anzahl: 0 }), null);
});

test('neuerBehandlerBlockiert: Grenze erreicht blockiert, darunter frei', () => {
  const zeile = { max_behandler: 5, modus: 'voll' };
  assert.equal(neuerBehandlerBlockiert({ zeile, anzahl: 4 }), null);
  assert.equal(neuerBehandlerBlockiert({ zeile, anzahl: 5 })?.code, 'PLAN_LIMIT');
  assert.equal(neuerBehandlerBlockiert({ zeile: { ...zeile, modus: 'toleranz' }, anzahl: 5 })?.code, 'PLAN_LIMIT');
});

test('neuerBehandlerBlockiert: vorläufige Grenze nennt kein Paket, sondern die fehlende Lizenz', () => {
  const r = neuerBehandlerBlockiert({ zeile: { max_behandler: 3, modus: 'voll', paket: 'vorlaeufig' }, anzahl: 3 });
  assert.equal(r?.code, 'PLAN_LIMIT');
  assert.match(r.text, /noch nicht abgerufen/);
  assert.doesNotMatch(r.text, /Ihr Paket umfasst/);
});

test('neuerBehandlerBlockiert: ohne_neue und nur_lesen sperren neue Konten, auch unter der Grenze', () => {
  assert.equal(neuerBehandlerBlockiert({ zeile: { max_behandler: 5, modus: 'ohne_neue' }, anzahl: 1 })?.code, 'LIZENZ_GESPERRT');
  assert.equal(neuerBehandlerBlockiert({ zeile: { max_behandler: 5, modus: 'nur_lesen' }, anzahl: 1 })?.code, 'LIZENZ_GESPERRT');
});

test('SaaS: Betreiber-Ausnahme hebt Mitarbeitergrenze und gibt Standorte frei', () => {
  const basis = { istKutu: false, plan: 'starter', planStatus: 'active' };
  assert.equal(entitlementsFuer({ ...basis, ueberschreibung: { max_mitarbeiter: 5 } }).max_mitarbeiter, 5);
  assert.equal(entitlementsFuer({ ...basis, ueberschreibung: { max_mitarbeiter: 5 } }).ausnahme, true);
  assert.equal(entitlementsFuer({ ...basis, ueberschreibung: { mitarbeiter_unbegrenzt: true } }).max_mitarbeiter, null);
  assert.equal(entitlementsFuer({ ...basis, ueberschreibung: { mehrere_standorte: true } }).mehrere_standorte, true);
  assert.equal(entitlementsFuer({ ...basis, ueberschreibung: { mehrere_standorte: true } }).max_mitarbeiter, 2);
  const ohne = entitlementsFuer({ ...basis, ueberschreibung: null });
  assert.equal(ohne.ausnahme, false);
  assert.equal(ohne.max_mitarbeiter, 2);
  assert.equal(entitlementsFuer({ ...basis, ueberschreibung: { max_mitarbeiter: -3 } }).max_mitarbeiter, 2);
});

test('Box: Betreiber-Ausnahme wird ignoriert', () => {
  const e = entitlementsFuer({ istKutu: true, lizenz: { paket: 'praxis', max_behandler: 3 }, ueberschreibung: { max_mitarbeiter: 99, mehrere_standorte: true } });
  assert.equal(e.max_behandler, 3);
  assert.equal(e.mehrere_standorte, false);
  assert.equal(e.ausnahme, undefined);
});

test('vertretungStand: +1 nur solange gültig, Uhr-Hochwasserstand schlägt Box-Uhr, 2 je Jahr', () => {
  const jetzt = Date.parse('2027-05-10T12:00:00Z');
  const zeile = { paket: 'praxis', modus: 'voll', max_behandler: 3, vertretung_bis: '2027-05-20T00:00:00Z', vertretung_jahr: 2027, vertretung_anzahl: 1 };
  assert.equal(vertretungStand(zeile, jetzt).aktiv, true);
  assert.equal(neuerBehandlerBlockiert({ zeile, anzahl: 3, jetzt }), null);
  assert.equal(neuerBehandlerBlockiert({ zeile, anzahl: 4, jetzt })?.code, 'PLAN_LIMIT');
  const vorgestellt = { ...zeile, uhr_stand: '2027-06-01T00:00:00Z' };
  assert.equal(vertretungStand(vorgestellt, jetzt).aktiv, false);
  assert.equal(vertretungStand(vorgestellt, jetzt).moeglich, true);
  assert.equal(vertretungStand({ ...vorgestellt, vertretung_anzahl: 2 }, jetzt).moeglich, false);
  assert.equal(vertretungStand({ ...vorgestellt, paket: 'vorlaeufig' }, jetzt).moeglich, false);
});
