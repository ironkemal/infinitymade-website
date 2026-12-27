// S3 Abnahme Runde 2 — Fall 24 (Mandantentrennung) und Fall 26 (Nur Lesen)
// für zweizeilige Logopädie-Verordnungen auf den echten Produktions-Handlern
// (POST /api/rezept/confirm, PATCH /api/rezept/:id) samt echten Nur-Lesen-Toren.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validiereBarcodeErfassung, computedMitErfassung } from './rezept-erfassung.js';
import {
  heilmittelPositionAufloesen, ersatzBereichLaden, ergoSperreBeimSpeichern,
  kartenIkNormalisieren, artFelderAusRezept, rezeptartWechselPruefen,
  bgFelderAusRezept, bgAenderungGesperrt, entlassFelderAusRezept,
  behandlungsbeginnFuerPatch, entwurfStand, pruefungNachArt, standVeraltet,
  ermittleGueltigBis, therapieBereichAusRezept,
} from './rezept-felder.js';
import { itemsMitDeckel, itemsNachAenderung } from './mengendeckel.js';
import { mitLogoZeiten } from './logo-eingabe.js';
import { mitGespeicherterBestaetigung } from './mengen-klaerung.js';
import { statusAusAbrechnungStatus } from '../billing/utils/einreichbar.js';
import { istPraxisPfad } from './storage-pfad.js';
import { normalisiereGeschlecht } from './geschlecht.js';
import { pruefeHeilmittelItems } from './heilmittel-items-pruefen.js';
import { validateRezept } from '../ai/validators/validate.js';
import { rezeptEingabe } from '../ai/validators/rezept-eingabe.js';
import {
  createNurLesenGate, createKutuNurLesenGate,
  NUR_LESEN_ANTWORT, LIZENZ_NUR_LESEN_ANTWORT,
} from './nur-lesen.js';

const source = readFileSync(new URL('../server.js', import.meta.url), 'utf8');

const LOGO_ITEMS_ORIG = [
  { code: '33102', einheiten: 5, doppelbehandlung: false },
  { code: '33103', einheiten: 5, doppelbehandlung: false },
];
const LOGO_ITEMS_NEU = [
  { code: '33102', einheiten: 6, doppelbehandlung: false },
  { code: '33103', einheiten: 4, doppelbehandlung: false },
];

/**
 * Echten Express-Handler aus server.js laden (ohne Server zu starten).
 * @param {'post'|'patch'} method
 * @param {string} route
 * @param {Record<string, unknown>} deps
 */
function ladeHandler(method, route, deps) {
  const start = source.indexOf(`app.${method}('${route}',`);
  assert.ok(start >= 0, `Route fehlt: ${method} ${route}`);
  const end = source.indexOf('\n});', start);
  assert.ok(end > start, `Route-Ende fehlt: ${method} ${route}`);
  /** @type {((req: any, res: any) => Promise<void>) | undefined} */
  let handler;
  const app = {
    [method]: (/** @type {string} */ r, /** @type {any[]} */ ...fns) => {
      assert.equal(r, route);
      assert.ok(fns.length >= 2, 'requireAuthAI fehlt');
      handler = fns[fns.length - 1];
    },
  };
  const bindings = { ...deps, app, requireAuthAI: () => {} };
  new Function(...Object.keys(bindings), source.slice(start, end + '\n});'.length))(...Object.values(bindings));
  assert.equal(typeof handler, 'function');
  return /** @type {(req: any, res: any) => Promise<void>} */ (handler);
}

/**
 * Zustandsbehafteter In-Memory-Supabase-Fake mit echter `.eq()`-Auswertung.
 * @param {{
 *   prescriptions?: Record<string, any>[],
 *   leads?: Record<string, any>[],
 *   profiles?: Record<string, any>[],
 *   users?: Record<string, string>,
 *   lizenzModus?: string | null,
 * }} [init]
 */
