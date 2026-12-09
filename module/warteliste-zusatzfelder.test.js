import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zusatzWerte, verordnungLabel, gueltigBisAusVerordnung, istAbgelaufen, zusatzInfo, teamName } from './warteliste-zusatzfelder.js';
import { mailEntwurfHref } from './warteliste-nachruecker.js';

test('zusatzWerte: leer = null, Dauer nur 5–480 ganzzahlig, Datum ISO', () => {
  assert.deepEqual(zusatzWerte({}), { business_id: null, behandler_id: null, dauer_min: null, gueltig_bis: null, prescription_id: null });
  assert.deepEqual(zusatzWerte({ standort: 'b1', behandler: 'u1', dauer: '40', gueltigBis: '2027-01-31', verordnung: 'v1' }),
    { business_id: 'b1', behandler_id: 'u1', dauer_min: 40, gueltig_bis: '2027-01-31', prescription_id: 'v1' });
  assert.equal(zusatzWerte({ dauer: '3' }).dauer_min, null);
  assert.equal(zusatzWerte({ dauer: '500' }).dauer_min, null);
  assert.equal(zusatzWerte({ dauer: '22.5' }).dauer_min, null);
  assert.equal(zusatzWerte({ gueltigBis: '31.01.2027' }).gueltig_bis, null);
});

test('Verordnung: Label und Vorschlag „gültig bis“ aus der Beginn-Frist (28 bzw. 14 Tage)', () => {
  assert.equal(verordnungLabel({ ausstellungsdatum: '2026-12-01', is_dringend: true }), 'Verordnung vom 01.12.2026 (dringend)');
  assert.equal(verordnungLabel({}), 'Verordnung');
  assert.equal(gueltigBisAusVerordnung({ ausstellungsdatum: '2026-12-01' }), '2026-12-29');
  assert.equal(gueltigBisAusVerordnung({ ausstellungsdatum: '2026-12-01', is_dringend: true }), '2026-12-15');
  assert.equal(gueltigBisAusVerordnung({ ausstellungsdatum: '2026-12-01', behandlungsbeginn: '2026-12-03' }), null);
  assert.equal(gueltigBisAusVerordnung(undefined), null);
});

test('istAbgelaufen: erst nach dem Tag, ohne Datum nie', () => {
  assert.equal(istAbgelaufen({ gueltig_bis: '2026-12-08' }, '2026-12-09'), true);
  assert.equal(istAbgelaufen({ gueltig_bis: '2026-12-09' }, '2026-12-09'), false);
  assert.equal(istAbgelaufen({}, '2026-12-09'), false);
});

test('zusatzInfo: Standort, Behandler:in, Dauer, Ablauf', () => {
  const team = [{ id: 'u1', owner_first_name: 'Eva', owner_last_name: 'Kern' }];
  assert.equal(zusatzInfo({ business_id: 'b1', businesses: { business_name: 'Nord' }, behandler_id: 'u1', dauer_min: 40, gueltig_bis: '2027-01-31' }, { team }),
    'Nord · Eva Kern · 40 Min. · bis 31.01.2027');
  assert.equal(zusatzInfo({ behandler_id: 'fremd' }, { team }), '');
  assert.equal(teamName({ email: 'x@y.de' }), 'x@y.de');
});

test('mailEntwurfHref: nur Datum/Uhrzeit, keine Leistung, sauber kodiert', () => {
  const href = mailEntwurfHref('a b@x.de', { start_time: '2026-12-10T08:30:00Z' });
  assert.match(href, /^mailto:a%20b%40x\.de\?subject=Termin%20frei%20geworden&body=/);
  const text = decodeURIComponent(href.split('body=')[1]);
  assert.match(text, /09:30 Uhr/);
  assert.match(mailEntwurfHref('a@x.de'), /Interesse/);
});
