import { mailMitSignatur, pruefeSignatur } from './lib/mail-signatur.js';
import { normalisiereTelefon } from './lib/telefon.js';
import { findePatientPerTelefon } from './lib/patient-per-telefon.js';
// Sentry MUST be initialised before any other import so it can instrument them.
import './instrument.js';
import * as Sentry from '@sentry/node';

import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';
import { google } from 'googleapis';
import { createAiRouter } from './ai/router.js';
import billingAbrechnungRouter from './billing/api/abrechnung.routes.js';
import billingMahnwesenRouter from './billing/api/mahnwesen.routes.js';
import { createBookingsFromRequestFactory } from './booking/from-request.js';
import { folgeterminePruefen } from './booking/folgetermine.js';
import { leadAusAnfrage, findeLeadNachNameGeburt, leadAlsGebuchtMarkieren, vorhandeneAkte, akteNachAnnahme } from './booking/lead-aus-anfrage.js';
import { cancelRequestBookings, ladeStornoVorschau } from './booking/cancel-request.js';
import { requestToken, tokenMatches, toPublicStatus, angebotToken, angebotOffen } from './booking/status.js';
import { anfrageCommit } from './booking/anfrage-commit.js';
import { escHtml, mailBetreff } from './booking/html-escape.js';
import { leistungenEinmalig } from './lib/leistungen-einmalig.js';
import { pruefeWidgetAnfrage, pruefeOeffentlichePatientAngaben, pruefeKontaktNeuePerson, baueWidgetNotiz } from './booking/widget-guards.js';
import { checkHoneypot, validateService, validateOwnerProfile, validateTherapist, validateLead, validatePatient, sitzungszahlGueltig } from './booking/public-guards.js';
import { meetErlaubt } from './booking/meet-regel.js';
import { validateAuthenticatedService, validateExistingBookingTherapist } from './booking/auth-guards.js';
import { serienDaten, isValidCalendarDate, isStrictInteger, kiHinweisFuerSerie } from './booking/series.js';
import { slotParameter } from './booking/slot-parameter.js';
import { patientenNameMuster } from './booking/patienten-namensabgleich.js';
import { pruefeAnfrageDokument, anfrageDokumentPfad, DOKUMENT_BUCKET } from './booking/anfrage-dokument.js';
import billingAusfallRouter from './billing/api/ausfall.routes.js';
import { createDatevRouter } from './billing/api/datev.routes.js';
import billingStatistikRouter from './billing/api/statistik.routes.js';
import verordnungStatusRouter from './billing/api/verordnung-status.routes.js';
import zuzahlungRouter from './billing/api/zuzahlung.routes.js';
import rechnungZahlungRouter from './billing/api/rechnung-zahlung.routes.js';
import wartelisteRouter from './billing/api/warteliste.routes.js';
import setupRouter from './setup/router.js';
import mitarbeiterZugangRouter from './routes/mitarbeiter-zugang.js';
import { createEntitlementsRouter } from './routes/entitlements.js';
import { createPaket302Gate } from './lib/paket302.js';
import { createExternGate } from './billing/utils/extern-betrieb.js';
import { createExternAbgerechnetRouter } from './billing/api/extern-abgerechnet.routes.js';
import { createOffenePostenRouter } from './billing/api/offene-posten.routes.js';
import { createNurLesenGate, createKutuNurLesenGate } from './lib/nur-lesen.js';
import { berlinOffsetMin, berlinLocalToUTC, berlinHeute } from './lib/berlin-tag.js';
import { abgeleiteterBeginn, ohneAbgeleitetenBeginn, pruefeMitBeginn } from './lib/behandlungsbeginn.js';
import dsgvoRouter from './routes/dsgvo.js';
import praxisExportRouter from './routes/praxis-export.js';
import { createUeberRouter } from './routes/ueber.js';
import { createDesignRouter } from './routes/design.js';
import { createManifestRouter } from './routes/manifest.js';
import { createDokumentMailRouter } from './routes/dokument-mail.js';
import { createSondertagMitteilungRouter } from './routes/sondertag-mitteilung.js';
import { createAusfallMeldenRouter } from './routes/ausfall-melden.js';
import { createMailversandRouter } from './routes/mailversand.js';
import { createMailSendenRouter } from './routes/mail-senden.js';
import { createFormularSignierenRouter } from './routes/formular-signieren.js';
import { createVerordnungScanRouter } from './routes/verordnung-scan.js';
import { createCockpitRouter } from './routes/cockpit.js';
import { haengeKundenbereichEin } from './routes/kundenbereich.js';
import { createSupportRouter } from './routes/support.js';
import { istKutu, appBaseUrl, praxisNurLesen } from './lib/dagitim.js';
import { mailEntwurfStattVersand, entwurfBestaetigt, entwurfAbgelehnt, entwurfGegenangebot, entwurfNachricht } from './lib/mail-entwurf.js';
import { sendePraxisHinweis, sendePatientTerminBestaetigung, sendeEingangsbestaetigung, stornoSchluesselZusatz } from './lib/system-mails.js';
import { hinweiseFuerPatch, pruefeAltsystemVermerk } from './lib/altsystem-vermerk.js';
import { heilmittelPositionAufloesen, ersatzBereichLaden, ergoSperreBeimSpeichern, kostentraegerIkAufloesen, kartenIkNormalisieren, artFelderAusRezept, rezeptartWechselPruefen, bgFelderAusRezept, bgAenderungGesperrt, entlassFelderAusRezept, therapieBereichAusRezept, ermittleGueltigBis, behandlungsbeginnFuerPatch, rezeptTypFuerPatch, entwurfStand, pruefungNachArt, standVeraltet } from './lib/rezept-felder.js';
import { speichereBlankoHeilmittel } from './lib/blanko-heilmittel.js';
import { leseTherapieplan, speichereTherapieplan } from './lib/blanko-plan.js';
import { istPraxisPfad } from './lib/storage-pfad.js';
import { validiereBarcodeErfassung, computedMitErfassung } from './lib/rezept-erfassung.js';
import { statusAusAbrechnungStatus } from './billing/utils/einreichbar.js';
import { requireAuth as requireAuthAI } from './ai/auth.js';
import { createAnalyseStand, createGruppenabschluss, createGruppenruecknahme, createSitzungsabschluss, createSitzungsruecknahme } from './booking/sitzung-abschliessen.js';
import { fetchWithTimeout } from './lib/fetch-with-timeout.js';
import { sendeUeberGmail } from './lib/gmail-senden.js';
import { startWarnungen } from './lib/start-pruefungen.js';
import { anmeldungFrisch, REAUTH_MINUTEN } from './lib/frische-anmeldung.js';
import { createAiConfig } from './ai/ki-config.js';
import { pruefeHeilmittelItems } from './lib/heilmittel-items-pruefen.js';
import { pruefeSchienenEingabe, istFehlendeSchienenSpalte, istFestschreibungSchienenFehler } from './lib/ergo-schiene.js';
import { itemsMitDeckel, itemsNachAenderung, mengenDeckel } from './lib/mengendeckel.js';
import { speichereFrequenzAenderung } from './lib/frequenz-aenderung.js';
import { bestaetigeMenge, mitGespeicherterBestaetigung, passeAnTermineAn, rechneMengeNeu } from './lib/mengen-klaerung.js';
import { ladeKimlik } from './merkez-istemci/kimlik.js';
import { erzeugeLizenzDienst, starteLizenzJob } from './merkez-istemci/lizenz.js';
import { createLizenzRouter, lizenzAnzeige } from './routes/lizenz.js';
import { run as rezeptNormalizeRun } from './ai/tasks/rezept-normalize.js';
import { run as seriesSchedulerRun } from './ai/tasks/series-scheduler.js';
import { validateRezept } from './ai/validators/validate.js';
import { rezeptEingabe } from './ai/validators/rezept-eingabe.js';
import { logCall as aiLogCall, hashRequest as aiHashRequest, safeAiError } from './ai/audit.js';
import { logAccess, accessLogger } from './_lib/access-log.js';
import { runMigrationsMitGeduld, migrationenLesen } from './db/migrate.js';
import { schemaZaehlerSetzen, schemaZaehlerLesen } from './setup/selbstpruefung.js';
import { createStatusRouter } from './routes/status.js';
import { standardPruefungen } from './lib/status.js';
import { fileURLToPath } from 'node:url';
import { dirname, join as pfadJoin } from 'node:path';
import crypto from 'crypto';
import { resolveOrCreateArzt } from './lib/arzt-registry.js';
import { normalisiereGeschlecht } from './lib/geschlecht.js';
import { mailKanal, speichereGmailMailversand, meldeVerbindungsfehler, sendeMailEhrlich, fehlerHinweis } from './lib/mail.js';
import { renderePraxuraMail, baueMailOptionen } from './lib/mail-vorlage.js';
import { terminPlanungHandler, planungLaden } from './booking/termin-planung.js';
import { abwesendAm, arbeitsfenster, terminPruefen } from './booking/termin-pruefung.js';
import { raumFelderFuerTermin } from './lib/raum-zuordnung.js';
import { raumLeistungenFelder, raumBuchungsFehler, raumNameFuerBuchung } from './lib/raum-automatik.js';
import { ladeStandortPlan, planErlaubt } from './lib/standort-plan-laden.js';
import { istAmStandort, standorteFuerTag } from './lib/standort-plan.js';
import { starteIpAbgleich } from './merkez-istemci/ip-abgleich.js';
import { starteFristen } from './dsgvo/fristen.js';
import { starteTerminerinnerung } from './lib/terminerinnerung-job.js'; import { anwesenheitStatus } from './lib/anwesenheit-status.js'; import { anwesenheitZiel, darfFremdStempeln } from './lib/anwesenheit-ziel.js';
import { korrekturPruefen, korrekturNotiz, pauseNachFortsetzen } from './lib/anwesenheit-korrektur.js'; import { mitarbeiterDarfStandort } from './lib/standort-zuordnung.js';
import { POW_FEHLERTEXT, powGeheimnis, powMax, pruefeLoesung, stelleAufgabe, verbraucheLoesung } from './lib/anfrage-pow.js';

dotenv.config();

const app = express();

// Trust proxy (Traefik) so rate-limit can read real client IP from X-Forwarded-For
app.set('trust proxy', 1);

// CORS: restrict browser callers to our own front-ends.
// Non-browser callers (no Origin header: server-to-server, curl, health checks)
// are allowed through.
const ALLOWED_ORIGINS = [
  'https://praxura.de',
  'https://www.praxura.de',
  'https://app.praxura.de',
  'https://admin.praxura.de',
  'https://infinitymade.de',
  'https://www.infinitymade.de',
  'https://app.infinitymade.de',
  'https://admin.infinitymade.de',
];
if (!istKutu() && process.env.COCKPIT_ORIGIN) {
  for (const rawOrigin of process.env.COCKPIT_ORIGIN.split(',')) {
    const trimmed = rawOrigin.trim();
    if (!trimmed) continue;
    const cockpitOrigin = new URL(trimmed);
    const isHttps = cockpitOrigin.protocol === 'https:';
    const isLocalhost = cockpitOrigin.protocol === 'http:' && cockpitOrigin.hostname === 'localhost';
    if (!isHttps && !isLocalhost) {
      throw new Error('COCKPIT_ORIGIN must use https:// or http://localhost');
    }
    if (!ALLOWED_ORIGINS.includes(cockpitOrigin.origin)) {
      ALLOWED_ORIGINS.push(cockpitOrigin.origin);
    }
  }
}
// O-105 (14.09.2026): on-prem-Kutu addiert ihre eigene Adresse — der Browser
// sendet den Origin-Header auch bei gleich-Origin-POST/PATCH/DELETE, ohne
// diese Zeile lehnt server.js jede Schreibaktion der eigenen Box ab. Auf SaaS
// ist SITE_URL nie gesetzt (/opt/calendar-api/.env.calendar), das Array bleibt
// dort byte-identisch — NICHT aus Bequemlichkeit auch auf dem SaaS-VPS setzen.
if (process.env.SITE_URL && process.env.SITE_URL.trim()) {
  const siteUrl = new URL(process.env.SITE_URL.trim());
  if (!['http:', 'https:'].includes(siteUrl.protocol)) throw new Error('SITE_URL must use HTTP or HTTPS');
  ALLOWED_ORIGINS.push(siteUrl.origin);
}
app.use(cors({
  origin: function (origin, callback) {
    if (!origin || ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
    callback(new Error('CORS: origin not allowed'));
  },
  credentials: true,
  // Dateiversionen-Download: der Browser soll den vom Server gesetzten Dateinamen lesen koennen.
  exposedHeaders: ['Content-Disposition'],
}));
app.disable('x-powered-by');
// Baseline security headers (dependency-free — helmet not installed). Traefik
// terminates TLS but injects no security headers, so set them here for every
// API response.
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});
// Kundenbereich (praxura.de/kundenbereich): nur Zentrale; steht vor den allgemeinen Parsern (eigene Grenzen, S-90).
if (!istKutu()) haengeKundenbereichEin(app);
// Reject oversized payloads early for all non-rezept routes (prevents memory exhaustion).
// 1. Scoped AI/OCR JSON Parser & Error Handler
const aiParser = express.json({ limit: '15mb' });
const aiErrorHandler = (err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ success: false, error: 'Ungültiges Datenformat' });
  }
  if (err.type === 'entity.too.large' || err.status === 413) {
    return res.status(413).json({ success: false, error: 'Datenmenge zu groß' });
  }
  if (err && err.status >= 400 && err.status < 500) {
    return res.status(400).json({ success: false, error: 'Ungültige Anfrage' });
  }
  next(err);
};

const handleAiParsing = (req, res, next) => {
  aiParser(req, res, (err) => {
    if (err) return aiErrorHandler(err, req, res, next);
    next();
  });
};

// 2. Default JSON Parser for everything else (billing, booking, etc.) + 6mb for formular-signieren
const defaultParser = express.json({ limit: '256kb' });
const signierenParser = express.json({ limit: '6mb' });
const anfrageDokumentParser = express.json({ limit: '8mb' });
const supportBoxParser = express.raw({ type: () => true, limit: '64kb' });

app.use((req, res, next) => {
  if (req.path === '/api/dokument/formular-signieren') {
    signierenParser(req, res, next);
  } else if (req.path === '/api/booking-request/create') {
    anfrageDokumentParser(req, res, next);
  } else if (req.path.toLowerCase().startsWith('/api/support/box')) {
    supportBoxParser(req, res, next);
  } else if (req.path.startsWith('/api/ai/') || req.path.startsWith('/api/rezept/')) {
    handleAiParsing(req, res, next);
  } else {
    defaultParser(req, res, next);
  }
});

// ============================================================================
// Rate limiters — public endpoint abuse koruması
// ============================================================================
// Public booking flow: agresif limit (anonim, IP bazlı)
const publicBookingLimiter = rateLimit({
  windowMs: 60 * 1000,        // 1 dakika
  limit: 20,                  // IP başına 20 istek/dakika
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Zu viele Anfragen. Bitte warten Sie eine Minute.' },
});

// Slot lookup: hafif (kullanıcı tıklayarak gezinebilir)
const slotsLookupLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,                  // IP başına 60 sorgu/dakika
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Zu viele Anfragen. Bitte warten Sie eine Minute.' },
});

// Verify-code (employee signup): brute-force koruma
const verifyCodeLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,   // 10 dakika
  limit: 5,                   // IP başına 5 deneme
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Zu viele Versuche. Bitte warten Sie 10 Minuten.' },
});

const bookingRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Zu viele Anfragen. Bitte warten Sie.' },
});
// Widget-Statusabfrage: Polling im Takt von Sekunden bis Minuten, aber nie ungebremst.
const bookingRequestStatusLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Zu viele Anfragen. Bitte warten Sie.' },
});
// Pro Praxis und 24 h; schuetzt die Praxis vor Flut durch gesammelte owner_ids (S-55).
const ANFRAGEN_TAGESDECKEL = 100;
// Anteil einer Adresse am Tagesdeckel je Praxis (Phase C5, 09.12.2026): eine einzelne IP kann die 100 Anfragen
// einer Praxis nicht allein aufbrauchen (vorher 10 je 15 Min = bis 960/Tag). Speicher wie die übrigen Limiter
// (je Prozess, nur im Arbeitsspeicher). PoW/Captcha gegen viele Adressen bleibt offen (S-06).
const ANFRAGEN_JE_ADRESSE_UND_PRAXIS = 8;
const bookingRequestAdresseLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  limit: ANFRAGEN_JE_ADRESSE_UND_PRAXIS,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (/** @type {any} */ req) => `${req.ip}|${String(req.body?.owner_id || '').slice(0, 64)}`,
  message: { error: 'Zu viele Anfragen. Bitte rufen Sie die Praxis an.' },
});
const bookingRequestApprovalLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Zu viele Anfragen.' },
});
const patientLookupLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Zu viele Anfragen. Bitte warten Sie 10 Minuten.' },
});

// Request logger — path only. Request bodies are deliberately NOT logged: they
// carry PHI (patient names, phone numbers, base64 Rezept images) and logging
// them violates DSGVO Art. 5(1)(f) once logs ship to disk/Sentry.
app.use((req, _res, next) => {
  if (req.path !== '/health') {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  }
  next();
});

// Supabase setup
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !supabaseKey) {
  console.error('FATAL: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set');
  process.exit(1);
}
// Google (Kalender-Sync + Gmail-Versand) ist OPTIONAL.
//
// Bis 11.09.2026 stand hier ein process.exit(1). In der Cloud war das richtig:
// dort sind die Schluessel immer gesetzt, und ein Fehlen bedeutet ein kaputtes
// Deployment. In einer Kundenbox bedeutet es etwas ganz anderes — die Praxis
// benutzt Google einfach nicht. Der harte Abbruch liess dort den gesamten
// Server in einer PM2-Neustartschleife haengen: kein Kalender, keine Rezepte,
// keine Abrechnung, wegen einer Zusatzfunktion. Beim ersten Lauf des
// On-Prem-Stacks genau so passiert.
//
// Gleiche Regel wie beim KI-Schluessel (Playbook K4): fehlt die Zutat, startet
// die Anwendung vollstaendig und nur DIESE Funktion bleibt still.
const GOOGLE_KONFIGURIERT = Boolean(
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URL
);
if (!GOOGLE_KONFIGURIERT) {
  console.warn('[google] GOOGLE_CLIENT_ID/SECRET/REDIRECT_URL nicht gesetzt — Kalender-Sync und Gmail-Versand sind deaktiviert. Alles Uebrige laeuft normal.');
}

// Feldverschluesselung der Patientendaten (icd10_enc / ocr_raw_enc) ist seit
// 30.09.2026 aufgegeben (Reform 3.12): Identitaets-/Klinikfelder bleiben Klartext
// (RLS + Verschluesselung at rest), der rohe OCR-Payload wird nicht mehr abgelegt.
// lib/phi-encrypt.js und die Schluessel-Selbstpruefung bleiben unangetastet.

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false },
  realtime: {
    transport: WebSocket
  }
});

// Google OAuth — factory: returns a NEW client per request to avoid token leak across concurrent users.
// The previous module-level singleton was a P0 race-condition: setCredentials() mutated shared state.
function newOAuthClient() {
  if (!GOOGLE_KONFIGURIERT) {
    // Wirft absichtlich: alle Aufrufer stehen entweder in einem try/catch oder
    // hinter einer vorgelagerten Pruefung (siehe /calendar/google-auth und
    // /gmail/connect). Still ein unbrauchbares Objekt zurueckzugeben waere
    // schlimmer — der Fehler traete dann irgendwo bei Google auf.
    throw new Error('Google ist auf diesem Server nicht eingerichtet');
  }
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URL
  );
}

// OAuth CSRF protection — per-user nonces, 10-minute TTL
const oauthNonces = new Map();
function createOAuthState(userId, flowType) {
  const nonce = crypto.randomBytes(16).toString('hex');
  oauthNonces.set(`${userId}:${flowType}`, { nonce, exp: Date.now() + 600_000 });
  return Buffer.from(JSON.stringify({ userId, flowType, nonce })).toString('base64url');
}
function verifyOAuthState(rawState) {
  try {
    const { userId, flowType, nonce } = JSON.parse(Buffer.from(rawState, 'base64url').toString());
    const key = `${userId}:${flowType}`;
    const stored = oauthNonces.get(key);
    if (!stored || stored.nonce !== nonce || Date.now() > stored.exp) return null;
    oauthNonces.delete(key);
    return { userId, flowType };
  } catch { return null; }
}

// Helpers
const BUSINESS_TZ = 'Europe/Berlin'; // All working_hours and date inputs are interpreted in this timezone


function timeToMins(t) {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}
function minsToTime(m) {
  const h = Math.floor(m / 60).toString().padStart(2, '0');
  const mm = (m % 60).toString().padStart(2, '0');
  return `${h}:${mm}`;
}

// Returns Berlin offset (in minutes east of UTC) for a given UTC instant.
// e.g. summer = 120 (CEST = UTC+2), winter = 60 (CET = UTC+1).
// berlinOffsetMin → lib/berlin-tag.js (10.12.2026, mit berlinLocalToUTC für die Anwesenheitskorrektur).

// Convert a UTC Date to minutes-since-midnight in Berlin local time (0..1439).
function utcToBerlinMinutes(utcDate) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: BUSINESS_TZ, hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(utcDate);
  const h = +parts.find(p => p.type === 'hour').value;
  const m = +parts.find(p => p.type === 'minute').value;
  return h * 60 + m;
}

// Day-of-week (0=Sun..6=Sat) for a Berlin calendar date string "YYYY-MM-DD".
function berlinDayOfWeek(dateStr) {
  const probe = new Date(`${dateStr}T12:00:00Z`); // noon UTC = afternoon Berlin, safe from DST edges
  const wd = new Intl.DateTimeFormat('en-US', { timeZone: BUSINESS_TZ, weekday: 'short' }).format(probe);
  return ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(wd);
}

// Returns UTC ISO bounds (start/end) covering the full Berlin calendar day "YYYY-MM-DD".
function berlinDayBoundsUTC(dateStr) {
  const noonUTC = new Date(`${dateStr}T12:00:00Z`);
  const offsetMin = berlinOffsetMin(noonUTC);
  const startMs = new Date(`${dateStr}T00:00:00Z`).getTime() - offsetMin * 60000;
  const endMs = startMs + 24 * 60 * 60 * 1000 - 1;
  return { start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString() };
}

// berlinLocalToUTC → lib/berlin-tag.js

function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().substring(0, 10);
}

// Deterministic recurring-date generator (no AI — same logic as /api/booking/batch-create).
// Only call this for unambiguous frequencies (daily / weekly-same-weekday); for anything
// requiring multiple distinct weekdays per week we don't have enough info to guess correctly.
function generateRecurringDates(startDate, recurrence, count) {
  const dates = [];
  if (recurrence === 'daily') {
    for (let i = 0; i < count; i++) dates.push(addDays(startDate, i));
  } else {
    const wd = berlinDayOfWeek(startDate);
    for (let i = 0; i < count; i++) dates.push(addDays(startDate, i * 7));
    void wd; // weekday is implicitly preserved by +7 day steps
  }
  return dates;
}

// --- ROUTES ---

// --- Health checks: Leben und Bereitschaft sind ZWEI Fragen ----------------
//
// Bis 04.09.2026 stand hier eine einzige Zeile: res.json({ status: 'ok' }) —
// sie prüfte nichts. Bei abgestürzter DB antwortete sie genauso fröhlich wie im
// Normalbetrieb. Damit war sie als Healthcheck wertlos: Docker, Watchtower und
// jeder Mensch, der sie aufrief, bekamen "ok" von einem kaputten Container.
//
// Warum getrennt:
//   /health        Lebt der Prozess? -> antwortet IMMER 200, solange Node läuft.
//                  Das ist die Frage des Docker-HEALTHCHECK und des CI-Smoke-Tests:
//                  "startet das Image mit seinem echten CMD überhaupt?" Genau diese
//                  Klasse ist hier zweimal in die Produktion gegangen (booking/ fehlte
//                  im Dockerfile 11.08.2026; SUPABASE_SERVICE_KEY-Tippfehler davor).
//                  Sie darf NICHT von der DB abhängen — sonst schlägt sie beim
//                  Smoke-Test mit Dummy-Credentials fehl und beim DB-Wackler würde
//                  ein gesunder Container neu gestartet.
//   /health/ready  Kann er arbeiten? -> prüft die DB, 200 oder 503.
//                  Das ist die Frage für On-Prem: die Box muss dem Betreiber sagen
//                  können, dass sie steht (RELEASE-STANDARD.md).
//
// Beide liegen unter / (nicht /api) und sind deshalb von aussen NICHT erreichbar:
// Traefik leitet nur PathPrefix(`/api`) hierher. Sie sind für Container und
// Diagnose da, nicht für Kunden.
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    version: process.env.IMAGE_VERSION || 'dev',
    uptime_s: Math.round(process.uptime())
  });
});

// Wird nach dem Migrationslauf (weiter unten, vor app.listen) gesetzt. Bleibt null,
// wenn alles glattging. Deklaration steht hier oben, weil die Middleware direkt
// darunter registriert werden MUSS — siehe dort.
let wartungsmodus = null;

app.get('/health/ready', async (req, res) => {
  const start = Date.now();

  // Wartungsmodus schlägt die DB-Prüfung: die Verbindung kann tadellos sein,
  // während das Schema halb aktuell ist. "ready" wäre dann eine Lüge.
  // (`wartungsmodus` wird weiter unten deklariert und erst beim Request gelesen.)
  if (wartungsmodus) {
    return res.status(503).json({ status: 'not_ready', grund: 'schema_migration', detail: wartungsmodus });
  }

  try {
    // Billigste erreichbare Abfrage: nur der Kopf, keine Zeilen, kein PHI.
    const probe = supabase.from('profiles').select('id', { head: true, count: 'planned' }).limit(1);
    // Ein hängender DB-Socket darf den Healthcheck nicht blockieren.
    const { error } = await Promise.race([
      probe,
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000))
    ]);
    if (error) throw error;
    res.json({ status: 'ready', db_ms: Date.now() - start });
  } catch (err) {
    res.status(503).json({
      status: 'not_ready',
      grund: 'datenbank',
      detail: err.message,
      db_ms: Date.now() - start
    });
  }
});

// Tiefer Box-Status (O-40, §6.5) — nur Box + Inhaber, Details in routes/status.js.
// Steht hier, vor Wartungsmodus-Middleware und accessLogger (Begründung dort).
{
  let imageMax = null;
  try {
    imageMax = migrationenLesen(pfadJoin(dirname(fileURLToPath(import.meta.url)), 'db', 'migrations'))
      .reduce((max, d) => (d.version > max ? d.version : max), '0000');
  } catch { /* unbekannt */ }
  const pruefBasis = standardPruefungen({ supabase });
  app.use('/api', createStatusRouter({
    pruefungen: () => ({
      ...pruefBasis,
      version: { version: process.env.IMAGE_VERSION || 'dev' },
      schema: { imageMax, wartung: wartungsmodus, zaehler: schemaZaehlerLesen() },
    }),
  }));
}

// App für Mitarbeiter (onprem O-214): Web-App-Manifest mit Praxisnamen, nur Box.
// Über der Wartungsmodus-Middleware — das Symbol auf dem Startbildschirm soll auch
// während einer Wartung seinen Namen behalten (Route liefert nie 5xx).
app.use('/api', createManifestRouter({ supabase }));

// Öffentliche Config — derselbe Vertrag wie api/config.js (Vercel, SaaS). Muss
// über der Wartungsmodus-Middleware stehen: ohne sie kann das Frontend nicht
// einmal den Supabase-Client aufbauen, also auch keine Wartungsmeldung zeigen.
// Trägt kein Geheimnis (anon-Key, Schutz kommt von RLS).
//
// Nur in der Box gefüllt: SUPABASE_PUBLIC_URL/SUPABASE_ANON_KEY sind bewusst
// ANDERE Variablen als das interne SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY
// weiter oben — jenes zeigt in der Box auf http://kong:8000 (nur im
// Docker-Netz erreichbar, siehe docker-compose.yml). Im SaaS ruft der Browser
// diese Route nie auf (dort bedient Vercels api/config.js dieselbe Rolle),
// leere Werte sind dort also harmlos.
//
// apiBase ist in der Box bewusst relativ ('/api') statt aus dem Host-Header
// abgeleitet — hinter Caddy wäre req.protocol ohne trust-proxy-Setup 'http',
// ein reflektierter Host-Header zudem eine unnötige Angriffsfläche
// (onprem-Review, O-01, 11.09.2026).
app.get('/api/config', (req, res) => {
  const aiCfg = createAiConfig();
  const diktat_verfuegbar = Boolean(aiCfg?.transcribeDeployment || process.env.DIKTAT_VERFUEGBAR || process.env.AI_MODEL_TRANSCRIBE);
  res.json({
    supabaseUrl: process.env.SUPABASE_PUBLIC_URL || '',
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || '',
    apiBase: process.env.PUBLIC_API_BASE || '/api',
    // Nicht an SETUP_TOKEN gekoppelt: der Token wird beim Einrichten
    // verbraucht/geloescht, SUPABASE_PUBLIC_URL bleibt die ganze Lebenszeit
    // der Box gesetzt — ohne sie startet die Box gar nicht (O-58 a,
    // onprem-Review 12.09.2026).
    istKutu: istKutu(),
    // telemetryEnabled (Ops #166, O-06, onprem-Review 17.09.2026): auf der
    // Box standardmaessig AUS (G4 — kein Telemetrie-Opt-out noetig, weil es
    // nie an ist). Setup-Wizard-Opt-in kommt in Faz 2.6, noch nicht gebaut —
    // bis dahin ist "aus" der sichere Default.
    telemetryEnabled: !istKutu(),
    diktat_verfuegbar
  });
});

// DSGVO Art. 32 access audit — auto-log every authenticated /api request.
// Anonymous endpoints (booking flow) log explicitly from their handlers.
// Wartungsmodus — MUSS vor allen Routen stehen.
//
// Erster Versuch stand am Dateiende, kurz vor app.listen(). Das war falsch: eine
// Middleware am Ende greift nur bei Anfragen, die KEINE Route getroffen haben.
// /api/booking/create waere also weitergelaufen — gegen ein halb migriertes Schema,
// also genau in dem Zustand, den der Wartungsmodus verhindern soll.
//
// Hier oben faengt sie alles ab. /health und /health/ready sind darueber registriert
// und bleiben erreichbar, damit die Box diagnostizierbar bleibt (K10: wir kommen
// nicht rein, der Betreiber muss uns das Diagnose-Paket schicken).
//
// Zweiter Sperrgrund seit Faz 2.2 dilim 2: "kurulum modu" (§5.6 — EIN
// Mechanismus, kein zweiter Zustand). Betrifft NUR die anonyme Patienten-
// Oberflaeche (Buchung) — Login/Dashboard bleiben offen, sonst waere §5.4/3
// ("echter Login nach der Einrichtung") gar nicht pruefbar. Caddy liefert die
// statischen Seiten (booking.html) unabhaengig davon aus; der erste fetch()
// darin trifft auf diese Sperre und zeigt einen Satz statt eines rohen
// Netzwerkfehlers (onprem-Konsultation, §7H "Dilim 2", 11.09.2026).
const OEFFENTLICHE_PATIENTEN_PFADE = new Set([
  '/api/booking/get-slots',
  '/api/booking/create',
  '/api/booking-request/create',
  '/api/booking-request/challenge',
  '/api/booking-request/cancel-preview',
  '/api/booking-request/cancel',
  '/api/booking-request/accept-offer',
  '/api/booking-request/status',
  '/api/booking-request/praxis',
  '/api/patients/lookup',
  '/api/services/public',
  '/api/team/public',
  '/api/verify-code',
]);

// Auf SaaS ist SETUP_TOKEN nie gesetzt (CLAUDE.md ⛔ SET ETME) — dann sofort
// false, KEINE Datenbankabfrage pro Anfrage. In der Box: 30s-Cache, weil
// sonst jede Buchungsseite eine zusaetzliche Query vor jeder echten Anfrage
// braeuchte. Fehler beim Lesen => wert bleibt `false` ("nicht in Einrichtung",
// also OFFEN) — bewusst fail-open: eine bereits fertig eingerichtete Box darf
// durch einen voruebergehenden DB-Hicks nicht ihre Buchungsseite verlieren.
let einrichtungCache = { wert: false, bis: 0 };
async function kutuInEinrichtung() {
  if (!process.env.SETUP_TOKEN) return false;
  const jetzt = Date.now();
  if (jetzt < einrichtungCache.bis) return einrichtungCache.wert;
  let wert = false;
  try {
    const { data, error } = await supabase.from('praxura_setup').select('abgeschlossen_am').eq('id', 1).maybeSingle();
    if (!error && data) wert = data.abgeschlossen_am === null;
  } catch { /* fail open — siehe Kommentar oben */ }
  einrichtungCache = { wert, bis: jetzt + 30_000 };
  return wert;
}

app.use(async (req, res, next) => {
  if (wartungsmodus) {
    return res.status(503).json({
      status: 'wartung',
      grund: 'schema_migration',
      fehler: wartungsmodus,
      hinweis: 'Die Datenbank konnte nicht aktualisiert werden. Bitte das Diagnose-Paket senden.'
    });
  }
  if (OEFFENTLICHE_PATIENTEN_PFADE.has(req.path) && await kutuInEinrichtung()) {
    return res.status(503).json({
      status: 'wartung',
      grund: 'einrichtung',
      hinweis: 'Diese Praxis richtet ihr System gerade ein. Bitte versuchen Sie es später erneut.'
    });
  }
  next();
});

app.use('/api', accessLogger(supabase));

// Nur-Lesen gekündigter Praxen (Melih 08.12.2026, lib/nur-lesen.js): schreibende Anfragen angemeldeter
// Konten einer gekündigten Praxis enden hier mit 403 PRAXIS_NUR_LESEN. Box: aus.
app.use('/api', createNurLesenGate({ supabase }));
// Box: Lesemodus nach Vertragsende (box_lizenz_status.modus = 'nur_lesen', Konsey 21.12.2026). SaaS: aus.
app.use('/api', createKutuNurLesenGate({ supabase }));

// Einrichtungsassistent (Faz 2.2) — NUR registriert, wenn SETUP_TOKEN gesetzt
// ist. Auf SaaS ist diese Variable nie gesetzt (CLAUDE.md ⛔ SET ETME), die
// Routen existieren dort dann schlicht nicht — das eigentliche Tor (O-62).
if (process.env.SETUP_TOKEN) {
  app.use('/api/setup', setupRouter);
}

// O-33 Schritt 4: Lizenzprüfer (nur Box; ohne eingebauten Lizenzschlüssel inaktiv = keine Grenze, wie bisher).
const lizenzDienst = erzeugeLizenzDienst({ supabase });

// Unified AI gateway (Phase 0). All Azure OpenAI traffic routes through here.
// Konsey 21.12.2026: Auf der Box übernimmt die signierte Lizenz (ki_aktiv) automatisch die Betreiber-Bereitschaft.
const kiConfigProvider = () => createAiConfig(process.env, {
  lizenzKiAktiv: istKutu() && lizenzDienst.aktiv ? Boolean(lizenzDienst.zustand().ki_aktiv) : false,
});
app.use('/api/ai', createAiRouter({ supabase, configProvider: kiConfigProvider }));

// § 302 SGB V Sammelabrechnung routes.
// createExternGate: Kassenabrechnung/Zuzahlung laut Praxiseinstellung in THEORG o. ä. (0181) — muss vor ALLEN /api/billing-Routern stehen.
app.use('/api/billing', createPaket302Gate({ supabase }), createExternGate({ supabase }), billingAbrechnungRouter);
app.use('/api/billing', createExternAbgerechnetRouter({ supabase }));
app.use('/api/billing', createOffenePostenRouter({ supabase }));

// Mahnwesen (dunning) routes.
app.use('/api/billing', billingMahnwesenRouter);

// Ausfallgebühr (no-show fee) routes.
app.use('/api/billing', billingAusfallRouter);
// DATEV-Buchungsstapel für den Steuerberater (O-215, 22.10.2026) — nur Inhaber, nur Datei.
app.use('/api/billing', createDatevRouter({ supabase }));

// Statistik / analytics routes.
app.use('/api/billing', billingStatistikRouter);

// Abrechnungsstatus einer Verordnung (Podologie) — Zustandsuebergaenge.
app.use('/api/billing', verordnungStatusRouter);

// Zuzahlung nachtraeglich korrigieren + Guthaben verrechnen.
app.use('/api/billing', zuzahlungRouter);

// Zahlungseingaenge auf Privatrechnungen (Gegenkonto, Teilzahlung, Ausbuchung).
app.use('/api/billing', rechnungZahlungRouter);

// Warteliste (Bekleme Listesi) routes.
app.use('/api/warteliste', wartelisteRouter);

// Mitarbeiter-Zugang (Erstanmeldung mit Einrichtungscode).
app.use('/api', mitarbeiterZugangRouter);
app.use('/api', createEntitlementsRouter({ supabase, lizenz: () => (istKutu() ? lizenzDienst.fuerEntitlements() : null), lizenzZustand: () => lizenzAnzeige(lizenzDienst.aktiv ? lizenzDienst.zustand() : null) }));
app.use('/api', createLizenzRouter({ dienst: lizenzDienst, supabase }));
app.use('/api', dsgvoRouter);
app.use('/api', praxisExportRouter);
// „Über diese Software" (O-178 / K2b.16): Version, Außenverbindungen, Lizenzen.
app.use('/api', createUeberRouter({ supabase }));
// Neues Design: Standard für alle, SaaS und Box (onprem O-245). Notschalter: DESIGN_NEU_AUS=1.
app.use('/api', createDesignRouter());
// Therapiebericht versenden (Mail verschlüsselt / Fax / Druck) — legal-de + onprem O-216, 22.10.2026.
app.use('/api', createDokumentMailRouter({ supabase, gmail: { newOAuthClient, fetchWithTimeout } }));
// Einstellungen → E-Mail-Versand (AUFTRAG-MAILVERSAND): Postfach der Praxis, nur Inhaber.
app.use('/api', createMailversandRouter({ supabase, googleVerfuegbar: GOOGLE_KONFIGURIERT }));
app.use('/api', createMailSendenRouter({ supabase, gmail: { newOAuthClient, fetchWithTimeout } }));
// M6b/S8: Terminabsage per Mail bei geschlossenem Sondertag — nie automatisch, Vorschau -> Freigabe -> Versand.
app.use('/api', createSondertagMitteilungRouter({ supabase, gmail: { newOAuthClient, fetchWithTimeout } }));
// Konsey 29.11.2026: Kurzfristigen Ausfall melden (Option B klein — technisch über DB-EXECUTE gesperrt bis RLS-Migration).
app.use('/api', createAusfallMeldenRouter({ supabase }));
app.use('/api', createFormularSignierenRouter({ supabase }));
app.use('/api', createVerordnungScanRouter({ supabase }));
// Praxura Cockpit (SaaS-only, niemals auf Kundenbox). Auth über separates Ops-Supabase.
if (!istKutu()) {
  app.use('/api/cockpit', createCockpitRouter({ supabase }));
}
// Hybrides Support-Ticket-System (SaaS zentral, Box per signiertem Relay).
app.use('/api/support', createSupportRouter({ supabase }));

