// A5: Feste Systemmails mit Missbrauchsschutz (SaaS & Kundenbox).
//
// Beratung: legal-de (06.12.2026), guvenlik S-76 A5-1..A5-8 (06.12.2026),
// fonksiyon-ustasi (06.12.2026), onprem O-265/O-155/O-244 (07.12.2026), db-ustasi (07.12.2026).
//
// Grundsätze:
// - Läuft IMMER NACH dem DB-Commit, rollt niemals eine DB-Entscheidung zurück.
// - Einheitlich `requireTLS: true` (Box & SaaS) und fail-closed SSRF-/DNS-Pinning im SaaS (`baueSichereSmtpOptionen`).
// - Keine Klartext-PII/Tokens/HMACs in Logs, kein Werbefooter (§ 7 Abs. 2 Nr. 2 UWG) in Patientenmails.
// - Praxis-Hinweise sind streng patientenfrei (kein Name, Kontakt, Kassentyp, Freitext, keine UUID).
// - Patienten-Terminbestätigungen (accept-offer, auto-approve): neutrale Anrede, nur Praxisname/Datum/Uhrzeit,
//   auf Kundenbox (istKutu() === true) ohne Storno-Link (O-155).
// - Eingangsbestätigung: Standardmäßig AUS (DB `praxis_mailversand.eingangsbestaetigung_aktiv = false`
//   + Env-Kill-Switch `MAIL_EINGANGSBESTAETIGUNG_AUS=1`), strikt fail-closed, nur für vorab bestehende
//   `leads.email` (`created_at < requestCreatedAt`), atomare 24h-Cap-RPC (`reserviere_eingangsbestaetigung`).

import crypto from 'node:crypto';
import dns from 'node:dns';
import { istKutu, appBaseUrl } from './dagitim.js';
import {
  mailKanal, ladeMailEinstellung, baueSichereSmtpOptionen, sendeMailEhrlich,
  normalisiereMailFehlerCode, MAIL_SEND_TIMEOUT_MS_DEFAULT,
} from './mail.js';
import { renderePraxuraMail, baueMailOptionen } from './mail-vorlage.js';
import {
  baueMailPruefwerte, reserviereMailVersand, schliesseMailVersandAb,
  reserviereEingangsbestaetigung,
} from './mail-protokoll.js';
import { requestToken } from '../booking/status.js';
import { mailBetreff } from '../booking/html-escape.js';

const CTRL_RE = /[\x00-\x1f\x7f]/;
// `*` explizit ausschließen, weil PostgREST `.ilike()` `*` als Wildcard interpretiert (Review A5 #6).
const SINGLE_EMAIL_RE = /^[^\s@<>"',;*]+@[^\s@<>"',;*]+\.[^\s@<>"',;*]+$/;

