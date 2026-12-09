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