// Beide mit dem Nutzer-JWT: RLS und auth.uid() gelten in der Datenbankfunktion.
const clientFuerToken = (/** @type {string} */ token) => createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { headers: { Authorization: `Bearer ${token}` } },
});
app.get('/api/booking/:id/analyse', requireAuthAI, createAnalyseStand({ clientFuerToken }));
app.post('/api/booking/:id/sitzung-abschliessen', requireAuthAI, createSitzungsabschluss({ clientFuerToken }));
app.post('/api/booking/:id/sitzung-zuruecknehmen', requireAuthAI, createSitzungsruecknahme({ clientFuerToken }));
app.post('/api/booking/:id/gruppe-abschliessen', requireAuthAI, createGruppenabschluss({ clientFuerToken }));
app.post('/api/booking/:id/gruppe-zuruecknehmen', requireAuthAI, createGruppenruecknahme({ clientFuerToken }));

// 1. Google OAuth Routes
app.get('/api/calendar/google-auth', requireAuthAI, (req, res) => {
  const userId = req.auth.userId;  // pin to authenticated user

  if (!GOOGLE_KONFIGURIERT) {
    return res.status(503).json({ error: 'Google ist auf diesem Server nicht eingerichtet.' });
  }
  const url = newOAuthClient().generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: [
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/calendar.readonly'
    ],
    state: createOAuthState(userId, 'calendar')
  });

  res.redirect(url);
});

app.get('/api/gmail/connect', requireAuthAI, (req, res) => {
  const userId = req.auth.userId;  // pin to authenticated user

  if (!GOOGLE_KONFIGURIERT) {
    return res.status(503).json({ error: 'Google ist auf diesem Server nicht eingerichtet.' });
  }
  const url = newOAuthClient().generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent select_account',
    scope: ['email', 'profile', 'openid', 'https://www.googleapis.com/auth/gmail.send'],
    // ?ziel=mailversand: aus Einstellungen → E-Mail-Versand gestartet → Rücksprung dorthin statt in den B2B-Bereich.
    state: createOAuthState(userId, req.query.ziel === 'mailversand' ? 'gmail_mailversand' : 'gmail')
  });

  res.redirect(url);
});

app.get('/api/calendar/google-callback', async (req, res) => {
  const { code, state: rawState } = req.query;
  if (!code) return res.status(400).json({ error: 'No code provided' });

  const verified = verifyOAuthState(rawState);
  if (!verified) {
    return res.redirect(`${appBaseUrl()}/dashboard.html?error=oauth_state_invalid`);
  }
  const { userId, flowType } = verified;

  try {
    const { tokens } = await newOAuthClient().getToken(code);

    if (flowType === 'gmail' || flowType === 'gmail_mailversand') {
      const uRes  = await fetchWithTimeout('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: 'Bearer ' + tokens.access_token }
      }, 10000);
      const uinfo = await uRes.json();
      if (!uinfo.email) throw new Error('No email from Google');

      const updateData = { b2b_from_email: uinfo.email };
      const { error } = await supabase.from('profiles').update(updateData).eq('id', userId);
      if (error) throw error;
      if (flowType === 'gmail_mailversand') {
        await speichereGmailMailversand({ supabase, ownerId: userId, email: uinfo.email, refreshToken: tokens.refresh_token });
      } else if (tokens.refresh_token) {
        await supabase.rpc('set_gmail_token', { p_user_id: userId, p_token: tokens.refresh_token });
      }

      const emailEnc = encodeURIComponent(uinfo.email);
      if (flowType === 'gmail_mailversand') {
        return res.redirect(`${appBaseUrl()}/dashboard.html?gmail_ok=1&gmail_email=${emailEnc}&mailversand=1`);
      }
      return res.redirect(`${appBaseUrl()}/dashboard.html?gmail_ok=1&gmail_email=${emailEnc}#b2b`);
    }

    const { error } = await supabase
      .from('calendar_integrations')
      .upsert({
        user_id: userId,
        provider: 'google',
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        updated_at: new Date().toISOString()
      }, { onConflict: 'user_id, provider' });
      
    if (error) throw error;
    
    res.redirect(`${appBaseUrl()}/dashboard.html#calendar?success=google_connected`);
  } catch (error) {
    console.error('OAuth callback error:', error);
    res.redirect(`${appBaseUrl()}/dashboard.html#calendar?error=google_failed`);
  }
});

app.post('/api/gmail/send', requireAuthAI, async (req, res) => {
  const userId = req.auth.userId;  // pin to authenticated user, never trust body
  const { to_email, to_name, subject, body, sender_name, signatur } = req.body;
  if (typeof body !== 'string' || body.length > 50000 || !to_email || !subject || !body || !pruefeSignatur(signatur)) return res.status(400).json({ error: 'Ungültige E-Mail oder Fußzeile' });
  try {
    const to = to_name ? `${to_name} <${to_email}>` : to_email;
    const { messageId } = await sendeUeberGmail({ supabase, newOAuthClient, fetchWithTimeout, userId, to, subject, ...mailMitSignatur(body, signatur), senderName: sender_name });
    res.json({ success: true, messageId });
  } catch (e) {
    // "Gmail token" wording is what the front-end matches to surface the reconnect toast.
    if (e.code === 'gmail_reauth_required') return res.status(401).json({ success: false, code: e.code, error: e.message });
    console.error('[gmail/send]', e.code || '', e.message);
    res.status(500).json({ success: false, error: e.message });
  }
});

// B-15/S-83 (08.12.2026): /api/apify/search entfernt — Lead-Suche über Apify eingestellt
// (nie Kundennutzen, Betreiberkosten ohne Rollenprüfung). Ärzte-Register bleibt (module/arzt-register.js).

// Slot-Raster: alle 15 Minuten. Vorher 30 — dadurch fiel nach einem 35-Min-Termin
// (09:00-09:35) der 09:30-Kandidat aus der Ueberlappungspruefung und der naechste
// Vorschlag war erst 10:00, also 25 Minuten Leerlauf pro Patient.
// Einzige Quelle fuer das Raster: Frontend sendet bewusst kein `step` mehr.
// Konsey-Karar 2026-08-16 (P1), konsey/tutanak/2026-08-16-podoloji-slot-suresi.md
const SLOT_STEP_MINUTES = 15;

// Helper to calculate available slots for a user and date
async function getAvailableSlots(userId, date, duration, businessId, buffer = 0, step = SLOT_STEP_MINUTES, serviceId = null) {
  const parameter = slotParameter({ duration, buffer, step });
  if (!parameter.ok) return { slots: [], reason: 'invalid_slot_params' };
  ({ duration, buffer, step } = parameter);
  const dayOfWeek = berlinDayOfWeek(date);
  const { start: dayStart, end: dayEnd } = berlinDayBoundsUTC(date);

  // Reject past dates entirely
  const now = new Date();
  const todayStr = now.toLocaleDateString('sv-SE', { timeZone: BUSINESS_TZ });
  if (date < todayStr) return { slots: [] };

  // For today, compute current Berlin minute for filtering below
  let nowBerlinMinutes = null;
  if (date === todayStr) {
    nowBerlinMinutes = utcToBerlinMinutes(now);
  }

  // 1. Resolve owner_id
  let ownerId = userId;
  const { data: profile } = await supabase
    .from('profiles')
    .select('owner_id, ist_behandler')
    .eq('id', userId)
    .single();
  if (!profile) return { slots: [], reason: 'working_hours_inactive' };
  // O-33: Empfang/Verwaltung ist kein Terminträger (DB-Sperre 0148) → keine freien Zeiten anbieten.
  if (profile.ist_behandler === false) return { slots: [], reason: 'kein_behandler' };
  if (profile.owner_id) ownerId = profile.owner_id;

  // 1.4 Check business closed_days (multi-business açılış günleri)
  let activeBiz = null;
  if (businessId) {
    const { data: explicitBiz } = await supabase
      .from('businesses')
      .select('id, closed_days, owner_id')
      .eq('id', businessId)
      .maybeSingle();
    // Güvenlik: business gerçekten bu owner'a ait mi?
    if (explicitBiz && explicitBiz.owner_id === ownerId) {
      activeBiz = explicitBiz;
    }
  }
  // Ohne ausdrücklichen Standort gilt zuerst der Standortplan des Tages (z. B. Mo Mitte, Di Nord).
  // Vorher fiel jeder Tag auf die Standardzuordnung zurück; an Plan-Tagen anderswo blieb die Liste
  // dann ohne Grund leer (Warteliste/Anfrage, 09.12.2026). Die Zuordnung prüft terminPruefen weiter.
  if (!activeBiz) {
    const geplant = standorteFuerTag(await ladeStandortPlan(supabase, { ownerId, employeeIds: [userId] }), userId, date, []);
    if (geplant.length) {
      const { data: planBiz } = await supabase
        .from('businesses')
        .select('id, closed_days')
        .eq('owner_id', ownerId)
        .in('id', geplant);
      activeBiz = geplant.map(id => (planBiz || []).find(b => b.id === id)).find(Boolean) || null;
    }
  }
  if (!activeBiz && profile?.owner_id) {
    // Employee — owner'in altinda employee'nin atandigi business'i bul
    const { data: assigned } = await supabase
      .from('employee_business_assignments')
      .select('business_id, businesses(id, closed_days, is_default)')
      .eq('employee_id', userId);
    if (assigned && assigned.length) {
      // Default'a atanmissa onu, degilse ilk
      const def = assigned.find(a => a.businesses?.is_default);
      activeBiz = (def || assigned[0])?.businesses || null;
    }
  }
  if (!activeBiz) {
    // Owner kendisi veya employee'nin atamasi yoksa: owner'in default business
    const { data: defaultBiz } = await supabase
      .from('businesses')
      .select('id, closed_days')
      .eq('owner_id', ownerId)
      .eq('is_default', true)
      .maybeSingle();
    activeBiz = defaultBiz || null;
  }

  if (activeBiz && Array.isArray(activeBiz.closed_days) && activeBiz.closed_days.length) {
    // berlinDayOfWeek server local TZ'den bağımsız (DST-safe)
    const jsDow = berlinDayOfWeek(date);
    if (activeBiz.closed_days.includes(jsDow)) {
      return { slots: [], reason: 'business_closed_day' };
    }
  }

  const planung = await planungLaden(supabase, {
    ownerId, businessId: activeBiz?.id, empId: userId, serviceIds: serviceId ? [serviceId] : [],
    tag: date, folgetag: date, von: dayStart, bis: dayEnd,
  });
  const sondertag = planung.tage.find(t => t.date === date);
  if (sondertag && ['closed', 'holiday'].includes(sondertag.type) && !sondertag.start_time) {
    return { slots: [], reason: 'custom_day_closed' };
  }
  const fenster = arbeitsfenster(planung, userId, dayOfWeek, sondertag);
  if (!fenster.length) return { slots: [], reason: 'working_hours_inactive' };

  const gruppen = planung.leistungen[0]?.is_group ? planung.bookings.filter(b =>
    b.user_id === userId && b.service_id === serviceId && b.is_group && b.status === 'confirmed') : [];
  const teilnehmer = new Map();
  if (gruppen.length) {
    const { data, error } = await supabase.from('bookings').select('group_parent_id')
      .in('group_parent_id', gruppen.map(b => b.id)).eq('status', 'confirmed');
    if (error || !data || data.length >= 1000) throw new Error('Gruppenbelegung konnte nicht geprüft werden.');
    for (const row of data) teilnehmer.set(row.group_parent_id, (teilnehmer.get(row.group_parent_id) || 0) + 1);
  }
  const bookedIntervals = [];

  // 3. Get Google Calendar Busy slots
  const { data: integ } = await supabase
    .from('calendar_integrations')
    .select('*')
    .eq('user_id', userId)
    .eq('provider', 'google')
    .single();

  if (integ && integ.access_token) {
    const auth = newOAuthClient();
    auth.setCredentials({ access_token: integ.access_token, refresh_token: integ.refresh_token });
    const calendar = google.calendar({ version: 'v3', auth });

    try {
      const freeBusyRes = await calendar.freebusy.query({
        requestBody: {
          timeMin: dayStart,
          timeMax: dayEnd,
          timeZone: BUSINESS_TZ,
          items: [{ id: 'primary' }]
        }
      }, { timeout: 10000 });
      const busy = freeBusyRes.data.calendars.primary.busy || [];
      busy.forEach(b => {
        bookedIntervals.push({
          start: utcToBerlinMinutes(new Date(b.start)),
          end: utcToBerlinMinutes(new Date(b.end))
        });
      });
    } catch (err) {
      console.error('Google API error, tokens might be expired', err.message);
    }
  }

  // 4. Generate available slots
  const totalBlock = parseInt(duration) + buffer;
  const slots = new Set();
  for (const zeitfenster of fenster) {
    const endMinutes = timeToMins(zeitfenster.end_time);
    for (let minute = timeToMins(zeitfenster.start_time); minute + totalBlock <= endMinutes; minute += step) {
      if (nowBerlinMinutes !== null && minute <= nowBerlinMinutes + 30) continue;
      if (bookedIntervals.some(b => minute < b.end && minute + totalBlock > b.start)) continue;
      const time = minsToTime(minute);
      const start = berlinLocalToUTC(date, time).getTime();
      const gruppe = gruppen.find(b => Date.parse(b.start_time) === start &&
        (teilnehmer.get(b.id) || 0) < (b.group_capacity || 1));
      const konflikte = terminPruefen(planung, {
        start, dauer: totalBlock, empId: userId, roomId: gruppe?.room_id, id: gruppe?.id,
        ohneRaum: planung.leistungen[0]?.is_online_meeting === true,
      });
      if (!konflikte.length) slots.add(time);
    }
  }
  const businessIdErgebnis = activeBiz?.id || null;
  if (!slots.size && businessIdErgebnis && !istAmStandort(planung.plan, userId, date, businessIdErgebnis, [businessIdErgebnis])) {
    return { slots: [], reason: 'standort_plan', businessId: businessIdErgebnis };
  }
  return { slots: [...slots].sort(), businessId: businessIdErgebnis };
}

// 2. Booking Routes (Get Slots & Create)
app.post('/api/booking/termin-pruefen', requireAuthAI, terminPlanungHandler({ sb: supabase, grenzen: berlinDayBoundsUTC }));
// Öffentlich (Buchungsseite, anonym): nur Zeiten und allgemeine Gründe. Standort und
// reason 'standort_plan' bleiben intern, sonst ist der Einsatzplan ablesbar (guvenlik S-59).
// Praxis (angemeldet, Mandant aus dem Token): zusätzlich businessId und standort_plan.
const UUID_RE_SLOTS = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const slotsHandler = ({ praxis }) => async (req, res) => {
  const { userId, date, duration, businessId, serviceId } = req.body || {}; // date: YYYY-MM-DD
  if (!userId || !date || !duration) return res.status(400).json({ error: 'Missing params' });
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: 'Ungültiges Datumsformat (YYYY-MM-DD erwartet)' });
  }

  try {
    if (praxis) {
      if (!UUID_RE_SLOTS.test(String(userId)) || [businessId, serviceId].some(v => v && !UUID_RE_SLOTS.test(String(v)))) {
        return res.status(400).json({ error: 'Ungültige Angaben.' });
      }
      const { data: prof } = await supabase.from('profiles').select('owner_id').eq('id', userId).maybeSingle();
      if (!prof || (prof.owner_id || userId) !== req.auth.tenantId) return res.status(403).json({ error: 'Kein Zugriff.' });
      res.setHeader('Cache-Control', 'no-store');
    }
    const parameter = slotParameter({ duration, buffer: req.body.buffer, step: req.body.step === undefined ? SLOT_STEP_MINUTES : req.body.step });
    if (!parameter.ok) return res.status(400).json({ error: 'Ungültige Dauer, Pufferzeit oder Schrittweite.' });
    const result = await getAvailableSlots(userId, date, parameter.duration, businessId, parameter.buffer, parameter.step, serviceId);
    if (!praxis) {
      if (result.reason && result.reason !== 'standort_plan') return res.json({ slots: [], reason: result.reason });
      return res.json({ slots: result.slots || [] });
    }
    // businessId = Standort, für den die Zeiten gelten; die Praxis bucht mit genau diesem Standort.
    if (result.reason) return res.json({ slots: [], reason: result.reason, businessId: result.businessId ?? null });
    res.json({ slots: result.slots, businessId: result.businessId ?? null });
  } catch (error) {
    console.error('get-slots error:', error);
    res.status(500).json({ error: 'Interner Serverfehler' });
  }
};
app.post('/api/booking/get-slots', slotsLookupLimiter, slotsHandler({ praxis: false }));
app.post('/api/booking/get-slots-praxis', slotsLookupLimiter, requireAuthAI, slotsHandler({ praxis: true }));

app.post('/api/booking/create', publicBookingLimiter, async (req, res) => {
  if (checkHoneypot(req, res)) return;
  const { userId, serviceId, date, time, customerName, customerEmail, customerPhone, businessId, leadId } = req.body || {};
  // Befund C4 (01.12.2026): „kein-email“ in der Kartei — hier wurde das Format nicht geprüft.
  // Dieselbe Prüfung wie bei der Terminanfrage; leere E-Mail bleibt erlaubt.
  const angabenFehler = pruefeOeffentlichePatientAngaben({ email: customerEmail, telefon: customerPhone });
  if (angabenFehler) return res.status(400).json({ error: angabenFehler });

  try {
    // Reject past dates and enforce minimum 30-min lead time
    const now = new Date();
    const todayStr = now.toLocaleDateString('sv-SE', { timeZone: BUSINESS_TZ });
    if (date < todayStr) return res.status(400).json({ error: 'Termine in der Vergangenheit können nicht gebucht werden.' });
    if (date === todayStr) {
      const nowMins = utcToBerlinMinutes(now);
      const slotMins = timeToMins(time);
      if (slotMins <= nowMins + 30) return res.status(400).json({ error: 'Bitte wählen Sie einen Termin mindestens 30 Minuten in der Zukunft.' });
    }

    const serviceRes = await validateService(supabase, serviceId);
    if (!serviceRes.ok) return res.status(serviceRes.status).json({ error: serviceRes.error });
    const service = serviceRes.service;
    const canonicalOwnerId = serviceRes.canonicalOwnerId;

    const ownerRes = await validateOwnerProfile(supabase, canonicalOwnerId);
    if (!ownerRes.ok) return res.status(ownerRes.status).json({ error: ownerRes.error });

    const therapistRes = await validateTherapist(supabase, userId, canonicalOwnerId);
    if (!therapistRes.ok) return res.status(therapistRes.status).json({ error: therapistRes.error });

    const leadRes = await validateLead(supabase, leadId, canonicalOwnerId);
    if (!leadRes.ok) return res.status(leadRes.status).json({ error: leadRes.error });

    // Closed-day and slot validation
    const parameter = slotParameter({ duration: service.duration_minutes, buffer: req.body.buffer, step: req.body.step === undefined ? SLOT_STEP_MINUTES : req.body.step });
    if (!parameter.ok) return res.status(400).json({ error: 'Ungültige Dauer, Pufferzeit oder Schrittweite.' });
    const slotValidation = await getAvailableSlots(
      userId,
      date,
      service.duration_minutes,
      businessId,
      parameter.buffer,
      parameter.step,
      serviceId
    );
    if (slotValidation.reason === 'business_closed_day') {
      return res.status(400).json({ error: 'An diesem Wochentag ist das Geschäft geschlossen.' });
    }
    if (slotValidation.reason === 'custom_day_closed') {
      return res.status(400).json({ error: 'An diesem Tag ist das Geschäft geschlossen.' });
    }
    if (slotValidation.reason === 'working_hours_inactive' || !slotValidation.slots.includes(time)) {
      return res.status(400).json({ error: 'Der gewählte Termin ist leider nicht mehr verfügbar.' });
    }

    // date+time arrive as Berlin local — convert to UTC for storage
    const start_time = berlinLocalToUTC(date, time);
    const end_time = new Date(start_time.getTime() + service.duration_minutes * 60000);

    const owner_id = canonicalOwnerId;
    const resolvedOwnerId = canonicalOwnerId;

    // businessId verilmiş ve gerçekten bu owner'a aitse onu kullan, aksi halde trigger fallback
    let resolvedBusinessId = null;
    if (businessId) {
      const standort = (spalten) => supabase.from('businesses').select(spalten)
        .eq('id', businessId).eq('owner_id', owner_id).maybeSingle();
      const mitArchiv = await standort('id,archiviert_am');
      const { data: biz, error: standortFehler } = mitArchiv.error?.code === '42703' ? await standort('id') : mitArchiv;
      if (standortFehler) throw standortFehler;
      if (biz?.archiviert_am) return res.status(409).json({ error: 'Dieser Standort ist nicht mehr verfügbar.' });
      if (biz) resolvedBusinessId = biz.id;
    }

    // Check if it's a group service
    let parentBooking = null;
    if (service.is_group) {
      // Find an existing confirmed group booking at the exact same start_time for the same therapist
      const { data: existingGroup } = await supabase
        .from('bookings')
        .select('*')
        .eq('user_id', userId)
        .eq('service_id', serviceId)
        .eq('start_time', start_time.toISOString())
        .eq('is_group', true)
        .is('group_parent_id', null)
        .eq('status', 'confirmed')
        .maybeSingle();

      if (existingGroup) {
        // Enforce capacity check
        const { count } = await supabase
          .from('bookings')
          .select('id', { count: 'exact', head: true })
          .eq('group_parent_id', existingGroup.id)
          .eq('status', 'confirmed');
        
        const cap = existingGroup.group_capacity || 1;
        if ((count || 0) >= cap) {
          return res.status(400).json({ error: 'Diese Gruppe ist bereits voll belegt.' });
        }
        parentBooking = existingGroup;
      } else {
        // Create new parent group booking
        const parentPayload = {
          user_id: userId,
          owner_id: owner_id,
          service_id: serviceId,
          start_time: start_time.toISOString(),
          end_time: end_time.toISOString(),
          customer_name: `Gruppe: ${service.title}`,
          customer_email: 'group@booking.com',
          is_group: true,
          group_capacity: service.group_capacity || 5,
          status: 'confirmed'
        };
        if (resolvedBusinessId) parentPayload.business_id = resolvedBusinessId;

        const { data: newParent, error: parentErr } = await supabase
          .from('bookings')
          .insert(parentPayload)
          .select()
          .single();
        
        if (parentErr) {
          if (parentErr.message === 'STANDORT_ARCHIVIERT') return res.status(409).json({ error: 'Dieser Standort ist nicht mehr verfügbar.' });
          const roomError = raumBuchungsFehler(parentErr);
          if (roomError) return res.status(409).json({ error: roomError });
          throw parentErr;
        }
        parentBooking = newParent;
      }
    }

    // Insert actual participant booking (child booking if parentBooking exists)
    const insertPayload = {
      user_id: userId,
      owner_id: owner_id,
      service_id: serviceId,
      start_time: start_time.toISOString(),
      end_time: end_time.toISOString(),
      customer_name: customerName,
      customer_email: customerEmail || `wa${(customerPhone || 'anon').replace(/\D/g, '')}@whatsapp.local`,
      customer_phone: customerPhone,
      status: 'confirmed',
      lead_id: leadId || null
    };
    if (resolvedBusinessId) insertPayload.business_id = resolvedBusinessId;
    if (parentBooking) {
      insertPayload.group_parent_id = parentBooking.id;
    }

    const { data: booking, error: dbErr } = await supabase.from('bookings').insert(insertPayload).select().single();

    if (dbErr) {
      if (dbErr.message === 'STANDORT_ARCHIVIERT') return res.status(409).json({ error: 'Dieser Standort ist nicht mehr verfügbar.' });
      const roomError = raumBuchungsFehler(dbErr);
      if (roomError) return res.status(409).json({ error: roomError });
      if (dbErr.code === '23P01') {
        return res.status(409).json({ error: 'Dieser Termin wurde gerade von jemand anderem gebucht. Bitte wählen Sie einen anderen Slot.' });
      }
      throw dbErr;
    }

    // Google Meet — only after booking exists. Failures here don't roll back the booking;
    // we just return without a meeting link and log for ops.
    let meetingLink = null;
    const { data: integ } = await supabase.from('calendar_integrations').select('*').eq('user_id', userId).eq('provider', 'google').maybeSingle();

    if (meetErlaubt(service) && integ && integ.access_token) {
      const auth = newOAuthClient();
      auth.setCredentials({ access_token: integ.access_token, refresh_token: integ.refresh_token });
      const calendar = google.calendar({ version: 'v3', auth });

      try {
        const eventRes = await calendar.events.insert({
          calendarId: 'primary',
          conferenceDataVersion: 1,
          requestBody: {
            // DSGVO-Audit B-03 (08.12.2026): an Google (Drittland) gehen weder Patientenname noch
            // Kontaktdaten noch Leistung (Art. 9, §203 StGB) — nur ein neutraler Titel und die Terminnummer.
            summary: 'Online-Termin',
            description: `Praxura-Termin ${booking.id}`,
            start: { dateTime: start_time.toISOString(), timeZone: BUSINESS_TZ },
            end: { dateTime: end_time.toISOString(), timeZone: BUSINESS_TZ },
            conferenceData: {
              createRequest: { requestId: `meet-${booking.id}`, conferenceSolutionKey: { type: 'hangoutsMeet' } }
            }
          }
        }, { timeout: 15000 });
        meetingLink = eventRes.data.hangoutLink || null;
        if (meetingLink) {
          await supabase.from('bookings').update({ meeting_link: meetingLink }).eq('id', booking.id);
          booking.meeting_link = meetingLink;
        }
      } catch (err) {
        console.error('Google Calendar event creation failed', err.message);
      }
    }

    // Upsert lead into leads table
    try {
      const normPhone = normalisiereTelefon(customerPhone);
      const email = (customerEmail || '').trim().toLowerCase();

      console.log('[lead upsert]', { resolvedOwnerId }); // PHI (email/phone/name) omitted — DSGVO

      let activeLeadId = leadId;

      if (!activeLeadId) {
        if (email) {
          const { data: existing } = await supabase
            .from('leads')
            .select('*')
            .eq('owner_id', resolvedOwnerId)
            .eq('email', email)
            .limit(1)
            .maybeSingle();

          if (existing) {
            activeLeadId = existing.id;
            const updates = {};
            if (customerName && !existing.title) updates.title = customerName;
            if (customerPhone && !existing.phone) { updates.phone = customerPhone; updates.phone_normalized = normPhone; }
            if (existing.status !== 'booked') updates.status = 'booked';
            if (Object.keys(updates).length > 0) {
              updates.updated_at = new Date().toISOString();
              await supabase.from('leads').update(updates).eq('id', existing.id);
              console.log('[lead upsert] updated existing by email:', existing.id);
            }
          } else {
            const nameParts = customerName ? customerName.split(/\s+/) : [];
            const { data: newLead, error: leadInsertErr } = await supabase.from('leads').insert({
              owner_id: resolvedOwnerId,
              title: customerName || null,
              email: email,
              phone: customerPhone || null,
              phone_normalized: normPhone,
              first_name: nameParts[0] || null,
              last_name: nameParts.slice(1).join(' ') || null,
              status: 'booked'
            }).select().single();
            if (leadInsertErr) throw leadInsertErr;
            activeLeadId = newLead?.id;
            console.log('[lead upsert] inserted new lead:', newLead?.id);
          }
        } else if (normPhone) {
          const { data: existing } = await supabase
            .from('leads')
            .select('*')
            .eq('owner_id', resolvedOwnerId)
            .eq('phone_normalized', normPhone)
            .limit(1)
            .maybeSingle();

          if (existing) {
            activeLeadId = existing.id;
            const updates = {};
            if (customerName && !existing.title) updates.title = customerName;
            if (existing.status !== 'booked') updates.status = 'booked';
            if (Object.keys(updates).length > 0) {
              updates.updated_at = new Date().toISOString();
              await supabase.from('leads').update(updates).eq('id', existing.id);
              console.log('[lead upsert] updated existing by phone:', existing.id);
            }
          } else {
            const nameParts = customerName ? customerName.split(/\s+/) : [];
            const { data: newLead, error: leadInsertErr } = await supabase.from('leads').insert({
              owner_id: resolvedOwnerId,
              title: customerName || null,
              phone: customerPhone,
              phone_normalized: normPhone,
              first_name: nameParts[0] || null,
              last_name: nameParts.slice(1).join(' ') || null,
              status: 'booked'
            }).select().single();
            if (leadInsertErr) throw leadInsertErr;
            activeLeadId = newLead?.id;
            console.log('[lead upsert] inserted new lead by phone:', newLead?.id);
          }
        }
      }

      // If a lead was created or found, and the booking doesn't have it, update it!
      if (activeLeadId && !booking.lead_id) {
        await supabase.from('bookings').update({ lead_id: activeLeadId }).eq('id', booking.id);
        booking.lead_id = activeLeadId;
      }
    } catch (leadErr) {
      console.error('Lead upsert failed:', leadErr.message, leadErr);
    }

    // Trigger n8n webhook
    const n8nWebhook = process.env.N8N_WEBHOOK_URL;
    if (n8nWebhook) {
      await fetchWithTimeout(n8nWebhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId: booking.id,
          providerId: userId,
          serviceTitle: service.title,
          time: start_time.toISOString(),
          meetingLink
          // customerName/Email/Phone omitted — DSGVO: PII not sent to external webhook
        })
      }, 10000).catch(e => console.error('n8n webhook failed', e.message));
    }

    // DSGVO audit — anonymous booking creates a patient record on owner's behalf
    logAccess(supabase, {
      ownerId: resolvedOwnerId, ip: req.ip, userAgent: req.headers['user-agent'],
      method: 'POST', path: req.path, resource: 'booking', resourceId: booking.id,
      action: 'create', statusCode: 200,
      metadata: { source: 'public_booking_page', service_id: service?.id },
    });

    res.json({ success: true, booking: { ...booking, room_name: await raumNameFuerBuchung(supabase, booking, canonicalOwnerId) } });
  } catch (err) {
    console.error('Booking create error:', err);
    res.status(500).json({ error: 'Interner Serverfehler' });
  }
});

// 5. Verify Company Code (Bypass RLS)
app.post('/api/verify-code', verifyCodeLimiter, async (req, res) => {
  try {
    const { code } = req.body;
    if (!code) return res.status(400).json({ error: 'Code is required' });
    
    const { data, error } = await supabase
      .from('profiles')
      .select('id')
      .eq('company_code', code.toUpperCase())
      .eq('role', 'owner')
      .single();
      
    if (error || !data) {
      return res.status(404).json({ error: 'Ungültiger Code' });
    }
    
    res.json({ ownerId: data.id });
  } catch (err) {
    res.status(500).json({ error: 'Interner Serverfehler' });
  }
});

// Get Team Members (Bypasses RLS)
app.get('/api/team', requireAuthAI, async (req, res) => {
  try {
    // Use authenticated user's tenant context, not caller-supplied owner_id
    const authUserId = req.auth.userId;
    // Fetch the user's own profile to determine their owner context
    const { data: profile } = await supabase
      .from('profiles')
      .select('id, role, owner_id')
      .eq('id', authUserId)
      .single();
    if (!profile) return res.status(403).json({ error: 'Forbidden' });
    // owner sees their own team; employee sees their owner's team
    const owner_id = profile.role === 'owner' ? profile.id : profile.owner_id;
    if (!owner_id) return res.status(400).json({ error: 'owner_id could not be resolved' });

    const { data, error } = await supabase
      .from('profiles')
      .select('id, email, business_name, role, booking_slug, avatar_url, anrede')
      .or(`id.eq.${owner_id},owner_id.eq.${owner_id}`).not('is_active', 'is', false);

    if (error) throw error;
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: 'Interner Serverfehler' });
  }
});

/**
 * Patientenbezug aus dem Request-Body prüfen.
 *
 * Die Serientermin-Endpunkte legten ihre Zeilen bis 17.08.2026 ganz ohne
 * `lead_id` an — die Spalte stand in keinem der drei Insert-Payloads. Folge:
 * jeder per Serie angelegte Termin war von der Patientenakte abgeschnitten
 * (50 von 274 Terminen), der Fußbefund-Knopf blieb unsichtbar und der
 * Terminzettel fand die Geschwistertermine nicht.
 *
 * Die ID kommt aus dem Body, also wird sie gegen den Mandanten geprüft: ohne
 * diese Zeile könnte ein manipulierter Aufruf Termine an eine fremde
 * Patientenakte hängen. `null` heisst „kein Bezug" — nie ein Fehler, denn
 * Termine ohne Patientenkartei (Selbstzahler ohne Akte) sind zulässig.
 */
async function pruefeLeadId(leadId, ownerId) {
  if (!leadId || !ownerId) return null;
  const { data } = await supabase
    .from('leads').select('id').eq('id', leadId).eq('owner_id', ownerId).maybeSingle();
  return data?.id || null;
}

app.post('/api/booking/batch-create', requireAuthAI, async (req, res) => {
  const { userId, serviceId, startDate, time, recurrence, intervalDays, weekdays, count, customerName, customerPhone, notes, duration, leadId } = req.body;
  const ownerId = req.auth.tenantId; // never trust body — always from JWT
  const raumLeistungen = raumLeistungenFelder(req.body.raumServiceIds);
  if (!raumLeistungen.ok) return res.status(400).json({ error: raumLeistungen.error });
  const bezugLeadId = await pruefeLeadId(leadId, ownerId);

  if (!userId || !ownerId || !startDate || !time || !isValidCalendarDate(startDate) || !isStrictInteger(count) || count < 1 || count > 52) {
    return res.status(400).json({ error: 'Missing or invalid params' });
  }

  if (weekdays !== undefined && weekdays !== null) {
    if (!Array.isArray(weekdays)) return res.status(400).json({ error: 'Missing or invalid params' });
    if (weekdays.length > 0) {
      const allValid = weekdays.every(n => isStrictInteger(n) && Number(n) >= 0 && Number(n) <= 6);
      if (!allValid) return res.status(400).json({ error: 'Missing or invalid params' });
    }
  }

  const therapistGuard = await validateTherapist(supabase, userId, ownerId);
  if (!therapistGuard.ok) {
    return res.status(therapistGuard.status || 400).json({ error: therapistGuard.error });
  }
  const raum = await raumFelderFuerTermin(supabase, req.body.roomId, ownerId);
  if (!raum.ok) return res.status(400).json({ error: 'Raum nicht gefunden' });

  const rawBusinessId = req.body.businessId || req.body.business_id;
  if (rawBusinessId) {
    const { data: biz, error: bizErr } = await supabase.from('businesses').select('id').eq('id', rawBusinessId).eq('owner_id', ownerId).maybeSingle();
    if (bizErr || !biz) return res.status(400).json({ error: 'Standort nicht gefunden' });
    if (raum.felder.business_id && raum.felder.business_id !== biz.id) return res.status(400).json({ error: 'Raum gehört nicht zum gewählten Standort' });
    raum.felder.business_id = biz.id;
  }

  let svc = null;
  if (serviceId) {
    const serviceGuard = await validateAuthenticatedService(supabase, serviceId, ownerId);
    if (!serviceGuard.ok) {
      return res.status(serviceGuard.status || 400).json({ error: serviceGuard.error });
    }
    svc = serviceGuard.service;
  }

  // Trust the duration sent from the frontend (the user picked it from the
  // service's active durations). Only fall back to the service's stored
  // duration if the frontend didn't send one.
  let dur = parseInt(duration, 10);
  if (!dur || dur <= 0) {
    if (svc) {
      if (svc.duration_minutes && svc.duration_minutes > 0) {
        dur = svc.duration_minutes;
      } else if (svc.price_config && svc.price_config.durations) {
        const active = Object.entries(svc.price_config.durations)
          .filter(([_, v]) => v && v.active)
          .map(([k]) => parseInt(k, 10))
          .filter(n => n > 0)
          .sort((a, b) => a - b);
        if (active.length) dur = active[0];
      }
    }
  }
  if (!dur || dur <= 0) dur = 30; // last-resort default
  console.log('[batch-create] dur=', dur, 'count=', count, 'serviceId=', serviceId);

  const created = [];
  const conflicts = [];

  // Standort-Plan (S6/M4d): Standort = Raum-Standort. Ohne Raum/Plan/Tabelle wie bisher.
  const planStandortId = raum.felder.business_id || null;
  const planZeilen = planStandortId ? await ladeStandortPlan(supabase, { ownerId, employeeIds: [userId] }) : [];

  const targetDates = serienDaten({
    startDatum: startDate,
    anzahl: count,
    intervalDays,
    taeglich: recurrence === 'daily',
    recurrence,
    wochentage: weekdays
  });
  if (targetDates.length === 0) {
    return res.status(400).json({ error: 'Missing or invalid params' });
  }

  for (const dateStr of targetDates.slice(0, count)) {
    if (!planErlaubt(planZeilen, userId, dateStr, planStandortId, { start: time, dauerMin: dur })) { conflicts.push({ date: dateStr, reason: 'Mitarbeiter zu dieser Zeit nicht an diesem Standort eingeplant' }); continue; }
    try {
      const start_time = berlinLocalToUTC(dateStr, time);
      const end_time = new Date(start_time.getTime() + dur * 60000);

      const { data: booking, error: dbErr } = await supabase.from('bookings').insert({
        user_id: userId,
        owner_id: ownerId,
        service_id: serviceId || null,
        start_time: start_time.toISOString(),
        end_time: end_time.toISOString(),
        customer_name: customerName || null,
        customer_phone: customerPhone || null,
        customer_email: 'manual@booking.com',
        notes: notes || null,
        hausbesuch: req.body.hausbesuch || false,
        status: 'confirmed',
        lead_id: bezugLeadId,
        ...raumLeistungen.felder,
        ...raum.felder
      }).select().single();

      if (dbErr) {
        if (dbErr.code === '23P01') {
          conflicts.push({ date: dateStr, reason: 'Slot bereits belegt' });
        } else {
          conflicts.push({ date: dateStr, reason: raumBuchungsFehler(dbErr) || 'Datenbankfehler' });
        }
      } else {
        created.push({ id: booking.id, date: dateStr, start_time: booking.start_time });
      }
    } catch (err) {
      conflicts.push({ date: dateStr, reason: 'Datenbankfehler' });
    }
  }

  res.json({ created, conflicts, count: created.length });
});

