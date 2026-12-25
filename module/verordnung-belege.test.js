import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ART_TEXT, KOPIE_HINWEIS, entferneScan, ladeBelege } from './verordnung-belege.js';

const lies = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

function fake(antwort) {
  const rufe = [];
  const q = { select: (s) => { rufe.push(['select', s]); return q; }, eq: (k, v) => { rufe.push([k, v]); return q; },
    order: () => q, then: (r) => Promise.resolve(antwort).then(r) };
  return { rufe, from: (t) => { rufe.push(['from', t]); return q; } };
}

test('Akte sucht über den Patienten der Verordnung, nicht über die Spalte am Dokument', async () => {
  const sb = fake({ data: [{ id: 1 }], error: null });
  assert.deepEqual(await ladeBelege(sb, { ownerId: 'o', patientId: 'p' }), [{ id: 1 }]);
  assert.ok(sb.rufe.some(([k, v]) => k === 'prescriptions.patient_id' && v === 'p'));
  assert.ok(!sb.rufe.some(([k]) => k === 'patient_id'));
  assert.ok(sb.rufe.some(([k, v]) => k === 'select' && v.includes('prescriptions!inner(')));
  const vo = fake({ data: [], error: null });
  await ladeBelege(vo, { ownerId: 'o', prescriptionId: 'r' });
  assert.ok(vo.rufe.some(([k, v]) => k === 'prescription_id' && v === 'r'));
});

test('Lesefehler wird geworfen, nicht als leere Liste gezeigt', async () => {
  await assert.rejects(ladeBelege(fake({ data: null, error: new Error('x') }), { ownerId: 'o', patientId: 'p' }));
});

test('Jede Art aus der Datenbank hat einen Text', () => {
  const zeile = lies('../db/SCHEMA.sql').match(/prescription_documents_art_check CHECK \((.*)\);/)[1];
  assert.deepEqual([...zeile.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]).sort(), Object.keys(ART_TEXT).sort());
});

test('Gründe der Oberfläche und des Servers stimmen überein', () => {
  const server = lies('../api-backend/routes/verordnung-scan.js').match(/ENTFERNEN_GRUENDE = \[(.*)\]/)[1];
  const hier = lies('./verordnung-belege.js').match(/const GRUENDE = \[([\s\S]*?)\n\];/)[1];
  assert.deepEqual([...server.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]), [...hier.matchAll(/\['([a-z_]+)'/g)].map((m) => m[1]));
});

test('Entfernen ruft den Server mit Grund und meldet dessen Text', async () => {
  const echt = globalThis.fetch; let ruf;
  const u = { supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } }, apiBasis: '/api' };
  try {
    globalThis.fetch = async (url, o) => { ruf = { url, o }; return new Response('{"ok":true}'); };
    await entferneScan(u, 7, 'unlesbar');
    assert.equal(ruf.url, '/api/verordnung-scan/7/entfernen');
    assert.equal(ruf.o.body, '{"grund":"unlesbar"}');
    globalThis.fetch = async () => new Response('{"error":"Nein."}', { status: 403 });
    await assert.rejects(entferneScan(u, 7, 'unlesbar'), /^Error: Nein\.$/);
  } finally { globalThis.fetch = echt; }
});

test('Texte versprechen nicht, dass die Kopie das Papier ersetzt; nichts wird als HTML eingesetzt', () => {
  assert.match(KOPIE_HINWEIS, /^Kopie .*Papierverordnung wird für die Abrechnung weiterhin benötigt/);
  for (const datei of ['./verordnung-belege.js', './rezept-beleg.js']) assert.doesNotMatch(lies(datei), /innerHTML|insertAdjacentHTML|revisionssicher|rechtssicher/);
});
