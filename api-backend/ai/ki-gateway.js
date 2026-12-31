// Unified AI Gateway Executor (M4.1 / M4.3 / K4 safety).
//
// Pipeline:
// 1. Auth context verification (mandatory tenant & user; client-tenant rejected)
// 2. Outmode / gate checks before dictionary / model / token:
//    - AI_MODE === 'aus' => 503 AI_MODE_AUS
//    - task === 'ocr' / 'rezept-ocr' => 503 AI_OCR_DISABLED
//    - ownerDecision.enabled && cfg.activationReady => 503 if not active
//    - mailReady for mail draft tasks => 503 if not ready
// 3. Schema validation (reject unknown properties with 400 KI_SCHEMA; reject bad types, huge array, deep nesting)
// 4. Tenant dictionary loading (exact minimal columns; RAM context only; fail closed)
// 5. Pseudonymization & B-freetext residual scanning:
//    - Random per-call nonce
//    - Opaque candidate employee tokens
//    - B-freetext gating: without AI_ALLOW_FREETEXT=1 every mode refuses with KI_FREITEXT_GESPERRT
//    - B residual scan (direkt and jeton) triggers 409 KI_RUECKFRAGE challenge unless valid ki_confirmation provided
// 6. Build prompt & mask messages
// 7. Transport execution (calls chat from azureClient)
// 8. Output processing:
//    - JSON parse
//    - validateOutput callback executed on parsed pseudonymized object
//    - Output scan for PII leaks & unknown placeholders => 502 KI_ANTWORT_UNGUELTIG
//    - Unmask values only (never object keys)
//    - Map opaque structural tokens back to known original IDs
// 9. Returns { output, meta }

import crypto from 'node:crypto';
import { chat, transcribe } from './azureClient.js';
import { NOTIZ_TASK, notizKorrekturFreigegeben } from './ki-notiz-freigabe.js';
import { createAiConfig } from './ki-config.js';
import { validateTaskPayload } from './ki-schema.js';
import { createOwnerDecisionStore } from './ki-einwilligung.js';
import { getAufgabenSperreStore, aufgabeErlaubt } from './ki-aufgaben-sperre.js';
import { loadTenantDictionary } from './ki-woerterbuch.js';
import { createConfirmationService } from './ki-rueckfrage.js';
import { createVorschauService, validateSchwaerzungen, baueVorschauAnbieterInfo } from './ki-vorschau.js';
import { createJetonClient } from './ki-jeton.js';
import { makeUsageAggregateSupplier, makeDefaultUsageAggregateSupplier, getAiSupabaseClient } from './audit.js';

/** @type {Map<string, ReturnType<typeof createJetonClient>>} */
const tenantJetonClients = new Map();

/**
 * @param {string} tenantId
 * @param {import('@supabase/supabase-js').SupabaseClient | null} [supabase]
 * @param {() => Record<string, any>} [configProvider]
 * @returns {ReturnType<typeof createJetonClient>}
 */
export function getTenantJetonClient(tenantId, supabase, configProvider) {
  if (!tenantJetonClients.has(tenantId)) {
    const aggregateSupplier = supabase ? makeUsageAggregateSupplier(supabase, tenantId) : makeDefaultUsageAggregateSupplier(tenantId);
    if (tenantJetonClients.size >= 1000) {
      const first = tenantJetonClients.keys().next().value;
      if (first !== undefined) {
        tenantJetonClients.get(first)?.invalidate?.();
        tenantJetonClients.delete(first);
      }
    }
    const client = createJetonClient({
      aggregateSupplier,
      configProvider
    });
    tenantJetonClients.set(tenantId, client);
  }
  return /** @type {ReturnType<typeof createJetonClient>} */ (tenantJetonClients.get(tenantId));
}

/** @param {string} tenantId */
export function invalidateTenantJeton(tenantId) {
  const client = tenantJetonClients.get(tenantId);
  if (client && typeof client.invalidate === 'function') {
    client.invalidate();
  }
  tenantJetonClients.delete(tenantId);
}

import {
  createMaskingContext,
  maskPII,
  maskMessages,
  entitiesFromContacts,
  scanneReste,
  unmaskValues,
  scanOutputPII
} from './pii-mask.js';

const MAIL_TASKS = new Set([
  'mail-assist',
  'b2c-draft',
  'b2b-draft',
  'appointment-confirm-draft',
  'transkribieren'
]);

// B1 Pflichtvorschau: alle Mail-KI-Aufgaben außer dem Sprachdiktat (`transkribieren`),
// das nach Produktentscheidung als ausdrückliche Ausnahme ohne Vorschau erhalten bleibt.
export const VORSCHAU_PFLICHT_TASKS = new Set([
  'mail-assist',
  'b2c-draft',
  'b2b-draft',
  'appointment-confirm-draft',
  'notiz-korrektur'
]);

