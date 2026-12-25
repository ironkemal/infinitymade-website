import test from 'node:test';
import assert from 'node:assert/strict';
import { FRIST_TAGE, faelligAm, forderungenAus, hinweisZu, kannKassieren, lageVon, nurInOffenenPosten, schritteVon } from './mahnwesen-ansicht.js';
import { LEVEL_DAYS } from '../api-backend/billing/mahnwesen/stufe.js';

const HEUTE = '2026-10-23';
const roh = (/** @type {any} */ x = {}) => ({ art: 'zuzahlung', id: 'z1', patient: { first_name: 'Erika', last_name: 'Musterfrau' }, zuzahlung_eur: 10, zuzahlung_gesamt: 10, bereits_gezahlt: 0, ausstellungsdatum: '2026-09-20', latest_mahnung: null, ...x });
const posten = { art: 'zuzahlung', id: 'z1', patient_id: 'p1', betrag: 10, datum: '2026-09-25' };
const eine = (/** @type {any} */ x, /** @type {any} */ p = [posten]) => forderungenAus([roh(x)], [], p)[0];
const mahnung = (/** @type {number} */ level, /** @type {string} */ sent_at, status = 'offen') => ({ latest_mahnung: { id: 'm', level, status, sent_at } });

test('Fristen je Stufe stimmen mit dem Server überein', () => assert.deepEqual(FRIST_TAGE, LEVEL_DAYS));

test('Ohne Mahnung: fällig 14 Tage nach Ausstellung, vorher ist nichts zu tun', () => {
  assert.equal(faelligAm(eine({})), '2026-10-04');
  assert.deepEqual(lageVon(eine({}), HEUTE), { satz: 'Offen seit 25.09.2026', zuTun: true, haupt: 'mahnen', stufe: 1 });
  const frueh = lageVon(eine({ ausstellungsdatum: '2026-10-15' }), HEUTE);
  assert.deepEqual([frueh.satz, frueh.zuTun, frueh.haupt], ['Fällig am 29.10.2026', false, 'kassieren']);
});

test('Laufende Mahnfrist schlägt keine weitere Mahnung vor; abgelaufen ist die nächste Stufe dran', () => {
  const laeuft = lageVon(eine(mahnung(2, '2026-10-13T09:00:00Z')), HEUTE);     // Frist 23.10. = heute, letzter Tag zählt noch
  assert.deepEqual([laeuft.satz, laeuft.zuTun, laeuft.haupt, laeuft.stufe], ['1. Mahnung, Frist bis 23.10.2026', false, 'kassieren', 3]);
  const um = lageVon(eine(mahnung(2, '2026-10-12T09:00:00Z')), HEUTE);
  assert.deepEqual([um.satz, um.rot, um.haupt, um.stufe], ['Frist abgelaufen: 1. Mahnung', true, 'mahnen', 3]);
  const letzte = lageVon(eine(mahnung(3, '2026-10-01T09:00:00Z')), HEUTE);
  assert.deepEqual([letzte.haupt, letzte.stufe, letzte.zuTun], ['kassieren', null, true]);
});

test('„Bezahlt" an der Mahnung ist keine Buchung; „abgeschrieben" verlangt nichts mehr', () => {
  const b = lageVon(eine(mahnung(1, '2026-10-01T09:00:00Z', 'bezahlt')), HEUTE);
  assert.deepEqual([b.satz, b.zuTun, b.haupt], ['Als bezahlt vermerkt, Zahlung nicht gebucht', true, 'kassieren']);
  assert.equal(lageVon(eine(mahnung(1, '2026-10-01T09:00:00Z', 'abgeschrieben')), HEUTE).zuTun, false);
});

test('Knöpfe: Inhaber mahnt und bucht, Mitarbeitende kassieren nur Zuzahlungen', () => {
  const f = eine(mahnung(1, '2026-10-01T09:00:00Z')), l = lageVon(f, HEUTE);
  const chef = schritteVon(f, l, true), team = schritteVon(f, l, false);
  assert.equal(chef.haupt?.text, '1. Mahnung erstellen und drucken');
  assert.deepEqual(chef.neben.map((n) => n.akt), ['kassieren', 'akte']);
  assert.deepEqual(chef.mehr.map((n) => n.akt), ['vermerk-bezahlt', 'vermerk-abgeschrieben']);
  assert.deepEqual([team.haupt?.akt, team.neben.map((n) => n.akt), team.mehr], ['kassieren', ['akte'], []]);
  const af = forderungenAus([], [{ id: 'a', status: 'offen', amount_eur: 30, patient_name: 'X', nummer: 'AF-0001' }], [])[0];
  assert.deepEqual([kannKassieren(af, true), kannKassieren(af, false)], [true, false]);
  assert.deepEqual(schritteVon(af, lageVon(af, HEUTE), true).mehr.map((n) => n.akt), ['drucken', 'stornieren']);
  assert.equal(schritteVon(af, lageVon(af, HEUTE), true).mehr.some((n) => n.akt === 'mahnen'), false, 'noch nicht mahnbar');
});

