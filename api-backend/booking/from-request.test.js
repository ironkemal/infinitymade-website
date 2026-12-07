import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBookingsFromRequestFactory } from './from-request.js';

// Minimaler Supabase-Ersatz: merkt sich alle Inserts in bookings und liefert
// vorgegebene Antworten fuer services.
/** @param {{ duration?: number, insertError?: any, sharing?: any }} [opt] */
function fakeSupabase({ duration = 30, insertError = null, sharing = null } = {}) {
  /** @type {any[]} */
  const inserts = [];
  return {
    inserts,
    from(/** @type {string} */ table) {
      if (table === 'services') {
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { duration_minutes: duration } }) }) }),
        };
      }
      if (table === 'bookings') {
        return {
          insert(/** @type {any} */ row) {
            inserts.push(row);
            const err = typeof insertError === 'function' ? insertError(inserts.length) : insertError;
            return {
              error: err,
              select: () => ({ single: async () => ({ data: err ? null : { id: `booking-${inserts.length}` }, error: err }) }),
              // Ohne .select() wird das Insert direkt awaited (Folgetermine).
              then: (/** @type {any} */ resolve) => resolve({ error: err }),
            };
          },
        };
      }
      if (table === 'data_sharing_settings') {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: sharing }) }) }) };
      }
      throw new Error(`unerwartete Tabelle: ${table}`);
    },
  };
}

const berlinLocalToUTC = (/** @type {string} */ dateStr, /** @type {string} */ timeStr) => new Date(`${dateStr}T${timeStr}:00.000Z`);
const generateRecurringDates = (/** @type {string} */ startDate, /** @type {string} */ recurrence, /** @type {number} */ count) => {
  const step = recurrence === 'daily' ? 1 : 7;
  const out = [];
  const d = new Date(`${startDate}T00:00:00.000Z`);
  for (let i = 0; i < count; i++) {
    out.push(new Date(d.getTime() + i * step * 86400000).toISOString().substring(0, 10));
  }
  return out;
};
const allSlotsFree = async () => ({ slots: ['09:00', '10:00', '11:00'] });

const baseRequest = {
  service_id: 'svc-1',
  preferred_date: '2026-09-01',
  preferred_time: '10:00',
  verordnung_sitzungen: 1,
  frequenz: null,
};

test('Termin wird mit user_id angelegt, nicht mit employee_id', async () => {
  const supabase = fakeSupabase();
  const create = createBookingsFromRequestFactory({
    supabase, berlinLocalToUTC, generateRecurringDates, getAvailableSlots: allSlotsFree,
  });

  const result = await create(baseRequest, 'owner-1', 'therapeut-1', 'Max Mustermann');

  assert.equal(supabase.inserts.length, 1);
  const row = supabase.inserts[0];
  // Der Therapeut MUSS in user_id stehen — nur darueber greift die
  // Doppelbuchungs-Sperre no_overlapping_bookings.
  assert.equal(row.user_id, 'therapeut-1');
  assert.equal(row.owner_id, 'owner-1');
  assert.ok(!('employee_id' in row), 'bookings hat keine Spalte employee_id');
  assert.equal(row.status, 'confirmed');
  assert.equal(row.customer_name, 'Max Mustermann');
  assert.equal(result.booking_id, 'booking-1');
  assert.equal(result.sessions_total, 1);
  assert.equal(result.sessions_created, 1);
});

test('Termindauer kommt aus der Leistung', async () => {
  const supabase = fakeSupabase({ duration: 45 });
  const create = createBookingsFromRequestFactory({
    supabase, berlinLocalToUTC, generateRecurringDates, getAvailableSlots: allSlotsFree,
  });

  await create(baseRequest, 'owner-1', 'therapeut-1', 'Max Mustermann');

  const row = supabase.inserts[0];
  const minutes = (/** @type {any} */ (new Date(row.end_time)) - /** @type {any} */ (new Date(row.start_time))) / 60000;
  assert.equal(minutes, 45);
});