// ---- Feedback-NLU für den KI-Serien-Retry ----------------------------------
// Wandelt Freitext ("Der 13. passt nicht, gibt es den 15.?", "am 18. lieber
// nachmittags", "sabahtan akşama çek") in deterministische Constraints um.
// Nötig, weil die KI nur aus den vorenumerierten Kandidaten wählen darf —
// ohne Constraint-Anwendung auf die Slot-Suche kann sie keine Tage verschieben.
const FB_NEG_RE = /(passt nicht|geht nicht|nicht gut|klappt nicht|leider nicht|\bnicht\b|\bkein(e|en)?\b|uymuyor|olmaz|olmasın|istemiyorum|iptal)/;
const FB_REQ_RE = /(gibt es|lieber|stattdessen|besser|verschieb|bitte auf|auf den|wäre gut|geht der|olur mu|olabilir|alalım|çek\b|kaydır)/;
const FB_TOD_DEFS = [
  { key: 'morning',   re: /(vormittag|morgens|\bfrüher?\b|sabah)/, win: { start: 0,       end: 12 * 60 }, inv: { start: 12 * 60, end: 24 * 60 }, label: 'Vormittag' },
  { key: 'afternoon', re: /(nachmittag|mittags|öğle)/,             win: { start: 12 * 60, end: 24 * 60 }, inv: { start: 0,       end: 12 * 60 }, label: 'Nachmittag' },
  { key: 'evening',   re: /(abends?\b|später\b|\bspät\b|akşam)/,   win: { start: 16 * 60, end: 24 * 60 }, inv: { start: 0,       end: 16 * 60 }, label: 'Abend' }
];
const FB_WEEKDAYS = { sonntag: 0, montag: 1, dienstag: 2, mittwoch: 3, donnerstag: 4, freitag: 5, samstag: 6, pazar: 0, pazartesi: 1, 'salı': 2, sali: 2, 'çarşamba': 3, carsamba: 3, 'perşembe': 4, persembe: 4, cuma: 5, cumartesi: 6 };
const fbFmtDM = iso => iso.substring(8, 10) + '.' + iso.substring(5, 7) + '.';

function parseSeriesFeedback(text, targetDates, empList, anchor, today) {
  const out = { excludeDates: [], moveDateTo: {}, dateWindows: {}, globalWindow: null, preferEmployeeId: null, applied: [] };
  if (!text || !text.trim()) return out;
  const lower = text.toLowerCase();

  // Mitarbeiterwunsch per Name ("Therapeutin wechseln auf Sara")
  for (const emp of empList) {
    const first = (emp.name || '').toLowerCase().split(/\s+/)[0];
    if (first && first.length >= 3 && lower.includes(first)) {
      out.preferEmployeeId = emp.id;
      out.applied.push('nur bei ' + emp.name);
      break;
    }
  }

  const pad = n => String(n).padStart(2, '0');
  function resolveDay(day, month) {
    if (month) {
      const y = parseInt(anchor.substring(0, 4), 10);
      let iso = `${y}-${pad(month)}-${pad(day)}`;
      if (iso < today) iso = `${y + 1}-${pad(month)}-${pad(day)}`;
      return iso;
    }
    const hit = targetDates.find(d => parseInt(d.substring(8, 10), 10) === day);
    if (hit) return hit;
    let y = parseInt(anchor.substring(0, 4), 10);
    let m = parseInt(anchor.substring(5, 7), 10);
    let iso = `${y}-${pad(m)}-${pad(day)}`;
    if (iso < today) { m += 1; if (m > 12) { m = 1; y += 1; } iso = `${y}-${pad(m)}-${pad(day)}`; }
    return iso;
  }

  const segs = lower.split(/[\n,;!?]+|\boder\b|\bund\b|\bveya\b|\bve\b/);
  let pendingExclude = null;

  for (const seg of segs) {
    if (!seg.trim()) continue;
    const neg = FB_NEG_RE.test(seg);
    const req = FB_REQ_RE.test(seg);

    // Tageszeit — bei "X statt Y" gewinnt X, sonst das zuletzt genannte Wort
    const todHits = FB_TOD_DEFS.filter(t => t.re.test(seg));
    let tod = null;
    if (todHits.length) {
      if (/statt|yerine/.test(seg)) tod = todHits[0];
      else tod = todHits.reduce((a, b) => (seg.search(a.re) > seg.search(b.re) ? a : b));
    }

    // explizite Uhrzeit ("um 16 Uhr", "16:30") → Fenster um die Wunschzeit
    let explicitWin = null;
    const tm = seg.match(/\b(\d{1,2}):(\d{2})\b/) || seg.match(/\b(\d{1,2})\s*uhr\b/);
    if (tm) {
      const t = parseInt(tm[1], 10) * 60 + (tm[2] ? parseInt(tm[2], 10) : 0);
      if (t >= 6 * 60 && t < 24 * 60) explicitWin = { start: Math.max(0, t - 30), end: Math.min(24 * 60, t + 150), label: 'ca. ' + tm[1] + (tm[2] ? ':' + tm[2] : '') + ' Uhr' };
    }

    // Datumsangaben: "13.", "13.07", "13.07.2026", "den 15", "ayın 13"
    const days = [];
    const reDate = /\b(\d{1,2})\.(?:(\d{1,2})\.?)?(?:\d{2,4})?/g;
    let m0;
    while ((m0 = reDate.exec(seg)) !== null) {
      const day = parseInt(m0[1], 10);
      const month = m0[2] ? parseInt(m0[2], 10) : null;
      if (day >= 1 && day <= 31 && (!month || (month >= 1 && month <= 12))) days.push(resolveDay(day, month));
    }
    if (!days.length) {
      const m1 = seg.match(/\b(?:den|der|am|zum|ayın)\s+(\d{1,2})\b(?!\s*uhr)(?!:)/);
      if (m1) days.push(resolveDay(parseInt(m1[1], 10), null));
    }

    // Wochentag-Nennungen ("montags passt nicht")
    if (!days.length && neg) {
      // Längste Keys zuerst, sonst matcht "cumartesi" fälschlich "cuma"
      const wdHit = Object.keys(FB_WEEKDAYS).sort((a, b) => b.length - a.length).find(w => seg.includes(w));
      if (wdHit) {
        targetDates.forEach(d => {
          if (berlinDayOfWeek(d) === FB_WEEKDAYS[wdHit] && !out.excludeDates.includes(d)) {
            out.excludeDates.push(d);
            pendingExclude = d;
          }
        });
        out.applied.push(wdHit.charAt(0).toUpperCase() + wdHit.slice(1) + ' ausgeschlossen');
        continue;
      }
    }

    if (days.length) {
      const win = explicitWin || (tod ? (neg && !req ? tod.inv : tod.win) : null);
      if (win) {
        for (const d of days) {
          out.dateWindows[d] = { start: win.start, end: win.end };
          out.applied.push(fbFmtDM(d) + ' → ' + (explicitWin ? explicitWin.label : (neg && !req ? 'nicht ' + tod.label : tod.label)));
        }
      } else if (neg && req && days.length >= 2) {
        // "13. passt nicht, lieber der 15." in einem Segment
        const from = days[0];
        const to = days[days.length - 1];
        if (!out.excludeDates.includes(from)) out.excludeDates.push(from);
        out.moveDateTo[from] = to;
        out.applied.push(fbFmtDM(from) + ' → ' + fbFmtDM(to));
      } else if (neg) {
        for (const d of days) { if (!out.excludeDates.includes(d)) out.excludeDates.push(d); }
        pendingExclude = days[days.length - 1];
        out.applied.push(days.map(fbFmtDM).join(', ') + ' ausgeschlossen');
      } else if (pendingExclude) {
        out.moveDateTo[pendingExclude] = days[days.length - 1];
        out.applied.push(fbFmtDM(pendingExclude) + ' → ' + fbFmtDM(days[days.length - 1]));
        pendingExclude = null;
      }
    } else if (tod || explicitWin) {
      const win = explicitWin || (neg && !req ? tod.inv : tod.win);
      out.globalWindow = { start: win.start, end: win.end };
      out.applied.push('alle Termine → ' + (explicitWin ? explicitWin.label : (neg && !req ? 'nicht ' + tod.label : tod.label)));
    }
  }
  return out;
}

// Obergrenzen der Serienplanung. MAX_HORIZON_DAYS begrenzt, wie weit voraus wir
// Buchungen laden (Query-Kosten); MAX_SERIES_COUNT die Serienlänge selbst.
const MAX_HORIZON_DAYS = 300;   // ~43 Wochen
const MAX_SERIES_COUNT = 60;

// 5b. AI Series Scheduler — enumerate candidate slots, send to n8n+OpenAI for ranking
app.post('/api/booking/ai-suggest-series', requireAuthAI, async (req, res) => {
  try {
    const {
      serviceId, customerId, employeeId,
      count: countRaw = 8, recurrence = 'weekly', intervalDays,
      startDate, weekdays,
      preferredTime, preferences = {},
      userFeedback, previousSelected, duration
    } = req.body;
    const ownerId = req.auth.tenantId; // never trust body — always from JWT
    if (!ownerId || !serviceId || !countRaw) {
      return res.status(400).json({ error: 'ownerId, serviceId, count required' });
    }
    // Serienlänge deckeln, damit ein überhöhter count nicht Horizont und
    // Slot-Enumeration aufbläht
    const count = Math.max(1, Math.min(parseInt(countRaw, 10) || 8, MAX_SERIES_COUNT));

    // Mandantenprüfung der Body-Werte (S-58): fremde IDs ablehnen, nicht still übernehmen.
    const serviceGuard = await validateAuthenticatedService(supabase, serviceId, ownerId);
    if (!serviceGuard.ok) return res.status(serviceGuard.status || 400).json({ error: serviceGuard.error });
    if (employeeId) {
      const therapistGuard = await validateTherapist(supabase, employeeId, ownerId);
      if (!therapistGuard.ok) return res.status(therapistGuard.status || 400).json({ error: therapistGuard.error });
    }

    // 1) Resolve service + duration
    const { data: svc } = await supabase.from('services')
      .select('id,title,duration_minutes,price_config').eq('id', serviceId).single();
    if (!svc) return res.status(400).json({ error: 'Service not found' });
    let dur = svc.duration_minutes;
    if (!dur && svc.price_config?.durations) {
      const active = Object.entries(svc.price_config.durations)
        .filter(([_, v]) => v && v.active).map(([k]) => parseInt(k)).filter(n => n > 0).sort((a, b) => a - b);
      if (active.length) dur = active[0];
    }
    if (!dur || dur <= 0) dur = 30;

    // Mehrere Leistungen an einem Termin (Ops 235): das Frontend kennt die
    // tatsaechliche Blocklaenge (Summe der Maskenzeilen), der Katalog nur die
    // der Hauptleistung. Ohne diesen Override sucht die Slot-Suche unten mit
    // der kuerzeren Katalogdauer frei, aber batch-create-explicit legt danach
    // die laengere Summe an — der naechste Serientermin faellt in denselben
    // Slot und die no_overlapping_bookings-Sperre wirft ihn als „uebersprungen"
    // zurueck (canli-test 29.09.2026, P1, S1.10).
    const reqDur = parseInt(duration, 10);
    if (Number.isFinite(reqDur) && reqDur > 0 && reqDur <= 480) dur = reqDur;

    // 2) Resolve owner profile (sector) + customer
    const [{ data: ownerProfile }, { data: customer }] = await Promise.all([
      supabase.from('profiles').select('sector,business_name').eq('id', ownerId).single(),
      customerId ? supabase.from('leads').select('id,first_name,last_name,title,phone,metadata').eq('id', customerId).eq('owner_id', ownerId).maybeSingle() : Promise.resolve({ data: null })
    ]);
    const sector = ownerProfile?.sector || 'unknown';

    // 3) Resolve eligible employees offered the service
    const { data: empSvc } = await supabase.from('employee_services')
      .select('employee_id').eq('service_id', serviceId);
    let allowedIds = (empSvc || []).map(e => e.employee_id);
    // If service has no explicit employee assignments, allow the whole team
    if (allowedIds.length === 0) {
      const { data: team } = await supabase.from('profiles').select('id').or(`id.eq.${ownerId},owner_id.eq.${ownerId}`).not('is_active', 'is', false); // entfernte Konten nie vorschlagen
      allowedIds = (team || []).map(t => t.id);
    }
    if (preferences.sameEmployee === 'always' && employeeId) {
      allowedIds = [employeeId];
    } else if (employeeId && !allowedIds.includes(employeeId)) {
      allowedIds.push(employeeId);
    }
    // success:true auch im Leerfall — sonst zeigt das Frontend „Fehler: Vorschlag fehlgeschlagen“ statt des Grundes (Box-Test 22.11.).
    if (allowedIds.length === 0) return res.json({ success: true, candidates: [], selected: [], report: 'Keine Mitarbeiter für diese Leistung verfügbar. Bitte im Team-Panel Leistungen zuordnen.' });

    // Entfernte Konten (is_active=false) behalten employee_services/working_hours: hier ausfiltern.
    const { data: employees } = await supabase.from('profiles')
      .select('id,business_name,email,anrede').in('id', allowedIds).not('is_active', 'is', false);
    let empList = (employees || []).map(e => ({
      id: e.id,
      name: e.business_name || e.email?.split('@')[0] || 'Mitarbeiter',
      anrede: e.anrede || null
    }));

    // Gender filter from preferences.notes — enforce server-side so AI can't drift
    const notesLower = (preferences.notes || '').toLowerCase();
    const wantsFemale = /\bweiblich|\bfrau\b|\bfemale|\bwoman|\bkadin|\bkadın|\bbayan/.test(notesLower);
    const wantsMale = /\bmännlich|\bmaennlich|\bherr\b|\bmale\b|\bman\b|\berkek|\bbay /.test(notesLower);
    let genderFilterApplied = null;
    if (wantsFemale) {
      const filtered = empList.filter(e => e.anrede === 'Frau');
      if (filtered.length) { empList = filtered; genderFilterApplied = 'female'; }
    } else if (wantsMale) {
      const filtered = empList.filter(e => e.anrede === 'Herr');
      if (filtered.length) { empList = filtered; genderFilterApplied = 'male'; }
    }
    // Re-derive allowedIds after gender filter so DB queries below scope to those staff
    allowedIds = empList.map(e => e.id);
    if (allowedIds.length === 0) {
      return res.json({
        success: true, selected: [], report: 'Kein Mitarbeiter mit gewünschter Anrede verfügbar. Bitte Anrede der Mitarbeiter im Team-Panel pflegen.',
        candidatesTotal: 0, service: { id: svc.id, title: svc.title, duration: dur }, employees: empList
      });
    }

    // 3b) Standort-Plan (S6/M4d): optional `businessId` im Body, nur wenn er zum Mandanten gehoert.
    // Kein Standort, kein Plan, fehlende Tabelle -> planZeilen leer = altes Verhalten.
    let planStandortId = null;
    if (req.body.businessId && typeof req.body.businessId === 'string') {
      const { data: planBiz } = await supabase.from('businesses').select('id').eq('id', req.body.businessId).eq('owner_id', ownerId).maybeSingle();
      planStandortId = planBiz?.id || null;
    }
    const planZeilen = planStandortId ? await ladeStandortPlan(supabase, { ownerId, employeeIds: allowedIds }) : [];

    // 4) Fetch working_hours, breaks, time_offs, custom_days, bookings over the search horizon.
    // Der Horizont muss aus der Anfrage folgen: bei 18 Terminen à 1x/Woche brauchen wir
    // 18 Wochen. Ein fester 14-Wochen-Horizont hat längere Serien stumm abgeschnitten
    // (18 angefordert → nur 13 geliefert).
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: BUSINESS_TZ });
    const horizonDays = (() => {
      const n = Math.max(1, Math.min(parseInt(count, 10) || 8, MAX_SERIES_COUNT));
      if (recurrence === 'daily') return Math.min(n * 2 + 14, MAX_HORIZON_DAYS);
      const wdCount = (weekdays && weekdays.length) ? weekdays.length : 1;
      const customWeekStepReq = parseInt(intervalDays, 10);
      const stepDays = (customWeekStepReq >= 7 && customWeekStepReq <= 84)
        ? customWeekStepReq
        : (recurrence === 'biweekly' ? 14 : 7);
      // Runden je Wochentag-Bündel + 30 % Puffer für Ausweichtage/Feiertage
      const rounds = Math.ceil(n / wdCount);
      return Math.min(Math.ceil(rounds * stepDays * 1.3) + 14, MAX_HORIZON_DAYS);
    })();
    const horizonDate = new Date();
    horizonDate.setDate(horizonDate.getDate() + horizonDays);
    const horizon = horizonDate.toLocaleDateString('sv-SE', { timeZone: BUSINESS_TZ });
    const horizonStartIso = berlinLocalToUTC(today, '00:00').toISOString();
    const horizonEndIso = berlinLocalToUTC(horizon, '23:59').toISOString();

    const [whRes, brRes, toRes, cdRes, bkRes] = await Promise.all([
      supabase.from('working_hours').select('user_id,day_of_week,start_time,end_time,is_active').in('user_id', allowedIds),
      supabase.from('breaks').select('user_id,day_of_week,start_time,end_time').in('user_id', allowedIds),
      supabase.from('time_offs').select('employee_id,start_date,end_date').in('employee_id', allowedIds).lte('start_date', horizonEndIso).gte('end_date', horizonStartIso),
      supabase.from('custom_days').select('date,type,start_time,end_time').eq('owner_id', ownerId).gte('date', today).lte('date', horizon),
      supabase.from('bookings').select('user_id,start_time,end_time').in('user_id', allowedIds).in('status', ['confirmed', 'pending']).gte('start_time', horizonStartIso).lte('start_time', horizonEndIso)
    ]);

    const wh = whRes.data || [];
    const breaks = brRes.data || [];
    const timeOffs = toRes.data || [];
    const customDays = cdRes.data || [];
    const bookings = bkRes.data || [];

    // Index helpers
    const whByEmpDay = new Map();
    wh.forEach(w => { if (w.is_active) whByEmpDay.set(`${w.user_id}|${w.day_of_week}`, w); });
    const breaksByEmpDay = new Map();
    breaks.forEach(b => {
      const key = `${b.user_id}|${b.day_of_week}`;
      if (!breaksByEmpDay.has(key)) breaksByEmpDay.set(key, []);
      breaksByEmpDay.get(key).push(b);
    });
    const customDayByDate = new Map(customDays.map(c => [c.date, c]));
    const bookingsByEmp = new Map();
    bookings.forEach(b => {
      if (!bookingsByEmp.has(b.user_id)) bookingsByEmp.set(b.user_id, []);
      bookingsByEmp.get(b.user_id).push(b);
    });
    const timeOffsByEmp = new Map();
    timeOffs.forEach(t => {
      if (!timeOffsByEmp.has(t.employee_id)) timeOffsByEmp.set(t.employee_id, []);
      timeOffsByEmp.get(t.employee_id).push(t);
    });

    function timeToMinsLocal(t) { const [h, m] = t.split(':').map(Number); return h * 60 + m; }
    function minsToTimeLocal(m) { const h = Math.floor(m / 60); const mm = m % 60; return `${String(h).padStart(2,'0')}:${String(mm).padStart(2,'0')}`; }

    // 5) Compute target dates from recurrence rules
    const targetMin = preferredTime ? timeToMinsLocal(preferredTime) : null;
    const tod = preferences.timeOfDay; // morning|afternoon|any
    const step = SLOT_STEP_MINUTES;
    const anchor = startDate || today;
    const targetDates = serienDaten({ startDate: anchor, recurrence, count, intervalDays, weekdays });
    if (!targetDates.length) return res.status(400).json({ error: 'Ungültiges Startdatum oder ungültige Serientage.' });

    function addDaysISO(dateStr, days) {
      const d = new Date(dateStr + 'T12:00:00Z');
      d.setUTCDate(d.getUTCDate() + days);
      return d.toISOString().substring(0, 10);
    }

    // Cap horizon to what we fetched (14 weeks)
    const horizonCap = horizon;
    const cappedDates = targetDates.filter(d => d <= horizonCap);

    // 5b) Freitext-Feedback (Retry) → deterministische Constraints
    const fb = parseSeriesFeedback(userFeedback, cappedDates, empList, anchor, today);
    if (fb.preferEmployeeId) {
      const onlyEmp = empList.filter(e => e.id === fb.preferEmployeeId);
      if (onlyEmp.length) { empList = onlyEmp; allowedIds = empList.map(e => e.id); }
    }
    const excludedSet = new Set(fb.excludeDates.filter(d => cappedDates.includes(d)));
    // Vorherige Auswahl stabil halten: unveränderte Tage behalten ihren Slot
    const prevSet = new Set((Array.isArray(previousSelected) ? previousSelected : [])
      .map(s => s && s.date && s.time && s.employeeId ? `${s.date}|${s.time}|${s.employeeId}` : null).filter(Boolean));
    const feedbackWindow = dateStr => fb.dateWindows[dateStr] || fb.globalWindow || null;

    // 6) Enumerate slots for each target date (multiple slots per date for AI to choose).
    // Bei langen Serien weniger Alternativen pro Tag, damit der n8n-Payload nicht
    // explodiert — sonst frisst eine 40-Termine-Serie das Kandidatenbudget auf.
    const slotsPerDateForAi = cappedDates.length > 20 ? 3 : 6;
    const candidates = [];
    const candidatesByDate = new Map();

    for (let i = 0; i < cappedDates.length; i++) {
      const dateStr = cappedDates[i];
      const dayOfWeek = berlinDayOfWeek(dateStr);
      const cd = customDayByDate.get(dateStr);
      const isClosedDay = cd && (cd.type === 'closed' || cd.type === 'holiday') && !cd.start_time && !cd.end_time;
      if (isClosedDay) { candidatesByDate.set(dateStr, []); continue; }
      // Vom Nutzer per Feedback ausgeschlossene Tage → leer lassen, damit die
      // Ersatztag-Suche unten greift (ggf. mit gewünschtem Zieltag)
      if (excludedSet.has(dateStr)) { candidatesByDate.set(dateStr, []); continue; }

      const dateSlots = [];
      for (const emp of empList) {
        const w = whByEmpDay.get(`${emp.id}|${dayOfWeek}`);
        if (!w) continue;
        if (!planErlaubt(planZeilen, emp.id, dateStr, planStandortId)) continue;

        let startMins = timeToMinsLocal(w.start_time);
        let endMins = timeToMinsLocal(w.end_time);
        if (cd && cd.type === 'special' && cd.start_time && cd.end_time) {
          startMins = timeToMinsLocal(cd.start_time);
          endMins = timeToMinsLocal(cd.end_time);
        }
        if (tod === 'morning') endMins = Math.min(endMins, 12 * 60);
        else if (tod === 'afternoon') startMins = Math.max(startMins, 12 * 60);
        const fw = feedbackWindow(dateStr);
        if (fw) { startMins = Math.max(startMins, fw.start); endMins = Math.min(endMins, fw.end); }

        const busy = [];
        (breaksByEmpDay.get(`${emp.id}|${dayOfWeek}`) || []).forEach(b => {
          busy.push({ start: timeToMinsLocal(b.start_time), end: timeToMinsLocal(b.end_time) });
        });
        (bookingsByEmp.get(emp.id) || []).forEach(b => {
          const s = new Date(b.start_time);
          const e = new Date(b.end_time);
          const sDate = s.toLocaleDateString('sv-SE', { timeZone: BUSINESS_TZ });
          if (sDate !== dateStr) return;
          const tParts = s.toLocaleTimeString('de-DE', { timeZone: BUSINESS_TZ, hour: '2-digit', minute: '2-digit', hour12: false }).split(':');
          const sLocal = parseInt(tParts[0]) * 60 + parseInt(tParts[1]);
          const eLocal = sLocal + Math.round((e - s) / 60000);
          busy.push({ start: sLocal, end: eLocal });
        });
        if (abwesendAm(timeOffsByEmp.get(emp.id) || [], dateStr)) continue;

        for (let m = startMins; m + dur <= endMins; m += step) {
          const slotEnd = m + dur;
          const overlap = busy.some(b => m < b.end && slotEnd > b.start);
          if (overlap) continue;
          if (!planErlaubt(planZeilen, emp.id, dateStr, planStandortId, { vonMin: m, dauerMin: dur })) continue;

          let score = 0;
          if (employeeId && emp.id !== employeeId) score += preferences.sameEmployee === 'preferred' ? 100 : 30;
          if (targetMin !== null) score += Math.abs(m - targetMin) / 5;
          // Bereits vorgeschlagene Slots stark bevorzugen → unveränderte Tage bleiben stabil
          if (prevSet.has(`${dateStr}|${minsToTimeLocal(m)}|${emp.id}`)) score -= 500;

          dateSlots.push({
            date: dateStr,
            time: minsToTimeLocal(m),
            employeeId: emp.id,
            bucket: i,
            score
          });
        }
      }
      dateSlots.sort((a, b) => a.score - b.score);
      // Für den deterministischen Fallback halten wir 6 Alternativen vor,
      // an die KI gehen je nach Serienlänge nur die besten davon.
      candidatesByDate.set(dateStr, dateSlots.slice(0, 6));
      dateSlots.slice(0, slotsPerDateForAi).forEach(s => candidates.push(s));
    }

    // Identify target dates with NO available slots and look for nearby
    // replacement days (±3 days, preferring later shifts first). This lets
    // the scheduler fall back automatically instead of returning "no slot".
    const emptyDates = [];
    const SHIFT_DAYS = [1, -1, 2, -2, 3, -3];

    // ignorePrefs=true liefert ALLE freien Slots des Tages (ohne Tageszeit-/
    // Feedback-Fenster). Das braucht der manuelle Termin-Editor im Frontend:
    // dort darf der Nutzer auch außerhalb seiner ursprünglichen Wunschzeit schieben.
    function enumerateDay(dateStr, { ignorePrefs = false } = {}) {
      const dayOfWeek = berlinDayOfWeek(dateStr);
      const cd = customDayByDate.get(dateStr);
      const isClosedDay = cd && (cd.type === 'closed' || cd.type === 'holiday') && !cd.start_time && !cd.end_time;
      if (isClosedDay) return [];
      const slots = [];
      for (const emp of empList) {
        const w = whByEmpDay.get(`${emp.id}|${dayOfWeek}`);
        if (!w) continue;
        if (!planErlaubt(planZeilen, emp.id, dateStr, planStandortId)) continue;
        let startMins = timeToMinsLocal(w.start_time);
        let endMins = timeToMinsLocal(w.end_time);
        if (cd && cd.type === 'special' && cd.start_time && cd.end_time) {
          startMins = timeToMinsLocal(cd.start_time);
          endMins = timeToMinsLocal(cd.end_time);
        }
        if (ignorePrefs) { /* keine Tageszeit-/Feedback-Einschränkung */ }
        else if (tod === 'morning') endMins = Math.min(endMins, 12 * 60);
        else if (tod === 'afternoon') startMins = Math.max(startMins, 12 * 60);
        const fw = ignorePrefs ? null : feedbackWindow(dateStr);
        if (fw) { startMins = Math.max(startMins, fw.start); endMins = Math.min(endMins, fw.end); }
        const busy = [];
        (breaksByEmpDay.get(`${emp.id}|${dayOfWeek}`) || []).forEach(b => {
          busy.push({ start: timeToMinsLocal(b.start_time), end: timeToMinsLocal(b.end_time) });
        });
        (bookingsByEmp.get(emp.id) || []).forEach(b => {
          const s = new Date(b.start_time);
          const e = new Date(b.end_time);
          const sDate = s.toLocaleDateString('sv-SE', { timeZone: BUSINESS_TZ });
          if (sDate !== dateStr) return;
          const tParts = s.toLocaleTimeString('de-DE', { timeZone: BUSINESS_TZ, hour: '2-digit', minute: '2-digit', hour12: false }).split(':');
          const sLocal = parseInt(tParts[0]) * 60 + parseInt(tParts[1]);
          const eLocal = sLocal + Math.round((e - s) / 60000);
          busy.push({ start: sLocal, end: eLocal });
        });
        if (abwesendAm(timeOffsByEmp.get(emp.id) || [], dateStr)) continue;
        for (let m = startMins; m + dur <= endMins; m += step) {
          if (busy.some(b => m < b.end && m + dur > b.start)) continue;
          if (!planErlaubt(planZeilen, emp.id, dateStr, planStandortId, { vonMin: m, dauerMin: dur })) continue;
          let score = 0;
          if (employeeId && emp.id !== employeeId) score += preferences.sameEmployee === 'preferred' ? 100 : 30;
          if (targetMin !== null) score += Math.abs(m - targetMin) / 5;
          if (prevSet.has(`${dateStr}|${minsToTimeLocal(m)}|${emp.id}`)) score -= 500;
          slots.push({ date: dateStr, time: minsToTimeLocal(m), employeeId: emp.id, score });
        }
      }
      return slots.sort((a, b) => a.score - b.score);
    }

    cappedDates.forEach((d, bucketIdx) => {
      if ((candidatesByDate.get(d) || []).length === 0) {
        emptyDates.push(d);
        // Try to shift this target to a nearby day so the patient still gets a slot.
        // Ein per Feedback gewünschter Ersatztag ("gibt es den 15.?") hat Vorrang
        // vor der ±3-Tage-Suche; ausgeschlossene Tage sind keine Ausweichziele.
        const altDates = [];
        if (fb.moveDateTo[d]) altDates.push(fb.moveDateTo[d]);
        for (const offset of SHIFT_DAYS) altDates.push(addDaysISO(d, offset));
        for (const altDate of altDates) {
          if (altDate < today || altDate > horizonCap) continue;
          if (excludedSet.has(altDate) || altDate === d) continue;
          // Nicht auf einen anderen Zieltag ausweichen — sonst frisst die
          // 1-Slot-pro-Tag-Dedupe später einen Termin aus der Serie
          if (cappedDates.includes(altDate)) continue;
          const altSlots = enumerateDay(altDate);
          if (altSlots.length === 0) continue;
          const best = altSlots[0];
          const shifted = {
            date: best.date,
            time: best.time,
            employeeId: best.employeeId,
            bucket: bucketIdx,
            score: best.score + 50,
            shiftedFromDate: d,
            dateShiftDays: Math.round((new Date(altDate + 'T12:00:00Z') - new Date(d + 'T12:00:00Z')) / 86400000)
          };
          const existing = candidatesByDate.get(d) || [];
          existing.push(shifted);
          candidatesByDate.set(d, existing);
          candidates.push(shifted);
          break;
        }
      }
    });

    // Cap total candidates sent to AI. Muss mit der Serienlänge wachsen: bei fixem
    // 120er-Limit fielen ab dem 21. Zieltag alle Kandidaten aus dem Payload.
    const candidateCap = Math.max(120, cappedDates.length * slotsPerDateForAi + 20);
    const shortList = candidates.slice(0, candidateCap);

    if (shortList.length === 0) {
      return res.json({ success: true, candidates: [], selected: [], report: 'Im Suchzeitraum von 14 Wochen wurden keine freien Slots gefunden. Bitte Arbeitszeiten, Öffnungstage und Standortplan prüfen.' });
    }

    // 6) Send to n8n for AI ranking + report
    const customerName = customer
      ? ((customer.first_name || '') + ' ' + (customer.last_name || '')).trim() || customer.title || 'Patient'
      : 'Patient';

    const aiPayload = {
      candidates: shortList.map(({ score, ...c }) => c),
      count,
      recurrence,
      targetDates: cappedDates,
      emptyDates,
      preferences: {
        ...preferences,
        preferredEmployee: employeeId || null
      },
      genderFilterApplied,
      userFeedback: (userFeedback || '').trim() || null,
      previousSelected: Array.isArray(previousSelected) ? previousSelected : [],
      service: { title: svc.title, duration: dur },
      employees: empList,
      customer: { name: customerName, id: customer?.id || null },
      sector
    };

    // Direkter Azure-Aufruf statt n8n (O-02, onprem/REGISTER.md): der alte Weg
    // fiel bei leerer N8N_AI_SERIES_URL auf eine HARDCODED n8n.infinitymade.de-
    // Adresse zurueck und schickte den Patientennamen dorthin — in einer On-
    // Prem-Box ohne n8n waeren das reale Patientendaten Richtung Zentrale
    // gewesen (G1). Reiner Transportwechsel, Prompt/Verhalten unveraendert
    // (api-backend/ai/tasks/series-scheduler.js, 1:1 aus dem n8n-Workflow
    // "AI Series Scheduler" uebernommen). Bei jedem Fehler bleibt aiResult
    // leer und die deterministische Auswahl unten uebernimmt — wie zuvor bei
    // einem n8n-Ausfall.
    let aiResult = { selected: [], report: '' };
    const seriesT0 = Date.now();
    let seriesMeta = {}, seriesStatus = 'ok', seriesError = null;
    try {
      aiResult = await seriesSchedulerRun(aiPayload, {
        req,
        auth: req.auth,
        tenantId: req.auth.tenantId,
        userId: req.auth.userId,
        role: req.auth.role,
        dependencies: { supabase }
      });
      seriesMeta = aiResult._meta || {};
    } catch (err) {
      seriesStatus = 'error';
      seriesError = safeAiError(err).code;
      console.error('[ai-suggest-series] AI error', seriesError);
    } finally {
      aiLogCall({
        tenantId: req.auth.tenantId,
        userId: req.auth?.userId,
        task: 'series-scheduler',
        model: seriesMeta.model,
        deployment: seriesMeta.deployment,
        usage: seriesMeta.usage || {},
        latencyMs: seriesMeta.latency_ms ?? (Date.now() - seriesT0),
        status: seriesStatus,
        error: seriesError,
        dryRun: !!seriesMeta.dry_run,
        requestHash: aiHashRequest({ task: 'series-scheduler', count, recurrence })
      });
    }

    // 7) Validate + dedupe AI response, fall back to deterministic pick per target date.
    // Use a lookup so we can re-attach shift metadata after the AI strips it.
    const candidateByKey = new Map(shortList.map(c => [`${c.date}|${c.time}|${c.employeeId}`, c]));
    const cleanFromAi = (Array.isArray(aiResult.selected) ? aiResult.selected : [])
      .filter(s => s && s.date && s.time && s.employeeId)
      .filter(s => candidateByKey.has(`${s.date}|${s.time}|${s.employeeId}`));
    const dateSeen = new Set();
    const selected = [];
    function pushSlot(slot, originalTargetDate) {
      const original = candidateByKey.get(`${slot.date}|${slot.time}|${slot.employeeId}`) || slot;
      const out = { date: slot.date, time: slot.time, employeeId: slot.employeeId };
      const origDate = original.shiftedFromDate || originalTargetDate || slot.date;
      if (origDate !== slot.date) {
        out.shiftedFromDate = origDate;
        out.dateShiftDays = original.dateShiftDays != null
          ? original.dateShiftDays
          : Math.round((new Date(slot.date + 'T12:00:00Z') - new Date(origDate + 'T12:00:00Z')) / 86400000);
      }
      if (targetMin !== null) {
        const [hh, mm] = slot.time.split(':').map(Number);
        const slotMin = hh * 60 + mm;
        if (slotMin !== targetMin) out.timeShiftMin = slotMin - targetMin;
      }
      selected.push(out);
    }
    for (const s of cleanFromAi) {
      if (dateSeen.has(s.date)) continue;
      dateSeen.add(s.date);
      pushSlot(s);
      if (selected.length >= count) break;
    }
    if (selected.length < count) {
      for (const d of cappedDates) {
        if (selected.length >= count) break;
        if (dateSeen.has(d)) continue;
        const slots = candidatesByDate.get(d) || [];
        if (!slots.length) continue;
        const best = slots[0];
        pushSlot({ date: best.date, time: best.time, employeeId: best.employeeId }, d);
        dateSeen.add(best.date);
      }
    }

    // Summarize shifts in the report so the user sees what happened
    const dayShifts = selected.filter(s => s.dateShiftDays != null);
    const timeShifts = selected.filter(s => s.dateShiftDays == null && s.timeShiftMin != null);
    const reportLines = [];
    reportLines.push(`${selected.length} Termine gefunden.`);
    if (dayShifts.length) reportLines.push(`⚠ ${dayShifts.length} Termin(e) auf einen anderen Tag verschoben (Wunschtag voll belegt).`);
    if (timeShifts.length) reportLines.push(`⏱ ${timeShifts.length} Termin(e) zeitlich angepasst (Wunschzeit belegt).`);
    const unmetTargets = cappedDates.filter(d => !selected.some(s => s.date === d || s.shiftedFromDate === d));
    if (unmetTargets.length) reportLines.push(`✗ Für ${unmetTargets.length} Wunschtag(e) konnte trotz Suche im Umkreis kein Slot gefunden werden.`);
    // Stilles Abschneiden am Suchhorizont sichtbar machen — früher fehlten
    // einfach Termine, ohne dass der Nutzer den Grund erfuhr.
    if (selected.length < count) {
      reportLines.push(`ℹ ${count} Termine angefragt, ${selected.length} planbar (Suchzeitraum ${Math.round(horizonDays / 7)} Wochen).`);
    }
    let report = aiResult.report || reportLines.join(' ');
    const kiHinweis = kiHinweisFuerSerie(seriesStatus, seriesError);
    if (kiHinweis) report = `${kiHinweis} ${report}`;
    if (fb.applied.length) report = `Änderungen übernommen: ${fb.applied.join(' · ')}. ` + report;
    if (genderFilterApplied) {
      report += ` (Gefiltert auf ${genderFilterApplied === 'female' ? 'weibliche' : 'männliche'} Behandler.)`;
    }

    // 8) Freie-Slot-Karte für den manuellen Editor im Frontend.
    // Der Nutzer soll einzelne Termine verschieben können, ohne dass dafür die
    // komplette KI-Suche neu läuft (die berechnet alle Zieltage neu und wirft
    // damit auch unveränderte Termine durcheinander). Alle Daten liegen hier
    // ohnehin schon im Speicher — die Karte kostet uns keine weitere Query.
    const freeSlots = {};
    if (selected.length || cappedDates.length) {
      const allDates = [...cappedDates, ...selected.map(s => s.date)].sort();
      const winStart = addDaysISO(allDates[0], -7);
      const winEnd = addDaysISO(allDates[allDates.length - 1], 14);
      let cursor = winStart < today ? today : winStart;
      let guard = 0;
      while (cursor <= winEnd && cursor <= horizon && guard++ < MAX_HORIZON_DAYS) {
        const daySlots = enumerateDay(cursor, { ignorePrefs: true });
        if (daySlots.length) {
          const byEmp = {};
          for (const s of daySlots) {
            if (!byEmp[s.employeeId]) byEmp[s.employeeId] = [];
            byEmp[s.employeeId].push(s.time);
          }
          Object.values(byEmp).forEach(arr => arr.sort());
          freeSlots[cursor] = byEmp;
        }
        cursor = addDaysISO(cursor, 1);
      }
    }

    res.json({
      success: true,
      selected,
      report,
      candidatesTotal: candidates.length,
      service: { id: svc.id, title: svc.title, duration: dur },
      employees: empList,
      freeSlots,
      slotStepMinutes: step,
      requestedCount: count
    });
  } catch (err) {
    console.error('[ai-suggest-series] error', err);
    res.status(500).json({ error: err.message });
  }
});

