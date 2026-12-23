// Gegenangebot → Annahme, Ablehnen, Ändern und Storno einer Terminanfrage.
//
// Anlass (01.12.2026): Jeder Annahme-Link endete mit 403. Beim Versand wurde
// „…Z" signiert, beim Annehmen aber der zurückgelesene timestamptz geprüft —
// PostgREST liefert ihn als „…+00:00" (nachgestellt mit v14.17 + PG 17.11).
// Ein Mock, der den geschriebenen String unverändert zurückgibt, verdeckt den
// Fehler. Die Testdatenbank hier formatiert Zeiten deshalb wie PostgREST.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import * as status from './status.js';
import { anfrageCommit } from './anfrage-commit.js';
import { praxisNurLesen } from '../lib/dagitim.js';
import { cancelRequestBookings, ladeStornoVorschau } from './cancel-request.js';
import { createBookingsFromRequestFactory } from './from-request.js';
import { slotParameter } from './slot-parameter.js';
import { raumBuchungsFehler } from '../lib/raum-automatik.js';
import { entwurfAbgelehnt, entwurfGegenangebot } from '../lib/mail-entwurf.js';
import { sendeMailEhrlich } from '../lib/mail.js';

const S = /** @type {Record<string, any>} */ (status);

const source = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
/** @param {string} von @param {string} bis */
const schnitt = (von, bis) => {
  const a = source.indexOf(von);
  const b = source.indexOf(bis, a);
  assert.ok(a >= 0 && b > a, `Marker fehlt: ${von} … ${bis}`);
  return source.slice(a, b);
};
const code = [
  schnitt("app.post('/api/booking-request/update'", '// POST /api/booking-request/approve'),
  schnitt("app.post('/api/booking-request/decline'", '// POST /api/booking-request/cancel'),
  schnitt("app.post('/api/booking-request/cancel'", '// POST /api/booking-request/message'),
  schnitt("app.post('/api/booking-request/accept-offer'", 'const PORT = process.env.PORT'),
].join('\n');

const KEY = 'nur-ein-testschluessel';
const TAG = 86400000;
const MORGEN = new Date(Date.now() + 3 * TAG).toISOString().slice(0, 10);

/** timestamptz so ausgeben wie PostgREST: „+00:00", ohne Nullen am Ende. @param {string | null} v */
const wiePostgrest = (v) => (v == null ? v : String(v).replace(/(Z|\+00:00)$/, '')
  .replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '') + '+00:00');

