// Server-Pflichtvorschau für Mail-KI (Teil B1, O-271, guvenlik K-MAIL-KI-B).
//
// Garantien:
// - Keine Umgehung: jede Mail-KI-Aufgabe (außer der ausdrücklichen Diktat-Ausnahme)
//   erzeugt vor jedem KI-/Jeton-Aufruf eine 409 KI_VORSCHAU_ERFORDERLICH mit den
//   exakten maskierten Nachrichten und einer HMAC-signierten 5-Minuten-Kennung.
// - Subkey-Ableitung mit eigener Domain-Separation aus DATA_ENCRYPTION_KEY (funktioniert
//   identisch in SaaS und Box; fehlender/ungültiger Schlüssel -> fail-closed 503).
// - 2-Worker- und Restart-fest: weder Vorschautext noch Masking-Map werden gespeichert;
//   Einmalverbrauch erfolgt über atomare O_EXCL-Marker (`.vorschau-<sig>.consumed`, 0600,
//   nur `{ expiresAt }`) im gemeinsamen Volume `ki_freigaben`.
// - Bei jeder Abweichung (Eingabe, Schwärzungen, Namensliste, Einwilligung/decidedAt,
//   Modus/Anbieter/Region, Ablauf) liefert der Server einheitlich eine neue Vorschau
//   mit frischer CSPRNG-Nonce (kein Abweichungsgrund-Orakel, kein Marker geschrieben).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { deriveSubkey } from '../lib/phi-encrypt.js';
import { EU_DATA_BOUNDARY_REGIONS, VERIFIED_AZURE_HOSTS } from './ki-config.js';
import { computePayloadFingerprint } from './ki-rueckfrage.js';

export const VORSCHAU_TTL_MS = 300_000; // 5 Minuten
export const MAX_SCHWAERZUNGEN = 30;
export const MIN_SCHWAERZUNG_LEN = 3;
export const MAX_SCHWAERZUNG_LEN = 200;
export const MAX_ACTIVE_VORSCHAU_MARKERS = 1000;

const VORSCHAU_DOMAIN = 'praxura:ki-vorschau:v1';
const KENNUNG_RE = /^([0-9a-f]{64})\.([1-9][0-9]{0,15})\.([0-9a-f]{32})$/;
const NONCE_RE = /^[0-9a-f]{32}$/;
const MARKER_FILE_RE = /^\.vorschau-[0-9a-f]{64}\.consumed$/;
// eslint-disable-next-line no-control-regex
const CTRL_RE = /[\u0000-\u001f\u007f]/;
const DELIMITER_RE = /[⟦⟧]|<<|>>/;

export const VORSCHAU_PFLICHTHINWEIS =
  'Erkannte Angaben wurden durch Platzhalter ersetzt — keine Anonymitätsgarantie. ' +
  'Bitte prüfen Sie den Text und schwärzen oder entfernen Sie weitere persönliche oder gesundheitsbezogene Angaben vor dem Absenden.';

/** Behandlungsnotiz: Diagnosen bleiben absichtlich stehen, nur die Person soll nicht erkennbar sein (legal-de 27.12.2026). */
export const VORSCHAU_NOTIZ_HINWEIS =
  'Dieser Text wird übermittelt. Die automatische Maskierung kann Angaben übersehen. Bitte schwärzen Sie alles, ' +
  'woran die Person erkennbar sein könnte, z. B. Namen, Orte, Beruf oder besondere Umstände.';

export const VORSCHAU_ABBRUCH_HINWEIS =
  'Bei Abbruch werden keine Daten an den KI-Dienst übertragen.';

export const VORSCHAU_JETON_MODELL_HINWEIS =
  'Das genaue Modell wählt die Praxura-Zentrale erst bei der Ausführung im selben EU-Dienst.';

