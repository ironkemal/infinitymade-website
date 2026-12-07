// A4 Einheitlicher Mail-Sendeweg: POST /api/mail/senden
//
// Rahmen (Plan A4, db-ustasi, fonksiyon-ustasi, onprem O-244, guvenlik S-60):
// - Ein Weg für SaaS und Box über mailKanal({ zweck: 'dokument' }):
//     * Box: Praxis-SMTP (db oder Box-Env) mit requireTLS: true.
//     * SaaS: Praxis-SMTP (db, mit fail-closed SSRF/DNS-Pinning bei Custom-Host) oder Gmail-OAuth der Praxis.
//     * Niemals zentrales Praxura-Env-SMTP für freie Mails (`!(kanal.quelle === 'env' && !kutu)`).
// - Praxis-SMTP zunächst nur für Inhaber (`role === 'owner' && userId === tenantId`, S-60).
// - Gmail im SaaS nutzergebunden (`req.auth.userId`).
// - Adressen als Objekte `{ name, address }`, strikte Ablehnung von Steuerzeichen (`[\x00-\x1f\x7f]`) und Mehrfachadressen.
// - Atomare Protokoll-Reservierung in `mail_versandprotokoll` (`in_arbeit -> angenommen | abgelehnt | unklar`),
//   ohne Klartext-Adresse/Betreff/Text. Abbruch/Timeout = `unklar`, niemals automatisches Retry.
// - Keine Schreibzugriffe auf `email_logs` (Altbestände bleiben lesbar).

import express from 'express';
import dns from 'node:dns';
import rateLimit from 'express-rate-limit';
import { requireAuth } from '../ai/auth.js';
import { istKutu } from '../lib/dagitim.js';
import {
  createSMTPTransport, mailKanal, transportFabrikFuer, meldeVerbindungsfehler,
  fehlerHinweis, mitTimeout, istUnklarerMailFehler, normalisiereMailFehlerCode,
  baueSichereSmtpOptionen, MAIL_SEND_TIMEOUT_MS_DEFAULT,
} from '../lib/mail.js';
import { baueMailOptionen } from '../lib/mail-vorlage.js';
import { sendeUeberGmail } from '../lib/gmail-senden.js';
import { pruefeSignatur, mailMitSignatur } from '../lib/mail-signatur.js';
import { baueMailPruefwerte, reserviereMailVersand, schliesseMailVersandAb, IDEMPOTENZ_RE } from '../lib/mail-protokoll.js';