// 5c. Batch-create with explicit slots (used after AI confirmation)
app.post('/api/booking/batch-create-explicit', requireAuthAI, async (req, res) => {
  const { serviceId, slots, customerName, customerPhone, notes, hausbesuch, duration, leadId } = req.body;
  const ownerId = req.auth.tenantId; // never trust body — always from JWT
  const raumLeistungen = raumLeistungenFelder(req.body.raumServiceIds);
  if (!raumLeistungen.ok) return res.status(400).json({ error: raumLeistungen.error });
  if (!ownerId || !Array.isArray(slots) || slots.length === 0) {
    return res.status(400).json({ error: 'ownerId and slots[] required' });
  }

  let svc = null;
  if (serviceId) {
    const serviceGuard = await validateAuthenticatedService(supabase, serviceId, ownerId);
    if (!serviceGuard.ok) {
      return res.status(serviceGuard.status || 400).json({ error: serviceGuard.error });
    }
    svc = serviceGuard.service;
  }

  for (const s of slots) {
    if (!s || !s.employeeId) {
      return res.status(400).json({ error: 'Ungültiger Therapeut' });
    }
    const therapistGuard = await validateTherapist(supabase, s.employeeId, ownerId);
    if (!therapistGuard.ok) {
      return res.status(therapistGuard.status || 400).json({ error: therapistGuard.error });
    }
  }

  const raum = await raumFelderFuerTermin(supabase, req.body.roomId, ownerId);
  if (!raum.ok) return res.status(400).json({ error: 'Raum nicht gefunden' });

  let validatedBusinessId = null;
  const rawBusinessId = req.body.businessId || req.body.business_id;
  if (rawBusinessId) {
    const { data: biz, error: bizErr } = await supabase
      .from('businesses')
      .select('id')
      .eq('id', rawBusinessId)
      .eq('owner_id', ownerId)
      .maybeSingle();
    if (bizErr || !biz) {
      return res.status(400).json({ error: 'Standort nicht gefunden' });
    }
    validatedBusinessId = biz.id;
  }

  // Ein abweichender Serienraum muss demselben Mandanten und ausgewählten Standort gehören.
  const einzelRaeume = new Map();
  for (const id of new Set(slots.map(s => s.roomId).filter(Boolean))) {
    const wahl = await raumFelderFuerTermin(supabase, id, ownerId);
    if (!wahl.ok || (validatedBusinessId && wahl.felder.business_id !== validatedBusinessId)) return res.status(400).json({error: 'Raum am Standort nicht verfügbar.'});
    einzelRaeume.set(id, wahl.felder);
  }
  const planStandortId = raum.felder.business_id || validatedBusinessId || null;
  const employeeIds = Array.from(new Set(slots.map(s => s?.employeeId).filter(Boolean)));
  const planZeilen = planStandortId ? await ladeStandortPlan(supabase, { ownerId, employeeIds }) : [];

  // Einmal je Request geprüft, nicht je Slot — siehe pruefeLeadId().
  const bezugLeadId = await pruefeLeadId(leadId, ownerId);
  let dur = parseInt(duration, 10);
  if (!dur || dur <= 0) {
    if (svc) {
      if (svc.duration_minutes && svc.duration_minutes > 0) dur = svc.duration_minutes;
      else if (svc.price_config?.durations) {
        const active = Object.entries(svc.price_config.durations).filter(([_, v]) => v && v.active).map(([k]) => parseInt(k)).filter(n => n > 0).sort((a, b) => a - b);
        if (active.length) dur = active[0];
      }
    }
  }
  if (!dur || dur <= 0) dur = 30;

  const created = [];
  const conflicts = [];
  for (const s of slots) {
    if (!s || !s.date || !s.time || !s.employeeId) {
      conflicts.push({ slot: s, reason: 'Ungültiger Slot' });
      continue;
    }
    if (!planErlaubt(planZeilen, s.employeeId, s.date, planStandortId, { start: s.time, dauerMin: dur })) {
      conflicts.push({ slot: s, reason: 'Mitarbeiter zu dieser Zeit nicht an diesem Standort eingeplant' });
      continue;
    }
    try {
      const start_time = berlinLocalToUTC(s.date, s.time);
      const end_time = new Date(start_time.getTime() + dur * 60000);
      const { data: bk, error } = await supabase.from('bookings').insert({
        user_id: s.employeeId,
        owner_id: ownerId,
        service_id: serviceId || null,
        start_time: start_time.toISOString(),
        end_time: end_time.toISOString(),
        customer_name: customerName || null,
        customer_phone: customerPhone || null,
        customer_email: 'manual@booking.com',
        notes: notes || null,
        hausbesuch: !!hausbesuch,
        status: 'confirmed',
        lead_id: bezugLeadId,
        ...raumLeistungen.felder,
        ...(validatedBusinessId ? { business_id: validatedBusinessId } : {}),
        ...(einzelRaeume.get(s.roomId) || raum.felder)
      }).select().single();
      if (error) {
        conflicts.push({ slot: s, reason: error.code === '23P01' ? 'Slot bereits belegt' : raumBuchungsFehler(error) || 'Datenbankfehler' });
      } else {
        created.push({ id: bk.id, date: s.date, time: s.time, employeeId: s.employeeId, start_time: bk.start_time, end_time: bk.end_time });
      }
    } catch (err) {
      conflicts.push({ slot: s, reason: 'Datenbankfehler' });
    }
  }
  res.json({ created, conflicts, count: created.length });
});

// 6. Manual Booking (From Admin Panel)
app.post('/api/booking/manual-create', requireAuthAI, async (req, res) => {
  try {
    const { employeeId, title, start_time, end_time, customerName, customerPhone, leadId, serviceId } = req.body;
    const ownerId = req.auth.tenantId; // never trust body — always from JWT
    const raumLeistungen = raumLeistungenFelder(req.body.raumServiceIds);
    if (!raumLeistungen.ok) return res.status(400).json({ error: raumLeistungen.error });

    const therapistGuard = await validateTherapist(supabase, employeeId, ownerId);
    if (!therapistGuard.ok) {
      return res.status(therapistGuard.status || 400).json({ error: therapistGuard.error });
    }

    const resolvedServiceId = serviceId || req.body.service_id;
    if (resolvedServiceId) {
      const serviceGuard = await validateAuthenticatedService(supabase, resolvedServiceId, ownerId);
      if (!serviceGuard.ok) {
        return res.status(serviceGuard.status || 400).json({ error: serviceGuard.error });
      }
    }

    const insertData = {
      owner_id: ownerId,
      user_id: employeeId,
      customer_name: customerName || null,
      customer_phone: customerPhone || null,
      start_time: start_time,
      end_time: end_time,
      customer_email: 'manual@booking.com',
      status: 'confirmed',
      // Der einzige Aufrufer war kalender.js (seit 31.10.2026 archiviert) — heute ruft kein
      // Frontend diesen Endpunkt. Er tippte den Namen ohne Patientenauswahl. Der Endpunkt nimmt den Bezug trotzdem entgegen, damit
      // dieser Weg nicht die nächste Quelle beziehungsloser Termine wird.
      lead_id: await pruefeLeadId(leadId, ownerId),
      ...raumLeistungen.felder
    };
    if (resolvedServiceId) insertData.service_id = resolvedServiceId;

    const { data, error } = await supabase.from('bookings').insert(insertData).select().single();

    if (error) {
      if (raumBuchungsFehler(error)) return res.status(409).json({ error: raumBuchungsFehler(error) });
      if (error.code === '23P01') {
        return res.status(409).json({ error: 'Slot bereits belegt — bitte einen anderen Zeitpunkt wählen.' });
      }
      throw error;
    }
    res.json({ success: true, booking: data });
  } catch (err) {
    res.status(500).json({ error: 'Interner Serverfehler' });
  }
});

// 6b. Update Booking — status, reschedule (From Admin Panel)
app.patch('/api/booking/:id', requireAuthAI, async (req, res) => {
  try {
    const bookingId = req.params.id;
    const { status, start_time, end_time, cancellation_reason } = req.body;
    const ownerId = req.auth.tenantId;

    const updates = {};
    if (status !== undefined) updates.status = status;
    if (start_time !== undefined) updates.start_time = start_time;
    if (end_time !== undefined) updates.end_time = end_time;
    if (cancellation_reason !== undefined) updates.cancellation_reason = cancellation_reason;

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: 'Keine Felder zum Aktualisieren angegeben.' });
    }

    const { data: existingBooking, error: fetchErr } = await supabase
      .from('bookings')
      .select('*')
      .eq('id', bookingId)
      .eq('owner_id', ownerId)
      .maybeSingle();

    if (fetchErr) {
      return res.status(500).json({ error: 'Interner Serverfehler' });
    }
    if (!existingBooking) {
      return res.status(404).json({ error: 'Buchung nicht gefunden oder keine Berechtigung.' });
    }

    if (existingBooking.user_id) {
      const therapistGuard = await validateExistingBookingTherapist(supabase, existingBooking.user_id, ownerId);
      if (!therapistGuard.ok) {
        return res.status(therapistGuard.status || 400).json({ error: therapistGuard.error });
      }
    }
    if (existingBooking.service_id) {
      const serviceGuard = await validateAuthenticatedService(supabase, existingBooking.service_id, ownerId);
      if (!serviceGuard.ok) {
        return res.status(serviceGuard.status || 400).json({ error: serviceGuard.error });
      }
    }

    const { data, error } = await supabase
      .from('bookings')
      .update(updates)
      .eq('id', bookingId)
      .eq('owner_id', ownerId)
      .select()
      .maybeSingle();

    if (error) {
      if (error.code === '23P01') return res.status(409).json({ error: 'Zeitkonflikt — dieser Slot ist bereits belegt.' });
      if (error.code === '23514') return res.status(409).json({ error: error.message });
      throw error;
    }
    if (!data) return res.status(404).json({ error: 'Buchung nicht gefunden oder keine Berechtigung.' });

    res.json({ success: true, booking: data });
  } catch (err) {
    res.status(500).json({ error: 'Interner Serverfehler' });
  }
});

// --- Phase 2: AI-driven Rezept-Workflow ---

function stripDataUriPrefix(b64) {
  if (!b64) return null;
  const m = String(b64).match(/^data:[^;]+;base64,(.+)$/);
  return m ? m[1] : b64;
}

// Upload: accept base64 image, store to Supabase Storage, run OCR + validators,
// return the parsed draft (NO DB write yet — user confirms first).
app.post('/api/rezept/upload', requireAuthAI, (_req, res) => {
  // OCR remains closed before decoding, storage or provider work. Barcode import stays local.
  return res.status(503).json({ success: false, code: 'AI_OCR_DISABLED',
    error: 'KI-Bilderkennung ist deaktiviert. Bitte Barcode einlesen oder Rezept manuell erfassen.' });
});

app.post('/api/rezept/confirm', requireAuthAI, async (req, res) => {
  try {
    const tenantId = req.auth.tenantId;
    const userId = req.auth.userId;
    const {
      storage_path,
      parsed,                  // possibly user-edited
      proceed_anyway = false,  // user clicked "Proceed despite warnings"
      proceed_reason = null,   // required explanation when proceed_anyway is true
      // Seit 06.09.2026 entscheidet die MASKE, wer der Patient ist — sie zeigt
      // den Befund vor dem Speichern an ("Bestehender Patient gefunden" /
      // "Neuer Patient"). Diese beiden Felder tragen diese Entscheidung her.
      patient_id: gewaehlterPatient = null,
      patient_neu: patientIstNeu = false
    } = req.body || {};

    if (!parsed) return res.status(400).json({ error: 'parsed required' });
    // Vor jedem Schreiben: der CHECK aus 0192 griffe erst nach der Patientenanlage.
    if (storage_path && !istPraxisPfad(storage_path, tenantId)) {
      return res.status(400).json({ error: 'Ungültiger Dateipfad für das Verordnungsbild.' });
    }

    let erfassung;
    try { erfassung = validiereBarcodeErfassung(req.body?.erfassung); }
    catch (e) { return res.status(400).json({ error: e.message }); }

    const patient = parsed.patient || {};
    const arzt = parsed.arzt || {};
    const rezept = parsed.rezept || {};
    let entlassFelder;
    try { entlassFelder = entlassFelderAusRezept(rezept); }
    catch (e) { return res.status(422).json({ code: e.code, error: e.message, field: 'entlassmanagement' }); }
    let therapieBereich;
    try { therapieBereich = therapieBereichAusRezept(rezept); }
    catch (e) { return res.status(422).json({ code: e.code, error: e.message, field: 'therapiebereich' }); }

    // Reine Eingabeprüfungen VOR jedem Schreiben (Neutest Live-Gesamttest 10.12.2026):
    // vorher standen sie hinter Patientenanlage und Arzt-Register. Eine 422 (z. B. 136
    // Einheiten) hinterließ so einen angelegten Patienten — und weil die Maske danach
    // weiter „Neuer Patient" meldet, legte jeder neue Versuch einen weiteren an.
    let artFelder;
    let bgFelder;
    try {
      artFelder = artFelderAusRezept(rezept, { neu: true });
      bgFelder = bgFelderAusRezept(rezept, { art: artFelder.rezeptart, explicitArt: false });   // nur bei BG
    } catch (e) { return res.status(400).json({ error: e.message }); }

    const itemsPruefung = pruefeHeilmittelItems(rezept.heilmittel_items, {
      therapie_bereich: rezept.therapiebereich, einzelEinheiten: rezept.anzahl_einheiten,
      is_blanko: !!rezept.is_blanko, diagnosegruppe: rezept.diagnosegruppe,
    });
    if (!itemsPruefung.ok) {
      return res.status(422).json({ error: itemsPruefung.error });
    }
    const ergoGesperrt = await ergoSperreBeimSpeichern(supabase, { tenantId, rezept });
    if (ergoGesperrt) return res.status(422).json({ error: ergoGesperrt.message, code: ergoGesperrt.code });
    // Übernommene Ergo-Verordnung: ein Vermerk, der nicht stimmen kann (30 von 10 Einheiten) oder über der zulässigen Menge liegt, kommt gar nicht erst hinein.
    try {
      const mengen = { heilmittel_items: itemsPruefung.items, anzahl_einheiten: itemsPruefung.summeEinheiten ?? rezept.anzahl_einheiten };
      pruefeAltsystemVermerk({ therapie_bereich: therapieBereich, hinweise: rezept.therapieziele, behandlungsbeginn: rezept.behandlungsbeginn, ...mengen }, undefined,
        mengenDeckel({ ...rezept, ...artFelder, ...mengen, ausstellungsdatum: arzt.ausstellungsdatum, patient_geburtsdatum: patient.geburtsdatum || null }, therapieBereich));
    } catch (e) { if (e.status !== 422) throw e; return res.status(422).json({ code: e.code, error: e.message, field: 'hinweise' }); }

    // --- Patient: erst die Wahl der Maske, dann erst raten ---
    let patientId = null;
    const dob = patient.geburtsdatum || null;
    const fn = (patient.first_name || '').trim();
    const ln = (patient.last_name || '').trim();

    // Eine mitgeschickte id wird NIE ungeprueft uebernommen. Der Schreibweg
    // laeuft mit service-role, also ohne Zeilensicherheit — eine fremde id
    // wuerde die Verordnung an einen Patienten eines anderen Mandanten haengen
    // und PostgREST meldete dabei keinen Fehler. (guvenlik/REGISTER.md S-18;
    // die Luecke bestand auch unter RLS, weil die Policy nur den `owner_id` der
    // Zeile selbst prueft, nicht den des referenzierten Patienten.)
    if (gewaehlterPatient) {
      const { data: eigener } = await supabase
        .from('leads').select('id')
        .eq('id', gewaehlterPatient).eq('owner_id', tenantId).maybeSingle();
      if (!eigener) return res.status(403).json({ error: 'Patient gehört nicht zu dieser Praxis' });
      patientId = eigener.id;
    }

    // Sagt die Maske "neuer Patient", wird NICHT nachtraeglich doch noch
    // gesucht: sonst widerspricht der Speicherweg dem, was der Anwender
    // gerade auf dem Bildschirm gelesen hat.
    if (!patientId && !patientIstNeu && dob && (fn || ln)) {
      // Gemeinsamer Abgleich (booking/lead-aus-anfrage.js): beide Namen Pflicht, keine
      // Platzhalter, mehrdeutig = kein Treffer → neue Akte statt falscher (fonksiyon-ustasi 21.10.2026).
      const treffer = await findeLeadNachNameGeburt(supabase, { ownerId: tenantId, vorname: fn, nachname: ln, geburtsdatum: dob });
      const matches = treffer && treffer !== 'mehrdeutig' ? [treffer] : [];

      if (matches && matches.length) {
        patientId = matches[0].id;
        // Backfill contact info the employee just collected
        const patch = {};
        if (patient.email) patch.email = patient.email;
        if (patient.phone) patch.phone = patient.phone;
        if (patient.versichertennummer) patch.versichertennummer = patient.versichertennummer;
        if (patient.krankenkasse) patch.krankenkasse = patient.krankenkasse;
        if (!matches[0].krankenkasse_ik) {
          const ik = kartenIkNormalisieren(patient.krankenkasse_ik);
          if (ik) patch.krankenkasse_ik = ik;
        }
        // Fahrtenbuch: strukturlu adres backfill (yalnızca eksikse doldur — kullanıcı manuel düzeltiyorsa override yapma)
        if (patient.street) patch.street = patient.street;
        if (patient.plz) patch.plz = patient.plz;
        if (patient.city) patch.city = patient.city;
        if (Object.keys(patch).length) {
          await supabase.from('leads').update(patch).eq('id', patientId);
        }
      }
    }

    if (!patientId) {
      const fullName = patient.name || [fn, ln].filter(Boolean).join(' ') || null;
      const { data: newLead, error: leadErr } = await supabase
        .from('leads')
        .insert({
          owner_id: tenantId,
          first_name: fn || null,
          last_name: ln || null,
          title: fullName,
          geburtsdatum: dob,
          // Die OCR liefert gelegentlich "w" statt "f" — leads.geschlecht hat
          // aber einen CHECK auf ('m','f','d'), und der kippte bisher die
          // gesamte Patientenanlage. Unbekanntes wird zu null statt zum Fehler.
          geschlecht: normalisiereGeschlecht(patient.geschlecht),
          versichertennummer: patient.versichertennummer || null,
          krankenkasse: patient.krankenkasse || null,
          krankenkasse_ik: kartenIkNormalisieren(patient.krankenkasse_ik),
          email: patient.email || null,
          phone: patient.phone || null,
          // Fahrtenbuch: strukturlu kolonlar (eski tek string yerine)
          street: patient.street || null,
          plz: patient.plz || null,
          city: patient.city || null,
          hausbesuch: !!rezept.hausbesuch,   // S3.1: Spalte, nicht metadata
          status: 'booked',
          metadata: {
            versichertennummer: patient.versichertennummer || null,
            krankenkasse: patient.krankenkasse || null
          }
        })
        .select('id')
        .single();
      if (leadErr) throw leadErr;
      patientId = newLead.id;
    }

    // --- Arzt ins Register übernehmen (LANR = Identität, siehe lib/arzt-registry.js) ---
    const arztResult = await resolveOrCreateArzt(supabase, tenantId, {
      name:         arzt.name,
      lanr:         arzt.lanr,
      bsnr:         arzt.bsnr,
      adresse:      arzt.adresse,
      fachrichtung: arzt.fachrichtung,
      praxis_name:  arzt.praxis_name
    }, { quelle: erfassung ? 'import' : 'ocr' });
    const arztId = arztResult.id;

    // --- Re-validate with possibly edited fields ---
    const rezeptForValidator = rezeptEingabe(rezept, arzt, dob, entlassFelder);
    const validation = pruefungNachArt(validateRezept(rezeptForValidator), { rezeptart: artFelder.rezeptart, anzahl: itemsPruefung.summeEinheiten ?? rezept.anzahl_einheiten });

    const rezeptTyp = rezept.is_blanko ? 'blanko' : (rezept.is_lhb_bvb ? 'lhb_bvb' : 'standard');
    const { entwurf, gruende: entwurfGruende } = entwurfStand({ proceedAnyway: proceed_anyway, validation });

    // --- Kostenträger-IK und Heilmittel-Position: seit Ops #289 in
    // ./lib/rezept-felder.js, weil `PATCH /api/rezept/:id` (ÄNDERN) dieselbe
    // Auflösung braucht — siehe dortigen Dateikopf. ---
    const kostentraegerIk = await kostentraegerIkAufloesen(supabase, patient);
    const heilmittelPosition = heilmittelPositionAufloesen(rezept, await ersatzBereichLaden(supabase, { tenantId, rezept }));
    // Gespeichert wird wie verordnet; in Logopädie und Ergotherapie kommt die zulässige Menge je Zeile dazu.
    const finalItems = itemsMitDeckel({
      ...rezept, ...artFelder, ...entlassFelder, heilmittel_items: itemsPruefung.items, heilmittel_position: heilmittelPosition,
      anzahl_einheiten: itemsPruefung.summeEinheiten ?? rezept.anzahl_einheiten, ausstellungsdatum: arzt.ausstellungsdatum, patient_geburtsdatum: dob,
    }, therapieBereich, rezept.aufteilung);
    const finalAnzahl = itemsPruefung.summeEinheiten ?? (rezept.anzahl_einheiten ?? null);
    const finalVorrangig = (itemsPruefung.items && itemsPruefung.items[0]?.einheiten) ?? rezept.vorrangig_einheiten ?? null;

    let schienenInsert = {};
    if (rezept.schienen !== undefined) {
      const schienenPruef = pruefeSchienenEingabe(rezept.schienen, {
        ...rezept, therapie_bereich: therapieBereich, heilmittel_items: finalItems, heilmittel_position: heilmittelPosition,
      });
      if (!schienenPruef.ok) return res.status(422).json({ code: schienenPruef.code, error: schienenPruef.error, field: 'schienen' });
      schienenInsert = { schienen: schienenPruef.schienen };
    }

    // --- Insert prescription row ---
    const insertPayload = {
        owner_id: tenantId,
        patient_id: patientId,
        arzt_id: arztId,
        ...entlassFelder,
        ...artFelder,   // rezeptart (ausdrücklich), behandlungsanlass, nagel — PE-006 A
        ...bgFelder,    // bg_* (nur bei BG) — PE-006 B
        ...schienenInsert,
        image_storage_path: storage_path || null,
        image_uploaded_at: storage_path ? new Date().toISOString() : null,
        status: entwurf ? 'parsed' : 'confirmed',
        rezept_typ: rezeptTyp,
        icd10: rezept.icd10 || null,
        icd10_2: rezept.icd10_2 || null,
        diagnose_freitext: rezept.diagnose_text || null,
        diagnosegruppe: rezept.diagnosegruppe || null,
        leitsymptomatik: rezept.leitsymptomatik || null,
        pat_leitsymptomatik: rezept.pat_leitsymptomatik || null,
        hinweise: rezept.therapieziele || null,
        therapie_bereich: therapieBereich,
        heilmittel: rezept.heilmittel || null,
        heilmittel_items: finalItems,
        vorrangig_einheiten: finalVorrangig,
        ergaenzendes_heilmittel: rezept.ergaenzendes_heilmittel || null,
        ergaenzend_einheiten: rezept.anzahl_ergaenzend ?? null,
        // Physio-Zusatzpositionen (0089): nur gueltige Werte, sonst NULL — CHECKs in der DB.
        ergaenzend_position: /^[X0-9][0-9]{4}$/.test(rezept.ergaenzend_position || '') ? rezept.ergaenzend_position : null,
        hausbesuch_ort: rezept.hausbesuch && ['haeuslich', 'soziale_einrichtung', 'tagespflege_kurzzeit_betreut'].includes(rezept.hausbesuch_ort) ? rezept.hausbesuch_ort : null,
        doppelbehandlung: !!rezept.doppelbehandlung,
        heilmittel_feld_text: rezept.heilmittel_feld_text || null,
        heilmittel_position: heilmittelPosition,
        anzahl_einheiten: finalAnzahl,
        frequenz: rezept.frequenz || null,
        ausstellungsdatum: arzt.ausstellungsdatum || null,
        behandlungsbeginn: rezept.behandlungsbeginn || null,
        is_dringend: !!rezept.is_dringend,
        hausbesuch: !!rezept.hausbesuch,
        is_blanko: !!rezept.is_blanko,
        is_lhb_bvb: !!rezept.is_lhb_bvb,
        zuzahlung_befreit: !!rezept.zuzahlung_befreit,
        bericht_angefordert: !!rezept.bericht_angefordert,
        bericht_status: rezept.bericht_status || 'offen',
        unterschrift_vorhanden: rezept.unterschrift_vorhanden ?? null,
        signature_confidence: rezept.signature_confidence || null,
        doctor_lanr: arzt.lanr || null,
        doctor_bsnr: arzt.bsnr || null,
        // Zwei getrennte IK (gkv-302, 30.09.2026): Karten-IK aus der Maske,
        // Kostenträger-IK immer daraus abgeleitet (lib/rezept-felder.js).
        krankenkasse_ik: kartenIkNormalisieren(patient.krankenkasse_ik),
        kostentraeger_ik: kostentraegerIk,
        gueltig_bis: ermittleGueltigBis(validation.computed, entlassFelder),
        computed: computedMitErfassung(validation.computed, erfassung),
        warnings: validation.warnings || null,
        blockers_overridden: proceed_anyway ? (validation.blockers || null) : null,
        confirmed_by: entwurf ? null : userId,
        confirmed_at: entwurf ? null : new Date().toISOString(),
        proceed_anyway: !!proceed_anyway,
        total_bonuses_eur: validation.computed?.total_bonuses_eur ?? null,
    };
    let { data: rx, error: rxErr } = await supabase
      .from('prescriptions')
      .insert(insertPayload)
      .select('id, updated_at')
      .single();
    if (rxErr && istFehlendeSchienenSpalte(rxErr)) {
      if (schienenInsert.schienen?.length) {
        return res.status(503).json({ code: 'SCHIENEN_SPALTE_FEHLT', error: 'Schienen können erst gespeichert werden, wenn Datenbank-Migration 0196 eingespielt ist.' });
      }
      const { schienen: _weg, ...ohneSchienen } = insertPayload;
      ({ data: rx, error: rxErr } = await supabase.from('prescriptions').insert(ohneSchienen).select('id, updated_at').single());
    }
    if (rxErr?.code === '23514' && /prescriptions_entlass/.test(rxErr.message || '')) return res.status(422).json({ code: 'ENTLASSDATEN_UNGUELTIG', error: 'Entlassdaten widersprechen dem gespeicherten Verordnungstyp.', field: 'entlassmanagement' });
    if (rxErr?.code === '23514' && /prescriptions_schienen/.test(rxErr.message || '')) return res.status(422).json({ code: 'SCHIENEN_UNGUELTIG', error: 'Ungültige Angaben zu den Schienen.', field: 'schienen' });
    if (rxErr) throw rxErr;

    // --- Validation snapshot (audit trail) ---
    const overriddenRules = proceed_anyway
      ? (validation.blockers || []).map(b => b.code)
      : [];
    await supabase.from('prescription_validations').insert({
      prescription_id: rx.id,
      engine: validation.engine || 'standard',
      input_snapshot: { ...rezeptForValidator, diagnose_freitext: undefined },
      result: validation,
      ok: !!validation.ok,
      warnings_count: (validation.warnings || []).length,
      blockers_count: (validation.blockers || []).length,
      proceeded_anyway: !!proceed_anyway,
      overridden_rules: overriddenRules.length ? overriddenRules : null,
      proceed_reason: proceed_anyway ? (proceed_reason || 'Kein Grund angegeben') : null,
      validated_by: userId
    });

    res.json({
      success: true,
      prescription_id: rx.id,
      patient_id: patientId,
      arzt_id: arztId,
      rezept_typ: rezeptTyp,
      status: entwurf ? 'parsed' : 'confirmed',
      updated_at: rx.updated_at,
      heilmittel_items: finalItems,
      entwurf_gruende: entwurfGruende,
      validation
    });
  } catch (err) {
    console.error('[rezept/confirm]', err);
    res.status(500).json({ error: err.message });
  }
});

