// B1 Tests: Unumgehbare Server-Pflichtvorschau für Mail-KI (O-283, guvenlik K-MAIL-KI-B).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { createVorschauService, validateSchwaerzungen } from './ki-vorschau.js';
import { executeKiTask } from './ki-gateway.js';
import { createAufgabenSperreStore } from './ki-aufgaben-sperre.js';
import { run as runB2cDraft } from './tasks/b2c-draft.js';
import { run as runB2bDraft } from './tasks/b2b-draft.js';
import { run as runAppointmentConfirm } from './tasks/appointment-confirm-draft.js';

const POSIX_RECHTE_FEHLEN = process.platform === 'win32' && 'Windows: keine POSIX-Dateirechte';

const TEST_DEK = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const AUTH = { userId: '11111111-1111-4111-8111-111111111111', tenantId: '11111111-1111-4111-8111-111111111111', role: 'owner' };
const OWNER_DECISION = {
  enabled: true,
  informationVersion: '2026-10-30-v1',
  version: '2026-10-30-v1',
  decidedAt: '2026-12-01T10:00:00.000Z'
};
const CFG_DIREKT = {
  valid: true,
  mode: 'direkt',
  provider: 'azure',
  region: 'germanywestcentral',
  endpoint: 'https://praxura-ai-resource.openai.azure.com',
  deployment: 'gpt-4o-mini',
  activationReady: true,
  mailReady: true,
  allowFreeText: true
};
const CFG_JETON = {
  valid: true,
  mode: 'jeton',
  provider: 'azure',
  region: 'germanywestcentral',
  activationReady: true,
  mailReady: true,
  allowFreeText: true
};

function makeTmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'praxura-b1-'));
}

/** @param {Record<string, any>} [overrides] */
function makeDeps(dir, overrides = {}) {
  const vorschauService = overrides.vorschauService || createVorschauService({
    secretProvider: () => Buffer.from(TEST_DEK, 'hex'),
    directory: dir,
    now: overrides.now || Date.now
  });
  let transportCalls = 0;
  let jetonCalls = 0;
  /** @type {any[]} */
  const sentMessages = [];
  const transport = overrides.transport || (async (/** @type {any} */ opts) => {
    transportCalls++;
    if (opts.beforeSend) await opts.beforeSend();
    sentMessages.push(opts.messages);
    return {
      content: JSON.stringify({ to_name: null, to_email: null, subject: 'Termin', body: 'Guten Tag.' }),
      model: 'gpt-4o-mini',
      usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 }
    };
  });
  const jetonClient = overrides.jetonClient || {
    getToken: async () => { jetonCalls++; return { token: 'fake', endpoint: 'https://praxura-ai-resource.openai.azure.com', deployment: 'gpt-4o-mini' }; },
    invalidate: () => {}
  };
  return {
    deps: {
      config: overrides.config || CFG_DIREKT,
      configProvider: overrides.configProvider,
      ownerDecision: overrides.ownerDecision !== undefined ? overrides.ownerDecision : OWNER_DECISION,
      ownerDecisionStore: overrides.ownerDecisionStore,
      aufgabenSperre: overrides.aufgabenSperre || { gesperrt: [] },
      dictionary: overrides.dictionary || ['Erika Muster'],
      vorschauService,
      transport,
      jetonClient
    },
    getTransportCalls: () => transportCalls,
    getJetonCalls: () => jetonCalls,
    sentMessages
  };
}