function erstelleUmgebung(init = {}) {
  const tabellen = {
    prescriptions: structuredClone(init.prescriptions ?? [{
      id: 'rx-logo-a',
      owner_id: 'praxis-a',
      patient_id: 'pat-a',
      therapie_bereich: 'stimme',
      status: 'confirmed',
      rezeptart: 'kassen',
      heilmittel: 'Sprachtherapie',
      heilmittel_position: '33102',
      heilmittel_items: structuredClone(LOGO_ITEMS_ORIG),
      anzahl_einheiten: 10,
      vorrangig_einheiten: 5,
      updated_at: '2026-11-02T10:00:00.000Z',
    }]),
    leads: structuredClone(init.leads ?? [
      { id: 'pat-a', owner_id: 'praxis-a', first_name: 'Anna', last_name: 'Muster' },
      { id: 'pat-b', owner_id: 'praxis-b', first_name: 'Bernd', last_name: 'Fremd' },
    ]),
    profiles: structuredClone(init.profiles ?? [
      { id: 'praxis-a', role: 'owner', owner_id: null, plan_status: 'active' },
      { id: 'emp-a', role: 'employee', owner_id: 'praxis-a', plan_status: 'active' },
      { id: 'praxis-b', role: 'owner', owner_id: null, plan_status: 'active' },
    ]),
    prescription_validations: /** @type {Record<string, any>[]} */ ([]),
    invoices: /** @type {Record<string, any>[]} */ ([]),
    box_lizenz_status: init.lizenzModus !== undefined && init.lizenzModus !== null
      ? [{ id: true, modus: init.lizenzModus }]
      : [],
  };
  const users = init.users ?? {
    'tok-a': 'praxis-a',
    'tok-emp-a': 'emp-a',
    'tok-b': 'praxis-b',
  };
  /** @type {Array<{ table: string, op: string, value: any, filters: Array<[string, unknown]> }>} */
  const writes = [];
  /** @type {Array<{ tenantId: string }>} */
  const doctors = [];
  /** @type {unknown[][]} */
  const errors = [];
  let seq = 0;

  const supabase = {
    auth: {
      getUser: async (/** @type {string} */ token) => (
        users[token]
          ? { data: { user: { id: users[token] } }, error: null }
          : { data: { user: null }, error: { message: 'invalid token' } }
      ),
    },
    from(/** @type {keyof typeof tabellen} */ table) {
      let op = 'select';
      /** @type {any} */ let value = null;
      /** @type {Array<[string, unknown]>} */ const filters = [];
      let singleMode = '';
      const chain = {
        select() { return chain; },
        eq(/** @type {string} */ col, /** @type {unknown} */ val) { filters.push([col, val]); return chain; },
        or() { return chain; },
        in() { return chain; },
        ilike() { return chain; },
        limit() { return chain; },
        order() { return chain; },
        insert(/** @type {any} */ v) { op = 'insert'; value = structuredClone(v); return chain; },
        update(/** @type {any} */ v) { op = 'update'; value = structuredClone(v); return chain; },
        single() { singleMode = 'single'; return chain; },
        maybeSingle() { singleMode = 'maybe'; return chain; },
        then(/** @type {any} */ resolve, /** @type {any} */ reject) {
          try {
            const rows = tabellen[table];
            if (!rows) throw new Error(`Unerwartete Tabelle: ${String(table)}`);
            const match = (/** @type {Record<string, any>} */ r) => filters.every(([k, v]) => r[k] === v);
            /** @type {any} */
            let data;
            if (op === 'select') {
              const found = rows.filter(match).map((r) => structuredClone(r));
              data = singleMode ? (found[0] ?? null) : found;
            } else if (op === 'insert') {
              const row = { id: `${String(table)}-${++seq}`, ...structuredClone(value) };
              rows.push(row);
              writes.push({ table: String(table), op, value: structuredClone(value), filters: [...filters] });
              data = singleMode ? structuredClone(row) : [structuredClone(row)];
            } else if (op === 'update') {
              const matched = rows.filter(match);
              for (const r of matched) Object.assign(r, structuredClone(value));
              writes.push({ table: String(table), op, value: structuredClone(value), filters: [...filters] });
              data = singleMode ? (matched[0] ? structuredClone(matched[0]) : null) : matched.map((r) => structuredClone(r));
            }
            return Promise.resolve({ data, error: null }).then(resolve, reject);
          } catch (e) {
            return Promise.reject(e).then(resolve, reject);
          }
        },
      };
      return chain;
    },
  };

  const deps = {
    supabase, istPraxisPfad, validiereBarcodeErfassung, computedMitErfassung,
    heilmittelPositionAufloesen, ersatzBereichLaden, ergoSperreBeimSpeichern,
    kartenIkNormalisieren, artFelderAusRezept, rezeptartWechselPruefen,
    bgFelderAusRezept, bgAenderungGesperrt, entlassFelderAusRezept,
    behandlungsbeginnFuerPatch, entwurfStand, pruefungNachArt, standVeraltet,
    ermittleGueltigBis, therapieBereichAusRezept, statusAusAbrechnungStatus,
    normalisiereGeschlecht, pruefeHeilmittelItems, validateRezept, rezeptEingabe,
    itemsMitDeckel, itemsNachAenderung, mitGespeicherterBestaetigung, mitLogoZeiten,
    kostentraegerIkAufloesen: async () => null,
    resolveOrCreateArzt: async (/** @type {unknown} */ _db, /** @type {string} */ tenantId) => {
      doctors.push({ tenantId });
      return { id: 'arzt-synthetic' };
    },
    console: { error: (/** @type {unknown[]} */ ...a) => errors.push(a), warn: () => {} },
  };

  const postHandler = ladeHandler('post', '/api/rezept/confirm', deps);
  const patchHandler = ladeHandler('patch', '/api/rezept/:id', deps);

  /**
   * @param {'post'|'patch'} method
   * @param {{
   *   auth: { tenantId: string, userId: string, role: string },
   *   id?: string,
   *   body: Record<string, any>,
   *   token?: string,
   *   middleware?: any,
   * }} reqOpts
   */
  async function sende(method, { auth, id = 'rx-logo-a', body, token, middleware }) {
    const req = {
      method: method.toUpperCase(),
      path: method === 'post' ? '/rezept/confirm' : `/rezept/${id}`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      auth,
      params: { id },
      body,
    };
    const res = {
      statusCode: 200,
      /** @type {any} */ body: null,
      status(/** @type {number} */ c) { this.statusCode = c; return this; },
      json(/** @type {any} */ v) { this.body = v; return this; },
    };
    const handler = method === 'post' ? postHandler : patchHandler;
    if (middleware) {
      let weiter = false;
      await middleware(req, res, () => { weiter = true; });
      if (weiter) await handler(req, res);
    } else {
      await handler(req, res);
    }
    assert.deepEqual(errors, [], `Unerwarteter 500er im Handler: ${JSON.stringify(errors)}`);
    return res;
  }

  return { tabellen, writes, doctors, supabase, sende };
}