/**
 * @typedef {{ userId: string, tenantId: string, role: string }} GatewayAuth
 * @typedef {{ model?: string, deployment?: string, usage?: Record<string, unknown>, latency_ms?: number, dry_run?: boolean }} AufrufDaten
 * @typedef {Error & {
 *   status?: number,
 *   code?: string,
 *   grund?: string,
 *   aufruf?: AufrufDaten,
 *   challengeId?: string,
 *   expiresAt?: number,
 *   candidates?: unknown[],
 *   vorschau?: ReturnType<ReturnType<typeof createVorschauService>['erzeugeVorschau']>
 * }} GatewayError
 * @typedef {{
 *   valid?: boolean,
 *   mode?: string,
 *   activationReady?: boolean,
 *   mailReady?: boolean,
 *   allowFreeText?: boolean,
 *   transcribeDeployment?: string | null,
 *   deployment?: string | null,
 *   [key: string]: unknown
 * }} GatewayConfig
 * @typedef {{
 *   content?: string,
 *   text?: string,
 *   model?: string,
 *   deployment?: string,
 *   usage?: Record<string, unknown>,
 *   dry_run?: boolean,
 *   latency_ms?: number
 * }} GatewayTransportResult
 * @typedef {{
 *   configProvider?: () => (GatewayConfig | Promise<GatewayConfig>),
 *   config?: GatewayConfig,
 *   ownerDecision?: { enabled?: boolean, informationVersion?: string | null, version?: string | null, decidedAt?: string | null },
 *   ownerDecisionStore?: import('./ki-einwilligung.js').OwnerDecisionStore,
 *   transcribeTransport?: (opts: Record<string, unknown>) => Promise<GatewayTransportResult>,
 *   transport?: (opts: Record<string, unknown>) => Promise<GatewayTransportResult>,
 *   jetonClient?: ReturnType<typeof createJetonClient>,
 *   supabase?: import('@supabase/supabase-js').SupabaseClient | null,
 *   dictionary?: string[],
 *   loadDictionary?: (auth: GatewayAuth) => Promise<string[]>,
 *   confirmationService?: ReturnType<typeof createConfirmationService>,
 *   vorschauService?: ReturnType<typeof createVorschauService>,
 *   antwortVerworfen?: (info: { grund?: string, aufruf: AufrufDaten }) => Promise<void> | void
 * }} GatewayDependencies
 * @typedef {{
 *   userId?: string | null,
 *   tenantId?: string | null,
 *   role?: string | null
 * }} GatewayAuthInput
 * @typedef {{
 *   req?: { auth?: GatewayAuthInput | null },
 *   auth?: GatewayAuthInput | null,
 *   userId?: string | null,
 *   tenantId?: string | null,
 *   role?: string | null,
 *   dependencies?: GatewayDependencies
 * }} GatewayContext
 * @typedef {{
 *   tenantId?: string,
 *   tenant_id?: string,
 *   audioBuffer?: Buffer | Uint8Array,
 *   mimeType?: string,
 *   duration?: number,
 *   contacts?: Array<{ id?: string, name?: string, contact_name?: string, first_name?: string, last_name?: string, email?: string, phone?: string, company?: string, notes?: string, geburtsdatum?: string, kvnr?: string }>,
 *   patient?: { name?: string, email?: string, phone?: string },
 *   customer?: { id?: string | null, name?: string, email?: string, phone?: string },
 *   slots?: Array<{ date?: string, time?: string, employeeName?: string, employeeId?: string, label?: string }>,
 *   service?: { title?: string, duration?: number },
 *   owner_info?: { business_name?: string, sender_name?: string, city?: string, sector?: string, phone?: string, extra_context?: string, behandler?: string },
 *   employees?: Array<{ id?: string, name?: string, anrede?: string | null }>,
 *   candidates?: Array<{ date: string, time: string, employeeId?: string, employeeName?: string, bucket?: number, shiftedFromDate?: string, dateShiftDays?: number }>,
 *   previousSelected?: Array<{ date: string, time: string, employeeId?: string, employeeName?: string }>,
 *   count?: number,
 *   feedbackApplied?: boolean | string | null,
 *   rezept?: Record<string, unknown>,
 *   heilmittel_positionen?: Array<{ x: string, label: string, kat?: string | null }>,
 *   intent?: string,
 *   image_base64?: string,
 *   userFeedback?: string | null,
 *   preferences?: { sameEmployee?: string | boolean, preferredEmployee?: string | null, timeOfDay?: string, notes?: string | null },
 *   ki_confirmation?: import('./ki-rueckfrage.js').KiConfirmationInput,
 *   ki_vorschau?: import('./ki-vorschau.js').KiVorschauInput,
 *   text?: string,
 *   betreff?: string | null,
 *   anweisung?: string | null,
 *   aktion?: string,
 *   modus?: string,
 *   bezug_id?: string
 * }} GatewayPayload
 */

/** @type {ReturnType<typeof createConfirmationService> | null} */
let _defaultConfirmationService = null;
/** @type {ReturnType<typeof createVorschauService> | null} */
let _defaultVorschauService = null;
/** @type {ReturnType<typeof createOwnerDecisionStore> | null} */
let _defaultOwnerDecisionStore = null;

function getDefaultVorschauService() {
  if (!_defaultVorschauService) {
    _defaultVorschauService = createVorschauService();
  }
  return _defaultVorschauService;
}

async function getConfirmationService() {
  if (_defaultConfirmationService) return _defaultConfirmationService;

  let secret;
  try {
    const { ladeKimlik } = await import('../merkez-istemci/kimlik.js');
    const kimlik = ladeKimlik();
    if (!kimlik || !kimlik.privateKey) {
      throw new Error('Missing kimlik identity');
    }
    const pkcs8 = kimlik.privateKey.export({ type: 'pkcs8', format: 'der' });
    secret = crypto.createHmac('sha256', pkcs8).update('ki-rueckfrage-secret-domain-separation').digest();
  } catch (e) {
    // Missing identity -> safe unavailable. No random fallback!
    throw createGatewayError('Box-Identität fehlt, Rückfrage nicht möglich', 503, 'KI_RUECKFRAGE_UNAVAILABLE');
  }

  const replayDir = process.env.KI_EINWILLIGUNG_DIR || '/var/lib/praxura/ki-freigaben';
  _defaultConfirmationService = createConfirmationService({ secret, directory: replayDir });
  return _defaultConfirmationService;
}

/**
 * Aufgaben-Sperre des Praxisinhabers (ki-aufgaben-sperre.js): nur zusätzliche Sperre, fail closed.
 * Wird an JEDER Stelle geprüft, an der auch die Freischaltung erneut geprüft wird (guvenlik 23.11.2026).
 * @param {string} task @param {{ tenantId: string }} auth @param {any} dependencies
 */
async function pruefeAufgabeFrei(task, auth, dependencies) {
  if (task === NOTIZ_TASK && !notizKorrekturFreigegeben(auth.tenantId, dependencies.env || process.env)) {
    throw createGatewayError('Diese KI-Aufgabe ist für diese Praxis nicht freigeschaltet', 503, 'AI_NICHT_FREIGESCHALTET');
  }
  const sperre = dependencies.aufgabenSperre || await (dependencies.aufgabenSperreStore || getAufgabenSperreStore()).read(auth.tenantId);
  if (!aufgabeErlaubt(task, sperre)) throw createGatewayError('Diese KI-Aufgabe hat der Praxisinhaber ausgeschaltet', 503, 'AI_TASK_GESPERRT');
}

export function getOwnerDecisionStore() {
  if (!_defaultOwnerDecisionStore) {
    _defaultOwnerDecisionStore = createOwnerDecisionStore();
  }
  return _defaultOwnerDecisionStore;
}

/**
 * @param {string} message
 * @param {number} [status=500]
 * @param {string} [code='KI_GATEWAY_ERROR']
 * @param {string} [grund] genauerer fester Code, nur für ai_audit_log
 * @returns {GatewayError}
 */
function createGatewayError(message, status = 500, code = 'KI_GATEWAY_ERROR', grund) {
  /** @type {GatewayError} */
  const err = new Error(message);
  err.status = status;
  err.code = code;
  if (grund) err.grund = grund;
  return err;
}

/**
 * Verbrauch eines KI-Aufrufs fürs Protokoll, bewusst ohne den Text der Antwort.
 * @param {GatewayTransportResult} res @returns {AufrufDaten}
 */
