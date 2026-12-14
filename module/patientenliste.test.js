import { test } from 'node:test';
import assert from 'node:assert/strict';
import { patientPasstZurSuche, sitzungenBisher } from './patientenliste.js';

test('patientPasstZurSuche: findet Patient mit ISO-Geburtsdatum', () => {
  const lead = { first_name: 'Max', last_name: 'Mustermann', geburtsdatum: '1985-03-12' };
  const helfer = {
    nameMitGeburt: (l) => `${l.first_name} ${l.last_name} · 12.03.1985`,
    geburtsdatum: (l) => l.geburtsdatum,
  };

  assert.equal(patientPasstZurSuche(lead, '12.03.1985', helfer), true);
  assert.equal(patientPasstZurSuche(lead, '12.3.1985', helfer), true);
  assert.equal(patientPasstZurSuche(lead, '1985-03-12', helfer), true);
  assert.equal(patientPasstZurSuche(lead, '1985-03-13', helfer), false);
  assert.equal(patientPasstZurSuche(lead, '-', helfer), false);
  assert.equal(patientPasstZurSuche(lead, 'max', helfer), true);
  assert.equal(patientPasstZurSuche(lead, 'muster', helfer), true);
  assert.equal(patientPasstZurSuche(lead, '01.01.2000', helfer), false);
});

test('patientPasstZurSuche: findet Patient mit bereits deutschem Geburtsdatum', () => {
  const lead = { first_name: 'Erika', last_name: 'Musterfrau', geburtsdatum: '05.04.1977' };
  const helfer = {
    nameMitGeburt: (l) => `${l.first_name} ${l.last_name} · 05.04.1977`,
    geburtsdatum: (l) => l.geburtsdatum,
  };

  assert.equal(patientPasstZurSuche(lead, '05.04.1977', helfer), true);
  assert.equal(patientPasstZurSuche(lead, '5.4.1977', helfer), true);
  assert.equal(patientPasstZurSuche(lead, '1977-04-05', helfer), true);
  assert.equal(patientPasstZurSuche(lead, 'erika', helfer), true);
  assert.equal(patientPasstZurSuche(lead, '12.03.1985', helfer), false);
});

test('patientPasstZurSuche: Patient ohne Geburtsdatum (leer/null)', () => {
  const lead = { first_name: 'Hans', last_name: 'Ohne', geburtsdatum: null };
  const helfer = {
    nameMitGeburt: (l) => `${l.first_name} ${l.last_name}`,
    geburtsdatum: () => null,
  };

  assert.equal(patientPasstZurSuche(lead, '', helfer), true);
  assert.equal(patientPasstZurSuche(lead, 'hans', helfer), true);
  assert.equal(patientPasstZurSuche(lead, '12.03.1985', helfer), false);
});

// F11 (Abnahme 14.12.2026): „Sitzung 14“ — gezählt wurden alle Termine (auch künftige und
// nicht erschienene) plus 1. Jetzt: nur wahrgenommene Termine bis jetzt.
test('sitzungenBisher: nur vergangene, wahrgenommene Termine', () => {
  const jetzt = new Date('2026-12-14T12:00:00Z');
  const t = (start_time, status) => ({ start_time, status });
  const termine = [
    t('2026-12-01T09:00:00Z', 'completed'), t('2026-12-02T09:00:00Z', 'confirmed'),
    t('2026-12-03T09:00:00Z', 'no_show'), t('2026-12-08T09:00:00Z', 'cancelled'),
    t('2026-12-14T09:00:00Z', 'completed'), t('2026-12-29T09:00:00Z', 'confirmed'),
    t('2027-01-05T09:00:00Z', 'pending'),
  ];
  assert.equal(sitzungenBisher(termine, jetzt), 3);
  assert.equal(sitzungenBisher([], jetzt), 0);
  assert.equal(sitzungenBisher(undefined, jetzt), 0);
});
