// Unified AI gateway — POST /api/ai/:task & /_config & /_health
//
// M4 Task/Router Integration:
// - Authenticated GET /_health try-safe
// - Private owner-only GET/PATCH /_config for versioned opt-in from gateway store
// - Effective state includes mode, operator ready, owner active, mailReady, clear German disabled reason
// - PATCH accepts only exact local opt-in fields (enabled, informationVersion)
// - Revocation invalidates in-memory token if supported
// - HTTP task errors return fixed safe German messages via safeAiError
// - KI_RUECKFRAGE exposes bounded local challenge/candidates only
// - Unknown task returns fixed German 404 without reflecting parameters
// - Zero raw exception echoing or prompt logging

import express from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth, requireOwner } from './auth.js';
import { logCall, hashRequest, getAiSupabaseClient } from './audit.js';
import { safeAiError } from './ki-privacy.js';
import { createAiConfig, healthSummary, EU_DATA_BOUNDARY_REGIONS, VERIFIED_AZURE_HOSTS } from './ki-config.js';
import { chat as azureChat } from './azureClient.js';
import { CURRENT_EINWILLIGUNG_VERSION } from './ki-einwilligung.js';
import { getOwnerDecisionStore, getTenantJetonClient, invalidateTenantJeton } from './ki-gateway.js';
import { lokalesDiktatAktiv, lokalesDiktatGrund, transkribiereLokal, wavSekunden, LOKALES_MODELL, MAX_SEKUNDEN } from './diktat-lokal.js';
import { getAufgabenSperreStore, aufgabenListe, aufgabeErlaubt } from './ki-aufgaben-sperre.js';


import { run as b2cDraft } from './tasks/b2c-draft.js';
import { run as b2bDraft } from './tasks/b2b-draft.js';
import { run as appointmentConfirmDraft } from './tasks/appointment-confirm-draft.js';
import { run as seriesScheduler } from './tasks/series-scheduler.js';
import { run as rezeptNormalize } from './tasks/rezept-normalize.js';
import { run as rezeptOcr } from './tasks/rezept-ocr.js';
import { run as rezeptValidate } from './tasks/rezept-validate.js';
import { run as transkribieren } from './tasks/transkribieren.js';
import { run as mailAssist } from './tasks/mail-assist.js';
import { run as notizKorrektur } from './tasks/notiz-korrektur.js';
import { NOTIZ_TASK, notizKorrekturFreigegeben } from './ki-notiz-freigabe.js';

/**
 * Anbieter/Region für die Einstellungen (nur lesend). Bewusst ohne Endpunkt-Host oder Deployment-Namen.
 * @param {any} cfg
 * @returns {{ name: string, region: string|null, euRegion: boolean } | null}
 */
export function anbieterAnzeige(cfg) {
  if (!cfg || !['direkt', 'jeton'].includes(cfg.mode)) return null;
  /** @type {Record<string, string>} */
  const NAMEN = { azure: 'Microsoft Azure OpenAI' };
  const region = typeof cfg.region === 'string' && /^[a-z0-9-]{2,40}$/.test(cfg.region) ? cfg.region : null;
  // Eigener Azure-Zugang der Praxis (Konsey 24.11.2026, Option D): Host nicht in der festen Praxura-Liste.
  let eigener = false;
  try { eigener = cfg.mode === 'direkt' && !!cfg.endpoint && !VERIFIED_AZURE_HOSTS.includes(new URL(String(cfg.endpoint)).hostname.toLowerCase()); } catch { eigener = false; }
  const name = eigener ? 'Eigener Azure-Zugang (Admin-Konfiguration)' : (NAMEN[String(cfg.provider || 'azure')] || 'Unbekannter Anbieter');
  return { name, region, euRegion: !!region && EU_DATA_BOUNDARY_REGIONS.includes(region), ...(eigener ? { eigener: true } : {}) };
}

const LOKALES_DIKTAT_LABEL = 'Sprachdiktat auf Ihrem Praxis-Server (ohne Cloud-Dienst)';

export const TASKS = Object.freeze({
  'b2c-draft': b2cDraft,
  'b2b-draft': b2bDraft,
  'appointment-confirm-draft': appointmentConfirmDraft,
  'series-scheduler': seriesScheduler,
  'rezept-normalize': rezeptNormalize,
  'rezept-ocr': rezeptOcr,
  'rezept-validate': rezeptValidate,
  'transkribieren': transkribieren,
  'mail-assist': mailAssist,
  'notiz-korrektur': notizKorrektur
});

const CHALLENGE_TYPES = new Set(['NAME','UNKNOWN','ANREDE_REST','ZIFFERNFOLGE','EMAIL_REST','PLZ_REST','QUASI_REIDENTIFIKATION','FUZZY_NAME_REST']);
/**
 * @param {unknown} err
 * @returns {boolean}
 */
function validChallenge(err) {
  if (!err || typeof err !== 'object') return false;
  const e = /** @type {{ challengeId?: unknown, expiresAt?: unknown, candidates?: unknown }} */ (err);
  const now = Date.now();
  if (typeof e.challengeId !== 'string' || !/^[0-9a-f]{64}\.\d{13}$/.test(e.challengeId)) return false;
  if (typeof e.expiresAt !== 'number' || !Number.isSafeInteger(e.expiresAt) || e.expiresAt <= now || e.expiresAt > now + 300000) return false;
  if (Number(e.challengeId.split('.')[1]) !== e.expiresAt) return false;
  if (!Array.isArray(e.candidates) || e.candidates.length < 1 || e.candidates.length > 5) return false;
  const ids = new Set();
  return e.candidates.every((/** @type {unknown} */ c) => {
    if (!c || typeof c !== 'object') return false;
    const cand = /** @type {{ id?: unknown, text?: unknown, type?: unknown }} */ (c);
    return typeof cand.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(cand.id) && !ids.has(cand.id) && (ids.add(cand.id), true) && typeof cand.text === 'string' && cand.text.length > 0 && cand.text.length <= 200 && typeof cand.type === 'string' && CHALLENGE_TYPES.has(cand.type);
  });
}

