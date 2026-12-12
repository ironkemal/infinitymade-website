import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holeNachruecker, uebernimmSlot, machtWiederWartend } from './warteliste-nachruecker.js';

// ── Hilfsattrappen ─────────────────────────────────────────────────────────

/**
 * Minimaler Supabase-Ersatz: merkt sich, was eingefügt werden sollte.
 * @param {{ fehler?: { message?: string } | null }} [opts]
 */
function fakeSupabase({ fehler = null } = {}) {
  /** @type {{ tabelle?: string, payload?: Record<string, unknown> }} */
  const gesehen = {};
  return {
    gesehen,
    /** @param {string} tabelle */
    from(tabelle) {
      gesehen.tabelle = tabelle;
      return {
        /** @param {Record<string, unknown>} payload */
        insert(payload) {
          gesehen.payload = payload;
          return {
            select: () => ({
              single: async () => fehler
                ? { data: null, error: fehler }
                : { data: { id: 'neu-1' }, error: null },
            }),
          };
        },
      };
    },
  };
}

/**
 * @typedef {{ ok?: boolean, status?: number, body?: Record<string, unknown> }} FakeResponse
 * @typedef {((url: string, opts?: RequestInit) => Promise<{ ok: boolean, status: number, json: () => Promise<Record<string, unknown>> }>) & { rufe: Array<{ url: string, opts: RequestInit | undefined }> }} FakeFetch
 */

/**
 * @param {Array<FakeResponse | Error>} antworten
 * @returns {FakeFetch}
 */
function fakeFetch(antworten) {
  /** @type {Array<{ url: string, opts: RequestInit | undefined }>} */
  const rufe = [];
  /** @type {FakeFetch} */
  const fn = Object.assign(
    /** @param {string} url @param {RequestInit} [opts] */
    async (url, opts) => {
      rufe.push({ url, opts });
      const a = antworten.shift();
      if (!a) return { ok: true, status: 200, json: async () => ({}) };
      if (a instanceof Error) throw a;
      return {
        ok: a.ok !== false,
        status: a.status || 200,
        json: async () => a.body || {},
      };
    },
    { rufe },
  );
  global.fetch = /** @type {typeof fetch} */ (/** @type {unknown} */ (fn));
  return fn;
}

const SLOT = {
  id: 'alt-1',
  user_id: 'mitarbeiter-7',
  service_id: 'leistung-praxis',
  start_time: '2026-09-10T08:00:00.000Z',
  end_time: '2026-09-10T08:20:00.000Z',
};

const EINTRAG = {
  id: 'wl-1',
  lead_id: 'lead-9',
  service_id: null,
  notes: 'Nur vormittags',
  leads: { first_name: 'Anna', last_name: 'Bauer', phone: '0221 123', email: 'a@b.de' },
};

// ── holeNachruecker ────────────────────────────────────────────────────────

test('holeNachruecker fragt die Match-Route mit der Termin-ID', async () => {
  const mockFetch = fakeFetch([{ body: { candidates: [EINTRAG], total: 1 } }]);
  const r = await holeNachruecker({ apiBase: '/api', token: 'tok', bookingId: 'alt-1' });
  assert.equal(r.total, 1);
  assert.equal(mockFetch.rufe[0].url, '/api/warteliste/match');
  assert.deepEqual(JSON.parse(String(mockFetch.rufe[0].opts?.body)), { booking_id: 'alt-1' });
});

// Der Abgleich ist Zusatzhilfe. Fällt er aus, darf die Absage nicht daran
// scheitern — der Aufrufer fängt, aber nur wenn hier auch wirklich geworfen wird.
test('holeNachruecker wirft bei HTTP-Fehler', async () => {
  fakeFetch([{ ok: false, status: 503 }]);
  await assert.rejects(
    () => holeNachruecker({ apiBase: '/api', token: 'tok', bookingId: 'alt-1' }),
    /HTTP 503/,
  );
});

// ── uebernimmSlot ──────────────────────────────────────────────────────────

test('der neue Termin erbt Fenster und Mitarbeiter:in des abgesagten', async () => {
  const supabase = fakeSupabase();
  fakeFetch([{ body: {} }]);

  const r = await uebernimmSlot({
    supabase, apiBase: '/api', token: 'tok',
    eintrag: EINTRAG, slot: SLOT, ownerId: 'owner-1',
  });

  assert.equal(r.ok, true);
  assert.equal(r.bookingId, 'neu-1');
  assert.equal(supabase.gesehen.tabelle, 'bookings');
  const p = supabase.gesehen.payload || {};
  // Uhrzeit und Mitarbeiter:in dürfen NICHT abweichen, sonst kollidiert der
  // neue Termin mit dem nächsten im Kalender.
  assert.equal(p.user_id, 'mitarbeiter-7');
  assert.equal(p.start_time, SLOT.start_time);
  assert.equal(p.end_time, SLOT.end_time);
  assert.equal(p.owner_id, 'owner-1');
  assert.equal(p.lead_id, 'lead-9');
  assert.equal(p.customer_name, 'Anna Bauer');
  assert.equal(p.customer_phone, '0221 123');
  assert.equal(p.status, 'confirmed');
});