// Ändern: die Muster-13-Maske schreibt eine bestehende Verordnung — seit
// Ops #289 über den Server, genau wie ANLEGEN es seit dem 06.09.2026 schon
// tut (`POST /api/rezept/confirm` oben). Bis dahin schrieb
// `schreibeVerordnung()` (module/verordnung-maske.js, Update-Zweig) direkt
// aus dem Browser nach Supabase, geschützt durch die Zeilensicherheit.
//
// Drei Auflagen von `guvenlik` (Sicil-Eintrag zur RLS→service-role-
// Verschiebung — dieselben wie bei `/rezept/confirm`, hier zwingend, weil ein
// UPDATE mit service-role eine fremde Zeile treffen KÖNNTE, ohne dass
// PostgREST einen Fehler meldet):
//   1. owner_id nur aus dem JWT (req.auth.tenantId), nie aus dem Rumpf.
//   2. Betrifft die Änderung 0 Zeilen → 403/404, kein stilles "gespeichert".
//   3. Eine mitgeschickte patient_id wird gegen owner_id geprüft.
// Dazu `onprem` O-44: keine neue Adresskonstante — die Maske nimmt weiterhin
// `apiBasis` aus `setzeMaskeBruecke()`.
//
// Was NICHT hier passiert: Patientenstammdaten ändern (`leads`). Das läuft
// weiterhin über `verordnungPatientenAbgleich()` (Ops #268, eigener,
// RLS-geschützter Weg) — diese Route rührt nur `prescriptions` an.
// `patient_id` wird deshalb nur geprüft, wenn mitgeschickt (Verordnung einem
// anderen Patienten zuordnen), nicht verändert, wenn sie fehlt.
//
// Ops #167 (GoBD-Unveränderlichkeit) bleibt eine eigene, offene Aufgabe: der
// DB-Trigger für ALLE Schreibwege auf `prescriptions` fehlt weiterhin — die
// Sperre unten ist kein Ersatz dafür, nur eine Vorstufe auf diesem einen Weg.
// Bewusst NICHT hier miterledigt: ein DB-Trigger ist die einzige Sperre, die
// auch künftige Schreibwege trifft, die diese Route nicht durchlaufen; eine
// Anwendungs-Sperre in genau einer Route wäre die "Frontend-Riegel"-Falle aus
// #167 nur eine Ebene tiefer. #167 bleibt offen und wird hier nicht geschlossen.
app.patch('/api/rezept/:id', requireAuthAI, async (req, res) => {
  try {
    const tenantId = req.auth.tenantId;
    const id = req.params.id;
    const {
      parsed,
      patient_id: gewaehlterPatient = null,
      proceed_anyway = false,
      proceed_reason = null,
      expected_updated_at = null
    } = req.body || {};
    if (!parsed) return res.status(400).json({ error: 'parsed required' });

    const patient = parsed.patient || {};
    const arzt = parsed.arzt || {};
    const rezept = parsed.rezept || {};
    let entlassFelder;
    try { entlassFelder = entlassFelderAusRezept(rezept); }
    catch (e) { return res.status(422).json({ code: e.code, error: e.message, field: 'entlassmanagement' }); }

    // --- Requirement 2 zuerst: existiert die Zeile, gehört sie diesem Mandanten? ---
    const { data: bestehend, error: findErr } = await supabase
      .from('prescriptions')
      .select('id, owner_id, therapie_bereich, status, updated_at, computed, abrechnung_status, belegnummer, hinweise, behandlungsbeginn, rezeptart, rezept_typ, entlassmanagement, entlassungsdatum, heilmittel_position, ergaenzend_position, heilmittel_items, is_blanko, bg_traeger_name, bg_traeger_anschrift, bg_unfalltag, bg_aktenzeichen, bg_kostenzusage_datum, bg_kostenzusage_zeichen, bg_einverstaendnis_am, verordner_art')
      .eq('id', id)
      .maybeSingle();
    if (findErr) return res.status(500).json({ error: findErr.message });
    if (!bestehend) return res.status(404).json({ error: 'Verordnung nicht gefunden' });
    if (bestehend.owner_id !== tenantId) return res.status(403).json({ error: 'Kein Zugriff' });
    // K-4 (#419): Optimistic Locking gegen stille Überschreibung aus parallelen Tabs.
    const konflikt = { code: 'KONFLIKT_VERALTET', error: 'Diese Verordnung wurde inzwischen an anderer Stelle geändert. Ihre Änderungen sind noch nicht gespeichert, Ihre Eingaben bleiben in der Maske. Bitte die Verordnung neu öffnen und die Änderungen dort noch einmal eintragen.' };
    if (standVeraltet(expected_updated_at, bestehend.updated_at)) return res.status(409).json({ ...konflikt, updated_at: bestehend.updated_at });
    let computed;
    try { computed = computedMitErfassung(null, req.body?.erfassung, bestehend.computed); }
    catch (e) { return res.status(400).json({ error: e.message }); }

    // Vorstufe zu Ops #167 (siehe Dateikopf oben): eine bereits eingereichte
    // oder abgeschlossene Verordnung darf sich nicht mehr leise von der
    // gesendeten DTA-Datei entfernen — Korrekturverfahren und ZAA-Absetzung
    // würden sonst auf einer Grundlage stehen, die es in der Datenbank nicht
    // mehr gibt. Dieselben zwei Bedingungen wie im Frontend-Riegel
    // (`schreibRiegel()`, module/verordnung-maske.js) — SPIEGEL, wie
    // `einreichbar.js` es schon mit module/podologie-abrechnung.js hält: eine
    // Belegnummer wird bei der DTA-Erzeugung einmal vergeben und nie wieder
    // geändert (härteres Signal als der Status), 'abgerechnet'/'storniert'/
    // 'archiviert' auf der podologischen Achse deckt die rohen Spaltenwerte
    // in_abrechnung/gesendet/accepted/paid/storniert/archiviert ab (die
    // Spalte speichert nie das Wort "abgerechnet" selbst).
    const podoStatus = statusAusAbrechnungStatus(bestehend.abrechnung_status);
    if (bestehend.belegnummer || ['abgerechnet', 'storniert', 'archiviert'].includes(podoStatus)) {
      return res.status(409).json({
        error: bestehend.belegnummer
          ? `Diese Verordnung wurde bereits an die Kasse übermittelt (Beleg ${bestehend.belegnummer}) und kann nicht mehr geändert werden.`
          : `Diese Verordnung steht auf „${podoStatus}" und kann nicht mehr geändert werden.`,
      });
    }

    // --- Requirement 3: eine mitgeschickte Patienten-id nie ungeprüft übernehmen ---
    let patientId = null;
    if (gewaehlterPatient) {
      const { data: eigener } = await supabase
        .from('leads').select('id')
        .eq('id', gewaehlterPatient).eq('owner_id', tenantId).maybeSingle();
      if (!eigener) return res.status(403).json({ error: 'Patient gehört nicht zu dieser Praxis' });
      patientId = eigener.id;
    }

    // --- Re-validate mit den (möglicherweise editierten) Feldern ---
    // Sendet der Aufrufer das Entlass-Paar nicht, gilt der gespeicherte Stand.
    const rezeptForValidator = rezeptEingabe(rezept, arzt, patient.geburtsdatum,
      'entlassmanagement' in entlassFelder ? entlassFelder : bestehend);
    // Ergo/Logo/Physio: erster Behandlungstag aus den Sitzungen, nur für die Prüfung. Er steht weder im Patch noch im Prüfprotokoll.
    const patchBeginn = { ...bestehend, ...behandlungsbeginnFuerPatch(rezept, bestehend) }.behandlungsbeginn || null;
    const beginnAbgeleitet = await abgeleiteterBeginn(supabase, {
      id, bereich: bestehend.therapie_bereich || rezept.therapiebereich, ausstellungsdatum: arzt.ausstellungsdatum,
      behandlungsbeginn: patchBeginn, icd10: rezept.icd10, icd10_2: rezept.icd10_2, diagnosegruppe: rezept.diagnosegruppe,
      is_blanko: !!rezept.is_blanko, rezeptart: rezept.rezeptart || bestehend.rezeptart,
    });
    const nurAbgeleiteterTag = beginnAbgeleitet.behandlungsbeginn && beginnAbgeleitet.behandlungsbeginn !== patchBeginn
      ? beginnAbgeleitet.behandlungsbeginn : null;
    let validation = pruefeMitBeginn(validateRezept, rezeptForValidator, beginnAbgeleitet, bestehend.therapie_bereich || rezept.therapiebereich);

    const kostentraegerIk = await kostentraegerIkAufloesen(supabase, patient);
    const heilmittelPosition = heilmittelPositionAufloesen(rezept,
      await ersatzBereichLaden(supabase, { tenantId, rezept, gespeichert: bestehend.therapie_bereich }));

    // --- Verordnungsart (PE-006 A): Wechsel nur ohne festgeschriebene Rechnung ---
    let artFelder; let bgFelder;
    try {
      artFelder = artFelderAusRezept(rezept, { neu: false });
      const wirksameArt = artFelder.rezeptart ?? (['kassen', 'privat', 'selbstzahler', 'bg'].includes(bestehend.rezeptart) ? bestehend.rezeptart : 'kassen');
      validation = pruefungNachArt(validation, { rezeptart: wirksameArt, anzahl: rezept.anzahl_einheiten ?? (rezept.heilmittel_items || []).reduce((n, i) => n + (Number(i?.einheiten) || 0), 0) });
      bgFelder = bgFelderAusRezept(rezept, { art: wirksameArt, explicitArt: artFelder.rezeptart !== undefined });
    } catch (e) { return res.status(400).json({ error: e.message }); }
    let statusZuruecksetzen = false;
    if (artFelder.rezeptart !== undefined || Object.keys(bgFelder).length) {
      const { data: rechnungen, error: reErr } = await supabase
        .from('invoices').select('id')
        .eq('owner_id', tenantId)
        .or(`prescription_id.eq.${id},verordnung_id.eq.${id}`)
        .in('status', ['sent', 'paid'])
        .limit(1);
      if (reErr) return res.status(500).json({ error: reErr.message });
      const wechsel = rezeptartWechselPruefen({
        bestehend: bestehend.rezeptart, neu: artFelder.rezeptart,
        hatFestgeschriebeneRechnung: !!(rechnungen && rechnungen.length),
      });
      if (!wechsel.ok) return res.status(wechsel.status).json({ error: wechsel.error });
      // BG-Angaben (Empfänger, Unfalltag …) stehen auf der festgeschriebenen Rechnung — nicht still ändern.
      if (rechnungen && rechnungen.length && bgAenderungGesperrt(bestehend, bgFelder)) {
        return res.status(409).json({ error: 'Zu dieser Verordnung gibt es eine Rechnung. Die BG-Angaben lassen sich erst nach Storno der Rechnung ändern.' });
      }
      statusZuruecksetzen = wechsel.statusZuruecksetzen && bestehend.abrechnung_status === 'bereit';
    }

    let patchItemsFelder = {};
    const istPatchBlanko = rezept.is_blanko !== undefined ? !!rezept.is_blanko : !!bestehend.is_blanko;
    if (rezept.heilmittel_items !== undefined) {
      const itemsPruefung = pruefeHeilmittelItems(rezept.heilmittel_items, {
        therapie_bereich: rezept.therapiebereich || bestehend.therapie_bereich, einzelEinheiten: rezept.anzahl_einheiten,
        is_blanko: istPatchBlanko, diagnosegruppe: rezept.diagnosegruppe ?? bestehend.diagnosegruppe,
      });
      if (!itemsPruefung.ok) {
        return res.status(422).json({ error: itemsPruefung.error });
      }
      const finalItems = itemsPruefung.items;
      patchItemsFelder = {
        heilmittel_items: finalItems,
        vorrangig_einheiten: (finalItems && finalItems[0]?.einheiten) ?? rezept.vorrangig_einheiten ?? null,
        ...(itemsPruefung.summeEinheiten !== null ? { anzahl_einheiten: itemsPruefung.summeEinheiten } : {})
      };
    } else {
      // B-06 (Live-Gesamttest 10.12.2026): ohne heilmittel_items schrieb dieser Zweig
      // anzahl_einheiten ungeprüft (136 kam durch). Dieselbe Grenze 1–60 wie oben.
      const nurEinheiten = pruefeHeilmittelItems(null, { einzelEinheiten: rezept.anzahl_einheiten });
      if (!nurEinheiten.ok) return res.status(422).json({ error: nurEinheiten.error });
    }
    // Physio-Zusatzpositionen (0089): nur gueltige Werte, sonst NULL — CHECKs in der DB.
    const ergaenzendPosition = /^[X0-9][0-9]{4}$/.test(rezept.ergaenzend_position || '') ? rezept.ergaenzend_position : null;
    // Geprüft wird der Stand nach dem Speichern: heilmittel_items und der Fachbereich bleiben ohne Angabe stehen,
    // beide Positionsfelder und der Blanko-Haken werden immer ersetzt (fehlend = leer).
    const ergoGesperrt = await ergoSperreBeimSpeichern(supabase, { tenantId, gespeichert: bestehend.therapie_bereich, vorher: bestehend, rezept: {
      heilmittel_position: heilmittelPosition, ergaenzend_position: ergaenzendPosition, is_blanko: !!rezept.is_blanko,
      heilmittel_items: 'heilmittel_items' in patchItemsFelder ? patchItemsFelder.heilmittel_items : bestehend.heilmittel_items,
      heilmittel: rezept.heilmittel, heilmittel_feld_text: rezept.heilmittel_feld_text, rezept_typ: rezept.rezept_typ,
      rezeptart: artFelder.rezeptart ?? bestehend.rezeptart,
      verordner_art: 'verordner_art' in artFelder ? artFelder.verordner_art : bestehend.verordner_art,
    } });
    if (ergoGesperrt) return res.status(422).json({ error: ergoGesperrt.message, code: ergoGesperrt.code });
    const neuerStand = {
      ...rezept, rezeptart: artFelder.rezeptart ?? bestehend.rezeptart, ausstellungsdatum: arzt.ausstellungsdatum, patient_geburtsdatum: patient.geburtsdatum,
      entlassmanagement: rezeptForValidator.entlassmanagement, heilmittel_position: heilmittelPosition,
      anzahl_einheiten: patchItemsFelder.anzahl_einheiten ?? rezept.anzahl_einheiten,
    };
    let hinweise;
    try {
      hinweise = hinweiseFuerPatch(rezept.therapieziele, bestehend);   // Ergo: der Vermerk über alte Einheiten bleibt
      const bereich = bestehend.therapie_bereich || rezept.therapiebereich;
      const zeilen = 'heilmittel_items' in patchItemsFelder ? patchItemsFelder.heilmittel_items : bestehend.heilmittel_items;
      // Eine einzelne gespeicherte Zeile trägt noch die alte Menge, sie folgt erst unten der neuen.
      const heilmittel_items = zeilen?.length > 1 || 'heilmittel_items' in patchItemsFelder ? zeilen : null;
      pruefeAltsystemVermerk({ therapie_bereich: bereich, hinweise, behandlungsbeginn: patchBeginn, heilmittel_items: zeilen, anzahl_einheiten: neuerStand.anzahl_einheiten },
        undefined, mengenDeckel({ ...neuerStand, heilmittel_items }, bereich));
    } catch (e) { if (e.status !== 422) throw e; return res.status(422).json({ code: e.code, error: e.message, field: 'hinweise' }); }

    // --- Arzt ins Register übernehmen — derselbe Weg wie beim Anlegen. Erst hier, nach
    // allen Prüfungen: eine abgelehnte Änderung legt keinen Arzt mehr an (Neutest 10.12.2026). ---
    const arztResult = await resolveOrCreateArzt(supabase, tenantId, {
      name:         arzt.name,
      lanr:         arzt.lanr,
      bsnr:         arzt.bsnr,
      adresse:      arzt.adresse,
      fachrichtung: arzt.fachrichtung,
      praxis_name:  arzt.praxis_name
    }, { quelle: computed?.erfassung ? 'import' : 'ocr' });
    const arztId = arztResult.id;

    const istErgoBlankoPatch = (bestehend.therapie_bereich || rezept.therapiebereich) === 'ergo' && istPatchBlanko;
    if (!istErgoBlankoPatch) {
      Object.assign(patchItemsFelder, itemsNachAenderung({ rx: neuerStand, bereich: bestehend.therapie_bereich || rezept.therapiebereich,
        gesendet: patchItemsFelder.heilmittel_items, gespeichert: bestehend.heilmittel_items, wunsch: rezept.aufteilung }));
    }
    // Ergo: schon Erbrachtes muss in die neue Aufteilung passen, sonst steht es in der Antwort. Eine gewählte bleibt, wenn sie passt.
    const angepasst = istErgoBlankoPatch
      ? { items: null, hinweis: null }
      : await passeAnTermineAn(supabase, { id, bereich: bestehend.therapie_bereich || rezept.therapiebereich, hinweise, heilmittel: rezept.heilmittel, items: patchItemsFelder.heilmittel_items });
    if (angepasst.items) patchItemsFelder.heilmittel_items = angepasst.items;
    validation = await mitGespeicherterBestaetigung(supabase, { id, bereich: bestehend.therapie_bereich || rezept.therapiebereich, validation,
      rx: { ...neuerStand, heilmittel_items: patchItemsFelder.heilmittel_items } });

    let patchSchienenFelder = {};
    if (rezept.schienen !== undefined) {
      const schienenPruef = pruefeSchienenEingabe(rezept.schienen, {
        ...rezept,
        therapie_bereich: bestehend.therapie_bereich || rezept.therapiebereich,
        heilmittel_items: 'heilmittel_items' in patchItemsFelder ? patchItemsFelder.heilmittel_items : bestehend.heilmittel_items,
        heilmittel_position: heilmittelPosition,
      });
      if (!schienenPruef.ok) return res.status(422).json({ code: schienenPruef.code, error: schienenPruef.error, field: 'schienen' });
      patchSchienenFelder = { schienen: schienenPruef.schienen };
    }

    const { entwurf, gruende: entwurfGruende } = entwurfStand({ proceedAnyway: proceed_anyway, validation });
    const validationFuerDb = ohneAbgeleitetenBeginn(validation, nurAbgeleiteterTag);
    const status = entwurf ? 'parsed' : (bestehend.status === 'parsed' ? 'confirmed' : bestehend.status);
    const patch = {
      ...(status ? { status } : {}),
      ...(entwurf ? { confirmed_by: null, confirmed_at: null } : bestehend.status === 'parsed'
        ? { confirmed_by: req.auth.userId, confirmed_at: new Date().toISOString() } : {}),
      ...(patientId ? { patient_id: patientId } : {}),
      ...entlassFelder,
      ...artFelder,   // rezeptart, behandlungsanlass, nagel — nur was mitkam
      ...bgFelder,    // bg_* — nur bei BG bzw. beim ausdrücklichen Wechsel weg von BG (leert)
      ...patchSchienenFelder, // nur wenn schienen im PATCH mitkam (Punkt 8: weggelassen = bleibt unverändert)
      ...(statusZuruecksetzen || (entwurf && bestehend.abrechnung_status === 'bereit') ? { abrechnung_status: null } : {}),
      arzt_id: arztId,
      icd10: rezept.icd10 || null,
      icd10_2: rezept.icd10_2 || null,
      diagnose_freitext: rezept.diagnose_text || null,
      diagnosegruppe: rezept.diagnosegruppe || null,
      leitsymptomatik: rezept.leitsymptomatik || null,
      pat_leitsymptomatik: rezept.pat_leitsymptomatik || null,
      hinweise,
      heilmittel: rezept.heilmittel || null,
      ...patchItemsFelder,
      ergaenzendes_heilmittel: rezept.ergaenzendes_heilmittel || null,
      ergaenzend_einheiten: rezept.anzahl_ergaenzend ?? null,
      ergaenzend_position: ergaenzendPosition,
      hausbesuch_ort: rezept.hausbesuch && ['haeuslich', 'soziale_einrichtung', 'tagespflege_kurzzeit_betreut'].includes(rezept.hausbesuch_ort) ? rezept.hausbesuch_ort : null,
      doppelbehandlung: !!rezept.doppelbehandlung,
      heilmittel_feld_text: rezept.heilmittel_feld_text || null,
      heilmittel_position: heilmittelPosition,
      anzahl_einheiten: patchItemsFelder.anzahl_einheiten ?? (rezept.anzahl_einheiten ?? null),
      frequenz: rezept.frequenz || null,
      ausstellungsdatum: arzt.ausstellungsdatum || null,
      ...behandlungsbeginnFuerPatch(rezept, bestehend),
      ...rezeptTypFuerPatch(rezept, bestehend),
      is_dringend: !!rezept.is_dringend,
      hausbesuch: !!rezept.hausbesuch,
      is_blanko: !!rezept.is_blanko,
      is_lhb_bvb: !!rezept.is_lhb_bvb,
      zuzahlung_befreit: !!rezept.zuzahlung_befreit,
      bericht_angefordert: !!rezept.bericht_angefordert,
      bericht_status: rezept.bericht_status || 'offen',
      unterschrift_vorhanden: rezept.unterschrift_vorhanden ?? null,
      signature_confidence: rezept.signature_confidence || null,
      doctor_lanr: arzt.lanr || null,
      doctor_bsnr: arzt.bsnr || null,
      krankenkasse_ik: kartenIkNormalisieren(patient.krankenkasse_ik),
      kostentraeger_ik: kostentraegerIk,
      gueltig_bis: ermittleGueltigBis(validation.computed, rezeptForValidator),
      computed: computed?.erfassung ? { ...(validation.computed || {}), erfassung: computed.erfassung } : (validation.computed || null),
      warnings: validationFuerDb.warnings || null,
      blockers_overridden: proceed_anyway ? (validationFuerDb.blockers || null) : null,
      proceed_anyway: !!proceed_anyway,
      total_bonuses_eur: validation.computed?.total_bonuses_eur ?? null,
      updated_at: new Date().toISOString(),
    };

    // `.select('id')` ist der Fehlernachweis (Requirement 2): ein UPDATE ohne
    // Treffer meldet sonst keinen Fehler, nur eine leere Zeilenliste.
    // Der gelesene Stand steht noch einmal in der Bedingung: Zwischen Lesen und Schreiben kann jemand anders gespeichert haben.
    const schreiben = supabase.from('prescriptions').update(patch).eq('id', id).eq('owner_id', tenantId);
    let { data: upd, error: upErr } = await (bestehend.updated_at ? schreiben.eq('updated_at', bestehend.updated_at) : schreiben.is('updated_at', null))
      .select('id, updated_at');
    if (upErr && istFehlendeSchienenSpalte(upErr)) {
      if (patch.schienen?.length) {
        return res.status(503).json({ code: 'SCHIENEN_SPALTE_FEHLT', error: 'Schienen können erst gespeichert werden, wenn Datenbank-Migration 0196 eingespielt ist.' });
      }
      const { schienen: _weg, ...ohneSchienen } = patch;
      const q2 = supabase.from('prescriptions').update(ohneSchienen).eq('id', id).eq('owner_id', tenantId);
      ({ data: upd, error: upErr } = await (bestehend.updated_at ? q2.eq('updated_at', bestehend.updated_at) : q2.is('updated_at', null)).select('id, updated_at'));
    }
    if (upErr && istFestschreibungSchienenFehler(upErr)) {
      return res.status(409).json({ code: 'VERORDNUNG_FESTGESCHRIEBEN', error: 'Diese Verordnung ist bereits abgerechnet. Angaben zu Schienen können nicht mehr geändert werden (GoBD, § 302 SGB V).' });
    }
    if (upErr?.code === '23514' && /prescriptions_entlass/.test(upErr.message || '')) return res.status(422).json({ code: 'ENTLASSDATEN_UNGUELTIG', error: 'Entlassdaten widersprechen dem gespeicherten Verordnungstyp.', field: 'entlassmanagement' });
    if (upErr?.code === '23514' && /prescriptions_schienen/.test(upErr.message || '')) return res.status(422).json({ code: 'SCHIENEN_UNGUELTIG', error: 'Ungültige Angaben zu den Schienen.', field: 'schienen' });
    if (upErr?.code === 'PT409' && upErr?.message === 'HEILMITTEL_IN_VERWENDUNG') {
      return res.status(409).json({ code: 'HEILMITTEL_IN_VERWENDUNG', error: 'Ein bereits bei einem Termin verwendetes Heilmittel darf nicht entfernt oder verschoben werden.' });
    }
    if (upErr) return res.status(500).json({ error: upErr.message });
    if (!upd || !upd.length) {
      const { data: noch, error: nochErr } = await supabase.from('prescriptions').select('id').eq('id', id).eq('owner_id', tenantId).maybeSingle();
      if (nochErr) return res.status(500).json({ error: nochErr.message });
      return noch ? res.status(409).json(konflikt) : res.status(404).json({ error: 'Verordnung nicht gefunden' });
    }

    // --- Validation snapshot (audit trail) — derselbe Weg wie beim Anlegen ---
    const overriddenRules = proceed_anyway
      ? (validation.blockers || []).map(b => b.code)
      : [];
    await supabase.from('prescription_validations').insert({
      prescription_id: id,
      engine: validation.engine || 'standard',
      input_snapshot: { ...rezeptForValidator, diagnose_freitext: undefined },
      result: validationFuerDb,
      ok: !!validation.ok,
      warnings_count: (validation.warnings || []).length,
      blockers_count: (validation.blockers || []).length,
      proceeded_anyway: !!proceed_anyway,
      overridden_rules: overriddenRules.length ? overriddenRules : null,
      proceed_reason: proceed_anyway ? (proceed_reason || 'Kein Grund angegeben') : null,
      validated_by: req.auth.userId
    });

    return res.json({
      success: true,
      prescription_id: id,
      patient_id: patientId,
      arzt_id: arztId,
      status,
      updated_at: upd[0].updated_at,   // Stand aus der Datenbank (Trigger), sonst meldet das nächste Speichern einen falschen Konflikt
      ...('heilmittel_items' in patchItemsFelder ? { heilmittel_items: patchItemsFelder.heilmittel_items } : {}),
      entwurf_gruende: entwurfGruende,
      hinweis: angepasst.hinweis,
      validation
    });
  } catch (err) {
    console.error('[rezept/update]', err);
    res.status(500).json({ error: err.message });
  }
});

// Logopädie: Klärung „mehr verordnet als zulässig“ schließen. Regeln und Ablage: lib/mengen-klaerung.js.
app.post('/api/rezept/:id/menge-bestaetigen', requireAuthAI, async (req, res) => {
  try {
    const { status, body } = await bestaetigeMenge(supabase, {
      tenantId: req.auth.tenantId, userId: req.auth.userId, id: req.params.id, arztInformiertAm: req.body?.arzt_informiert_am ?? null,
      erwartetUpdatedAt: req.body?.expected_updated_at ?? null,
    });
    return res.status(status).json(body);
  } catch (err) {
    console.error('[rezept/menge-bestaetigen]', err instanceof Error ? err.name : 'Fehler');
    return res.status(500).json({ error: 'Die Bestätigung konnte nicht gespeichert werden.' });
  }
});

// Ergotherapie: mit der Arztpraxis geänderte Frequenz. Regeln und Ablage: lib/frequenz-aenderung.js.
app.post('/api/rezept/:id/frequenz-aenderung', requireAuthAI, async (req, res) => {
  try {
    const { status, body } = await speichereFrequenzAenderung(supabase, {
      tenantId: req.auth.tenantId, id: req.params.id, frequenz: req.body?.frequenz ?? null, am: req.body?.am ?? null,
      erwartetUpdatedAt: req.body?.expected_updated_at ?? null,
    });
    return res.status(status).json(body);
  } catch (err) {
    console.error('[rezept/frequenz-aenderung]', err instanceof Error ? err.name : 'Fehler');
    return res.status(500).json({ error: 'Die Frequenz konnte nicht gespeichert werden.' });
  }
});

// Wer hat Geldangaben einer Blankoverordnung geändert? Der Service-Client hinterlässt im Änderungsprotokoll keinen Nutzer.
// Nur Weg und Nummer, keine Inhalte. Zuerst benutzt: blanko-heilmittel und therapieplan.
function protokolliereBlanko(req, status, was) {
  if (status !== 200) return;
  logAccess(supabase, { userId: req.auth.userId, ownerId: req.auth.tenantId, ip: req.ip, userAgent: req.headers['user-agent'], method: req.method,
    path: req.path, resource: 'prescriptions', resourceId: req.params.id, action: 'update', statusCode: status, metadata: { was } });
}

// Ergo-Blanko: Heilmittelauswahl speichern, ohne die übrige Verordnung anzufassen. Regeln und Ablage: lib/blanko-heilmittel.js.
app.post('/api/rezept/:id/blanko-heilmittel', requireAuthAI, async (req, res) => {
  try {
    const { status, body } = await speichereBlankoHeilmittel(supabase, {
      tenantId: req.auth.tenantId, id: req.params.id, items: req.body?.heilmittel_items ?? null, erwartetUpdatedAt: req.body?.expected_updated_at ?? null,
    });
    protokolliereBlanko(req, status, 'blanko-heilmittel');
    return res.status(status).json(body);
  } catch (err) {
    console.error('[rezept/blanko-heilmittel]', err instanceof Error ? err.name : 'Fehler');
    return res.status(500).json({ error: 'Die Heilmittel konnten nicht gespeichert werden.' });
  }
});

// Ergo-Blanko: Therapieplan und voraussichtliche Zuzahlung. Regeln und Ablage: lib/blanko-plan.js.
app.get('/api/rezept/:id/therapieplan', requireAuthAI, async (req, res) => {
  try {
    const { status, body } = await leseTherapieplan(supabase, { tenantId: req.auth.tenantId, id: req.params.id });
    return res.status(status).json(body);
  } catch (err) {
    console.error('[rezept/therapieplan]', err instanceof Error ? err.name : 'Fehler');
    return res.status(500).json({ error: 'Der Therapieplan konnte nicht geladen werden.' });
  }
});
app.post('/api/rezept/:id/therapieplan', requireAuthAI, async (req, res) => {
  try {
    const { status, body } = await speichereTherapieplan(supabase, {
      tenantId: req.auth.tenantId, id: req.params.id, plan: req.body?.therapieplan ?? null, erwartetUpdatedAt: req.body?.expected_updated_at ?? null,
    });
    protokolliereBlanko(req, status, 'therapieplan');
    return res.status(status).json(body);
  } catch (err) {
    console.error('[rezept/therapieplan]', err instanceof Error ? err.name : 'Fehler');
    return res.status(500).json({ error: 'Der Therapieplan konnte nicht gespeichert werden.' });
  }
});

// Ergotherapie: zulässige Menge nach „Einheiten korrigieren“ neu rechnen. Regeln und Ablage: lib/mengen-klaerung.js.
app.post('/api/rezept/:id/menge-neu-rechnen', requireAuthAI, async (req, res) => {
  try {
    const { status, body } = await rechneMengeNeu(supabase, { tenantId: req.auth.tenantId, id: req.params.id });
    return res.status(status).json(body);
  } catch (err) {
    console.error('[rezept/menge-neu-rechnen]', err instanceof Error ? err.name : 'Fehler');
    return res.status(500).json({ error: 'Die zulässige Menge konnte nicht neu berechnet werden.' });
  }
});

app.post('/api/rezept/save', requireAuthAI, async (req, res) => {
  try {
    const { patientId, arztName, arztNummer, hausbesuch } = req.body;
    const ownerId = req.auth.tenantId; // never trust body — always from JWT
    if (!ownerId || !patientId || !arztName) {
      return res.status(400).json({ error: 'ownerId, patientId, arztName required' });
    }

    const nameNorm = arztName.trim();
    // `arztNummer` ist das Altfeld dieses Endpunkts. Es wurde in der Maske als
    // Telefon/Fax befüllt, in der DTA-Erzeugung aber als LANR gelesen. Deshalb
    // hier entscheiden, was es tatsächlich ist, statt es blind zu übernehmen.
    const arztNummerDigits = String(arztNummer || '').replace(/\D/g, '');
    const arztIsLanr = /^\d{9}$/.test(arztNummerDigits);

    const arztResult = await resolveOrCreateArzt(supabase, ownerId, {
      name:    nameNorm,
      lanr:    arztIsLanr ? arztNummerDigits : null,
      telefon: !arztIsLanr ? arztNummer : null
    }, { quelle: 'rezept' });

    if (!arztResult.id) throw new Error('Arzt konnte nicht angelegt werden');
    const arztId = arztResult.id;

    await supabase.from('leads').update({
      arzt_id: arztId,
      hausbesuch: !!hausbesuch
    }).eq('id', patientId).eq('owner_id', ownerId);

    // Bis 30.09.2026 schrieb dieser Endpunkt zusätzlich Arzt/Diagnose/Sitzungen in
    // `anamnese` (UPDATE der vorhandenen Zeile). Seit 0047 ist anamnese append-only
    // je Fachbereich (§ 630f BGB) — ein UPDATE wird vom Trigger abgewiesen. Die Werte
    // stehen ohnehin am richtigen Ort (Arzt: leads.arzt_id, Diagnose/Sitzungen:
    // prescriptions). Der Endpunkt hat im Frontend keinen Aufrufer mehr
    // (fonksiyon-ustasi 30.09.2026); ob er ganz entfällt, entscheidet Kemal.
    // `diagnose`, `sitzungen`, `befund`, `rezeptDatum` im Body werden deshalb ignoriert.

    res.json({ success: true, arztId });
  } catch (err) {
    console.error('[rezept/save]', err);
    res.status(500).json({ error: err.message });
  }
});

// ===== Ärzte-Register =====
// Gemeinsamer Einstieg für alle Masken, die einen Arzt erfassen: manuelle
// Rezepterfassung, Podologie-Verordnung und die Ärzte-Verwaltung. Findet den
// Arzt über die LANR (bei Namensänderung/Umzug stabil), reichert vorhandene
// Datensätze an und legt nur an, wenn er wirklich neu ist.
// Siehe lib/arzt-registry.js für die Identitätsregeln.
app.post('/api/arzt/resolve', requireAuthAI, async (req, res) => {
  try {
    const ownerId = req.auth.tenantId; // niemals aus dem Body — immer aus dem JWT
    const {
      name, lanr, bsnr, adresse, telefon, fax, email,
      fachrichtung, praxis_name, notizen,
      business_id = null, quelle = 'manuell'
    } = req.body || {};

    if (!name && !lanr) {
      return res.status(400).json({ error: 'name oder lanr erforderlich' });
    }

    const result = await resolveOrCreateArzt(
      supabase, ownerId,
      { name, lanr, bsnr, adresse, telefon, fax, email, fachrichtung, praxis_name, notizen },
      { businessId: business_id, quelle }
    );

    if (!result.id && result.konflikt === 'name_andere_lanr') {
      return res.status(409).json({
        error: 'Ein Arzt mit diesem Namen ist bereits mit einer anderen LANR gespeichert. Bitte LANR prüfen oder den Namen unterscheiden (z. B. mit Ort).',
        code: 'ARZT_NAME_ANDERE_LANR'
      });
    }
    if (!result.id && result.konflikt === 'lanr_anderer_name') {
      const bestehendName = result.bestehend?.arzt_name || 'einem anderen Arzt';
      return res.status(409).json({
        error: `Diese LANR ist bereits für „${bestehendName}“ gespeichert. Bitte LANR prüfen oder den bestehenden Arzt bearbeiten.`,
        code: 'ARZT_LANR_EXISTIERT',
        arzt: result.bestehend || null
      });
    }
    if (!result.id) {
      return res.status(500).json({ error: 'Arzt konnte nicht angelegt werden' });
    }

    const { data: arzt } = await supabase
      .from('aerzte')
      .select('id, arzt_name, lanr, bsnr, fachrichtung, telefon, fax, email, adresse, praxis_name')
      .eq('id', result.id)
      .maybeSingle();

    res.json({
      success: true,
      arzt,
      arzt_id: result.id,
      created: result.created,     // true = neu angelegt
      matched_by: result.matchedBy, // 'lanr' | 'name' | null
      enriched: result.enriched     // welche Felder ergänzt/aktualisiert wurden
    });
  } catch (err) {
    console.error('[arzt/resolve]', err);
    res.status(500).json({ error: err.message });
  }
});

// ===== Phase 4: WhatsApp bot prescription lookup =====
// Returns the active prescription for a patient identified by phone, plus
// remaining session count and Gültig bis horizon. Used by the n8n
// `get_active_prescription` toolHttpRequest. Server-internal: no JWT
// (matches the existing booking tools), but ownerId is required so we
// never leak across tenants.
app.post('/api/prescription/lookup-by-phone', requireAuthAI, async (req, res) => {
  try {
    const { phone } = req.body || {};
    const ownerId = req.auth.tenantId; // never trust body — always from JWT
    if (!ownerId || !phone) {
      return res.status(400).json({ error: 'phone required' });
    }
    // 1. Patient über die normalisierte Nummer finden (B1, 06.12.2026): kein 50er-Fenster, kein
    //    Ziffern-Ende-Vergleich; bei mehreren Patienten mit derselben Nummer kein Treffer.
    const gefunden = await findePatientPerTelefon(supabase, ownerId, phone);
    const patient = gefunden.patient;
    if (!patient) {
      if (gefunden.grund === 'ungueltig') return res.status(400).json({ error: 'phone invalid' });
      return res.json({ found: false, reason: gefunden.grund === 'mehrdeutig' ? 'ambiguous_phone' : 'no_patient_for_phone' });
    }

    // 2. Active prescription = open status, newest first
    const { data: rx } = await supabase
      .from('prescriptions')
      .select('id, rezept_typ, status, heilmittel, icd10, diagnosegruppe, anzahl_einheiten, frequenz, ausstellungsdatum, gueltig_bis')
      .eq('patient_id', patient.id)
      .in('status', ['parsed', 'confirmed', 'in_therapy'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!rx) {
      return res.json({ found: true, patient_id: patient.id, has_active: false });
    }

    // 3. Session counts
    const { data: sessions } = await supabase
      .from('prescription_sessions')
      .select('id, status, session_number')
      .eq('prescription_id', rx.id);
    const total = rx.anzahl_einheiten || (sessions || []).length;
    const done = (sessions || []).filter(s => s.status === 'done').length;
    const noShow = (sessions || []).filter(s => s.status === 'no_show').length;
    const remaining = Math.max(0, total - done);

    let gueltigBisDays = null;
    if (rx.gueltig_bis) {
      const today0 = new Date(); today0.setHours(0, 0, 0, 0);
      gueltigBisDays = Math.round((new Date(rx.gueltig_bis) - today0) / 86400000);
    }

    // 4. Next planned booking (linked session that isn't done)
    let nextAppointment = null;
    const { data: nextSession } = await supabase
      .from('prescription_sessions')
      .select('booking_id, session_number, bookings!inner ( start_time, services ( title ) )')
      .eq('prescription_id', rx.id)
      .eq('status', 'planned')
      .neq('bookings.status', 'cancelled')
      .order('session_number', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (nextSession?.bookings?.start_time) {
      nextAppointment = {
        session_number: nextSession.session_number,
        start_time: nextSession.bookings.start_time,
        service: nextSession.bookings.services?.title || null
      };
    }

    res.json({
      found: true,
      has_active: true,
      patient_id: patient.id,
      patient_name: [patient.first_name, patient.last_name].filter(Boolean).join(' ') || patient.title || null,
      prescription: {
        id: rx.id,
        typ: rx.rezept_typ,
        status: rx.status,
        heilmittel: rx.heilmittel,
        icd10: rx.icd10,
        diagnosegruppe: rx.diagnosegruppe,
        frequenz: rx.frequenz,
        ausstellungsdatum: rx.ausstellungsdatum,
        gueltig_bis: rx.gueltig_bis,
        gueltig_bis_days: gueltigBisDays
      },
      sessions: { total, done, no_show: noShow, remaining },
      next_appointment: nextAppointment
    });
  } catch (err) {
    console.error('[prescription/lookup-by-phone]', err);
    res.status(500).json({ error: err.message });
  }
});

// Sentry error handler — must be registered AFTER all controllers and BEFORE
// any other Express error middleware.
Sentry.setupExpressErrorHandler(app);

// Final fallthrough error handler — attaches Sentry event id to response so
// support can correlate user-reported issues with the captured event.
app.use((err, req, res, _next) => {
  // Parser-Fehlertexte enthalten Teile des Bodys (auch Passwörter): dort nur die Art loggen (S-90).
  console.error('[express error]', err.type?.startsWith?.('entity.') ? err.type : err.message);
  res.status(500).json({
    error: 'Internal server error',
    sentry_event_id: res.sentry || null,
  });
});

// Debug endpoint — only mounted when DEBUG_SENTRY=1, throws an error so we
// can verify the pipeline. Never expose in production.
if (process.env.DEBUG_SENTRY === '1') {
  app.get('/debug-sentry', (req, res) => {
    // Belt + suspenders: throw should be caught by setupExpressErrorHandler,
    // but we also captureException explicitly so the test never fails because
    // of v8 instrumentation timing.
    const err = new Error('Sentry smoke test from calendar-api ' + Date.now());
    Sentry.captureException(err);
    throw err;
  });
}

// POST /api/admin/recover-checkout
// Manual recovery for Stripe checkout sessions whose webhook never fired.
// Body: { session_id: "cs_...", admin_secret: "..." }
app.post('/api/admin/recover-checkout', async (req, res) => {
  const ADMIN_RECOVERY_SECRET = process.env.ADMIN_RECOVERY_SECRET;
  const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY;
  if (!ADMIN_RECOVERY_SECRET) return res.status(500).json({ error: 'Recovery endpoint is not configured' });
  if (!STRIPE_SECRET_KEY) return res.status(500).json({ error: 'Stripe not configured on this server' });

  const { session_id, admin_secret } = req.body || {};
  if (!admin_secret || admin_secret !== ADMIN_RECOVERY_SECRET) return res.status(401).json({ error: 'Unauthorized' });
  if (!session_id || !String(session_id).startsWith('cs_')) return res.status(400).json({ error: 'Invalid session_id' });

  try {
    // 1. Fetch Stripe checkout session
    const stripeRes = await fetch(`https://api.stripe.com/v1/checkout/sessions/${session_id}?expand[]=line_items`, {
      headers: { Authorization: `Bearer ${STRIPE_SECRET_KEY}` },
    });
    const session = await stripeRes.json();
    if (!stripeRes.ok) return res.status(400).json({ error: 'Could not retrieve Stripe session', detail: session });
    if (session.status !== 'complete' || session.payment_status === 'unpaid')
      return res.status(400).json({ error: 'Session is not complete', payment_status: session.payment_status });

    // 2. Extract pending_id
    const pendingId = session.metadata?.pending_id;
    if (!pendingId) return res.status(400).json({ error: 'Session has no pending_id in metadata' });

    // 3. Check pending_signup exists
    const { data: pRows } = await supabase.from('pending_signups').select('email,onboarding_data').eq('id', pendingId);
    if (!pRows?.[0]) return res.status(200).json({ skipped: 'already processed', pending_id: pendingId });
    const pending = pRows[0];

    // 4. Check if auth user already exists
    const { data: listData } = await supabase.auth.admin.listUsers();
    const existingUser = listData?.users?.find(u => u.email === pending.email);
    if (existingUser) {
      await supabase.rpc('pending_signup_delete', { p_pending_id: pendingId });
      return res.status(200).json({ skipped: 'user already exists', email: pending.email, user_id: existingUser.id });
    }

    // 5. Get temp password from Vault
    const { data: pendingPassword, error: pwErr } = await supabase.rpc('pending_signup_consume', { p_pending_id: pendingId });
    if (pwErr || !pendingPassword) return res.status(500).json({ error: 'Could not retrieve pending password from Vault' });

    // 6. Create Supabase auth user
    const { data: newUser, error: uErr } = await supabase.auth.admin.createUser({
      email: pending.email, password: pendingPassword, email_confirm: false,
    });
    if (uErr) return res.status(500).json({ error: 'Failed to create auth user', detail: uErr.message });
    const userId = newUser.user.id;

    // Send confirmation email
    await supabase.auth.admin.generateLink({
      type: 'signup', email: pending.email,
      options: { redirectTo: `${appBaseUrl()}/login.html?verified=1` },
    });

    const od = pending.onboarding_data || {};

    // 7. Update profile
    await supabase.from('profiles').update({
      business_name: od.business_name || null, sector: od.sector || null,
      city: od.city || null, language: od.language || null, zip: od.zip || null,
      street: od.street || null, house_number: od.house_number || null,
      owner_first_name: od.owner_first_name || null, owner_last_name: od.owner_last_name || null,
      accepts_bookings: od.accepts_bookings !== false, booking_slug: od.booking_slug || null,
      working_hours: od.working_hours || null, plan: od.plan || null,
      billing_interval: od.billing_interval || null,
      stripe_customer_id: session.customer, stripe_subscription_id: session.subscription,
      plan_status: 'trial', is_active: true, onboarding_step: 'done', role: 'owner',
      bank_name: od.bank_name || null, iban: od.iban || null, bic: od.bic || null,
      steuernummer: od.steuernummer || null, ust_id: od.ust_id || null,
      tax_exempt_note: od.tax_exempt_note || null, ik_number: od.ik_number || null,
    }).eq('id', userId);

    // 8. Create default business
    const { data: bizData } = await supabase.from('businesses').insert({
      owner_id: userId, business_name: od.business_name || 'Mein Geschäft',
      sector: od.sector || null, street: od.street || null, house_number: od.house_number || null,
      zip: od.zip || null, city: od.city || null, country: od.country || 'DE',
      phone: od.phone || null, email: pending.email, booking_slug: od.booking_slug || null,
      is_default: true, ik_number: od.ik_number || null,
    }).select();
    const businessId = bizData?.[0]?.id || null;

    if (businessId) {
      await supabase.from('user_preferences').insert({
        user_id: userId, preference_key: 'selected_business', preference_value: businessId,
      });

      if (Array.isArray(od.services) && od.services.length) {
        const { data: inserted } = await supabase.from('services').insert(
          od.services.map(s => ({
            user_id: userId, owner_id: userId, business_id: businessId,
            title: s.name, duration_minutes: s.duration_minutes || 30,
            price: s.price_eur || null, is_online_meeting: false, code: s.code || null,
          }))
        ).select();
        if (inserted?.length) {
          await supabase.from('employee_services').insert(inserted.map(s => ({ employee_id: userId, service_id: s.id })));
          // Spiegelschreiben nach `business_services` entfernt (28.08.2026, Konsey).
          // Niemand las diese Zeilen: `services` ist die aktive Tabelle, alle Leser haengen
          // dort (`/api/services/public`, dashboard, booking, kalender), und `bookings`,
          // `booking_requests`, `warteliste`, `employee_services` zeigen mit `service_id`
          // ebenfalls auf `services(id)`. Kein FK zeigt auf `business_services(id)`.
          // Wichtiger: dieser Pfad schrieb eine echte `businesses.id` in `business_id`,
          // waehrend `onboarding.js` dort eine Nutzer-id ablegt. Dieselbe Spalte trug also
          // zwei Bedeutungen, und weil die RLS-Policy `auth.uid() = business_id` lautet,
          // waren genau die hier erzeugten Zeilen fuer die Praxis unsichtbar.
          // Mit dem Wegfall hat die Spalte nur noch eine Bedeutung.
          // Der DROP der Tabelle folgt, sobald ein DB-Zugang da ist.
        }
      }

      if (Array.isArray(od.working_hours_rows) && od.working_hours_rows.length) {
        await supabase.from('working_hours').insert(od.working_hours_rows.map(r => ({
          user_id: userId, owner_id: userId, business_id: businessId,
          day_of_week: r.day_of_week, start_time: r.start_time || '00:00:00',
          end_time: r.end_time || '00:00:00', is_active: r.is_active,
        })));
      }
    }

    // 9. Cleanup pending signup
    await supabase.rpc('pending_signup_delete', { p_pending_id: pendingId });

    console.log('[recover-checkout] recovered', session_id, '→', userId, pending.email);
    return res.status(200).json({ ok: true, userId, email: pending.email });
  } catch (err) {
    console.error('[recover-checkout] unexpected error:', err);
    return res.status(500).json({ error: 'Unexpected error', message: err.message });
  }
});

// ============================================================================
// KIOSK-MODUS — PIN (Konsey 2026-08-14, Paket P1)
// ============================================================================
// Vorher lag der PIN im Klartext in profiles.tablet_kiosk_pin und wurde im
// Browser verglichen (dashboard.js). Beides ist weg:
//   - Hash (scrypt) liegt in `kiosk_pins`, Tabelle OHNE RLS-Policy -> nur
//     service_role, also nur dieser Prozess, kommt heran.
//   - Der Vergleich passiert ausschliesslich hier, mit Rate Limit und Sperre.
// Migration: supabase/migrations/20260814090000_kiosk_pin_hardening.sql
//
// Bewusst KEINE neue Abhaengigkeit (kein bcrypt/argon2): Node-eigenes scrypt
// reicht und haelt die On-Prem-Migration billig (G8).

const KIOSK_SCRYPT_N = 16384;   // 2^14 — auf 2 vCPU ~50-80 ms, fuer 4 Ziffern ok
const KIOSK_SCRYPT_R = 8;
const KIOSK_SCRYPT_P = 1;
const KIOSK_KEYLEN   = 32;
const KIOSK_MAX_FAILS = 5;
const KIOSK_LOCK_MINUTES = 5;

// Vorhersehbare PINs. Bei 4 Ziffern ist der Suchraum ohnehin winzig — diese
// Handvoll deckt einen unverhaeltnismaessig grossen Teil realer Eingaben ab.
const KIOSK_WEAK_PINS = new Set([
  '0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999',
  '1234', '2345', '3456', '4567', '5678', '6789', '0123',
  '4321', '9876', '1122', '1212', '2580', '1379', '0852',
]);

function kioskScrypt(pin, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      pin, salt, KIOSK_KEYLEN,
      { N: KIOSK_SCRYPT_N, r: KIOSK_SCRYPT_R, p: KIOSK_SCRYPT_P },
      (err, dk) => (err ? reject(err) : resolve(dk))
    );
  });
}