test('1x/Woche legt die ganze Serie an — alle mit user_id', async () => {
  const supabase = fakeSupabase();
  const create = createBookingsFromRequestFactory({
    supabase, berlinLocalToUTC, generateRecurringDates, getAvailableSlots: allSlotsFree,
  });

  const result = await create(
    { ...baseRequest, verordnung_sitzungen: 3, frequenz: '1x/Woche' },
    'owner-1', 'therapeut-1', 'Max Mustermann',
  );

  assert.equal(result.sessions_total, 3);
  assert.equal(result.sessions_created, 3);
  assert.equal(result.sessions_conflicts, 0);
  assert.equal(supabase.inserts.length, 3);
  assert.ok(supabase.inserts.every(r => r.user_id === 'therapeut-1'));
  assert.deepEqual(
    supabase.inserts.map(r => r.start_time.substring(0, 10)),
    ['2026-09-01', '2026-09-08', '2026-09-15'],
  );
});

test('belegter Folgetermin wird gezaehlt, nicht gebucht', async () => {
  const supabase = fakeSupabase();
  // Nur der erste Wunschtermin ist frei, die Folgewoche ist ausgebucht.
  const getAvailableSlots = async (/** @type {any} */ _emp, /** @type {string} */ dateStr) =>
    dateStr === '2026-09-08' ? { slots: [] } : { slots: ['10:00'] };
  const create = createBookingsFromRequestFactory({
    supabase, berlinLocalToUTC, generateRecurringDates, getAvailableSlots,
  });

  const result = await create(
    { ...baseRequest, verordnung_sitzungen: 3, frequenz: '1x/Woche' },
    'owner-1', 'therapeut-1', 'Max Mustermann',
  );

  assert.equal(result.sessions_created, 2);
  assert.equal(result.sessions_conflicts, 1);
  assert.equal(supabase.inserts.length, 2);
});

test('unklare Frequenz legt nur den ersten Termin an und meldet Handarbeit', async () => {
  const supabase = fakeSupabase();
  const create = createBookingsFromRequestFactory({
    supabase, berlinLocalToUTC, generateRecurringDates, getAvailableSlots: allSlotsFree,
  });

  const result = await create(
    { ...baseRequest, verordnung_sitzungen: 6, frequenz: '2x/Woche' },
    'owner-1', 'therapeut-1', 'Max Mustermann',
  );

  assert.equal(result.needs_manual_scheduling, true);
  assert.equal(result.sessions_created, 1);
  assert.equal(supabase.inserts.length, 1);
});

test('booking_ids enthält jeden Termin der Serie, nicht nur den ersten', async () => {
  const supabase = fakeSupabase();
  const create = createBookingsFromRequestFactory({
    supabase, berlinLocalToUTC, generateRecurringDates, getAvailableSlots: allSlotsFree,
  });

  const result = await create(
    { ...baseRequest, verordnung_sitzungen: 3, frequenz: '1x/Woche' },
    'owner-1', 'therapeut-1', 'Max Mustermann',
  );

  // Ohne das bleiben beim Patienten-Storno die Folgetermine im Kalender stehen.
  assert.deepEqual(result.booking_ids, ['booking-1', 'booking-2', 'booking-3']);
  assert.equal(result.booking_id, 'booking-1');
});

test('booking_ids zählt einen belegten Folgetermin nicht mit', async () => {
  const supabase = fakeSupabase();
  const getAvailableSlots = async (/** @type {any} */ _emp, /** @type {string} */ dateStr) =>
    dateStr === '2026-09-08' ? { slots: [] } : { slots: ['10:00'] };
  const create = createBookingsFromRequestFactory({
    supabase, berlinLocalToUTC, generateRecurringDates, getAvailableSlots,
  });

  const result = await create(
    { ...baseRequest, verordnung_sitzungen: 3, frequenz: '1x/Woche' },
    'owner-1', 'therapeut-1', 'Max Mustermann',
  );

  assert.equal(result.booking_ids.length, 2);
  assert.equal(result.booking_ids.length, result.sessions_created);
});

