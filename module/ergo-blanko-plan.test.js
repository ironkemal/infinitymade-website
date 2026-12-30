// E9b Teil 2: Therapieplan in der Verordnung und Druck „Information zur Zuzahlung“ (Vertrag § 125a, § 3 und § 6).
import test from 'node:test';
import assert from 'node:assert/strict';
import { blankoPlanHtml, zuzahlungInfoHtml, zuzahlungSatz } from './ergo-blanko-plan.js';

const RX = { id: 'r1', therapie_bereich: 'ergo', is_blanko: true, status: 'confirmed', ausstellungsdatum: '2026-12-01', heilmittel_items: [{ code: '54142' }, { code: '54341' }],
  leads: { first_name: 'Mia', last_name: '<b>Test</b>' } };
const PLAN = { am: '2026-12-30', termine: 10, frequenz: '2x wöchentlich', analyse: false, zeilen: [{ heilmittel_index: 0, termine: 10, intervalle_je_termin: 3 }] };
const Z = { betrag: 89.2, grund: null, blatt: 10, anteil: 79.2 };

test('Leerer Plan: nichts vorausgefüllt, kein Betrag, kein Druck', () => {
  const h = blankoPlanHtml(RX, { betrag: null, grund: 'kein_plan' });
  assert.doesNotMatch(h, / selected|value="\d+"[^>]*data-plan|data-plan-termine value="[^"]/);
  assert.match(h, /Bitte zuerst den Therapieplan ausfüllen/);
  assert.match(h, /data-plan-drucken hidden/);
  assert.match(h, /data-plan-zeile="1" data-ohne-zeit="1"/);
});

test('Gespeicherter Plan steht in den Feldern; nach der Abrechnung nur lesen', () => {
  const h = blankoPlanHtml({ ...RX, therapieplan: PLAN }, Z);
  assert.match(h, /data-plan-gesamt value="10"/); assert.match(h, /<option value="3" selected>45/); assert.match(h, /89,20/);
  const fest = blankoPlanHtml({ ...RX, therapieplan: PLAN, belegnummer: '1' }, Z);
  assert.doesNotMatch(fest, /data-plan-speichern/); assert.match(fest, /disabled/);
});

test('Druck nennt alles aus § 3: Entscheidung der Praxis, veränderliche Höhe, Betrag, Erstattung und geänderte Quittung', () => {
  const h = zuzahlungInfoHtml({ rx: { ...RX, therapieplan: PLAN }, praxis: { business_name: 'Praxis Muster' }, zuzahlung: Z, jetzt: new Date('2026-12-30T10:00:00Z') });
  for (const r of [/entscheidet die Praxis/, /Höhe der gesetzlichen Zuzahlung ändern/, /89,20/, /erstattet die Praxis/, /ändert die Quittung/, /30\.12\.2026/, /je 45 Minuten/]) assert.match(h, r);
  assert.doesNotMatch(h, /<b>Test/);
});

test('E6b: Analyse ist Pflichtangabe ohne Vorauswahl; Hinweis auf Mehraufwand nur bei Beratung ohne Hausbesuch', () => {
  assert.doesNotMatch(blankoPlanHtml(RX, null), /data-plan-analyse[^]*?selected[^]*?<\/select>/);
  assert.match(blankoPlanHtml({ ...RX, therapieplan: { ...PLAN, analyse: true } }, Z), /value="ja" selected/);
  assert.match(blankoPlanHtml({ ...RX, therapieplan: PLAN }, Z), /value="nein" selected/);
  const beratung = { ...RX, heilmittel_items: [{ code: '54147' }], therapieplan: PLAN };
  assert.match(blankoPlanHtml(beratung, Z), /data-plan-mehraufwand/);
  assert.doesNotMatch(blankoPlanHtml({ ...beratung, hausbesuch: true }, Z), /data-plan-mehraufwand/);
  const druck = zuzahlungInfoHtml({ rx: { ...beratung, therapieplan: { ...PLAN, analyse: true } }, praxis: {}, zuzahlung: Z });
  assert.match(druck, /Analyse des ergotherapeutischen Bedarfs: einmal/); assert.match(druck, /Mehraufwand/);
});

test('Sätze ohne Betrag', () => {
  assert.match(zuzahlungSatz({ betrag: 0, grund: 'befreit' }), /keine/);
  assert.match(zuzahlungSatz({ betrag: null, grund: 'ohne_preis' }), /konnte nicht berechnet/);
  assert.match(zuzahlungSatz(null), /konnte nicht berechnet/);
});