/**
 * @typedef {{
 *   kennung?: string,
 *   schwaerzungen?: string[]
 * }} KiVorschauInput
 *
 * @typedef {{
 *   name: string,
 *   region: string | null,
 *   euRegion: boolean,
 *   modus: 'direkt' | 'jeton',
 *   eigener?: boolean,
 *   modellHinweis?: string
 * }} VorschauAnbieterInfo
 *
 * @typedef {{
 *   informationVersion?: string | null,
 *   version?: string | null,
 *   decidedAt?: string | null
 * }} VorschauEinwilligungMeta
 */

/**
 * Kanonisches JSON mit sortierten Objekt-Schlüsseln.
 * @param {unknown} value
 * @returns {string}
 */
function canonicalJson(value) {
  /** @param {unknown} obj @returns {unknown} */
  function sortKeys(obj) {
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(sortKeys);
    const rec = /** @type {Record<string, unknown>} */ (obj);
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const k of Object.keys(rec).sort()) {
      if (rec[k] !== undefined) out[k] = sortKeys(rec[k]);
    }
    return out;
  }
  return JSON.stringify(sortKeys(value));
}

/**
 * @param {string} message
 * @param {number} status
 * @param {string} code
 */
function vorschauError(message, status, code) {
  return Object.assign(new Error(message), { status, code });
}

/**
 * Prüft und normalisiert Nutzerschwärzungen (0..30 eindeutige, sortierte Strings).
 * @param {unknown} raw
 * @returns {string[]}
 */
