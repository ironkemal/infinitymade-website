// Phase G (09.12.2026): Körperkarte im Physio-Befund — Seitenlogik und Umschalten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ZONEN, koerperSeite, zoneGewaehlt, zoneUmschalten, ansichtSvg } from './koerperkarte.js';
import { REGIONEN } from './physio-befund-katalog.js';

const neu = (reg, seite) => ({ seite, charakter: [] });
const reg = (id) => REGIONEN.find((r) => r.id === id);

test('Seiten: vorn gespiegelt, hinten nicht', () => {
  assert.equal(koerperSeite('vorn', 'l'), 'rechts');
  assert.equal(koerperSeite('vorn', 'r'), 'links');
  assert.equal(koerperSeite('hinten', 'l'), 'links');
  assert.equal(koerperSeite('hinten', undefined), null);
});

test('Jede Zone gehört zu einer Katalog-Region; seitige Regionen haben Seiten', () => {
  for (const ansicht of ['vorn', 'hinten']) {
    for (const z of ZONEN[ansicht]) {
      const r = reg(z.region);
      assert.ok(r, `${ansicht}: ${z.region}`);
      assert.equal(Boolean(z.bild), r.seitig, `${ansicht}: ${z.region}`);
    }
  }
  const alle = new Set([...ZONEN.vorn, ...ZONEN.hinten].map((z) => z.region));
  for (const r of REGIONEN) assert.ok(alle.has(r.id), `Region ohne Zone: ${r.id}`);
});

test('Umschalten: neu, andere Seite = beidseits, zurück, ab', () => {
  const regionen = {};
  assert.equal(zoneUmschalten(regionen, reg('Knie'), 'links', neu), 'neu');
  assert.equal(regionen.Knie.seite, 'links');
  assert.equal(zoneUmschalten(regionen, reg('Knie'), 'rechts', neu), 'seite');
  assert.equal(regionen.Knie.seite, 'beidseits');
  assert.ok(zoneGewaehlt(regionen, 'Knie', 'links') && zoneGewaehlt(regionen, 'Knie', 'rechts'));
  assert.equal(zoneUmschalten(regionen, reg('Knie'), 'links', neu), 'seite');
  assert.equal(regionen.Knie.seite, 'rechts');
  assert.equal(zoneUmschalten(regionen, reg('Knie'), 'rechts', neu), 'ab');
  assert.equal(regionen.Knie, undefined);
  assert.equal(zoneUmschalten(regionen, reg('LWS'), null, neu), 'neu');
  assert.equal(regionen.LWS.seite, null);
  assert.equal(zoneUmschalten(regionen, reg('LWS'), null, neu), 'ab');
});

test('SVG: gewählte Zone markiert, Beschriftung escaped, nur CSS-Variablen', () => {
  const svg = ansichtSvg('vorn', { Schulter: { seite: 'rechts' } }, REGIONEN);
  assert.match(svg, /aria-label="Schulter rechts"[^>]*data-region="Schulter" data-seite="rechts"|aria-pressed="true" aria-label="Schulter rechts"/);
  assert.doesNotMatch(svg, /#[0-9a-f]{3,6}\b/i, 'keine festen Farben (Dark Theme)');
});
