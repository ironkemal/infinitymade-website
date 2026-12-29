// KI Privacy & Error Sanitization Contract (M4 Logging/Privacy Contract)
//
// Guarantees:
// - Whitelist of known KI error codes with fixed German messages and HTTP statuses.
// - Generic fixed error fallback for any unknown raw provider exception or code.
// - Zero reflection of raw errors, provider messages, stack traces, causes, or prompts.
// - HMAC request hashing with random process-only seed (no raw content hashes).
// - No clinical or patient data in any error response.

import crypto from 'node:crypto';

// Process-only random seed generated once per worker lifecycle.
// Never persisted, never logged, never transmitted.
const PROCESS_SEED = crypto.randomBytes(32);

export const KNOWN_AI_CODES = Object.freeze({
  AI_TRANSKRIPTION_NICHT_EINGERICHTET: {
    status: 503,
    message: 'Transkription ist nicht eingerichtet'
  },
  AI_PAYLOAD_TOO_LARGE: {
    status: 413,
    message: 'Audiodatei überschreitet das Limit von 10 MB'
  },
  AI_OCR_DISABLED: {
    status: 503,
    message: 'OCR über diesen Dienst ist deaktiviert'
  },
  AI_OWNER_OPTIN_REQUIRED: {
    status: 503,
    message: 'Freischaltung durch den Praxisinhaber erforderlich'
  },
  AI_MAIL_DISABLED: {
    status: 503,
    message: 'E-Mail-Assistent ist deaktiviert'
  },
  AI_TASK_GESPERRT: {
    status: 503,
    message: 'Diese KI-Aufgabe hat der Praxisinhaber ausgeschaltet'
  },
  KI_VORSCHAU_ERFORDERLICH: {
    status: 409,
    message: 'Bitte prüfen Sie zuerst die maskierte Vorschau vor der KI-Übertragung'
  },
  KI_VORSCHAU_UNAVAILABLE: {
    status: 503,
    message: 'Vorschau-Prüfung ist derzeit nicht verfügbar'
  },
  KI_REST_BLOCKIERT: {
    status: 403,
    message: 'Text enthält Angaben, die nicht übertragen werden dürfen'
  },
  KI_SCHEMA: {
    status: 400,
    message: 'Nutzlast entspricht nicht dem Schema'
  },
  KI_AUTH_REQUIRED: {
    status: 401,
    message: 'Authentifizierter Benutzer und Mandant erforderlich'
  },
  KI_OWNER_REQUIRED: {
    status: 403,
    message: 'Nur Praxisinhaber dürfen diese Aktion ausführen'
  },
  KI_EINWILLIGUNG_INVALID: {
    status: 403,
    message: 'Einwilligung ist ungültig oder abgelaufen'
  },
  KI_WOERTERBUCH_FEHLER: {
    status: 503,
    message: 'Wörterbuch-Abfrage fehlgeschlagen oder unvollständig'
  },
  KI_FREITEXT_GESPERRT: {
    status: 403,
    message: 'Freitext ist gesperrt'
  },
  KI_RUECKFRAGE: {
    status: 409,
    message: 'Rückfrage erforderlich'
  },
  KI_RUECKFRAGE_INVALID: {
    status: 400,
    message: 'Bestätigungs-Code ist ungültig'
  },
  KI_ANTWORT_UNGUELTIG: {
    status: 502,
    message: 'KI-Antwort ungültig oder unsicher'
  },
  // Gründe einer verworfenen Antwort: nur für ai_audit_log, der Browser bekommt immer KI_ANTWORT_UNGUELTIG.
  KI_ANTWORT_KEIN_JSON: {
    status: 502,
    message: 'KI-Antwort ungültig oder unsicher'
  },
  KI_ANTWORT_SCHEMA: {
    status: 502,
    message: 'KI-Antwort ungültig oder unsicher'
  },
  KI_ANTWORT_PLATZHALTER_ERFUNDEN: {
    status: 502,
    message: 'KI-Antwort ungültig oder unsicher'
  },
  KI_ANTWORT_PLATZHALTER_VERAENDERT: {
    status: 502,
    message: 'KI-Antwort ungültig oder unsicher'
  },
  KI_ANTWORT_KLARTEXT: {
    status: 502,
    message: 'KI-Antwort ungültig oder unsicher'
  },
  KI_ANTWORT_KLARTEXT_EMAIL: {
    status: 502,
    message: 'KI-Antwort ungültig oder unsicher'
  },
  KI_ANTWORT_KLARTEXT_NUMMER: {
    status: 502,
    message: 'KI-Antwort ungültig oder unsicher'
  },
  KI_ANTWORT_KLARTEXT_ADRESSE: {
    status: 502,
    message: 'KI-Antwort ungültig oder unsicher'
  },
  KI_ANTWORT_KLARTEXT_KONTAKT: {
    status: 502,
    message: 'KI-Antwort ungültig oder unsicher'
  },
  KI_ANTWORT_KLARTEXT_NAME: {
    status: 502,
    message: 'KI-Antwort ungültig oder unsicher'
  },
  KI_ANTWORT_KLARTEXT_ANREDE: {
    status: 502,
    message: 'KI-Antwort ungültig oder unsicher'
  },
  KI_ANTWORT_KLARTEXT_AEHNLICH: {
    status: 502,
    message: 'KI-Antwort ungültig oder unsicher'
  },
  AI_MODE_AUS: {
    status: 503,
    message: 'KI-Dienst ist deaktiviert'
  },
  AI_NOT_ACTIVATED: {
    status: 503,
    message: 'KI-Dienst ist nicht betriebsbereit geschaltet'
  },
  AI_CONFIG_INVALID: {
    status: 503,
    message: 'KI-Konfiguration ist ungültig'
  },
  AI_HOST_NOT_ALLOWED: {
    status: 503,
    message: 'KI-Endpunkt unzulässig'
  },
  AI_DEPLOYMENT_INVALID: {
    status: 503,
    message: 'Deploymentname ist ungültig'
  },
  AI_AUTH_INVALID: {
    status: 503,
    message: 'Authentifizierung für KI-Dienst ungültig'
  },
  AI_JETON_UNAVAILABLE: {
    status: 503,
    message: 'KI-Zugang konnte gerade nicht geholt werden. Bitte später erneut versuchen'
  },
  // Absagen von Merkez (ki-jeton.js merkezSperrCode) — neutral, weil auch Mitarbeiter sie sehen
  AI_KI_PAUSIERT: {
    status: 503,
    message: 'Die KI ist bei Praxura derzeit pausiert'
  },
  AI_NICHT_FREIGESCHALTET: {
    status: 503,
    message: 'Die KI ist für diese Praxis noch nicht freigeschaltet'
  },
  AI_PRAXIS_NICHT_AKTIV: {
    status: 503,
    message: 'Die KI ist für diese Praxis nicht aktiv. Bitte an den Praxisinhaber wenden'
  },
  AI_BOX_NICHT_ANERKANNT: {
    status: 503,
    message: 'Praxura erkennt diese Box nicht an. Bitte den Praxura-Support kontaktieren'
  },
  AI_COMMUNICATION_ERROR: {
    status: 503,
    message: 'KI-Dienst Kommunikationsfehler'
  },
  AI_UNAVAILABLE: {
    status: 503,
    message: 'KI-Dienst nicht verfügbar'
  },
  AI_RATE_LIMIT_EXCEEDED: {
    status: 503,
    message: 'KI-Dienst überlastet (Ratenbegrenzung)'
  },
  AI_QUEUE_FULL: {
    status: 503,
    message: 'KI-Dienst überlastet (Warteschlange voll)'
  },
  AI_RESPONSE_MALFORMED: {
    status: 503,
    message: 'KI-Antwort konnte nicht verarbeitet werden'
  },
  AI_ABORTED: {
    status: 499,
    message: 'KI-Anfrage abgebrochen'
  },
  AI_TIMEOUT: {
    status: 503,
    message: 'KI-Anfrage Zeitüberschreitung'
  },
  AI_FORBIDDEN: {
    status: 403,
    message: 'KI-Dienst Zugriff verweigert'
  },
  AI_PAYLOAD_INVALID: {
    status: 400,
    message: 'Ungültige Nutzlast für KI-Anfrage'
  },
  AI_MESSAGES_INVALID: {
    status: 400,
    message: 'Ungültige oder leere Nachrichtenliste'
  },
  AI_MULTIMODAL_BLOCKED: {
    status: 400,
    message: 'Multimodale Inhalte und Bilder sind am KI-Transport nicht zulässig'
  },
  AI_QUOTA_EXCEEDED: {
    status: 429,
    message: 'KI-Nutzungskontingent erschöpft'
  },
  AI_MOCK_FN_REQUIRED: {
    status: 500,
    message: 'Expliziter Mock erfordert eine mockFn-Funktion'
  },
  AI_MODE_NOT_JETON: {
    status: 503,
    message: 'Jeton-Modus ist nicht aktiv'
  },
  AI_TOKEN_RESPONSE_INVALID: {
    status: 503,
    message: 'KI-Jeton-Antwort ungültig'
  },
  AI_API_VERSION_INVALID: {
    status: 503,
    message: 'KI-Jeton-API-Version ungültig'
  },
  // Lokales Sprachdiktat der Box (diktat-lokal.js): bewusst eigene Codes, damit nie von einem Cloud-Dienst die Rede ist.
  DIKTAT_LOKAL_NICHT_BEREIT: {
    status: 503,
    message: 'Das Sprachdiktat auf Ihrem Praxis-Server ist gerade nicht erreichbar'
  },
  DIKTAT_LOKAL_BESETZT: {
    status: 503,
    message: 'Gerade laufen mehrere Diktate. Bitte in einer Minute noch einmal versuchen'
  },
  AI_REGION_INVALID: {
    status: 503,
    message: 'KI-Region unzulässig'
  }
});