// Der Wartende hat sich für eine bestimmte Leistung eingetragen — die gilt,
// nicht die des abgesagten Termins.
test('Wunschleistung der Warteliste schlägt die des abgesagten Termins', async () => {
  const supabase = fakeSupabase();
  fakeFetch([{ body: {} }]);
  await uebernimmSlot({
    supabase, apiBase: '/api', token: 'tok',
    eintrag: { ...EINTRAG, service_id: 'leistung-wunsch' }, slot: SLOT, ownerId: 'owner-1',
  });
  assert.equal(supabase.gesehen.payload?.service_id, 'leistung-wunsch');
});

test('ohne Wunschleistung bleibt die des abgesagten Termins', async () => {
  const supabase = fakeSupabase();
  fakeFetch([{ body: {} }]);
  await uebernimmSlot({
    supabase, apiBase: '/api', token: 'tok',
    eintrag: EINTRAG, slot: SLOT, ownerId: 'owner-1',
  });
  assert.equal(supabase.gesehen.payload?.service_id, 'leistung-praxis');
});

// Phase D (09.12.2026): erst beanspruchen (nur aus „wartend“), dann Termin anlegen, dann verknüpfen.
test('der Wartelisten-Eintrag wird erst beansprucht, dann mit dem Termin verknüpft', async () => {
  const supabase = fakeSupabase();
  const mockFetch = fakeFetch([{ body: {} }, { body: {} }]);
  await uebernimmSlot({
    supabase, apiBase: '/api', token: 'tok',
    eintrag: EINTRAG, slot: SLOT, ownerId: 'owner-1',
  });
  assert.equal(mockFetch.rufe.length, 2);
  const [anspruch, verknuepfung] = mockFetch.rufe;
  assert.equal(anspruch.url, '/api/warteliste/wl-1');
  assert.equal(anspruch.opts?.method, 'PATCH');
  assert.deepEqual(JSON.parse(String(anspruch.opts?.body)), { status: 'matched', nur_wenn_wartend: true });
  assert.deepEqual(JSON.parse(String(verknuepfung.opts?.body)), { matched_booking_id: 'neu-1' });
});

test('war jemand schneller (409), entsteht kein Termin', async () => {
  const supabase = fakeSupabase();
  const mockFetch = fakeFetch([{ ok: false, status: 409 }]);
  const r = await uebernimmSlot({
    supabase, apiBase: '/api', token: 'tok',
    eintrag: EINTRAG, slot: SLOT, ownerId: 'owner-1',
  });
  assert.equal(r.ok, false);
  assert.match(r.error?.message || '', /schon vermittelt/);
  assert.equal(supabase.gesehen.payload, undefined);
  assert.equal(mockFetch.rufe.length, 1);
});

// Typecheck-Fund (Ops #421, 12.12.2026): ohne id ging die Anfrage an /api/warteliste/undefined, danach entstand
// trotzdem ein Termin. Ohne id gibt es nichts zu beanspruchen, also auch keinen Termin.
test('Eintrag ohne id: keine Anfrage, kein Termin', async () => {
  const supabase = fakeSupabase();
  const mockFetch = fakeFetch([{ body: {} }, { body: {} }]);
  const { id: _ohneId, ...ohneId } = EINTRAG;
  const r = await uebernimmSlot({
    supabase, apiBase: '/api', token: 'tok',
    eintrag: ohneId, slot: SLOT, ownerId: 'owner-1',
  });
  assert.equal(r.ok, false);
  assert.match(r.error?.message || '', /ohne ID/);
  assert.equal(mockFetch.rufe.length, 0);
  assert.equal(supabase.gesehen.payload, undefined);
});

// Ein doppelt angebotener Wartender ist ärgerlich, ein verlorener Termin wäre
// schlimmer: der Termin bleibt gültig, es gibt nur eine Warnung.
test('scheitert nur das Abhaken, bleibt der Termin bestehen', async () => {
  const supabase = fakeSupabase();
  fakeFetch([{ body: {} }, { ok: false, status: 403 }]);
  const r = await uebernimmSlot({
    supabase, apiBase: '/api', token: 'tok',
    eintrag: EINTRAG, slot: SLOT, ownerId: 'owner-1',
  });
  assert.equal(r.ok, true);
  assert.equal(r.bookingId, 'neu-1');
  assert.match(r.warnung || '', /403/);
});