function aufrufDaten(res) {
  return { model: res.model, deployment: res.deployment, usage: res.usage, latency_ms: res.latency_ms, dry_run: !!res.dry_run };
}

/**
 * Warum scanOutputPII eine Antwort ablehnt, als fester Code. Gibt nie Text aus der Antwort zurück.
 * @param {string} antwort @param {{ violations: string[], arten: string[] }} scan
 */
function grundDerAblehnung(antwort, { violations, arten }) {
  if (!violations.some(v => v === 'Unbekannter Platzhalter' || v === 'MALFORMED_PLACEHOLDER')) {
    const art = ['EMAIL', 'NUMMER', 'ADRESSE', 'KONTAKT', 'NAME', 'ANREDE', 'AEHNLICH'].find(x => arten.includes(x));
    return art ? `KI_ANTWORT_KLARTEXT_${art}` : 'KI_ANTWORT_KLARTEXT';
  }
  // Unsere Platzhalter enden auf "_<Nummer>⟧". Etwas wie ⟦Telefonnummer⟧ hat das Modell selbst erfunden.
  return /⟦[^⟧\r\n]*[^\d⟧]⟧/.test(antwort) ? 'KI_ANTWORT_PLATZHALTER_ERFUNDEN' : 'KI_ANTWORT_PLATZHALTER_VERAENDERT';
}

/**
 * Executes an AI task through the hardened M4 gateway.
 *
 * @param {Object} params
 * @param {string} params.task task identifier (e.g. 'b2c-draft', 'series-scheduler')
 * @param {GatewayPayload} params.payload client task payload
 * @param {GatewayContext} params.context request context ({ req: { auth: { userId, tenantId, role } } } or direct auth)
 * @param {(sanitizedPayload: GatewayPayload, meta: { nonce: string }) => Array<{ role: string, content: string }>} [params.buildMessages]
 * @param {(parsedOutput: Record<string, unknown>, meta: { maskMap: Record<string, string>, nonce: string }) => boolean | Promise<boolean>} [params.validateOutput]
 * @param {Record<string, unknown>} [params.chatOptions] additional chat options
 * @param {GatewayDependencies} [params.dependencies] test injection seams
 * @param {(auth: GatewayAuth) => Promise<import('./pii-mask.js').PiiEntity[]>} [params.ladeEntitaeten] zusätzliche Schwärzungen, erst nach allen Sperren geladen; muss für denselben Text dasselbe liefern
 * @param {string[]} [params.vertrauteTexte] vertraute Vorlagen-/Systemtexte für die Namensprüfung
 * @returns {Promise<{ output: Record<string, unknown>, meta: { model?: string, deployment?: string, usage?: Record<string, unknown>, dry_run: boolean, latency_ms?: number } }>}
 */