/**
 * Validiert ein 409 KI_VORSCHAU_ERFORDERLICH-Objekt gegen feste Ausgabegrenzen (ohne Map/Host/Deployment).
 * @param {unknown} err
 * @returns {boolean}
 */
function validVorschau(err) {
  if (!err || typeof err !== 'object') return false;
  const v = /** @type {{ vorschau?: any }} */ (err).vorschau;
  if (!v || typeof v !== 'object') return false;
  const now = Date.now();
  if (typeof v.kennung !== 'string' || !/^[0-9a-f]{64}\.[1-9][0-9]{0,15}\.[0-9a-f]{32}$/.test(v.kennung)) return false;
  if (typeof v.expiresAt !== 'number' || !Number.isSafeInteger(v.expiresAt) || v.expiresAt <= now || v.expiresAt > now + 300000) return false;
  if (Number(v.kennung.split('.')[1]) !== v.expiresAt) return false;
  if (!Array.isArray(v.nachrichten) || v.nachrichten.length < 1 || v.nachrichten.length > 20) return false;
  if (!v.nachrichten.every((/** @type {any} */ m) => m && typeof m === 'object' && ['system', 'user', 'assistant'].includes(m.role) && typeof m.content === 'string' && m.content.length <= 100_000)) return false;
  if (!Array.isArray(v.schwaerzungen) || v.schwaerzungen.length > 30 || !v.schwaerzungen.every((/** @type {unknown} */ s) => typeof s === 'string' && s.length <= 200)) return false;
  if (!v.anbieter || typeof v.anbieter !== 'object') return false;
  if (typeof v.anbieter.name !== 'string' || v.anbieter.name.length < 1 || v.anbieter.name.length > 160) return false;
  if (!['direkt', 'jeton'].includes(v.anbieter.modus)) return false;
  if (v.anbieter.region !== null && v.anbieter.region !== undefined && (typeof v.anbieter.region !== 'string' || v.anbieter.region.length > 160)) return false;
  if (v.anbieter.modellHinweis !== null && v.anbieter.modellHinweis !== undefined && (typeof v.anbieter.modellHinweis !== 'string' || v.anbieter.modellHinweis.length > 400)) return false;
  if (typeof v.hinweis !== 'string' || v.hinweis.length < 1 || v.hinweis.length > 600) return false;
  if (v.abbruchHinweis !== undefined && (typeof v.abbruchHinweis !== 'string' || v.abbruchHinweis.length > 300)) return false;
  return true;
}

/**
 * @typedef {import('./ki-einwilligung.js').OwnerDecisionStore} RouterOwnerDecisionStore
 * @typedef {(payload: any, context?: any) => Promise<Record<string, any>>} RouterTaskHandler
 */

const NUTZUNG_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const NUTZUNG_PAGE_SIZE = 1000;
const NUTZUNG_MAX_PAGES = 20;
const NUTZUNG_EXTENDED_SELECT = 'id, task, prompt_tokens, completion_tokens, total_tokens, reasoning_tokens, audio_seconds, status, dry_run';
const NUTZUNG_LEGACY_SELECT = 'id, task, prompt_tokens, completion_tokens, total_tokens, status, dry_run';

/**
 * Erkennt Postgres-Fehler `42703` (`undefined_column`) falls `reasoning_tokens` / `audio_seconds` noch nicht migriert sind.
 * @param {unknown} err
 * @returns {boolean}
 */
function isUndefinedNutzungColumnError(err) {
  if (!err || typeof err !== 'object') return false;
  const record = /** @type {{ code?: unknown, message?: unknown, details?: unknown, hint?: unknown }} */ (err);
  if (record.code === '42703') return true;
  const text = [record.message, record.details, record.hint]
    .filter((v) => typeof v === 'string')
    .join(' ')
    .toLowerCase();
  return text.includes('reasoning_tokens') || text.includes('audio_seconds') || text.includes('does not exist');
}

/**
 * Berechnet Start/Ende des UTC-Monats als ISO-Strings `[startIso, endIso)`.
 * @param {string} month
 * @returns {{ startIso: string, endIso: string }}
 */
function utcMonthBounds(month) {
  const [yStr, mStr] = month.split('-');
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  return {
    startIso: new Date(Date.UTC(year, monthIdx, 1, 0, 0, 0, 0)).toISOString(),
    endIso: new Date(Date.UTC(year, monthIdx + 1, 1, 0, 0, 0, 0)).toISOString()
  };
}

/**
 * Aggregiert `ai_audit_log`-Zeilen zu reinen Nutzungszählern (ohne EUR-Preise, ohne PHI).
 * @param {Array<Record<string, unknown>>} rows
 * @param {boolean} extendedColumnsAvailable
 */
