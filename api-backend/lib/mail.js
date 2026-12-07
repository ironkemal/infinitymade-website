// Gemeinsamer Mail-Transport + Absenderadresse. Bis 11.09.2026 gab es sechs
// Kopien von `"<Praxis> via Praxura" <noreply@praxura.de>` in server.js —
// eine feste Adresse, die auf SaaS zufällig funktioniert (unser eigener
// Provider, SPF/DKIM passen) und in der Kundenbox garantiert nicht (fremder
// Mailserver, SPF-Hardfail gemessen — onprem/REGISTER.md O-51).
//
// Diese Datei macht daraus EINEN Ort. server.js und api-backend/setup/router.js
// (Testmail-Endpunkt) rufen dieselben zwei Funktionen — zwei getrennte
// Vorstellungen von "welcher Port/from" waren genau das Risiko, das O-66s
// Entscheidung vermeiden sollte.
//
// SaaS-Verhalten bleibt BYTE-GLEICH: SMTP_FROM/MAIL_FROM_NAME sind dort nie
// gesetzt (die Variable existiert im VPS-.env.calendar nicht), also greifen
// exakt die alten Fallbacks. Nur die Box setzt sie (install.sh, O-66).

import dns from 'node:dns';
import net from 'node:net';
import nodemailer from 'nodemailer';
import { istKutu } from './dagitim.js';
import { encryptPHI, decryptPHI } from './phi-encrypt.js';

// `requireTLS` nur auf Wunsch (Dokumentenversand, legal-de 22.10.2026: ohne TLS kein
// Versand). Ohne Argument bleibt der Transport byte-gleich wie bisher — Buchungsmails
// und Testmail rufen ohne Optionen (onprem O-216).
//
// Mit `host` (Praxis-Postfach aus Einstellungen → E-Mail-Versand, praxis_mailversand)
// werden host/port/secure/user/pass aus dem Argument genommen, sonst aus SMTP_* (wie bisher).
// `tls` (z. B. servername beim festgenagelten Ziel, routes/mailversand.js pruefZiel) und Zeitgrenzen werden durchgereicht.
/**
 * @param {{
 *   requireTLS?: boolean,
 *   host?: string | null,
 *   port?: number | string | null,
 *   secure?: boolean | null,
 *   user?: string | null,
 *   pass?: string | null,
 *   tls?: Record<string, unknown> | null,
 *   connectionTimeout?: number,
 *   greetingTimeout?: number,
 *   socketTimeout?: number,
 * }} [opts]
 */
export function createSMTPTransport({
  requireTLS = false, host, port, secure, user, pass, tls, connectionTimeout, greetingTimeout, socketTimeout,
} = {}) {
  if (host) {
    return nodemailer.createTransport({
      host, port: Number(port) || 587, secure: !!secure,
      auth: { user: user ?? undefined, pass: pass ?? undefined },
      ...(requireTLS ? { requireTLS: true } : {}),
      ...(tls ? { tls } : {}),
      ...(connectionTimeout ? { connectionTimeout } : {}),
      ...(greetingTimeout ? { greetingTimeout } : {}),
      ...(socketTimeout ? { socketTimeout } : {}),
    });
  }
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    ...(requireTLS ? { requireTLS: true } : {}),
    ...(connectionTimeout ? { connectionTimeout } : {}),
    ...(greetingTimeout ? { greetingTimeout } : {}),
    ...(socketTimeout ? { socketTimeout } : {}),
  });
}