/** @param {Record<string, any>} [anfrage] */
function umgebung(anfrage = {}) {
  /** @type {any} */
  const db = {
    anfrage: {
      id: 'anfrage', owner_id: 'praxis', patient_id: 'patient', employee_id: 'therapeut', status: 'pending',
      service_id: null, preferred_date: null, preferred_time: null, verordnung_sitzungen: 1,
      booking_id: null, booking_ids: null, alternativ_termine: null, alternativ_angeboten_at: null,
      updated_at: '2026-11-01T08:00:00.123456+00:00', ...anfrage,
    },
    bookings: /** @type {any[]} */ ([]),
    direkteInserts: 0, mails: /** @type {any[]} */ ([]), links: /** @type {string[]} */ ([]),
    leadAufrufe: 0, gebucht: /** @type {any[]} */ ([]), akteVorCommit: false, vorhandeneAkte: /** @type {string | null} */ (null), rpc: /** @type {any[]} */ ([]),
    rpcFehler: /** @type {any} */ (null), rpcFolge: /** @type {any[]} */ ([]), updateFehler: /** @type {any} */ (null),
    vorUpdate: /** @type {null | (() => void)} */ (null), vorRpc: /** @type {null | (() => void)} */ (null),
  };
  const lies = () => ({
    ...db.anfrage,
    alternativ_angeboten_at: wiePostgrest(db.anfrage.alternativ_angeboten_at),
    updated_at: wiePostgrest(db.anfrage.updated_at),
    patients: { vorname: 'Test', nachname: 'Person', email: 'test@example.invalid' },
  });
  const supabase = {
    from(/** @type {string} */ tabelle) {
      /** @type {Array<(r: any) => boolean>} */
      const filter = [];
      /** @type {any} */ let patch = null;
      /** @type {any} */ let neu = null;
      let rueckgabe = false;
      const ausfuehren = () => {
        if (tabelle === 'profiles') return { data: { id: 'praxis', role: 'owner', owner_id: null, is_active: true, plan_status: /** @type {any} */ (db).planStatus ?? 'active', business_name: 'Testpraxis', email: 'praxis@example.invalid' }, error: null };
        if (neu) {
          db.direkteInserts++;
          const zeile = { id: `direkt-${db.direkteInserts}`, ...neu };
          db.bookings.push(zeile);
          return { data: zeile, error: null };
        }
        if (patch) {
          if (tabelle === 'booking_requests') {
            const haken = db.vorUpdate; db.vorUpdate = null; haken?.();
            if (db.updateFehler) return { data: null, error: db.updateFehler };
          }
          const ziel = tabelle === 'bookings' ? db.bookings : [db.anfrage];
          const treffer = ziel.filter((/** @type {any} */ r) => filter.every((f) => f(r)));
          for (const r of treffer) Object.assign(r, patch);
          return { data: rueckgabe ? treffer.map((/** @type {any} */ r) => ({ ...r })) : null, error: null };
        }
        const r = lies();
        return { data: filter.every((f) => f(r)) ? r : null, error: null };
      };
      const eins = async () => {
        const { data, error } = ausfuehren();
        return { data: Array.isArray(data) ? data[0] ?? null : data, error };
      };
      /** @type {any} */
      const b = {
        select: () => { rueckgabe = true; return b; },
        eq: (/** @type {string} */ k, /** @type {any} */ v) => { filter.push((r) => r[k] === v); return b; },
        in: (/** @type {string} */ k, /** @type {any[]} */ v) => { filter.push((r) => v.includes(r[k])); return b; },
        update: (/** @type {any} */ p) => { patch = p; return b; },
        insert: (/** @type {any} */ p) => { neu = p; return b; },
        maybeSingle: eins, single: eins,
        then: (/** @type {any} */ ok, /** @type {any} */ nein) => Promise.resolve().then(ausfuehren).then(ok, nein),
      };
      return b;
    },
    // Nachbildung von 0085 und A3 cancel_booking_request_atomic.
    async rpc(/** @type {string} */ name, /** @type {any} */ p) {
      await null;
      db.rpc.push({ name, p });
      const haken = db.vorRpc; db.vorRpc = null; haken?.();
      if (db.rpcFolge.length) return { data: null, error: db.rpcFolge.shift() };
      if (db.rpcFehler) return { data: null, error: db.rpcFehler };
      if (name === 'cancel_booking_request_atomic') {
        if (db.anfrage.id !== p.p_request_id || db.anfrage.owner_id !== p.p_owner_id) {
          return { data: null, error: { code: 'PT404', message: 'ANFRAGE_NICHT_GEFUNDEN' } };
        }
        const h2 = db.vorUpdate; db.vorUpdate = null; h2?.();
        if (db.anfrage.status === 'cancelled') return { data: null, error: { code: 'PT409', message: 'BEREITS_STORNIERT' } };
        if (db.anfrage.status === 'declined') return { data: null, error: { code: 'PT409', message: 'ANFRAGE_ABGELEHNT' } };
        const reqIds = [...new Set([db.anfrage.booking_id, ...(Array.isArray(db.anfrage.booking_ids) ? db.anfrage.booking_ids : [])].filter(Boolean))];
        const ziele = db.bookings.filter((/** @type {any} */ b) => reqIds.includes(b.id) && b.owner_id === p.p_owner_id && b.status === 'confirmed');
        for (const b of ziele) b.status = 'cancelled';
        const rest = db.bookings.filter((/** @type {any} */ b) => reqIds.includes(b.id) && b.owner_id === p.p_owner_id && b.status !== 'cancelled').length;
        db.anfrage.status = rest === 0 ? 'cancelled' : db.anfrage.status;
        db.anfrage.updated_at = new Date().toISOString();
        return { data: { ok: true, request_status: db.anfrage.status, cancelled_booking_ids: ziele.map((/** @type {any} */ b) => b.id), cancelled_count: ziele.length, remaining_active_count: rest }, error: null };
      }
      if (p.p_actor_id !== p.p_owner_id || p.p_owner_id !== db.anfrage.owner_id) return { data: null, error: { code: '42501' } };
      if (db.anfrage.status !== 'pending' || p.p_expected_updated_at !== wiePostgrest(db.anfrage.updated_at)) {
        return { data: null, error: { code: '40001' } };
      }
      const ids = p.p_bookings.map((/** @type {any} */ zeile) => {
        const id = `termin-${db.bookings.length + 1}`;
        db.bookings.push({ id, ...zeile });
        return id;
      });
      Object.assign(db.anfrage, p.p_changes, {
        status: 'approved', employee_id: p.p_employee_id, booking_id: ids[0], booking_ids: ids,
        updated_at: new Date().toISOString(),
      });
      return { data: { ...p.p_result, booking_id: ids[0], booking_ids: ids }, error: null };
    },
  };
  /** @type {Record<string, any>} */
  const routen = {};
  const createBookingsFromRequest = createBookingsFromRequestFactory({
    supabase,
    berlinLocalToUTC: (/** @type {string} */ d, /** @type {string} */ t) => new Date(`${d}T${t}:00Z`),
    generateRecurringDates: () => [],
    getAvailableSlots: async () => ({ slots: ['09:00', '10:00', '11:00'] }),
  });
  vm.runInNewContext(code, {
    ...S, anfrageCommit, crypto, Buffer, Date, process: { env: { SUPABASE_SERVICE_ROLE_KEY: KEY } },
    app: { post: (/** @type {string} */ pfad, /** @type {any[]} */ ...m) => { routen[pfad.split('/').pop() || ''] = m[m.length - 1]; } },
    requireAuthAI: () => {}, bookingRequestApprovalLimiter: () => {}, bookingRequestLimiter: () => {},
    supabase, cancelRequestBookings, ladeStornoVorschau, createBookingsFromRequest, raumBuchungsFehler,
    gehoertZurPraxis: async () => true,
    praxisNurLesen,
    anfrageKorrekturenPruefen: async () => ({ aenderungen: { notizen: 'neu' } }),
    // Anlegen vor dem Speichern wäre der Fehler: bei zwei Klicks entstanden zwei Akten.
    // leadAusAnfrage fehlt hier bewusst, ein direkter Aufruf endet mit 500.
    vorhandeneAkte: async () => db.vorhandeneAkte,
    akteNachAnnahme: async (/** @type {any} */ _sb, /** @type {any} */ o) => {
      db.leadAufrufe++;
      db.akteVorCommit ||= db.anfrage.status === 'pending';
      for (const b of db.bookings) if (o.bookingIds.includes(b.id)) b.lead_id = 'akte';
      return 'akte';
    },
    leadAlsGebuchtMarkieren: async (/** @type {any} */ _sb, /** @type {any} */ id) => { db.gebucht.push(id); },
    appBaseUrl: () => 'https://praxis.example.invalid',
    mailEntwurfStattVersand: () => false,
    entwurfAbgelehnt, entwurfGegenangebot, sendeMailEhrlich,
    setImmediate: (/** @type {() => void} */ fn) => { fn(); },
    sendePraxisHinweis: async () => ({ gesendet: false }),
    sendePatientTerminBestaetigung: async () => ({ gesendet: false }),
    stornoSchluesselZusatz: () => '0',
    mailKanal: async () => ({ weg: 'smtp', from: () => 'praxis@example.invalid', transport: () => ({ sendMail: async (/** @type {any} */ m) => { db.mails.push(m); } }) }),
    meldeVerbindungsfehler: async () => {},
    renderePraxuraMail: (/** @type {any} */ o) => { db.links = (o.aktionen || []).map((/** @type {any} */ a) => a.href); return { html: '', text: '' }; },
    baueMailOptionen: (/** @type {any} */ o) => o,
    console: { error: () => {}, warn: () => {}, log: () => {} },
  });
  /** @param {string} route @param {any} body */
  const ruf = async (route, body) => {
    const res = {
      statusCode: 200, body: /** @type {any} */ (undefined),
      set() { return this; },
      status(/** @type {number} */ n) { this.statusCode = n; return this; },
      json(/** @type {any} */ b) { this.body = b; return this; },
    };
    await routen[route]({ auth: { userId: 'praxis', tenantId: 'praxis' }, body }, res);
    return res;
  };
  const anbieten = (/** @type {string[]} */ zeiten = ['10:00', '11:00']) => ruf('offer', {
    request_id: 'anfrage', owner_id: 'praxis',
    alternatives: zeiten.map((time) => ({ date: MORGEN, time, employee_id: 'therapeut' })),
  });
  const annehmen = (/** @type {string} */ link) => {
    const q = new URL(link).searchParams;
    return ruf('accept-offer', { request_id: q.get('accept'), slot: Number(q.get('slot')), token: q.get('token') });
  };
  return { db, ruf, anbieten, annehmen };
}