test('belegter Wunschtermin: kein Insert, sondern conflict', async () => {
  const supabase = fakeSupabase();
  const create = createBookingsFromRequestFactory({
    supabase, berlinLocalToUTC, generateRecurringDates,
    getAvailableSlots: async () => ({ slots: ['09:00', '11:00'] }), // 10:00 fehlt
  });

  const result = await create(baseRequest, 'owner-1', 'therapeut-1', 'Max Mustermann');

  assert.equal(result.conflict, true);
  assert.equal(supabase.inserts.length, 0, 'bei Konflikt darf kein Termin entstehen');
});

test('geschlossener Tag (Feiertag/Urlaub) zaehlt ebenfalls als Konflikt', async () => {
  const supabase = fakeSupabase();
  const create = createBookingsFromRequestFactory({
    supabase, berlinLocalToUTC, generateRecurringDates,
    getAvailableSlots: async () => ({ slots: ['10:00'], reason: 'Feiertag' }),
  });

  const result = await create(baseRequest, 'owner-1', 'therapeut-1', 'Max Mustermann');

  assert.equal(result.conflict, true);
  assert.equal(supabase.inserts.length, 0);
});

test('Rennen mit der DB-Sperre (23P01) endet als conflict, nicht als Absturz', async () => {
  const supabase = fakeSupabase({ insertError: { code: '23P01', message: 'conflicting key value' } });
  const create = createBookingsFromRequestFactory({
    supabase, berlinLocalToUTC, generateRecurringDates, getAvailableSlots: allSlotsFree,
  });

  const result = await create(baseRequest, 'owner-1', 'therapeut-1', 'Max Mustermann');

  assert.equal(result.conflict, true);
});

test('andere Datenbankfehler werden durchgereicht, nichts wird stillschweigend geschluckt', async () => {
  const supabase = fakeSupabase({ insertError: { code: '23503', message: 'foreign key violation' } });
  const create = createBookingsFromRequestFactory({
    supabase, berlinLocalToUTC, generateRecurringDates, getAvailableSlots: allSlotsFree,
  });

  await assert.rejects(
    () => create(baseRequest, 'owner-1', 'therapeut-1', 'Max Mustermann'),
    (/** @type {any} */ e) => e.code === '23503',
  );
});

test('ohne Wunschzeit wird nicht geprueft, der Termin entsteht trotzdem', async () => {
  const supabase = fakeSupabase();
  let geprueft = false;
  const create = createBookingsFromRequestFactory({
    supabase, berlinLocalToUTC, generateRecurringDates,
    getAvailableSlots: async () => { geprueft = true; return { slots: [] }; },
  });

  const result = await create(
    { ...baseRequest, preferred_date: null, preferred_time: null },
    'owner-1', 'therapeut-1', 'Max Mustermann',
  );

  assert.equal(geprueft, false);
  assert.equal(result.conflict, undefined);
  assert.equal(supabase.inserts.length, 1);
});


test('atomare Bestätigung plant zuerst und schreibt ausschließlich über Commit', async () => {
  const supabase = fakeSupabase();
  const create = createBookingsFromRequestFactory({ supabase, berlinLocalToUTC, generateRecurringDates, getAvailableSlots: allSlotsFree });
  let calls = 0;
  const result = await create({ ...baseRequest, verordnung_sitzungen: 3, frequenz: '1x/Woche' }, 'owner-1', 'therapeut-1', 'QA', {
    commit: async (rows, metadata) => {
      calls++;
      assert.equal(supabase.inserts.length, 0);
      assert.equal(rows.length, 3);
      assert.equal(metadata.sessions_created, 3);
      assert.equal(rows[2].user_id, 'therapeut-1');
      return { booking_id: 'atomic-1', booking_ids: ['atomic-1', 'atomic-2', 'atomic-3'] };
    },
  });
  assert.equal(calls, 1);
  assert.equal(result.booking_id, 'atomic-1');
});