/**
 * @param {Record<string, any>} [overrides]
 */
function logoBody(overrides = {}) {
  const { rezept: rezeptOverride, ...rest } = overrides;
  return {
    patient_id: 'pat-a',
    ...rest,
    parsed: {
      patient: { first_name: 'Anna', last_name: 'Muster', geburtsdatum: '1966-03-08' },
      arzt: { ausstellungsdatum: '2026-11-02' },
      rezept: {
        therapiebereich: 'stimme',
        heilmittel: 'Sprachtherapie',
        icd10: 'R47.8',
        diagnosegruppe: 'SP1',
        frequenz: '1-3x wöchentlich',
        leitsymptomatik: ['a'],
        behandlungsbeginn: '2026-11-05',
        heilmittel_items: structuredClone(LOGO_ITEMS_NEU),
        anzahl_einheiten: 10,
        ...rezeptOverride,
      },
    },
  };
}

// ── Fall 24: Mandantentrennung für zweizeilige Logopädie-Verordnungen ────────

test('Fall 24 PATCH: Praxis B darf zweizeilige Logo-VO von Praxis A nicht ändern', async () => {
  const env = erstelleUmgebung();
  const vorher = structuredClone(env.tabellen.prescriptions[0]);
  const res = await env.sende('patch', {
    auth: { tenantId: 'praxis-b', userId: 'praxis-b', role: 'owner' },
    id: 'rx-logo-a',
    body: logoBody({ patient_id: null }),
  });
  assert.equal(res.statusCode, 403);
  assert.deepEqual(env.writes, []);
  assert.deepEqual(env.doctors, []);
  assert.deepEqual(env.tabellen.prescriptions[0], vorher);
});

