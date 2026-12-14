import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  markiereNichtErschienen,
  nichtErschienenSperrgrund,
  rebindeNoShowSitzungen,
  rueckfahrkarteRxId,
} from './termin-nicht-erschienen.js';

/**
 * Ein Supabase-Doppel fuer den Rueckweg (`rebindeNoShowSitzungen`):
 *   select().eq().maybeSingle()          — Rueckfahrkarte lesen
 *   update().eq().is().select()          — Rueckbindung einer einzelnen Zeile
 */
function doppel({ sitzungen = [], links = [], linksLeseFehler = null } = {}) {
  const log = { gebunden: [] };
  const zeilen = sitzungen.map(s => ({ ...s }));
  const kette = (patch) => {
    const f = {};
    const k = {
      select: () => k,
      eq: (sp, v) => { f[sp] = v; return k; },
      is: () => k,
      maybeSingle: async () => (linksLeseFehler
        ? { data: null, error: linksLeseFehler } : { data: { no_show_session_links: links }, error: null }),
      then: (ok, fehler) => {
        const s = zeilen.find(x => x.id === f.id);
        const frei = !!s && s.booking_id == null;
        if (frei) { Object.assign(s, patch); log.gebunden.push(f.id); }
        return Promise.resolve({ data: frei ? [{ id: f.id }] : [], error: null }).then(ok, fehler);
      },
    };
    return k;
  };
  return { log, zeilen, supabase: { from: () => ({ select: () => kette(), update: kette }) } };
}

/** Datenbank fuer den Hinweg: ein einziger RPC-Aufruf, kein direkter Tabellenzugriff. */
function rpcDoppel(antwort) {
  const rufe = [];
  return { rufe, supabase: {
    rpc: async (name, args) => { rufe.push([name, args]); return antwort; },
    from: () => { throw new Error('kein direkter Tabellenzugriff'); },
  } };
}

const KEIN_FORTSCHRITT = async () => null;

// --- markiereNichtErschienen --- (Schreiben und Sperren prueft api-backend/db/tests/0185_*.test.sql)

const B = { id: 'b1', start_time: '2026-12-10T09:00:00.000Z' };

test('ein Aufruf schreibt alles, der Fortschritt laeuft je Verordnung einmal', async () => {
  const d = rpcDoppel({ data: { freigegeben: 3, verordnungen: ['rx1', 'rx2'] }, error: null });
  const gesehen = [];
  const r = await markiereNichtErschienen({ supabase: d.supabase }, B, {
    grund: ' verschlafen ', fortschritt: async (_sb, id) => { gesehen.push(id); },
  });
  assert.deepEqual(d.rufe, [['termin_nicht_erschienen', { p_booking_id: 'b1', p_startzeit: B.start_time, p_grund: 'verschlafen' }]]);
  assert.deepEqual(gesehen, ['rx1', 'rx2']);
  assert.deepEqual(r, { freigegeben: 3, rezepte: ['rx1', 'rx2'] });
});

test('leerer Grund und Podologie-Termin ohne Einheiten', async () => {
  const d = rpcDoppel({ data: { freigegeben: 0, verordnungen: [] }, error: null });
  const r = await markiereNichtErschienen({ supabase: d.supabase }, B, { grund: '   ', fortschritt: KEIN_FORTSCHRITT });
  assert.equal(d.rufe[0][1].p_grund, null);
  assert.deepEqual(r, { freigegeben: 0, rezepte: [] });
});

test('Ablehnung der Datenbank kommt als verstaendlicher Text an, ohne Fortschrittspruefung', async () => {
  for (const [antwort, text] of [
    [{ data: null, error: { code: 'PT409', message: 'ABGESCHLOSSEN' } }, /inzwischen abgeschlossen/],
    [{ data: null, error: { code: 'PT409', message: 'ABGERECHNET' } }, /bereits abgerechnet/],
    [{ data: null, error: { code: 'PT409', message: 'RECHNUNG' } }, /Rechnung stornieren/],
    [{ data: null, error: { code: '40P01', message: 'deadlock detected' } }, /nicht bestätigt/],
    [{ data: null, error: null }, /nicht bestätigt/],
  ]) {
    await assert.rejects(markiereNichtErschienen({ supabase: rpcDoppel(antwort).supabase }, B, {
      fortschritt: () => assert.fail('darf nicht laufen'),
    }), text);
  }
});

test('ein Fehler in der Fortschrittspruefung dreht den Vorgang nicht zurueck', async () => {
  const d = rpcDoppel({ data: { freigegeben: 1, verordnungen: ['rx1'] }, error: null });
  const r = await markiereNichtErschienen({ supabase: d.supabase }, B, { fortschritt: async () => { throw new Error('netz'); } });
  assert.equal(r.freigegeben, 1);
});

test('ohne Termin-Id passiert nichts', async () => {
  const d = rpcDoppel(null);
  await assert.rejects(() => markiereNichtErschienen({ supabase: d.supabase }, null), /Termin fehlt/);
  assert.equal(d.rufe.length, 0);
});

// --- rebindeNoShowSitzungen ---

