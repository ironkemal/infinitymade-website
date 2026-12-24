import test from 'node:test';
import assert from 'node:assert/strict';
import { lageVon, kurzHtml, mehrVon, suchtextVon, zeileHtml, abrechnungsPanel, terminText } from './verordnung-ansicht.js';
import { physioTermine, podoTermineStand } from './verordnung-uebersicht.js';

const HEUTE = '2026-10-23';
const vo = (o = {}) => ({ id: 'v1', quelle: 'physio', status: 'confirmed', datum: '2026-10-20', nummerText: '1-3', vorname: 'Petra', nachname: 'Probe', leadId: 'l1',
  erbracht: 0, verordnet: 6, offen: 6, naechsterTermin: null, rezeptart: 'kassen', dringend: false, entwurf: false, pruefung: null, ...o });
const lage = (o, darf) => lageVon(vo(o), { heute: HEUTE, darf });

test('Beginn-Frist: ruhig, eilt (rot ab 5 Tagen), überschritten', () => {
  assert.deepEqual([lage().satz, lage().rot, lage().haupt.akt], ['Beginn bis 17.11., noch kein Termin', false, 'termine']);
  assert.equal(lage({ dringend: true }).satz, 'Beginn bis 03.11., noch kein Termin');
  assert.equal(lage({ datum: '2026-09-30' }).rot, true);    // Frist 28.10., noch 5 Tage
  assert.equal(lage({ datum: '2026-10-01' }).rot, false);   // Frist 29.10., noch 6 Tage
  const zuSpaet = lage({ datum: '2026-09-01' });
  assert.deepEqual([zuSpaet.satz, zuSpaet.rot, zuSpaet.haupt.akt], ['Beginnfrist am 29.09. abgelaufen', true, 'oeffnen']);
  assert.equal(lage({ datum: '2026-09-25' }).haupt.akt, 'termine', 'am letzten Tag (23.10.) ist die Frist noch offen');
});

test('Erster Termin nach der Beginnfrist wird gemeldet, rechtzeitiger nicht', () => {
  const spaet = lage({ datum: '2026-09-28', naechsterTermin: '2026-10-27T08:20:00Z', offen: 0 });
  assert.deepEqual([spaet.satz, spaet.rot, spaet.zuTun], ['Erster Termin liegt nach der Beginnfrist (26.10.)', true, true]);
  assert.equal(lage({ datum: '2026-09-29', naechsterTermin: '2026-10-27T08:20:00Z', offen: 0 }).satz, 'Nächster Termin Di 27.10., 09:20 Uhr');
});

test('Keine Beginn-Frist bei Privat, nach der ersten Behandlung oder Befundung', () => {
  for (const o of [{ rezeptart: 'privat' }, { erbracht: 1, offen: 5 }, { begonnen: true }]) {
    assert.match(lage({ datum: '2026-09-01', ...o }).satz, /^Noch \d Termine zu buchen$/);
  }
  assert.equal(lage({ erbracht: 5, offen: 1 }).satz, 'Noch 1 Termin zu buchen');
});

test('Termine nicht geladen (offen = null): keine Behauptung, kein Knopf', () => {
  const l = lage({ quelle: 'podologie', status: 'aktiv', offen: null });
  assert.deepEqual([l.satz, l.zuTun, l.haupt], ['In Behandlung', false, undefined]);
  assert.deepEqual(mehrVon(vo({ quelle: 'podologie', status: 'aktiv', offen: null }), l).map((e) => e.akt), ['status']);
});

test('Prüfbefund geht vor „bereit"; bereit führt je Art auf die richtige Seite', () => {
  const pruefung = { bittePruefen: true, befunde: [{ text: 'Arztnummer (LANR) fehlt.' }] };
  assert.deepEqual([lage({ status: 'completed', offen: 0, pruefung }).satz, lage({ status: 'completed', offen: 0, pruefung }).haupt.akt], ['Arztnummer (LANR) fehlt.', 'oeffnen']);
  assert.equal(lage({ status: 'completed', offen: 0 }).haupt.akt, 'abrechnung');
  assert.equal(abrechnungsPanel(vo()), 'abrechnung');
  assert.equal(abrechnungsPanel(vo({ rezeptart: 'privat' })), 'rechnungen');
  assert.equal(abrechnungsPanel(vo({ quelle: 'podologie' })), 'abrechnung');
  assert.equal(abrechnungsPanel(vo({ quelle: 'podologie', rezeptart: 'privat' })), 'podologie-billing');
  assert.equal(lage({ quelle: 'podologie', status: 'abrechenbar', erbracht: 2, offen: 4 }).satz, 'Bereit zur Abrechnung, 4 von 6 noch offen');
});

