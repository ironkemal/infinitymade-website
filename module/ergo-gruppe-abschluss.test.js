import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pruefeErgoGruppengroesse,
  pruefeFremdnamen,
  pruefeGruppenAbschlussEingabe,
  baueTeilnehmerNotiz,
  einzelVerordnetHinweis,
  analyseGruppeHinweis,
  ladeGruppenKinder,
} from './ergo-gruppe-abschluss.js';
import { eintraegeFuer } from './kalender-kontextmenue.js';
import { statusTriggerHtml } from './kalender-block.js';
import { ruecknahmeSichtbar } from './sitzung-zuruecknehmen.js';
import { serverBetraegeUebernehmen } from './abrechnung-auswahl.js';

test('E10 · Gruppengröße 3–6 beim Anlegen: Ergo Hinweis <3, Sperre >6; Physio/Podo/Logo unverändert', () => {
  assert.equal(pruefeErgoGruppengroesse({ sektor: 'ergotherapie', anzahl: 2, kapazitaet: 4 }).ok, true);
  assert.match(pruefeErgoGruppengroesse({ sektor: 'ergotherapie', anzahl: 2, kapazitaet: 4 }).hinweis, /3 bis 6/);
  assert.deepEqual(pruefeErgoGruppengroesse({ sektor: 'ergotherapie', anzahl: 3, kapazitaet: 6 }), { ok: true, sperre: '', hinweis: '' });
  assert.equal(pruefeErgoGruppengroesse({ sektor: 'ergotherapie', anzahl: 7, kapazitaet: 7 }).ok, false);
  assert.match(pruefeErgoGruppengroesse({ sektor: 'ergotherapie', anzahl: 7, kapazitaet: 7 }).sperre, /höchstens 6/);
  assert.equal(pruefeErgoGruppengroesse({ sektor: 'ergotherapie', anzahl: 3, kapazitaet: 8 }).ok, false);

  for (const sektor of ['physiotherapie', 'podologie', 'logopaedie']) {
    assert.deepEqual(pruefeErgoGruppengroesse({ sektor, anzahl: 2, kapazitaet: 10 }), { ok: true, sperre: '', hinweis: '' });
    assert.deepEqual(pruefeErgoGruppengroesse({ sektor, anzahl: 8, kapazitaet: 10 }), { ok: true, sperre: '', hinweis: '' });
  }
});

test('E10 · Fremdnamen-Prüfung hält vor dem Speichern an, erlaubt eigenen Nachnamen', () => {
  const teilnehmer = [
    { booking_id: 'b1', name: 'Anna Müller' },
    { booking_id: 'b2', name: 'Weber, Lukas' },
    { booking_id: 'b3', name: 'Clara Müller' },
  ];
  // Fremder Nachname „Weber“ in b1 → Treffer
  const treffer = pruefeFremdnamen(teilnehmer, { b1: 'Hat gut mit Weber zusammengearbeitet.', b2: 'Ruhige Teilnahme.' });
  assert.equal(treffer.length, 1);
  assert.equal(treffer[0].bookingId, 'b1');
  assert.equal(treffer[0].fremdname, 'Weber');

  // Eigener Nachname (Geschwister mit gleichem Nachnamen) → kein Treffer
  const geschwister = pruefeFremdnamen(teilnehmer, { b1: 'Frau Müller war konzentriert.', b3: 'Konnte gut greifen.' });
  assert.deepEqual(geschwister, []);
});

test('E10 · Abschluss-Eingabe: keine Vorauswahl, kein gleicher Volltext, gemeinsame Leistung + eigene Wirkung erlaubt', () => {
  const basis = [
    { booking_id: 'b1', name: 'Anna Berg', erschienen: null, was: 'Feinmotorik', wirkung: 'sicher' },
    { booking_id: 'b2', name: 'Lukas Tal', erschienen: true, was: 'Feinmotorik', wirkung: 'ruhig' },
  ];
  assert.equal(pruefeGruppenAbschlussEingabe(basis).ok, false);
  assert.match(pruefeGruppenAbschlussEingabe(basis).fehler, /Erschienen/);

  // Gleicher Volltext bei allen Anwesenden → Sperre
  const gleich = [
    { booking_id: 'b1', name: 'Anna Berg', erschienen: true, was: 'Feinmotorik', wirkung: 'gut' },
    { booking_id: 'b2', name: 'Lukas Tal', erschienen: true, was: 'Feinmotorik', wirkung: 'gut' },
  ];
  assert.equal(pruefeGruppenAbschlussEingabe(gleich).ok, false);
  assert.match(pruefeGruppenAbschlussEingabe(gleich).fehler, /individuelle Wirkung/);

  // Gleiches „Was gemacht“, individuelle Wirkung → ok
  const okEingabe = [
    { booking_id: 'b1', name: 'Anna Berg', erschienen: true, was: 'Feinmotorik', wirkung: 'sicherer Pinzettengriff' },
    { booking_id: 'b2', name: 'Lukas Tal', erschienen: true, was: 'Feinmotorik', wirkung: 'benötigte kurze Pause' },
  ];
  const res = pruefeGruppenAbschlussEingabe(okEingabe);
  assert.equal(res.ok, true);
  assert.equal(baueTeilnehmerNotiz('Feinmotorik', 'sicherer Pinzettengriff'), 'Leistung: Feinmotorik\nWirkung: sicherer Pinzettengriff');
});