test('B1: ohne Freigabe (auch alter Browser) -> 409 KI_VORSCHAU_ERFORDERLICH, 0 Transport- & 0 Jeton-Aufrufe', async () => {
  const dir = makeTmpDir();
  try {
    const { deps, getTransportCalls, getJetonCalls } = makeDeps(dir, { config: CFG_JETON });
    await assert.rejects(
      () => runB2cDraft({ intent: 'Bitte Termin am Dienstag für Erika Muster bestätigen.' }, { auth: AUTH, dependencies: deps }),
      (/** @type {any} */ err) => {
        assert.equal(err.status, 409);
        assert.equal(err.code, 'KI_VORSCHAU_ERFORDERLICH');
        assert.ok(err.vorschau);
        assert.match(err.vorschau.kennung, /^[0-9a-f]{64}\.[1-9][0-9]+\.[0-9a-f]{32}$/);
        assert.ok(Array.isArray(err.vorschau.nachrichten) && err.vorschau.nachrichten.length >= 2);
        const voll = err.vorschau.nachrichten.map((/** @type {any} */ m) => m.content).join('\n');
        assert.doesNotMatch(voll, /Erika Muster/);
        assert.equal(err.vorschau.anbieter.modus, 'jeton');
        assert.match(err.vorschau.anbieter.modellHinweis, /Zentrale/);
        assert.match(err.vorschau.hinweis, /keine Anonymitätsgarantie/);
        return true;
      }
    );
    assert.equal(getTransportCalls(), 0, 'ohne Freigabe kein KI-Aufruf');
    assert.equal(getJetonCalls(), 0, 'ohne Freigabe kein Jeton-Aufruf');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('B1: Vorschau und an die KI gesendete Nachrichten sind byte-identisch (auch über 2 Worker / Neustart)', async () => {
  const dir = makeTmpDir();
  try {
    const payload = { intent: 'Bitte Erika Muster für den Termin am 14.01.2027 um 10:00 Uhr schreiben.' };
    // Worker 1 erzeugt Vorschau
    const w1 = makeDeps(dir);
    /** @type {any} */
    let vorschau;
    try {
      await runB2cDraft(payload, { auth: AUTH, dependencies: w1.deps });
      assert.fail('muss 409 werfen');
    } catch (/** @type {any} */ err) {
      assert.equal(err.code, 'KI_VORSCHAU_ERFORDERLICH');
      vorschau = err.vorschau;
    }

    // Worker 2 (komplett neue Service-Instanz ohne gemeinsamen RAM, nur gemeinsames dir) gibt frei
    const w2 = makeDeps(dir);
    const res = await runB2cDraft(
      { ...payload, ki_vorschau: { kennung: vorschau.kennung } },
      { auth: AUTH, dependencies: w2.deps }
    );
    assert.equal(res.draft.subject, 'Termin');
    assert.equal(w2.getTransportCalls(), 1);
    assert.deepEqual(w2.sentMessages[0], vorschau.nachrichten, 'gesendete Nachrichten müssen exakt der Vorschau entsprechen');

    // Replay-Schutz: Wiederverwendung derselben Kennung auf Worker 3 -> neue 409-Vorschau, 0 Transport
    const w3 = makeDeps(dir);
    await assert.rejects(
      () => runB2cDraft({ ...payload, ki_vorschau: { kennung: vorschau.kennung } }, { auth: AUTH, dependencies: w3.deps }),
      (/** @type {any} */ err) => {
        assert.equal(err.code, 'KI_VORSCHAU_ERFORDERLICH');
        assert.notEqual(err.vorschau.kennung, vorschau.kennung, 'Replay erzeugt frische Nonce/Kennung');
        return true;
      }
    );
    assert.equal(w3.getTransportCalls(), 0, 'Replay darf nie an den Transport gelangen');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('B1: jede Abweichung (Eingabe, Namensliste, Praxis, Nutzer, Ablauf, Einwilligung, Anbieter) erzwingt neue Vorschau', async () => {
  const dir = makeTmpDir();
  try {
    let fakeNow = Date.now();
    const payload = { intent: 'Erinnerung an den nächsten Termin für Erika Muster.' };
    const getPreview = async (/** @type {any} */ extraDeps = {}) => {
      const m = makeDeps(dir, { now: () => fakeNow, ...extraDeps });
      try {
        await runB2cDraft(payload, { auth: AUTH, dependencies: m.deps });
      } catch (/** @type {any} */ err) {
        return err.vorschau;
      }
      throw new Error('expected 409');
    };

    const v = await getPreview();

    // 1. Geänderte Eingabe
    const c1 = makeDeps(dir, { now: () => fakeNow });
    await assert.rejects(
      () => runB2cDraft({ intent: 'Geänderter Text für Erika Muster.', ki_vorschau: { kennung: v.kennung } }, { auth: AUTH, dependencies: c1.deps }),
      { code: 'KI_VORSCHAU_ERFORDERLICH' }
    );
    assert.equal(c1.getTransportCalls(), 0);

    // 2. Geänderte Namensliste (neues Wort im Mandanten-Wörterbuch)
    const c2 = makeDeps(dir, { now: () => fakeNow, dictionary: ['Erika Muster', 'Erinnerung'] });
    await assert.rejects(
      () => runB2cDraft({ ...payload, ki_vorschau: { kennung: v.kennung } }, { auth: AUTH, dependencies: c2.deps }),
      { code: 'KI_VORSCHAU_ERFORDERLICH' }
    );
    assert.equal(c2.getTransportCalls(), 0);

    // 3. Anderer Nutzer
    const c3 = makeDeps(dir, { now: () => fakeNow });
    await assert.rejects(
      () => runB2cDraft({ ...payload, ki_vorschau: { kennung: v.kennung } }, { auth: { ...AUTH, userId: '22222222-2222-4222-8222-222222222222', role: 'employee' }, dependencies: c3.deps }),
      { code: 'KI_VORSCHAU_ERFORDERLICH' }
    );
    assert.equal(c3.getTransportCalls(), 0);

    // 4. Andere Praxis (Mandant)
    const c4 = makeDeps(dir, { now: () => fakeNow });
    await assert.rejects(
      () => runB2cDraft({ ...payload, ki_vorschau: { kennung: v.kennung } }, { auth: { ...AUTH, tenantId: '33333333-3333-4333-8333-333333333333' }, dependencies: c4.deps }),
      { code: 'KI_VORSCHAU_ERFORDERLICH' }
    );
    assert.equal(c4.getTransportCalls(), 0);

    // 5. Geänderte Einwilligungs-decidedAt (Aus-/Wiedereinschalten)
    const c5 = makeDeps(dir, { now: () => fakeNow, ownerDecision: { ...OWNER_DECISION, decidedAt: '2026-12-08T12:00:00.000Z' } });
    await assert.rejects(
      () => runB2cDraft({ ...payload, ki_vorschau: { kennung: v.kennung } }, { auth: AUTH, dependencies: c5.deps }),
      { code: 'KI_VORSCHAU_ERFORDERLICH' }
    );
    assert.equal(c5.getTransportCalls(), 0);

    // 6. Geänderte Region
    const c6 = makeDeps(dir, { now: () => fakeNow, config: { ...CFG_DIREKT, region: 'swedencentral' } });
    await assert.rejects(
      () => runB2cDraft({ ...payload, ki_vorschau: { kennung: v.kennung } }, { auth: AUTH, dependencies: c6.deps }),
      { code: 'KI_VORSCHAU_ERFORDERLICH' }
    );
    assert.equal(c6.getTransportCalls(), 0);

    // 7. Abgelaufene Kennung (> 5 Min)
    fakeNow += 300_001;
    const c7 = makeDeps(dir, { now: () => fakeNow });
    await assert.rejects(
      () => runB2cDraft({ ...payload, ki_vorschau: { kennung: v.kennung } }, { auth: AUTH, dependencies: c7.deps }),
      { code: 'KI_VORSCHAU_ERFORDERLICH' }
    );
    assert.equal(c7.getTransportCalls(), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('B1: bis zu 30 Nutzerschwärzungen, 31 abgelehnt, ki_confirmation/kein_name bei Mail-KI verboten, QUASI_REIDENTIFIKATION blockiert hart', async () => {
  const dir = makeTmpDir();
  try {
    // 30 eindeutige Schwärzungen zulässig, 31 abgelehnt
    const dreissig = Array.from({ length: 30 }, (_, i) => `Stelle_${String(i).padStart(2, '0')}`);
    assert.equal(validateSchwaerzungen(dreissig).length, 30);
    assert.throws(() => validateSchwaerzungen([...dreissig, 'Stelle_30']), { code: 'KI_SCHEMA' });
    assert.throws(() => validateSchwaerzungen(['⟦NAME_1⟧']), { code: 'KI_SCHEMA' });

    // Schwärzung wird in Vorschau & beim Senden maskiert
    const payload = { intent: 'Bitte den Hinweis wegen Sonderprojekt Alpha im Brief aufnehmen.' };
    const m1 = makeDeps(dir);
    /** @type {any} */
    let v;
    try {
      await runB2cDraft({ ...payload, ki_vorschau: { schwaerzungen: ['Sonderprojekt Alpha'] } }, { auth: AUTH, dependencies: m1.deps });
    } catch (/** @type {any} */ err) {
      v = err.vorschau;
    }
    const vText = v.nachrichten.map((/** @type {any} */ x) => x.content).join('\n');
    assert.doesNotMatch(vText, /Sonderprojekt Alpha/);

    const m2 = makeDeps(dir);
    await runB2cDraft(
      { ...payload, ki_vorschau: { kennung: v.kennung, schwaerzungen: ['Sonderprojekt Alpha'] } },
      { auth: AUTH, dependencies: m2.deps }
    );
    assert.equal(m2.getTransportCalls(), 1);
    assert.deepEqual(m2.sentMessages[0], v.nachrichten);

    // ki_confirmation (kein_name-Bypass) wird bei Mail-KI hart mit 400 KI_SCHEMA abgelehnt
    const m3 = makeDeps(dir);
    await assert.rejects(
      () => runB2cDraft({ ...payload, ki_confirmation: { challengeId: 'abc', choices: [] } }, { auth: AUTH, dependencies: m3.deps }),
      { status: 400, code: 'KI_SCHEMA' }
    );

    // QUASI_REIDENTIFIKATION bricht schon in Schritt 1 mit 403 ab (keine Vorschau/Kennung!)
    const m4 = makeDeps(dir);
    await assert.rejects(
      () => runB2cDraft({ intent: 'Die 98-jährige Patientin aus Kleindorf kommt morgen zur Behandlung.' }, { auth: AUTH, dependencies: m4.deps }),
      (/** @type {any} */ err) => {
        assert.equal(err.status, 403);
        assert.equal(err.code, 'KI_REST_BLOCKIERT');
        assert.equal(err.vorschau, undefined);
        return true;
      }
    );
    assert.equal(m4.getTransportCalls(), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('B1: fehlender DATA_ENCRYPTION_KEY -> 503 KI_VORSCHAU_UNAVAILABLE (kein Zufalls-Fallback) & Marker-Cleanup vor Cap', async () => {
  const dir = makeTmpDir();
  const prevDek = process.env.DATA_ENCRYPTION_KEY;
  try {
    delete process.env.DATA_ENCRYPTION_KEY;
    const svcNoKey = createVorschauService({ directory: dir });
    const { deps } = makeDeps(dir, { vorschauService: svcNoKey });
    await assert.rejects(
      () => runAppointmentConfirm({ slots: [{ date: '2027-01-15', time: '09:00' }] }, { auth: AUTH, dependencies: deps }),
      { status: 503, code: 'KI_VORSCHAU_UNAVAILABLE' }
    );

    // Marker-Cleanup bereinigt abgelaufene Marker VOR Cap-Prüfung und lässt fremde Dateien in Ruhe
    const fremd = path.join(dir, '11111111-1111-4111-8111-111111111111.json');
    fs.writeFileSync(fremd, '{"enabled":true}', { mode: 0o600 });
    let nowMs = 1_700_000_000_000;
    const svcSmall = createVorschauService({
      secretProvider: () => Buffer.from(TEST_DEK, 'hex'),
      directory: dir,
      now: () => nowMs,
      maxActiveMarkers: 2
    });
    assert.equal(svcSmall.verbraucheEinmalig({ sig: 'a'.repeat(64), expiresAt: nowMs + 10_000 }).consumed, true);
    assert.equal(svcSmall.verbraucheEinmalig({ sig: 'b'.repeat(64), expiresAt: nowMs + 10_000 }).consumed, true);
    // Aktiv voll -> 503
    assert.throws(() => svcSmall.verbraucheEinmalig({ sig: 'c'.repeat(64), expiresAt: nowMs + 10_000 }), { code: 'KI_VORSCHAU_UNAVAILABLE' });
    // Nach Ablauf werden die alten bereinigt und neuer Marker klappt!
    nowMs += 20_000;
    assert.equal(svcSmall.verbraucheEinmalig({ sig: 'd'.repeat(64), expiresAt: nowMs + 10_000 }).consumed, true);
    assert.ok(fs.existsSync(fremd), 'fremde Datei in ki_freigaben darf nie gelöscht werden');
  } finally {
    if (prevDek !== undefined) process.env.DATA_ENCRYPTION_KEY = prevDek;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('B1: beforeSend bei 401/429-Retry blockiert Widerruf oder Einwilligungswechsel ohne zweiten Transport', async () => {
  const dir = makeTmpDir();
  try {
    let currentDecision = { ...OWNER_DECISION };
    const decisionStore = { read: async () => currentDecision, set: async () => /** @type {any} */ ({}) };
    const payload = { intent: 'Bitte kurzen Terminhinweis schreiben.' };
    const m1 = makeDeps(dir, { ownerDecision: null, ownerDecisionStore: decisionStore });
    /** @type {any} */
    let v;
    try {
      await runB2cDraft(payload, { auth: AUTH, dependencies: m1.deps });
    } catch (/** @type {any} */ err) {
      v = err.vorschau;
    }

    let retryAttempt = 0;
    const retryTransport = async (/** @type {any} */ opts) => {
      retryAttempt++;
      await opts.beforeSend(); // Versuch 1: noch OK -> simuliere 429
      currentDecision = { ...OWNER_DECISION, enabled: false }; // Widerruf vor Retry 2
      retryAttempt++;
      await opts.beforeSend(); // Versuch 2: muss werfen!
      return { content: '{}' };
    };
    const m2 = makeDeps(dir, { ownerDecision: null, ownerDecisionStore: decisionStore, transport: retryTransport });
    await assert.rejects(
      () => runB2cDraft({ ...payload, ki_vorschau: { kennung: v.kennung } }, { auth: AUTH, dependencies: m2.deps }),
      { status: 503, code: 'AI_OWNER_OPTIN_REQUIRED' }
    );
    assert.equal(retryAttempt, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('B1 Router: Rate-Limit auf POST /:task, 409 KI_VORSCHAU_ERFORDERLICH mit Cache-Control: no-store & Praxissperren in /_healthstate und /_config', async () => {
  process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
  process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-service-role-key';
  const { createAiRouter, aggregateNutzungRows } = await import('./router.js');
  const dir = makeTmpDir();
  const prevDek = process.env.DATA_ENCRYPTION_KEY;
  process.env.DATA_ENCRYPTION_KEY = TEST_DEK;
  try {
    const aufgabenStore = createAufgabenSperreStore({ directory: dir });
    await aufgabenStore.set(AUTH, { gesperrt: ['mail'] });
    const store = { read: async () => OWNER_DECISION, set: async () => /** @type {any} */ ({}) };

    const app = express();
    app.use(express.json());
    let hits = 0;
    const router = createAiRouter({
      store,
      aufgabenStore,
      configProvider: () => ({ ...CFG_DIREKT, transcribeDeployment: 'whisper' }),
      authMiddleware: (req, _res, next) => { req.auth = AUTH; next(); },
      taskLimiter: (req, res, next) => {
        hits++;
        if (hits > 2) return res.status(429).json({ success: false, code: 'AI_RATE_LIMIT_EXCEEDED', error: 'Zu viele KI-Anfragen.' });
        next();
      },
      tasks: {
        'b2c-draft': async (body, ctx) => executeKiTask({
          task: 'b2c-draft',
          payload: body,
          context: ctx,
          buildMessages: () => [{ role: 'system', content: 'sys' }, { role: 'user', content: 'usr' }],
          validateOutput: () => true,
          dependencies: {
            ...ctx.dependencies,
            aufgabenSperre: { gesperrt: [] },
            dictionary: ['Erika Muster'],
            vorschauService: createVorschauService({ secretProvider: () => Buffer.from(TEST_DEK, 'hex'), directory: dir }),
            transport: async () => ({ content: '{}' })
          }
        })
      }
    });
    app.use('/api/ai', router);

    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = /** @type {import('node:net').AddressInfo} */ (/** @type {http.Server} */ (server).address()).port;

    try {
      // /_healthstate berücksichtigt Praxissperre 'mail'
      const hs = await fetch(`http://127.0.0.1:${port}/api/ai/_healthstate`).then(r => r.json());
      assert.equal(hs.active, true);
      assert.equal(hs.capabilities.mailDraft, false, 'mailDraft muss false sein wenn Gruppe mail gesperrt ist');
      assert.equal(hs.capabilities.appointmentDraft, false);
      assert.equal(hs.diktat_verfuegbar, true, 'diktat bleibt unabhängig verfügbar');

      // /_config ebenfalls
      const cfgRes = await fetch(`http://127.0.0.1:${port}/api/ai/_config`).then(r => r.json());
      assert.equal(cfgRes.capabilities.mailDraft, false);
      assert.equal(cfgRes.diktat_verfuegbar, true);

      // POST /:task -> 409 KI_VORSCHAU_ERFORDERLICH + Cache-Control: no-store
      const r1 = await fetch(`http://127.0.0.1:${port}/api/ai/b2c-draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ intent: 'Termin bestätigen' })
      });
      assert.equal(r1.status, 409);
      assert.equal(r1.headers.get('cache-control'), 'no-store');
      const j1 = await r1.json();
      assert.equal(j1.code, 'KI_VORSCHAU_ERFORDERLICH');
      assert.ok(j1.vorschau?.kennung);
      assert.equal(j1.vorschau.anbieter.endpoint, undefined);

      // Rate-Limit greift ab 3. Request
      await fetch(`http://127.0.0.1:${port}/api/ai/b2c-draft`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ intent: 'Termin 2' }) });
      const r3 = await fetch(`http://127.0.0.1:${port}/api/ai/b2c-draft`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ intent: 'Termin 3' }) });
      assert.equal(r3.status, 429);
      const j3 = await r3.json();
      assert.equal(j3.code, 'AI_RATE_LIMIT_EXCEEDED');

      // aggregateNutzungRows ignoriert status='vorschau'
      const agg = aggregateNutzungRows([
        { task: 'b2c-draft', status: 'vorschau', dry_run: true, prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
        { task: 'b2c-draft', status: 'ok', dry_run: false, prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 }
      ], true);
      assert.equal(agg.totalCalls, 1);
      assert.equal(agg.okCalls, 1);
      assert.equal(agg.errorCalls, 0);
      assert.equal(agg.dryRunCalls, 0);
    } finally {
      await new Promise((r) => /** @type {http.Server} */ (server).close(r));
    }
  } finally {
    if (prevDek !== undefined) process.env.DATA_ENCRYPTION_KEY = prevDek;
    else delete process.env.DATA_ENCRYPTION_KEY;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('B1 Review-Regressionen: SCHWAERZUNG-Typ (klein/Mehrwort), b2b-draft, feldübergreifende Quasi-Reidentifikation & frische Anbieterdaten bei Mid-Request-Wechsel', { skip: POSIX_RECHTE_FEHLEN }, async () => {
  const dir = makeTmpDir();
  try {
    // 1. Nutzerschwärzung eines COMMON_WORD_SURNAMES-Worts ("klein") + Mehrwort ("Praxis Beispiel") ohne Zerlegung
    const m1 = makeDeps(dir);
    /** @type {any} */
    let v1;
    try {
      await runB2cDraft(
        {
          intent: 'Bitte klein notieren, Rückfrage über Praxis Beispiel in der Praxis.',
          ki_vorschau: { schwaerzungen: ['klein', 'Praxis Beispiel'] }
        },
        { auth: AUTH, dependencies: m1.deps }
      );
    } catch (/** @type {any} */ err) {
      v1 = err.vorschau;
    }
    assert.ok(v1?.kennung);
    const v1Json = JSON.stringify(v1.nachrichten);
    assert.ok(!v1Json.includes('klein'), 'Explizite Schwärzung "klein" muss maskiert werden');
    assert.ok(!v1Json.includes('Praxis Beispiel'), 'Mehrwort-Schwärzung muss als Ganzes maskiert werden');
    assert.ok(v1Json.includes('in der Praxis'), 'Mehrwort-Schwärzung darf unbeteiligtes "Praxis" nicht zerlegen');
    assert.match(v1Json, /⟦SCHWAERZUNG_[a-f0-9]{32}_\d+⟧/);

    // 2. b2b-draft durchläuft ebenfalls die Pflichtvorschau
    const m2 = makeDeps(dir);
    let b2bErr = null;
    try {
      await runB2bDraft(
        { intent: 'Kooperation für podologische Praxis anfragen.' },
        { auth: AUTH, dependencies: m2.deps }
      );
    } catch (err) {
      b2bErr = err;
    }
    assert.equal(/** @type {any} */ (b2bErr)?.code, 'KI_VORSCHAU_ERFORDERLICH');
    assert.equal(m2.getTransportCalls(), 0);

    // 3. Feldübergreifende QUASI_REIDENTIFIKATION blockiert schon in Schritt 1 mit 403 (keine tote 409-Kennung)
    const m3 = makeDeps(dir);
    let qErr = null;
    try {
      await runB2cDraft(
        {
          intent: 'Termin für 98-jährige Patientin',
          owner_info: { extra_context: 'aus Kleindorf dringend rückrufen' }
        },
        { auth: AUTH, dependencies: m3.deps }
      );
    } catch (err) {
      qErr = err;
    }
    assert.equal(/** @type {any} */ (qErr)?.status, 403);
    assert.equal(/** @type {any} */ (qErr)?.code, 'KI_REST_BLOCKIERT');
    assert.equal(/** @type {any} */ (qErr)?.vorschau, undefined);

    // 4. Mid-Request-Regionswechsel liefert in der frischen 409-Vorschau bereits die neue Region (und Schritt 3 gelingt)
    let activeCfg = { ...CFG_DIREKT, region: 'germanywestcentral' };
    let cfgReads = 0;
    const dynDeps = (/** @type {any} */ extra = {}) => makeDeps(dir, {
      config: undefined,
      configProvider: async () => {
        cfgReads++;
        // Während Schritt 2 (2. Lesen innerhalb Schritt 2 = insgesamt 3. Lesen) wechselt die Region
        if (cfgReads === 3) activeCfg = { ...CFG_DIREKT, region: 'swedencentral' };
        return activeCfg;
      },
      ...extra
    });
    const d1 = dynDeps();
    let vInit = null;
    try {
      await runB2cDraft({ intent: 'Bitte Termin vorschlagen.' }, { auth: AUTH, dependencies: d1.deps });
    } catch (/** @type {any} */ e) {
      vInit = e.vorschau;
    }
    assert.equal(vInit.anbieter.region, 'germanywestcentral');

    let vFresh = null;
    try {
      await runB2cDraft({ intent: 'Bitte Termin vorschlagen.', ki_vorschau: { kennung: vInit.kennung } }, { auth: AUTH, dependencies: d1.deps });
    } catch (/** @type {any} */ e) {
      assert.equal(e.code, 'KI_VORSCHAU_ERFORDERLICH');
      vFresh = e.vorschau;
    }
    assert.equal(vFresh.anbieter.region, 'swedencentral', 'Frische Vorschau muss die neue Region tragen');
    assert.equal(d1.getTransportCalls(), 0);

    // Mit der frischen Kennung gelingt der Aufruf jetzt ohne erneute 409-Schleife
    const okRes = await runB2cDraft({ intent: 'Bitte Termin vorschlagen.', ki_vorschau: { kennung: vFresh.kennung } }, { auth: AUTH, dependencies: d1.deps });
    assert.equal(okRes.draft.subject, 'Termin');
    assert.equal(d1.getTransportCalls(), 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