export async function executeKiTask({
  task,
  payload,
  context,
  buildMessages,
  validateOutput,
  chatOptions = {},
  dependencies = {},
  ladeEntitaeten,
  vertrauteTexte = []
}) {
  // 1. Auth context verification: require authenticated tenant & user
  const rawAuth = context?.req?.auth || context?.auth || (
    context?.userId && context?.tenantId && context?.role
      ? { userId: context.userId, tenantId: context.tenantId, role: context.role }
      : null
  );

  if (!rawAuth || !rawAuth.userId || !rawAuth.tenantId || typeof rawAuth.role !== 'string' || !['owner', 'employee'].includes(rawAuth.role)) {
    throw createGatewayError('Authentifizierter Benutzer und Mandant erforderlich', 401, 'KI_AUTH_REQUIRED');
  }
  /** @type {GatewayAuth} */
  const auth = { userId: rawAuth.userId, tenantId: rawAuth.tenantId, role: rawAuth.role };

  // Reject untrusted clienttenant from payload
  if (payload && (payload.tenantId || payload.tenant_id)) {
    throw createGatewayError('Mandant darf nicht im Payload übergeben werden', 400, 'KI_SCHEMA');
  }

  // 2. Gating checks BEFORE dictionary / model / token
  // Context.config is NOT client approved: ignore any context.config
  const cfg = /** @type {GatewayConfig} */ (await (dependencies.configProvider?.() || dependencies.config || createAiConfig()));

  if (cfg.mode === 'aus' || cfg.valid !== true || typeof cfg.mode !== 'string' || !['direkt', 'jeton'].includes(cfg.mode)) {
    throw createGatewayError('KI-Dienst ist deaktiviert', 503, 'AI_MODE_AUS');
  }

  if (task === 'rezept-ocr' || task === 'ocr') {
    throw createGatewayError('OCR über diesen Dienst ist deaktiviert', 503, 'AI_OCR_DISABLED');
  }

  // Owner Opt-in check
  let ownerDecision = dependencies.ownerDecision;
  if (!ownerDecision) {
    const store = dependencies.ownerDecisionStore || getOwnerDecisionStore();
    ownerDecision = await store.read(auth.tenantId);
  }

  if (!ownerDecision || ownerDecision.enabled !== true) {
    throw createGatewayError('Freischaltung durch den Praxisinhaber erforderlich', 503, 'AI_OWNER_OPTIN_REQUIRED');
  }
  await pruefeAufgabeFrei(task, auth, dependencies);

  // Operator readiness check
  if (cfg.activationReady !== true) {
    throw createGatewayError('KI-Dienst ist nicht betriebsbereit geschaltet', 503, 'AI_NOT_ACTIVATED');
  }

  // Mail feature readiness check
  if (MAIL_TASKS.has(task) && cfg.mailReady !== true) {
    throw createGatewayError('E-Mail-Assistent ist deaktiviert', 503, 'AI_MAIL_DISABLED');
  }

  // 3. Schema validation
  const allowFreeText = cfg.allowFreeText === true;
  validateTaskPayload(task, payload, { mode: /** @type {'direkt' | 'jeton'} */ (cfg.mode), allowFreeText });

  if (task === 'transkribieren') {
    const audioBuffer = payload.audioBuffer;
    if (!audioBuffer || (!Buffer.isBuffer(audioBuffer) && !(audioBuffer instanceof Uint8Array))) {
      throw createGatewayError('Nutzlast entspricht nicht dem Schema', 400, 'KI_SCHEMA');
    }
    if (audioBuffer.length > 10 * 1024 * 1024) {
      throw createGatewayError('Audiodatei überschreitet das Limit von 10 MB', 413, 'AI_PAYLOAD_TOO_LARGE');
    }
    const duration = Number(payload.duration);
    if (Number.isFinite(duration) && duration > 180) {
      throw createGatewayError('Audiodauer überschreitet das Limit von 3 Minuten', 413, 'AI_PAYLOAD_TOO_LARGE');
    }
    const validAudioSeconds = Number.isFinite(duration) && duration >= 0 && duration <= 180
      ? Math.round(duration)
      : undefined;

    if (cfg.mode === 'direkt' && !cfg.transcribeDeployment) {
      throw createGatewayError('Transkription ist nicht eingerichtet', 503, 'AI_TRANSKRIPTION_NICHT_EINGERICHTET');
    }

    let freshDecision = dependencies.ownerDecision;
    if (!freshDecision) {
      const store = dependencies.ownerDecisionStore || getOwnerDecisionStore();
      freshDecision = await store.read(auth.tenantId);
    }
    if (!freshDecision || freshDecision.enabled !== true) {
      throw createGatewayError('Einwilligung widerrufen oder geändert während der Ausführung', 503, 'AI_OWNER_OPTIN_REQUIRED');
    }
    await pruefeAufgabeFrei(task, auth, dependencies);

    const freshCfg = /** @type {GatewayConfig} */ (await (dependencies.configProvider?.() || dependencies.config || createAiConfig()));
    if (freshCfg.mode !== cfg.mode || freshCfg.valid !== true || typeof freshCfg.mode !== 'string' || !['direkt', 'jeton'].includes(freshCfg.mode) || freshCfg.activationReady !== true || freshCfg.mailReady !== true) {
      throw createGatewayError('KI-Dienst wurde während der Ausführung deaktiviert', 503, 'AI_MODE_AUS');
    }

    if (freshCfg.mode === 'direkt' && !freshCfg.transcribeDeployment) {
      throw createGatewayError('Transkription ist nicht eingerichtet', 503, 'AI_TRANSKRIPTION_NICHT_EINGERICHTET');
    }

    const transport = dependencies.transcribeTransport || dependencies.transport || /** @type {(opts: Record<string, unknown>) => Promise<GatewayTransportResult>} */ (/** @type {unknown} */ (transcribe));
    const injectedJetonClient = freshCfg.mode === 'jeton' ? (dependencies.jetonClient || getTenantJetonClient(auth.tenantId, dependencies.supabase, dependencies.configProvider || (() => dependencies.config || createAiConfig()))) : undefined;

    const transportRes = await transport({
      audioBuffer,
      mimeType: payload.mimeType || 'audio/webm',
      ...(validAudioSeconds !== undefined ? { audioSeconds: validAudioSeconds } : {}),
      config: freshCfg,
      jetonClient: injectedJetonClient,
      beforeSend: async () => {
        const currentConfig = /** @type {GatewayConfig | undefined} */ (await (dependencies.configProvider?.() || dependencies.config || createAiConfig()));
        const currentOwner = dependencies.ownerDecision || await (dependencies.ownerDecisionStore || getOwnerDecisionStore()).read(auth.tenantId);
        if (currentOwner?.enabled !== true) throw createGatewayError('Einwilligung widerrufen', 503, 'AI_OWNER_OPTIN_REQUIRED');
        await pruefeAufgabeFrei(task, auth, dependencies);
        if (currentConfig?.valid !== true || currentConfig.mode !== cfg.mode || currentConfig.activationReady !== true || currentConfig.mailReady !== true) throw createGatewayError('KI-Dienst wurde deaktiviert', 503, 'AI_MODE_AUS');
        return true;
      }
    });

    const usage = transportRes.usage ? { ...transportRes.usage } : {};
    if (usage.audio_seconds === undefined && validAudioSeconds !== undefined) {
      usage.audio_seconds = validAudioSeconds;
    }

    return {
      output: { text: transportRes.text || '' },
      meta: {
        model: transportRes.model || 'whisper',
        deployment: transportRes.deployment,
        usage,
        dry_run: !!transportRes.dry_run,
        latency_ms: transportRes.latency_ms
      }
    };
  }

  // 4. Tenant dictionary loading (fail-closed)
  /** @type {string[]} */
  let dictionary = [];
  if (dependencies.dictionary) {
    dictionary = dependencies.dictionary;
  } else if (typeof dependencies.loadDictionary === 'function') {
    dictionary = await dependencies.loadDictionary(auth);
  } else {
    dictionary = await loadTenantDictionary(/** @type {import('@supabase/supabase-js').SupabaseClient} */ (dependencies.supabase || getAiSupabaseClient()), auth);
  }
  if (!Array.isArray(dictionary) || dictionary.some(value => typeof value !== 'string')) throw createGatewayError('Wörterbuch ungültig', 503, 'KI_WOERTERBUCH_FEHLER');

  // 5. Structured entities extraction & local transforms
  const normalizedDictionary = [...new Set(dictionary)].sort();
  /** @type {import('./pii-mask.js').PiiEntity[]} */
  const explicitEntities = ladeEntitaeten ? await ladeEntitaeten(auth) : [];

  // Extract from contacts
  if (Array.isArray(payload.contacts)) {
    explicitEntities.push(...entitiesFromContacts(payload.contacts));
  }
  // Extract from patient
  if (payload.patient) {
    explicitEntities.push(...entitiesFromContacts([payload.patient]));
  }
  // Extract from customer
  if (payload.customer?.name) {
    explicitEntities.push({ value: payload.customer.name, type: 'NAME' });
  }
  // Extract from owner_info
  if (payload.owner_info) {
    if (payload.owner_info.business_name) {
      explicitEntities.push({ value: payload.owner_info.business_name, type: 'PRAXIS' });
    }
    if (payload.owner_info.sender_name) {
      explicitEntities.push({ value: payload.owner_info.sender_name, type: 'NAME' });
    }
    if (payload.owner_info.behandler) {
      explicitEntities.push({ value: payload.owner_info.behandler, type: 'NAME' });
    }
    if (payload.owner_info.phone) {
      explicitEntities.push({ value: payload.owner_info.phone, type: 'PHONE' });
    }
  }

  const sanitizedPayload = { ...payload };

  // Vor der Maskierung kürzen, damit kein Platzhalter ⟦...⟧ später mitten durchgeschnitten wird (guvenlik K-MAIL-KI-B).
  if (Array.isArray(sanitizedPayload.contacts)) {
    sanitizedPayload.contacts = sanitizedPayload.contacts.map((c) => {
      if (c && typeof c === 'object' && typeof c.notes === 'string' && c.notes.length > 120) {
        return { ...c, notes: c.notes.slice(0, 120) };
      }
      return c;
    });
  }

  if (task === 'series-scheduler') {
    if (Array.isArray(payload.employees)) {
      payload.employees.forEach((emp) => {
        if (emp.name) explicitEntities.push({ value: emp.name, type: 'NAME' });
        if (emp.id) {
          explicitEntities.push({ value: emp.id, type: 'EMP' });
        }
      });
    }

    // Safely omit arbitrary feedbackApplied from prompt
    if (sanitizedPayload.feedbackApplied) {
      delete sanitizedPayload.feedbackApplied;
    }
  }

  // Local-only drop of known PHI keys for rezept-normalize
  if (task === 'rezept-normalize' && sanitizedPayload.rezept) {
    sanitizedPayload.rezept = { ...sanitizedPayload.rezept };
    delete sanitizedPayload.rezept.patient;
    delete sanitizedPayload.rezept.arzt;
  }

  // Validate buildMessages / validateOutput before preview or masking
  if (typeof buildMessages !== 'function') {
    throw createGatewayError('buildMessages-Funktion erforderlich', 500);
  }
  const buildMessagesFn = buildMessages;
  if (typeof validateOutput !== 'function') {
    throw createGatewayError('validateOutput-Funktion erforderlich für striktes Schema', 500);
  }

  /** @type {string[]} */
  const vertrauteListe = (Array.isArray(vertrauteTexte) ? vertrauteTexte : []).slice(0, 20).filter(t => typeof t === 'string' && t.length >= 3 && t.length <= 600);

  /**
   * Field-aware transform runs before task-specific prompt construction.
   * @param {unknown} obj
   * @param {import('./pii-mask.js').MaskingContext} ctx
   * @param {string} [keyPath='']
   * @returns {unknown}
   */
  function maskPayloadValues(obj, ctx, keyPath = '') {
    if (obj === null || typeof obj !== 'object') {
      if (typeof obj === 'string') {
        const currentKey = keyPath.split('.').pop() || '';
        const typedKeys = ['recurrence', 'sameEmployee', 'timeOfDay', 'genderFilterApplied', 'sector', 'frequenz', 'diagnosegruppe', 'heilmittel', 'ergaenzendes_heilmittel', 'therapiebereich', 'x', 'label', 'anrede', 'aktion'];
        if (typedKeys.includes(currentKey)) return obj;
        if (task === 'series-scheduler' && (['date', 'time', 'shiftedFromDate'].includes(currentKey) || keyPath.startsWith('targetDates[') || keyPath.startsWith('emptyDates['))) return obj;
        if (currentKey === 'preferredEmployee' || currentKey === 'employeeId' || (currentKey === 'id' && keyPath.includes('employees'))) return ctx.allocate('EMP', obj);
        const freeTextKeys = ['intent', 'notes', 'extra_context', 'userFeedback', 'heilmittel_feld_text', 'text', 'betreff', 'anweisung'];
        if (!freeTextKeys.includes(currentKey)) return ctx.allocate(currentKey === 'id' ? 'ID' : ['name', 'contact_name', 'first_name', 'last_name', 'employeeName', 'sender_name', 'behandler'].includes(currentKey) ? 'NAME' : 'VALUE', obj);

        // For remaining arbitrary text (like notes, feedback, extra_context, intent), use regular maskPII
        return maskPII(obj, { ctx, ignoreProtected: true }).masked;
      }
      return obj;
    }
    if (Array.isArray(obj)) {
      return obj.map((v, i) => maskPayloadValues(v, ctx, `${keyPath}[${i}]`));
    }
    const rec = /** @type {Record<string, unknown>} */ (obj);
    /** @type {Record<string, unknown>} */
    const result = {};
    for (const k of Object.keys(rec)) {
      if (k === 'ki_confirmation' || k === 'ki_vorschau') continue;
      result[k] = maskPayloadValues(rec[k], ctx, keyPath ? `${keyPath}.${k}` : k);
    }
    return result;
  }

  /** @returns {string[]} */
  function collectTextsToScan() {
    /** @type {string[]} */
    const textsToScan = [];
    if (payload.intent) textsToScan.push(payload.intent);
    if (typeof payload.text === 'string' && payload.text) textsToScan.push(payload.text);
    if (typeof payload.betreff === 'string' && payload.betreff) textsToScan.push(payload.betreff);
    if (typeof payload.anweisung === 'string' && payload.anweisung) textsToScan.push(payload.anweisung);
    if (typeof payload.rezept?.heilmittel_feld_text === 'string' && payload.rezept.heilmittel_feld_text) textsToScan.push(payload.rezept.heilmittel_feld_text);
    if (payload.preferences?.notes) textsToScan.push(payload.preferences.notes);
    if (payload.userFeedback) textsToScan.push(payload.userFeedback);
    if (payload.owner_info?.extra_context) textsToScan.push(payload.owner_info.extra_context);
    if (Array.isArray(sanitizedPayload.contacts)) {
      sanitizedPayload.contacts.forEach(c => { if (c && typeof c.notes === 'string' && c.notes) textsToScan.push(c.notes); });
    }
    return textsToScan;
  }

  /**
   * Baut deterministisch maskierte Nachrichten für eine gegebene Nonce.
   * @param {string} useNonce
   * @param {string[]} schwaerzungen
   * @param {boolean} autoMaskReste
   */
  function bereiteMaskierung(useNonce, schwaerzungen, autoMaskReste) {
    /** @type {import('./pii-mask.js').PiiEntity[]} */
    const combinedEntities = [
      ...explicitEntities,
      ...schwaerzungen.map(value => ({ value, type: 'SCHWAERZUNG' }))
    ];
    const ctx = createMaskingContext({
      entities: combinedEntities,
      mandantNamen: normalizedDictionary,
      nonce: useNonce,
      preserveAppointments: true,
      maskDiagnoseUndKasse: VORSCHAU_PFLICHT_TASKS.has(task)
    });
    /** @type {Array<{ type?: string, art?: string, text?: string, ausschnitt?: string }>} */
    const rawCandidates = [];

    try {
      if (allowFreeText) {
        const textsToScan = collectTextsToScan();
        for (const txt of textsToScan) {
          const maskedProbe = maskPII(txt, { ctx });
          if (maskedProbe.befunde && maskedProbe.befunde.length > 0) {
            rawCandidates.push(...maskedProbe.befunde);
          }
        }
      }
      if (rawCandidates.some(candidate => candidate.art === 'QUASI_REIDENTIFIKATION')) {
        throw createGatewayError('Reidentifizierbare Angaben sind gesperrt', 403, 'KI_REST_BLOCKIERT');
      }
      if (autoMaskReste && rawCandidates.length > 0) {
        // Bei Pflichtvorschau gibt es kein "Kein Name": alle erkannten Resttreffer werden exakt als SCHWAERZUNG maskiert.
        const extraRest = [...new Set(
          rawCandidates
            .map(c => String(c.text || c.ausschnitt || '').trim())
            .filter(t => t.length >= 2)
        )].sort((a, b) => (b.length - a.length) || (a < b ? -1 : a > b ? 1 : 0));
        for (const textVal of extraRest) {
          ctx.entities.push({ value: textVal, type: 'SCHWAERZUNG' });
        }
      }

      if (autoMaskReste) {
        // Frischer Kontext mit allen Entities (inkl. Resttreffer), damit die Platzhalter-Indizes
        // zwischen Vorschau (Schritt 1) und Freigabe (Schritt 2) bei gleicher Nonce exakt identisch sind.
        const finalEntities = [...ctx.entities];
        ctx.clear();
        const finalCtx = createMaskingContext({
          entities: finalEntities,
          mandantNamen: normalizedDictionary,
          nonce: useNonce,
          preserveAppointments: true,
          maskDiagnoseUndKasse: VORSCHAU_PFLICHT_TASKS.has(task)
        });
        try {
          const maskedPayload = /** @type {GatewayPayload} */ (maskPayloadValues(sanitizedPayload, finalCtx));
          const rawMessages = buildMessagesFn(maskedPayload, { nonce: useNonce });
          if (!Array.isArray(rawMessages) || rawMessages.length < 1 || rawMessages.length > 20 || rawMessages.some(message => !message || !['system', 'user', 'assistant'].includes(message.role) || typeof message.content !== 'string' || message.content.length > 100_000 || Object.keys(message).some(key => !['role', 'content'].includes(key)))) {
            throw createGatewayError('Ungültiger oder nicht-textueller KI-Auftrag', 400, 'KI_SCHEMA');
          }
          const { messages: maskedMessages } = maskMessages(rawMessages, { ctx: finalCtx });
          return { ctx: finalCtx, maskedMessages, rawCandidates };
        } catch (err) {
          finalCtx.clear();
          throw err;
        }
      }

      return { ctx, maskedMessages: /** @type {Array<{ role: string, content: string }>} */ ([]), rawCandidates };
    } catch (err) {
      ctx.clear();
      throw err;
    }
  }

  /**
   * Vergleicht Einwilligung & Anbieter/Region gegen den Vorschau-Stand (auch bei 401/429-Retry).
   * @param {any} a @param {any} b
   */
  function einwilligungUnveraendert(a, b) {
    return (a?.informationVersion || null) === (b?.informationVersion || null) &&
      (a?.version || null) === (b?.version || null) &&
      (a?.decidedAt || null) === (b?.decidedAt || null);
  }

  /**
   * @param {import('./ki-vorschau.js').VorschauAnbieterInfo} a
   * @param {import('./ki-vorschau.js').VorschauAnbieterInfo} b
   */
  function anbieterUnveraendert(a, b) {
    return a.modus === b.modus &&
      a.name === b.name &&
      (a.region || null) === (b.region || null) &&
      Boolean(a.eigener) === Boolean(b.eigener);
  }

  // 6. Pflichtvorschau (B1) für Mail-KI-Aufgaben ODER bestehende B-Freetext Rückfrage für übrige Aufgaben
  const istVorschauPflicht = VORSCHAU_PFLICHT_TASKS.has(task);
  let nonce = crypto.randomBytes(16).toString('hex');
  /** @type {import('./pii-mask.js').MaskingContext | null} */
  let maskingContext = null;
  /** @type {Array<{ role: string, content: string }>} */
  let maskedMessages = [];
  /** @type {string[]} */
  const acceptedNonNames = [];
  /** @type {{ sig: string, expiresAt: number, anbieter: import('./ki-vorschau.js').VorschauAnbieterInfo } | null} */
  let gepruefteVorschau = null;
  /** @type {ReturnType<typeof createVorschauService> | null} */
  let vorschauService = null;
  /** @type {string[]} */
  let vorschauSchwaerzungen = [];

  /**
   * Prüft die zusammengebauten, maskierten Nachrichten abschließend auf Rest-PII / feldübergreifende Quasi-Reidentifikation.
   * @param {Array<{ role: string, content: string }>} msgs
   */
  function pruefeFinalScan(msgs) {
    let scanText = msgs.map(m => m.content).join('\n');
    // Feste, im Code geschriebene Vorlagentexte (nie Nutzerdaten) lösen sonst Fuzzy-Namenstreffer aus,
    // sobald ein Wörterbuchname einem deutschen Wort ähnelt (z. B. "dieser" ~ "Dieter").
    for (const benign of [...acceptedNonNames, ...vertrauteListe]) scanText = scanText.split(benign).join(' ');
    const finalScan = scanneReste(scanText, normalizedDictionary);
    if (finalScan.length > 0) {
      throw createGatewayError('Unmaskierte sensible Daten vor Transport blockiert', 403, 'KI_REST_BLOCKIERT');
    }
  }

  /**
   * @param {GatewayConfig} [useCfg]
   * @param {any} [useDecision]
   * @returns {never}
   */
  function wirfFrischeVorschau(useCfg = cfg, useDecision = ownerDecision) {
    const svc = /** @type {ReturnType<typeof createVorschauService>} */ (vorschauService);
    const freshNonce = crypto.randomBytes(16).toString('hex');
    const prep = bereiteMaskierung(freshNonce, vorschauSchwaerzungen, true);
    try {
      // Auch vor der Vorschau-Erzeugung (Schritt 1) feldübergreifend scannen: verhindert tote 409-Kennungen bei 403-Resttreffern.
      pruefeFinalScan(prep.maskedMessages);
      const vorschau = svc.erzeugeVorschau({
        task,
        userId: auth.userId,
        tenantId: auth.tenantId,
        nonce: freshNonce,
        payload,
        schwaerzungen: vorschauSchwaerzungen,
        messages: prep.maskedMessages,
        chatOptions,
        cfg: useCfg,
        einwilligung: useDecision
      });
      const err = createGatewayError('Bitte prüfen Sie zuerst die maskierte Vorschau vor der KI-Übertragung', 409, 'KI_VORSCHAU_ERFORDERLICH');
      err.vorschau = vorschau;
      throw err;
    } finally {
      prep.ctx.clear();
    }
  }

  try {
    if (istVorschauPflicht) {
      if (payload.ki_confirmation !== undefined) {
        throw createGatewayError('ki_confirmation ist bei Mail-KI nicht zulässig', 400, 'KI_SCHEMA');
      }
      vorschauSchwaerzungen = validateSchwaerzungen(payload.ki_vorschau?.schwaerzungen);
      vorschauService = dependencies.vorschauService || getDefaultVorschauService();

      const mitgesandteKennung = payload.ki_vorschau?.kennung;
      const parsedKennung = mitgesandteKennung ? vorschauService.parseKennung(mitgesandteKennung) : /** @type {const} */ ({ valid: false });
      if (!parsedKennung.valid) {
        wirfFrischeVorschau();
      }

      // Re-Maskierung mit der Nonce aus der syntaktisch gültigen Kennung (2-Worker- & Restart-fest)
      nonce = parsedKennung.nonce;
      const rePrep = bereiteMaskierung(nonce, vorschauSchwaerzungen, true);
      maskingContext = rePrep.ctx;
      maskedMessages = rePrep.maskedMessages;

      const sigCheck = vorschauService.pruefeSignatur({
        kennung: /** @type {string} */ (mitgesandteKennung),
        task,
        userId: auth.userId,
        tenantId: auth.tenantId,
        payload,
        schwaerzungen: vorschauSchwaerzungen,
        messages: maskedMessages,
        chatOptions,
        cfg,
        einwilligung: ownerDecision
      });

      if (!sigCheck.valid) {
        maskingContext.clear();
        maskingContext = null;
        wirfFrischeVorschau();
      }
      gepruefteVorschau = { sig: sigCheck.sig, expiresAt: sigCheck.expiresAt, anbieter: sigCheck.anbieter };
    } else {
      let confirmationService = dependencies.confirmationService;
      const probe = bereiteMaskierung(nonce, [], false);
      maskingContext = probe.ctx;
      const rawCandidates = probe.rawCandidates;

      const distinctCandidates = [...new Map(rawCandidates.map(c => [(c.text || c.ausschnitt) + ':' + (c.type || c.art), c])).values()];
      const freetextCandidates = distinctCandidates.map((c, i) => ({
        id: `c_${i + 1}`,
        text: c.text || c.ausschnitt || '',
        type: c.type || c.art || 'UNKNOWN'
      }));

      if (freetextCandidates.length > 0) {
        if (!confirmationService) confirmationService = await getConfirmationService();
        if (!payload.ki_confirmation) {
          const challenge = confirmationService.createChallenge({
            task,
            userId: auth.userId,
            tenantId: auth.tenantId,
            payload,
            candidates: freetextCandidates
          });

          const err = createGatewayError('Rückfrage zu unmaskiertem Freitext erforderlich', 409, 'KI_RUECKFRAGE');
          err.challengeId = challenge.challengeId;
          err.expiresAt = challenge.expiresAt;
          err.candidates = challenge.candidates;
          throw err;
        }

        const verification = confirmationService.verifyConfirmation({
          task,
          userId: auth.userId,
          tenantId: auth.tenantId,
          payload,
          kiConfirmation: payload.ki_confirmation,
          currentCandidates: freetextCandidates
        });

        if (!verification.valid || !verification.choices) {
          throw createGatewayError('Ungültige Rückfrage-Bestätigung', 409, verification.code || 'KI_RUECKFRAGE_INVALID');
        }

        for (const choice of verification.choices) {
          const candidate = freetextCandidates.find(c => c.id === choice.id);
          if (choice.action === 'kein_name') {
            if (candidate?.type !== 'FUZZY_NAME_REST') throw createGatewayError('Sensible Daten müssen maskiert werden', 409, 'KI_CHOICES_INVALID');
            acceptedNonNames.push(candidate.text);
          }
          if (choice.action === 'maskieren') {
            const matchingCand = freetextCandidates.find(c => c.id === choice.id);
            if (matchingCand && matchingCand.text) {
              maskingContext.entities.push({ value: matchingCand.text, type: 'NAME' });
            }
          }
        }
      }

      const maskedPayload = /** @type {GatewayPayload} */ (maskPayloadValues(sanitizedPayload, maskingContext));
      const rawMessages = buildMessages(maskedPayload, { nonce });
      if (!Array.isArray(rawMessages) || rawMessages.length < 1 || rawMessages.length > 20 || rawMessages.some(message => !message || !['system', 'user', 'assistant'].includes(message.role) || typeof message.content !== 'string' || message.content.length > 100_000 || Object.keys(message).some(key => !['role', 'content'].includes(key)))) throw createGatewayError('Ungültiger oder nicht-textueller KI-Auftrag', 400, 'KI_SCHEMA');
      ({ messages: maskedMessages } = maskMessages(rawMessages, { ctx: maskingContext }));
    }

    // 8. Transport execution
    // Rerun final output/rest scanner immediately before transport
    pruefeFinalScan(maskedMessages);

    // Re-check owner opt-in and operator config immediately before external transport
    let freshDecision = dependencies.ownerDecision;
    if (!freshDecision) {
      const store = dependencies.ownerDecisionStore || getOwnerDecisionStore();
      freshDecision = await store.read(auth.tenantId);
    }
    if (!freshDecision || freshDecision.enabled !== true) {
      throw createGatewayError('Einwilligung widerrufen oder geändert während der Ausführung', 503, 'AI_OWNER_OPTIN_REQUIRED');
    }
    await pruefeAufgabeFrei(task, auth, dependencies);

    const freshCfg = /** @type {GatewayConfig} */ (await (dependencies.configProvider?.() || dependencies.config || createAiConfig()));
    if (freshCfg.mode !== cfg.mode || freshCfg.valid !== true || typeof freshCfg.mode !== 'string' || !['direkt', 'jeton'].includes(freshCfg.mode) || freshCfg.activationReady !== true || (MAIL_TASKS.has(task) && freshCfg.mailReady !== true) || (allowFreeText && freshCfg.allowFreeText !== true)) {
      throw createGatewayError('KI-Dienst wurde während der Ausführung deaktiviert', 503, 'AI_MODE_AUS');
    }

    if (!dependencies.ownerDecision) {
      const lastOwner = await (dependencies.ownerDecisionStore || getOwnerDecisionStore()).read(auth.tenantId);
      if (lastOwner?.enabled !== true) throw createGatewayError('Einwilligung widerrufen', 503, 'AI_OWNER_OPTIN_REQUIRED');
      freshDecision = lastOwner;
    }
    await pruefeAufgabeFrei(task, auth, dependencies);

    if (istVorschauPflicht && gepruefteVorschau && vorschauService) {
      const freshAnbieter = baueVorschauAnbieterInfo(freshCfg);
      if (!einwilligungUnveraendert(freshDecision, ownerDecision) || !anbieterUnveraendert(freshAnbieter, gepruefteVorschau.anbieter)) {
        maskingContext.clear();
        maskingContext = null;
        wirfFrischeVorschau(freshCfg, freshDecision);
      }
      // Atomare Einmalmarkierung (O_EXCL) erst unmittelbar vor dem Transport, nach allen Prüfungen
      const verbrauch = vorschauService.verbraucheEinmalig({
        sig: gepruefteVorschau.sig,
        expiresAt: gepruefteVorschau.expiresAt
      });
      if (!verbrauch.consumed) {
        maskingContext.clear();
        maskingContext = null;
        wirfFrischeVorschau(freshCfg, freshDecision);
      }
    }

    const transport = dependencies.transport || /** @type {(opts: Record<string, unknown>) => Promise<GatewayTransportResult>} */ (/** @type {unknown} */ (chat));
    const injectedJetonClient = freshCfg.mode === 'jeton' ? (dependencies.jetonClient || getTenantJetonClient(auth.tenantId, dependencies.supabase, dependencies.configProvider || (() => dependencies.config || createAiConfig()))) : undefined;
    const expectedAnbieter = gepruefteVorschau?.anbieter || null;
    const expectedExpiresAt = gepruefteVorschau?.expiresAt || 0;
    const transportOptions = {
      ...chatOptions,
      messages: maskedMessages,
      config: freshCfg,
      jetonClient: injectedJetonClient,
      beforeSend: async () => {
        const currentConfig = /** @type {GatewayConfig | undefined} */ (await (dependencies.configProvider?.() || dependencies.config || createAiConfig()));
        const currentOwner = dependencies.ownerDecision || await (dependencies.ownerDecisionStore || getOwnerDecisionStore()).read(auth.tenantId);
        if (currentOwner?.enabled !== true || (istVorschauPflicht && expectedAnbieter && !einwilligungUnveraendert(currentOwner, ownerDecision))) {
          throw createGatewayError('Einwilligung widerrufen oder geändert', 503, 'AI_OWNER_OPTIN_REQUIRED');
        }
        await pruefeAufgabeFrei(task, auth, dependencies);
        if (currentConfig?.valid !== true || currentConfig.mode !== cfg.mode || currentConfig.activationReady !== true || (MAIL_TASKS.has(task) && currentConfig.mailReady !== true) || (allowFreeText && currentConfig.allowFreeText !== true)) throw createGatewayError('KI-Dienst wurde deaktiviert', 503, 'AI_MODE_AUS');
        if (istVorschauPflicht && expectedAnbieter && !anbieterUnveraendert(baueVorschauAnbieterInfo(currentConfig), expectedAnbieter)) {
          throw createGatewayError('KI-Konfiguration wurde während der Ausführung geändert', 503, 'AI_MODE_AUS');
        }
        if (istVorschauPflicht && expectedExpiresAt > 0 && Date.now() > expectedExpiresAt) {
          throw createGatewayError('Vorschau-Freigabe ist abgelaufen', 503, 'KI_VORSCHAU_UNAVAILABLE');
        }
        return true;
      }
    };

    const ctx = maskingContext;
    /** @param {GatewayTransportResult} transportRes */
    const pruefeAntwort = async (transportRes) => {
      // 9. Output processing & validation
      const rawContent = String(transportRes.content ?? '');
      /** @type {Record<string, unknown>} */
      let parsedOutput;
      try {
        parsedOutput = JSON.parse(rawContent);
      } catch {
        throw createGatewayError('KI-Antwort konnte nicht als JSON verarbeitet werden', 502, 'KI_ANTWORT_UNGUELTIG', 'KI_ANTWORT_KEIN_JSON');
      }

      // validateOutput callback on parsed pseudonymized object
      const validationResult = await validateOutput(parsedOutput, {
        maskMap: Object.freeze(Object.assign(Object.create(null), ctx.map)),
        nonce
      });
      if (validationResult !== true) {
        throw createGatewayError('Validierung der Modellantwort fehlgeschlagen', 502, 'KI_ANTWORT_UNGUELTIG', 'KI_ANTWORT_SCHEMA');
      }

      // Output PII scan before restore
      const outputScan = scanOutputPII(JSON.stringify(parsedOutput), ctx.map, {
        dictionary: normalizedDictionary,
        nameIndex: ctx.getNameIndex ? ctx.getNameIndex() : null
      });
      if (!outputScan.safe) {
        throw createGatewayError('KI-Antwort enthält unzulässige Daten', 502, 'KI_ANTWORT_UNGUELTIG', grundDerAblehnung(rawContent, outputScan));
      }

      // Unmask parsed values only (never object keys)
      /** @param {unknown} value */
      function rejectTokenKeys(value) {
        if (value && typeof value === 'object') {
          const rec = /** @type {Record<string, unknown>} */ (value);
          for (const key of Object.keys(rec)) {
            if (/[⟦⟧]|<<|>>/.test(key)) throw createGatewayError('Antwortschlüssel ungültig', 502, 'KI_ANTWORT_UNGUELTIG', 'KI_ANTWORT_SCHEMA');
            rejectTokenKeys(rec[key]);
          }
        }
      }
      rejectTokenKeys(parsedOutput);
      const restoredOutput = /** @type {Record<string, unknown>} */ (unmaskValues(parsedOutput, ctx.unmaskStreng));

      return {
        output: restoredOutput,
        meta: { ...aufrufDaten(transportRes), dry_run: !!transportRes.dry_run }
      };
    };

    const ersterAufruf = await transport(transportOptions);
    try {
      return await pruefeAntwort(ersterAufruf);
    } catch (err) {
      const ablehnung = /** @type {GatewayError} */ (err);
      if (ablehnung?.code !== 'KI_ANTWORT_UNGUELTIG') throw err;
      ablehnung.aufruf = aufrufDaten(ersterAufruf);
      if (!gepruefteVorschau) throw err;
      // Der bestätigte Text geht unverändert ein zweites Mal hinaus. Nie den Grund oder das Wort mitschicken:
      // Es kann ein Patientenname sein (guvenlik 27.12.2026).
      await dependencies.antwortVerworfen?.({ grund: ablehnung.grund, aufruf: ablehnung.aufruf });
    }
    const zweiterAufruf = await transport(transportOptions);
    try {
      return await pruefeAntwort(zweiterAufruf);
    } catch (err) {
      const ablehnung = /** @type {GatewayError} */ (err);
      if (ablehnung?.code === 'KI_ANTWORT_UNGUELTIG') ablehnung.aufruf = aufrufDaten(zweiterAufruf);
      throw err;
    }
  } finally {
    // Map clear finally on success and errors
    maskingContext?.clear();
  }
}