export const GENERIC_AI_ERROR = Object.freeze({
  code: 'AI_UNAVAILABLE',
  message: 'KI-Dienst nicht verfügbar',
  status: 503
});

export const KNOWN_AI_TASKS = Object.freeze(new Set([
  'b2c-draft',
  'rezept-validate',
  'rezept-ocr',
  'appointment-confirm-draft',
  'series-scheduler',
  'b2b-draft',
  'rezept-normalize',
  'transkribieren',
  'mail-assist',
  'notiz-korrektur'
]));

/**
 * Maps any error or code to a safe { code, message, status } object.
 * Whitelists known KI codes with fixed German messages.
 * Unknown raw provider exceptions or arbitrary errors always map to generic fixed error.
 *
 * @param {unknown} err - Error object, string code, or unknown failure
 * @returns {{ code: string, message: string, status: number }}
 */
export function safeAiError(err) {
  if (!err) {
    return { ...GENERIC_AI_ERROR };
  }

  /** @type {string | null} */
  let candidateCode = null;
  const errObj = typeof err === 'object' ? /** @type {{ code?: unknown, status?: unknown }} */ (err) : null;
  if (typeof err === 'string') {
    candidateCode = err.trim();
  } else if (errObj && typeof errObj.code === 'string') {
    candidateCode = errObj.code.trim();
  }

  if (candidateCode && Object.prototype.hasOwnProperty.call(KNOWN_AI_CODES, candidateCode)) {
    const entry = KNOWN_AI_CODES[/** @type {keyof typeof KNOWN_AI_CODES} */ (candidateCode)];
    return {
      code: candidateCode,
      message: entry.message,
      status: entry.status
    };
  }

  // Generic safe fallback
  let fallbackStatus = 503;
  if (errObj && (errObj.status === 400 || errObj.status === 401 || errObj.status === 403 || errObj.status === 409 || errObj.status === 502 || errObj.status === 503)) {
      fallbackStatus = errObj.status;
  }

  return {
    code: GENERIC_AI_ERROR.code,
    message: GENERIC_AI_ERROR.message,
    status: fallbackStatus
  };
}

/**
 * Computes a request fingerprint using HMAC with a random process-only seed.
 * Retains existing signature: hashRequest(payload).
 * Never uses raw content hashes.
 *
 * @param {any} payload
 * @returns {string|null} 64-character HMAC hex digest or null on failure
 */
export function hashRequest(payload) {
  if (payload === undefined || payload === null) return null;
  try {
    const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
    if (!serialized) return null;
    return crypto.createHmac('sha256', PROCESS_SEED)
      .update(serialized)
      .digest('hex');
  } catch {
    return null;
  }
}
