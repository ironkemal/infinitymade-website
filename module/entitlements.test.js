import test from 'node:test';
import assert from 'node:assert/strict';
import { entitlementsLaden, entitlements, mehrereStandorteErlaubt, entitlementsZuruecksetzen, abrechnung302Erlaubt } from './entitlements.js';

const antwort = (/** @type {any} */ body, ok = true) => async () => ({ ok, json: async () => body });

test('vor dem Laden: Box ja, SaaS nein', () => {
  entitlementsZuruecksetzen();
  assert.equal(mehrereStandorteErlaubt(true), true);
  assert.equal(mehrereStandorteErlaubt(false), false);
});

test('geladen: Server-Wert gilt, Token im Header', async () => {
  let kopf;
  await entitlementsLaden({ apiBase: '/api', token: 'T', fetchImpl: async (_u, o) => { kopf = o.headers.Authorization; return { ok: true, json: async () => ({ mehrere_standorte: false }) }; } });
  assert.equal(kopf, 'Bearer T');
  assert.equal(mehrereStandorteErlaubt(true), false);
  assert.equal(entitlements().mehrere_standorte, false);
});

test('Fehler/ohne Token: kein Stand, Vorgabewerte', async () => {
  await entitlementsLaden({ apiBase: '/api', token: 'T', fetchImpl: antwort({}, false) });
  assert.equal(entitlements(), null);
  await entitlementsLaden({ apiBase: '/api', token: null, fetchImpl: antwort({}) });
  assert.equal(entitlements(), null);
  await entitlementsLaden({ apiBase: '/api', token: 'T', fetchImpl: async () => { throw new Error('netz'); } });
  assert.equal(entitlements(), null);
});

test('standortFehlerText: Lizenzsperren im Klartext, sonst Rueckfalltext', async () => {
  const { standortFehlerText } = await import('./entitlements.js');
  assert.match(standortFehlerText({ message: 'STANDORT_LIMIT' }, 'x'), /Standort-Limit erreicht/);
  assert.match(standortFehlerText({ message: 'STANDORT_OPS_FREIGABE_ERFORDERLICH' }, 'x'), /richtet Praxura für Sie ein/);
  assert.match(standortFehlerText({ message: 'P0001: LIZENZ_GESPERRT' }, 'x'), /keine neuen Standorte/);
  assert.equal(standortFehlerText({ message: 'anderes' }, 'Fallback'), 'Fallback');
  assert.equal(standortFehlerText(null, 'Fallback'), 'Fallback');
});

test('abrechnung302Erlaubt: Server-Wert gilt, sonst Planregel als Rueckfall', async () => {
  entitlementsZuruecksetzen();
  assert.equal(abrechnung302Erlaubt(true), true);
  assert.equal(abrechnung302Erlaubt(false), false);
  await entitlementsLaden({ apiBase: '/api', token: 'T', fetchImpl: antwort({ abrechnung302: false }) });
  assert.equal(abrechnung302Erlaubt(true), false);
  await entitlementsLaden({ apiBase: '/api', token: 'T', fetchImpl: antwort({ abrechnung302: true }) });
  assert.equal(abrechnung302Erlaubt(false), true);
  await entitlementsLaden({ apiBase: '/api', token: 'T', fetchImpl: antwort({ mehrere_standorte: true }) });
  assert.equal(abrechnung302Erlaubt(true), true);
  assert.equal(abrechnung302Erlaubt(false), false);
  entitlementsZuruecksetzen();
});