// ─── Angebot annehmen ────────────────────────────────────────────────────────

test('Link aus dem Gegenangebot funktioniert mit dem Zeitformat von PostgREST', async () => {
  const u = umgebung();
  assert.equal((await u.anbieten()).statusCode, 200);
  assert.equal(u.db.links.length, 2);
  const res = await u.annehmen(u.db.links[1]);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.deepEqual({ ...res.body }, { ok: true, date: MORGEN, time: '11:00' });
  assert.equal(u.db.anfrage.status, 'approved');
  assert.equal(u.db.anfrage.preferred_time, '11:00');
  assert.deepEqual(u.db.anfrage.booking_ids, ['termin-1']);
  assert.equal(u.db.bookings[0].lead_id, 'akte');
});

test('Annahme schreibt nur über die atomare RPC, Vollmacht kommt aus der Anfragezeile', async () => {
  const u = umgebung();
  await u.anbieten();
  await u.annehmen(u.db.links[0]);
  assert.equal(u.db.direkteInserts, 0);
  assert.equal(u.db.rpc.length, 1);
  const { name, p } = u.db.rpc[0];
  assert.equal(name, 'approve_booking_request_atomic');
  assert.equal(p.p_actor_id, 'praxis');
  assert.equal(p.p_owner_id, 'praxis');
  assert.deepEqual({ ...p.p_changes }, { preferred_date: MORGEN, preferred_time: '10:00' });
});