test('Fall 24 PATCH: Praxis A darf eigene Logo-VO nicht auf fremden Patienten von Praxis B umhängen', async () => {
  const env = erstelleUmgebung();
  const vorher = structuredClone(env.tabellen.prescriptions[0]);
  const res = await env.sende('patch', {
    auth: { tenantId: 'praxis-a', userId: 'praxis-a', role: 'owner' },
    id: 'rx-logo-a',
    body: logoBody({ patient_id: 'pat-b' }),
  });
  assert.equal(res.statusCode, 403);
  assert.deepEqual(env.writes, []);
  assert.deepEqual(env.doctors, []);
  assert.deepEqual(env.tabellen.prescriptions[0], vorher);
});

test('Fall 24 POST: Praxis B darf zweizeilige Logo-VO weder für Patienten noch mit Bildpfad von Praxis A anlegen', async () => {
  const env1 = erstelleUmgebung();
  const resPatient = await env1.sende('post', {
    auth: { tenantId: 'praxis-b', userId: 'praxis-b', role: 'owner' },
    body: logoBody({ patient_id: 'pat-a' }),
  });
  assert.equal(resPatient.statusCode, 403);
  assert.deepEqual(env1.writes, []);
  assert.deepEqual(env1.doctors, []);

  const env2 = erstelleUmgebung();
  const resPfad = await env2.sende('post', {
    auth: { tenantId: 'praxis-b', userId: 'praxis-b', role: 'owner' },
    body: logoBody({ patient_id: null, patient_neu: true, storage_path: 'praxis-a/rezept.jpg' }),
  });
  assert.equal(resPfad.statusCode, 400);
  assert.deepEqual(env2.writes, []);
  assert.deepEqual(env2.doctors, []);
});

test('Fall 24 Gegenprobe: Praxis A legt eigene zweizeilige Logo-VO an und ändert sie', async () => {
  const env = erstelleUmgebung();
  const postRes = await env.sende('post', {
    auth: { tenantId: 'praxis-a', userId: 'praxis-a', role: 'owner' },
    body: logoBody({ patient_id: 'pat-a' }),
  });
  assert.equal(postRes.statusCode, 200, JSON.stringify(postRes.body));
  const angelegte = env.tabellen.prescriptions.find((r) => r.id === postRes.body.prescription_id);
  assert.equal(angelegte?.owner_id, 'praxis-a');
  assert.equal(angelegte?.anzahl_einheiten, 10);
  assert.deepEqual(angelegte?.heilmittel_items.map((/** @type {any} */ i) => [i.code, i.einheiten]), [['33102', 6], ['33103', 4]]);

  const patchRes = await env.sende('patch', {
    auth: { tenantId: 'praxis-a', userId: 'praxis-a', role: 'owner' },
    id: 'rx-logo-a',
    body: logoBody({ patient_id: 'pat-a' }),
  });
  assert.equal(patchRes.statusCode, 200, JSON.stringify(patchRes.body));
  const geaendert = env.tabellen.prescriptions.find((r) => r.id === 'rx-logo-a');
  assert.equal(geaendert?.owner_id, 'praxis-a');
  assert.equal(geaendert?.anzahl_einheiten, 10);
  assert.deepEqual(geaendert?.heilmittel_items.map((/** @type {any} */ i) => [i.code, i.einheiten]), [['33102', 6], ['33103', 4]]);
});

// ── Fall 26: Nur-Lesen (SaaS & Box) für zweizeilige Logopädie-Verordnungen ──

test('Fall 26 Verdrahtung: server.js registriert beide Nur-Lesen-Tore vor POST und PATCH /api/rezept', () => {
  const saasTor = source.indexOf("app.use('/api', createNurLesenGate({ supabase }))");
  const boxTor = source.indexOf("app.use('/api', createKutuNurLesenGate({ supabase }))");
  const postIdx = source.indexOf("app.post('/api/rezept/confirm',");
  const patchIdx = source.indexOf("app.patch('/api/rezept/:id',");
  assert.ok(saasTor > 0 && boxTor > 0 && postIdx > 0 && patchIdx > 0);
  assert.ok(saasTor < postIdx && saasTor < patchIdx);
  assert.ok(boxTor < postIdx && boxTor < patchIdx);
});