test('fehlgeschlagener atomarer Commit erzeugt keinen nichtatomaren Fallback', async () => {
  const supabase = fakeSupabase();
  const create = createBookingsFromRequestFactory({ supabase, berlinLocalToUTC, generateRecurringDates, getAvailableSlots: allSlotsFree });
  await assert.rejects(create(baseRequest, 'owner-1', 'therapeut-1', 'QA', {
    commit: async () => { throw new Error('RPC fehlt'); },
  }), /RPC fehlt/);
  assert.equal(supabase.inserts.length, 0);
});

test('„1x pro Woche" aus dem Anfrageformular legt die Serie an (canli-test 21.10.2026)', async () => {
  const supabase = fakeSupabase();
  const create = createBookingsFromRequestFactory({
    supabase, berlinLocalToUTC, generateRecurringDates, getAvailableSlots: async () => ({ slots: ['10:00'] }),
  });
  const result = await create(
    { ...baseRequest, verordnung_sitzungen: 3, frequenz: '1x pro Woche' },
    'owner-1', 'therapeut-1', 'Max Mustermann',
  );
  assert.equal(result.sessions_created, 3);
  assert.equal(result.needs_manual_scheduling, false);
});

test('leadId landet in jeder Terminzeile (direkt und im commit)', async () => {
  const supabase = fakeSupabase();
  const create = createBookingsFromRequestFactory({ supabase, berlinLocalToUTC, generateRecurringDates, getAvailableSlots: async () => ({ slots: ['10:00'] }) });
  await create({ ...baseRequest, verordnung_sitzungen: 2, frequenz: '1x/Woche' }, 'owner-1', 'therapeut-1', 'X', { leadId: 'lead-9' });
  assert.ok(supabase.inserts.length === 2 && supabase.inserts.every(r => r.lead_id === 'lead-9'));
  /** @type {any} */
  let geplant = null;
  await create({ ...baseRequest }, 'owner-1', 'therapeut-1', 'X', { leadId: 'lead-9', commit: async (rows, m) => { geplant = rows; return { ...m }; } });
  assert.equal(geplant[0].lead_id, 'lead-9');
});

// ── Manuelles Bestätigen: weiche Konflikte warnen, harte blockieren mit echtem Grund ──
const keineSlots = async () => ({ slots: [] });
/** @param {{grund:string,sperre:boolean}[]} liste */
const mitKonflikten = (liste) => createBookingsFromRequestFactory({
  supabase: fakeSupabase(), berlinLocalToUTC, generateRecurringDates, getAvailableSlots: keineSlots,
  konfliktePruefen: async () => liste,
});
const commitOk = async (/** @type {any[]} */ rows, /** @type {any} */ meta) => ({ ...meta, booking_id: 'b1', booking_ids: ['b1'], rows });

test('commit: fehlendes Zertifikat (weich) blockiert nicht, sondern warnt', async () => {
  const create = mitKonflikten([{ grund: 'Inhaber: Zertifikatsnachweis fehlt (MLD).', sperre: false }]);
  const r = await create(baseRequest, 'owner-1', 'emp-1', 'Erika Muster', { commit: commitOk });
  assert.equal(r.conflict, undefined);
  assert.deepEqual(r.warnungen, ['Inhaber: Zertifikatsnachweis fehlt (MLD).']);
});

test('commit: harter Konflikt blockiert mit dem echten Grund statt „belegt“', async () => {
  const create = mitKonflikten([{ grund: 'Therapeut:in ist um 10:00 belegt.', sperre: true }]);
  const r = await create(baseRequest, 'owner-1', 'emp-1', 'Erika Muster', { commit: commitOk });
  assert.equal(r.conflict, true);
  assert.equal(r.reason, 'Therapeut:in ist um 10:00 belegt.');
});

test('commit: kein Konflikt aber Slot nicht frei (Raster/Google) liefert erklärende Meldung', async () => {
  const create = mitKonflikten([]);
  const r = await create(baseRequest, 'owner-1', 'emp-1', 'Erika Muster', { commit: commitOk });
  assert.equal(r.conflict, true);
  assert.match(r.reason, /Terminraster|Google/);
});

