import test from 'node:test';
import assert from 'node:assert/strict';
import { ladeVerlauf, renderVerlauf } from './patientenkarte.js';

test('Chrome1911 · kommende Termine zuerst aufsteigend, abgeschlossene Historie separat', () => {
  const el = { innerHTML: '', querySelectorAll: () => [] };
  const row = (datum, text) => ({ datum, text, art: 'Termin', ziel: 'kalender', id: text });
  renderVerlauf(el, [row('2099-11-21', 'Spaeter'), row('2099-11-19', 'Zuerst'), row('2000-11-19', 'Frueher')]);
  assert.match(el.innerHTML, /Kommende Termine.*Zuerst.*Spaeter.*Bisheriger Verlauf.*Frueher/s);
});

// Praxisprobe 24.12.2026: die beim Sitzungsabschluss geschriebene Notiz war in keiner Ansicht zu finden.
test('Sitzungsnotiz steht im Verlauf, aber nur mit Notiz-Recht', async () => {
  const selects = [];
  const zeile = { id: 'b1', start_time: '2026-11-09T08:00:00Z', status: 'completed', services: { title: 'KG' }, prescription_sessions: [{ notes: 'NRS 6 <b>' }, { notes: 'NRS 6 <b>' }] };
  const sb = { from: tabelle => { const k = { select: s => { if (tabelle === 'bookings') selects.push(s); return k; }, eq: () => k, neq: () => k, is: () => k, in: () => k, order: () => k,
    limit: () => Promise.resolve({ data: tabelle === 'bookings' ? [selects.at(-1).includes('notes') ? zeile : { ...zeile, prescription_sessions: undefined }] : [] }) }; return k; } };
  const el = { innerHTML: '', querySelectorAll: () => [] };
  renderVerlauf(el, await ladeVerlauf(sb, 'o', 'p', { mitNotizen: true }));
  assert.equal(el.innerHTML.split('NRS 6 &lt;b&gt;').length, 2);
  renderVerlauf(el, await ladeVerlauf(sb, 'o', 'p'));
  assert.doesNotMatch(el.innerHTML, /NRS/); assert.doesNotMatch(selects.at(-1), /notes/);
});

test('PR-02: gescheiterte Abfrage steht im Verlauf, statt „nichts dokumentiert“ zu behaupten', () => {
  /** @type {any} */ const el = { innerHTML: '', querySelectorAll: () => [], querySelector: () => null };
  renderVerlauf(el, [], () => {}, () => {});
  assert.match(el.innerHTML, /Der Verlauf konnte nicht geladen werden/); assert.doesNotMatch(el.innerHTML, /nichts dokumentiert/);
  renderVerlauf(el, [{ datum: '2000-01-01', text: 'KG', art: 'Termin', ziel: 'kalender', id: 'x' }], () => {}, () => {});
  assert.match(el.innerHTML, /unvollständig.*KG/s);
  renderVerlauf(el, [], () => {});
  assert.match(el.innerHTML, /Noch nichts dokumentiert/);
});