test('Während der Frist bleibt die nächste Mahnung im Menü erreichbar', () => {
  const f = eine(mahnung(1, '2026-10-20T09:00:00Z')), s = schritteVon(f, lageVon(f, HEUTE), true);
  assert.equal(s.haupt?.akt, 'kassieren');
  assert.equal(s.mehr[0].text, '1. Mahnung erstellen und drucken');
});

test('Privatrechnung: gespeichertes Zahlungsziel, Kassieren über die Offenen Posten, Mahnung folgt den Stufen', () => {
  const r = (/** @type {any} */ x = {}) => forderungenAus([roh({ art: 'rechnung', id: 'r1', zuzahlung_eur: 60, zuzahlung_gesamt: 100, bereits_gezahlt: 40,
    ausstellungsdatum: '2026-10-01', faellig_am: '2026-10-15', rechnung_nr: 'INV-2026-0001', ...x })], [], [{ ...posten, art: 'rechnung', id: 'r1', betrag: 60 }])[0];
  const f = r();
  assert.deepEqual([f.schluessel, f.art, f.betrag, f.gezahlt, faelligAm(f)], ['rechnung:r1', 'rechnung', 60, 40, '2026-10-15']);
  assert.deepEqual(lageVon(f, HEUTE), { satz: 'Überfällig seit 16.10.2026', zuTun: true, haupt: 'mahnen', stufe: 1 });
  assert.equal(hinweisZu(f, 'ok'), '');
  assert.equal(schritteVon(f, lageVon(f, HEUTE), true).haupt?.text, 'Zahlungserinnerung erstellen und drucken');
  assert.deepEqual([schritteVon(f, lageVon(f, HEUTE), false).haupt?.akt, kannKassieren(f, false)], ['kassieren', true]);
  assert.equal(lageVon(r(mahnung(1, '2026-10-20T09:00:00Z')), HEUTE).haupt, 'kassieren');
  assert.deepEqual([f.minderjaehrig, r({ minderjaehrig: true }).minderjaehrig], [false, true]);
});

test('Abweichender oder fehlender Abgleich: Hinweis, und Mahnen ist nicht mehr der Hauptknopf', () => {
  assert.equal(hinweisZu(eine({}), 'ok'), '');
  assert.equal(hinweisZu(eine({}, null), 'kein_recht'), '');
  assert.match(hinweisZu(eine({}, []), 'ok'), /Steht nicht in den Offenen Posten/);
  assert.match(hinweisZu(eine({}, null), 'fehler'), /konnten nicht geladen werden/);
  const f = eine({}, [{ ...posten, betrag: 4 }]), hinweis = hinweisZu(f, 'ok'), s = schritteVon(f, lageVon(f, HEUTE), true, hinweis);
  assert.match(hinweis, /In den Offenen Posten stehen 4,00/);
  assert.equal(s.haupt?.akt, 'kassieren');
  assert.equal(s.mehr[0].akt, 'mahnen');
});

test('Zuzahlungen, die nur in den Offenen Posten stehen, werden gezählt', () => {
  const l = forderungenAus([roh()], [], [posten]);
  assert.equal(nurInOffenenPosten([posten, { art: 'zuzahlung', id: 'z9' }, { art: 'rechnung', id: 'r1' }], l), 1);
});

test('Eine Ausfallrechnung erscheint nur einmal, die übrigen folgen mit ihrem Stand', () => {
  const l = forderungenAus([roh({ art: 'ausfall', id: 'a1', rechnung_nr: 'AF-0007' })], [
    { id: 'a1', status: 'offen', reason: 'no_show', amount_eur: 42 }, { id: 'a2', status: 'bezahlt', bezahlt_at: '2026-09-20T09:00:00Z', amount_eur: 30, patient_name: 'M' }], null);
  assert.deepEqual(l.map((f) => [f.schluessel, f.faellig]), [['ausfall:a1', true], ['ausfall:a2', false]]);
  assert.equal(l[0].grund, 'no_show');
  assert.deepEqual([lageVon(l[1], HEUTE).satz, lageVon(l[1], HEUTE).haupt], ['Bezahlt am 20.09.2026', 'drucken']);
});