test('Ohne Recht auf die Zielseite gibt es weder Knopf noch Aufgabe', () => {
  const ohne = lage({ status: 'completed', offen: 0 }, () => false);
  assert.deepEqual([ohne.zuTun, ohne.haupt], [false, null]);
  assert.equal(lage({}, () => false).haupt, null);
  assert.doesNotMatch(kurzHtml(vo(), lage({}, () => false), { darf: () => false }), /data-ga-akt="(akte|termine)"/);
});

test('Abgeschlossenes und extern Abgerechnetes ist nie „zu tun" und bietet keine Termine an', () => {
  for (const o of [{ status: 'billed' }, { status: 'cancelled' }, { status: 'extern_abgerechnet' }, { quelle: 'podologie', status: 'archiviert' }]) {
    const l = lage(o);
    assert.equal(l.zuTun, false);
    assert.equal(mehrVon(vo(o), l).some((e) => e.akt === 'termine'), false);
  }
});

test('Entwurf und Absetzung sind rot und zu tun', () => {
  assert.deepEqual([lage({ status: 'parsed', entwurf: true }).rot, lage({ status: 'parsed', entwurf: true }).haupt.text], [true, 'Verordnung prüfen']);
  assert.deepEqual([lage({ quelle: 'podologie', status: 'abgesetzt' }).satz, lage({ quelle: 'podologie', status: 'abgesetzt' }).rot], ['Von der Kasse abgesetzt', true]);
});

test('Physio: offen = freie Sitzungszeilen + noch nicht angelegte; Abgesagtes zählt nicht als Termin', () => {
  const jetzt = '2026-10-23T08:00:00Z';
  const s = [
    { status: 'done', booking_id: 'b0', bookings: { start_time: '2026-10-20T08:00:00Z', status: 'completed' } },
    { status: 'planned', booking_id: 'b2', bookings: { start_time: '2026-11-03T09:00:00Z', status: 'confirmed' } },
    { status: 'planned', booking_id: 'b1', bookings: { start_time: '2026-10-27T08:20:00Z', status: 'confirmed' } },
    { status: 'planned', booking_id: null, bookings: null },
  ];
  assert.deepEqual(physioTermine({ anzahl_einheiten: 6, prescription_sessions: s }, jetzt), { offen: 3, naechsterTermin: '2026-10-27T08:20:00Z' });
  assert.equal(physioTermine({ anzahl_einheiten: 6, doppelbehandlung: true, prescription_sessions: [] }, jetzt).offen, 3);
});

test('Podologie: gerechnet aus Behandlungen und Terminen; Ladefehler bleibt unbekannt', () => {
  const jetzt = '2026-10-23T08:00:00Z', v = { behandlungseinheiten: 6 };
  const termine = [{ start_time: '2026-10-27T08:20:00Z', status: 'confirmed' }, { start_time: '2026-10-28T08:20:00Z', status: 'cancelled' }];
  assert.deepEqual(podoTermineStand(v, termine, [{ behandlungsdatum: '2026-10-01', hpnr_codes: ['78010'] }], jetzt), { offen: 4, naechsterTermin: '2026-10-27T08:20:00Z' });
  assert.deepEqual(podoTermineStand(v, null, [], jetzt), { offen: null, naechsterTermin: null });
});

test('Zeile, Suche und Kurzansicht: Werte escaped, Name in beiden Reihenfolgen findbar', () => {
  const v = vo({ nachname: '<b>Probe', arztName: '<i>x' });
  assert.doesNotMatch(zeileHtml(v, lage(), false) + kurzHtml(v, lage()), /<b>Probe|<i>x/);
  assert.match(suchtextVon(vo()), /petra probe probe petra 20\.10\.2026 1-3/);
  const pruefen = vo({ pruefung: { bittePruefen: true, befunde: [{ text: 'LANR fehlt' }] } });
  assert.match(suchtextVon(pruefen, lageVon(pruefen, { heute: '2026-10-23' })), /prüfen/, 'Suche nach „prüfen“ findet Prüffälle');
  assert.equal(terminText('2026-10-27T08:20:00Z'), 'Di 27.10., 09:20 Uhr');
});

test('Kurzansicht nennt ergänzendes Heilmittel und offenen Therapiebericht, sonst keine leere Zeile', () => {
  const html = kurzHtml(vo({ ergaenzend: '6× X1501 – Warmpackung', berichtOffen: true }), lage());
  assert.match(html, /Ergänzend/); assert.match(html, /Warmpackung/); assert.match(html, /Angefordert, noch nicht geschrieben/);
  assert.doesNotMatch(kurzHtml(vo(), lage()), /Ergänzend|Therapiebericht/);
});