export function aggregateNutzungRows(rows, extendedColumnsAvailable) {
  let totalCalls = 0;
  let okCalls = 0;
  let errorCalls = 0;
  let dryRunCalls = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let reasoningTokens = 0;
  let audioSeconds = 0;

  /** @type {Map<string, { task: string, calls: number, totalTokens: number, audioSeconds: number }>} */
  const byTaskMap = new Map();

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const status = String(row.status || 'ok');
    // Pflichtvorschauen lösen keinen externen KI-Aufruf aus und zählen weder als Nutzung noch als Fehler.
    if (status === 'vorschau') continue;
    if (row.dry_run === true) {
      dryRunCalls += 1;
      continue;
    }

    totalCalls += 1;
    if (status === 'error' || status === 'blocked') {
      errorCalls += 1;
    } else if (status === 'ok' || status === 'success') {
      okCalls += 1;
    }

    const pt = Math.max(0, Number(row.prompt_tokens) || 0);
    const ct = Math.max(0, Number(row.completion_tokens) || 0);
    const tt = row.total_tokens != null ? Math.max(0, Number(row.total_tokens) || 0) : (pt + ct);
    const rt = extendedColumnsAvailable ? Math.max(0, Number(row.reasoning_tokens) || 0) : 0;
    const as = extendedColumnsAvailable ? Math.max(0, Number(row.audio_seconds) || 0) : 0;

    promptTokens += pt;
    completionTokens += ct;
    totalTokens += tt;
    reasoningTokens += rt;
    audioSeconds += as;

    const task = typeof row.task === 'string' && row.task ? row.task : 'unknown';
    let bucket = byTaskMap.get(task);
    if (!bucket) {
      bucket = { task, calls: 0, totalTokens: 0, audioSeconds: 0 };
      byTaskMap.set(task, bucket);
    }
    bucket.calls += 1;
    bucket.totalTokens += tt;
    bucket.audioSeconds += as;
  }

  const byTask = [...byTaskMap.values()].sort((a, b) => (b.calls - a.calls) || a.task.localeCompare(b.task));
  const audioMinutes = Math.round((audioSeconds / 60) * 10) / 10;

  return {
    totalCalls,
    okCalls,
    errorCalls,
    dryRunCalls,
    promptTokens,
    completionTokens,
    totalTokens,
    reasoningTokens,
    audioSeconds,
    audioMinutes,
    byTask
  };
}

/**
 * Creates the AI router instance with dependency injection for testing.
 *
 * @param {Object} [options]
 * @param {RouterOwnerDecisionStore} [options.store] owner decision store
 * @param {Record<string, unknown>} [options.jetonClient] Jeton-Client für POST /_verbindungstest (Tests; sonst Mandanten-Client)
 * @param {() => Record<string, any>} [options.configProvider] returns AiConfig object
 * @param {Record<string, RouterTaskHandler>} [options.tasks] task handlers map
 * @param {() => Record<string, unknown>} [options.summaryProvider] returns summary metadata
 * @param {import('express').RequestHandler} [options.authMiddleware] auth middleware
 * @param {import('@supabase/supabase-js').SupabaseClient | null} [options.supabase] supabase client
 * @param {(tenantId: string) => void} [options.invalidateJeton] jeton invalidator
 * @param {import('express').RequestHandler | null} [options.rateLimiter] optional rate limiter (transkribieren)
 * @param {import('express').RequestHandler | null} [options.taskLimiter] optional rate limiter (POST /:task)
 * @param {ReturnType<typeof import('./ki-aufgaben-sperre.js').createAufgabenSperreStore>} [options.aufgabenStore] KI-Aufgaben-Sperre (Phase 7b)
 * @param {import('express').RequestHandler | null} [options.einstellungLimiter] Limit für PATCH /_config und /_aufgaben
 * @param {typeof fetch} [options.lokalFetch] Transport zum lokalen Diktat-Dienst der Box (Tests)
 * @param {(opts: Record<string, unknown>) => Promise<unknown>} [options.pingTransport] Transport für POST /_verbindungstest (Tests)
 * @returns {ReturnType<typeof express.Router>}
 */