test('Zwei Vorschläge gleichzeitig angenommen: genau ein Termin', async () => {
  const u = umgebung();
  await u.anbieten();
  const antworten = await Promise.all(u.db.links.map((/** @type {string} */ l) => u.annehmen(l)));
  assert.deepEqual(antworten.map((r) => r.statusCode).sort(), [200, 409]);
  assert.equal(u.db.bookings.length, 1);
});

test('updated_at geht mit Mikrosekunden unverändert an die RPC', async () => {
  for (const stand of ['2026-11-01T08:00:00.123456+00:00', '2026-11-01T08:00:00.12+00:00', '2026-11-01T08:00:00+00:00']) {
    const termin = { date: MORGEN, time: '10:00', employee_id: 'therapeut' };
    const at = new Date().toISOString();
    const u = umgebung({ updated_at: stand, alternativ_termine: [termin], alternativ_angeboten_at: at });
    assert.equal(typeof S.angebotToken, 'function', 'angebotToken fehlt in status.js');
    const token = S.angebotToken(KEY, { requestId: 'anfrage', patientId: 'patient', index: 0, angebotenAt: at, termin });
    const res = await u.ruf('accept-offer', { request_id: 'anfrage', slot: 0, token });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(u.db.rpc[0].p.p_expected_updated_at, stand);
  }
});