/** @param {unknown} wert */
export function bereinigeAbsenderName(wert) {
  return String(wert ?? '')
    .replace(/[\x00-\x1f\x7f<>"',;]/g, '')
    .trim()
    .slice(0, 120);
}

/** @param {unknown} email */
export function istGueltigeEinzelEmail(email) {
  if (typeof email !== 'string') return false;
  if (CTRL_RE.test(email)) return false;
  const trimmed = email.trim();
  return trimmed.length > 0 && trimmed.length <= 254 && SINGLE_EMAIL_RE.test(trimmed);
}

/** @param {string} s */
function escapeLikeWildcards(s) {
  return String(s).replace(/([%_\\])/g, '\\$1');
}

/**
 * Formatiert ein ISO-Datum (`YYYY-MM-DD`) mit Berliner Mittagsanker als deutsches Datum.
 * @param {unknown} isoDate
 * @returns {string}
 */
export function datumDe(isoDate) {
  const s = String(isoDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  const d = new Date(`${s}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('de-DE', {
    timeZone: 'Europe/Berlin',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

/**
 * Formatiert eine Uhrzeit (`HH:MM` oder `HH:MM:SS`) als `HH:MM Uhr`.
 * @param {unknown} uhrzeit
 */
function uhrzeitDe(uhrzeit) {
  const s = String(uhrzeit || '').trim();
  const m = /^(\d{1,2}:\d{2})(?::\d{2})?$/.exec(s);
  return m ? `${m[1]} Uhr` : '';
}

/**
 * Erzeugt ein sicheres `from`-Adressobjekt `{ name, address }` oder `null` (fail-closed).
 * Respektiert `praxis_mailversand.absender_name` (via `kanal.from`) und Box-Env `MAIL_FROM_NAME` / `SMTP_FROM` (Review A5 #4).
 * @param {any} kanal
 * @param {string} praxisName
 * @param {Record<string, any>} [env]
 * @returns {{ name: string, address: string } | null}
 */
export function baueFrom(kanal, praxisName, env = process.env) {
  const sauberPraxis = bereinigeAbsenderName(praxisName) || 'Praxura';
  const roh = typeof kanal?.from === 'function' ? String(kanal.from(sauberPraxis) || '') : '';
  const mFull = /^\s*"?([^"<>]*)"?\s*<([^>]+)>\s*$/.exec(roh);
  const nameAusFrom = mFull ? bereinigeAbsenderName(mFull[1]) : '';
  const addrAusFrom = (mFull && istGueltigeEinzelEmail(mFull[2])) ? mFull[2].trim() : '';

  if (kanal?.quelle === 'env') {
    const envAddr = istGueltigeEinzelEmail(env?.SMTP_FROM) ? env.SMTP_FROM.trim() : addrAusFrom;
    if (!envAddr) return null;
    const envName = bereinigeAbsenderName(env?.MAIL_FROM_NAME);
    return { name: envName || nameAusFrom || sauberPraxis, address: envAddr };
  }
  const addrKandidat = addrAusFrom || (istGueltigeEinzelEmail(kanal?.absender) ? kanal.absender.trim() : '');
  if (!addrKandidat) return null;
  return { name: nameAusFrom || sauberPraxis, address: addrKandidat };
}

/**
 * Reserviert optional einen Protokolleintrag für Praxis-Hinweise / Bestätigungen.
 * Nur vor Live-Migration (`PROTOKOLL_FEHLT`) oder ohne DEK (`SCHLUESSEL_FEHLT`) wird
 * ohne Protokoll gesendet; sonstige DB-Fehler fail-closed abbrechen, um Doppelversand
 * zu verhindern (Review A5 #3).
 * @param {any} supabase
 * @param {{
 *   ownerId: string,
 *   art: 'system_praxis_hinweis' | 'system_patient_bestaetigung',
 *   bezugId: string | null,
 *   idempotenzSchluessel: string,
 *   empfaenger: string,
 *   betreff: string,
 *   text: string,
 *   html: string,
 *   dek?: string,
 *   logger?: { error?: (...args: unknown[]) => void },
 * }} opt
 */
async function reserviereOptionalProtokoll(supabase, opt) {
  try {
    const pruefwerte = baueMailPruefwerte({
      art: opt.art,
      bezugTyp: opt.bezugId ? 'booking_request' : null,
      bezugId: opt.bezugId,
      empfaenger: opt.empfaenger,
      betreff: opt.betreff,
      text: opt.text,
      html: opt.html,
      dek: opt.dek,
    });
    const res = await reserviereMailVersand(supabase, {
      ownerId: opt.ownerId,
      createdBy: null,
      art: opt.art,
      bezugTyp: opt.bezugId ? 'booking_request' : null,
      bezugId: opt.bezugId,
      idempotenzSchluessel: opt.idempotenzSchluessel,
      kanal: 'smtp',
      pruefwerte,
    });
    if (res.duplikat || res.konflikt) {
      const zStatus = res.zeile?.status;
      const mailStatus = zStatus === 'angenommen'
        ? 'angenommen'
        : (zStatus === 'abgelehnt' ? 'nicht_gesendet' : 'unklar');
      return { skip: true, grund: res.konflikt || 'DUPLIKAT', mailStatus, protokollId: res.zeile?.id || null };
    }
    return { skip: false, protokollId: res.zeile?.id || null };
  } catch (e) {
    const code = normalisiereMailFehlerCode(e, 'PROTOKOLL_FEHLER');
    if (code === 'PROTOKOLL_FEHLT' || code === 'SCHLUESSEL_FEHLT') {
      return { skip: false, protokollId: null };
    }
    opt.logger?.error?.('[system-mails] protokoll', code);
    return { skip: true, grund: code, mailStatus: 'unklar', protokollId: null };
  }
}

/**
 * @param {'angenommen' | 'nicht_gesendet' | 'unklar' | 'nicht_eingerichtet' | 'keine_adresse'} mailStatus
 * @returns {'angenommen' | 'abgelehnt' | 'unklar'}
 */
function zuProtokollStatus(mailStatus) {
  if (mailStatus === 'angenommen') return 'angenommen';
  if (mailStatus === 'unklar') return 'unklar';
  return 'abgelehnt';
}

/**
 * Erzeugt einen kurzen, deterministischen Schlüsselzusatz aus stornierten Booking-IDs,
 * damit mehrfache Teilserien-Stornos jeweils genau eine Benachrichtigung auslösen (guvenlik S-76 A5-7).
 * @param {unknown[]} ids
 */
export function stornoSchluesselZusatz(ids) {
  const sortiert = (Array.isArray(ids) ? ids : []).map((x) => String(x || '')).filter(Boolean).sort();
  if (!sortiert.length) return '0';
  return crypto.createHash('sha256').update(sortiert.join(',')).digest('hex').slice(0, 12);
}

/**
 * A5: Streng patientenfreier Praxis-Hinweis (an `ownerProfile.email`).
 * Enthält NIEMALS Patientenname, E-Mail, Telefon, Kassentyp, Freitext oder UUIDs.
 * @param {{
 *   supabase: any,
 *   ownerId: string,
 *   ownerProfile?: { business_name?: string | null, email?: string | null } | null,
 *   ereignis: 'neue_anfrage' | 'termin_abgesagt' | 'angebot_angenommen',
 *   requestId?: string | null,
 *   anzahl?: number | null,
 *   terminDatum?: string | null,
 *   terminUhrzeit?: string | null,
 *   schluesselZusatz?: string | null,
 *   env?: Record<string, any>,
 *   kutu?: () => boolean,
 *   lookup?: any,
 *   transportFabrik?: any,
 *   logger?: { error?: (...args: unknown[]) => void },
 * }} opt
 */
export async function sendePraxisHinweis({
  supabase,
  ownerId,
  ownerProfile,
  ereignis,
  requestId = null,
  anzahl = null,
  terminDatum = null,
  terminUhrzeit = null,
  schluesselZusatz = null,
  env = process.env,
  kutu = istKutu,
  lookup = dns.promises.lookup,
  transportFabrik,
  logger = console,
}) {
  const empfaenger = ownerProfile?.email;
  if (!istGueltigeEinzelEmail(empfaenger)) {
    return { gesendet: false, mail_status: 'keine_adresse', grund: 'KEINE_GUELTIGE_ADRESSE' };
  }
  const zielAdresse = empfaenger.trim();
  const istBox = Boolean(kutu());
  const zeitlimit = Math.max(1, Number(env?.MAIL_SEND_TIMEOUT_MS) || MAIL_SEND_TIMEOUT_MS_DEFAULT);

  const kanal = await mailKanal({ supabase, ownerId, zweck: 'booking', env, kutu: istBox });
  if (kanal.fehler === 'PASSWORT_NICHT_LESBAR' || kanal.weg !== 'smtp') {
    return {
      gesendet: false,
      mail_status: 'nicht_eingerichtet',
      grund: kanal.fehler || 'NICHT_EINGERICHTET',
    };
  }

  const praxisName = bereinigeAbsenderName(ownerProfile?.business_name) || 'Praxura';
  let titel = 'Neue Terminanfrage im Dashboard';
  let betreff = mailBetreff('Neue Terminanfrage im Dashboard');
  let absaetze = ['Es liegt eine neue Terminanfrage im Dashboard vor. Bitte prüfen Sie die Angaben in Praxura unter Termin-Anfragen.'];
  /** @type {Array<{ label: string, wert: string }>} */
  const boxZeilen = [];

  if (ereignis === 'termin_abgesagt') {
    const n = Math.max(0, Number(anzahl) || 0);
    titel = n === 0 ? 'Terminanfrage über Patientenlink storniert' : 'Termin über Patientenlink abgesagt';
    betreff = mailBetreff(titel);
    absaetze = [
      n === 0
        ? 'Eine offene Terminanfrage wurde über den Patientenlink storniert. Weitere Angaben finden Sie im Dashboard.'
        : (n === 1
          ? 'Ein Termin wurde über den Patientenlink abgesagt. Weitere Angaben finden Sie im Dashboard.'
          : `${n} Termine wurden über den Patientenlink abgesagt. Weitere Angaben finden Sie im Dashboard.`),
    ];
    if (n > 0) boxZeilen.push({ label: 'Abgesagte Termine', wert: String(n) });
  } else if (ereignis === 'angebot_angenommen') {
    titel = 'Terminvorschlag angenommen';
    betreff = mailBetreff('Terminvorschlag angenommen');
    absaetze = ['Ein Terminvorschlag wurde angenommen. Weitere Angaben finden Sie im Dashboard.'];
    const dStr = datumDe(terminDatum);
    const uStr = uhrzeitDe(terminUhrzeit);
    if (dStr) boxZeilen.push({ label: 'Datum', wert: dStr });
    if (uStr) boxZeilen.push({ label: 'Uhrzeit', wert: uStr });
  }

  const aktionen = istBox
    ? []
    : [{ label: 'Zu den Termin-Anfragen', href: `${appBaseUrl()}/dashboard.html#anfragen`, stil: /** @type {'primary'} */ ('primary') }];

  const { html, text } = renderePraxuraMail({
    praxis: praxisName,
    titel,
    absaetze,
    boxZeilen,
    aktionen,
    werbefreierFuss: true,
  });

  const basisId = String(requestId || crypto.randomUUID()).replace(/[^A-Za-z0-9-]/g, '').slice(0, 36);
  const zusatz = schluesselZusatz ? `:${String(schluesselZusatz).replace(/[^A-Za-z0-9._-]/g, '').slice(0, 24)}` : '';
  const idempotenzSchluessel = `sys:praxis:${ereignis}:${basisId}${zusatz}`.slice(0, 128);

  const fromObj = baueFrom(kanal, praxisName, env);
  if (!fromObj) {
    return { gesendet: false, mail_status: 'nicht_eingerichtet', grund: 'ABSENDER_UNGUELTIG' };
  }

  const prot = await reserviereOptionalProtokoll(supabase, {
    ownerId,
    art: 'system_praxis_hinweis',
    bezugId: requestId || null,
    idempotenzSchluessel,
    empfaenger: zielAdresse,
    betreff,
    text,
    html,
    dek: env?.DATA_ENCRYPTION_KEY,
    logger,
  });
  if (prot.skip) {
    return { gesendet: false, mail_status: prot.mailStatus || 'unklar', grund: prot.grund, protokoll_id: prot.protokollId };
  }

  let protokollOffen = Boolean(prot.protokollId);
  let versandGestartet = false;
  try {
    const ziel = await baueSichereSmtpOptionen(kanal, { kutu: istBox, lookup, zeitlimit });
    if (!ziel.ok) {
      if (protokollOffen && prot.protokollId) {
        await schliesseMailVersandAb(supabase, { id: prot.protokollId, ownerId, status: 'abgelehnt', fehlerCode: ziel.code });
        protokollOffen = false;
      }
      return { gesendet: false, mail_status: 'nicht_gesendet', mail_fehler_code: ziel.code, grund: ziel.code };
    }

    const optionen = baueMailOptionen({
      from: fromObj,
      to: { address: zielAdresse },
      subject: betreff,
      html,
      text,
      autoSubmitted: 'auto-generated',
    });

    versandGestartet = true;
    const erg = await sendeMailEhrlich({
      supabase,
      ownerId,
      empfaenger: zielAdresse,
      kanal,
      optionen,
      zeitlimitMs: zeitlimit,
      transportOpts: ziel.opts,
      transportFabrik,
      logTag: `[system-mails] praxis:${ereignis}`,
      logger,
    });

    if (protokollOffen && prot.protokollId) {
      await schliesseMailVersandAb(supabase, {
        id: prot.protokollId,
        ownerId,
        status: zuProtokollStatus(erg.mail_status),
        fehlerCode: erg.mail_fehler_code || null,
      });
      protokollOffen = false;
    }
    return {
      gesendet: erg.mail_status === 'angenommen',
      mail_status: erg.mail_status,
      mail_fehler_code: erg.mail_fehler_code || null,
      protokoll_id: prot.protokollId,
    };
  } catch (e) {
    const code = normalisiereMailFehlerCode(e, 'VERSAND_FEHLER');
    logger?.error?.(`[system-mails] praxis:${ereignis}`, code);
    if (protokollOffen && prot.protokollId) {
      await schliesseMailVersandAb(supabase, {
        id: prot.protokollId,
        ownerId,
        status: versandGestartet ? 'unklar' : 'abgelehnt',
        fehlerCode: code,
      });
    }
    return { gesendet: false, mail_status: versandGestartet ? 'unklar' : 'nicht_gesendet', mail_fehler_code: code };
  }
}

/**
 * A5: Patienten-Terminbestätigung nach `accept-offer` oder `auto-approve`.
 * Neutrale Anrede („Guten Tag,“), nur Praxisname, Datum, Uhrzeit, Pufferhinweis, werbefreier Fuß (§ 7 UWG).
 * Auf der Kundenbox (`istKutu() === true`) wird kein Storno-Link ausgegeben (O-155), sondern ein Telefonhinweis.
 * @param {{
 *   supabase: any,
 *   ownerId: string,
 *   ownerProfile?: { business_name?: string | null, email?: string | null } | null,
 *   patientEmail?: string | null,
 *   patientId?: string | null,
 *   requestId: string,
 *   datum?: string | null,
 *   uhrzeit?: string | null,
 *   quelle?: 'angebot' | 'auto',
 *   tokenSecret?: string,
 *   env?: Record<string, any>,
 *   kutu?: () => boolean,
 *   lookup?: any,
 *   transportFabrik?: any,
 *   logger?: { error?: (...args: unknown[]) => void },
 * }} opt
 */
export async function sendePatientTerminBestaetigung({
  supabase,
  ownerId,
  ownerProfile,
  patientEmail,
  patientId,
  requestId,
  datum = null,
  uhrzeit = null,
  quelle = 'angebot',
  tokenSecret,
  env = process.env,
  kutu = istKutu,
  lookup = dns.promises.lookup,
  transportFabrik,
  logger = console,
}) {
  if (!istGueltigeEinzelEmail(patientEmail)) {
    return { gesendet: false, mail_status: 'keine_adresse', grund: 'KEINE_GUELTIGE_ADRESSE' };
  }
  const zielAdresse = patientEmail.trim();
  const istBox = Boolean(kutu());
  const zeitlimit = Math.max(1, Number(env?.MAIL_SEND_TIMEOUT_MS) || MAIL_SEND_TIMEOUT_MS_DEFAULT);

  const kanal = await mailKanal({ supabase, ownerId, zweck: 'booking', env, kutu: istBox });
  if (kanal.fehler === 'PASSWORT_NICHT_LESBAR' || kanal.weg !== 'smtp') {
    return {
      gesendet: false,
      mail_status: 'nicht_eingerichtet',
      grund: kanal.fehler || 'NICHT_EINGERICHTET',
    };
  }

  const praxisName = bereinigeAbsenderName(ownerProfile?.business_name) || 'Ihre Praxis';
  const dStr = datumDe(datum);
  const uStr = uhrzeitDe(uhrzeit);
  const betreff = mailBetreff(`Terminbestätigung – ${praxisName}`);
  /** @type {Array<{ label: string, wert: string }>} */
  const boxZeilen = [];
  if (dStr) boxZeilen.push({ label: 'Datum', wert: dStr });
  if (uStr) boxZeilen.push({ label: 'Uhrzeit', wert: uStr });

  const secret = tokenSecret ?? env?.SUPABASE_SERVICE_ROLE_KEY ?? '';
  const aktionen = (!istBox && requestId && secret)
    ? [{
      label: 'Termin absagen',
      href: `${appBaseUrl()}/booking-request.html?cancel=${encodeURIComponent(requestId)}&token=${requestToken(secret, requestId, patientId || null)}`,
      stil: /** @type {'link'} */ ('link'),
    }]
    : [];

  const hinweis = istBox
    ? 'Die Uhrzeit ist ein Richtwert – bitte planen Sie 5–10 Minuten Puffer ein. Zum Ändern oder Absagen rufen Sie bitte die Praxis an.'
    : 'Die Uhrzeit ist ein Richtwert – bitte planen Sie 5–10 Minuten Puffer ein.';

  const { html, text } = renderePraxuraMail({
    praxis: praxisName,
    titel: 'Ihr Termin ist bestätigt',
    anrede: 'Guten Tag,',
    absaetze: [
      `Ihr Termin bei ${praxisName} ist bestätigt. Wir freuen uns auf Ihren Besuch.`,
    ],
    boxZeilen,
    aktionen,
    hinweis,
    werbefreierFuss: true,
  });

  const basisId = String(requestId || crypto.randomUUID()).replace(/[^A-Za-z0-9-]/g, '').slice(0, 36);
  const idempotenzSchluessel = `sys:pat:${quelle}:${basisId}`.slice(0, 128);

  const fromObj = baueFrom(kanal, praxisName, env);
  if (!fromObj) {
    return { gesendet: false, mail_status: 'nicht_eingerichtet', grund: 'ABSENDER_UNGUELTIG' };
  }

  const prot = await reserviereOptionalProtokoll(supabase, {
    ownerId,
    art: 'system_patient_bestaetigung',
    bezugId: requestId || null,
    idempotenzSchluessel,
    empfaenger: zielAdresse,
    betreff,
    text,
    html,
    dek: env?.DATA_ENCRYPTION_KEY,
    logger,
  });
  if (prot.skip) {
    return { gesendet: false, mail_status: prot.mailStatus || 'unklar', grund: prot.grund, protokoll_id: prot.protokollId };
  }

  let protokollOffen = Boolean(prot.protokollId);
  let versandGestartet = false;
  try {
    const ziel = await baueSichereSmtpOptionen(kanal, { kutu: istBox, lookup, zeitlimit });
    if (!ziel.ok) {
      if (protokollOffen && prot.protokollId) {
        await schliesseMailVersandAb(supabase, { id: prot.protokollId, ownerId, status: 'abgelehnt', fehlerCode: ziel.code });
        protokollOffen = false;
      }
      return { gesendet: false, mail_status: 'nicht_gesendet', mail_fehler_code: ziel.code, grund: ziel.code };
    }

    const replyTo = istGueltigeEinzelEmail(ownerProfile?.email) ? { address: ownerProfile.email.trim() } : undefined;
    const optionen = baueMailOptionen({
      from: fromObj,
      to: { address: zielAdresse },
      ...(replyTo ? { replyTo } : {}),
      subject: betreff,
      html,
      text,
      autoSubmitted: 'auto-generated',
    });

    versandGestartet = true;
    const erg = await sendeMailEhrlich({
      supabase,
      ownerId,
      empfaenger: zielAdresse,
      kanal,
      optionen,
      zeitlimitMs: zeitlimit,
      transportOpts: ziel.opts,
      transportFabrik,
      logTag: `[system-mails] patient:${quelle}`,
      logger,
    });

    if (protokollOffen && prot.protokollId) {
      await schliesseMailVersandAb(supabase, {
        id: prot.protokollId,
        ownerId,
        status: zuProtokollStatus(erg.mail_status),
        fehlerCode: erg.mail_fehler_code || null,
      });
      protokollOffen = false;
    }
    return {
      gesendet: erg.mail_status === 'angenommen',
      mail_status: erg.mail_status,
      mail_fehler_code: erg.mail_fehler_code || null,
      protokoll_id: prot.protokollId,
    };
  } catch (e) {
    const code = normalisiereMailFehlerCode(e, 'VERSAND_FEHLER');
    logger?.error?.(`[system-mails] patient:${quelle}`, code);
    if (protokollOffen && prot.protokollId) {
      await schliesseMailVersandAb(supabase, {
        id: prot.protokollId,
        ownerId,
        status: versandGestartet ? 'unklar' : 'abgelehnt',
        fehlerCode: code,
      });
    }
    return { gesendet: false, mail_status: versandGestartet ? 'unklar' : 'nicht_gesendet', mail_fehler_code: code };
  }
}

/**
 * A5: Automatische Eingangsbestätigung nach `POST /api/booking-request/create`.
 * STANDARDMÄSSIG AUS (`praxis_mailversand.eingangsbestaetigung_aktiv = false` + Kill-Switch `MAIL_EINGANGSBESTAETIGUNG_AUS=1`).
 * Strikt fail-closed:
 * - Prüft ausschließlich gegen bereits VOR der Anfrage bestehende `leads.email` derselben Praxis (`created_at < requestCreatedAt`).
 * - Atomare 24h-Limits über `public.reserviere_eingangsbestaetigung`: 1/(owner,empf), 3/empf (SaaS), 20/owner.
 * - Kein Formular-Freitext, kein Name, kein Link, kein Werbefooter (§ 7 UWG).
 * - `Auto-Submitted: auto-replied`, `X-Auto-Response-Suppress: All`, Self-Loop-Guard.
 * @param {{
 *   supabase: any,
 *   ownerId: string,
 *   ownerProfile?: { business_name?: string | null, email?: string | null } | null,
 *   requestId: string,
 *   requestCreatedAt?: string | null,
 *   eingereichteEmail?: string | null,
 *   env?: Record<string, any>,
 *   kutu?: () => boolean,
 *   lookup?: any,
 *   transportFabrik?: any,
 *   logger?: { error?: (...args: unknown[]) => void },
 * }} opt
 */
export async function sendeEingangsbestaetigung({
  supabase,
  ownerId,
  ownerProfile,
  requestId,
  requestCreatedAt,
  eingereichteEmail,
  env = process.env,
  kutu = istKutu,
  lookup = dns.promises.lookup,
  transportFabrik,
  logger = console,
}) {
  // 1. Globaler Kill-Switch
  if (String(env?.MAIL_EINGANGSBESTAETIGUNG_AUS || '') === '1') {
    return { gesendet: false, grund: 'KILL_SWITCH' };
  }
  // 2. Strenge Einzeladressen-Prüfung (kein CRLF, keine Mehrfachadresse, kein Wildcard-Steuerzeichen)
  if (!istGueltigeEinzelEmail(eingereichteEmail)) {
    return { gesendet: false, grund: 'KEINE_GUELTIGE_ADRESSE' };
  }
  if (!requestId || !requestCreatedAt) {
    return { gesendet: false, grund: 'FEHLENDER_ZEITSTEMPEL' };
  }

  // 3. DB-Schalter auf praxis_mailversand über bestehenden Helfer ladeMailEinstellung
  // (Default AUS; vor Live-Migration ohne Spalte `eingangsbestaetigung_aktiv` ebenfalls sicher `undefined !== true`).
  const einstellung = await ladeMailEinstellung(supabase, ownerId);
  if (einstellung?.eingangsbestaetigung_aktiv !== true) {
    return { gesendet: false, grund: 'DEAKTIVIERT' };
  }

  const istBox = Boolean(kutu());
  const zeitlimit = Math.max(1, Number(env?.MAIL_SEND_TIMEOUT_MS) || MAIL_SEND_TIMEOUT_MS_DEFAULT);

  // 4. Mailkanal prüfen (bei PASSWORT_NICHT_LESBAR kein stiller Rückfall auf zentrales Env-SMTP;
  // im SaaS Eingangsbestätigung ausschließlich über eigenes Praxis-Postfach `quelle === 'db'`, guvenlik S-76 A5-5).
  const kanal = await mailKanal({ supabase, ownerId, zweck: 'booking', env, kutu: istBox });
  if (kanal.fehler === 'PASSWORT_NICHT_LESBAR' || kanal.weg !== 'smtp') {
    return { gesendet: false, grund: kanal.fehler || 'NICHT_EINGERICHTET' };
  }
  if (!istBox && kanal.quelle !== 'db') {
    return { gesendet: false, grund: 'KEIN_PRAXIS_POSTFACH' };
  }

  const praxisName = bereinigeAbsenderName(ownerProfile?.business_name) || 'Ihre Praxis';
  const fromObj = baueFrom(kanal, praxisName, env);
  if (!fromObj) {
    return { gesendet: false, grund: 'ABSENDER_UNGUELTIG' };
  }

  // 5. Self-Loop-Guard (nie an eigene Praxis-, Kanal- oder Box-Env-SMTP_FROM-Adresse auto-antworten; Review A5 #4)
  const zielAdresse = eingereichteEmail.trim();
  const empfNorm = zielAdresse.toLowerCase();
  const eigeneAdressen = new Set(
    [ownerProfile?.email, kanal.absender, env?.SMTP_FROM, fromObj.address]
      .filter((a) => istGueltigeEinzelEmail(a))
      .map((a) => String(a).trim().toLowerCase()),
  );
  if (eigeneAdressen.has(empfNorm)) {
    return { gesendet: false, grund: 'EIGENADRESSE' };
  }

  // 6. Bestandsabgleich ausschließlich gegen vorab existierende `leads.email` dieser Praxis (legal-de & guvenlik S-76 A5-3)
  const { data: leads, error: leadsErr } = await supabase
    .from('leads')
    .select('email')
    .eq('owner_id', ownerId)
    .ilike('email', escapeLikeWildcards(empfNorm))
    .lt('created_at', requestCreatedAt)
    .limit(20);
  if (leadsErr || !Array.isArray(leads)) {
    return { gesendet: false, grund: 'BESTAND_PRUEFUNG_FEHLER' };
  }
  const istBestand = leads.some((r) => typeof r?.email === 'string' && r.email.trim().toLowerCase() === empfNorm);
  if (!istBestand) {
    return { gesendet: false, grund: 'KEIN_BESTANDSPATIENT' };
  }

  // 7. Neutraler, werbefreier Text ohne Namen, ohne Formular-Freitext, ohne Link (§ 7 UWG)
  const betreff = mailBetreff(`Eingangsbestätigung – ${praxisName}`);
  const { html, text } = renderePraxuraMail({
    praxis: praxisName,
    titel: 'Eingangsbestätigung',
    absaetze: [
      `Ihre Anfrage ist bei ${praxisName} eingegangen. Die Praxis meldet sich bei Ihnen.`,
      'Falls Sie keine Anfrage gestellt haben, ignorieren Sie diese Nachricht bitte.',
    ],
    werbefreierFuss: true,
  });

  // 8. Prüfwerte (fail-closed ohne gültigen 64-Hex DATA_ENCRYPTION_KEY)
  let pruefwerte;
  try {
    pruefwerte = baueMailPruefwerte({
      art: 'system_eingangsbestaetigung',
      bezugTyp: 'booking_request',
      bezugId: requestId,
      empfaenger: zielAdresse,
      betreff,
      text,
      html,
      dek: env?.DATA_ENCRYPTION_KEY,
    });
  } catch (e) {
    return { gesendet: false, grund: normalisiereMailFehlerCode(e, 'SCHLUESSEL_FEHLT') };
  }

  // 9. Atomare 24h-Cap-Prüfung & Reservierung (fail-closed bei fehlender RPC/Tabelle oder erreichtem Limit)
  const basisId = String(requestId).replace(/[^A-Za-z0-9-]/g, '').slice(0, 36);
  const idempotenzSchluessel = `sys:eingang:${basisId}`.slice(0, 128);
  let reserviert;
  try {
    reserviert = await reserviereEingangsbestaetigung(supabase, {
      ownerId,
      bezugId: requestId,
      idempotenzSchluessel,
      kanal: 'smtp',
      pruefwerte,
      saasLimit: !istBox,
    });
  } catch (e) {
    const code = normalisiereMailFehlerCode(e, 'PROTOKOLL_FEHLT');
    logger?.error?.('[system-mails] eingangsbestaetigung-rpc', code);
    return { gesendet: false, grund: code };
  }
  if (!reserviert.ok || !reserviert.protokollId) {
    return { gesendet: false, grund: reserviert.grund || 'LIMIT_ERREICHT', protokoll_id: reserviert.protokollId };
  }

  const protokollId = reserviert.protokollId;
  let protokollOffen = true;
  let versandGestartet = false;
  try {
    const ziel = await baueSichereSmtpOptionen(kanal, { kutu: istBox, lookup, zeitlimit });
    if (!ziel.ok) {
      await schliesseMailVersandAb(supabase, { id: protokollId, ownerId, status: 'abgelehnt', fehlerCode: ziel.code });
      protokollOffen = false;
      return { gesendet: false, mail_status: 'nicht_gesendet', grund: ziel.code, protokoll_id: protokollId };
    }

    const replyTo = istGueltigeEinzelEmail(ownerProfile?.email) ? { address: ownerProfile.email.trim() } : undefined;
    const optionen = baueMailOptionen({
      from: fromObj,
      to: { address: zielAdresse },
      ...(replyTo ? { replyTo } : {}),
      subject: betreff,
      html,
      text,
      autoSubmitted: 'auto-replied',
    });

    versandGestartet = true;
    const erg = await sendeMailEhrlich({
      supabase,
      ownerId,
      empfaenger: zielAdresse,
      kanal,
      optionen,
      zeitlimitMs: zeitlimit,
      transportOpts: ziel.opts,
      transportFabrik,
      logTag: '[system-mails] eingangsbestaetigung',
      logger,
    });

    await schliesseMailVersandAb(supabase, {
      id: protokollId,
      ownerId,
      status: zuProtokollStatus(erg.mail_status),
      fehlerCode: erg.mail_fehler_code || null,
    });
    protokollOffen = false;
    return {
      gesendet: erg.mail_status === 'angenommen',
      mail_status: erg.mail_status,
      mail_fehler_code: erg.mail_fehler_code || null,
      protokoll_id: protokollId,
    };
  } catch (e) {
    const code = normalisiereMailFehlerCode(e, 'VERSAND_FEHLER');
    logger?.error?.('[system-mails] eingangsbestaetigung', code);
    if (protokollOffen) {
      await schliesseMailVersandAb(supabase, {
        id: protokollId,
        ownerId,
        status: versandGestartet ? 'unklar' : 'abgelehnt',
        fehlerCode: code,
      });
    }
    return { gesendet: false, mail_status: versandGestartet ? 'unklar' : 'nicht_gesendet', grund: code, protokoll_id: protokollId };
  }
}