export function createAiRouter({
  store = getOwnerDecisionStore(),
  configProvider = () => createAiConfig(),
  tasks = TASKS,
  summaryProvider = healthSummary,
  authMiddleware = /** @type {import('express').RequestHandler} */ (/** @type {unknown} */ (requireAuth)),
  supabase = null,
  invalidateJeton = invalidateTenantJeton,
  rateLimiter = null,
  taskLimiter = null,
  aufgabenStore = getAufgabenSperreStore(),
  einstellungLimiter = null,
  lokalFetch = undefined,
  jetonClient = undefined,
  pingTransport = azureChat
} = {}) {
  const router = express.Router();
  /**
   * Berechnet effektive KI-Verfügbarkeit inkl. Praxissperren (fail-closed) für /_healthstate und /_config.
   * @param {string} tenantId
   */
  async function berechneStatus(tenantId) {
    const decision = await store.read(tenantId);
    const cfg = typeof configProvider === 'function' ? configProvider() : createAiConfig();
    const sperre = await aufgabenStore.read(tenantId);

    const operatorReady = cfg.activationReady === true;
    const mailReady = cfg.mailReady === true;
    const ownerActive = decision.enabled === true;
    const effectiveActive = cfg.valid === true && ['direkt', 'jeton'].includes(cfg.mode) && operatorReady && ownerActive;
    const transcribeConfigured = cfg.mode === 'direkt' ? Boolean(cfg.transcribeDeployment) : true;
    const mailErlaubt = aufgabeErlaubt('b2c-draft', sperre);
    const mailAssistErlaubt = aufgabeErlaubt('mail-assist', sperre);
    const diktatErlaubt = aufgabeErlaubt('transkribieren', sperre);
    // Lokales Diktat (Box): unabhängig von Cloud-KI und deren Einwilligung; nur die Sperre der Praxis gilt.
    const lokal = lokalesDiktatAktiv();
    const diktatLokal = lokal && diktatErlaubt;
    const diktatVerfuegbar = lokal ? diktatLokal : (effectiveActive && mailReady && transcribeConfigured && diktatErlaubt);

    const capabilities = {
      freeText: effectiveActive && cfg.allowFreeText === true,
      mailDraft: effectiveActive && mailReady && cfg.allowFreeText === true && mailErlaubt,
      mailAssist: effectiveActive && mailReady && cfg.allowFreeText === true && mailAssistErlaubt,
      appointmentDraft: effectiveActive && mailReady && mailErlaubt,
      // Nur für freigegebene Testmandanten überhaupt sichtbar (ki-notiz-freigabe.js)
      ...(notizKorrekturFreigegeben(tenantId) ? { notizKorrektur: effectiveActive && cfg.allowFreeText === true && aufgabeErlaubt(NOTIZ_TASK, sperre), notizGliedern: effectiveActive && cfg.allowFreeText === true && aufgabeErlaubt(NOTIZ_TASK, sperre) } : {})
    };

    const neuzustimmungErforderlich = !ownerActive && (decision.reason === 'INVALID_VERSION' || decision.reason === 'INVALID_INFO_VERSION');
    let mailDisabledReason = null;
    if (!capabilities.mailAssist) {
      if (cfg.valid !== true || !['direkt', 'jeton'].includes(cfg.mode)) {
        mailDisabledReason = 'KI-Unterstützung ist im System deaktiviert.';
      } else if (!operatorReady) {
        mailDisabledReason = 'KI-Unterstützung ist betreiber­seitig noch nicht freigegeben.';
      } else if (neuzustimmungErforderlich) {
        mailDisabledReason = 'KI-Hinweise wurden aktualisiert — Praxisleitung muss einmal neu zustimmen.';
      } else if (!ownerActive) {
        mailDisabledReason = 'KI-Unterstützung ist in den Praxiseinstellungen noch nicht freigeschaltet.';
      } else if (!mailReady || cfg.allowFreeText !== true) {
        mailDisabledReason = 'E-Mail-KI ist aktuell noch nicht freigeschaltet.';
      } else if (!mailAssistErlaubt) {
        mailDisabledReason = 'E-Mail-KI wurde in den Praxiseinstellungen ausgeschaltet.';
      }
    }

    return {
      decision,
      cfg,
      sperre,
      operatorReady,
      mailReady,
      ownerActive,
      neuzustimmungErforderlich,
      effectiveActive,
      diktatVerfuegbar,
      diktatLokal,
      lokal,
      capabilities,
      mailDisabledReason
    };
  }
  // Gemeinsames Limit für die Einstellungs-Routen PATCH /_config und /_aufgaben (guvenlik 23.11.2026: /_config hatte keins)
  const einstLimiter = einstellungLimiter || rateLimit({
    windowMs: 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false,
    message: { success: false, code: 'AI_RATE_LIMIT_EXCEEDED', error: 'Zu viele Änderungen. Bitte warten Sie eine Minute.' }
  });
  // Azure bekommt nur die Formate, die es kennt; WAV nimmt ausschließlich das lokale Diktat an (und nur WAV).
  const cloudAudioParser = express.raw({
    type: ['audio/webm', 'audio/ogg', 'audio/mp4'],
    limit: '10mb'
  });
  const lokalAudioParser = express.raw({ type: ['audio/wav'], limit: '6mb' });

  // GET /_health: try-safe, requires auth, returns task list and whitelisted config summary
  router.get('/_health', authMiddleware, (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
    try {
      const summary = typeof summaryProvider === 'function'
        ? summaryProvider()
        : { available: false, mode: 'aus' };
      res.json({ ok: true, tasks: Object.keys(tasks), azure: summary });
    } catch {
      res.json({
        ok: true,
        tasks: Object.keys(tasks),
        azure: { available: false, mode: 'aus', code: 'HEALTH_SUMMARY_ERROR' }
      });
    }
  });

  // GET /_healthstate: employee-safe read (berücksichtigt Praxissperren fail-closed)
  router.get('/_healthstate', authMiddleware, async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
    try {
      const { cfg, effectiveActive, diktatVerfuegbar, diktatLokal, capabilities, mailDisabledReason, neuzustimmungErforderlich } = await berechneStatus(/** @type {string} */ (req.auth?.tenantId));

      res.json({
        ok: true,
        active: effectiveActive,
        mode: ['aus', 'direkt', 'jeton'].includes(cfg.mode) ? cfg.mode : 'aus',
        diktat_verfuegbar: diktatVerfuegbar,
        diktat_lokal: diktatLokal,
        diktat_lokal_grund: lokalesDiktatGrund(),
        neuzustimmungErforderlich,
        mailDisabledReason,
        capabilities
      });
    } catch {
      res.json({ ok: false, active: false, mode: 'aus' });
    }
  });

  // GET /_config: private owner-only, returns effective state without calling external provider or dictionary
  router.get('/_config', authMiddleware, async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
    if (req.auth?.role !== 'owner' || req.auth?.userId !== req.auth?.tenantId) {
      return res.status(403).json({
        success: false,
        error: 'Nur der Praxisinhaber darf die KI-Konfiguration einsehen'
      });
    }

    try {
      const {
        decision,
        cfg,
        sperre,
        operatorReady,
        mailReady,
        ownerActive,
        neuzustimmungErforderlich,
        effectiveActive,
        diktatVerfuegbar,
        diktatLokal,
        lokal,
        capabilities,
        mailDisabledReason
      } = await berechneStatus(/** @type {string} */ (req.auth.tenantId));

      let disabledReason = null;
      if (cfg.valid !== true || !['direkt', 'jeton'].includes(cfg.mode)) {
        disabledReason = 'KI-Dienst ist im System deaktiviert oder ungültig konfiguriert';
      } else if (!operatorReady) {
        disabledReason = 'Betreiberfreigabe fehlt';
      } else if (neuzustimmungErforderlich) {
        disabledReason = 'Die KI-Hinweise wurden aktualisiert — bitte einmal neu zustimmen';
      } else if (!ownerActive) {
        disabledReason = 'Freischaltung durch den Praxisinhaber fehlt';
      }

      res.json({
        success: true,
        mode: ['aus', 'direkt', 'jeton'].includes(cfg.mode) ? cfg.mode : 'aus',
        operatorReady,
        ownerActive,
        neuzustimmungErforderlich,
        mailReady,
        active: effectiveActive,
        diktat_verfuegbar: diktatVerfuegbar,
        diktat_lokal: diktatLokal,
        // Einbau vorhanden (auch wenn die Praxis das Diktat gesperrt hat) — steuert die Texte in den Einstellungen
        diktat_lokal_eingebaut: lokal,
        capabilities,
        disabledReason,
        mailDisabledReason,
        // Phase 7b KI-Stufe 1: nur lesende Anzeige von Anbieter + Region (kein Host, kein Schlüssel; guvenlik/legal-de 23.11.2026)
        anbieter: anbieterAnzeige(cfg),
        // Aufgaben einzeln an/aus (ki-aufgaben-sperre.js): Sperre frisch gelesen, kaputt = alles gesperrt
        aufgaben: aufgabenListe(sperre, { notiz: notizKorrekturFreigegeben(req.auth.tenantId) }).map((a) => (lokal && a.id === 'diktat' ? { ...a, label: LOKALES_DIKTAT_LABEL } : a)),
        optIn: {
          enabled: Boolean(decision.enabled),
          informationVersion: decision.informationVersion || null,
          decidedAt: decision.decidedAt || null,
          version: decision.version || CURRENT_EINWILLIGUNG_VERSION
        }
      });
    } catch {
      res.status(500).json({
        success: false,
        error: 'Konfiguration konnte nicht geladen werden'
      });
    }
  });

  // PATCH /_config: private owner-only, exact local opt-in fields only
  router.patch('/_config', authMiddleware, einstLimiter, async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
    if (req.auth?.role !== 'owner' || req.auth?.userId !== req.auth?.tenantId) {
      return res.status(403).json({
        success: false,
        error: 'Nur der Praxisinhaber darf die KI-Freischaltung ändern'
      });
    }

    const body = req.body || {};
    const allowedKeys = new Set(['enabled', 'informationVersion']);
    for (const key of Object.keys(body)) {
      if (!allowedKeys.has(key)) {
        return res.status(400).json({
          success: false,
          error: 'Unzulässiges Feld in der Konfigurationsanfrage'
        });
      }
    }

    if (typeof body.enabled !== 'boolean') {
      return res.status(400).json({
        success: false,
        error: 'enabled muss ein boolescher Wert sein (true oder false)'
      });
    }

    try {
      const result = await store.set(/** @type {Parameters<RouterOwnerDecisionStore['set']>[0]} */ (/** @type {unknown} */ (req.auth)), {
        enabled: body.enabled,
        informationVersion: body.informationVersion
      });

      // Revocation invalidates in-memory token if transport/jeton client supports it
      if (body.enabled === false && req.auth?.tenantId) {
        try {
          invalidateJeton(req.auth.tenantId);
        } catch {}
      }

      res.json({
        success: true,
        optIn: {
          enabled: result.enabled,
          informationVersion: result.informationVersion,
          decidedAt: result.decidedAt,
          version: result.version
        }
      });
    } catch (err) {
      const safe = safeAiError(err);
      res.status(safe.status || 500).json({ success: false, error: safe.message });
    }
  });

  // PATCH /_aufgaben: Inhaber schaltet KI-Aufgaben ein/aus — Body exakt { gesperrt: string[] } (feste Gruppen).
  // Kein logCall (verfälscht Nutzungszahlen, guvenlik); Datei hält actorId + geaendertAm.
  router.patch('/_aufgaben', authMiddleware, einstLimiter, async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
    if (req.auth?.role !== 'owner' || req.auth?.userId !== req.auth?.tenantId) {
      return res.status(403).json({ success: false, error: 'Nur der Praxisinhaber darf KI-Aufgaben ein- oder ausschalten' });
    }
    const body = req.body || {};
    if (Object.keys(body).some((k) => k !== 'gesperrt') || !Array.isArray(body.gesperrt)) {
      return res.status(400).json({ success: false, error: 'Erwartet wird genau { gesperrt: [...] }' });
    }
    try {
      const ergebnis = await aufgabenStore.set(/** @type {any} */ (req.auth), { gesperrt: body.gesperrt });
      return res.json({ success: true, gesperrt: ergebnis.gesperrt, geaendertAm: ergebnis.geaendertAm, aufgaben: aufgabenListe({ alleGesperrt: false, gesperrt: ergebnis.gesperrt }, { notiz: notizKorrekturFreigegeben(req.auth?.tenantId) }) });
    } catch (err) {
      const e = /** @type {any} */ (err);
      if (e?.status === 400 || e?.status === 403) return res.status(e.status).json({ success: false, error: e.message });
      console.error('[ki-aufgaben] Speichern fehlgeschlagen', e?.code || 'unbekannt');
      return res.status(500).json({ success: false, error: 'KI-Aufgaben konnten nicht gespeichert werden' });
    }
  });

  // POST /_verbindungstest (Konsey 24.11.2026, Option D; seit 22.12.2026 auch Praxura-Zugang `jeton`): prüft den Zugang mit einer
  // festen synthetischen Mini-Nachricht — nie Praxisdaten, nie Antworttext/Fehlertext des Anbieters zurück (kein
  // SSRF-Orakel), eigenes enges Limit, kein logCall (keine Nutzung). Neuer Außenruf-Auslöser: onprem/REGISTER.md.
  const testLimiter = rateLimit({ windowMs: 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false,
    message: { success: false, code: 'AI_RATE_LIMIT_EXCEEDED', error: 'Zu viele Verbindungstests. Bitte warten Sie eine Minute.' } });
  router.post('/_verbindungstest', authMiddleware, testLimiter, async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
    if (req.auth?.role !== 'owner' || req.auth?.userId !== req.auth?.tenantId) {
      return res.status(403).json({ success: false, error: 'Nur der Praxisinhaber darf die Verbindung testen' });
    }
    let cfg;
    try { cfg = configProvider(); } catch { return res.json({ success: true, ok: false, code: 'AI_CONFIG_FEHLER' }); }
    if (!cfg || !['direkt', 'jeton'].includes(cfg.mode)) return res.json({ success: true, ok: false, code: 'AI_MODE_AUS' });
    if (cfg.valid !== true) return res.json({ success: true, ok: false, code: typeof cfg.code === 'string' && /^[A-Z][A-Z0-9_]{2,60}$/.test(cfg.code) ? cfg.code : 'AI_CONFIG_UNGUELTIG' });
    try {
      // Praxura-Zugang: Jeton frisch holen, sonst verdeckt das RAM-Jeton eine Sperre in Merkez. Zählt im Kontingent
      // nur, wenn Merkez gerade ein neues Entra-Token ausgibt (merkez/server.js Schritt 6). activationReady prüft getToken
      // selbst. Bei vorübergehendem Merkez-Fehler liefert getToken das noch gültige Jeton: „ok“ belegt den KI-Weg, nicht Merkez.
      let zugang;
      if (cfg.mode === 'jeton') {
        zugang = jetonClient || getTenantJetonClient(/** @type {string} */ (req.auth.tenantId), supabase || getAiSupabaseClient(), configProvider);
        await /** @type {any} */ (zugang).getToken({ forceRefresh: true });
      }
      await pingTransport({ messages: [{ role: 'system', content: 'Antworte nur mit OK.' }, { role: 'user', content: 'OK?' }], maxTokens: 5, temperature: 0, config: cfg, timeoutMs: 15000, ...(zugang ? { jetonClient: zugang } : {}) });
      return res.json({ success: true, ok: true });
    } catch (err) {
      const code = /** @type {any} */ (err)?.code;
      return res.json({ success: true, ok: false, code: typeof code === 'string' && /^[A-Z][A-Z0-9_]{2,60}$/.test(code) ? code : 'AI_VERBINDUNG_FEHLGESCHLAGEN' });
    }
  });

  // GET /_nutzung: Praxisinhaber-Monatsübersicht aus ai_audit_log (nur Zähler, keine EUR-Preise, kein PHI).
  router.get('/_nutzung', authMiddleware, einstLimiter, /** @type {import('express').RequestHandler} */ (/** @type {unknown} */ (requireOwner)), async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
    const rawMonth = req.query?.month;
    /** @type {string} */
    let month;
    if (rawMonth === undefined) {
      const now = new Date();
      month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    } else if (typeof rawMonth === 'string' && NUTZUNG_MONTH_RE.test(rawMonth)) {
      month = rawMonth;
    } else {
      return res.status(400).json({
        success: false,
        error: 'Ungültiger Monat. Erwartet wird JJJJ-MM.'
      });
    }

    const sb = supabase || getAiSupabaseClient();
    if (!sb || typeof sb.from !== 'function') {
      return res.status(500).json({
        success: false,
        error: 'Nutzungsdaten konnten nicht geladen werden.'
      });
    }

    try {
      const { startIso, endIso } = utcMonthBounds(month);
      const tenantId = /** @type {string} */ (req.auth?.tenantId);

      /** @param {string} cols */
      const fetchMonthPages = async (cols) => {
        /** @type {Array<Record<string, unknown>>} */
        const allRows = [];
        let truncated = false;
        for (let page = 0; page < NUTZUNG_MAX_PAGES; page += 1) {
          const from = page * NUTZUNG_PAGE_SIZE;
          const to = from + NUTZUNG_PAGE_SIZE - 1;
          let query = sb
            .from('ai_audit_log')
            .select(cols)
            .eq('tenant_id', tenantId)
            .gte('created_at', startIso)
            .lt('created_at', endIso)
            .order('id', { ascending: true });
          if (typeof query.range === 'function') {
            query = query.range(from, to);
          }
          const { data, error } = await query;
          if (error) return { data: null, error, truncated: false };
          const batch = Array.isArray(data)
            ? /** @type {Array<Record<string, unknown>>} */ (/** @type {unknown} */ (data))
            : [];
          allRows.push(...batch);
          if (typeof query.range !== 'function' || batch.length < NUTZUNG_PAGE_SIZE) break;
          if (page === NUTZUNG_MAX_PAGES - 1 && batch.length === NUTZUNG_PAGE_SIZE) {
            truncated = true;
          }
        }
        return { data: allRows, error: null, truncated };
      };

      let extendedColumnsAvailable = true;
      let result = await fetchMonthPages(NUTZUNG_EXTENDED_SELECT);
      if (result.error && isUndefinedNutzungColumnError(result.error)) {
        extendedColumnsAvailable = false;
        result = await fetchMonthPages(NUTZUNG_LEGACY_SELECT);
      }
      if (result.error) {
        throw result.error;
      }

      const cfg = typeof configProvider === 'function' ? configProvider() : createAiConfig();
      const aiMode = ['aus', 'direkt', 'jeton'].includes(cfg?.mode) ? cfg.mode : 'aus';
      const summary = aggregateNutzungRows(result.data || [], extendedColumnsAvailable);

      res.set('Cache-Control', 'no-store');
      return res.json({
        success: true,
        month,
        aiMode,
        ...summary,
        truncated: Boolean(result.truncated)
      });
    } catch {
      console.error('[ai/nutzung] NUTZUNG_LOAD_FAILED');
      return res.status(500).json({
        success: false,
        error: 'Nutzungsdaten konnten nicht geladen werden.'
      });
    }
  });

  const defaultLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { success: false, code: 'AI_RATE_LIMIT_EXCEEDED', error: 'Zu viele Anfragen. Bitte warten Sie eine Minute.' }
  });
  const transcribeLimiter = rateLimiter || defaultLimiter;

  /**
   * Lokales Diktat der Box. Eigener Weg ohne Azure: ist der Dienst nicht erreichbar, endet die Anfrage mit 503.
   * @param {import('express').Request} req @param {import('express').Response} res
   */
  async function lokalTranskribieren(req, res) {
    const t0 = Date.now();
    const sekunden = wavSekunden(req.body);
    if (sekunden === null) return res.status(400).json({ success: false, code: 'KI_SCHEMA', error: 'Ungültiges Audioformat' });
    if (sekunden > MAX_SEKUNDEN) return res.status(413).json({ success: false, code: 'AI_PAYLOAD_TOO_LARGE', error: 'Audiodauer überschreitet das Limit von 3 Minuten' });
    const abbruch = new AbortController();
    const roh = /** @type {import('node:http').ServerResponse} */ (/** @type {unknown} */ (res));
    roh.on('close', () => { if (!roh.writableFinished) abbruch.abort(); });
    let status = 'ok';
    /** @type {string | null} */
    let code = null;
    try {
      // Sperre unmittelbar vor der Verarbeitung frisch lesen; unlesbar = gesperrt.
      const sperre = await aufgabenStore.read(/** @type {string} */ (req.auth?.tenantId));
      if (!aufgabeErlaubt('transkribieren', sperre)) throw Object.assign(new Error('gesperrt'), { code: 'AI_TASK_GESPERRT' });
      const { text, korrekturen } = await transkribiereLokal(req.body, { signal: abbruch.signal, ...(lokalFetch ? { fetchImpl: lokalFetch } : {}) });
      res.json({ success: true, text, korrekturen, lokal: true });
    } catch (err) {
      status = 'error';
      const safe = safeAiError(err);
      code = safe.code;
      if (!roh.destroyed) res.status(safe.status || 503).json({ success: false, code: safe.code, error: safe.message });
    } finally {
      logCall({
        tenantId: req.auth?.tenantId, userId: req.auth?.userId, task: 'transkribieren', model: LOKALES_MODELL, deployment: null,
        usage: status === 'ok' ? { audio_seconds: sekunden } : {}, latencyMs: Date.now() - t0, status, error: code, dryRun: false, requestHash: null
      }, supabase);
    }
  }

  // POST /transkribieren: audio speech-to-text with raw body parser
  router.post('/transkribieren', authMiddleware, transcribeLimiter, (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res, /** @type {import('express').NextFunction} */ next) => {
    (lokalesDiktatAktiv() ? lokalAudioParser : cloudAudioParser)(req, res, (/** @type {unknown} */ err) => {
      if (err) {
        const parseErr = /** @type {{ type?: string, status?: number }} */ (err);
        if (parseErr.type === 'entity.too.large' || parseErr.status === 413) {
          return res.status(413).json({ success: false, code: 'AI_PAYLOAD_TOO_LARGE', error: 'Datenmenge zu groß' });
        }
        return res.status(400).json({ success: false, code: 'KI_SCHEMA', error: 'Ungültiges Audioformat' });
      }
      next();
    });
  }, async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
    if (lokalesDiktatAktiv()) return lokalTranskribieren(req, res);
    const t0 = Date.now();
    let status = 'ok';
    let errorMsg = null;
    /** @type {{ model?: string | null, deployment?: string | null, usage?: Record<string, unknown>, dry_run?: boolean, latency_ms?: number }} */
    let meta = {};
    /** @type {number | undefined} */
    let validDuration;

    const context = {
      req,
      auth: req.auth,
      tenantId: req.auth?.tenantId,
      userId: req.auth?.userId,
      role: req.auth?.role,
      dependencies: {
        supabase: supabase || getAiSupabaseClient(),
        configProvider,
        ownerDecisionStore: store,
        aufgabenSperreStore: aufgabenStore
      }
    };

    try {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({
          success: false,
          code: 'KI_SCHEMA',
          error: 'Ungültiges Audioformat. Erlaubt: audio/webm, audio/ogg, audio/mp4'
        });
      }

      if (req.body.length > 10 * 1024 * 1024) {
        return res.status(413).json({
          success: false,
          code: 'AI_PAYLOAD_TOO_LARGE',
          error: 'Audiodatei überschreitet das Limit von 10 MB'
        });
      }

      const rawDuration = req.headers['x-audio-duration'] ?? req.query?.duration;
      const duration = rawDuration !== undefined && rawDuration !== '' ? Number(rawDuration) : NaN;
      if (Number.isFinite(duration) && duration > 180) {
        return res.status(413).json({
          success: false,
          code: 'AI_PAYLOAD_TOO_LARGE',
          error: 'Audiodauer überschreitet das Limit von 3 Minuten'
        });
      }
      if (Number.isFinite(duration) && duration >= 0 && duration <= 180) {
        validDuration = Math.round(duration);
      }

      const handler = Object.hasOwn(tasks, 'transkribieren') ? tasks['transkribieren'] : transkribieren;
      const rawContentType = req.headers['content-type'];
      const result = await handler({
        audioBuffer: req.body,
        mimeType: Array.isArray(rawContentType) ? rawContentType[0] : rawContentType,
        ...(validDuration !== undefined ? { duration: validDuration } : {})
      }, context);

      if (!result || typeof result !== 'object') throw new Error('Invalid task result');
      meta = result._meta || {};
      delete result._meta;

      res.json({ success: true, text: result.text || '' });
    } catch (err) {
      status = 'error';
      const safe = safeAiError(err);
      errorMsg = safe.code;
      res.status(safe.status || 500).json({
        success: false,
        code: safe.code,
        error: safe.message
      });
    } finally {
      const auditUsage = meta.usage ? { ...meta.usage } : {};
      if (status === 'ok' && validDuration !== undefined && auditUsage.audio_seconds === undefined) {
        auditUsage.audio_seconds = validDuration;
      }
      logCall({
        tenantId: req.auth?.tenantId,
        userId: req.auth?.userId,
        task: 'transkribieren',
        model: meta.model,
        deployment: meta.deployment,
        usage: auditUsage,
        latencyMs: meta.latency_ms ?? (Date.now() - t0),
        status,
        error: errorMsg,
        dryRun: !!meta.dry_run,
        requestHash: null
      }, supabase);
    }
  });

  const defaultTaskLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 45,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (/** @type {import('express').Request} */ req) => {
      if (req.auth?.tenantId && req.auth?.userId) return `${req.auth.tenantId}:${req.auth.userId}`;
      return String(req.ip || 'unknown').replace(/^::ffff:/, '');
    },
    message: { success: false, code: 'AI_RATE_LIMIT_EXCEEDED', error: 'Zu viele KI-Anfragen. Bitte warten Sie eine Minute.' }
  });
  const aiTaskLimiter = taskLimiter || defaultTaskLimiter;

  // POST /:task: dispatch to task with server-auth context & shared rate limit
  router.post('/:task', authMiddleware, aiTaskLimiter, async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
    const task = String(req.params.task);
    const handler = Object.hasOwn(tasks, task) ? tasks[task] : null;
    if (!handler) {
      // Fixed German 404 with no reflected parameter
      return res.status(404).json({ success: false, error: 'Unbekannter KI-Task' });
    }

    const t0 = Date.now();
    const requestHash = hashRequest(req.body);
    let status = 'ok';
    let errorMsg = null;
    /** @type {{ model?: string | null, deployment?: string | null, usage?: Record<string, unknown>, dry_run?: boolean, latency_ms?: number }} */
    let meta = {};

    const context = {
      req,
      auth: req.auth,
      tenantId: req.auth?.tenantId,
      userId: req.auth?.userId,
      role: req.auth?.role,
      dependencies: {
        supabase: supabase || getAiSupabaseClient(),
        configProvider,
        ownerDecisionStore: store,
        aufgabenSperreStore: aufgabenStore,
        // Eine Protokollzeile je KI-Aufruf: sonst verdeckt ein gelungener zweiter Versuch den ersten Ablehnungsgrund.
        antwortVerworfen: (/** @type {{ grund?: string, aufruf: typeof meta }} */ { grund, aufruf }) => logCall({
          tenantId: req.auth?.tenantId,
          userId: req.auth?.userId,
          task,
          model: aufruf.model,
          deployment: aufruf.deployment,
          usage: aufruf.usage || {},
          latencyMs: aufruf.latency_ms ?? (Date.now() - t0),
          status: 'error',
          error: grund || 'KI_ANTWORT_UNGUELTIG',
          dryRun: !!aufruf.dry_run,
          requestHash
        }, supabase)
      }
    };

    try {
      const result = await handler(req.body || {}, context);
      if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Invalid task result');
      meta = result._meta || {};
      delete result._meta;

      res.json({ success: true, ...result });
    } catch (err) {
      const errObj = /** @type {{ code?: string, grund?: unknown, aufruf?: typeof meta, challengeId?: unknown, expiresAt?: unknown, candidates?: Array<{ id?: unknown, text?: unknown, type?: unknown }>, vorschau?: any }} */ (
        err && typeof err === 'object' ? err : {}
      );
      if (errObj.code === 'KI_VORSCHAU_ERFORDERLICH' && validVorschau(err)) {
        status = 'vorschau';
        errorMsg = 'KI_VORSCHAU_ERFORDERLICH';
        meta = { dry_run: true };
        const v = errObj.vorschau;
        res.header('Cache-Control', 'no-store');
        return res.status(409).json({
          success: false,
          code: 'KI_VORSCHAU_ERFORDERLICH',
          error: 'Bitte prüfen Sie zuerst die maskierte Vorschau vor der KI-Übertragung',
          vorschau: {
            kennung: v.kennung,
            expiresAt: v.expiresAt,
            nachrichten: v.nachrichten.map((/** @type {{ role: string, content: string }} */ m) => ({
              role: m.role,
              content: m.content
            })),
            schwaerzungen: v.schwaerzungen,
            anbieter: {
              name: v.anbieter.name,
              region: v.anbieter.region || null,
              euRegion: Boolean(v.anbieter.euRegion),
              modus: v.anbieter.modus,
              ...(v.anbieter.eigener ? { eigener: true } : {}),
              ...(v.anbieter.modellHinweis ? { modellHinweis: v.anbieter.modellHinweis } : {})
            },
            hinweis: v.hinweis,
            abbruchHinweis: v.abbruchHinweis || 'Bei Abbruch werden keine Daten an den KI-Dienst übertragen.'
          }
        });
      }
      if (errObj.code === 'KI_RUECKFRAGE' && validChallenge(err)) {
        status = 'rueckfrage';
        errorMsg = 'KI_RUECKFRAGE';
        return res.status(409).json({
          success: false,
          code: 'KI_RUECKFRAGE',
          error: 'Rückfrage zu unmaskiertem Freitext erforderlich',
          challengeId: errObj.challengeId,
          expiresAt: errObj.expiresAt,
          candidates: Array.isArray(errObj.candidates) ? errObj.candidates.slice(0, 5).map(c => ({
            id: String(c.id || ''),
            text: String(c.text || ''),
            type: c.type
          })) : []
        });
      }

      status = 'error';
      const safe = safeAiError(err);
      // Ins Protokoll der genaue Grund, falls bekannt; der Browser bekommt nur den allgemeinen Code.
      const grund = safe.code === 'KI_ANTWORT_UNGUELTIG' && typeof errObj.grund === 'string' ? safeAiError(errObj.grund).code : '';
      errorMsg = grund.startsWith('KI_ANTWORT_') ? grund : safe.code;
      if (errObj.aufruf) meta = errObj.aufruf; // auch eine verworfene Antwort hat Token verbraucht
      res.status(safe.status || 500).json({
        success: false,
        code: safe.code,
        error: safe.message
      });
    } finally {
      logCall({
        tenantId: req.auth?.tenantId,
        userId: req.auth?.userId,
        task,
        model: meta.model,
        deployment: meta.deployment,
        usage: meta.usage || {},
        latencyMs: meta.latency_ms ?? (Date.now() - t0),
        status,
        error: errorMsg,
        dryRun: !!meta.dry_run,
        requestHash
      }, supabase);
    }
  });

  return router;
}

const defaultAiRouter = createAiRouter();
export default defaultAiRouter;