test('Ersetztes Angebot: alter Link ungültig, auch wenn es erst während der Annahme ersetzt wird', async () => {
  const u = umgebung();
  await u.anbieten(['10:00']);
  const alt = u.db.links[0];
  await new Promise((r) => setTimeout(r, 5));
  await u.anbieten(['11:00']);
  assert.equal((await u.annehmen(alt)).statusCode, 403);

  // Auch derselbe Termin noch einmal angeboten: Es gilt nur der neue Link, sonst
  // verlängerte ein neues Angebot die Frist der alten Mail.
  const g = umgebung();
  await g.anbieten(['10:00']);
  const ersterLink = g.db.links[0];
  await new Promise((r) => setTimeout(r, 5));
  await g.anbieten(['10:00']);
  assert.equal((await g.annehmen(ersterLink)).statusCode, 403);
  assert.equal((await g.annehmen(g.db.links[0])).statusCode, 200);

  const v = umgebung();
  await v.anbieten(['10:00']);
  const vorher = v.db.anfrage.updated_at;
  assert.notEqual(vorher, '2026-11-01T08:00:00.123456+00:00', 'Angebot muss updated_at setzen');
  v.db.vorRpc = () => { v.db.anfrage.updated_at = new Date(Date.now() + 1000).toISOString(); };
  assert.equal((await v.annehmen(v.db.links[0])).statusCode, 409);
  assert.equal(v.db.bookings.length, 0);
});

test('Link gilt nur für genau den angebotenen Termin und Therapeuten', async () => {
  for (const geaendert of [{ time: '09:00' }, { date: '2099-01-01' }, { employee_id: 'andere' }]) {
    const u = umgebung();
    await u.anbieten(['10:00']);
    u.db.anfrage.alternativ_termine = [{ ...u.db.anfrage.alternativ_termine[0], ...geaendert }];
    assert.equal((await u.annehmen(u.db.links[0])).statusCode, 403, JSON.stringify(geaendert));
    assert.equal(u.db.bookings.length, 0);
  }
});

test('Ungültig, bearbeitet oder abgelaufen: keine Akte, kein Termin', async () => {
  const u = umgebung();
  await u.anbieten(['10:00']);
  const link = u.db.links[0];
  for (const token of ['', 'x'.repeat(32), 'ä'.repeat(32), { a: 1 }, ['x']]) {
    const res = await u.ruf('accept-offer', { request_id: 'anfrage', slot: 0, token });
    assert.ok([400, 403].includes(res.statusCode), `${JSON.stringify(token)} → ${res.statusCode}`);
  }
  assert.equal(u.db.leadAufrufe, 0);

  const alt = new Date(Date.now() - 14 * TAG - 60000).toISOString();
  const termin = { date: MORGEN, time: '10:00', employee_id: 'therapeut' };
  const w = umgebung({ alternativ_termine: [termin], alternativ_angeboten_at: alt });
  const token = S.angebotToken(KEY, { requestId: 'anfrage', patientId: 'patient', index: 0, angebotenAt: alt, termin });
  assert.equal((await w.ruf('accept-offer', { request_id: 'anfrage', slot: 0, token })).statusCode, 403);
  assert.equal(w.db.leadAufrufe, 0);

  assert.equal((await u.annehmen(link)).statusCode, 200);
  assert.equal((await u.annehmen(link)).statusCode, 409, 'zweiter Klick');
  assert.equal(u.db.bookings.length, 1);
  assert.equal(u.db.leadAufrufe, 1);
});

