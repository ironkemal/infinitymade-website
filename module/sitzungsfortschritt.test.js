import { test } from 'node:test';
import assert from 'node:assert/strict';
import { istFertigBehandelt, hauptbuchFuehrtStatus, pruefeVerordnungsfortschritt } from './sitzungsfortschritt.js';

// Der Fehler, wegen dem es diese Datei gibt (Ops-Karte 12.08.2026):
// nie verplante Platzhalter-Sitzungen hielten das Rezept ewig von 'bereit' fern.
// Sie tauchen hier gar nicht mehr auf — `offen` zählt nur Sitzungen MIT Termin.
test('erbrachte Einheiten schlagen offene Platzhalter', () => {
  assert.equal(istFertigBehandelt({ offen: 0, erbracht: 6, einheiten: 6 }), true);
});

test('mehr erbracht als verordnet gilt ebenfalls als fertig', () => {
  assert.equal(istFertigBehandelt({ offen: 0, erbracht: 7, einheiten: 6 }), true);
});

// Die Gegenprobe: ohne diese Hälfte der Regel wäre ein Rezept über 6 Einheiten
// schon nach dem ersten abgehakten Termin abrechnungsbereit.
test('abgebrochene Serie wird NICHT automatisch bereit', () => {
  assert.equal(istFertigBehandelt({ offen: 0, erbracht: 5, einheiten: 6 }), false);
  assert.equal(istFertigBehandelt({ offen: 0, erbracht: 1, einheiten: 6 }), false);
});

test('ein offener Termin blockiert immer', () => {
  assert.equal(istFertigBehandelt({ offen: 1, erbracht: 6, einheiten: 6 }), false);
});

test('ohne verordnete Einheitenzahl reicht: nichts mehr offen', () => {
  assert.equal(istFertigBehandelt({ offen: 0, erbracht: 3, einheiten: null }), true);
  assert.equal(istFertigBehandelt({ offen: 2, erbracht: 3, einheiten: null }), false);
});

// ─── Podologie: der Status gehört der Abrechnungsmaske (18.09.2026) ─────────
// Podologie-Verordnungen tragen jetzt ebenfalls Zeilen in prescription_sessions
// (Sitzungsplan). Ohne diese Kapsel stünde ihr Status unter zwei Zählern — und
// der aus dem Hauptbuch käme nie auf 'fertig', weil dort für die Podologie nie
// ein 'done' gesetzt wird: die Verordnung erschiene lautlos nie in der §302-Liste.
test('nur die Podologie gibt den Status an die Abrechnungsmaske ab', () => {
  assert.equal(hauptbuchFuehrtStatus('podo'), false);
  for (const b of ['physio', 'ergo', 'stimme', 'ernaehrung', null, undefined]) {
    assert.equal(hauptbuchFuehrtStatus(b), true, String(b));
  }
});

/** Attrappe, die jede Schreibabfrage mitschreibt. */
function attrappe(rx) {
  const schreib = [];
  const kette = (tabelle) => {
    const q = {
      _t: tabelle,
      select: () => q, eq: () => q, not: () => q, is: () => q, in: () => q,
      update: (p) => { schreib.push({ tabelle, patch: p }); return q; },
      maybeSingle: async () => ({ data: rx }),
      then: (f) => f({ count: 0, data: null }),
    };
    return q;
  };
  return { schreib, client: { from: kette } };
}

test('Podologie: pruefeVerordnungsfortschritt schreibt NICHTS und meldet null', async () => {
  const { schreib, client } = attrappe({ anzahl_einheiten: 6, therapie_bereich: 'podo' });
  assert.equal(await pruefeVerordnungsfortschritt(client, 'rx-1'), null);
  assert.deepEqual(schreib, [], 'kein Statusschreiben für die Podologie');
});

test('Physio: pruefeVerordnungsfortschritt läuft weiter wie bisher', async () => {
  const { schreib, client } = attrappe({ anzahl_einheiten: 6, therapie_bereich: 'physio' });
  const r = await pruefeVerordnungsfortschritt(client, 'rx-2');
  assert.equal(r.einheiten, 6);
  assert.ok(schreib.some(w => w.patch.status === 'in_therapy'), 'Status wird gehoben');
});