export function validateSchwaerzungen(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw vorschauError('Schwärzungen müssen als Liste übergeben werden', 400, 'KI_SCHEMA');
  }
  if (raw.length > MAX_SCHWAERZUNGEN) {
    throw vorschauError(`Höchstens ${MAX_SCHWAERZUNGEN} Schwärzungen zulässig`, 400, 'KI_SCHEMA');
  }
  /** @type {Set<string>} */
  const seen = new Set();
  for (const item of raw) {
    if (typeof item !== 'string') {
      throw vorschauError('Schwärzung muss Text sein', 400, 'KI_SCHEMA');
    }
    const trimmed = item.trim();
    if (trimmed.length < MIN_SCHWAERZUNG_LEN || trimmed.length > MAX_SCHWAERZUNG_LEN) {
      throw vorschauError('Schwärzung hat ungültige Länge', 400, 'KI_SCHEMA');
    }
    if (CTRL_RE.test(trimmed) || DELIMITER_RE.test(trimmed)) {
      throw vorschauError('Schwärzung enthält unzulässige Zeichen', 400, 'KI_SCHEMA');
    }
    seen.add(trimmed);
  }
  // Längste zuerst (bei gleicher Länge Codepoint-stabil, locale-unabhängig) für deterministische Maskierung & Signatur
  return [...seen].sort((a, b) => (b.length - a.length) || (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Leitet die anbieter-/regionsbezogenen Vorschau-Metadaten ohne Host/Deployment ab.
 * @param {Record<string, any>} cfg
 * @returns {VorschauAnbieterInfo}
 */
export function baueVorschauAnbieterInfo(cfg) {
  const modus = cfg?.mode === 'jeton' ? 'jeton' : 'direkt';
  /** @type {Record<string, string>} */
  const NAMEN = { azure: 'Microsoft Azure OpenAI' };
  const region = typeof cfg?.region === 'string' && /^[a-z0-9-]{2,40}$/.test(cfg.region) ? cfg.region : null;
  let eigener = false;
  try {
    eigener = modus === 'direkt' && !!cfg?.endpoint &&
      !VERIFIED_AZURE_HOSTS.includes(new URL(String(cfg.endpoint)).hostname.toLowerCase());
  } catch {
    eigener = false;
  }
  const name = eigener
    ? 'Eigener Azure-Zugang (Admin-Konfiguration)'
    : (NAMEN[String(cfg?.provider || 'azure')] || 'Unbekannter Anbieter');
  return {
    name,
    region,
    euRegion: !!region && EU_DATA_BOUNDARY_REGIONS.includes(region),
    modus,
    ...(eigener ? { eigener: true } : {}),
    ...(modus === 'jeton' ? { modellHinweis: VORSCHAU_JETON_MODELL_HINWEIS } : {})
  };
}

/**
 * Erstellt den serverseitigen Vorschau-Dienst (Signatur, Verifikation, atomarer Einmalverbrauch).
 *
 * @param {{
 *   secret?: Buffer,
 *   secretProvider?: () => Buffer,
 *   directory?: string,
 *   ttlMs?: number,
 *   now?: () => number,
 *   maxActiveMarkers?: number
 * }} [options={}]
 */
export function createVorschauService({
  secret,
  secretProvider,
  directory,
  ttlMs = VORSCHAU_TTL_MS,
  now = Date.now,
  maxActiveMarkers = MAX_ACTIVE_VORSCHAU_MARKERS
} = {}) {
  if (!Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > VORSCHAU_TTL_MS) {
    throw vorschauError('Vorschau-Gültigkeitsdauer ungültig', 500, 'KI_VORSCHAU_UNAVAILABLE');
  }

  function resolveSecret() {
    if (secret) {
      if (!Buffer.isBuffer(secret) || secret.length < 32) {
        throw vorschauError('Vorschau-Schlüssel ungültig', 503, 'KI_VORSCHAU_UNAVAILABLE');
      }
      return secret;
    }
    try {
      const derived = typeof secretProvider === 'function'
        ? secretProvider()
        : deriveSubkey(VORSCHAU_DOMAIN);
      if (!Buffer.isBuffer(derived) || derived.length < 32) {
        throw new Error('Ungültiger abgeleiteter Schlüssel');
      }
      return derived;
    } catch {
      throw vorschauError('Vorschau-Prüfung ist derzeit nicht verfügbar', 503, 'KI_VORSCHAU_UNAVAILABLE');
    }
  }

  function getDir() {
    return directory || process.env.KI_EINWILLIGUNG_DIR || '/var/lib/praxura/ki-freigaben';
  }

  /**
   * @param {{
   *   task: string,
   *   userId: string,
   *   tenantId: string,
   *   expiresAt: number,
   *   nonce: string,
   *   payloadFingerprint: string,
   *   schwaerzungen: string[],
   *   messages: Array<{ role: string, content: string }>,
   *   chatOptions?: Record<string, unknown>,
   *   anbieter: VorschauAnbieterInfo,
   *   einwilligung?: VorschauEinwilligungMeta | null
   * }} params
   */
  function computeSig({
    task,
    userId,
    tenantId,
    expiresAt,
    nonce,
    payloadFingerprint,
    schwaerzungen,
    messages,
    chatOptions = {},
    anbieter,
    einwilligung = null
  }) {
    const subkey = resolveSecret();
    const tuple = canonicalJson([
      'praxura-ki-vorschau-v1',
      task,
      userId,
      tenantId,
      expiresAt,
      nonce,
      payloadFingerprint,
      schwaerzungen,
      messages.map(m => ({ role: m.role, content: m.content })),
      chatOptions,
      anbieter.modus,
      anbieter.name,
      anbieter.region || null,
      Boolean(anbieter.eigener),
      einwilligung?.informationVersion || null,
      einwilligung?.version || null,
      einwilligung?.decidedAt || null
    ]);
    return crypto.createHmac('sha256', subkey).update(tuple).digest('hex');
  }

  /**
   * Parst und prüft Format & Zeitfenster einer Vorschau-Kennung ohne Orakel-Rückmeldung.
   * @param {unknown} kennung
   * @returns {{ valid: true, sig: string, expiresAt: number, nonce: string } | { valid: false }}
   */
  function parseKennung(kennung) {
    if (typeof kennung !== 'string') return { valid: false };
    const m = KENNUNG_RE.exec(kennung);
    if (!m) return { valid: false };
    const sig = m[1];
    const expiresAt = Number(m[2]);
    const nonce = m[3];
    const current = now();
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= current || expiresAt > current + ttlMs) {
      return { valid: false };
    }
    return { valid: true, sig, expiresAt, nonce };
  }

  /**
   * Erzeugt das signierte Vorschau-Objekt für 409 KI_VORSCHAU_ERFORDERLICH.
   * @param {{
   *   task: string,
   *   userId: string,
   *   tenantId: string,
   *   nonce: string,
   *   payload: Record<string, unknown>,
   *   schwaerzungen: string[],
   *   messages: Array<{ role: string, content: string }>,
   *   chatOptions?: Record<string, unknown>,
   *   cfg: Record<string, any>,
   *   einwilligung?: VorschauEinwilligungMeta | null
   * }} params
   */
  function erzeugeVorschau({
    task,
    userId,
    tenantId,
    nonce,
    payload,
    schwaerzungen,
    messages,
    chatOptions = {},
    cfg,
    einwilligung = null
  }) {
    if (!NONCE_RE.test(nonce)) {
      throw vorschauError('Vorschau-Nonce ungültig', 500, 'KI_VORSCHAU_UNAVAILABLE');
    }
    const expiresAt = now() + ttlMs;
    const payloadFingerprint = computePayloadFingerprint(payload, { stripKeys: ['ki_confirmation', 'ki_vorschau'] });
    const anbieter = baueVorschauAnbieterInfo(cfg);
    const sig = computeSig({
      task,
      userId,
      tenantId,
      expiresAt,
      nonce,
      payloadFingerprint,
      schwaerzungen,
      messages,
      chatOptions,
      anbieter,
      einwilligung
    });
    return {
      kennung: `${sig}.${expiresAt}.${nonce}`,
      expiresAt,
      nachrichten: messages.map(m => ({ role: m.role, content: m.content })),
      schwaerzungen,
      anbieter,
      hinweis: task === 'notiz-korrektur' ? VORSCHAU_NOTIZ_HINWEIS : VORSCHAU_PFLICHTHINWEIS,
      abbruchHinweis: VORSCHAU_ABBRUCH_HINWEIS
    };
  }

  /**
   * Prüft die Signatur gegen die serverseitig neu berechnete Maskierung (timingSafeEqual).
   * Schreibt noch KEINEN Marker — der Einmalverbrauch erfolgt erst unmittelbar vor transport().
   *
   * @param {{
   *   kennung: string,
   *   task: string,
   *   userId: string,
   *   tenantId: string,
   *   payload: Record<string, unknown>,
   *   schwaerzungen: string[],
   *   messages: Array<{ role: string, content: string }>,
   *   chatOptions?: Record<string, unknown>,
   *   cfg: Record<string, any>,
   *   einwilligung?: VorschauEinwilligungMeta | null
   * }} params
   * @returns {{ valid: true, sig: string, expiresAt: number, nonce: string, anbieter: VorschauAnbieterInfo } | { valid: false }}
   */
  function pruefeSignatur({
    kennung,
    task,
    userId,
    tenantId,
    payload,
    schwaerzungen,
    messages,
    chatOptions = {},
    cfg,
    einwilligung = null
  }) {
    const parsed = parseKennung(kennung);
    if (!parsed.valid) return { valid: false };
    const payloadFingerprint = computePayloadFingerprint(payload, { stripKeys: ['ki_confirmation', 'ki_vorschau'] });
    const anbieter = baueVorschauAnbieterInfo(cfg);
    const expectedSig = computeSig({
      task,
      userId,
      tenantId,
      expiresAt: parsed.expiresAt,
      nonce: parsed.nonce,
      payloadFingerprint,
      schwaerzungen,
      messages,
      chatOptions,
      anbieter,
      einwilligung
    });
    const a = Buffer.from(parsed.sig, 'hex');
    const b = Buffer.from(expectedSig, 'hex');
    if (a.length !== 32 || b.length !== 32 || !crypto.timingSafeEqual(a, b)) {
      return { valid: false };
    }
    return { valid: true, sig: parsed.sig, expiresAt: parsed.expiresAt, nonce: parsed.nonce, anbieter };
  }

  /**
   * Bereinigt zuerst abgelaufene `.vorschau-`-Marker (Multi-Worker-ENOENT-sicher,
   * fasst keine fremden Dateien an) und prüft danach das Aktiv-Limit.
   */
  function cleanupAndCheckCap() {
    const dir = getDir();
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const dirStat = fs.lstatSync(dir);
    if (!dirStat.isDirectory() || dirStat.isSymbolicLink() || (dirStat.mode & 0o777) !== 0o700) {
      throw vorschauError('Ungültiges Vorschau-Verzeichnis', 503, 'KI_VORSCHAU_UNAVAILABLE');
    }

    const files = fs.readdirSync(dir).filter(f => MARKER_FILE_RE.test(f));
    const currentTime = now();
    let activeMarkers = 0;

    for (const f of files) {
      const fp = path.join(dir, f);
      let markerFd;
      try {
        const stat = fs.lstatSync(fp);
        if (!stat.isFile() || stat.size > 128 || stat.isSymbolicLink() || (stat.mode & 0o777) !== 0o600) {
          activeMarkers++;
          continue;
        }
        markerFd = fs.openSync(fp, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
        const opened = fs.fstatSync(markerFd);
        if (!opened.isFile() || opened.size > 128 || (opened.mode & 0o777) !== 0o600) {
          activeMarkers++;
          continue;
        }
        const content = fs.readFileSync(markerFd, 'utf8');
        const meta = JSON.parse(content);
        if (
          meta &&
          typeof meta === 'object' &&
          !Array.isArray(meta) &&
          Object.keys(meta).length === 1 &&
          Number.isSafeInteger(meta.expiresAt) &&
          meta.expiresAt > 0 &&
          currentTime >= meta.expiresAt
        ) {
          try {
            fs.unlinkSync(fp);
          } catch (unlinkErr) {
            if (!(unlinkErr && typeof unlinkErr === 'object' && 'code' in unlinkErr && unlinkErr.code === 'ENOENT')) {
              activeMarkers++;
            }
          }
        } else {
          activeMarkers++;
        }
      } catch (err) {
        // Multi-Worker-Rennen: paralleler Worker hat abgelaufenen Marker gerade entfernt
        if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
          continue;
        }
        activeMarkers++;
      } finally {
        if (markerFd !== undefined) {
          try { fs.closeSync(markerFd); } catch {}
        }
      }
    }

    if (activeMarkers >= maxActiveMarkers) {
      throw vorschauError('Zu viele aktive Vorschau-Freigaben', 503, 'KI_VORSCHAU_UNAVAILABLE');
    }
  }

  /**
   * Atomare Einmalmarkierung (`O_EXCL | O_NOFOLLOW`, `0600`) in `ki_freigaben`.
   * @param {{ sig: string, expiresAt: number }} params
   * @returns {{ consumed: true } | { consumed: false, replay: true }}
   */
  function verbraucheEinmalig({ sig, expiresAt }) {
    if (!/^[0-9a-f]{64}$/.test(sig) || !Number.isSafeInteger(expiresAt) || expiresAt <= now()) {
      return { consumed: false, replay: true };
    }
    let fd = null;
    try {
      cleanupAndCheckCap();
      const markerPath = path.join(getDir(), `.vorschau-${sig}.consumed`);
      fd = fs.openSync(
        markerPath,
        fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW,
        0o600
      );
      fs.writeSync(fd, JSON.stringify({ expiresAt }));
      return { consumed: true };
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && e.code === 'EEXIST') {
        return { consumed: false, replay: true };
      }
      if (e && typeof e === 'object' && 'code' in e && e.code === 'KI_VORSCHAU_UNAVAILABLE') {
        throw e;
      }
      throw vorschauError('Vorschau-Prüfung fehlgeschlagen', 503, 'KI_VORSCHAU_UNAVAILABLE');
    } finally {
      if (fd !== null) {
        try { fs.closeSync(fd); } catch {}
      }
    }
  }

  return {
    parseKennung,
    erzeugeVorschau,
    pruefeSignatur,
    verbraucheEinmalig,
    validateSchwaerzungen,
    baueVorschauAnbieterInfo
  };
}