for (const [fehler, erwartet] of /** @type {Array<[any, number]>} */ ([
  [{ code: '23P01' }, 409], [{ code: '40001' }, 409], [{ code: 'PT409', message: 'Anfrage wurde inzwischen bearbeitet' }, 409],
  [{ code: 'PGRST202' }, 503], [{ code: '42883' }, 503],
  [{ code: '23514', message: 'interner Detailtext' }, 500],
])) {
  test(`RPC-Fehler ${fehler.code} bei der Annahme → ${erwartet}, ohne Fallback und ohne Interna`, async () => {
    const u = umgebung();
    await u.anbieten(['10:00']);
    u.db.rpcFehler = fehler;
    const res = await u.annehmen(u.db.links[0]);
    assert.equal(res.statusCode, erwartet);
    assert.equal(u.db.direkteInserts, 0);
    assert.equal(u.db.anfrage.status, 'pending');
    assert.doesNotMatch(JSON.stringify(res.body), /interner Detailtext|RPC|PGRST/);
  });
}

test('Neue Akte erst nach dem Speichern und nur vom erfolgreichen Klick', async () => {
  const u = umgebung();
  await u.anbieten();
  const antworten = await Promise.all(u.db.links.map((/** @type {string} */ l) => u.annehmen(l)));
  assert.deepEqual(antworten.map((r) => r.statusCode).sort(), [200, 409]);
  assert.equal(u.db.leadAufrufe, 1, 'genau eine Akte');
  assert.equal(u.db.akteVorCommit, false, 'nie vor dem Speichern anlegen');
  assert.deepEqual(u.db.gebucht, ['akte'], 'auch die neue Akte steht auf gebucht');

  const konflikt = umgebung();
  await konflikt.anbieten(['10:00']);
  konflikt.db.rpcFehler = { code: '23P01' };
  await konflikt.annehmen(konflikt.db.links[0]);
  assert.equal(konflikt.db.leadAufrufe, 0, 'bei Konflikt keine Akte');
  assert.equal(konflikt.db.gebucht.length, 0, 'bei Konflikt nicht gebucht');
});

test('Vorhandene Akte wird schon mit dem Termin gespeichert, nichts nachgetragen', async () => {
  const u = umgebung();
  u.db.vorhandeneAkte = 'bestand';
  await u.anbieten(['10:00']);
  await u.annehmen(u.db.links[0]);
  assert.equal(u.db.bookings[0].lead_id, 'bestand');
  assert.equal(u.db.leadAufrufe, 0);
  assert.deepEqual(u.db.gebucht, ['bestand']);
});

const BUSY = { code: 'PT409', message: 'PHYSIO_SOURCE_OWNER_BUSY' };

test('Kurzer Sperrkonflikt wird wiederholt: gleiches updated_at, eine Akte, ein Termin', async () => {
  for (const folge of [[BUSY], [BUSY, { code: 'PT409', message: 'PHYSIO_SOURCE_OWNER_CHANGED' }]]) {
    const u = umgebung();
    await u.anbieten(['10:00']);
    const stand = wiePostgrest(u.db.anfrage.updated_at);
    u.db.rpcFolge = [...folge];
    assert.equal((await u.annehmen(u.db.links[0])).statusCode, 200);
    assert.equal(u.db.rpc.length, folge.length + 1);
    assert.ok(u.db.rpc.every((/** @type {any} */ r) => r.p.p_expected_updated_at === stand));
    assert.equal(u.db.leadAufrufe, 1);
    assert.equal(u.db.bookings.length, 1);
  }
});

test('Anhaltender Sperrkonflikt: genau drei Versuche, dann neutrales 409', async () => {
  const u = umgebung();
  await u.anbieten(['10:00']);
  u.db.rpcFehler = BUSY;
  const res = await u.annehmen(u.db.links[0]);
  assert.equal(res.statusCode, 409);
  assert.equal(u.db.rpc.length, 3);
  assert.match(res.body.error, /noch einmal/);
  assert.doesNotMatch(res.body.error, /PHYSIO/);
});

test('Veralteter Stand oder belegte Zeit wird nie wiederholt', async () => {
  for (const fehler of [{ code: 'PT409', message: 'Anfrage wurde inzwischen bearbeitet' }, { code: '40001' }, { code: '23P01' }, { code: 'XX000', message: 'PHYSIO_SOURCE_OWNER_BUSY' }]) {
    const u = umgebung();
    await u.anbieten(['10:00']);
    u.db.rpcFehler = fehler;
    await u.annehmen(u.db.links[0]);
    assert.equal(u.db.rpc.length, 1, JSON.stringify(fehler));
  }
});