test('Fall 26 SaaS Nur-Lesen: gekündigte Praxis (Inhaber & Mitarbeitende) wird bei POST und PATCH abgelehnt', async () => {
  const saas = (/** @type {unknown} */ s) => ['canceled', 'expired', 'deleted'].includes(/** @type {string} */ (s));
  for (const [planStatus, auth, token] of /** @type {const} */ ([
    ['canceled', { tenantId: 'praxis-a', userId: 'praxis-a', role: 'owner' }, 'tok-a'],
    ['expired', { tenantId: 'praxis-a', userId: 'emp-a', role: 'employee' }, 'tok-emp-a'],
  ])) {
    const env = erstelleUmgebung({
      profiles: [
        { id: 'praxis-a', role: 'owner', owner_id: null, plan_status: planStatus },
        { id: 'emp-a', role: 'employee', owner_id: 'praxis-a', plan_status: 'active' },
      ],
    });
    const vorher = structuredClone(env.tabellen.prescriptions[0]);
    const gate = createNurLesenGate({ supabase: env.supabase, nurLesen: saas });
    for (const method of /** @type {const} */ (['post', 'patch'])) {
      const res = await env.sende(method, { auth, token, middleware: gate, body: logoBody() });
      assert.equal(res.statusCode, 403, `${planStatus} ${method}`);
      assert.equal(res.body.code, NUR_LESEN_ANTWORT.code);
    }
    assert.deepEqual(env.writes, []);
    assert.deepEqual(env.doctors, []);
    assert.deepEqual(env.tabellen.prescriptions[0], vorher);
  }

  // Gegenprobe: aktive Praxis läuft durch das Tor
  const aktiv = erstelleUmgebung();
  const aktivGate = createNurLesenGate({ supabase: aktiv.supabase, nurLesen: saas });
  const rPost = await aktiv.sende('post', {
    auth: { tenantId: 'praxis-a', userId: 'emp-a', role: 'employee' },
    token: 'tok-emp-a', middleware: aktivGate, body: logoBody(),
  });
  const rPatch = await aktiv.sende('patch', {
    auth: { tenantId: 'praxis-a', userId: 'praxis-a', role: 'owner' },
    token: 'tok-a', middleware: aktivGate, body: logoBody(),
  });
  assert.equal(rPost.statusCode, 200);
  assert.equal(rPatch.statusCode, 200);
  assert.ok(aktiv.writes.filter((w) => w.table === 'prescriptions').length === 2);
});

test('Fall 26 Box Nur-Lesen: modus nur_lesen lehnt POST und PATCH ab, voll lässt durch', async () => {
  const gesperrt = erstelleUmgebung({ lizenzModus: 'nur_lesen' });
  const vorher = structuredClone(gesperrt.tabellen.prescriptions[0]);
  const gateZu = createKutuNurLesenGate({ supabase: gesperrt.supabase, istKutuFn: () => true });
  for (const method of /** @type {const} */ (['post', 'patch'])) {
    const res = await gesperrt.sende(method, {
      auth: { tenantId: 'praxis-a', userId: 'praxis-a', role: 'owner' },
      token: 'tok-a', middleware: gateZu, body: logoBody(),
    });
    assert.equal(res.statusCode, 403, method);
    assert.equal(res.body.code, LIZENZ_NUR_LESEN_ANTWORT.code);
  }
  assert.deepEqual(gesperrt.writes, []);
  assert.deepEqual(gesperrt.doctors, []);
  assert.deepEqual(gesperrt.tabellen.prescriptions[0], vorher);

  const offen = erstelleUmgebung({ lizenzModus: 'voll' });
  const gateOffen = createKutuNurLesenGate({ supabase: offen.supabase, istKutuFn: () => true });
  const rPatch = await offen.sende('patch', {
    auth: { tenantId: 'praxis-a', userId: 'praxis-a', role: 'owner' },
    token: 'tok-a', middleware: gateOffen, body: logoBody(),
  });
  assert.equal(rPatch.statusCode, 200);
  assert.ok(offen.writes.some((w) => w.table === 'prescriptions' && w.op === 'update'));
});