async function kioskHashPin(pin) {
  const salt = crypto.randomBytes(16);
  const dk = await kioskScrypt(pin, salt);
  return `scrypt$${KIOSK_SCRYPT_N}$${salt.toString('hex')}$${dk.toString('hex')}`;
}

async function kioskVerifyPin(pin, stored) {
  try {
    const [scheme, , saltHex, hashHex] = String(stored || '').split('$');
    if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
    const expected = Buffer.from(hashHex, 'hex');
    const actual = await kioskScrypt(pin, Buffer.from(saltHex, 'hex'));
    // timingSafeEqual wirft bei ungleicher Laenge — vorher pruefen, nicht fangen.
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

const kioskPinVerifyLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Zu viele PIN-Versuche. Bitte warten Sie 10 Minuten.' },
});

const kioskPinSetLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Zu viele Änderungen. Bitte warten Sie eine Stunde.' },
});

// Kiosk-Audit. Bis heute wurde Kiosk-Ein-/Austritt gar nicht protokolliert —
// laut legal-de war genau das der eigentliche Art.-32-Mangel: ein Zugriff waere
// nicht nachweisbar gewesen. Schreibt in data_access_log (kein neues Log-Silo).
function kioskAudit(req, action, metadata) {
  const a = req.auth || {};
  logAccess(supabase, {
    userId: a.userId || null,
    ownerId: a.tenantId || a.userId || null,
    ip: req.ip,
    userAgent: req.headers['user-agent'],
    method: req.method,
    path: req.path,
    resource: 'kiosk',
    resourceId: a.userId || null,
    action,
    metadata: metadata || null,
  });
}

// GET /api/kiosk/pin/status -> { pinSet, lockedUntil }
app.get('/api/kiosk/pin/status', requireAuthAI, async (req, res) => {
  try {
    const userId = req.auth.userId;
    const { data, error } = await supabase
      .from('kiosk_pins')
      .select('locked_until')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;

    const locked = data?.locked_until && new Date(data.locked_until) > new Date()
      ? data.locked_until
      : null;
    return res.json({ pinSet: !!data, lockedUntil: locked });
  } catch (err) {
    console.error('[kiosk/pin/status]', err.message);
    return res.status(500).json({ error: 'Status konnte nicht geladen werden.' });
  }
});

// POST /api/kiosk/pin/set  Body: { pin, currentPin? }
// Ist bereits ein PIN gesetzt, muss currentPin stimmen — sonst waere das
// Setzen selbst der Bypass, den wir gerade schliessen.
app.post('/api/kiosk/pin/set', kioskPinSetLimiter, requireAuthAI, async (req, res) => {
  try {
    const userId = req.auth.userId;
    const { pin, currentPin } = req.body || {};

    if (!/^\d{4}$/.test(String(pin || ''))) {
      return res.status(400).json({ error: 'Die PIN muss aus genau 4 Ziffern bestehen.' });
    }
    if (KIOSK_WEAK_PINS.has(String(pin))) {
      return res.status(400).json({ error: 'PIN zu einfach. Bitte eine weniger vorhersehbare Kombination wählen.' });
    }

    const { data: existing, error: exErr } = await supabase
      .from('kiosk_pins')
      .select('pin_hash')
      .eq('user_id', userId)
      .maybeSingle();
    if (exErr) throw exErr;

    if (existing) {
      const ok = /^\d{4}$/.test(String(currentPin || ''))
        && await kioskVerifyPin(String(currentPin), existing.pin_hash);
      if (!ok) {
        kioskAudit(req, 'kiosk_pin_change_denied');
        return res.status(401).json({ error: 'Aktuelle PIN ist falsch.' });
      }
    }

    const pin_hash = await kioskHashPin(String(pin));
    const { error: upErr } = await supabase
      .from('kiosk_pins')
      .upsert({
        user_id: userId,
        pin_hash,
        failed_attempts: 0,
        locked_until: null,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id' });
    if (upErr) throw upErr;

    const { error: pErr } = await supabase
      .from('profiles')
      .update({ tablet_kiosk_pin_set: true })
      .eq('id', userId);
    if (pErr) console.error('[kiosk/pin/set] profiles flag:', pErr.message);

    kioskAudit(req, 'kiosk_pin_set');
    return res.json({ ok: true });
  } catch (err) {
    console.error('[kiosk/pin/set]', err.message);
    return res.status(500).json({ error: 'PIN konnte nicht gespeichert werden.' });
  }
});

// POST /api/kiosk/pin/verify  Body: { pin } -> { ok:true } | 401 | 423
// Fail-closed: ohne hinterlegte PIN gibt es KEIN ok:true. Genau der Kurzschluss
// (`!storedPin || entered === storedPin`) war der zweite Bypass im alten Code.
app.post('/api/kiosk/pin/verify', kioskPinVerifyLimiter, requireAuthAI, async (req, res) => {
  try {
    const userId = req.auth.userId;
    const { pin } = req.body || {};

    const { data: row, error } = await supabase
      .from('kiosk_pins')
      .select('pin_hash, failed_attempts, locked_until')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;

    if (!row) {
      kioskAudit(req, 'kiosk_pin_fail', { reason: 'no_pin_set' });
      return res.status(401).json({ ok: false, error: 'Es ist keine Kiosk-PIN hinterlegt.' });
    }

    if (row.locked_until && new Date(row.locked_until) > new Date()) {
      return res.status(423).json({ ok: false, error: 'Zu viele Fehlversuche.', lockedUntil: row.locked_until });
    }

    const ok = /^\d{4}$/.test(String(pin || ''))
      && await kioskVerifyPin(String(pin), row.pin_hash);

    if (!ok) {
      const fails = (row.failed_attempts || 0) + 1;
      const lock = fails >= KIOSK_MAX_FAILS;
      await supabase.from('kiosk_pins').update({
        failed_attempts: lock ? 0 : fails,
        locked_until: lock ? new Date(Date.now() + KIOSK_LOCK_MINUTES * 60000).toISOString() : null,
        updated_at: new Date().toISOString(),
      }).eq('user_id', userId);

      kioskAudit(req, 'kiosk_pin_fail', { attempt: fails, locked: lock });

      if (lock) {
        return res.status(423).json({
          ok: false,
          error: `Zu viele Fehlversuche. Gesperrt für ${KIOSK_LOCK_MINUTES} Minuten.`,
          lockedUntil: new Date(Date.now() + KIOSK_LOCK_MINUTES * 60000).toISOString(),
        });
      }
      return res.status(401).json({
        ok: false,
        error: 'Falsche PIN.',
        remainingAttempts: Math.max(0, KIOSK_MAX_FAILS - fails),
      });
    }

    if (row.failed_attempts || row.locked_until) {
      await supabase.from('kiosk_pins')
        .update({ failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString() })
        .eq('user_id', userId);
    }

    kioskAudit(req, 'kiosk_pin_ok');
    return res.json({ ok: true });
  } catch (err) {
    console.error('[kiosk/pin/verify]', err.message);
    return res.status(500).json({ ok: false, error: 'PIN-Prüfung fehlgeschlagen.' });
  }
});

// POST /api/kiosk/pin/reset — vergessene PIN (Phase E, 09.12.2026; guvenlik W-E-KIOSK-1)
//   Body { pin }            eigene PIN ohne alte PIN neu setzen — nur mit frischer Anmeldung (amr ≤ REAUTH_MINUTEN),
//                           in EINEM Schritt (keine Zeitspanne ohne PIN). Nur aus den Einstellungen, nie im Kiosk.
//   Body { mitarbeiter_id } Inhaber:in LÖSCHT die PIN einer eigenen angestellten Person (setzt nie eine fremde PIN —
//                           sonst könnte sie unter fremdem Namen arbeiten). Ohne PIN startet und endet kein Kiosk,
//                           die Person legt nach ihrer Anmeldung eine neue fest. Fremde/unbekannte ID: immer 404.
const kioskPinResetLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (/** @type {any} */ req) => `kiosk-reset|${req.auth?.userId || 'ohne'}`,   // je Person, nicht je IP
  message: { error: 'Zu viele Versuche. Bitte warten Sie eine Stunde.' },
});
app.post('/api/kiosk/pin/reset', requireAuthAI, kioskPinResetLimiter, async (req, res) => {
  try {
    const { pin, mitarbeiter_id } = req.body || {};
    const a = req.auth;

    if (mitarbeiter_id !== undefined) {
      if (a.role !== 'owner' || a.userId !== a.tenantId) return res.status(403).json({ error: 'Nur für Inhaber' });
      const nichtGefunden = () => res.status(404).json({ error: 'Mitarbeiter:in nicht gefunden.' });
      if (typeof mitarbeiter_id !== 'string' || !UUID_RE.test(mitarbeiter_id)) return nichtGefunden();
      const { data: ziel, error: zErr } = await supabase.from('profiles').select('id')
        .eq('id', mitarbeiter_id).eq('role', 'employee').eq('owner_id', a.tenantId).maybeSingle();
      if (zErr) throw zErr;
      if (!ziel) return nichtGefunden();
      const { error: dErr } = await supabase.from('kiosk_pins').delete().eq('user_id', ziel.id);
      if (dErr) throw dErr;
      const { error: pErr } = await supabase.from('profiles').update({ tablet_kiosk_pin_set: false }).eq('id', ziel.id);
      if (pErr) console.error('[kiosk/pin/reset] profiles flag:', pErr.message);
      kioskAudit(req, 'kiosk_pin_reset_mitarbeiter', { ziel: ziel.id });
      return res.json({ ok: true });
    }

    if (!anmeldungFrisch(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''))) {
      kioskAudit(req, 'kiosk_pin_reset_denied');
      return res.status(401).json({
        error: 'REAUTH_NOETIG',
        hinweis: `Zum Zurücksetzen bitte abmelden, neu anmelden und es innerhalb von ${REAUTH_MINUTEN} Minuten erneut versuchen.`,
      });
    }
    if (!/^\d{4}$/.test(String(pin || ''))) return res.status(400).json({ error: 'Die PIN muss aus genau 4 Ziffern bestehen.' });
    if (KIOSK_WEAK_PINS.has(String(pin))) {
      return res.status(400).json({ error: 'PIN zu einfach. Bitte eine weniger vorhersehbare Kombination wählen.' });
    }
    const pin_hash = await kioskHashPin(String(pin));
    const { error: upErr } = await supabase.from('kiosk_pins').upsert({
      user_id: a.userId, pin_hash, failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (upErr) throw upErr;
    const { error: pErr } = await supabase.from('profiles').update({ tablet_kiosk_pin_set: true }).eq('id', a.userId);
    if (pErr) console.error('[kiosk/pin/reset] profiles flag:', pErr.message);
    kioskAudit(req, 'kiosk_pin_reset');
    return res.json({ ok: true });
  } catch (err) {
    console.error('[kiosk/pin/reset]', err.message);
    return res.status(500).json({ error: 'PIN konnte nicht zurückgesetzt werden.' });
  }
});

// POST /api/kiosk/audit  Body: { event, deviceLabel }
const KIOSK_EVENTS = new Set(['enter', 'exit', 'forgot_signout']);
app.post('/api/kiosk/audit', requireAuthAI, async (req, res) => {
  try {
    const { event, deviceLabel } = req.body || {};
    if (!KIOSK_EVENTS.has(String(event))) {
      return res.status(400).json({ error: 'Unbekanntes Ereignis.' });
    }
    kioskAudit(req, `kiosk_${event}`, deviceLabel ? { deviceLabel: String(deviceLabel).slice(0, 120) } : null);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[kiosk/audit]', err.message);
    return res.status(500).json({ error: 'Protokollierung fehlgeschlagen.' });
  }
});

// ============================================================================
// ATTENDANCE (Anwesenheit / Devam Takibi)
// ============================================================================

// Rate limiter — check-in/out: günde birkaç kez yapılır, sıkı tutmaya gerek yok
const attendanceLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 40,   // die Praxisleitung stempelt morgens das ganze Team
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Zu viele Anfragen.' },
});

// Eintrag für andere (nur Inhaber:in, lib/anwesenheit-ziel.js): wer, für wen, auch wenn abgelehnt.
function anwesenheitProtokoll(req, action, zielId, status, extra = {}) {
  const a = req.auth || {};
  logAccess(supabase, {
    userId: a.userId || null, ownerId: a.tenantId || a.userId || null, ip: req.ip,
    userAgent: req.headers['user-agent'], method: req.method, path: req.path,
    resource: 'attendance', resourceId: typeof zielId === 'string' && UUID_RE.test(zielId) ? zielId : null,
    action, metadata: { status, ...extra },
  });
}

// POST /api/attendance/check-in
// Body: { business_id?, employee_id? }. Koordinaten älterer Clients werden ignoriert.
app.post('/api/attendance/check-in', attendanceLimiter, requireAuthAI, async (req, res) => {
  try {
    const { business_id = null, employee_id } = req.body || {};
    const ziel = await anwesenheitZiel(supabase, { auth: req.auth, zielId: employee_id });
    if ('error' in ziel) {
      anwesenheitProtokoll(req, 'attendance_checkin_denied', employee_id, ziel.status);
      return res.status(ziel.status).json({ error: ziel.error });
    }
    const userId = ziel.userId;

    // Çalışanın owner_id'sini bul
    const { data: profile, error: profErr } = await supabase
      .from('profiles')
      .select('owner_id, role')
      .eq('id', userId)
      .single();
    if (profErr || !profile) return res.status(404).json({ error: 'Profil nicht gefunden' });

    const ownerId = profile.role === 'owner' ? userId : profile.owner_id;
    if (!ownerId) return res.status(400).json({ error: 'Praxisinhaber nicht gefunden' });

    if (business_id) {
      const { data: biz, error: bizErr } = await supabase
        .from('businesses')
        .select('id, is_default')
        .eq('id', business_id)
        .eq('owner_id', ownerId)
        .maybeSingle();
      if (bizErr || !biz) return res.status(404).json({ error: 'Standort nicht gefunden' });
      // Mitarbeiter nur an zugeordneten Standorten (lib/standort-zuordnung.js, Box-Test 22.11.2026).
      if (profile.role !== 'owner' && !(await mitarbeiterDarfStandort(supabase, { employeeId: userId, business: biz }))) {
        if (ziel.fremd) anwesenheitProtokoll(req, 'attendance_checkin_denied', userId, 403);
        return res.status(403).json({ error: ziel.fremd ? 'Die Person ist diesem Standort nicht zugeordnet' : 'Diesem Standort sind Sie nicht zugeordnet' });
      }
    }

    // Berlin'de bugünün tarihi
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TZ }).format(new Date());
    const nowTs = new Date().toISOString();

    // Daha önce bugün check-in var mı?
    const { data: existing } = await supabase
      .from('attendance')
      .select('id, check_in_at, check_out_at, pause_minuten, status')
      .eq('employee_id', userId)
      .eq('date', today)
      .maybeSingle();

    // Weiterarbeiten nach einer Pause (10.12.2026): ausgecheckter Tag wird wieder geöffnet,
    // die Zeit seit dem Auschecken zählt als Pause (lib/anwesenheit-korrektur.js).
    if (existing?.check_in_at && existing.check_out_at) {
      const pause_minuten = pauseNachFortsetzen(existing, nowTs);
      const { error: weiterErr } = await supabase
        .from('attendance')
        .update({ check_out_at: null, pause_minuten })
        .eq('id', existing.id);
      if (weiterErr) return res.status(500).json({ error: 'Check-in konnte nicht gespeichert werden' });
      if (ziel.fremd) anwesenheitProtokoll(req, 'attendance_checkin_fremd', userId, 200, { weiter: true });
      return res.json({ ok: true, check_in_at: existing.check_in_at, status: existing.status, pause_minuten, fortgesetzt: true, gps_checked: false });
    }
    if (existing) {
      return res.status(409).json({ error: 'Heute bereits eingecheckt', check_in_at: existing.check_in_at });
    }

    // Status nach eigener Regelarbeitszeit statt fest ab 09:00 (legal-de, lib/anwesenheit-status.js).
    // Fehler beim Lesen der Zeiten → 'present': lieber kein Verspätungsvermerk als ein falscher.
    const { data: zeiten } = await supabase
      .from('working_hours')
      .select('user_id, day_of_week, start_time, end_time, is_active')
      .in('user_id', [...new Set([userId, ownerId])]);
    const status = anwesenheitStatus({ zeiten: zeiten || [], empId: userId, ownerId });

    const { data: record, error: insertErr } = await supabase
      .from('attendance')
      .insert({
        employee_id: userId,
        owner_id: ownerId,
        business_id: business_id || null,
        date: today,
        check_in_at: nowTs,
        check_in_valid: null,
        status,
      })
      .select('id, check_in_at, check_in_valid, status')
      .single();

    if (insertErr) {
      console.error('[attendance/check-in]', insertErr);
      return res.status(500).json({ error: 'Check-in konnte nicht gespeichert werden' });
    }
    if (ziel.fremd) anwesenheitProtokoll(req, 'attendance_checkin_fremd', userId, 200);

    return res.json({
      ok: true,
      check_in_at: record.check_in_at,
      check_in_valid: record.check_in_valid,
      status: record.status,
      gps_checked: false,
    });
  } catch (err) {
    console.error('[attendance/check-in] unexpected:', err);
    return res.status(500).json({ error: 'Serverfehler' });
  }
});

// POST /api/attendance/check-out
// Body: { employee_id? } — Zugehörigkeit über `profiles`, nicht über `attendance.owner_id` (S-88).
app.post('/api/attendance/check-out', attendanceLimiter, requireAuthAI, async (req, res) => {
  try {
    const { employee_id } = req.body || {};
    const ziel = await anwesenheitZiel(supabase, { auth: req.auth, zielId: employee_id });
    if ('error' in ziel) {
      anwesenheitProtokoll(req, 'attendance_checkout_denied', employee_id, ziel.status);
      return res.status(ziel.status).json({ error: ziel.error });
    }
    const userId = ziel.userId;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TZ }).format(new Date());

    const { data: record, error: findErr } = await supabase
      .from('attendance')
      .select('id, owner_id, check_in_at, check_out_at, status')
      .eq('employee_id', userId)
      .eq('date', today)
      .maybeSingle();

    if (findErr) return res.status(500).json({ error: 'Eintrag konnte nicht gelesen werden' });
    if (!record) return res.status(404).json({ error: 'Heute noch nicht eingecheckt' });
    if (record.check_out_at) return res.status(409).json({ error: 'Bereits ausgecheckt', check_out_at: record.check_out_at });

    const nowTs = new Date().toISOString();
    const felder = { check_out_at: nowTs };
    // Nach dem 23:55-Abschluss ('incomplete') noch ausgecheckt: der Tag ist vollständig. Status wie beim
    // Einchecken aus dem Arbeitsfenster und dem Beginn (lib/anwesenheit-status.js), sonst bliebe
    // „Unvollständig“ stehen (Nachprüfung 10.12.2026). Fehler beim Lesen der Zeiten → 'present'.
    if (record.status === 'incomplete' && record.check_in_at) {
      const inhaberId = record.owner_id || userId;
      const { data: zeiten } = await supabase
        .from('working_hours')
        .select('user_id, day_of_week, start_time, end_time, is_active')
        .in('user_id', [...new Set([userId, inhaberId])]);
      felder.status = anwesenheitStatus({ zeiten: zeiten || [], empId: userId, ownerId: inhaberId, jetzt: new Date(record.check_in_at) });
    }

    const { error: updateErr } = await supabase
      .from('attendance')
      .update(felder)
      .eq('id', record.id);

    if (updateErr) return res.status(500).json({ error: 'Check-out konnte nicht gespeichert werden' });
    if (ziel.fremd) anwesenheitProtokoll(req, 'attendance_checkout_fremd', userId, 200);

    return res.json({ ok: true, check_out_at: nowTs });
  } catch (err) {
    console.error('[attendance/check-out] unexpected:', err);
    return res.status(500).json({ error: 'Serverfehler' });
  }
});

// GET /api/attendance/today — çalışanın bugünkü durumu
app.get('/api/attendance/today', requireAuthAI, async (req, res) => {
  try {
    const userId = req.auth.userId;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TZ }).format(new Date());

    const { data, error } = await supabase
      .from('attendance')
      .select('id, check_in_at, check_out_at, check_in_valid, status, pause_minuten')
      .eq('employee_id', userId)
      .eq('date', today)
      .maybeSingle();

    if (error) return res.status(500).json({ error: 'Abfrage fehlgeschlagen' });
    // fremd_stempeln: die App zeigt Knöpfe für andere nur, wenn dieser Server employee_id kennt.
    return res.json({ today, record: data || null, fremd_stempeln: darfFremdStempeln(req.auth) });
  } catch (err) {
    return res.status(500).json({ error: 'Serverfehler' });
  }
});

// GET /api/attendance/report?business_id=&date_from=YYYY-MM-DD&date_to=YYYY-MM-DD
// Owner: kendi ekibinin devam raporu
app.get('/api/attendance/report', requireAuthAI, async (req, res) => {
  try {
    const userId = req.auth.userId;
    const { business_id, date_from, date_to } = req.query;

    if (!date_from || !date_to) {
      return res.status(400).json({ error: 'date_from und date_to sind erforderlich (JJJJ-MM-TT)' });
    }

    if (business_id && (typeof business_id !== 'string' || !UUID_RE.test(business_id))) return res.status(400).json({ error: 'Ungültiger Standort' });

    let query = supabase
      .from('attendance')
      .select(`
        id, employee_id, date, business_id, check_in_at, check_out_at, check_in_valid, status, note, pause_minuten,
        profiles!employee_id (id, owner_first_name, owner_last_name, email, avatar_url, role, business_name)
      `)
      .eq('owner_id', userId)
      .gte('date', date_from)
      .lte('date', date_to)
      .order('date', { ascending: false })
      .order('check_in_at', { ascending: true });

    if (business_id) query = query.or(`business_id.eq.${business_id},business_id.is.null`);

    const { data, error } = await query;
    if (error) return res.status(500).json({ error: 'Bericht konnte nicht gelesen werden' });

    return res.json({ records: data || [] });
  } catch (err) {
    console.error('[attendance/report]', err);
    return res.status(500).json({ error: 'Serverfehler' });
  }
});

// POST /api/attendance/korrektur — Praxisleitung trägt einen Tag nach oder korrigiert ihn.
// Body: { employee_id?, date, beginn 'HH:MM', ende?, pause_minuten?, grund } (lib/anwesenheit-korrektur.js).
// Alter Stand + Grund landen in attendance.note, Zeiten im Zugriffsprotokoll (Grund nicht: kann Gesundheitsangaben enthalten).
app.post('/api/attendance/korrektur', attendanceLimiter, requireAuthAI, async (req, res) => {
  try {
    const { employee_id } = req.body || {};
    if (!darfFremdStempeln(req.auth)) {
      anwesenheitProtokoll(req, 'attendance_korrektur_denied', employee_id, 403);
      return res.status(403).json({ error: 'Nur die Praxisleitung kann Anwesenheit korrigieren' });
    }
    const ziel = await anwesenheitZiel(supabase, { auth: req.auth, zielId: employee_id });
    if ('error' in ziel) {
      anwesenheitProtokoll(req, 'attendance_korrektur_denied', employee_id, ziel.status);
      return res.status(ziel.status).json({ error: ziel.error });
    }
    const k = korrekturPruefen(req.body);
    if (!k.ok) return res.status(400).json({ error: k.error });

    const { data: vorher, error: findErr } = await supabase
      .from('attendance')
      .select('id, owner_id, check_in_at, check_out_at, pause_minuten, status, note')
      .eq('employee_id', ziel.userId)
      .eq('date', k.date)
      .maybeSingle();
    if (findErr) return res.status(500).json({ error: 'Eintrag konnte nicht gelesen werden' });
    if (vorher && vorher.owner_id !== req.auth.userId) return res.status(404).json({ error: 'Eintrag nicht gefunden' });

    // Status wie beim Einchecken aus dem eigenen Arbeitsfenster, jetzt mit dem korrigierten Beginn
    // (lib/anwesenheit-status.js). Fehler beim Lesen → 'present', lieber kein falscher Verspätungsvermerk.
    const { data: zeiten } = await supabase
      .from('working_hours')
      .select('user_id, day_of_week, start_time, end_time, is_active')
      .in('user_id', [...new Set([ziel.userId, req.auth.userId])]);
    const felder = {
      check_in_at: k.check_in_at,
      check_out_at: k.check_out_at,
      pause_minuten: k.pause_minuten,
      status: anwesenheitStatus({ zeiten: zeiten || [], empId: ziel.userId, ownerId: req.auth.userId, jetzt: new Date(k.check_in_at) }),
      note: korrekturNotiz({ alteNotiz: vorher?.note, vorher, grund: k.grund }),
    };
    const { error: schreibErr } = vorher
      ? await supabase.from('attendance').update(felder).eq('id', vorher.id)
      : await supabase.from('attendance').insert({ ...felder, employee_id: ziel.userId, owner_id: req.auth.userId, date: k.date, business_id: null });
    if (schreibErr) {
      console.error('[attendance/korrektur]', schreibErr);
      return res.status(500).json({ error: 'Korrektur konnte nicht gespeichert werden' });
    }
    anwesenheitProtokoll(req, vorher ? 'attendance_korrektur' : 'attendance_nachtrag', ziel.userId, 200, {
      datum: k.date,
      vorher: vorher ? { beginn: vorher.check_in_at, ende: vorher.check_out_at, pause: vorher.pause_minuten || 0 } : null,
      nachher: { beginn: k.check_in_at, ende: k.check_out_at, pause: k.pause_minuten },
    });
    return res.json({ ok: true, nachgetragen: !vorher });
  } catch (err) {
    console.error('[attendance/korrektur] unexpected:', err);
    return res.status(500).json({ error: 'Serverfehler' });
  }
});

// PATCH /api/attendance/:id/note — owner manuel not ekler
app.patch('/api/attendance/:id/note', requireAuthAI, async (req, res) => {
  try {
    const userId = req.auth.userId;
    const { id } = req.params;
    const { note, status } = req.body;

    const updateFields = {};
    if (note !== undefined) updateFields.note = String(note).slice(0, 500);
    if (status && ['present', 'late', 'incomplete', 'absent'].includes(status)) {
      updateFields.status = status;
    }
    if (!Object.keys(updateFields).length) return res.status(400).json({ error: 'Keine Änderung angegeben' });

    const { error } = await supabase
      .from('attendance')
      .update(updateFields)
      .eq('id', id)
      .eq('owner_id', userId);

    if (error) return res.status(500).json({ error: 'Speichern fehlgeschlagen' });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: 'Serverfehler' });
  }
});

// ---- Gece 23:55 auto-close (node-cron alternatifi — setInterval ile basit yaklaşım) ----
// Her dakika çalışır; 23:55 Berlin saatinde check-out yapılmamış kayıtları "incomplete" kapatır.
// 05.10.2026 (Kutu, KUTU_DEVIR D3-5): (a) PM2 `-i 2` iki kopya çalıştırıyordu → yalnız
// NODE_APP_INSTANCE 0 (PM2 yoksa değişken yok → tek süreç, çalışır). (b) Kutu PC'si 23:55'te
// kapalı/uykudaysa iş hiç koşmuyordu → gün değişince (açılışta dahil) önceki günlerin
// açık kayıtları da kapatılır. Güncelleme idempotent (yalnız status 'present'/'late').
// 10.12.2026: Auch verspätet begonnene offene Tage ('late') werden geschlossen; vorher blieben sie
// ewig offen. 'late' geht dabei verloren, wird aber bei einer Korrektur oder einem späten Auschecken
// (POST /api/attendance/check-out) aus dem Arbeitsfenster neu berechnet.
(function scheduleAttendanceAutoClose() {
  if (process.env.NODE_APP_INSTANCE && process.env.NODE_APP_INSTANCE !== '0') return;
  let nachgeholtFuer = null; // Berlin-Tag, für den vergangene Tage zuletzt geschlossen wurden

  async function schliesse(filter, label) {
    const { error } = await filter(supabase
      .from('attendance')
      .update({ status: 'incomplete' })
      .not('check_in_at', 'is', null)
      .is('check_out_at', null)
      .in('status', ['present', 'late']));
    if (error) { console.error('[attendance auto-close]', label, error); return false; }
    console.log(`[attendance auto-close] ${label} incomplete records closed`);
    return true;
  }

  async function tick() {
    try {
      const now = new Date();
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TZ }).format(now);
      if (nachgeholtFuer !== today) {
        if (await schliesse(q => q.lt('date', today), `vor ${today}`)) nachgeholtFuer = today;
      }
      const berlinH = parseInt(new Intl.DateTimeFormat('en-US', { timeZone: BUSINESS_TZ, hour: 'numeric', hour12: false }).format(now), 10);
      const berlinM = parseInt(new Intl.DateTimeFormat('en-US', { timeZone: BUSINESS_TZ, minute: 'numeric' }).format(now), 10);
      if (berlinH !== 23 || berlinM !== 55) return;
      await schliesse(q => q.eq('date', today), today);
    } catch (err) {
      console.error('[attendance auto-close] unexpected:', err);
    }
  }

  setTimeout(tick, 30_000); // Açılışta kaçırılan günler (DB hazır olsun diye kısa gecikme)
  setInterval(tick, 60_000); // Her dakika kontrol et
})();

starteIpAbgleich();
// Löschfristen aus dsgvo/klassifikation.js (O-182/O-146): täglich, nur Instanz 0, holt nach.
starteFristen({ supabase, melde: (tabellen) => {
  // Sentry bekommt nur die Codestelle (instrument.js schwärzt Texte), die Tabellen stehen im Log.
  const fehler = new Error(`[fristen] Löschlauf dreimal in Folge gescheitert: ${tabellen.join(', ')}`);
  console.error(fehler.message);
  Sentry.captureException(fehler);
} });
if (istKutu()) starteLizenzJob({ dienst: lizenzDienst }); // O-33 Schritt 4: nachts erneuern, nur Worker 0, nur mit Lizenzschlüssel im Image
starteTerminerinnerung({ supabase }); // O-206 Phase A: nur Worker 0, nur Box mit Praxis-SMTP, Schalter profiles.terminerinnerung_aktiv

// ---- Gece 03:00 hesap temizliği — ABGESCHALTET (KHS K1.4, 02.10.2026) ----
// delete_expired_accounts() lief seit Juli nie durch und hätte repariert Behandlungsdoku
// gelöscht (guvenlik S-41); Migration 0057 droppt sie. Nachfolger: dieselbe JS-Kette wie
// POST /api/dsgvo/loeschen (dsgvo/loeschen.js), nur SaaS, mit Claim gegen die zwei
// PM2-Instanzen (onprem O-145) — erst nach legal-de-Antwort zur Pflicht-Herausgabe.

// ============================================================================
// BOOKING REQUEST ENDPOINTS — Termin-Anfragen
// ============================================================================

// POST /api/patients/lookup — public, aggressive rate limit (P5: Name/Geburtsdatum im Body statt GET-URL;
// der GET-Alias ist seit S-84 entfernt).
async function patientenLookupHandler(req, res) {
  const quelle = req.method === 'POST' ? (req.body && typeof req.body === 'object' ? req.body : {}) : (req.query || {});
  const { owner_id, nachname, geburtsdatum, vorname } = quelle;
  const nachnameMuster = patientenNameMuster(nachname);
  const vornameMuster = vorname === undefined || vorname === '' ? undefined : patientenNameMuster(vorname);
  if (typeof owner_id !== 'string' || !owner_id.trim() || typeof geburtsdatum !== 'string' || !geburtsdatum.trim() || !nachnameMuster || vornameMuster === null) {
    return res.status(400).json({ error: 'Ungültige Angaben zur Patientensuche' });
  }
  try {
    let query = supabase
      .from('patients')
      .select('id, vorname, nachname')
      .eq('owner_id', owner_id)
      .ilike('nachname', nachnameMuster)
      .eq('geburtsdatum', geburtsdatum)
      .limit(5);
    if (vornameMuster) query = query.ilike('vorname', vornameMuster);
    const { data, error } = await query;
    if (error) throw error;
    const rows = data || [];
    if (rows.length === 1) {
      const p = rows[0];
      // Public endpoint: nur Initial des Vornamens preisgeben
      const display_name = `${p.vorname ? p.vorname.charAt(0).toUpperCase() + '.' : ''} ${p.nachname || ''}`.trim();
      return res.json({ patient: { id: p.id, display_name } });
    }
    if (rows.length > 1) return res.json({ patient: null, multiple: true });
    return res.json({ patient: null });
  } catch (e) {
    console.error('[patients/lookup]', e.message);
    return res.status(500).json({ error: 'Lookup failed' });
  }
}
app.post('/api/patients/lookup', patientLookupLimiter, patientenLookupHandler);
// S-84 (DSGVO-Audit 08.12.2026): GET-Übergangsweg aus P5 entfernt — Name/Geburtsdatum nie in der URL.

// GET /api/services/public — public
app.get('/api/services/public', async (req, res) => {
  const { owner_id } = req.query;
  if (!owner_id) return res.status(400).json({ error: 'owner_id required' });
  if (typeof owner_id !== 'string' || !UUID_RE.test(owner_id)) return res.status(400).json({ error: 'owner_id invalid' });
  try {
    // S-78 (0159): dieselbe Bedingung wie die Policy services_oeffentlich_lesen — Leistungen nur,
    // wenn die Praxis Online-Termine annimmt. Service-Role umgeht RLS, deshalb hier explizit.
    const { data: buchbar, error: buchbarFehler } = await supabase
      .rpc('services_oeffentlich_buchbar', { p_konto: owner_id });
    if (buchbarFehler) throw buchbarFehler;
    if (buchbar !== true) return res.json({ services: [] });
    const leistungen = (spalten) => supabase.from('services').select(spalten)
      // Preis faellt hier bewusst weg: einziger Konsument ist die oeffentliche
    // Terminanfrage (booking-request.js), und dort wird seit 31.08.2026 weder Preis
    // noch Behandlungsdauer angezeigt. duration bleibt — sie steuert die Slot-Abfrage.
    // gkv_position_nr/kostentraeger_typ: nur für den Filter „Patient wählt keine GKV-Position" (podoloji 09.10.2026).
      .eq('owner_id', owner_id)
      // Interne Einträge (Kalender-Blocker "Fortbildung"/"Privat"/"Pause", code
      // BLOCK_*) sind keine buchbaren Leistungen — QA 26.09.2026 fand sie in der
      // öffentlichen Auswahl. `not is true` statt `eq false`, damit ein NULL
      // (Spalte hat nur einen DEFAULT, kein NOT NULL) nicht verschwindet.
      .not('is_internal', 'is', true)
      .order('title');
    const spalten = 'id, name:title, description, duration:duration_minutes, gkv_position_nr, kostentraeger_typ';
    const standortJoin = 'standort:businesses!services_business_id_fkey(archiviert_am)';
    // online_buchbar (0178) und Standort-Join können auf einer älteren DB fehlen (42703):
    // dann ohne die fehlende Spalte weiter, nie mit 500 (onprem 11.12.2026, B1).
    let ergebnis = await leistungen(`${spalten},online_buchbar,${standortJoin}`);
    if (ergebnis.error?.code === '42703') ergebnis = await leistungen(`${spalten},${standortJoin}`);
    if (ergebnis.error?.code === '42703') ergebnis = await leistungen(spalten);
    const { data, error } = ergebnis;
    if (error) throw error;
    // Gleiche Leistung je Standort nur einmal zeigen (lib/leistungen-einmalig.js, 10.12.2026).
    // online_buchbar=false: Praxis hat die Leistung aus der Online-Anfrage genommen (0178).
    const services = leistungenEinmalig((data || [])
      .filter(({ standort, online_buchbar }) => !standort?.archiviert_am && online_buchbar !== false)
      .map(({ standort, online_buchbar, ...leistung }) => leistung));
    return res.json({ services });
  } catch (e) {
    console.error('[services/public]', e.message);
    return res.status(500).json({ error: 'Failed to load services' });
  }
});