// ─── Anbieten, Ablehnen, Ändern ──────────────────────────────────────────────

test('Anbieten: zwischenzeitlich bearbeitete Anfrage → 409, keine Mail, nichts überschrieben', async () => {
  const u = umgebung();
  u.db.vorUpdate = () => { u.db.anfrage.status = 'approved'; };
  assert.equal((await u.anbieten()).statusCode, 409);
  assert.equal(u.db.mails.length, 0);
  assert.equal(u.db.anfrage.alternativ_termine, null);
});

test('Ablehnen: genau ein bedingtes Update, erst danach die Mail', async () => {
  const ok = umgebung();
  assert.equal((await ok.ruf('decline', { request_id: 'anfrage', owner_id: 'praxis' })).statusCode, 200);
  assert.equal(ok.db.anfrage.status, 'declined');
  assert.notEqual(ok.db.anfrage.updated_at, '2026-11-01T08:00:00.123456+00:00');
  assert.equal(ok.db.mails.length, 1);

  const rennen = umgebung();
  rennen.db.vorUpdate = () => { rennen.db.anfrage.status = 'approved'; };
  assert.equal((await rennen.ruf('decline', { request_id: 'anfrage', owner_id: 'praxis' })).statusCode, 409);
  assert.equal(rennen.db.anfrage.status, 'approved', 'bestätigte Anfrage darf nicht abgelehnt werden');
  assert.equal(rennen.db.mails.length, 0);

  const kaputt = umgebung();
  kaputt.db.updateFehler = { code: 'XX000', message: 'Testfehler' };
  assert.equal((await kaputt.ruf('decline', { request_id: 'anfrage', owner_id: 'praxis' })).statusCode, 500);
  assert.equal(kaputt.db.mails.length, 0);
});

test('Ändern: zwischenzeitlich bearbeitete Anfrage meldet keinen Erfolg', async () => {
  const u = umgebung();
  u.db.vorUpdate = () => { u.db.anfrage.status = 'approved'; };
  assert.equal((await u.ruf('update', { request_id: 'anfrage', owner_id: 'praxis' })).statusCode, 409);
});

// ─── Storno über den Patientenlink ───────────────────────────────────────────

test('Storno während der Annahme: 409 bei Sperrkonflikt statt Geistertermin, zweiter Versuch sagt den Termin ab', async () => {
  const reqUuid = '11111111-2222-4333-8444-555555555555';
  const bUuid = 'aaaaaaaa-1111-4222-8333-444444444441';
  const u = umgebung({ id: reqUuid });
  const token = status.requestToken(KEY, reqUuid, 'patient');
  u.db.rpcFolge.push({ code: 'PT409', message: 'ANFRAGE_GEAENDERT' });
  u.db.vorRpc = () => {
    u.db.bookings.push({ id: bUuid, owner_id: 'praxis', status: 'confirmed' });
    Object.assign(u.db.anfrage, { status: 'approved', booking_id: bUuid, booking_ids: [bUuid] });
  };
  assert.equal((await u.ruf('cancel', { request_id: reqUuid, token })).statusCode, 409);
  assert.equal(u.db.anfrage.status, 'approved');

  assert.equal((await u.ruf('cancel', { request_id: reqUuid, token })).statusCode, 200);
  assert.equal(u.db.bookings[0].status, 'cancelled');
  assert.equal(u.db.anfrage.status, 'cancelled');
});

test('Storno mit ungültigem Token: 403, auch bei Nicht-ASCII und falschem Typ', async () => {
  const reqUuid = '11111111-2222-4333-8444-555555555555';
  for (const token of ['x'.repeat(32), 'ä'.repeat(32), { a: 1 }]) {
    const u = umgebung({ id: reqUuid });
    assert.equal((await u.ruf('cancel', { request_id: reqUuid, token })).statusCode, 403);
    assert.equal(u.db.anfrage.status, 'pending');
  }
});

