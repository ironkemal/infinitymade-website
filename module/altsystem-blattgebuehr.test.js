// Ops #418 — Hinweis bei übernommener Podologie-Verordnung ohne nachgetragene Altsystem-Tage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { altsystemBlattgebuehrHinweis, zuzahlungFuerPodoVerordnung } from './zuzahlung-rechnen.js';

const VORD = { hinweise: 'Aus Altsystem übernommen — Teilweise erbracht', ausstellungsdatum: '2026-12-01' };
const JAN = [{ behandlungsdatum: '2027-01-05', herkunft: 'praxura' }];

test('übernommen, keine Altsystem-Tage, erster Praxura-Tag 2027 → Hinweis', () => {
  assert.match(altsystemBlattgebuehrHinweis(VORD, JAN, '2027-01-05', 15), /10 € statt 15 €/);
});

test('Zuzahlungsvermerk aus dem Altsystem reicht als Erkennungszeichen', () => {
  assert.ok(altsystemBlattgebuehrHinweis({ zuzahlung_altsystem_eur: 12.5, ausstellungsdatum: '2026-12-01' }, JAN, '2027-01-05', 15));
});

test('kein Hinweis: Altsystem-Tage nachgetragen / nicht übernommen / Beginn 2026 / VO aus 2027 / befreit', () => {
  assert.equal(altsystemBlattgebuehrHinweis(VORD, [...JAN, { behandlungsdatum: '2026-12-10', herkunft: 'altsystem' }], '2026-12-10', 10), null);
  assert.equal(altsystemBlattgebuehrHinweis({ ausstellungsdatum: '2026-12-01' }, JAN, '2027-01-05', 15), null);
  assert.equal(altsystemBlattgebuehrHinweis(VORD, JAN, '2026-12-20', 10), null);
  assert.equal(altsystemBlattgebuehrHinweis({ ...VORD, ausstellungsdatum: '2027-01-02' }, JAN, '2027-01-05', 15), null);
  assert.equal(altsystemBlattgebuehrHinweis(VORD, JAN, '2027-01-05', 0), null);
});

test('zuzahlungFuerPodoVerordnung liefert hinweisBlattgebuehr mit', () => {
  const finde = () => ({ preis: 40.15, zuzahlung: 4.02 });
  const behs = [{ behandlungsdatum: '2027-01-05', hpnr_codes: ['78010'], herkunft: 'praxura' }];
  const r = zuzahlungFuerPodoVerordnung(VORD, behs, finde);
  assert.equal(r.pauschale, 15);
  assert.ok(r.hinweisBlattgebuehr);
  const mitAlt = zuzahlungFuerPodoVerordnung(VORD, [{ behandlungsdatum: '2026-12-15', hpnr_codes: ['78010'], herkunft: 'altsystem' }, ...behs], finde);
  assert.equal(mitAlt.pauschale, 10);
  assert.equal(mitAlt.hinweisBlattgebuehr, null);
});