const CTRL_RE = /[\x00-\x1f\x7f]/;
const SINGLE_EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;
const NAME_FORBIDDEN_RE = /[<>"',;]/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ERLAUBTE_ARTEN = new Set(['frei']);
const ERLAUBTE_BEZUEGE = new Set(['booking_request', 'booking', 'lead', 'invoice', 'therapiebericht']);

/**
 * Strenge Eingabeprüfung für POST /api/mail/senden.
 * @param {any} body
 */
export function pruefeMailSendenEingabe(body = {}) {
  const toEmailRaw = typeof body.to_email === 'string' ? body.to_email : '';
  if (CTRL_RE.test(toEmailRaw)) return { fehler: 'Ungültige Empfängeradresse.' };
  const to_email = toEmailRaw.trim();
  if (!to_email || to_email.length > 254 || !SINGLE_EMAIL_RE.test(to_email)) {
    return { fehler: 'Bitte genau eine gültige E-Mail-Adresse eingeben.' };
  }

  const toNameRaw = body.to_name == null ? '' : String(body.to_name);
  if (CTRL_RE.test(toNameRaw) || NAME_FORBIDDEN_RE.test(toNameRaw)) {
    return { fehler: 'Ungültige Zeichen im Empfängernamen.' };
  }
  const to_name = toNameRaw.trim().slice(0, 120);

  const subjectRaw = typeof body.subject === 'string' ? body.subject : '';
  if (CTRL_RE.test(subjectRaw)) return { fehler: 'Ungültige Zeichen im Betreff.' };
  const subject = subjectRaw.trim();
  if (!subject || subject.length > 300) return { fehler: 'Bitte einen Betreff eingeben (max. 300 Zeichen).' };

  const textRaw = typeof body.body === 'string' ? body.body : '';
  if (!textRaw.trim() || textRaw.length > 50000) return { fehler: 'Bitte einen Nachrichtentext eingeben (max. 50.000 Zeichen).' };

  const senderNameRaw = body.sender_name == null ? '' : String(body.sender_name);
  if (CTRL_RE.test(senderNameRaw)) return { fehler: 'Ungültige Zeichen im Absendernamen.' };
  const sender_name = senderNameRaw.trim().slice(0, 120);

  if (body.signatur !== undefined && body.signatur !== null && !pruefeSignatur(body.signatur)) {
    return { fehler: 'Ungültige Fußzeile/Signatur.' };
  }

  const keyRaw = typeof body.idempotenz_schluessel === 'string' ? body.idempotenz_schluessel.trim() : '';
  if (CTRL_RE.test(keyRaw) || !IDEMPOTENZ_RE.test(keyRaw)) {
    return { fehler: 'Ungültiger Versand-Schlüssel (idempotenz_schluessel).' };
  }

  const art = body.art ? String(body.art) : 'frei';
  if (!ERLAUBTE_ARTEN.has(art)) return { fehler: 'Unbekannte Versandart.' };

  const bezug_typ = body.bezug_typ ? String(body.bezug_typ) : null;
  const bezug_id = body.bezug_id ? String(body.bezug_id) : null;
  if ((bezug_typ === null) !== (bezug_id === null)) return { fehler: 'Bezug unvollständig.' };
  if (bezug_typ && (!ERLAUBTE_BEZUEGE.has(bezug_typ) || !UUID_RE.test(String(bezug_id)))) {
    return { fehler: 'Ungültiger Bezug.' };
  }

  return {
    werte: {
      to_email, to_name, subject, body: textRaw, sender_name,
      signatur: body.signatur || null,
      idempotenz_schluessel: keyRaw,
      art, bezug_typ, bezug_id,
    },
  };
}

/**
 * Antwort aus einer bereits gespeicherten Protokollzeile (Doppelklick ohne Zweitversand).
 * @param {any} zeile
 */
function antwortAusProtokoll(zeile) {
  const st = zeile?.status;
  if (st === 'angenommen') {
    return { http: 200, body: { ok: true, duplikat: true, mail_status: 'angenommen', kanal: zeile.kanal, protokoll_id: zeile.id } };
  }
  if (st === 'unklar') {
    return {
      http: 502,
      body: {
        ok: false, duplikat: true,
        error: 'Versand unklar — bitte zuerst im Postausgang prüfen, bevor Sie mit einem neuen Versuch erneut senden.',
        code: 'VERSAND_UNKLAR',
        mail_status: 'unklar',
        mail_fehler_code: zeile.fehler_code || 'ETIMEDOUT',
        kanal: zeile.kanal,
        protokoll_id: zeile.id,
      },
    };
  }
  return {
    http: 502,
    body: {
      ok: false, duplikat: true,
      error: fehlerHinweis(zeile?.fehler_code, null).meldung,
      code: 'VERSAND_FEHLER',
      mail_status: 'nicht_gesendet',
      mail_fehler_code: zeile?.fehler_code || 'VERSAND_FEHLER',
      kanal: zeile?.kanal || null,
      protokoll_id: zeile?.id || null,
    },
  };
}

/**
 * @param {{ supabase: any, transportFabrik?: any, env?: any, kutu?: () => boolean, gmail?: any, lookup?: any }} opt
 */
export function createMailSendenRouter({
  supabase,
  transportFabrik = createSMTPTransport,
  env = process.env,
  kutu = istKutu,
  gmail = null,
  lookup = dns.promises.lookup,
}) {
  const router = express.Router();

  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (/** @type {any} */ req) => /** @type {string} */ (req.auth?.tenantId || req.auth?.userId || req.ip),
    message: { error: 'Zu viele E-Mails in kurzer Zeit. Bitte kurz warten.', code: 'RATE_LIMIT' },
  });

  router.post('/mail/senden', requireAuth, limiter, async (/** @type {any} */ req, /** @type {any} */ res) => {
    const { fehler, werte } = pruefeMailSendenEingabe(req.body);
    if (fehler) return res.status(400).json({ error: fehler, code: 'UNGUELTIGE_EINGABE' });

    const { tenantId, userId, role } = req.auth;
    const istInhaber = role === 'owner' && userId === tenantId;
    const istBox = Boolean(kutu());
    const zeitlimit = Math.max(1, Number(env?.MAIL_SEND_TIMEOUT_MS) || MAIL_SEND_TIMEOUT_MS_DEFAULT);
    const gmailZeitlimit = Math.max(1, Number(env?.MAIL_SEND_TIMEOUT_MS) || 20000);

    let protokollId = null;
    let protokollOffen = false;
    let versandGestartet = false;

    try {
      const kanal = await mailKanal({ supabase, ownerId: tenantId, zweck: 'dokument', env, kutu: istBox });

      // Defektes SMTP-Passwort darf im SaaS niemals still auf Gmail zurückfallen (Review #2).
      if (kanal.fehler === 'PASSWORT_NICHT_LESBAR') {
        return res.status(503).json({
          error: fehlerHinweis('PASSWORT_NICHT_LESBAR', kanal.preset).meldung,
          code: 'PASSWORT_NICHT_LESBAR',
          mail_status: 'nicht_eingerichtet',
          mail_fehler_code: 'PASSWORT_NICHT_LESBAR',
        });
      }

      // Freie Mails gehen NIEMALS über zentrales Praxura-Env-SMTP (O-216/O-233).
      const envImSaas = kanal.quelle === 'env' && !istBox;
      if (kanal.weg === 'kein' || envImSaas || (kanal.weg === 'gmail' && !gmail)) {
        const hinweis = kanal.fehler ? fehlerHinweis(kanal.fehler, kanal.preset).meldung : 'E-Mail-Versand ist nicht eingerichtet.';
        return res.status(503).json({
          error: hinweis,
          code: 'VERSAND_NICHT_EINGERICHTET',
          mail_status: 'nicht_eingerichtet',
          mail_fehler_code: kanal.fehler || null,
        });
      }

      // Praxis-SMTP zunächst streng nur für Inhaber (Plan Voreinstellung #1, S-60).
      if (kanal.weg === 'smtp' && !istInhaber) {
        return res.status(403).json({
          error: 'Der direkte Versand über das Praxis-Postfach ist derzeit nur für Praxisinhaber freigeschaltet.',
          code: 'NUR_INHABER',
          mail_status: 'nicht_eingerichtet',
        });
      }

      // Bei Mitarbeitern im SaaS (eigenes Gmail) Schlüssel mit Nutzer-Präfix trennen, damit kein Orakel/Kollision mit Owner-Zeilen entsteht (S-60).
      const effektiverSchluessel = istInhaber
        ? werte.idempotenz_schluessel
        : `u_${String(userId).replace(/[^A-Za-z0-9-]/g, '').slice(0, 36)}_${werte.idempotenz_schluessel}`.slice(0, 128);

      const { text, html } = mailMitSignatur(werte.body, werte.signatur);
      const pruefwerte = baueMailPruefwerte({
        art: werte.art,
        bezugTyp: werte.bezug_typ,
        bezugId: werte.bezug_id,
        empfaenger: werte.to_email,
        betreff: werte.subject,
        text,
        html: html || null,
        dek: env?.DATA_ENCRYPTION_KEY,
      });

      const reserviert = await reserviereMailVersand(supabase, {
        ownerId: tenantId,
        createdBy: userId,
        art: werte.art,
        bezugTyp: werte.bezug_typ,
        bezugId: werte.bezug_id,
        idempotenzSchluessel: effektiverSchluessel,
        kanal: kanal.weg,
        pruefwerte,
      });

      if (reserviert.konflikt === 'IDEMPOTENZ_KONFLIKT') {
        return res.status(409).json({
          error: 'Dieser Versand-Schlüssel wurde bereits für einen anderen Inhalt verwendet.',
          code: 'IDEMPOTENZ_KONFLIKT',
        });
      }
      if (reserviert.konflikt === 'VERSAND_LAEUFT') {
        return res.status(409).json({
          error: 'Diese E-Mail wird gerade bereits versendet.',
          code: 'VERSAND_LAEUFT',
          mail_status: 'unklar',
        });
      }
      if (reserviert.duplikat) {
        const gespeicherte = antwortAusProtokoll(reserviert.zeile);
        return res.status(gespeicherte.http).json(gespeicherte.body);
      }

      protokollId = reserviert.zeile.id;
      protokollOffen = true;

      // ── Versandweg 1: Praxis-SMTP (Box oder SaaS mit eigenem Postfach) ──
      if (kanal.weg === 'smtp') {
        const ziel = await baueSichereSmtpOptionen(kanal, { kutu: istBox, lookup, zeitlimit });
        if (!ziel.ok) {
          await schliesseMailVersandAb(supabase, { id: protokollId, ownerId: tenantId, status: 'abgelehnt', fehlerCode: ziel.code });
          protokollOffen = false;
          return res.status(502).json({
            error: ziel.code === 'ZIEL_GESPERRT'
              ? 'Der eingetragene Mailserver verweist auf eine nicht zulässige Adresse.'
              : fehlerHinweis('EDNS', kanal.preset).meldung,
            code: 'VERSAND_FEHLER',
            mail_status: 'nicht_gesendet',
            mail_fehler_code: ziel.code,
            protokoll_id: protokollId,
          });
        }

        const { data: prof } = await supabase.from('profiles').select('business_name, email').eq('id', tenantId).maybeSingle();
        const absenderName = String(werte.sender_name || prof?.business_name || '')
          .replace(/[\x00-\x1f\x7f<>"',;]/g, '')
          .trim()
          .slice(0, 120);
        const fromWert = kanal.absender
          ? { name: absenderName, address: kanal.absender }
          : kanal.from(absenderName);
        const toWert = werte.to_name
          ? { name: werte.to_name, address: werte.to_email }
          : { address: werte.to_email };
        const replyToWert = prof?.email && SINGLE_EMAIL_RE.test(prof.email) ? { address: prof.email } : undefined;

        const optionen = baueMailOptionen({
          from: fromWert,
          to: toWert,
          ...(replyToWert ? { replyTo: replyToWert } : {}),
          subject: werte.subject,
          text,
          ...(html ? { html } : {}),
          autoSubmitted: false,
        });

        const fabrik = transportFabrikFuer(kanal, transportFabrik);
        /** @type {any} */
        let tr = null;
        try {
          tr = fabrik(ziel.opts);
          versandGestartet = true;
          await mitTimeout(Promise.resolve().then(() => tr.sendMail(optionen)), zeitlimit);
          await schliesseMailVersandAb(supabase, { id: protokollId, ownerId: tenantId, status: 'angenommen', fehlerCode: null });
          protokollOffen = false;
          return res.json({ ok: true, mail_status: 'angenommen', kanal: 'smtp', protokoll_id: protokollId });
        } catch (e) {
          const code = normalisiereMailFehlerCode(e, 'VERSAND_FEHLER');
          console.error('[mail/senden] smtp', code, (/** @type {any} */ (e))?.responseCode || '');
          await meldeVerbindungsfehler(supabase, tenantId, kanal, { code });
          if (istUnklarerMailFehler(e)) {
            await schliesseMailVersandAb(supabase, { id: protokollId, ownerId: tenantId, status: 'unklar', fehlerCode: code });
            protokollOffen = false;
            return res.status(502).json({
              error: 'Versand unklar — bitte zuerst im Postausgang prüfen, bevor Sie erneut senden.',
              code: 'VERSAND_UNKLAR',
              mail_status: 'unklar',
              mail_fehler_code: code,
              protokoll_id: protokollId,
            });
          }
          await schliesseMailVersandAb(supabase, { id: protokollId, ownerId: tenantId, status: 'abgelehnt', fehlerCode: code });
          protokollOffen = false;
          const info = fehlerHinweis(code, kanal.preset);
          return res.status(502).json({
            error: info.hinweis ? `${info.meldung} ${info.hinweis}` : info.meldung,
            code: 'VERSAND_FEHLER',
            mail_status: 'nicht_gesendet',
            mail_fehler_code: code,
            protokoll_id: protokollId,
          });
        } finally {
          try { tr?.close?.(); } catch { /* Socket bereits geschlossen */ }
        }
      }

      // ── Versandweg 2: Gmail-OAuth im SaaS (nutzergebunden) ──
      try {
        const gmailAn = werte.to_email;
        versandGestartet = true;
        const { messageId } = await mitTimeout(sendeUeberGmail({
          supabase,
          ...gmail,
          userId,
          to: gmailAn,
          subject: werte.subject,
          text,
          html: html || null,
          senderName: werte.sender_name || null,
        }), gmailZeitlimit);
        await schliesseMailVersandAb(supabase, { id: protokollId, ownerId: tenantId, status: 'angenommen', fehlerCode: null });
        protokollOffen = false;
        return res.json({ ok: true, mail_status: 'angenommen', kanal: 'gmail', messageId, protokoll_id: protokollId });
      } catch (e) {
        const code = normalisiereMailFehlerCode(e, 'GMAIL_FEHLER');
        console.error('[mail/senden] gmail', code);
        if (code === 'GMAIL_NICHT_VERBUNDEN' || code === 'gmail_reauth_required') {
          await schliesseMailVersandAb(supabase, { id: protokollId, ownerId: tenantId, status: 'abgelehnt', fehlerCode: code });
          protokollOffen = false;
          return res.status(409).json({
            error: code === 'gmail_reauth_required'
              ? 'Die Gmail-Verbindung ist abgelaufen — bitte unter Einstellungen → E-Mail-Versand neu verbinden.'
              : 'Gmail ist nicht verbunden. Bitte unter Einstellungen → E-Mail-Versand verbinden.',
            code,
            mail_status: 'nicht_eingerichtet',
            mail_fehler_code: code,
            protokoll_id: protokollId,
          });
        }
        if (istUnklarerMailFehler(e)) {
          await schliesseMailVersandAb(supabase, { id: protokollId, ownerId: tenantId, status: 'unklar', fehlerCode: code });
          protokollOffen = false;
          return res.status(502).json({
            error: 'Versand unklar — bitte zuerst im Postausgang prüfen, bevor Sie erneut senden.',
            code: 'VERSAND_UNKLAR',
            mail_status: 'unklar',
            mail_fehler_code: code,
            protokoll_id: protokollId,
          });
        }
        await schliesseMailVersandAb(supabase, { id: protokollId, ownerId: tenantId, status: 'abgelehnt', fehlerCode: code });
        protokollOffen = false;
        return res.status(502).json({
          error: 'Die E-Mail konnte über Gmail nicht versendet werden.',
          code: 'VERSAND_FEHLER',
          mail_status: 'nicht_gesendet',
          mail_fehler_code: code,
          protokoll_id: protokollId,
        });
      }
    } catch (e) {
      const code = normalisiereMailFehlerCode(e, 'VERSAND_FEHLER');
      console.error('[mail/senden]', code);
      if (protokollId && protokollOffen) {
        try {
          await schliesseMailVersandAb(supabase, {
            id: protokollId,
            ownerId: tenantId,
            status: versandGestartet ? 'unklar' : 'abgelehnt',
            fehlerCode: code,
          });
        } catch (abschlussErr) {
          console.error('[mail/senden] protokoll-abschluss', normalisiereMailFehlerCode(abschlussErr, 'DB_FEHLER'));
        }
      }
      if ((/** @type {any} */ (e))?.status === 503) {
        return res.status(503).json({ error: (/** @type {any} */ (e)).message, code });
      }
      return res.status(500).json({ error: 'E-Mail konnte nicht verarbeitet werden.', code: 'VERSAND_FEHLER' });
    }
  });

  return router;
}
