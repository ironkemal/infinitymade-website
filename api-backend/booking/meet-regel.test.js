import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { meetErlaubt } from './meet-regel.js';

test('kein Meet ohne Online-Leistung', () => {
  assert.equal(meetErlaubt(null), false);
  assert.equal(meetErlaubt({ is_online_meeting: false, kostentraeger_typ: 'privat' }), false);
});

test('kein Meet für Kassenleistungen (Typ gkv oder alte Leistung mit GKV-Position)', () => {
  assert.equal(meetErlaubt({ is_online_meeting: true, kostentraeger_typ: 'gkv' }), false);
  assert.equal(meetErlaubt({ is_online_meeting: true, kostentraeger_typ: null, gkv_position_nr: '78100' }), false);
});

test('Meet für Privat, Selbstzahler, BG und Online-Leistung ohne Kassenbezug', () => {
  for (const typ of ['privat', 'selbstzahler', 'bg']) {
    assert.equal(meetErlaubt({ is_online_meeting: true, kostentraeger_typ: typ, gkv_position_nr: '78100' }), true, typ);
  }
  assert.equal(meetErlaubt({ is_online_meeting: true, kostentraeger_typ: null, gkv_position_nr: '  ' }), true);
});

test('server.js legt Meet nur über meetErlaubt an', () => {
  const src = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(src, /if \(meetErlaubt\(service\) && integ && integ\.access_token\)/);
  assert.doesNotMatch(src, /if \(service\.is_online_meeting && integ/);
});
