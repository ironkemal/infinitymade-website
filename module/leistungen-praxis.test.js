import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aktiveDauerStufen,
  pruefbedarfFuerLeistung,
  formatDauerKurz,
  formatPreisKurz,
  istFuerMitarbeiterFreigegeben,
  filtereLeistungenAnsicht,
} from './leistungen-praxis.js';

test('aktiveDauerStufen liefert aktive Dauern sortiert', () => {
  const s = {
    price_config: {
      durations: {
        '45': { active: true, price: 84 },
        '20': { active: true, price: 42 },
        '30': { active: false, price: 58 },
      },
    },
  };
  assert.deepEqual(aktiveDauerStufen(s), [
    { min: 20, price: 42 },
    { min: 45, price: 84 },
  ]);
});

test('pruefbedarfFuerLeistung meldet fehlenden Preis und Online ohne Raum', () => {
  assert.equal(pruefbedarfFuerLeistung({ title: 'Blocker', is_internal: true, price: 0 }).length, 0);
  const w1 = pruefbedarfFuerLeistung({ title: 'KG', price: 0, online_buchbar: true, raum_ausstattung: [] });
  assert.equal(w1.length, 2);
  assert.match(w1[0], /kein Preis/i);
  assert.match(w1[1], /Raumausstattung/i);

  const w2 = pruefbedarfFuerLeistung({
    title: 'MT Privat',
    price_config: { durations: { '20': { active: true, price: 42 } } },
    online_buchbar: true,
    raum_ausstattung: ['Liege'],
  });
  assert.deepEqual(w2, []);
});

test('formatDauerKurz unterscheidet Mehr-Dauern, Podologie-Patientenzeit und Standard', () => {
  assert.equal(
    formatDauerKurz({ price_config: { durations: { '20': { active: true, price: 42 }, '30': { active: true, price: 58 } } } }),
    "20' · 30'"
  );
  assert.equal(
    formatDauerKurz({ duration_minutes: 50 }, { duration: 50, therapiezeit: 40 }),
    "50 Min (40' Pat.)"
  );
  assert.equal(formatDauerKurz({ duration_minutes: 25 }), '25 Min');
});

test('formatPreisKurz zeigt ab-Preis bei mehreren Stufen und Intern bei Blockern', () => {
  const eur = (/** @type {number} */ v) => `${Number(v).toFixed(2).replace('.', ',')} €`;
  assert.equal(formatPreisKurz({ is_internal: true }, eur), 'Intern');
  assert.equal(
    formatPreisKurz({ price_config: { durations: { '20': { active: true, price: 42 }, '45': { active: true, price: 84 } } } }, eur),
    'ab 42,00 €'
  );
  assert.equal(formatPreisKurz({ price: 29.63 }, eur), '29,63 €');
  assert.equal(formatPreisKurz({ price: 0 }, eur), 'Preis fehlt');
});

test('istFuerMitarbeiterFreigegeben: leer heisst Alle, sonst gezielte ID', () => {
  assert.equal(istFuerMitarbeiterFreigegeben({ employee_services: [] }, 'emp-1'), true);
  assert.equal(istFuerMitarbeiterFreigegeben({ employee_services: [{ employee_id: 'emp-2' }] }, 'emp-1'), false);
  assert.equal(istFuerMitarbeiterFreigegeben({ employee_services: [{ employee_id: 'emp-1' }] }, 'emp-1'), true);
});

test('filtereLeistungenAnsicht filtert nach Rolle, Online, Raum und Prüfbedarf', () => {
  const daten = [
    { id: '1', title: 'Krankengymnastik', code: 'KG', gkv_position_nr: 'X0501', price: 29.63, online_buchbar: true, raum_ausstattung: ['Liege'], employee_services: [] },
    { id: '2', title: 'Lymphdrainage', code: 'MLD', gkv_position_nr: 'X0201', price: 53.94, online_buchbar: false, raum_ausstattung: ['Fango-Küche'], employee_services: [{ employee_id: 'e2' }] },
    { id: '3', title: 'Wellness-Massage', code: 'MWM', kostentraeger_typ: 'selbstzahler', price: 0, online_buchbar: true, raum_ausstattung: [], employee_services: [{ employee_id: 'e1' }] },
  ];

  assert.deepEqual(filtereLeistungenAnsicht(daten, { filter: 'online' }).map(x => x.id), ['1', '3']);
  assert.deepEqual(filtereLeistungenAnsicht(daten, { filter: 'mine', mitarbeiterId: 'e1' }).map(x => x.id), ['1', '3']);
  assert.deepEqual(filtereLeistungenAnsicht(daten, { filter: 'check', istInhaber: true }).map(x => x.id), ['3']);
  assert.deepEqual(filtereLeistungenAnsicht(daten, { filter: 'check', istInhaber: false }).map(x => x.id), []);
  assert.deepEqual(filtereLeistungenAnsicht(daten, { suche: 'fango' }).map(x => x.id), ['2']);
});