// GET /api/team/public — public, for booking-request wizard (no auth, owner_id-scoped)
app.get('/api/team/public', async (req, res) => {
  const { owner_id } = req.query;
  if (!owner_id) return res.status(400).json({ error: 'owner_id required' });
  // owner_id landet im PostgREST-Filter `.or(...)` und die Abfrage läuft mit service_role:
  // ohne UUID-Prüfung liesse sich der Filter um eigene Bedingungen erweitern und das Team
  // aller Praxen auslesen (08.12.2026, live bestätigt).
  if (typeof owner_id !== 'string' || !UUID_RE.test(owner_id)) return res.status(400).json({ error: 'owner_id invalid' });
  try {
    // Gleiche Bedingung wie /api/services/public (S-78, 0159): nur Praxen, die Online-Termine annehmen.
    const { data: buchbar, error: buchbarFehler } = await supabase
      .rpc('services_oeffentlich_buchbar', { p_konto: owner_id });
    if (buchbarFehler) throw buchbarFehler;
    if (buchbar !== true) return res.json({ team: [] });
    const { data, error } = await supabase
      .from('profiles')
      .select('id, owner_first_name, owner_last_name, business_name, role, avatar_url, is_active')
      .or(`id.eq.${owner_id},owner_id.eq.${owner_id}`);
    if (error) throw error;
    const team = (data || [])
      .filter(p => p.is_active !== false)
      .map(p => ({
        id: p.id,
        name: [p.owner_first_name, p.owner_last_name].filter(Boolean).join(' ') || p.business_name || 'Therapeut',
        avatar_url: p.avatar_url,
      }));
    return res.json({ team });
  } catch (e) {
    console.error('[team/public]', e.message);
    return res.status(500).json({ error: 'Failed to load team' });
  }
});

// GET /api/krankenkassen — public dropdown for booking form
app.get('/api/krankenkassen', async (req, res) => {
  try {
    const { data, error } = await supabase.from('krankenkassen').select('id, name, ik_number').order('name');
    if (error) throw error;
    return res.json({ krankenkassen: data || [] });
  } catch (e) {
    console.error('[krankenkassen]', e.message);
    return res.status(500).json({ error: 'Failed to load Krankenkassen' });
  }
});

// Gehört der Therapeut wirklich zu dieser Praxis?
//
// Muss vor JEDEM Termin-Insert laufen. Die Therapeuten-ID kommt teils aus dem
// oeffentlichen Anfrage-Formular und ist ueber /api/team/public auch noch
// auffindbar; die Inserts laufen mit service_role, also ohne RLS. Ohne diese
// Pruefung liesse sich der Kalender einer FREMDEN Praxis mit bestaetigten
// Terminen zustellen — und ueber no_overlapping_bookings blockieren.
async function gehoertZurPraxis(empId, ownerId) {
  if (!empId || !ownerId) return false;
  if (empId === ownerId) return true;
  const { data } = await supabase.from('profiles')
    .select('id').eq('id', empId).eq('owner_id', ownerId).neq('is_active', false).maybeSingle();
  return Boolean(data);
}

// Legt aus einer bestätigten Terminanfrage die Termine im Kalender an.
// Wird vom Auto-Akzeptieren (/booking-request/create) und vom manuellen Bestätigen
// (/booking-request/approve) benutzt, damit beide Wege exakt dieselben Termine erzeugen.
// Die Logik selbst liegt in ./booking/from-request.js, damit sie testbar ist.
const createBookingsFromRequest = createBookingsFromRequestFactory({
  supabase, berlinLocalToUTC, generateRecurringDates, getAvailableSlots,
  // Konfliktliste mit Härtegrad (sperre) für das manuelle Bestätigen — gleiche Regeln wie /api/booking/termin-pruefen.
  konfliktePruefen: async (ownerId, empId, dateStr, timeStr, duration, serviceId, businessId = null) => {
    const folgetag = new Date(Date.parse(dateStr + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);
    const daten = await planungLaden(supabase, {
      ownerId, businessId: businessId || undefined, empId, serviceIds: serviceId ? [serviceId] : [],
      tag: dateStr, folgetag, von: berlinDayBoundsUTC(dateStr).start, bis: berlinDayBoundsUTC(folgetag).end,
    });
    return terminPruefen(daten, { start: berlinLocalToUTC(dateStr, timeStr).getTime(), dauer: duration, empId });
  },
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/booking-request/status?request_id=… — public, Bearer-Token (Widget, guvenlik S-52).
// Antwort nur Status + Termin + ein Satz. Unbekannte ID und falscher Token sind
// nicht unterscheidbar (404), damit sich Anfrage-IDs nicht abtasten lassen.
app.get('/api/booking-request/status', bookingRequestStatusLimiter, async (req, res) => {
  const requestId = String(req.query.request_id || '');
  const auth = String(req.headers.authorization || '');
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const unbekannt = () => res.status(404).json({ error: 'Anfrage nicht gefunden' });
  if (!UUID_RE.test(requestId) || !/^[0-9a-f]{32}$/.test(token)) return unbekannt();
  try {
    const { data: row, error } = await supabase.from('booking_requests')
      .select('id, owner_id, patient_id, status, booking_id, preferred_date, preferred_time, alternativ_angeboten_at')
      .eq('id', requestId).maybeSingle();
    if (error) throw error;
    if (!row) return unbekannt();
    const erwartet = requestToken(process.env.SUPABASE_SERVICE_ROLE_KEY, row.id, row.patient_id);
    if (!tokenMatches(erwartet, token)) return unbekannt();
    let start = null;
    if (row.status === 'approved' && row.booking_id) {
      const { data: b } = await supabase.from('bookings')
        .select('start_time').eq('id', row.booking_id).eq('owner_id', row.owner_id).maybeSingle();
      start = b?.start_time || null;
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json(toPublicStatus(row, start));
  } catch (e) {
    console.error('[booking-request/status]', e.message);
    return res.status(500).json({ error: 'Status konnte nicht abgerufen werden' });
  }
});

// GET /api/booking-request/praxis?owner_id=… — public. Liefert nur die Angaben, die das Widget
// fuer Datenschutzhinweis und Praxisnamen braucht (RPC public_praxis_angaben, wie bei
// booking-request.html, aber serverseitig — das Widget bekommt keinen Supabase-Client).
app.get('/api/booking-request/praxis', bookingRequestStatusLimiter, async (req, res) => {
  const ownerId = String(req.query.owner_id || '');
  if (!UUID_RE.test(ownerId)) return res.status(400).json({ error: 'Ungültige Praxis' });
  try {
    const { data, error } = await supabase.rpc('public_praxis_angaben', { p_owner_id: ownerId, p_business_id: null });
    if (error) throw error;
    const z = Array.isArray(data) ? data[0] : data;
    if (!z) return res.status(404).json({ error: 'Ungültige Praxis' });
    // Fachbereich: das Widget zeigt die Anliegen-Karten nur bei Podologie (12.10.2026).
    const { data: sektor } = await supabase.rpc('public_praxis_sector', { p_owner_id: ownerId });
    const t = (w) => String(w ?? '').trim();
    const https = (w) => (/^https:\/\//i.test(t(w)) ? t(w) : null);
    const strasse = [t(z.strasse), t(z.hausnummer)].filter(Boolean).join(' ');
    const ort = [t(z.plz), t(z.ort)].filter(Boolean).join(' ');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.json({
      name: t(z.praxis_name),
      inhaber: t(z.inhaber_name),
      anschrift: [strasse, ort].filter(Boolean).join(', '),
      impressumUrl: https(z.impressum_url),
      datenschutzUrl: https(z.datenschutz_url),
      vollstaendig: Boolean(t(z.praxis_name) && t(z.strasse) && t(z.plz) && t(z.ort)),
      bereich: t(sektor).toLowerCase() || null,
    });
  } catch (e) {
    console.error('[booking-request/praxis]', e.message);
    return res.status(500).json({ error: 'Praxisangaben nicht verfügbar' });
  }
});

// Rechenaufgabe vor der Terminanfrage (Ops #394, guvenlik S-06, Konsey 05.10.: ALTCHA-Art, eigener Server).
// Geheimnis beim Start: ANFRAGE_POW_SECRET (>= 32 Zeichen, sonst Startabbruch) oder aus dem Service-Schlüssel
// abgeleitet; Schwierigkeit ANFRAGE_POW_MAX (10 000–1 000 000, Standard 100 000).
const POW_GEHEIMNIS = powGeheimnis(process.env);
const POW_MAX = powMax(process.env.ANFRAGE_POW_MAX);

// GET /api/booking-request/challenge — public. Neue Aufgabe je Aufruf, nichts gespeichert.
app.get('/api/booking-request/challenge', bookingRequestStatusLimiter, (_req, res) => {
  res.set('Cache-Control', 'no-store');
  return res.json(stelleAufgabe({ geheimnis: POW_GEHEIMNIS, max: POW_MAX }));
});

// POST /api/booking-request/create — public (service_role handles auth)
// Reihenfolge (guvenlik-Auflage 3): Rechenaufgabe prüfen → reine Feldprüfungen → Aufgabe verbrauchen → DB-Arbeit.
// So kostet ein Tippfehler die Lösung nicht, und vor der Lösung erreicht keine Anfrage die Datenbank.
app.post('/api/booking-request/create', bookingRequestLimiter, bookingRequestAdresseLimiter, async (req, res) => {
  if (checkHoneypot(req, res)) return;
  const powPruefung = pruefeLoesung(req.body?.pow, { geheimnis: POW_GEHEIMNIS });
  if (!powPruefung.ok) {
    console.warn('[booking-request/create] Rechenaufgabe:', powPruefung.code);
    return res.status(400).json({ error: POW_FEHLERTEXT[powPruefung.code], code: powPruefung.code });
  }
  try {
    const {
      owner_id, patient_id, patient,
      payment_type, service_id, employee_id,
      preferred_date, preferred_time, session_count,
      krankenkasse, arzt_name, verordnung_datum, icd10_diagnose, diagnosegruppe,
      behandlungsart, verordnung_sitzungen, frequenz, verordnung_typ, doppelbehandlung,
      pkv_versicherung, arzt_ueberweisung, arzt_ueberweisung_name,
      bg_aktenzeichen, bg_name, unfalldatum, durchgangsarzt,
      notizen, source, dokument
    } = req.body || {};
    // Einbettbares Widget (widget/): anonyme Fremdseite, siehe guvenlik S-52..S-55.
    const ausWidget = source === 'widget';
    // Freiwillige Arztmeldung / Verordnung (nicht im Widget): strenge Magic-Bytes- & Größenprüfung vor DB-Write.
    const dokCheck = (!ausWidget && dokument != null)
      ? pruefeAnfrageDokument(dokument)
      : { ok: true, leer: true };
    if (!dokCheck.ok) return res.status(400).json({ error: dokCheck.error });

    // Keine Einwilligungspflicht mehr (legal-de 09.10.2026, K2b.15): Rechtsgrundlage ist
    // Art. 6(1)(b) / 9(2)(h) + § 22 BDSG; ein mitgeschicktes dsgvo_consent wird ignoriert.
    if (!owner_id || !payment_type) {
      return res.status(400).json({ error: 'owner_id und payment_type erforderlich' });
    }
    if (!sitzungszahlGueltig(session_count) || !sitzungszahlGueltig(verordnung_sitzungen)) {
      return res.status(400).json({ error: 'Sitzungszahl muss zwischen 1 und 99 liegen' });
    }
    if (!['gkv', 'pkv', 'selbstzahler', 'bg'].includes(payment_type)) {
      return res.status(400).json({ error: 'Ungültiger Zahlungstyp' });
    }

    // Fuer JEDE anonyme Anfrage, nicht nur fuer das Widget: `source` setzt der Client selbst
    // und ein Skript laesst es weg (guvenlik S-54/S-55 Abnahme 11.10.2026).
    const feldFehler = pruefeOeffentlichePatientAngaben(patient);
    if (feldFehler) return res.status(400).json({ error: feldFehler });
    const kontaktFehler = pruefeKontaktNeuePerson(patient, patient_id);
    if (kontaktFehler) return res.status(400).json({ error: kontaktFehler });
    if (ausWidget) {
      const regelFehler = pruefeWidgetAnfrage(req.body);
      if (regelFehler) return res.status(400).json({ error: regelFehler });
    }

    // Erst jetzt zählt die Lösung als verbraucht (einmalig, clusterweit).
    const verbrauch = await verbraucheLoesung(supabase, powPruefung);
    if (!verbrauch.ok) return res.status(409).json({ error: POW_FEHLERTEXT[verbrauch.code], code: verbrauch.code });

    const ownerRes = await validateOwnerProfile(supabase, owner_id);
    if (!ownerRes.ok) return res.status(ownerRes.status).json({ error: ownerRes.error });
    const ownerProfile = ownerRes.profile;
    // Widget: die Notiz baut der Server aus festen Optionen, ein vom Client geschickter Text
    // wird ignoriert. Kein Wunschdatum — die Praxis legt es beim Bestaetigen fest.
    const notizText = ausWidget ? baueWidgetNotiz(req.body.widget) : (notizen ? String(notizen).substring(0, 500) : null);
    {
      const seit = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { count, error: cntErr } = await supabase.from('booking_requests')
        .select('id', { count: 'exact', head: true }).eq('owner_id', owner_id).gte('created_at', seit);
      if (cntErr) throw cntErr;
      if ((count || 0) >= ANFRAGEN_TAGESDECKEL) {
        return res.status(429).json({ error: 'Zu viele Anfragen. Bitte rufen Sie die Praxis an.' });
      }
    }

    if (service_id) {
      const sRes = await validateService(supabase, service_id, owner_id);
      if (!sRes.ok) return res.status(sRes.status).json({ error: sRes.error });
    }

    if (employee_id) {
      const eRes = await validateTherapist(supabase, employee_id, owner_id);
      if (!eRes.ok) return res.status(eRes.status).json({ error: eRes.error });
    }

    const anfrageDaten = {
      owner_id, employee_id: employee_id || null,
      service_id: service_id || null, payment_type,
      preferred_date: ausWidget ? null : (preferred_date || null),
      preferred_time: ausWidget ? null : (preferred_time || null),
      session_count: session_count || 1,
      krankenkasse: krankenkasse || null, arzt_name: arzt_name || null,
      verordnung_datum: verordnung_datum || null, icd10_diagnose: icd10_diagnose || null,
      diagnosegruppe: diagnosegruppe || null,
      behandlungsart: behandlungsart || null, verordnung_sitzungen: verordnung_sitzungen || null,
      frequenz: frequenz || null,
      verordnung_typ: verordnung_typ === 'Erstverordnung' ? 'erst' : verordnung_typ === 'Folgeverordnung' ? 'folge' : null,
      doppelbehandlung: doppelbehandlung || false,
      pkv_versicherung: pkv_versicherung || null,
      arzt_ueberweisung: arzt_ueberweisung || false,
      arzt_ueberweisung_name: arzt_ueberweisung_name || null,
      bg_aktenzeichen: bg_aktenzeichen || null, bg_name: bg_name || null,
      unfalldatum: unfalldatum || null, durchgangsarzt: durchgangsarzt || null,
      notizen: notizText,
      // dsgvo_consent/consent_at nicht mehr setzen (Default false/null) — sonst wäre eine
      // nie eingeholte Einwilligung dokumentiert (legal-de 09.10.2026). Altzeilen bleiben.
    };

    let resolvedPatientId = patient_id || null;
    let request;
    if (resolvedPatientId) {
      const pRes = await validatePatient(supabase, resolvedPatientId, owner_id);
      if (!pRes.ok) return res.status(pRes.status).json({ error: pRes.error });
    } else if (patient) {
      const { vorname, nachname, geburtsdatum, email: patEmail, telefon } = patient;
      if (!vorname || !nachname || !geburtsdatum) return res.status(400).json({ error: 'Patientendaten unvollständig' });
      const vornameMuster = patientenNameMuster(vorname);
      const nachnameMuster = patientenNameMuster(nachname);
      if (!vornameMuster || !nachnameMuster) return res.status(400).json({ error: 'Ungültiger Patientenname' });
      const patientDaten = { vorname: vorname.trim(), nachname: nachname.trim(), geburtsdatum, email: patEmail || null, telefon: telefon || null };
      const gespeichert = await supabase.rpc('buchungsanfrage_mit_patient', { p_anfrage: anfrageDaten, p_patient: patientDaten });
      if (!gespeichert.error) {
        if (!gespeichert.data?.id || !gespeichert.data.patient_id) throw new Error('Buchungsanfrage ohne Rückgabedaten');
        request = gespeichert.data;
        resolvedPatientId = request.patient_id;
      } else if (gespeichert.error.message === 'STANDORT_ARCHIVIERT') {
        return res.status(409).json({ error: 'Dieser Standort ist nicht mehr verfügbar.' });
      } else if (gespeichert.error.message === 'ANFRAGE_PATIENT_NICHT_EINDEUTIG') {
        return res.status(409).json({ error: 'Patientenzuordnung nicht eindeutig. Bitte kontaktieren Sie die Praxis.' });
      } else {
        if (gespeichert.error.code !== 'PGRST202') throw gespeichert.error;
        // Nur vor der Migration gilt der Altpfad. Ein alter PostgREST-Cache
        // bei schon migrierter DB darf die atomare Speicherung nicht umgehen.
        const { error: schemaFehler } = await supabase.from('businesses')
          .select('archiviert_am').eq('owner_id', owner_id).limit(1);
        if (schemaFehler?.code !== '42703') {
          return res.status(503).json({ error: 'Terminanfragen sind kurzzeitig nicht verfügbar. Bitte versuchen Sie es erneut.' });
        }
        const { data: newPat, error: patErr } = await supabase
          .from('patients')
          .insert({ owner_id, ...patientDaten })
          .select('id').single();
        if (patErr) {
          if (patErr.code === '23505') {
            const { data: existing, error: lookupError } = await supabase.from('patients')
              .select('id').eq('owner_id', owner_id).ilike('nachname', nachnameMuster)
              .ilike('vorname', vornameMuster).eq('geburtsdatum', geburtsdatum).limit(2);
            if (lookupError) throw lookupError;
            if (existing?.length !== 1) return res.status(409).json({ error: 'Patientenzuordnung nicht eindeutig. Bitte kontaktieren Sie die Praxis.' });
            resolvedPatientId = existing[0].id;
          } else throw patErr;
        } else {
          resolvedPatientId = newPat.id;
        }
      }
    }

    let reqErr;
    if (!request) {
      ({ data: request, error: reqErr } = await supabase.from('booking_requests')
        .insert({ ...anfrageDaten, patient_id: resolvedPatientId })
        .select('id, created_at').single());
    }
    if (reqErr?.message === 'STANDORT_ARCHIVIERT') return res.status(409).json({ error: 'Dieser Standort ist nicht mehr verfügbar.' });
    if (reqErr) throw reqErr;
    if (!request.created_at) {
      // buchungsanfrage_mit_patient (0153) liefert nur id + patient_id; die Mail braucht den Eingangszeitpunkt.
      // Die Anfrage ist schon gespeichert: ein Lesefehler darf sie nicht mehr scheitern lassen.
      const { data: zeit } = await supabase.from('booking_requests')
        .select('created_at').eq('id', request.id).single();
      request.created_at = zeit?.created_at || new Date().toISOString();
    }

    if (!dokCheck.leer && supabase.storage?.from) {
      const pfad = anfrageDokumentPfad(owner_id, request.id, dokCheck.ext);
      const { error: upErr } = await supabase.storage
        .from(DOKUMENT_BUCKET)
        .upload(pfad, dokCheck.buffer, { contentType: dokCheck.contentType, upsert: false });
      if (upErr) {
        console.error('[booking-request/create] dokument upload:', upErr.message);
      } else {
        const { error: updDokErr } = await supabase
          .from('booking_requests')
          .update({ dokument_pfad: pfad, dokument_name: dokCheck.dateiname })
          .eq('id', request.id);
        if (updDokErr) {
          console.warn('[booking-request/create] dokument metadata:', updDokErr.message);
          // Ohne Eintrag fände keine Löschfrist die Datei wieder.
          const { error: remErr } = await supabase.storage.from(DOKUMENT_BUCKET).remove([pfad]);
          if (remErr) console.error('[booking-request/create] dokument aufräumen:', remErr.message);
        }
      }
    }

    const { data: autoConfig } = await supabase.from('profiles')
      .select('booking_auto_approve, booking_auto_approve_types').eq('id', owner_id).maybeSingle();
    // GKV/BG brauchen immer die Verordnungsprüfung durch die Praxis. Die Liste schreibt die
    // Praxis selbst per PostgREST, deshalb setzt der Server die Grenze hier durch (Befund A4, 01.12.2026).
    const autoTypes = (autoConfig?.booking_auto_approve_types || []).filter((t) => t === 'selbstzahler' || t === 'pkv');

    // Auto-Akzeptieren braucht einen Therapeuten — ohne ihn koennte kein Termin im
    // Kalender entstehen. Ohne Therapeut laeuft die Anfrage deshalb ganz normal als
    // "offen" weiter, damit die Praxis beim Bestaetigen jemanden auswaehlen kann.
    // Widget-Anfragen werden nicht automatisch angenommen. ACHTUNG (guvenlik S-54, offen): `source`
    // kommt vom Client — ein Skript laesst es weg und landet hier. Der Schutz gilt nur gegen das
    // ehrliche Widget; Auto-Annehmen ist heute bei keiner Praxis aktiv.
    // Ohne Datum und Uhrzeit kein Auto-Annehmen: from-request.js legte den Termin sonst auf „jetzt“.
    // Ohne Leistung („Weiß ich nicht, die Praxis wählt“, 10.12.2026) auch nicht: der Termin hätte keine Leistung.
    if (!ausWidget && service_id && preferred_date && preferred_time && autoConfig?.booking_auto_approve && autoTypes.includes(payment_type)
        && employee_id && await gehoertZurPraxis(employee_id, owner_id)) {
      const { data: pat } = resolvedPatientId
        ? await supabase.from('patients').select('email, vorname, nachname, geburtsdatum, telefon').eq('id', resolvedPatientId).maybeSingle()
        : { data: null };
      const patName = pat ? `${pat.vorname} ${pat.nachname}` : 'Patient';
      // Review A5 #1 (S-76 A5-3): Vor Konfliktprüfung KEINE neue `leads`-Zeile anlegen,
      // sonst hinterließe ein abgelehnter Auto-Approve-Konflikt einen unbestätigten Lead
      // für Folgeanfragen. Erst nach konfliktfreier Buchung ggf. neue Akte anlegen.
      const autoLeadId = await vorhandeneAkte(supabase, { ownerId: owner_id, patient: pat });

      const autoResult = await createBookingsFromRequest({
        service_id: service_id || null,
        preferred_date: preferred_date || null,
        preferred_time: preferred_time || null,
        verordnung_sitzungen: verordnung_sitzungen || null,
        frequenz: frequenz || null,
      }, owner_id, employee_id, patName, { leadId: autoLeadId });

      // Wunschtermin inzwischen belegt: NICHT automatisch bestaetigen, sondern die
      // Anfrage offen lassen — sonst haette der Patient eine Zusage ohne Termin.
      // Der Ablauf faellt dann unten in den normalen "offen"-Weg samt Praxis-Mail.
      if (!autoResult.conflict) {
        const finaleLeadId = autoLeadId || await akteNachAnnahme(supabase, {
          ownerId: owner_id,
          bookingIds: autoResult.booking_ids,
          patient: pat,
          paymentType: payment_type,
          krankenkasse: krankenkasse || null,
        });
        await leadAlsGebuchtMarkieren(supabase, finaleLeadId);   // A3: erst jetzt gibt es den Termin
        await supabase.from('booking_requests')
          .update({
            status: 'approved', auto_approved: true,
            booking_id: autoResult.booking_id, booking_ids: autoResult.booking_ids,
          })
          .eq('id', request.id);
        const mailKanalInfo = await mailKanal({ supabase, ownerId: owner_id, zweck: 'booking' }).catch(() => null);
        const autoAntwort = { id: request.id, status: 'auto_approved', mail_aktiv: Boolean(mailKanalInfo?.weg && mailKanalInfo.weg !== 'kein'), token: requestToken(process.env.SUPABASE_SERVICE_ROLE_KEY, request.id, resolvedPatientId) };
        res.json(autoAntwort);
        // A5 (guvenlik S-76 A5-2/A5-5/A5-8): Nachlauf strikt nach HTTP-Antwort & DB-Commit,
        // neutrale Anrede, requireTLS + SSRF-Pinning, O-155 Box-Schutz, kein Werbefooter.
        setImmediate(() => {
          sendePatientTerminBestaetigung({
            supabase,
            ownerId: owner_id,
            ownerProfile,
            patientEmail: pat?.email || null,
            patientId: resolvedPatientId,
            requestId: request.id,
            datum: preferred_date || null,
            uhrzeit: preferred_time || null,
            quelle: 'auto',
          }).catch((err) => console.error('[booking-request/create] auto-approve mail', err?.code || 'VERSAND_FEHLER'));
        });
        return;
      }
    }

    // A5 (guvenlik S-76 A5-2): HTTP-Antwort strikt VOR Bestandsabgleich, 24h-Cap-RPC und SMTP-Versand,
    // damit weder Timing- noch Status-Orakel entstehen und Mailfehler niemals den DB-Commit beeinflussen.
    // Review A5 #5: beide Nachlauf-Mails unabhängig isoliert, damit Fehler in Mail 1 Mail 2 nicht blockiert.
    const eingereichteEmail = typeof patient?.email === 'string' ? patient.email : null;
    const mailKanalInfo = await mailKanal({ supabase, ownerId: owner_id, zweck: 'booking' }).catch(() => null);
    res.json({ id: request.id, status: 'pending', mail_aktiv: Boolean(mailKanalInfo?.weg && mailKanalInfo.weg !== 'kein'), token: requestToken(process.env.SUPABASE_SERVICE_ROLE_KEY, request.id, resolvedPatientId) });
    setImmediate(() => {
      sendePraxisHinweis({
        supabase,
        ownerId: owner_id,
        ownerProfile,
        ereignis: 'neue_anfrage',
        requestId: request.id,
      }).catch((err) => console.error('[booking-request/create] praxis-hinweis', err?.code || 'VERSAND_FEHLER'));
      sendeEingangsbestaetigung({
        supabase,
        ownerId: owner_id,
        ownerProfile,
        requestId: request.id,
        requestCreatedAt: request.created_at,
        eingereichteEmail,
      }).catch((err) => console.error('[booking-request/create] eingangsbestaetigung', err?.code || 'VERSAND_FEHLER'));
    });
    return;
  } catch (e) {
    console.error('[booking-request/create]', e.message);
    return res.status(500).json({ error: 'Anfrage konnte nicht gespeichert werden' });
  }
});

// GET /api/booking-request/list — auth required
app.get('/api/booking-request/list', requireAuthAI, bookingRequestApprovalLimiter, async (req, res) => {
  const userId = req.auth.userId;
  const { owner_id, status } = req.query;
  if (!owner_id) return res.status(400).json({ error: 'owner_id required' });
  try {
    const { data: profile } = await supabase.from('profiles').select('id, owner_id').eq('id', userId).maybeSingle();
    if (profile?.id !== owner_id && profile?.owner_id !== owner_id) return res.status(403).json({ error: 'Zugriff verweigert' });

    let query = supabase.from('booking_requests')
      .select('*, patients(vorname, nachname, geburtsdatum, email, telefon), services(title, duration_minutes)')
      .eq('owner_id', owner_id)
      .order('created_at', { ascending: false });
    if (status && status !== 'all') query = query.eq('status', status);
    const { data, error } = await query;
    if (error) throw error;
    // Zeitpunkt nur bei offenem Angebot: ältere Dashboards lesen ihn direkt und würden
    // ein angenommenes oder abgelaufenes Angebot sonst weiter als offen anzeigen.
    return res.json({ requests: (data || []).map((r) => ({
      ...r, angebot_offen: angebotOffen(r), alternativ_angeboten_at: angebotOffen(r) ? r.alternativ_angeboten_at : null,
    })) });
  } catch (e) {
    console.error('[booking-request/list]', e.message);
    return res.status(500).json({ error: 'Failed to load requests' });
  }
});

// GET /api/booking-request/:id/dokument — auth required (signierte Kurzzeit-URL für Arztmeldung/Verordnung)
app.get('/api/booking-request/:id/dokument', requireAuthAI, bookingRequestApprovalLimiter, async (req, res) => {
  const userId = req.auth.userId;
  const reqId = String(req.params.id || '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(reqId)) return res.status(400).json({ error: 'Ungültige Anfrage-ID' });
  try {
    const { data: profile } = await supabase.from('profiles').select('id, owner_id').eq('id', userId).maybeSingle();
    const { data: row, error } = await supabase
      .from('booking_requests')
      .select('id, owner_id, dokument_pfad, dokument_name')
      .eq('id', reqId)
      .maybeSingle();
    if (error) throw error;
    if (!row) return res.status(404).json({ error: 'Anfrage nicht gefunden' });
    if (profile?.id !== row.owner_id && profile?.owner_id !== row.owner_id) {
      return res.status(403).json({ error: 'Zugriff verweigert' });
    }
    if (!istPraxisPfad(row.dokument_pfad, row.owner_id, 'anfragen')) {
      return res.status(404).json({ error: 'Kein Dokument hinterlegt' });
    }
    const { data: signed, error: signErr } = await supabase.storage
      .from(DOKUMENT_BUCKET)
      .createSignedUrl(row.dokument_pfad, 120);
    if (signErr || !signed?.signedUrl) {
      return res.status(500).json({ error: 'Dokument konnte nicht geöffnet werden' });
    }
    return res.json({ url: signed.signedUrl, name: row.dokument_name || 'Arztmeldung' });
  } catch (e) {
    console.error('[booking-request/dokument]', e.message);
    return res.status(500).json({ error: 'Dokument konnte nicht geladen werden' });
  }
});

// Erlaubte Korrekturen beim Bestaetigen einer Terminanfrage.
//
// Bewusst nur die TERMINPLANUNG: Therapeut, Datum, Uhrzeit, Leistung, Sitzungszahl,
// interne Notiz. Die Verordnungsfakten (ICD, Diagnosegruppe, Krankenkasse, Arzt,
// Frequenz, Verordnungsdatum) bleiben hier unantastbar — sie stehen auf dem Rezept
// und werden im Rezept-Modul korrigiert, nicht nebenbei beim Bestaetigen.
//
// `verordnung_sitzungen` ist die Ausnahme in dieser Liste: sie steuert in
// createBookingsFromRequest, wie viele Termine der Serie entstehen. Der Patient tippt
// sie im oeffentlichen Formular selbst ein und vertippt sich dabei.
const ZEIT_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const DATUM_RE = /^\d{4}-\d{2}-\d{2}$/;

// Liefert { aenderungen } oder { fehler }. Prueft nur — schreibt nichts.
async function anfrageKorrekturenPruefen(body, ownerId) {
  const aenderungen = {};
  const setzen = (feld, wert) => { aenderungen[feld] = wert; };

  if (body.preferred_date !== undefined) {
    const v = body.preferred_date;
    if (v === null || v === '') return { fehler: 'Ein Termin braucht ein Datum' };
    if (!DATUM_RE.test(v) || Number.isNaN(Date.parse(v))) return { fehler: 'Ungültiges Datum' };
    setzen('preferred_date', v);
  }

  if (body.preferred_time !== undefined) {
    const v = body.preferred_time;
    if (v === null || v === '') return { fehler: 'Ein Termin braucht eine Uhrzeit' };
    if (!ZEIT_RE.test(v)) return { fehler: 'Ungültige Uhrzeit' };
    setzen('preferred_time', v.substring(0, 5));
  }

  if (body.service_id !== undefined) {
    const v = body.service_id;
    if (!v) {
      setzen('service_id', null);
    } else {
      // Ohne diese Pruefung koennte ein Praxisinhaber die Leistung einer FREMDEN Praxis
      // eintragen: deren Titel landet dann in der Bestaetigungsmail und deren Dauer in
      // der Slot-Berechnung. Die Mandantengrenze haengt genau an dieser Zeile.
      // Beide Spalten pruefen: `services.owner_id` ist nicht immer gefuellt, aeltere
      // Leistungen haengen nur an `user_id`. Nur `owner_id` zu pruefen wuerde eigene
      // Leistungen als "fremde Praxis" abweisen.
      const { data: svc } = await supabase.from('services')
        .select('id').eq('id', v).or(`owner_id.eq.${ownerId},user_id.eq.${ownerId}`).maybeSingle();
      if (!svc) return { fehler: 'Diese Leistung gehört nicht zu Ihrer Praxis' };
      setzen('service_id', v);
    }
  }

  for (const feld of ['session_count', 'verordnung_sitzungen']) {
    if (body[feld] === undefined) continue;
    const v = body[feld];
    if (v === null || v === '') { setzen(feld, null); continue; }
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 99) {
      return { fehler: 'Sitzungszahl muss zwischen 1 und 99 liegen' };
    }
    setzen(feld, n);
  }

  if (body.notizen !== undefined) {
    const v = body.notizen;
    // CHECK char_length(notizen) <= 500 — ungekuerzt wirft das Update einen DB-Fehler.
    setzen('notizen', v ? String(v).substring(0, 500) : null);
  }

  return { aenderungen };
}

// POST /api/booking-request/update — auth required (owner), ändert offene Anfrage ohne sie sofort zu bestätigen
app.post('/api/booking-request/update', requireAuthAI, bookingRequestApprovalLimiter, async (req, res) => {
  const userId = req.auth.userId;
  const { request_id, owner_id, employee_id: overrideEmployee } = req.body || {};
  if (!request_id || !owner_id) return res.status(400).json({ error: 'request_id und owner_id required' });
  try {
    const { data: profile } = await supabase.from('profiles').select('id').eq('id', userId).maybeSingle();
    if (profile?.id !== owner_id) return res.status(403).json({ error: 'Nur der Praxisinhaber kann Anfragen bearbeiten' });

    const { data: bookReq, error: reqErr } = await supabase.from('booking_requests')
      .select('id, status, employee_id')
      .eq('id', request_id).eq('owner_id', owner_id).maybeSingle();
    if (reqErr || !bookReq) return res.status(404).json({ error: 'Anfrage nicht gefunden' });
    if (bookReq.status !== 'pending') return res.status(409).json({ error: 'Anfrage wurde bereits bearbeitet' });

    const { aenderungen, fehler } = await anfrageKorrekturenPruefen(req.body || {}, owner_id);
    if (fehler) return res.status(400).json({ error: fehler });

    if (overrideEmployee !== undefined) {
      if (overrideEmployee === null || overrideEmployee === '') {
        aenderungen.employee_id = null;
      } else {
        if (!await gehoertZurPraxis(overrideEmployee, owner_id)) {
          return res.status(400).json({ error: 'Dieser Therapeut gehört nicht zu Ihrer Praxis' });
        }
        aenderungen.employee_id = overrideEmployee;
      }
    }

    if (!Object.keys(aenderungen).length) {
      return res.json({ ok: true, updated: false });
    }

    const { data: geaendert, error: updErr } = await supabase.from('booking_requests')
      .update({ ...aenderungen, updated_at: new Date().toISOString() })
      .eq('id', request_id).eq('owner_id', owner_id).eq('status', 'pending')
      .select('id').maybeSingle();
    if (updErr) throw updErr;
    if (!geaendert) return res.status(409).json({ error: 'Anfrage wurde bereits bearbeitet' });

    res.json({ ok: true, updated: true });
  } catch (e) {
    console.error('[booking-request/update]', e.message);
    res.status(500).json({ error: e.message });
  }
});

// POST /api/booking-request/approve — auth required (owner)
app.post('/api/booking-request/approve', requireAuthAI, bookingRequestApprovalLimiter, async (req, res) => {
  const userId = req.auth.userId;
  const { request_id, owner_id, employee_id: overrideEmployee } = req.body || {};
  if (!request_id || !owner_id) return res.status(400).json({ error: 'request_id und owner_id required' });
  try {
    const { data: profile } = await supabase.from('profiles').select('id').eq('id', userId).maybeSingle();
    if (profile?.id !== owner_id) return res.status(403).json({ error: 'Nur der Praxisinhaber kann Anfragen bestätigen' });

    const { data: bookReq, error: reqErr } = await supabase.from('booking_requests')
      .select('*, patients(vorname, nachname, email, geburtsdatum, telefon)')
      .eq('id', request_id).eq('owner_id', owner_id).maybeSingle();
    if (reqErr || !bookReq) return res.status(404).json({ error: 'Anfrage nicht gefunden' });
    if (bookReq.status !== 'pending') return res.status(409).json({ error: 'Anfrage wurde bereits bearbeitet' });

    const empId = overrideEmployee || bookReq.employee_id;
    if (!empId) return res.status(400).json({ error: 'Bitte wählen Sie einen Therapeuten für diesen Termin' });
    if (!await gehoertZurPraxis(empId, owner_id)) {
      return res.status(400).json({ error: 'Dieser Therapeut gehört nicht zu Ihrer Praxis' });
    }

    // Korrekturen des Praxisinhabers vor dem Bestaetigen. Vorher gab es nur "annehmen
    // wie eingetragen" oder "ablehnen" — ein Zahlendreher in der Uhrzeit kostete die
    // ganze Anfrage. Nur gesendete Felder werden angefasst (undefined = unveraendert).
    const { aenderungen, fehler } = await anfrageKorrekturenPruefen(req.body || {}, owner_id);
    if (fehler) return res.status(400).json({ error: fehler });

    // Ab hier gilt der korrigierte Stand: er geht in die Terminanlage UND in die
    // Bestaetigungsmail. Wuerde die Mail weiter aus bookReq lesen, bekaeme der Patient
    // seinen alten Wunschtermin bestaetigt, waehrend im Kalender der korrigierte steht.
    // Folgetermine aus der Maske (optional). Fehlt das Feld, gilt die Frequenz-Automatik wie bisher.
    const folge = folgeterminePruefen(req.body?.folgetermine);
    if (folge.fehler) return res.status(400).json({ error: folge.fehler });
    const anfrage = { ...bookReq, ...aenderungen, employee_id: empId, ...(folge.liste ? { folgetermine: folge.liste } : {}) };

    // Anfragen aus dem Widget kommen ohne Datum (nur Wochentage/Tageszeit). Ohne festgelegten
    // Termin wuerde createBookingsFromRequest den Termin auf „jetzt" legen.
    if (!anfrage.preferred_date || !anfrage.preferred_time) {
      return res.status(400).json({ error: 'Bitte legen Sie Datum und Uhrzeit fest, bevor Sie die Anfrage bestätigen.' });
    }

    const patName = bookReq.patients ? `${bookReq.patients.vorname} ${bookReq.patients.nachname}` : 'Patient';
    // Vorher nur suchen. Neu angelegt wird erst nach der Annahme (akteNachAnnahme).
    const leadId = await vorhandeneAkte(supabase, { ownerId: owner_id, patient: bookReq.patients });
    // Ergotherapie (E3): die in der Maske gezeigte Dauer (Regelzeit der Position). Ohne Angabe gilt die Leistungsdauer.
    const dauerWunsch = Number(req.body?.dauer_minuten);
    const result = await createBookingsFromRequest(anfrage, owner_id, empId, patName, {
      leadId,
      ...(Number.isInteger(dauerWunsch) && dauerWunsch >= 5 && dauerWunsch <= 480 ? { dauer: dauerWunsch } : {}),
      commit: anfrageCommit(supabase, {
        requestId: request_id, ownerId: owner_id, actorId: userId, employeeId: empId,
        erwartetesUpdatedAt: bookReq.updated_at, aenderungen,
      }),
    });
    if (result.conflict) {
      return res.status(409).json({
        error: result.reason || 'Der Wunschtermin ist inzwischen belegt. Bitte einen anderen Termin mit dem Patienten vereinbaren.',
      });
    }
    // A3: erst nach atomarer Bestätigung, auch für die erst jetzt angelegte Akte
    await leadAlsGebuchtMarkieren(supabase, leadId || await akteNachAnnahme(supabase, {
      ownerId: owner_id, bookingIds: result.booking_ids, patient: bookReq.patients,
      paymentType: bookReq.payment_type, krankenkasse: bookReq.krankenkasse,
    }));

    // A2: Ehrlicher Versandstatus — Entscheidung ist gespeichert, Versand läuft mit Zeitlimit;
    // Fehler/Timeout machen den Termin nicht rückgängig und liefern den linkfreien Kopiertext (O-155).
    if (!bookReq.patients?.email) {
      result.mail_status = 'keine_adresse';
      result.mail_fehler_code = null;
      result.mail_hinweis = null;
    } else {
      try {
        const kanal = await mailKanal({ supabase, ownerId: owner_id, zweck: 'booking' });
        const [{ data: ownerP }, { data: empP }] = await Promise.all([
          supabase.from('profiles').select('business_name, email').eq('id', owner_id).maybeSingle(),
          // Bewusst ohne `email`: der Fallback für den Therapeutennamen darf keine
          // Mitarbeiter-Adresse in die Patientenmail schreiben.
          supabase.from('profiles')
            .select('owner_first_name, owner_last_name, business_name').eq('id', empId).maybeSingle(),
        ]);
        const empName = [empP?.owner_first_name, empP?.owner_last_name].filter(Boolean).join(' ')
          || empP?.business_name || '';
        const entwurf = entwurfBestaetigt({
          to: bookReq.patients.email, vorname: bookReq.patients.vorname, praxis: ownerP?.business_name,
          datum: anfrage.preferred_date, uhrzeit: anfrage.preferred_time, therapeut: empName,
        });
        const erzwingeEntwurf = mailEntwurfStattVersand(kanal);
        let optionen = null;
        if (!erzwingeEntwurf && kanal?.weg === 'smtp') {
          const cancelToken = crypto.createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY)
            .update(`${request_id}:${bookReq.patient_id}`).digest('hex').substring(0, 32);
          const { html, text } = renderePraxuraMail({
            praxis: ownerP?.business_name || 'Praxura',
            titel: 'Termin bestätigt ✓',
            anrede: `Hallo ${bookReq.patients.vorname || ''},`.replace(' ,', ','),
            absaetze: ['Ihr Termin wurde erfolgreich bestätigt.'],
            boxZeilen: [
              { label: 'Praxis', wert: ownerP?.business_name || 'Praxura' },
              ...(anfrage.preferred_date ? [{ label: 'Datum', wert: new Date(anfrage.preferred_date).toLocaleDateString('de-DE') }] : []),
              ...(anfrage.preferred_time ? [{ label: 'Uhrzeit', wert: `${anfrage.preferred_time} Uhr` }] : []),
              ...(empName ? [{ label: 'Therapeut', wert: empName }] : []),
            ],
            aktionen: [{ label: 'Termin stornieren', href: `${appBaseUrl()}/booking-request.html?cancel=${encodeURIComponent(request_id)}&token=${cancelToken}`, stil: 'link' }],
            hinweis: 'Die Uhrzeit ist ein Richtwert – bitte planen Sie 5–10 Minuten Puffer ein.',
          });
          optionen = baueMailOptionen({
            from: kanal.from(ownerP?.business_name),
            replyTo: ownerP?.email || undefined,
            to: bookReq.patients.email,
            subject: `Ihr Termin wurde bestätigt – ${ownerP?.business_name || 'Praxura'}`,
            html,
            text,
            autoSubmitted: true,
          });
        }
        const mailErgebnis = await sendeMailEhrlich({
          supabase, ownerId: owner_id, empfaenger: bookReq.patients.email, kanal,
          erzwingeEntwurf, optionen, entwurf, logTag: '[booking-request/approve] email',
        });
        Object.assign(result, mailErgebnis);
      } catch (mailErr) {
        console.error('[booking-request/approve] email-prep', mailErr?.code || 'VERSAND_FEHLER');
        Object.assign(result, {
          mail_status: 'nicht_gesendet',
          mail_fehler_code: typeof mailErr?.code === 'string' ? mailErr.code : 'VERSAND_FEHLER',
          mail_hinweis: 'Die E-Mail konnte nicht vorbereitet werden — Ihre Entscheidung wurde gespeichert.',
          mailEntwurf: entwurfBestaetigt({
            to: bookReq.patients.email, vorname: bookReq.patients.vorname, praxis: '',
            datum: anfrage.preferred_date, uhrzeit: anfrage.preferred_time, therapeut: '',
          }),
        });
      }
    }

    return res.json(result);
  } catch (e) {
    console.error('[booking-request/approve]', e.message);
    if (e.message === 'Person nicht verfügbar') {
      return res.status(400).json({ error: 'Dieser Therapeut ist derzeit nicht aktiv. Bitte wählen Sie einen aktiven Therapeuten.' });
    }
    return res.status(e.status === 503 ? 503 : 500).json({ error: e.status === 503
      ? 'Terminbestätigung derzeit nicht verfügbar. Bitte Datenbankstand prüfen.' : 'Bestätigung fehlgeschlagen' });
  }
});

// POST /api/booking-request/decline — auth required (owner)
app.post('/api/booking-request/decline', requireAuthAI, bookingRequestApprovalLimiter, async (req, res) => {
  const userId = req.auth.userId;
  const { request_id, owner_id, reason } = req.body || {};
  if (!request_id || !owner_id) return res.status(400).json({ error: 'request_id und owner_id required' });
  try {
    const { data: profile } = await supabase.from('profiles').select('id').eq('id', userId).maybeSingle();
    if (profile?.id !== owner_id) return res.status(403).json({ error: 'Zugriff verweigert' });

    const { data: bookReq } = await supabase.from('booking_requests')
      .select('*, patients(vorname, email)')
      .eq('id', request_id).eq('owner_id', owner_id).maybeSingle();
    if (!bookReq) return res.status(404).json({ error: 'Anfrage nicht gefunden' });
    // Ohne diese Pruefung liesse sich eine bereits bestaetigte Anfrage nachtraeglich
    // ablehnen: der Patient bekaeme eine Absage, der Termin bliebe aber im Kalender.
    if (bookReq.status !== 'pending') return res.status(409).json({ error: 'Anfrage wurde bereits bearbeitet' });

    // Die Prüfung oben kann veraltet sein: erst das bedingte Update entscheidet, dann die Mail.
    const { data: abgelehnt, error: declineErr } = await supabase.from('booking_requests')
      .update({ status: 'declined', updated_at: new Date().toISOString() })
      .eq('id', request_id).eq('owner_id', owner_id).eq('status', 'pending')
      .select('id').maybeSingle();
    if (declineErr) throw declineErr;
    if (!abgelehnt) return res.status(409).json({ error: 'Anfrage wurde bereits bearbeitet' });

    if (!bookReq.patients?.email) {
      return res.json({ ok: true, mail_status: 'keine_adresse', mail_fehler_code: null, mail_hinweis: null });
    }
    try {
      const kanal = await mailKanal({ supabase, ownerId: owner_id, zweck: 'booking' });
      const { data: ownerP } = await supabase.from('profiles').select('business_name, email').eq('id', owner_id).maybeSingle();
      const entwurf = entwurfAbgelehnt({
        to: bookReq.patients.email, vorname: bookReq.patients.vorname, praxis: ownerP?.business_name, grund: reason,
      });
      const erzwingeEntwurf = mailEntwurfStattVersand(kanal);
      let optionen = null;
      if (!erzwingeEntwurf && kanal?.weg === 'smtp') {
        const { html, text } = renderePraxuraMail({
          praxis: ownerP?.business_name || 'Praxura',
          titel: 'Rückmeldung zu Ihrer Terminanfrage',
          anrede: `Hallo ${bookReq.patients.vorname || ''},`.replace(' ,', ','),
          absaetze: [
            'Leider können wir Ihren angefragten Zeitraum aktuell nicht direkt bestätigen.',
            ...(reason ? [`Hinweis der Praxis: ${reason}`] : []),
            'Bitte rufen Sie uns gerne an oder senden Sie uns eine neue Anfrage mit alternativen Tagen.',
          ],
          hinweis: 'Sie können auf diese E-Mail direkt antworten.',
        });
        optionen = baueMailOptionen({
          from: kanal.from(ownerP?.business_name),
          replyTo: ownerP?.email || undefined,
          to: bookReq.patients.email,
          subject: `Rückmeldung zu Ihrer Terminanfrage – ${ownerP?.business_name || 'Praxura'}`,
          html,
          text,
          autoSubmitted: true,
        });
      }
      const mailErgebnis = await sendeMailEhrlich({
        supabase, ownerId: owner_id, empfaenger: bookReq.patients.email, kanal,
        erzwingeEntwurf, optionen, entwurf, logTag: '[booking-request/decline] email',
      });
      return res.json({ ok: true, ...mailErgebnis });
    } catch (mailErr) {
      console.error('[booking-request/decline] email-prep', mailErr?.code || 'VERSAND_FEHLER');
      return res.json({
        ok: true,
        mail_status: 'nicht_gesendet',
        mail_fehler_code: typeof mailErr?.code === 'string' ? mailErr.code : 'VERSAND_FEHLER',
        mail_hinweis: 'Die E-Mail konnte nicht vorbereitet werden — Ihre Entscheidung wurde gespeichert.',
        mailEntwurf: entwurfAbgelehnt({
          to: bookReq.patients.email, vorname: bookReq.patients.vorname, praxis: '', grund: reason,
        }),
      });
    }
  } catch (e) {
    console.error('[booking-request/decline]', e.message);
    return res.status(500).json({ error: 'Ablehnung fehlgeschlagen' });
  }
});

// POST /api/booking-request/cancel-preview — public, rein lesend (0 DB-Writes, Mailscanner-Schutz, A3)
app.post('/api/booking-request/cancel-preview', bookingRequestLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { request_id, token } = req.body || {};
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const tokRe = /^[0-9a-f]{32}$/i;
  if (!request_id || !token || !uuidRe.test(String(request_id)) || !tokRe.test(String(token))) {
    return res.status(403).json({ error: 'Ungültiger Link' });
  }
  try {
    const { data: bookReq, error: reqErr } = await supabase.from('booking_requests')
      .select('id, owner_id, patient_id, status, booking_id, booking_ids')
      .eq('id', request_id).maybeSingle();
    if (reqErr) throw reqErr;
    // S-75#2: Token IMMER vor Status prüfen, identische 403-Antwort (kein Orakel).
    if (!bookReq || !tokenMatches(requestToken(process.env.SUPABASE_SERVICE_ROLE_KEY, request_id, bookReq.patient_id), token)) {
      return res.status(403).json({ error: 'Ungültiger Link' });
    }
    const vorschau = await ladeStornoVorschau(supabase, bookReq);
    return res.json(vorschau);
  } catch (e) {
    console.error('[booking-request/cancel-preview]', e?.code || 'FEHLER');
    return res.status(500).json({ error: 'Vorschau konnte nicht geladen werden' });
  }
});

// POST /api/booking-request/cancel — public (patient link with HMAC token, atomare RPC, A3)
app.post('/api/booking-request/cancel', bookingRequestLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { request_id, token, booking_ids } = req.body || {};
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const tokRe = /^[0-9a-f]{32}$/i;
  if (!request_id || !token) return res.status(400).json({ error: 'request_id und token required' });
  if (!uuidRe.test(String(request_id)) || !tokRe.test(String(token))) {
    return res.status(403).json({ error: 'Ungültiger Link' });
  }
  if (booking_ids !== undefined && booking_ids !== null) {
    if (!Array.isArray(booking_ids) || booking_ids.length < 1 || booking_ids.length > 99
        || booking_ids.some((id) => typeof id !== 'string' || !uuidRe.test(id))) {
      return res.status(400).json({ error: 'Bitte mindestens einen gültigen Termin auswählen.' });
    }
  }
  try {
    const { data: bookReq, error: reqErr } = await supabase.from('booking_requests')
      .select('id, owner_id, patient_id, status, booking_id, booking_ids').eq('id', request_id).maybeSingle();
    if (reqErr) throw reqErr;
    // S-75#2: Token IMMER vor Status prüfen (kein Status-Orakel).
    if (!bookReq || !tokenMatches(requestToken(process.env.SUPABASE_SERVICE_ROLE_KEY, request_id, bookReq.patient_id), token)) {
      return res.status(403).json({ error: 'Ungültiger Link' });
    }
    if (bookReq.status === 'cancelled') {
      return res.status(409).json({ error: 'Anfrage bereits storniert', code: 'BEREITS_STORNIERT' });
    }
    if (bookReq.status === 'declined') {
      return res.status(409).json({ error: 'Diese Terminanfrage wurde bereits abgelehnt.', code: 'ANFRAGE_ABGELEHNT' });
    }

    const ergebnis = await cancelRequestBookings(supabase, bookReq, {
      bookingIds: booking_ids ?? null,
    });
    res.json({ ok: true, ...ergebnis });
    // A5: Patientenfreier Praxis-Hinweis strikt nach erfolgreichem Commit & HTTP-Antwort.
    setImmediate(() => {
      (async () => {
        const { data: ownerP } = await supabase.from('profiles')
          .select('business_name, email').eq('id', bookReq.owner_id).maybeSingle();
        await sendePraxisHinweis({
          supabase,
          ownerId: bookReq.owner_id,
          ownerProfile: ownerP,
          ereignis: 'termin_abgesagt',
          requestId: bookReq.id,
          anzahl: ergebnis.cancelled_count ?? 0,
          schluesselZusatz: stornoSchluesselZusatz(ergebnis.cancelled_booking_ids),
        });
      })().catch((err) => console.error('[booking-request/cancel] system-mail', err?.code || 'VERSAND_FEHLER'));
    });
    return;
  } catch (e) {
    if (e?.status === 503 || e?.code === 'RPC_FEHLT') {
      return res.status(503).json({ error: e.message || 'Stornierung derzeit nicht verfügbar.', code: 'RPC_FEHLT' });
    }
    if (e?.status === 409 || e?.code === 'ANFRAGE_GEAENDERT') {
      return res.status(409).json({ error: e.message || 'Ihre Anfrage wurde gerade bearbeitet. Bitte versuchen Sie es noch einmal.', code: e.code || 'ANFRAGE_GEAENDERT' });
    }
    if (e?.status === 400) {
      return res.status(400).json({ error: e.message || 'Ungültige Terminauswahl.', code: e.code || 'UNGUELTIGE_TERMINAUSWAHL' });
    }
    if (e?.status === 404) {
      return res.status(404).json({ error: 'Anfrage nicht gefunden' });
    }
    console.error('[booking-request/cancel]', e?.code || 'FEHLER');
    return res.status(500).json({ error: 'Stornierung fehlgeschlagen' });
  }
});

// POST /api/booking-request/offer — auth required (owner)
// Passt der Wunschtermin nicht, bietet die Praxis 2–3 freie Zeiten an. Die Anfrage
// bleibt bewusst offen: entschieden ist erst, wenn der Patient geantwortet hat.
app.post('/api/booking-request/offer', requireAuthAI, bookingRequestApprovalLimiter, async (req, res) => {
  const userId = req.auth.userId;
  const { request_id, owner_id, alternatives, reason } = req.body || {};
  if (!request_id || !owner_id) return res.status(400).json({ error: 'request_id und owner_id required' });
  if (!Array.isArray(alternatives) || alternatives.length < 1 || alternatives.length > 3) {
    return res.status(400).json({ error: 'Bitte ein bis drei Alternativtermine angeben' });
  }
  for (const a of alternatives) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(a?.date || '')) || !/^\d{2}:\d{2}$/.test(String(a?.time || '')) || !a?.employee_id) {
      return res.status(400).json({ error: 'Alternativtermin unvollständig (Datum, Uhrzeit, Therapeut)' });
    }
  }
  try {
    const { data: profile } = await supabase.from('profiles').select('id').eq('id', userId).maybeSingle();
    if (profile?.id !== owner_id) return res.status(403).json({ error: 'Zugriff verweigert' });

    const { data: bookReq } = await supabase.from('booking_requests')
      .select('*, patients(vorname, email)')
      .eq('id', request_id).eq('owner_id', owner_id).maybeSingle();
    if (!bookReq) return res.status(404).json({ error: 'Anfrage nicht gefunden' });
    if (bookReq.status !== 'pending') return res.status(409).json({ error: 'Anfrage wurde bereits bearbeitet' });
    if (!bookReq.patients?.email) {
      return res.status(400).json({ error: 'Ohne E-Mail-Adresse des Patienten kann kein Gegenangebot verschickt werden' });
    }

    for (const a of alternatives) {
      if (!await gehoertZurPraxis(a.employee_id, owner_id)) {
        return res.status(400).json({ error: 'Ein angebotener Termin gehört zu einem fremden Therapeuten' });
      }
    }

    const gespeichert = alternatives.map(a => ({
      date: a.date, time: a.time.substring(0, 5), employee_id: a.employee_id,
    }));
    const angebotenAt = new Date().toISOString();
    // updated_at gehört dazu: daran erkennt approve_booking_request_atomic ein
    // Angebot, das während einer Annahme ersetzt wird.
    const { data: angeboten, error: updErr } = await supabase.from('booking_requests').update({
      alternativ_termine: gespeichert,
      alternativ_angeboten_at: angebotenAt,
      updated_at: angebotenAt,
    }).eq('id', request_id).eq('owner_id', owner_id).eq('status', 'pending')
      .select('id').maybeSingle();
    if (updErr) throw updErr;
    if (!angeboten) return res.status(409).json({ error: 'Anfrage wurde bereits bearbeitet' });

    try {
      const kanal = await mailKanal({ supabase, ownerId: owner_id, zweck: 'booking' });
      const { data: ownerP } = await supabase.from('profiles')
        .select('business_name, email').eq('id', owner_id).maybeSingle();
      const entwurf = entwurfGegenangebot({
        to: bookReq.patients.email, vorname: bookReq.patients.vorname, praxis: ownerP?.business_name,
        grund: reason, termine: gespeichert,
      });
      const erzwingeEntwurf = mailEntwurfStattVersand(kanal);
      let optionen = null;
      if (!erzwingeEntwurf && kanal?.weg === 'smtp') {
        const aktionen = gespeichert.map((a, i) => {
          const token = angebotToken(process.env.SUPABASE_SERVICE_ROLE_KEY, {
            requestId: request_id, patientId: bookReq.patient_id, index: i, angebotenAt, termin: a,
          });
          const link = `${appBaseUrl()}/booking-request.html?accept=${encodeURIComponent(request_id)}&slot=${i}&token=${token}`;
          const datum = new Date(`${a.date}T12:00:00`).toLocaleDateString('de-DE', {
            weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric',
          });
          return { label: `${datum} um ${a.time} Uhr annehmen`, href: link, stil: 'primary' };
        });
        const { html, text } = renderePraxuraMail({
          praxis: ownerP?.business_name || 'Praxura',
          titel: 'Terminvorschlag für Sie',
          anrede: `Hallo ${bookReq.patients.vorname || ''},`.replace(' ,', ','),
          absaetze: [
            `Wir schlagen Ihnen gerne einen der folgenden freien Termine vor.${reason ? ` (${reason})` : ''}`,
            'Ein Klick genügt, um den passenden Termin direkt zu bestätigen:',
          ],
          aktionen,
          hinweis: 'Die Uhrzeit ist ein Richtwert – bitte planen Sie 5–10 Minuten Puffer ein. Es gilt, was zuerst angenommen wird; passt nichts davon, rufen Sie uns gerne an.',
        });
        optionen = baueMailOptionen({
          from: kanal.from(ownerP?.business_name),
          replyTo: ownerP?.email || undefined,
          to: bookReq.patients.email,
          subject: `Terminvorschlag – ${ownerP?.business_name || 'Praxura'}`,
          html,
          text,
          autoSubmitted: true,
        });
      }
      const mailErgebnis = await sendeMailEhrlich({
        supabase, ownerId: owner_id, empfaenger: bookReq.patients.email, kanal,
        erzwingeEntwurf, optionen, entwurf, logTag: '[booking-request/offer] email',
      });

      return res.json({ ok: true, angeboten: gespeichert.length, ...mailErgebnis });
    } catch (mailErr) {
      console.error('[booking-request/offer] email-prep', mailErr?.code || 'VERSAND_FEHLER');
      return res.json({
        ok: true,
        angeboten: gespeichert.length,
        mail_status: 'nicht_gesendet',
        mail_fehler_code: typeof mailErr?.code === 'string' ? mailErr.code : 'VERSAND_FEHLER',
        mail_hinweis: 'Die E-Mail konnte nicht vorbereitet werden — Ihre Terminvorschläge wurden gespeichert.',
        mailEntwurf: entwurfGegenangebot({
          to: bookReq.patients.email, vorname: bookReq.patients.vorname, praxis: '',
          grund: reason, termine: gespeichert,
        }),
      });
    }
  } catch (e) {
    console.error('[booking-request/offer]', e.message);
    return res.status(500).json({ error: 'Gegenangebot fehlgeschlagen' });
  }
});