test('ohne commit (Widget/Auto) bleibt jeder Konflikt eine Sperre', async () => {
  const create = mitKonflikten([{ grund: 'Zertifikatsnachweis fehlt', sperre: false }]);
  const r = await create(baseRequest, 'owner-1', 'emp-1', 'Erika Muster');
  assert.equal(r.conflict, true);
});

test('Termin entsteht am Standort der Leistung (sonst lehnt der Trigger 23514 ab)', async () => {
  const sb = fakeSupabase();
  const orig = sb.from.bind(sb);
  sb.from = (/** @type {string} */ t) => t === 'services'
    ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { duration_minutes: 45, business_id: 'biz-nord' } }) }) }) }
    : orig(t);
  const create = createBookingsFromRequestFactory({ supabase: sb, berlinLocalToUTC, generateRecurringDates, getAvailableSlots: allSlotsFree });
  await create(baseRequest, 'owner-1', 'emp-1', 'Erika Muster');
  assert.equal(sb.inserts[0].business_id, 'biz-nord');
});

test('Leistungsteilung an: keine business_id, der Trigger bestimmt den Standort', async () => {
  const sb = fakeSupabase({ sharing: { services: true } });
  const orig = sb.from.bind(sb);
  sb.from = (/** @type {string} */ t) => t === 'services'
    ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { duration_minutes: 45, business_id: 'biz-nord' } }) }) }) }
    : orig(t);
  const create = createBookingsFromRequestFactory({ supabase: sb, berlinLocalToUTC, generateRecurringDates, getAvailableSlots: allSlotsFree });
  await create(baseRequest, 'owner-1', 'emp-1', 'Erika Muster');
  assert.equal('business_id' in sb.inserts[0], false);
});

test('Leistung ohne Standort: keine business_id in der Terminzeile', async () => {
  const sb = fakeSupabase();
  const create = createBookingsFromRequestFactory({ supabase: sb, berlinLocalToUTC, generateRecurringDates, getAvailableSlots: allSlotsFree });
  await create(baseRequest, 'owner-1', 'emp-1', 'Erika Muster');
  assert.equal('business_id' in sb.inserts[0], false);
});

// ── Ausdrückliche Folgetermine aus der Bestätigungsmaske ──
/** @param {any[]} konflikteFuer */
const mitFolge = (konflikteFuer = []) => {
  const sb = fakeSupabase();
  const create = createBookingsFromRequestFactory({
    supabase: sb, berlinLocalToUTC, generateRecurringDates, getAvailableSlots: allSlotsFree,
    konfliktePruefen: async (_o, _e, d) => konflikteFuer.filter(k => k.date === d),
  });
  return { sb, create };
};
const serie = { ...baseRequest, verordnung_sitzungen: 3, frequenz: '2x pro Woche' };

test('Folgetermine: genau die gewählten Termine werden angelegt, Frequenz-Automatik ruht', async () => {
  const { sb, create } = mitFolge();
  const r = await create({ ...serie, folgetermine: [{ date: '2026-09-02', time: '10:00' }, { date: '2026-09-08', time: '10:00' }] }, 'o', 'e', 'P', { commit: commitOk });
  assert.equal(r.sessions_created, 3);
  assert.equal(r.needs_manual_scheduling, false);
  assert.equal(r.serie_ausdruecklich, true);
  assert.deepEqual(r.rows.map((/** @type {any} */ x) => x.start_time.slice(0, 10)), ['2026-09-01', '2026-09-02', '2026-09-08']);
  assert.equal(sb.inserts.length, 0);   // nur über commit, nie direkt
});

test('Folgetermine: leere Liste legt nur den ersten Termin an (keine Automatik)', async () => {
  const { create } = mitFolge();
  const r = await create({ ...serie, frequenz: '1x pro Woche', folgetermine: [] }, 'o', 'e', 'P', { commit: commitOk });
  assert.equal(r.sessions_created, 1);
  assert.equal(r.sessions_conflicts, 0);
});

