import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eingangFehler, zahlungFaelligAm, zahlungsfrist } from './abrechnung-frist.js';

test('Fälligkeit: 21 Kalendertage, Eingangstag zählt nicht mit', () => {
  assert.equal(zahlungFaelligAm('2026-09-01'), '2026-09-22');
  assert.equal(zahlungFaelligAm(null), null);
  assert.equal(zahlungFaelligAm('unsinn'), null);
});

test('Fälligkeit: gespeicherter Zeitstempel zählt nach Berliner Tag', () => {
  assert.equal(zahlungFaelligAm('2026-09-01T00:00:00+00:00'), '2026-09-22');
  assert.equal(zahlungFaelligAm('2026-08-31T22:30:00Z'), '2026-09-22');
});

test('Fälligkeit: Wochenende und bundesweiter Feiertag verschieben auf den nächsten Arbeitstag', () => {
  assert.equal(zahlungFaelligAm('2026-09-05'), '2026-09-28', 'Samstag → Montag');
  assert.equal(zahlungFaelligAm('2026-12-04'), '2026-12-28', '25.12. → 26.12. → Sonntag → Montag');
  assert.equal(zahlungFaelligAm('2026-03-13'), '2026-04-07', 'Karfreitag bis Ostermontag → Dienstag');
  assert.equal(zahlungFaelligAm('2026-05-14'), '2026-06-04', 'Fronleichnam gilt nicht bundesweit');
});

test('Überfällig erst am Tag nach der Fälligkeit, auch am späten Abend', () => {
  const am = (/** @type {string} */ t) => zahlungsfrist('2026-09-01', new Date(t));
  assert.deepEqual(am('2026-09-22T21:59:00Z'), { am: '2026-09-22', tageRest: 0, ueberfaellig: false });
  assert.deepEqual(am('2026-09-22T22:01:00Z'), { am: '2026-09-22', tageRest: -1, ueberfaellig: true });
});

test('Eingangsdatum: Pflicht, nicht in der Zukunft, nicht vor dem Erstelltag', () => {
  const heute = new Date('2026-12-27T12:00:00Z'), erstellt = '2026-12-20T23:30:00Z';   // Berlin: 21.12.
  assert.match(eingangFehler('', erstellt, heute), /eintragen/);
  assert.match(eingangFehler('2026-12-28', erstellt, heute), /Zukunft/);
  assert.match(eingangFehler('2026-12-20', erstellt, heute), /vor dem Tag/);
  assert.equal(eingangFehler('2026-12-21', erstellt, heute), '');
  assert.equal(eingangFehler('2026-12-27', erstellt, heute), '');
});

test('Zahlungsfrist je Dateiart: VKZ 01, 02 und 04 ab Eingang, abgewiesene und freigegebene Dateien ohne Frist', async () => {
  const { faelligkeit } = await import('./abrechnung-detail.js');
  const { istUeberfaellig } = await import('./abrechnung-verlauf.js');
  const heute = new Date('2026-10-01T10:00:00Z');
  const ab = (/** @type {any} */ extra) => ({ status: 'accepted', betriebsart: 'echt', zaa_uploaded_at: '2026-09-01T00:00:00+00:00', total_eur: 100, offen: 100, ...extra });
  for (const verarbeitungskennzeichen of ['01', '02', '04']) {
    assert.deepEqual(faelligkeit(ab({ verarbeitungskennzeichen }), heute), { am: '2026-09-22', tageRest: -9, ueberfaellig: true }, verarbeitungskennzeichen);
  }
  const frei = ab({ verarbeitungskennzeichen: '02', status: 'verworfen', verwerfungsgrund: 'ANNAHMESTELLE_ABGEWIESEN: bestätigt' });
  for (const datei of [frei, ab({ verarbeitungskennzeichen: '04', status: 'rejected' }), ab({ verarbeitungskennzeichen: '04', zaa_uploaded_at: null })]) {
    assert.equal(faelligkeit(datei, heute), null, datei.status);
  }
  assert.equal(istUeberfaellig(frei, heute), false, 'freigegebene Nachforderung mahnt nicht');
});