test('E10 · V-55/D-32 Hinweis bei Einzel verordnet, Gruppe erbracht', () => {
  const hinweis = einzelVerordnetHinweis([
    { booking_id: 'b1', name: 'Anna Berg', erschienen: true, positionCode: '54102' },
    { booking_id: 'b2', name: 'Lukas Tal', erschienen: true, positionCode: '54209' },
  ]);
  assert.match(hinweis, /Zustimmung/);
  assert.match(hinweis, /Einvernehmen/);
  assert.match(hinweis, /Vermerk auf der Verordnung/);

  // Nur Gruppenverordnungen → kein Einzel→Gruppe-Hinweis
  assert.equal(einzelVerordnetHinweis([
    { booking_id: 'b2', name: 'Lukas Tal', erschienen: true, positionCode: '54209' },
  ]), '');
});

test('E10 · Kalender-Kontextmenü, Schnellknopf und Rücknahme für Ergo-Gruppe; Physio unverändert', () => {
  const kopf = { id: 'g1', status: 'confirmed', is_group: true, start_time: '2026-12-28T09:00:00Z' };
  const ergoMenue = eintraegeFuer(kopf, { sektor: 'ergotherapie' }).map((e) => e.id);
  assert.deepEqual(ergoMenue, ['wahrgenommen', 'oeffnen']);
  assert.deepEqual(eintraegeFuer(kopf, { sektor: 'physiotherapie' }).map((e) => e.id), ['oeffnen']);

  assert.match(statusTriggerHtml(kopf, { sektor: 'ergotherapie' }), /data-cal-status-btn/);
  assert.equal(statusTriggerHtml(kopf, { sektor: 'physiotherapie' }), '');

  const fertigKopf = { id: 'g1', status: 'completed', is_group: true, start_time: '2026-12-29T09:00:00Z', user_id: 'u1' };
  assert.equal(ruecknahmeSichtbar(fertigKopf, { userId: 'u1', isOwner: true, heute: '2026-12-29' }), true);
});

test('E10 · Auswahlliste übernimmt Server-Position und blockiert bei 422-Sperre', async () => {
  const zeilen = [
    { id: 'rx-ok', fachbereich: 'ergo', positionCode: '54102', positionBekannt: true, brutto: 0, zuzahlung: 0, soll: 0, blockiert: false, hinweise: [] },
    { id: 'rx-sperre', fachbereich: 'ergo', positionCode: '54102', positionBekannt: true, brutto: 0, zuzahlung: 0, soll: 0, blockiert: false, hinweise: [] },
  ];
  await serverBetraegeUebernehmen(zeilen, async (id) => {
    if (id === 'rx-ok') return { datei: { brutto: 83, zuzahlung: 23.32 }, dateiPositionen: ['54209'], dateiGrund: null };
    return { ladefehler: { message: 'Bei 2 Anwesenden liegt eine Parallelbehandlung vor.' }, status: 422, code: 'ERGO_PARALLEL_GESPERRT' };
  });
  assert.equal(zeilen[0].positionCode, '54209');
  assert.equal(zeilen[0].brutto, 83);
  assert.equal(zeilen[0].zuzahlung, 23.32);
  assert.equal(zeilen[1].betragFehlt, true);
  assert.equal(zeilen[1].blockiert, true);
  assert.match(zeilen[1].betragGrund || '', /Parallelbehandlung/);
});

test('E6b · Gruppe: Beginnt die Behandlung heute, nennt das Fenster die fehlende Analyse; erbrachte Termine werden gezählt', async () => {
  const kind = (/** @type {string} */ id, /** @type {string} */ rx) => ({ id, customer_name: id, prescription_sessions: [{ id: `s${id}`, status: 'planned', prescription_id: rx, prescriptions: { heilmittel_position: 'X4209' } }] });
  /** @param {any} antwort */
  const kette = (antwort) => { /** @type {any} */ const k = new Proxy({}, { get: (_, n) => (n === 'then' ? (/** @type {any} */ ok) => Promise.resolve(antwort).then(ok) : () => k) }); return k; };
  const db = { from: (/** @type {string} */ t) => kette(t === 'bookings' ? { data: [kind('Anna', 'r1'), kind('Ben', 'r2')], error: null } : { data: [{ prescription_id: 'r2' }], error: null }) };
  const kinder = await ladeGruppenKinder(db, 'g');
  assert.deepEqual(kinder.map((k) => k.vorherErbracht), [0, 1]);
  const satz = analyseGruppeHinweis(kinder);
  assert.match(satz, /Anna/);
  assert.doesNotMatch(satz, /Ben/);
  assert.equal(analyseGruppeHinweis([{ name: 'Anna', erschienen: false, vorherErbracht: 0 }]), '');
});