// Entfernt alles, was eine Mail-Header-Zeile aufbrechen koennte. business_name
// ist Nutzereingabe (Onboarding, Faz-2.2-Sihirbaz) und ging bisher UNGEFILTERT
// in den From-Header — eine Header-Injection-Luecke, nicht erst seit O-66,
// hier aber miterledigt statt eine zweite Kopie mitzuschleppen.
/** @param {unknown} text */
function saeubereAnzeigename(text) {
  return String(text || '').replace(/[\r\n"]/g, '').trim();
}

// getMailFrom(businessName?) -> vollstaendiger From-Header-String.
//
// Adresse: SMTP_FROM, sonst die alte feste Adresse (SaaS-Fallback, unveraendert).
// Anzeigename: MAIL_FROM_NAME wenn gesetzt (Box hat volle Kontrolle — kein
// "Praxis X via Praxis X"), sonst wie bisher "<Praxis> via Praxura"/"Praxura".
/** @param {string | null} [businessName] */
export function getMailFrom(businessName) {
  const adresse = process.env.SMTP_FROM || 'noreply@praxura.de';
  const eigenerName = process.env.MAIL_FROM_NAME;
  if (eigenerName) {
    return `"${saeubereAnzeigename(eigenerName)}" <${adresse}>`;
  }
  const praxis = saeubereAnzeigename(businessName);
  const anzeigename = praxis ? `${praxis} via Praxura` : 'Praxura';
  return `"${anzeigename}" <${adresse}>`;
}

// ═══ Praxis-Postfach: EIN Selektor für alle Patientenmails (AUFTRAG-MAILVERSAND, Kemal 09.11.2026) ═══
//
// Vorher entschieden fünf Stellen mit drei Regeln (versandWeg, versandMoeglich, mailEntwurfStattVersand,
// rohe SMTP_HOST-Abfragen in server.js/setup/update-alarm). Jetzt: mailKanal().
// Reihenfolge: 1. Einstellung der Praxis (praxis_mailversand, Einstellungen → E-Mail-Versand)
//              2. SMTP_* aus der Umgebung (alte Boxen + SaaS — Verhalten unverändert)
//              3. kein Versand (Box: Mail-Entwurf/PDF; die Oberfläche zeigt „E-Mail-Versand einrichten →").
// Env wird NIE in die DB kopiert. Passwort/Token verlassen diese Datei nur in Richtung Mailserver:
// `smtp` ist am Kanal nicht aufzählbar (JSON.stringify(kanal) enthält es nicht), Logs nur e.code.
// Hosts sind fest im Code — keine automatische Erkennung (ISPDB/MX), das wäre eine neue Außenverbindung.

/** Anbieter-Vorlagen. Nur host/port/sicherheit; der Nutzer gibt Adresse + Passwort ein.
 *  Alle auf 587/STARTTLS (requireTLS erzwingt die Verschluesselung): Port 465 ist ausgehend oft gesperrt —
 *  live gemessen 10.11.2026 auf dem SaaS-VPS (Hetzner: smtp.gmail.com:465 Zeitueberschreitung, :587 erreichbar;
 *  ebenso IONOS/Strato/T-Online auf 587). Alle vier Anbieter dokumentieren 587 mit STARTTLS. */
export const SMTP_PRESETS = Object.freeze({
  outlook: Object.freeze({ name: 'Microsoft 365 / Outlook', host: 'smtp.office365.com', port: 587, sicherheit: 'starttls' }),
  gmail: Object.freeze({ name: 'Google / Gmail', host: 'smtp.gmail.com', port: 587, sicherheit: 'starttls' }),
  ionos: Object.freeze({ name: 'IONOS', host: 'smtp.ionos.de', port: 587, sicherheit: 'starttls' }),
  strato: Object.freeze({ name: 'Strato', host: 'smtp.strato.de', port: 587, sicherheit: 'starttls' }),
  einsundeins: Object.freeze({ name: '1&1', host: 'smtp.1und1.de', port: 587, sicherheit: 'starttls' }),
  telekom: Object.freeze({ name: 'T-Online', host: 'securesmtp.t-online.de', port: 587, sicherheit: 'starttls' }),
  gmx: Object.freeze({ name: 'GMX', host: 'mail.gmx.net', port: 587, sicherheit: 'starttls' }),
  webde: Object.freeze({ name: 'WEB.DE', host: 'smtp.web.de', port: 587, sicherheit: 'starttls' }),
  andere: Object.freeze({ name: 'Andere', host: null, port: null, sicherheit: null }),
});

/** Anbieterspezifische Hilfe — statt eines allgemeinen „Anmeldung fehlgeschlagen". */
export const ANBIETER_HINWEIS = Object.freeze({
  telekom: 'T-Online: Das Login-Passwort funktioniert hier nicht. Bitte im Telekom Kundencenter ein separates E-Mail-Passwort anlegen und dieses eintragen.',
  gmx: 'GMX: Unter Einstellungen → POP3/IMAP Abruf den Zugriff per POP3/IMAP erlauben, danach erneut testen.',
  webde: 'WEB.DE: Unter Einstellungen → POP3/IMAP Abruf den Zugriff per POP3/IMAP erlauben, danach erneut testen.',
  gmail: 'Gmail: Das normale Passwort funktioniert nicht. Bestätigung in zwei Schritten aktivieren und ein App-Passwort erstellen (myaccount.google.com/apppasswords), dann dieses eintragen.',
  outlook: 'Microsoft 365: „Authentifiziertes SMTP" muss für das Postfach erlaubt sein (Microsoft 365 Admin Center). Bei Zwei-Faktor-Anmeldung ein App-Kennwort verwenden. Ab Ende 2026 ist die Passwort-Anmeldung für SMTP bei Microsoft standardmäßig ausgeschaltet.',
});

/** Nodemailer-Code → verständliche Diagnose (vorher inline in setup/router.js /test-smtp). */
export const SMTP_DIAGNOSE = Object.freeze({
  EAUTH: 'Benutzername oder Passwort wird vom Mailserver abgelehnt.',
  ECONNECTION: 'Server oder Port nicht erreichbar — Firewall oder falscher Port?',
  ECONNREFUSED: 'Server oder Port nicht erreichbar — Firewall oder falscher Port?',
  ESOCKET: 'Verbindung zum Mailserver ist abgebrochen — falscher Port oder falsche Verschlüsselung (SSL/STARTTLS)?',
  ETIMEDOUT: 'Mailserver antwortet nicht (Zeitüberschreitung).',
  EENVELOPE: 'Absender- oder Empfängeradresse wurde vom Mailserver abgelehnt.',
  EDNS: 'Mailserver-Adresse ist unbekannt — bitte den Servernamen prüfen.',
  ETLS: 'Verschlüsselte Verbindung fehlgeschlagen — SSL/STARTTLS-Einstellung prüfen.',
  EPROTOCOL: 'Der Mailserver hat die Anmeldung unerwartet beendet — bitte E-Mail-Adresse, Passwort und Anbieter prüfen.',
  PASSWORT_NICHT_LESBAR: 'Das gespeicherte Passwort kann nicht gelesen werden (Schlüssel geändert). Bitte das Passwort neu eingeben.',
});

/** Codes, bei denen das Postfach als „Verbindung unterbrochen" gilt (nicht: einzelner Empfänger abgelehnt). */
export const VERBINDUNG_CODES = new Set(['EAUTH', 'EPROTOCOL', 'ECONNECTION', 'ECONNREFUSED', 'ESOCKET', 'ETIMEDOUT', 'EDNS', 'ETLS', 'PASSWORT_NICHT_LESBAR']);

/**
 * @param {unknown} code
 * @param {unknown} preset
 * @returns {{code: string|null, meldung: string, hinweis: string|null}} — nie die Rohmeldung (kann Empfänger enthalten).
 */
export function fehlerHinweis(code, preset) {
  const c = code ? String(code) : null;
  /** @type {Record<string, string>} */
  const diagnose = SMTP_DIAGNOSE;
  /** @type {Record<string, string>} */
  const hinweise = ANBIETER_HINWEIS;
  const meldung = (c && Object.hasOwn(diagnose, c) && diagnose[c]) || 'Unbekannter Fehler beim Mailversand.';
  const presetKey = typeof preset === 'string' ? preset : '';
  const anbieter = presetKey && Object.hasOwn(hinweise, presetKey) ? hinweise[presetKey] : null;
  const hinweis = anbieter && (c === 'EAUTH' || c === 'EPROTOCOL' || c === 'ETLS' || c === 'ESOCKET') ? anbieter : null;
  return { code: c, meldung, hinweis };
}

/**
 * SMTP über Umgebung eingerichtet (install.sh/compose bzw. SaaS-VPS)?
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined>} [env]
 */
export function envSmtpVorhanden(env = process.env) { return !!env.SMTP_HOST; }

/**
 * Anzeige der Umgebungs-Konfiguration für die Einstellungen (read-only) — ohne Benutzer/Passwort.
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined>} [env]
 */
export function envSmtpAnzeige(env = process.env) {
  if (!env.SMTP_HOST) return null;
  return { host: env.SMTP_HOST, port: Number(env.SMTP_PORT) || 587, absender: env.SMTP_FROM || null };
}

/**
 * Passwort für die Spalte smtp_passwort (bytea, Hex-Eingabeformat für PostgREST). Wirft ohne DATA_ENCRYPTION_KEY.
 * @param {unknown} klartext
 */
export function verschluesselePasswort(klartext) {
  const buf = encryptPHI(String(klartext));
  if (!buf) throw new Error('Verschlüsselung fehlgeschlagen');
  return '\\x' + buf.toString('hex');
}

/**
 * Gmail-Auswahl aus dem Einstellungen-OAuth-Callback; Token bleibt ausschließlich im Vault.
 * @param {{ supabase: import('@supabase/supabase-js').SupabaseClient, ownerId: string, email: string, refreshToken?: string | null }} opts
 */
export async function speichereGmailMailversand({ supabase, ownerId, email, refreshToken }) {
  const { data: token, error: tokenFehler } = refreshToken
    ? await supabase.rpc('set_gmail_token', { p_user_id: ownerId, p_token: refreshToken })
    : await supabase.rpc('get_gmail_token', { p_user_id: ownerId });
  if (tokenFehler) throw tokenFehler;
  if (!refreshToken && !token) throw Object.assign(new Error('Gmail refresh token missing'), { code: 'GMAIL_TOKEN_FEHLT' });
  const { error } = await supabase.from('praxis_mailversand').upsert({
    owner_id: ownerId, modus: 'gmail_oauth', preset: 'gmail', absender_email: email, absender_name: null,
    smtp_host: null, smtp_port: null, smtp_sicherheit: null, smtp_benutzer: null, smtp_passwort: null,
    oauth_refresh_token: null, status: 'verbunden', letzter_test_at: null, letzter_test_ok: null,
    letzter_fehler_code: null,
  }, { onConflict: 'owner_id' });
  if (error) throw error;
}

/**
 * Liest die Praxis-Einstellung; jeder Fehler (auch: Tabelle fehlt noch) = keine Einstellung.
 * @param {import('@supabase/supabase-js').SupabaseClient | null | undefined} supabase
 * @param {string | null | undefined} ownerId
 */
export async function ladeMailEinstellung(supabase, ownerId) {
  if (!supabase || !ownerId) return null;
  try {
    const { data, error } = await supabase.from('praxis_mailversand').select('*').eq('owner_id', ownerId).maybeSingle();
    if (error) return null;
    return data || null;
  } catch {
    return null;
  }
}

/**
 * @param {unknown} name
 * @param {unknown} adresse
 */
function fromHeader(name, adresse) {
  const n = saeubereAnzeigename(name);
  const a = String(adresse || '').replace(/[\r\n<>"]/g, '').trim();
  return n ? `"${n}" <${a}>` : a;
}

/**
 * @typedef {{
 *   weg: 'smtp' | 'gmail' | 'kein',
 *   quelle: 'db' | 'env' | 'saas_gmail' | null,
 *   fehler: string | null,
 *   preset: string | null,
 *   absender: string | null,
 *   from: (name?: string) => string,
 *   transport: (opts?: Parameters<typeof createSMTPTransport>[0]) => ReturnType<typeof createSMTPTransport>,
 * }} MailKanalResult
 */

/**
 * @param {'smtp' | 'gmail' | 'kein'} weg
 * @param {'db' | 'env' | 'saas_gmail' | null} quelle
 * @param {{
 *   smtp?: { host?: string | null, port?: number | null, secure?: boolean | null, user?: string | null, pass?: string | null } | null,
 *   from?: ((name?: string) => string) | null,
 *   fehler?: string | null,
 *   preset?: string | null,
 *   absender?: string | null,
 * }} [extra]
 * @returns {MailKanalResult}
 */
function kanal(weg, quelle, extra = {}) {
  const { smtp = null, from, fehler = null, preset = null, absender = null } = extra;
  /** @type {MailKanalResult} */
  const k = {
    weg, quelle, fehler, preset, absender,
    from: from || (name => getMailFrom(name)),
    transport: (opts = {}) => createSMTPTransport({ ...(smtp || {}), ...opts }),
  };
  // Nicht aufzählbar: JSON.stringify/Logs/Antworten sehen Zugangsdaten nie.
  Object.defineProperty(k, 'smtp', { value: smtp, enumerable: false });
  return k;
}

/**
 * Der Versandweg für eine Praxis.
 * @param {{
 *   supabase?: import('@supabase/supabase-js').SupabaseClient | null,
 *   ownerId?: string | null,
 *   zweck?: 'dokument' | 'booking' | 'erinnerung' | 'alarm',
 *   env?: NodeJS.ProcessEnv | Record<string, string | undefined>,
 *   kutu?: boolean,
 *   zeile?: Record<string, any> | null,
 * }} [o]
 *   `zweck` hält bei fehlender Einstellung die alten
 *   SaaS-Unterschiede: Booking/Alarm über SMTP_* (Praxura), Dokumente nie über Praxura-SMTP, sondern Gmail
 *   der Praxis (O-233), Erinnerung nur mit Praxis-SMTP.
 * @returns {Promise<MailKanalResult>}
 */
export async function mailKanal({ supabase, ownerId, zweck = 'dokument', env = process.env, kutu = istKutu(), zeile } = {}) {
  const z = zeile !== undefined ? zeile : await ladeMailEinstellung(supabase, ownerId);
  if (z?.modus === 'smtp' && z.smtp_host) {
    const pass = decryptPHI(z.smtp_passwort);
    const absender = z.absender_email || z.smtp_benutzer || null;
    if (!pass) {
      // Schlüssel gewechselt/Zeile kaputt: lieber der alte Weg (SMTP_*) als gar keiner — Fehler bleibt sichtbar.
      const rueckfall = umgebungsKanal(zweck, env, kutu);
      if (rueckfall.weg !== 'kein') { rueckfall.fehler = 'PASSWORT_NICHT_LESBAR'; return rueckfall; }
      return kanal('kein', 'db', { fehler: 'PASSWORT_NICHT_LESBAR', preset: z.preset || null, absender });
    }
    const smtp = {
      host: z.smtp_host, port: Number(z.smtp_port) || 587, secure: z.smtp_sicherheit === 'ssl',
      user: z.smtp_benutzer || z.absender_email, pass,
    };
    return kanal('smtp', 'db', {
      smtp, preset: z.preset || null, absender,
      from: name => fromHeader(z.absender_name || name, absender),
    });
  }
  // Gmail der Praxis ersetzt nur den Dokumentenweg; Booking/Alarm bleiben wie bisher auf SMTP_*.
  if (z?.modus === 'gmail_oauth' && !kutu && zweck === 'dokument') return kanal('gmail', 'db');
  return umgebungsKanal(zweck, env, kutu);
}

/**
 * Weg ohne Praxis-Einstellung — exakt das Verhalten vor AUFTRAG-MAILVERSAND.
 * @param {'dokument' | 'booking' | 'erinnerung' | 'alarm'} zweck
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined>} env
 * @param {boolean} kutu
 * @returns {MailKanalResult}
 */
function umgebungsKanal(zweck, env, kutu) {
  const envSmtp = envSmtpVorhanden(env);
  if (kutu) return envSmtp ? kanal('smtp', 'env') : kanal('kein', null);
  if (zweck === 'booking' || zweck === 'alarm') return envSmtp ? kanal('smtp', 'env') : kanal('kein', null);
  if (zweck === 'dokument') return kanal('gmail', 'saas_gmail');
  return kanal('kein', null);
}

/**
 * Transportfabrik, die die Zugangsdaten des Kanals einsetzt (Tests injizieren `fabrik`).
 * @param {{ smtp?: Parameters<typeof createSMTPTransport>[0] | null } | null | undefined} k
 * @param {typeof createSMTPTransport} [fabrik]
 * @returns {(opts?: Parameters<typeof createSMTPTransport>[0]) => ReturnType<typeof createSMTPTransport>}
 */
export function transportFabrikFuer(k, fabrik = createSMTPTransport) {
  return (opts = {}) => fabrik({ ...(k?.smtp || {}), ...opts });
}

/**
 * Echter Versand scheiterte an der Verbindung: Postfach als „unterbrochen" markieren, damit Einstellungen
 * und Dashboard es zeigen. Nur für die Praxis-Einstellung (quelle 'db'); still bei jedem Fehler.
 * @param {import('@supabase/supabase-js').SupabaseClient | null | undefined} supabase
 * @param {string | null | undefined} ownerId
 * @param {{ quelle?: string | null } | null | undefined} k
 * @param {{ code?: unknown } | null | undefined} err
 */
export async function meldeVerbindungsfehler(supabase, ownerId, k, err) {
  const code = String(err?.code || '');
  if (!supabase || !ownerId || k?.quelle !== 'db' || !VERBINDUNG_CODES.has(code)) return;
  try {
    await supabase.from('praxis_mailversand')
      .update({ status: 'unterbrochen', letzter_fehler_code: code.slice(0, 64), updated_at: new Date().toISOString() })
      .eq('owner_id', ownerId);
  } catch { /* Statusanzeige ist Komfort, der Versandfehler wird ohnehin gemeldet */ }
}

export const MAIL_SEND_TIMEOUT_MS_DEFAULT = 8000;

/** Fehlercodes, nach denen unklar ist, ob der Mailserver die Nachricht schon angenommen hat. */
export const UNKLAR_CODES = new Set(['ETIMEDOUT', 'ESOCKET', 'ECONNRESET', 'EPIPE', 'ERR_SOCKET_CLOSED', 'AbortError']);

/**
 * Begrenzt ein Promise zeitlich; räumt den Timer immer ab und wirft bei Ablauf ETIMEDOUT.
 * @template T
 * @param {Promise<T>} promise
 * @param {number} [ms]
 * @returns {Promise<T>}
 */
export async function mitTimeout(promise, ms = Number(process.env.MAIL_SEND_TIMEOUT_MS) || MAIL_SEND_TIMEOUT_MS_DEFAULT) {
  const grenze = Math.max(1, Number(ms) || MAIL_SEND_TIMEOUT_MS_DEFAULT);
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error('Zeitüberschreitung beim Mailversand'), { code: 'ETIMEDOUT' })), grenze);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Liest den normalisierten Fehlercode; prüft `name === 'AbortError'` vor numerischen
 * DOMException-Codes (z. B. `code === 20`), damit Gmail-/Fetch-Timeouts nicht fehlklassifiziert werden.
 * @param {unknown} err
 * @param {string} [fallback]
 */
export function normalisiereMailFehlerCode(err, fallback = 'VERSAND_FEHLER') {
  const e = /** @type {{ code?: unknown, name?: unknown, responseCode?: unknown }} */ (err || {});
  if (e.name === 'AbortError') return 'AbortError';
  if (typeof e.code === 'string' && e.code.trim()) return e.code.trim();
  if (typeof e.name === 'string' && e.name.trim() && e.name !== 'Error') return e.name.trim();
  if (e.responseCode) return `SMTP_${e.responseCode}`;
  return fallback;
}

/**
 * Prüft, ob nach diesem Fehler unklar ist, ob der Mailserver die Nachricht angenommen hat
 * (z. B. Zeitüberschreitung oder Socket-Abbruch nach Verbindungsaufbau/DATA).
 * Klare Verbindungsfehler vor dem Versand (ECONNREFUSED/DNS) und SMTP-Ablehnungen (4xx/5xx)
 * sind eindeutig nicht gesendet.
 * @param {unknown} err
 */
export function istUnklarerMailFehler(err) {
  const e = /** @type {{ code?: unknown, name?: unknown, command?: unknown, syscall?: unknown, responseCode?: unknown, message?: unknown }} */ (err || {});
  const code = normalisiereMailFehlerCode(err, '');
  const msg = String(e.message || '');
  if (e.responseCode) return false;
  if (e.syscall === 'connect' || /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH/i.test(msg)) return false;
  if (UNKLAR_CODES.has(code)) return true;
  if (/connection closed unexpectedly|unexpected socket close|socket hang up/i.test(msg)) return true;
  return false;
}

/**
 * @typedef {{
 *   mail_status: 'angenommen' | 'nicht_gesendet' | 'unklar' | 'nicht_eingerichtet' | 'keine_adresse',
 *   mail_fehler_code: string | null,
 *   mail_hinweis: string | null,
 *   mailEntwurf?: { to: string, subject: string, text: string },
 * }} EhrlicherMailStatus
 */

/**
 * Sendet eine Mail über einen bestehenden SMTP-Kanal mit Zeitlimit, schließt den Transport
 * immer in finally (O-83) und liefert einen ehrlichen Status statt Fire-and-Forget.
 * Wirft niemals; loggt nur Fehlercodes (keine Adressen/Inhalte).
 * @param {{
 *   supabase?: import('@supabase/supabase-js').SupabaseClient | null,
 *   ownerId?: string | null,
 *   empfaenger?: string | null,
 *   kanal?: MailKanalResult | null,
 *   optionen?: Record<string, unknown> | null,
 *   entwurf?: { to: string, subject: string, text: string } | null,
 *   zeitlimitMs?: number,
 *   transportOpts?: Parameters<typeof createSMTPTransport>[0],
 *   transportFabrik?: (opts?: Parameters<typeof createSMTPTransport>[0]) => ReturnType<typeof createSMTPTransport>,
 *   erzwingeEntwurf?: boolean,
 *   logTag?: string,
 *   logger?: { error?: (...args: unknown[]) => void },
 * }} opts
 * @returns {Promise<EhrlicherMailStatus>}
 */
export async function sendeMailEhrlich({
  supabase = null,
  ownerId = null,
  empfaenger = null,
  kanal = null,
  optionen = null,
  entwurf = null,
  zeitlimitMs,
  transportOpts = {},
  transportFabrik,
  erzwingeEntwurf = false,
  logTag = '[mail]',
  logger = console,
} = {}) {
  if (!empfaenger) {
    return { mail_status: 'keine_adresse', mail_fehler_code: null, mail_hinweis: null };
  }
  if (erzwingeEntwurf || !kanal || kanal.weg !== 'smtp') {
    const fehlerCode = kanal?.fehler || null;
    const hinweis = fehlerCode ? fehlerHinweis(fehlerCode, kanal?.preset).meldung : null;
    return {
      mail_status: 'nicht_eingerichtet',
      mail_fehler_code: fehlerCode,
      mail_hinweis: hinweis,
      ...(entwurf ? { mailEntwurf: entwurf } : {}),
    };
  }
  const grenze = Math.max(1, Number(zeitlimitMs ?? process.env.MAIL_SEND_TIMEOUT_MS) || MAIL_SEND_TIMEOUT_MS_DEFAULT);
  const trOpts = { connectionTimeout: grenze, greetingTimeout: grenze, socketTimeout: grenze, ...transportOpts };
  /** @type {ReturnType<typeof createSMTPTransport> | null} */
  let transport = null;
  try {
    transport = transportFabrik ? transportFabrik(trOpts) : kanal.transport(trOpts);
    await mitTimeout(Promise.resolve().then(() => transport?.sendMail(/** @type {any} */ (optionen))), grenze);
    return { mail_status: 'angenommen', mail_fehler_code: null, mail_hinweis: null };
  } catch (e) {
    const err = /** @type {{ code?: unknown, name?: unknown, responseCode?: unknown, command?: unknown, message?: unknown }} */ (e || {});
    const code = normalisiereMailFehlerCode(err, 'VERSAND_FEHLER');
    logger?.error?.(logTag, code, err.responseCode || '');
    await meldeVerbindungsfehler(supabase, ownerId, kanal, { code });
    if (istUnklarerMailFehler(err)) {
      return {
        mail_status: 'unklar',
        mail_fehler_code: code,
        mail_hinweis: 'Versand unklar — bitte zuerst im Postausgang prüfen, bevor Sie erneut senden.',
        ...(entwurf ? { mailEntwurf: entwurf } : {}),
      };
    }
    const info = fehlerHinweis(code, kanal?.preset);
    const mail_hinweis = info.hinweis ? `${info.meldung} ${info.hinweis}` : info.meldung;
    return {
      mail_status: 'nicht_gesendet',
      mail_fehler_code: code,
      mail_hinweis,
      ...(entwurf ? { mailEntwurf: entwurf } : {}),
    };
  } finally {
    try { transport?.close?.(); } catch { /* Socket bereits geschlossen */ }
  }
}

/**
 * Private, Loopback-, Link-local-, CGNAT-, Multicast/Reserved- (>= 224, IPv6 ff00::/8) und ULA-Adressen.
 * Fail-closed bei fehlender oder ungültiger IP (Review A5 #2).
 * Einzige Implementierung für SSRF-Prüfung (mailversand, mail-senden, system-mails; guvenlik S-76 A5-1).
 * @param {any} ip
 */
export function istInterneAdresse(ip) {
  if (typeof ip !== 'string' || !ip.trim()) return true;
  const roh = ip.trim();
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(roh);
  if (hex) {
    const a = parseInt(hex[1], 16);
    const b = parseInt(hex[2], 16);
    return istInterneAdresse(`${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`);
  }
  const ohneZone = roh.split('%')[0];
  if (!net.isIP(ohneZone)) return true;
  if (net.isIPv4(ohneZone)) {
    const [a, b] = ohneZone.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ohneZone.toLowerCase();
  if (v.startsWith('::ffff:')) return istInterneAdresse(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb')
    || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('ff');
}

/**
 * Fail-closed Zielprüfung + DNS-Pinning im SaaS für benutzerdefinierte SMTP-Hosts (guvenlik S-76 A5-1, O-244).
 * Einheitlich `requireTLS: true` auf Box (`db`/`env`) und SaaS (onprem 07.12.2026).
 * Im SaaS wird jeder Host ohne festes SMTP_PRESETS-Ziel einmal mit Zeitlimit aufgelöst, gegen `istInterneAdresse`
 * geprüft und auf die erste aufgelöste IP festgenagelt (`tls.servername = smtp.host`). Bei DNS-Fehler/Timeout `EDNS`.
 * Auf der Kundenbox (`kutu === true`) bleiben LAN-Mailserver erlaubt.
 * @param {any} kanal
 * @param {{ kutu?: boolean, lookup?: any, zeitlimit?: number }} [opt]
 * @returns {Promise<{ ok: true, opts: Record<string, any> } | { ok: false, code: 'EDNS' | 'ZIEL_GESPERRT' }>}
 */
export async function baueSichereSmtpOptionen(kanal, { kutu = istKutu(), lookup = dns.promises.lookup, zeitlimit = MAIL_SEND_TIMEOUT_MS_DEFAULT } = {}) {
  const grenze = Math.max(1, Number(zeitlimit) || MAIL_SEND_TIMEOUT_MS_DEFAULT);
  const basis = {
    requireTLS: true,
    connectionTimeout: grenze,
    greetingTimeout: grenze,
    socketTimeout: grenze,
  };
  if (kutu || kanal?.quelle !== 'db') return { ok: true, opts: basis };
  const smtp = kanal?.smtp;
  const presetHost = kanal?.preset && Object.hasOwn(SMTP_PRESETS, kanal.preset)
    ? (/** @type {Record<string, any>} */ (SMTP_PRESETS))[kanal.preset]?.host
    : null;
  if (presetHost && smtp?.host === presetHost) return { ok: true, opts: basis };
  if (!smtp?.host) return { ok: false, code: 'EDNS' };
  let adressen;
  try {
    adressen = await mitTimeout(Promise.resolve().then(() => lookup(smtp.host, { all: true })), grenze);
  } catch {
    return { ok: false, code: 'EDNS' };
  }
  if (!Array.isArray(adressen) || !adressen.length) return { ok: false, code: 'EDNS' };
  if (adressen.some((/** @type {any} */ a) => istInterneAdresse(a?.address))) {
    return { ok: false, code: 'ZIEL_GESPERRT' };
  }
  return { ok: true, opts: { ...basis, host: adressen[0].address, tls: { servername: smtp.host } } };
}
