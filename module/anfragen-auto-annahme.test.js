import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoAnnahmeAnzeige, mountAutoAnnahme } from './anfragen-auto-annahme.js';

test('Anzeige: aus, an ohne Art, an mit Arten — GKV/BG werden nie als gewählt übernommen', () => {
  assert.deepEqual(autoAnnahmeAnzeige(false, ['pkv']).auswahlSichtbar, false);
  assert.match(autoAnnahmeAnzeige(false, []).text, /^Aus/);
  const leer = autoAnnahmeAnzeige(true, []);
  assert.equal(leer.auswahlSichtbar, true);
  assert.match(leer.text, /keine Zahlungsart gewählt/);
  const gkv = autoAnnahmeAnzeige(true, ['gkv', 'bg']);
  assert.deepEqual(gkv.arten, []);
  assert.match(gkv.text, /keine Zahlungsart/);
  assert.equal(autoAnnahmeAnzeige(true, ['selbstzahler', 'pkv', 'gkv']).text,
    'An für Selbstzahler und Privatpatienten (PKV) – GKV und BG werden immer manuell bestätigt');
});

// Minimales DOM: nur was das Modul anfasst.
function element(id, extra = {}) {
  const hoerer = {};
  return { id, hidden: false, checked: false, disabled: false, textContent: '', value: '', ...extra,
    addEventListener(t, f) { (hoerer[t] ||= []).push(f); },
    async feuere(t) { for (const f of hoerer[t] || []) await f(); } };
}
function aufbau(gespeichert, { updateFehler = false } = {}) {
  const kaestchen = [element('', { value: 'selbstzahler' }), element('', { value: 'pkv' })];
  const auswahl = element('autoAcceptTypes', { querySelectorAll: () => kaestchen });
  const els = { autoAcceptToggle: element('autoAcceptToggle'), autoAcceptTypes: auswahl, autoAcceptStatus: element('autoAcceptStatus') };
  const doc = /** @type {any} */ ({ getElementById: (id) => els[id] || null });
  const updates = []; const toasts = [];
  const supabase = { from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...gespeichert }, error: null }) }) }),
    update: (patch) => ({ eq: async () => { if (updateFehler) return { error: { message: 'x' } }; updates.push(patch); Object.assign(gespeichert, patch); return { error: null }; } }),
  }) };
  mountAutoAnnahme({ supabase, ownerId: 'O', showToast: (t, typ) => toasts.push([t, typ]), doc });
  return { els, kaestchen, updates, toasts, gespeichert };
}
const ruhe = () => new Promise((r) => setTimeout(r, 0));

test('Laden: gespeicherter Zustand wird eindeutig angezeigt, Auswahl nur bei „an“ sichtbar', async () => {
  const aus = aufbau({ booking_auto_approve: false, booking_auto_approve_types: [] }); await ruhe();
  assert.equal(aus.els.autoAcceptToggle.checked, false);
  assert.equal(aus.els.autoAcceptToggle.disabled, false);
  assert.equal(aus.els.autoAcceptTypes.hidden, true);
  assert.match(aus.els.autoAcceptStatus.textContent, /^Aus/);
  const an = aufbau({ booking_auto_approve: true, booking_auto_approve_types: ['pkv', 'gkv'] }); await ruhe();
  assert.equal(an.els.autoAcceptTypes.hidden, false);
  assert.deepEqual(an.kaestchen.map((k) => k.checked), [false, true]);
  assert.match(an.els.autoAcceptStatus.textContent, /An für Privatpatienten/);
});

test('Einschalten aktiviert keine Zahlungsart von selbst; nach „Neuladen“ gleicher Zustand', async () => {
  const s = aufbau({ booking_auto_approve: false, booking_auto_approve_types: [] }); await ruhe();
  s.els.autoAcceptToggle.checked = true; await s.els.autoAcceptToggle.feuere('change');
  assert.deepEqual(s.updates.at(-1), { booking_auto_approve: true, booking_auto_approve_types: [] });
  assert.match(s.els.autoAcceptStatus.textContent, /keine Zahlungsart/);
  const neu = aufbau(s.gespeichert); await ruhe();
  assert.equal(neu.els.autoAcceptToggle.checked, true);
  assert.deepEqual(neu.kaestchen.map((k) => k.checked), [false, false]);
});

test('Speicherfehler: Schalter springt zurück und Fehler wird gemeldet', async () => {
  const s = aufbau({ booking_auto_approve: false, booking_auto_approve_types: [] }, { updateFehler: true }); await ruhe();
  s.els.autoAcceptToggle.checked = true; await s.els.autoAcceptToggle.feuere('change');
  assert.equal(s.els.autoAcceptToggle.checked, false);
  assert.equal(s.els.autoAcceptTypes.hidden, true);
  assert.deepEqual(s.toasts.at(-1), ['Einstellung konnte nicht gespeichert werden.', 'error']);
});