test('die Korrektur holt die freigegebene Einheit zurueck und zaehlt sie als erbracht', async () => {
  const d = doppel({
    links: [{ session_id: 's1', prescription_id: 'rx1', session_number: 3, heilmittel_index: null }],
    sitzungen: [{ id: 's1', booking_id: null, prescription_id: 'rx1', status: 'planned' }],
  });
  const r = await rebindeNoShowSitzungen(d.supabase, { id: 'b1' }, { fortschritt: KEIN_FORTSCHRITT });
  assert.equal(r.wiederverbunden, 1);
  assert.equal(d.zeilen[0].booking_id, 'b1');
  assert.equal(d.zeilen[0].status, 'done');
});

test('eine inzwischen neu verplante Einheit wird uebersprungen, nicht ueberschrieben', async () => {
  // Zwischen no_show und Korrektur koennen Tage liegen. Haengt die Einheit
  // inzwischen an einem Nachholtermin, gehoert sie dorthin.
  const d = doppel({
    links: [{ session_id: 's1', prescription_id: 'rx1', session_number: 3 }],
    sitzungen: [{ id: 's1', booking_id: 'b-neu', prescription_id: 'rx1', status: 'planned' }],
  });
  const r = await rebindeNoShowSitzungen(d.supabase, { id: 'b1' }, { fortschritt: KEIN_FORTSCHRITT });
  assert.equal(r.wiederverbunden, 0);
  assert.equal(r.uebersprungen, 1);
  assert.equal(d.zeilen[0].booking_id, 'b-neu');
});

test('doppelte Eintraege binden die Zeile nur einmal', async () => {
  const eintrag = { session_id: 's1', prescription_id: 'rx1', session_number: 3 };
  const d = doppel({
    links: [eintrag, eintrag],
    sitzungen: [{ id: 's1', booking_id: null, prescription_id: 'rx1', status: 'planned' }],
  });
  const r = await rebindeNoShowSitzungen(d.supabase, { id: 'b1' }, { fortschritt: KEIN_FORTSCHRITT });
  assert.equal(r.wiederverbunden, 1);
  assert.deepEqual(d.log.gebunden, ['s1']);
});

test('fehlt die Spalte, tut die Korrektur hier nichts — und stuerzt nicht ab', async () => {
  const d = doppel({ linksLeseFehler: { message: 'column does not exist' } });
  const r = await rebindeNoShowSitzungen(d.supabase, { id: 'b1' }, { fortschritt: KEIN_FORTSCHRITT });
  assert.deepEqual(r, { wiederverbunden: 0, uebersprungen: 0 });
});

test('die Fortschrittspruefung laeuft auch in der Gegenrichtung', async () => {
  const d = doppel({
    links: [{ session_id: 's1', prescription_id: 'rx1', session_number: 3 }],
    sitzungen: [{ id: 's1', booking_id: null, prescription_id: 'rx1', status: 'planned' }],
  });
  const gesehen = [];
  await rebindeNoShowSitzungen(d.supabase, { id: 'b1' }, { fortschritt: async (_sb, id) => { gesehen.push(id); } });
  assert.deepEqual(gesehen, ['rx1']);
});

// rueckfahrkarteRxId() — Panel-Rueckfall, wenn der Live-Join nach der
// Freigabe schon leer ist.
test('rueckfahrkarteRxId: no_show ohne Live-Join liefert die juengste prescription_id', () => {
  const booking = {
    status: 'no_show',
    no_show_session_links: [
      { session_id: 's1', prescription_id: 'rx-alt' },
      { session_id: 's2', prescription_id: 'rx-neu' },
    ],
  };
  assert.equal(rueckfahrkarteRxId(booking, null), 'rx-neu');
});

test('rueckfahrkarteRxId: ein lebender Join hat Vorrang, kein Rueckfall', () => {
  const booking = { status: 'no_show', no_show_session_links: [{ session_id: 's1', prescription_id: 'rx-alt' }] };
  assert.equal(rueckfahrkarteRxId(booking, { prescriptions: { id: 'rx-live' } }), null);
});

test('rueckfahrkarteRxId: kein no_show -> kein Rueckfall', () => {
  const booking = { status: 'confirmed', no_show_session_links: [{ session_id: 's1', prescription_id: 'rx-alt' }] };
  assert.equal(rueckfahrkarteRxId(booking, null), null);
});

test('rueckfahrkarteRxId: keine Rueckfahrkarte -> null statt Absturz', () => {
  assert.equal(rueckfahrkarteRxId({ status: 'no_show' }, null), null);
  assert.equal(rueckfahrkarteRxId({ status: 'no_show', no_show_session_links: [] }, null), null);
});

test('C-02 (#419): Zukunftstermin darf nicht als nicht erschienen markiert werden', async () => {
  const jetzt = Date.parse('2026-12-13T12:00:00Z');
  assert.equal(nichtErschienenSperrgrund('2026-12-15T10:00:00Z', jetzt), 'Termin liegt in der Zukunft');
  assert.equal(nichtErschienenSperrgrund('2026-12-13T12:00:00Z', jetzt), '');
  assert.equal(nichtErschienenSperrgrund('2026-12-10T10:00:00Z', jetzt), '');

  let dbBeruehrt = false;
  const supabase = { rpc: () => { dbBeruehrt = true; throw new Error('darf nicht aufgerufen werden'); } };
  await assert.rejects(
    () => markiereNichtErschienen({ supabase }, { id: 'b-fut', start_time: '2026-12-15T10:00:00Z' }, { jetzt }),
    /Termin liegt in der Zukunft/,
  );
  assert.equal(dbBeruehrt, false);
});