test('Entwurf wird durch Sitzungsautomatik weder bestätigt noch abrechnungsbereit', async () => {
  const { schreib, client } = attrappe({ anzahl_einheiten:6, therapie_bereich:'physio', status:'parsed' });
  assert.equal(await pruefeVerordnungsfortschritt(client, 'rx-entwurf'), null);
  assert.deepEqual(schreib, []);
});

// ─── Befund A2 (01.12.2026): Behandlungsbeginn auf dem Korrekturweg ─────────
// „nicht erschienen“ -> erledigt setzte den Termin VOR den Sitzungen auf completed; der Trigger
// physio_beginn_nach_terminabschluss (0124) fand so keine erledigte Sitzung, `behandlungsbeginn`
// blieb leer und die Verordnung hing weiter in der Beginn-Frist. Gleiche Regeln wie der Trigger.
import { createClient } from '@supabase/supabase-js';

function echterClient(rx, { erbracht = 2, ersteDone = '2026-11-06T23:30:00Z' } = {}) {
  /** @type {any[]} */
  const schreib = [];
  const sb = createClient('https://test.invalid', 'k', { auth: { persistSession: false }, global: {
    fetch: async (/** @type {any} */ url, /** @type {any} */ init = {}) => {
      const u = new URL(url); const m = init.method || 'GET';
      const json = (d, h = {}) => new Response(JSON.stringify(d), { headers: { 'Content-Type': 'application/json', ...h } });
      if (m === 'PATCH') { schreib.push({ pfad: u.pathname, q: Object.fromEntries(u.searchParams), body: JSON.parse(init.body) }); return json([]); }
      if (u.pathname.endsWith('/prescriptions')) return json(rx);
      if (u.searchParams.get('select') === 'done_at') return json(ersteDone ? [{ done_at: ersteDone }] : []);
      const n = u.searchParams.get('status') === 'eq.done' ? erbracht : 0;
      return new Response(null, { status: 200, headers: { 'Content-Range': `*/${n}` } });
    } } });
  return { sb, schreib };
}

test('A2 Physio: erbrachte Sitzung zieht behandlungsbeginn nach (Berliner Datum, nur leer/später, vor Statuswechsel)', async () => {
  const { sb, schreib } = echterClient({ anzahl_einheiten: 10, therapie_bereich: 'physio', status: 'in_therapy' });
  await pruefeVerordnungsfortschritt(sb, 'rx-a2');
  const beginn = schreib.findIndex((w) => 'behandlungsbeginn' in w.body);
  assert.ok(beginn >= 0, 'Beginn wird geschrieben');
  assert.deepEqual(schreib[beginn].body, { behandlungsbeginn: '2026-11-07' });
  assert.equal(schreib[beginn].q.id, 'eq.rx-a2');
  assert.equal(schreib[beginn].q.therapie_bereich, 'eq.physio');
  assert.equal(schreib[beginn].q.status, 'in.(confirmed,in_therapy)');
  assert.equal(schreib[beginn].q.or, '(behandlungsbeginn.is.null,behandlungsbeginn.gt.2026-11-07)');
  assert.equal(schreib[beginn].q.belegnummer, 'is.null', 'festgeschriebene VO bleibt unberührt');
  const status = schreib.findIndex((w) => 'status' in w.body);
  assert.ok(status > beginn, 'Beginn vor dem Statuswechsel (completed sperrt den Trigger-Weg)');
});

test('A2: ohne erbrachte Sitzung, bei Ergo und bei Entwurf kein Beginn', async () => {
  for (const [rx, opt] of [
    [{ anzahl_einheiten: 10, therapie_bereich: 'physio', status: 'confirmed' }, { erbracht: 0, ersteDone: null }],
    [{ anzahl_einheiten: 10, therapie_bereich: 'ergo', status: 'in_therapy' }, {}],
    [{ anzahl_einheiten: 10, therapie_bereich: 'physio', status: 'parsed' }, {}],
  ]) {
    const { sb, schreib } = echterClient(rx, opt);
    await pruefeVerordnungsfortschritt(sb, 'rx-x');
    assert.ok(!schreib.some((w) => 'behandlungsbeginn' in w.body), JSON.stringify(rx));
  }
});
