// „Plan erweitern anfragen“ (module/plan-anfrage.js, Plan „Pläne extern“ A-1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { baueAnfrage, sendePlanAnfrage, PLAN_ANFRAGE_PANEL, PLAENE_SAAS } from './plan-anfrage.js';
import { SAAS_MITARBEITER_LIMITS } from '../api-backend/lib/entitlements.js';

test('SaaS-Planliste entspricht dem Backend', () => {
  assert.deepEqual(PLAENE_SAAS.map(p => p.wert).sort(), Object.keys(SAAS_MITARBEITER_LIMITS).sort());
});

test('baueAnfrage: Ticket mit Marker, Kategorie aus der Allowlist, ohne Freitext-Kontext', () => {
  const a = baueAnfrage({ istKutu: false, aktuellerPlan: 'starter', wunsch: 'klinik', standorte: '1', mitarbeiter: 3, nachricht: '  Bitte bis Januar ' });
  assert.equal(a.ok, true);
  if (!a.ok) return;
  assert.deepEqual(a.payload.techContext, { panel: PLAN_ANFRAGE_PANEL, mode: 'plan=klinik' });
  assert.equal(a.payload.category, 'sonstiges');
  assert.equal(a.payload.subject, 'Plan-Anfrage: Klinik');
  assert.match(a.payload.body, /Aktuelles Paket: Starter/);
  assert.match(a.payload.body, /Zusätzliche Standorte: 1/);
  assert.match(a.payload.body, /Zusätzliche Mitarbeitende: 3/);
  assert.match(a.payload.body, /Nachricht:\nBitte bis Januar$/);
});

test('baueAnfrage: Box nutzt Lizenzpakete und zählt Behandler:innen', () => {
  const a = baueAnfrage({ istKutu: true, aktuellerPlan: 'solo', wunsch: 'praxis', mitarbeiter: 2 });
  assert.equal(a.ok && a.payload.techContext.mode, 'plan=praxis');
  assert.equal(a.ok && /Behandler:innen: 2/.test(a.payload.body), true);
  assert.equal(baueAnfrage({ istKutu: true, wunsch: 'klinik' }).ok, false, 'SaaS-Plan in der Box ungültig');
});

test('baueAnfrage: leere oder ungültige Anfrage wird abgewiesen', () => {
  assert.equal(baueAnfrage({ istKutu: false, aktuellerPlan: 'klinik', wunsch: 'klinik' }).ok, false);
  assert.equal(baueAnfrage({ istKutu: false, wunsch: 'gold' }).ok, false);
  assert.equal(baueAnfrage({ istKutu: false, wunsch: 'klinik', standorte: '-1' }).ok, false);
  assert.equal(baueAnfrage({ istKutu: false, wunsch: 'klinik', mitarbeiter: 1.5 }).ok, false);
  assert.equal(baueAnfrage({ istKutu: false, aktuellerPlan: 'klinik', wunsch: 'klinik', standorte: 1 }).ok, true, 'nur Standort dazu');
});

test('sendePlanAnfrage: POST an /support/tickets mit Token, Ticketnummer zurück', async () => {
  /** @type {any} */ let aufruf;
  const r = await sendePlanAnfrage({ subject: 'x' }, { apiBase: '/api', token: 'T', fetchImpl: /** @type {any} */ (async (u, o) => { aufruf = { u, o }; return { ok: true, status: 201, json: async () => ({ ticket: { ticket_no: 42 } }) }; }) });
  assert.deepEqual(r, { ok: true, ticketNr: '42' });
  assert.equal(aufruf.u, '/api/support/tickets');
  assert.equal(aufruf.o.method, 'POST');
  assert.equal(aufruf.o.headers.Authorization, 'Bearer T');
});

test('sendePlanAnfrage: offline, Fehler, ohne Token', async () => {
  const mit = (/** @type {number} */ status) => /** @type {any} */ (async () => ({ ok: false, status, json: async () => ({}) }));
  const off = await sendePlanAnfrage({}, { apiBase: '/api', token: 'T', fetchImpl: mit(503) });
  assert.equal(off.ok === false && off.offline, true);
  const fehl = await sendePlanAnfrage({}, { apiBase: '/api', token: 'T', fetchImpl: mit(400) });
  assert.equal(fehl.ok === false && fehl.offline, false);
  const netz = await sendePlanAnfrage({}, { apiBase: '/api', token: 'T', fetchImpl: /** @type {any} */ (async () => { throw new Error('x'); }) });
  assert.equal(netz.ok === false && netz.offline, true);
  const ohne = await sendePlanAnfrage({}, { apiBase: '/api', token: null, fetchImpl: mit(200) });
  assert.equal(ohne.ok, false);
});

test('sendePlanAnfrage: Patientendaten erkannt → nicht gesendet, kein Offline-Ausweg (B-06/S-87)', async () => {
  const fetchImpl = async () => ({ status: 422, ok: false, json: async () => ({ error: 'PATIENTENDATEN_ERKANNT', art: 'kvnr', hinweis: 'Bitte entfernen.' }) });
  const r = await sendePlanAnfrage({ subject: 'x', body: 'y' }, { apiBase: 'http://x', token: 't', fetchImpl });
  assert.equal(r.ok, false);
  assert.equal(r.offline, false);
  assert.match(r.fehler, /Versichertennummer/);
});