test('Folgetermine: harter Konflikt überspringt nur diesen Termin und nennt den Grund', async () => {
  const { create } = mitFolge([{ date: '2026-09-02', grund: 'Therapeut:in ist um 10:00 belegt.', sperre: true }]);
  // Slot-Filter meldet 2.9. als nicht frei, damit die Konfliktprüfung greift
  const sb = fakeSupabase();
  const c2 = createBookingsFromRequestFactory({
    supabase: sb, berlinLocalToUTC, generateRecurringDates,
    getAvailableSlots: async (/** @type {string} */ _e, /** @type {string} */ d) => (d === '2026-09-02' ? { slots: [] } : { slots: ['10:00'] }),
    konfliktePruefen: async (_o, _e, d) => (d === '2026-09-02' ? [{ grund: 'Therapeut:in ist um 10:00 belegt.', sperre: true }] : []),
  });
  const r = await c2({ ...serie, folgetermine: [{ date: '2026-09-02', time: '10:00' }, { date: '2026-09-08', time: '10:00' }] }, 'o', 'e', 'P', { commit: commitOk });
  assert.equal(r.sessions_created, 2);
  assert.equal(r.sessions_conflicts, 1);
  assert.deepEqual(r.folge_konflikte, [{ date: '2026-09-02', time: '10:00', grund: 'Therapeut:in ist um 10:00 belegt.' }]);
  void create;
});

test('Folgetermine: Überschneidung zweier Folgetermine am selben Tag wird abgefangen', async () => {
  const { create } = mitFolge();
  const r = await create({ ...serie, folgetermine: [{ date: '2026-09-01', time: '10:15' }, { date: '2026-09-02', time: '10:00' }] }, 'o', 'e', 'P', { commit: commitOk });
  assert.equal(r.sessions_created, 2);
  assert.match(r.folge_konflikte[0].grund, /Überschneidet/);
});

test('Folgetermine: gleiche Warnung (Zertifikat) erscheint nur einmal', async () => {
  const sb = fakeSupabase();
  const create = createBookingsFromRequestFactory({
    supabase: sb, berlinLocalToUTC, generateRecurringDates, getAvailableSlots: keineSlots,
    konfliktePruefen: async () => [{ grund: 'Zertifikatsnachweis fehlt (MLD).', sperre: false }],
  });
  const r = await create({ ...serie, folgetermine: [{ date: '2026-09-02', time: '10:00' }, { date: '2026-09-08', time: '10:00' }] }, 'o', 'e', 'P', { commit: commitOk });
  assert.equal(r.sessions_created, 3);
  assert.deepEqual(r.warnungen, ['Zertifikatsnachweis fehlt (MLD).']);
});

test('ohne commit werden Folgetermine ignoriert (Widget/Auto bleibt unverändert)', async () => {
  const { sb, create } = mitFolge();
  const r = await create({ ...serie, frequenz: '1x pro Woche', folgetermine: [{ date: '2026-09-05', time: '10:00' }] }, 'o', 'e', 'P');
  assert.equal(r.serie_ausdruecklich, undefined);
  assert.equal(sb.inserts.length, 3);   // Frequenz-Automatik: 1x pro Woche
});

test('ungültige gespeicherte Sitzungszahl: keine Serienberechnung, nur der erste Termin', async () => {
  for (const verordnung_sitzungen of [100, 1e9, -5, 2.5, 'viele']) {
    const supabase = fakeSupabase();
    const create = createBookingsFromRequestFactory({
      supabase, berlinLocalToUTC, getAvailableSlots: allSlotsFree,
      generateRecurringDates: () => { throw new Error('darf nicht berechnet werden'); },
    });
    const result = await create({ ...baseRequest, verordnung_sitzungen, frequenz: 'täglich' }, 'owner-1', 'therapeut-1', 'QA Person');
    assert.equal(result.sessions_created, 1);
    assert.equal(result.needs_manual_scheduling, true, 'Praxis plant die Serie selbst');
    assert.equal(supabase.inserts.length, 1);
  }
});
