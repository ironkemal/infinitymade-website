import test from 'node:test';
import assert from 'node:assert/strict';
import { passendeLeistungId } from './verordnung-leistung-match.js';

const dienste = [
  { id: 'nagelspange', title: 'Nagelspangenbehandlung', code: '' },
  { id: 'podo-gross', title: 'Podologische Behandlung (groß)', code: '', gkv_position_nr: '02501' },
  { id: 'befund', title: 'Eingangsbefundung', code: '78040' },
];

test('HPNR-Treffer geht vor Freitext', () => {
  const rx = { heilmittel: 'Podologische Behandlung (groß)', heilmittel_position: '02501' };
  assert.equal(passendeLeistungId(rx, dienste), 'podo-gross');
});

test('Freitext bidirektional: langer Verordnungstext, kurzer Titel', () => {
  const rx = { heilmittel: 'Podologische Behandlung (groß)' };
  assert.equal(passendeLeistungId(rx, dienste), 'podo-gross');
});

test('Code-Treffer ueber heilmittel_position', () => {
  const rx = { heilmittel_position: '78040' };
  assert.equal(passendeLeistungId(rx, dienste), 'befund');
});

test('ohne Treffer null statt Rueckfall auf die erste Leistung (Ops #306)', () => {
  const rx = { heilmittel: 'Manuelle Lymphdrainage', heilmittel_position: '99999' };
  assert.equal(passendeLeistungId(rx, dienste), null);
});

test('leere/keine Verordnungsangaben ergeben null', () => {
  assert.equal(passendeLeistungId({}, dienste), null);
  assert.equal(passendeLeistungId(null, dienste), null);
});

test('keine Leistungen im Katalog ergibt null', () => {
  assert.equal(passendeLeistungId({ heilmittel: 'egal' }, []), null);
});

test('Chrome1911 · KG trifft eindeutige Katalogleistung, keine Geräteleistung', () => {
  const geraet = { id: 'geraet', title: 'KG-Gerät', gkv_position_nr: '20507' };
  const kg = { id: 'einzel', title: 'Krankengymnastik', gkv_position_nr: '20501' };
  assert.equal(passendeLeistungId({ heilmittel: 'KG' }, [geraet, kg]), 'einzel');
  assert.equal(passendeLeistungId({ heilmittel: 'KG' }, [geraet]), null);
  assert.equal(passendeLeistungId({ heilmittel: 'KG' }, [kg, { ...kg, id: 'zweite' }]), null);
});

test('Logopädie: eine gesperrte Position (Telemedizin, 33303) wird nie vorgeschlagen', () => {
  const tele = { id: 'tele', title: 'Sprachtherapie Einzeltherapie 30 Min. (Telemedizin)', code: 'X3122' };
  const einzel = { id: 'einzel', title: 'Einzeltherapie 30', code: 'X3102' };
  for (const rx of [{ heilmittel: 'Sprachtherapie Einzeltherapie 30 Min.', heilmittel_position: '33102' }, { heilmittel: 'Sprachtherapie Einzeltherapie 30 Min.' },
    { heilmittel: 'x', heilmittel_position: '33122' }, { heilmittel: 'X3122 – Telemedizin', heilmittel_position: 'X3122' }]) {
    assert.notEqual(passendeLeistungId(rx, [tele]), 'tele', JSON.stringify(rx));
    assert.notEqual(passendeLeistungId(rx, [{ ...tele, code: '', gkv_position_nr: '33122' }]), 'tele', JSON.stringify(rx));
  }
  assert.equal(passendeLeistungId({ heilmittel: 'Einzeltherapie 30', heilmittel_position: '33102' }, [tele, einzel]), 'einzel');
  assert.equal(passendeLeistungId({ heilmittel: 'Bericht', heilmittel_position: '33303' }, [{ id: 'b', title: 'Bericht', code: 'X3303' }]), null);
});