// POST /api/booking-request/message — auth required (owner)
// Freitext-Nachricht der Praxis an den Patienten. Bewusst NUR E-Mail: kein Chat in
// der App, also auch kein Postfach, das jemand betreuen müsste. Der Patient
// antwortet direkt per Reply an die Praxis.
app.post('/api/booking-request/message', requireAuthAI, bookingRequestApprovalLimiter, async (req, res) => {
  const userId = req.auth.userId;
  const { request_id, owner_id, text } = req.body || {};
  if (!request_id || !owner_id) return res.status(400).json({ error: 'request_id und owner_id required' });
  const nachricht = String(text || '').trim();
  if (!nachricht) return res.status(400).json({ error: 'Bitte eine Nachricht eingeben' });
  if (nachricht.length > 2000) return res.status(400).json({ error: 'Die Nachricht ist zu lang (max. 2000 Zeichen)' });
  try {
    const { data: profile } = await supabase.from('profiles').select('id').eq('id', userId).maybeSingle();
    if (profile?.id !== owner_id) return res.status(403).json({ error: 'Zugriff verweigert' });

    const { data: bookReq } = await supabase.from('booking_requests')
      .select('id, patients(vorname, email)')
      .eq('id', request_id).eq('owner_id', owner_id).maybeSingle();
    if (!bookReq) return res.status(404).json({ error: 'Anfrage nicht gefunden' });
    if (!bookReq.patients?.email) return res.status(400).json({ error: 'Für diesen Patienten ist keine E-Mail-Adresse hinterlegt' });
    const kanal = await mailKanal({ supabase, ownerId: owner_id, zweck: 'booking' });
    const { data: ownerP } = await supabase.from('profiles')
      .select('business_name, email').eq('id', owner_id).maybeSingle();
    const entwurf = entwurfNachricht({
      to: bookReq.patients.email, vorname: bookReq.patients.vorname, praxis: ownerP?.business_name, nachricht,
    });
    const kanalHinweis = kanal?.fehler ? fehlerHinweis(kanal.fehler, kanal.preset).meldung : null;
    if (mailEntwurfStattVersand(kanal)) {
      return res.json({ ok: true, mail_status: 'nicht_eingerichtet', mail_fehler_code: kanal?.fehler || null, mail_hinweis: kanalHinweis, mailEntwurf: entwurf });
    }
    if (kanal.weg !== 'smtp') {
      return res.status(503).json({
        error: kanalHinweis || 'E-Mail-Versand ist nicht eingerichtet',
        code: 'VERSAND_NICHT_EINGERICHTET',
        mail_status: 'nicht_eingerichtet',
        mail_fehler_code: kanal?.fehler || null,
        mail_hinweis: kanalHinweis,
        mailEntwurf: entwurf,
      });
    }

    const { html, text } = renderePraxuraMail({
      praxis: ownerP?.business_name || 'Ihrer Praxis',
      titel: 'Nachricht zu Ihrer Terminanfrage',
      anrede: `Hallo ${bookReq.patients.vorname || ''},`.replace(' ,', ','),
      absaetze: [nachricht],
      hinweis: 'Sie können auf diese E-Mail direkt antworten.',
    });
    const optionen = baueMailOptionen({
      from: kanal.from(ownerP?.business_name),
      replyTo: ownerP?.email || undefined,
      to: bookReq.patients.email,
      subject: `Nachricht von ${ownerP?.business_name || 'Ihrer Praxis'}`,
      html,
      text,
      autoSubmitted: false,
    });
    const mailErgebnis = await sendeMailEhrlich({
      supabase, ownerId: owner_id, empfaenger: bookReq.patients.email, kanal,
      optionen, entwurf, logTag: '[booking-request/message]',
    });
    if (mailErgebnis.mail_status === 'angenommen') {
      return res.json({ ok: true, ...mailErgebnis });
    }
    return res.status(502).json({
      error: mailErgebnis.mail_hinweis || 'Nachricht konnte nicht gesendet werden',
      code: mailErgebnis.mail_status === 'unklar' ? 'VERSAND_UNKLAR' : 'VERSAND_FEHLER',
      ...mailErgebnis,
    });
  } catch (e) {
    console.error('[booking-request/message]', e.code || 'VERSAND_FEHLER');
    return res.status(500).json({ error: 'Nachricht konnte nicht gesendet werden' });
  }
});

// POST /api/booking-request/accept-offer — public (Patientenlink mit HMAC-Token)
app.post('/api/booking-request/accept-offer', bookingRequestLimiter, async (req, res) => {
  const { request_id, slot, token } = req.body || {};
  const index = Number(slot);
  if (!request_id || !token || !Number.isInteger(index) || index < 0) {
    return res.status(400).json({ error: 'request_id, slot und token required' });
  }
  try {
    const { data: bookReq } = await supabase.from('booking_requests')
      .select('*, patients(vorname, nachname, email, geburtsdatum, telefon)')
      .eq('id', request_id).maybeSingle();
    if (!bookReq) return res.status(404).json({ error: 'Anfrage nicht gefunden' });

    // Reihenfolge: Link → Status → Frist. Erst danach werden Patientendaten gesucht und
    // der Termin gespeichert.
    const alternativen = Array.isArray(bookReq.alternativ_termine) ? bookReq.alternativ_termine : [];
    const gewaehlt = alternativen[index];
    const erwartet = angebotToken(process.env.SUPABASE_SERVICE_ROLE_KEY, {
      requestId: request_id, patientId: bookReq.patient_id, index,
      angebotenAt: bookReq.alternativ_angeboten_at, termin: gewaehlt,
    });
    const linkUngueltig = 'Dieser Link ist nicht mehr gültig. Bitte melden Sie sich bei der Praxis.';
    if (!tokenMatches(erwartet, token)) return res.status(403).json({ error: linkUngueltig });
    if (bookReq.status !== 'pending') return res.status(409).json({ error: 'Diese Anfrage wurde bereits bearbeitet.' });
    // Gekündigte Praxis (Nur-Lesen): angebotene Termine werden nicht mehr gebucht.
    const { data: angebotPraxis, error: angebotPraxisErr } = await supabase.from('profiles').select('plan_status').eq('id', bookReq.owner_id).maybeSingle();
    if (angebotPraxisErr) return res.status(500).json({ error: 'Interner Serverfehler' });
    if (praxisNurLesen(angebotPraxis?.plan_status)) return res.status(400).json({ error: 'Diese Praxis nimmt derzeit keine Online-Termine an.' });
    if (!angebotOffen(bookReq)) return res.status(403).json({ error: linkUngueltig });

    if (!await gehoertZurPraxis(gewaehlt.employee_id, bookReq.owner_id)) {
      return res.status(409).json({ error: 'Dieser Vorschlag ist nicht mehr gültig.' });
    }

    const patName = bookReq.patients ? `${bookReq.patients.vorname} ${bookReq.patients.nachname}` : 'Patient';
    // Der Vorschlag kann inzwischen selbst belegt sein — dieselbe Pruefung wie beim
    // Bestaetigen, damit auch dieser Weg keine Doppelbuchung erzeugen kann.
    const angebotLeadId = await vorhandeneAkte(supabase, { ownerId: bookReq.owner_id, patient: bookReq.patients });
    const result = await createBookingsFromRequest(
      { ...bookReq, preferred_date: gewaehlt.date, preferred_time: gewaehlt.time },
      bookReq.owner_id, gewaehlt.employee_id, patName, {
        leadId: angebotLeadId,
        // actorId: Der Patient hat kein Konto. Die Vollmacht kommt aus dem Angebot des
        // Inhabers (Link-Token), deshalb seine ID aus der Anfragezeile — sie sagt NICHT,
        // wer geklickt hat (db-ustasi 01.12.2026; 0085 prüft sie nur, speichert sie nicht).
        commit: anfrageCommit(supabase, {
          requestId: request_id, ownerId: bookReq.owner_id, actorId: bookReq.owner_id,
          employeeId: gewaehlt.employee_id, erwartetesUpdatedAt: bookReq.updated_at,
          aenderungen: { preferred_date: gewaehlt.date, preferred_time: gewaehlt.time },
        }),
      },
    );
    if (result.conflict) {
      // result.reason (Raum, Sondertag) ist nur für die Praxis bestimmt.
      return res.status(409).json({ error: ['veraltet', 'beschaeftigt'].includes(result.art)
        ? 'Ihre Anfrage wurde gerade bearbeitet. Bitte versuchen Sie es noch einmal oder melden Sie sich bei der Praxis.'
        : 'Dieser Termin ist inzwischen leider nicht mehr verfügbar. Bitte melden Sie sich bei der Praxis.' });
    }
    // A3: erst nach atomarer Annahme, auch für die erst jetzt angelegte Akte
    await leadAlsGebuchtMarkieren(supabase, angebotLeadId || await akteNachAnnahme(supabase, {
      ownerId: bookReq.owner_id, bookingIds: result.booking_ids, patient: bookReq.patients,
      paymentType: bookReq.payment_type, krankenkasse: bookReq.krankenkasse,
    }));

    res.json({ ok: true, date: gewaehlt.date, time: gewaehlt.time });
    // A5: Patienten-Bestätigung + patientenfreier Praxis-Hinweis strikt nach Commit & HTTP-Antwort.
    setImmediate(() => {
      (async () => {
        const { data: ownerP } = await supabase.from('profiles')
          .select('business_name, email').eq('id', bookReq.owner_id).maybeSingle();
        await sendePatientTerminBestaetigung({
          supabase,
          ownerId: bookReq.owner_id,
          ownerProfile: ownerP,
          patientEmail: bookReq.patients?.email || null,
          patientId: bookReq.patient_id,
          requestId: bookReq.id,
          datum: gewaehlt.date,
          uhrzeit: gewaehlt.time,
          quelle: 'angebot',
        }).catch((err) => console.error('[booking-request/accept-offer] patient-mail', err?.code || 'VERSAND_FEHLER'));
        await sendePraxisHinweis({
          supabase,
          ownerId: bookReq.owner_id,
          ownerProfile: ownerP,
          ereignis: 'angebot_angenommen',
          requestId: bookReq.id,
          terminDatum: gewaehlt.date,
          terminUhrzeit: gewaehlt.time,
        }).catch((err) => console.error('[booking-request/accept-offer] praxis-mail', err?.code || 'VERSAND_FEHLER'));
      })().catch((err) => console.error('[booking-request/accept-offer] system-mail', err?.code || 'VERSAND_FEHLER'));
    });
    return;
  } catch (e) {
    console.error('[booking-request/accept-offer]', e.message);
    if (e.message === 'Person nicht verfügbar') {
      return res.status(409).json({ error: 'Dieser Termin ist inzwischen leider nicht mehr verfügbar. Bitte melden Sie sich bei der Praxis.' });
    }
    return res.status(e.status === 503 ? 503 : 500).json({ error: e.status === 503
      ? 'Die Annahme ist gerade nicht möglich. Bitte melden Sie sich bei der Praxis.' : 'Annahme fehlgeschlagen' });
  }
});

const PORT = process.env.PORT || 3000;
// ============================================================================
// SCHEMA-MIGRATIONEN — laufen VOR app.listen()
// ============================================================================
//
// Entwurf: onprem/SCHEMA-VERTEILUNG.md §4. Kurz:
// Das Schema muss denselben Weg nehmen wie der Code (Image -> Watchtower -> Box),
// weil wir auf Kundenboxen keinen Zugriff haben (K10).
//
// ⚠️ Verhalten heute im SaaS: `DATABASE_URL` ist dort (noch) NICHT gesetzt, also
// meldet der Runner "übersprungen" und der Start läuft exakt wie bisher weiter.
// Diese Datei kann deshalb gefahrlos live gehen, bevor die Variable existiert.
//
// Scheitert eine Migration, wird NICHT beendet (Register O-28: exit(1) + Watchtower
// = Neustart alle 60 s, der Kunde sieht nie etwas). Stattdessen: Wartungsmodus —
// der Prozess bleibt oben, beantwortet /health und die Fehlerseite, und liefert
// sonst 503. So bleibt die Box diagnostizierbar.
{
  // MitGeduld (O-194): nach einem Host-Neustart kann Postgres ein paar Sekunden
  // später kommen als wir — ohne Wiederholung bliebe die Box dauerhaft in Wartung.
  const ergebnis = await runMigrationsMitGeduld({
    databaseUrl: process.env.DATABASE_URL,
    verzeichnis: pfadJoin(dirname(fileURLToPath(import.meta.url)), 'db', 'migrations'),
    appVersion: process.env.IMAGE_VERSION || null
  });

  if (ergebnis.status === 'fehler') {
    wartungsmodus = ergebnis.fehler;
    console.error('[migrate] FEHLGESCHLAGEN:', JSON.stringify(ergebnis.fehler, null, 2));
    Sentry.captureMessage(`Migration fehlgeschlagen: ${ergebnis.fehler.art}`, 'fatal');
  } else if (ergebnis.angewandt.length > 0) {
    console.log(`[migrate] ${ergebnis.angewandt.length} Migration(en) angewandt.`);
  }

  // §5.4/1 — Schema-Zaehler-Selbstcheck (Faz 2.2 dilim 2b). Nur bei status 'ok'
  // vorhanden (siehe migrate.js). Wird vom setup-Router ueber selbstpruefung.js
  // gelesen, nicht direkt importiert (Zirkelimport-Vermeidung).
  if (ergebnis.zaehler) {
    schemaZaehlerSetzen(ergebnis.zaehler);
    if (ergebnis.zaehler.status !== 'ok') {
      console.warn(`[migrate] Zaehler-Selbstcheck: ${ergebnis.zaehler.status}`, JSON.stringify(ergebnis.zaehler.abweichungen));
    }
  }
}

const server = app.listen(PORT, () => {
  console.log(`Calendar API running on port ${PORT}`);
  if (wartungsmodus) console.error('[start] WARTUNGSMODUS — nur /health beantwortet.');
  // O-230/O-232: stille Fehlkonfigurationen sichtbar machen (lib/start-pruefungen.js).
  try {
    for (const w of startWarnungen({ kimlikVorhanden: !!ladeKimlik(), aiConfig: createAiConfig() })) console.warn(w);
  } catch (e) { console.warn('[start] Startpruefung fehlgeschlagen', e?.code || ''); }
});

// Asılı soketlerin birikmesini önle (yavaş/zombi client'lar event-loop'u tüketmesin).
// Sıralama mantığı: requestTimeout (tüm istek) en büyük; headersTimeout > keepAliveTimeout
// olmalı, aksi halde keep-alive bağlantısı header ortasında kapanma race'i yaşanır.
server.requestTimeout = 120000;  // 15mb rezept upload yavaş mobil hatta uzun sürebilir
server.headersTimeout = 66000;
server.keepAliveTimeout = 65000;

// Yakalanmamış hata ağları — process'i sessizce öldürmesinler.
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
  try { Sentry.captureException(reason); } catch {}
  // Bilinçli olarak process'i ÖLDÜRMÜYORUZ — tek bir kayıp promise tüm API'yi düşürmemeli.
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
  try { Sentry.captureException(err); } catch {}
  // uncaughtException sonrası state bozuk olabilir; Sentry'ye yolla ama hemen çıkma —
  // PM2/docker restart politikası varsa yine de en güvenlisi temiz çıkış: 1sn sonra exit.
  setTimeout(() => process.exit(1), 1000).unref();
});
