import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { speichereBlankoHeilmittel } from './blanko-heilmittel.js';
import { blankoHeilmittelFuerDg } from '../billing/codes/ergo-125a.js';

const [A, B] = blankoHeilmittelFuerDg('SB1', { mitTelemed: false, mitUebergreifend: false });
const RX = { id: 'r1', owner_id: 't1', updated_at: '2026-12-30T10:00:00Z', therapie_bereich: 'ergo', is_blanko: true, diagnosegruppe: 'SB1', status: 'confirmed' };

/** Kleine Datenbank: eine Verordnung, Filter wirken, der Schreibvorgang wird festgehalten. */
function db(rx, { fehler = null } = {}) {
  const geschrieben = [];
  return { geschrieben, from: () => {
    let patch = null; const filter = [];
    const passt = () => filter.every(([k, v]) => rx?.[k] === v);
    const q = {
      select: () => (patch ? Promise.resolve(fehler ? { data: null, error: fehler } : { data: passt() ? (geschrieben.push(patch), [{ id: rx.id, updated_at: patch.updated_at }]) : [], error: null }) : q),
      update: (p) => { patch = p; return q; }, eq: (k, v) => { filter.push([k, v]); return q; }, is: (k, v) => { filter.push([k, v]); return q; },
      maybeSingle: async () => ({ data: passt() ? rx : null, error: null }),
    };
    return q;
  } };
}
const ruf = (d, extra = {}) => speichereBlankoHeilmittel(d, { tenantId: 't1', id: 'r1', items: [{ code: A.hpnr }, { code: B.hpnr }], ...extra });

test('Speichert nur die Heilmittelauswahl, alles andere an der Verordnung bleibt', async () => {
  const d = db(RX); const r = await ruf(d);
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(d.geschrieben[0]).sort(), ['heilmittel_items', 'updated_at']);
  assert.deepEqual(d.geschrieben[0].heilmittel_items.map((i) => i.code), [A.hpnr, B.hpnr]);
});

test('Fremde Praxis, veralteter Stand, abgerechnet, kein Ergo-Blanko, falsche Position: nichts wird geschrieben', async () => {
  for (const [rx, extra, status] of [
    [RX, { tenantId: 't2' }, 404], [RX, { erwartetUpdatedAt: '2026-12-30T09:00:00Z' }, 409],
    [{ ...RX, belegnummer: '1' }, {}, 409], [{ ...RX, abrechnung_status: 'gesendet' }, {}, 409], [{ ...RX, extern_abgerechnet_am: '2026-12-01' }, {}, 409],
    [{ ...RX, is_blanko: false }, {}, 422], [{ ...RX, therapie_bereich: 'physio' }, {}, 422], [RX, { items: [{ code: '54102' }] }, 422], [{ ...RX, diagnosegruppe: 'EN1' }, {}, 422],
  ]) {
    const d = db(rx); const r = await ruf(d, extra);
    assert.equal(r.status, status, JSON.stringify([rx, extra, r.body])); assert.equal(d.geschrieben.length, 0);
  }
});

test('Verwendetes Heilmittel: die Sperre der Datenbank kommt als Klartext an', async () => {
  const r = await ruf(db(RX, { fehler: { code: 'PT409', message: 'HEILMITTEL_IN_VERWENDUNG' } }));
  assert.equal(r.status, 409); assert.equal(r.body.code, 'HEILMITTEL_IN_VERWENDUNG');
});

test('Die Oberfläche nutzt diesen Weg und nicht den alles ersetzenden PATCH', () => {
  const quelle = readFileSync(new URL('../../module/ergo-blanko-behandlung.js', import.meta.url), 'utf8');
  assert.match(quelle, /\/blanko-heilmittel`/); assert.doesNotMatch(quelle, /method: 'PATCH'/);
});