// Der häufigste echte Fehlschlag: der Platz ist inzwischen wieder belegt
// (EXCLUDE-Constraint no_overlapping_bookings).
test('belegter Platz meldet Fehler und gibt den Eintrag an die Warteliste zurück', async () => {
  const supabase = fakeSupabase({ fehler: { message: 'no_overlapping_bookings' } });
  const mockFetch = fakeFetch([]);
  const r = await uebernimmSlot({
    supabase, apiBase: '/api', token: 'tok',
    eintrag: EINTRAG, slot: SLOT, ownerId: 'owner-1',
  });
  assert.equal(r.ok, false);
  assert.match(r.error?.message || '', /no_overlapping_bookings/);
  assert.equal(mockFetch.rufe.length, 2);
  assert.deepEqual(JSON.parse(String(mockFetch.rufe[1].opts?.body)), { status: 'waiting', matched_booking_id: null });
});

test('Wartender ohne hinterlegten Namen bekommt trotzdem einen Termin', async () => {
  const supabase = fakeSupabase();
  fakeFetch([{ body: {} }]);
  await uebernimmSlot({
    supabase, apiBase: '/api', token: 'tok',
    eintrag: { id: 'wl-2', lead_id: null, leads: null }, slot: SLOT, ownerId: 'owner-1',
  });
  assert.equal(supabase.gesehen.payload?.customer_name, 'Unbekannter Patient');
  assert.equal(supabase.gesehen.payload?.lead_id, null);
});

// ── Gruppentermine ─────────────────────────────────────────────────────────

// Der EXCLUDE-Riegel `no_overlapping_bookings` greift nur
// `WHERE status='confirmed' AND group_parent_id IS NULL`. Ohne den Elternbezug
// stuende der Nachruecker als eigenstaendiger Termin zur selben Zeit bei
// derselben Person — und die Datenbank wiese ihn gegen den Gruppentermin ab.
test('ein frei gewordener Gruppenplatz bleibt ein Gruppenplatz', async () => {
  const supabase = fakeSupabase();
  fakeFetch([{ body: {} }]);
  await uebernimmSlot({
    supabase, apiBase: '/api', token: 'tok', eintrag: EINTRAG,
    slot: { ...SLOT, group_parent_id: 'gruppe-1' }, ownerId: 'owner-1',
  });
  assert.equal(supabase.gesehen.payload?.group_parent_id, 'gruppe-1');
});

test('ein normaler Termin bekommt kein group_parent_id angehaengt', async () => {
  const supabase = fakeSupabase();
  fakeFetch([{ body: {} }]);
  await uebernimmSlot({
    supabase, apiBase: '/api', token: 'tok', eintrag: EINTRAG, slot: SLOT, ownerId: 'owner-1',
  });
  assert.equal('group_parent_id' in (supabase.gesehen.payload || {}), false);
});

// ── Zurueck auf die Warteliste ─────────────────────────────────────────────

test('machtWiederWartend setzt waiting und leert den Terminbezug', async () => {
  const mockFetch = fakeFetch([{ body: { id: 'wl-1', status: 'waiting' } }]);
  await machtWiederWartend({ apiBase: '/api', token: 'tok', eintragId: 'wl-1' });
  const ruf = mockFetch.rufe[0];
  assert.equal(ruf.url, '/api/warteliste/wl-1');
  assert.equal(ruf.opts?.method, 'PATCH');
  assert.deepEqual(JSON.parse(String(ruf.opts?.body)), { status: 'waiting', matched_booking_id: null });
});

test('machtWiederWartend wirft bei HTTP-Fehler', async () => {
  fakeFetch([{ ok: false, status: 403 }]);
  await assert.rejects(
    () => machtWiederWartend({ apiBase: '/api', token: 'tok', eintragId: 'wl-1' }),
    /HTTP 403/,
  );
});

test('der neue Termin übernimmt den Standort des abgesagten (sonst lehnt die DB die Leistung ab)', async () => {
  const supabase = fakeSupabase();
  fakeFetch([{ body: {} }]);
  await uebernimmSlot({
    supabase, apiBase: '/api', token: 'tok',
    eintrag: EINTRAG, slot: { ...SLOT, business_id: 'standort-3' }, ownerId: 'owner-1',
  });
  assert.equal((supabase.gesehen.payload || {}).business_id, 'standort-3');
});

test('ohne Standort am abgesagten Termin wird keine business_id gesetzt', async () => {
  const supabase = fakeSupabase();
  fakeFetch([{ body: {} }]);
  await uebernimmSlot({
    supabase, apiBase: '/api', token: 'tok',
    eintrag: EINTRAG, slot: SLOT, ownerId: 'owner-1',
  });
  assert.ok(!('business_id' in (supabase.gesehen.payload || {})));
});
