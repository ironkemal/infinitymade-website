import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { ladeErsteErbrachteEinheiten } from './verordnung-fristen-laden.js';

// Befund A2 (01.12.2026): Nachweis „erbrachte Einheit“ je Verordnung ohne `behandlungsbeginn`.
function client(/** @type {any[]} */ aufrufe) {
  return createClient('https://test.invalid', 'k', { auth: { persistSession: false }, global: {
    fetch: async (/** @type {any} */ url) => {
      const u = new URL(url); aufrufe.push(u);
      const ids = (u.searchParams.get(u.pathname.endsWith('prescription_sessions') ? 'prescription_id' : 'verordnung_id') || '').replace(/^in\.\(|\)$/g, '').split(',');
      let rows = [];
      if (u.pathname.endsWith('prescription_sessions')) {
        assert.equal(u.searchParams.get('status'), 'in.(done,completed)');
        rows = [{ prescription_id: 'RX-P', done_at: '2026-11-06T23:30:00Z' }, { prescription_id: 'RX-P', done_at: '2026-11-10T08:00:00Z' }].filter((r) => ids.includes(r.prescription_id));
      } else {
        assert.equal(u.searchParams.get('storniert_am'), 'is.null');
        rows = [{ verordnung_id: 'RX-D', behandlungsdatum: '2026-11-12' }].filter((r) => ids.includes(r.verordnung_id));
      }
      return new Response(JSON.stringify(rows), { headers: { 'Content-Type': 'application/json' } });
    } } });
}

test('Erste erbrachte Einheit: Physio-Sitzung (Berliner Datum) und Podologie-Behandlung; nur Kandidaten ohne Beginn', async () => {
  /** @type {any[]} */
  const aufrufe = [];
  const karte = await ladeErsteErbrachteEinheiten(client(aufrufe), [
    { id: 'RX-P', ausstellungsdatum: '2026-11-03', therapie_bereich: 'physio' },
    { id: 'RX-D', ausstellungsdatum: '2026-11-03', therapie_bereich: 'podo' },
    { id: 'RX-B', ausstellungsdatum: '2026-11-03', behandlungsbeginn: '2026-11-05' },
    { id: 'RX-O', ausstellungsdatum: '2026-11-03' },
  ]);
  assert.equal(karte.get('RX-P'), '2026-11-07');   // 23:30 UTC = 00:30 Berlin am 07.11.
  assert.equal(karte.get('RX-D'), '2026-11-12');
  assert.equal(karte.has('RX-B'), false);
  assert.equal(karte.has('RX-O'), false);
  assert.ok(aufrufe.every((u) => !/RX-B/.test(u.search)), 'Verordnungen mit Beginn werden nicht abgefragt');
});

test('Erste erbrachte Einheit: keine Kandidaten -> keine Abfrage; Fehler -> leere Karte (Anzeige wie bisher)', async () => {
  /** @type {any[]} */
  const aufrufe = [];
  assert.equal((await ladeErsteErbrachteEinheiten(client(aufrufe), [{ id: 'X', behandlungsbeginn: '2026-11-01', ausstellungsdatum: '2026-10-30' }])).size, 0);
  assert.equal(aufrufe.length, 0);
  const kaputt = createClient('https://test.invalid', 'k', { auth: { persistSession: false }, global: { fetch: async () => new Response('{"message":"x"}', { status: 500 }) } });
  assert.equal((await ladeErsteErbrachteEinheiten(kaputt, [{ id: 'RX-P', ausstellungsdatum: '2026-11-03' }])).size, 0);
});

test('M-24 (#419): erledigte Sitzung ohne done_at (Fallback created_at) & Teilfehler in Podologie werfen Physio nicht weg', async () => {
  const teilKaputt = createClient('https://test.invalid', 'k', {
    auth: { persistSession: false },
    global: {
      fetch: async (/** @type {any} */ url) => {
        const u = new URL(url);
        if (u.pathname.endsWith('prescription_sessions')) {
          return new Response(JSON.stringify([{ prescription_id: 'RX-1', done_at: null, created_at: '2026-12-02T09:30:00Z' }]), {
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('{"message":"podo-fehler"}', { status: 500 });
      },
    },
  });
  const karte = await ladeErsteErbrachteEinheiten(teilKaputt, [{ id: 'RX-1', ausstellungsdatum: '2026-11-30', therapie_bereich: 'physio' }]);
  assert.equal(karte.get('RX-1'), '2026-12-02');
});

test('E6f: Ergo und Logo zählen nur `done` mit `done_at`, wie Prüfung und Maske', async () => {
  const zeilen = [
    { prescription_id: 'RX-E', status: 'done', done_at: null, created_at: '2026-11-04T08:00:00Z' },
    { prescription_id: 'RX-E', status: 'completed', done_at: '2026-11-05T08:00:00Z' },
    { prescription_id: 'RX-E', status: 'done', done_at: '2026-11-10T22:30:00Z' },
    { prescription_id: 'RX-L', status: 'done', done_at: null, created_at: '2026-11-04T08:00:00Z' },
  ];
  const sb = createClient('https://test.invalid', 'k', { auth: { persistSession: false }, global: {
    fetch: async (/** @type {any} */ url) => new Response(JSON.stringify(new URL(url).pathname.endsWith('prescription_sessions') ? zeilen : []), { headers: { 'Content-Type': 'application/json' } }) } });
  const karte = await ladeErsteErbrachteEinheiten(sb, [
    { id: 'RX-E', ausstellungsdatum: '2026-11-03', therapie_bereich: 'ergo' },
    { id: 'RX-L', ausstellungsdatum: '2026-11-03', therapie_bereich: 'stimme' },
  ]);
  assert.deepEqual([...karte], [['RX-E', '2026-11-10']]);
});