// ─── Gemeinsame Regeln ───────────────────────────────────────────────────────

test('tokenMatches wirft bei Mehrbyte-Zeichen nicht', () => {
  assert.equal(status.tokenMatches('a'.repeat(32), 'ä'.repeat(32)), false);
  assert.equal(status.tokenMatches('a'.repeat(32), 'a'.repeat(32)), true);
});

test('Angebot offen = pending + Zeitpunkt + höchstens 14 Tage', () => {
  assert.equal(typeof S.angebotOffen, 'function', 'angebotOffen fehlt in status.js');
  const jetzt = Date.parse('2026-12-01T12:00:00Z');
  const vor = (/** @type {number} */ ms) => new Date(jetzt - ms).toISOString();
  assert.equal(S.angebotOffen({ status: 'pending', alternativ_angeboten_at: vor(14 * TAG) }, jetzt), true);
  assert.equal(S.angebotOffen({ status: 'pending', alternativ_angeboten_at: vor(14 * TAG + 1) }, jetzt), false);
  assert.equal(S.angebotOffen({ status: 'approved', alternativ_angeboten_at: vor(1000) }, jetzt), false);
  assert.equal(S.angebotOffen({ status: 'pending', alternativ_angeboten_at: null }, jetzt), false);
  assert.equal(S.angebotOffen({ status: 'pending', alternativ_angeboten_at: 'kein Datum' }, jetzt), false);
});

test('Öffentlicher Status nennt ein abgelaufenes Angebot nicht mehr', () => {
  const alt = new Date(Date.now() - 15 * TAG).toISOString();
  assert.doesNotMatch(status.toPublicStatus({ status: 'pending', alternativ_angeboten_at: alt }).message, /vorgeschlagen/);
});

test('Anfragenliste liefert angebot_offen, das Dashboard-Abzeichen nutzt es', () => {
  const liste = schnitt("app.get('/api/booking-request/list'", "// GET /api/booking-request/:id/dokument");
  assert.match(liste, /angebot_offen:\s*angebotOffen\(/);
  const ansicht = fs.readFileSync(new URL('../../module/anfragen-ansicht.js', import.meta.url), 'utf8');
  // Neues Dashboard + altes Backend (Box-Update): ohne das Feld gilt weiter der Zeitstempel.
  assert.match(ansicht, /\(req\.angebot_offen \?\? req\.alternativ_angeboten_at\) \? /);
  assert.match(liste, /alternativ_angeboten_at: angebotOffen\(r\) \? r\.alternativ_angeboten_at : null/);
});

test('Vergangene Tage haben keine freien Zeiten (schützt auch die Annahme)', async () => {
  const fn = schnitt('async function getAvailableSlots(', '  // For today, compute current Berlin minute');
  const ctx = vm.createContext({
    slotParameter, SLOT_STEP_MINUTES: 15, BUSINESS_TZ: 'Europe/Berlin', Date, Intl,
    berlinDayOfWeek: () => 1, berlinDayBoundsUTC: () => ({ start: '', end: '' }),
  });
  vm.runInContext(`${fn}\n  throw new Error('nicht früh beendet');\n}`, ctx);
  const gestern = new Date(Date.now() - 2 * TAG).toISOString().slice(0, 10);
  const ergebnis = await /** @type {any} */ (ctx).getAvailableSlots('therapeut', gestern, 30, null);
  assert.equal(ergebnis.slots.length, 0);
});

test('Gekündigte Praxis (Nur-Lesen): Angebot wird nicht mehr gebucht, keine Akte, kein Termin', async () => {
  const u = umgebung();
  assert.equal((await u.anbieten()).statusCode, 200);
  /** @type {any} */ (u.db).planStatus = 'canceled';
  const res = await u.annehmen(u.db.links[1]);
  assert.equal(res.statusCode, 400, JSON.stringify(res.body));
  assert.equal(u.db.bookings.length, 0);
  assert.notEqual(u.db.anfrage.status, 'approved');
});
