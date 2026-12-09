import test from 'node:test';
import assert from 'node:assert/strict';
import { nurLesenAktiv, nurLesenBannerHtml, nurLesenMeldung } from './nur-lesen.js';

test('nurLesenAktiv: nur gekündigt/abgelaufen/gelöscht, nie auf der Box', () => {
  for (const s of ['canceled', 'expired', 'deleted']) { assert.equal(nurLesenAktiv(s, false), true, s); assert.equal(nurLesenAktiv(s, true), false, `Box ${s}`); }
  for (const s of ['active', 'trial', 'past_due', 'pending', null, undefined]) assert.equal(nurLesenAktiv(s, false), false, String(s));
});

test('Banner: Export immer, Löschdatum wenn geplant, Reaktivieren nur für Inhaber:in', () => {
  const inh = nurLesenBannerHtml({ deletion_scheduled_at: '2026-12-31T00:00:00Z' }, { istInhaber: true });
  assert.match(inh, /Nur Lesen/); assert.match(inh, /Abrechnungsdateien/); assert.match(inh, /data-dsgvo-export/); assert.match(inh, /data-nur-lesen-reaktivieren/); assert.match(inh, /Dezember 2026|2026/);
  const ma = nurLesenBannerHtml({}, { istInhaber: false });
  assert.doesNotMatch(ma, /data-nur-lesen-reaktivieren/); assert.match(ma, /Abrechnungsdateien/); assert.doesNotMatch(ma, /gelöscht/); assert.match(ma, /data-dsgvo-export/);
  assert.doesNotMatch(nurLesenBannerHtml({ deletion_scheduled_at: 'kaputt' }), /gelöscht/);
});

test('Sperrmeldung: erkennt Trigger- und Serverfehler, sonst null', () => {
  assert.match(String(nurLesenMeldung({ message: 'PRAXIS_NUR_LESEN' })), /gekündigt/);
  assert.match(String(nurLesenMeldung({ code: 'PRAXIS_NUR_LESEN' })), /Nur Lesen/);
  assert.equal(nurLesenMeldung({ message: 'duplicate key' }), null);
  assert.equal(nurLesenMeldung(null), null);
  assert.equal(nurLesenMeldung('Fehler: x'), null);
});

import { ladeAbrechnungsdateien } from './nur-lesen.js';
test('Banner: ZIP-Knopf nur für Inhaber:in', () => {
  assert.match(nurLesenBannerHtml({}, { istInhaber: true }), /data-abrechnungsdateien-export/);
  assert.doesNotMatch(nurLesenBannerHtml({}, { istInhaber: false }), /data-abrechnungsdateien-export/);
});

test('ladeAbrechnungsdateien: Bearer-Aufruf, Datei-Download, Fehlermeldungen', async () => {
  const meld = /** @type {string[][]} */ ([]);
  const aufrufe = /** @type {any[]} */ ([]);
  const klicks = /** @type {string[]} */ ([]);
  const doc = { createElement: () => ({ click() { klicks.push(this.download); }, remove() {} }), body: { appendChild() {} } };
  const url = { createObjectURL: () => 'blob:x', revokeObjectURL() {} };
  const ok = await ladeAbrechnungsdateien({ apiBase: 'https://api', getToken: async () => 'T', meldung: (t, a) => meld.push([t, a]), doc: /** @type {any} */ (doc), url: /** @type {any} */ (url),
    fetchImpl: /** @type {any} */ (async (u, o) => { aufrufe.push([u, o.headers.Authorization]); return { ok: true, blob: async () => new Blob(['zip']) }; }) });
  assert.equal(ok, true);
  assert.deepEqual(aufrufe[0], ['https://api/api/billing/abrechnungsdateien/export', 'Bearer T']);
  assert.match(klicks[0], /^abrechnungsdateien-\d{4}-\d{2}-\d{2}\.zip$/);
  const m429 = /** @type {string[][]} */ ([]);
  assert.equal(await ladeAbrechnungsdateien({ apiBase: '', getToken: async () => 'T', meldung: (t, a) => m429.push([t, a]), fetchImpl: /** @type {any} */ (async () => ({ ok: false, status: 429, json: async () => ({}) })) }), false);
  assert.match(m429.at(-1)?.[0] || '', /Zu viele/);
  const ohne = /** @type {string[][]} */ ([]);
  assert.equal(await ladeAbrechnungsdateien({ apiBase: '', getToken: async () => null, meldung: (t) => ohne.push([t]) }), false);
});
