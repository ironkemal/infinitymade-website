/**
 * rechnung-zahlung.routes.js — Zahlungseingänge auf Privatrechnungen.
 *
 * Routen
 * ──────
 *   GET  /api/billing/rechnungen/:id/zahlungen   Ledger + offener Betrag
 *   POST /api/billing/rechnungen/:id/zahlung     Zahlung (ggf. + Ausbuchung) buchen
 *
 * Warum eine eigene Datei
 * ───────────────────────
 * `abrechnung.routes.js` ist der §302-Weg (GKV, DTA, Kassenbuch-Rohzugriff),
 * `zuzahlung.routes.js` der Rezept-Weg. Hier geht es um die Privatrechnung —
 * anderer Geschäftsvorfall, andere Tabelle, andere Fehlerfälle.
 *
 * Drei Regeln, die diese Datei einhält
 * ────────────────────────────────────
 * 1. **Gebucht wird in der Datenbank, nicht hier.** Die Route macht Auth,
 *    Mandantenauflösung, Eingabeprüfung und löst den Konto-Snapshot auf; das
 *    eigentliche Schreiben erledigt die Funktion `rechnung_zahlung_buchen()`
 *    in EINER Transaktion. Grund: eine Zahlung schreibt bis zu vier Zeilen,
 *    davon zwei in append-only Tabellen — die liessen sich bei einem
 *    Teilfehler nicht durch Löschen zurücknehmen, sondern nur durch eine
 *    Gegenbuchung. Eine Netzwerkpanne stünde dann als Geschäftsvorfall im
 *    Journal. PostgREST kennt keine Mehrfach-Statement-Transaktion, deshalb
 *    die Funktion.
 * 2. **Das Gegenkonto wird als Snapshot kopiert, nicht verlinkt.** Der
 *    Kontenrahmen steht in `profiles.buchungskonten` und ist editierbar;
 *    benennt der Owner „1200 Bank" um, muss eine Buchung von heute in zwei
 *    Jahren weiter das zeigen, was damals gebucht wurde (§ 146 Abs. 4 AO).
 * 3. **Fehler kommen als Ausnahme aus der Datenbank**, nicht als Rückgabewert.
 *    Die Zuordnung SQLSTATE → HTTP steht unten in einer Tabelle; hier gibt es
 *    keinen Kompensationscode, weil es nichts zu kompensieren gibt.
 */

import express from 'express';
import { createClient } from '@supabase/supabase-js';
import { KONTO_ZUGANG_FELDER, leseBearerToken, pruefeKontoZugang } from '../../lib/konto-zugang.js';
import { hatAbrechnungsRecht } from '../../lib/modulrecht.js';
import { RECHNUNGSARTEN } from '../../lib/beleg-art.js';
import { geldsperreZurVerordnung } from '../../lib/rezept-felder.js';

const router = express.Router();

/** @type {import('@supabase/supabase-js').SupabaseClient<any>} */
const supabase = createClient(
  /** @type {string} */ (process.env.SUPABASE_URL),
  /** @type {string} */ (process.env.SUPABASE_SERVICE_ROLE_KEY),
  { auth: { persistSession: false } }
);

/** Standardrahmen — muss zu `module/buchungskonten.js` passen. */
const STANDARD_KONTEN = [
  { code: '1000', label: 'Kasse',                       kategorie: 'bar' },
  { code: '1100', label: 'Postbank',                    kategorie: 'ueberweisung' },
  { code: '1200', label: 'Bank',                        kategorie: 'ueberweisung' },
  { code: '1210', label: 'Bank 2',                       kategorie: 'ueberweisung' },
  { code: '1220', label: 'Kartenzahlungen (EC/Kredit)', kategorie: 'karte' },
  { code: '1250', label: 'PayPal',                      kategorie: 'paypal' },
  { code: '8700', label: 'Erlösschmälerung',            kategorie: 'sonstiges' },
  { code: '4900', label: 'Teilabsetzung',               kategorie: 'sonstiges' },
];

const AUSBUCHUNGSKONTO_STANDARD = '8700';

/**
 * Kategorie -> `belegliste.zahlart`. Muss zu
 * `module/buchungskonten.js::ZAHLART_JE_KATEGORIE` passen (Ops #271,
 * 08.09.2026). Nur `karte` weicht vom eigenen Namen ab — der historische Wert
 * dafür heißt `ec` (`api-backend/billing/belegliste/helper.js:9`).
 */
/** @type {Record<string, string>} */
const ZAHLART_JE_KATEGORIE = {
  bar: 'bar',
  karte: 'ec',
  ueberweisung: 'ueberweisung',
  paypal: 'paypal',
  sonstiges: 'sonstiges',
};

/**
 * SQLSTATE → HTTP. Die Funktion wirft mit Absicht sprechende Codes, damit hier
 * kein Text geparst werden muss.
 * @type {Record<string, number>}
 */
const STATUS_FUER = {
  '42501': 403,           // fremder Mandant
  '23505': 409,           // unique_violation — bereits storniert
  '23514': 409,           // check_violation — Überzahlung, storniert, alles gebucht
  'P0002': 404,           // no_data_found — Rechnung oder Zahlung weg
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * @param {unknown} wert
 * @returns {string | null}
 */
function normalisiereGrund(wert) {
  if (typeof wert !== 'string') return null;
  const g = wert.trim().slice(0, 300);
  return g || null;
}

/**
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
async function resolveAuth(req, res) {
  const token = leseBearerToken(req);
  if (!token) { res.status(401).json({ error: 'Missing bearer token' }); return null; }

  const { data: u, error: uErr } = await supabase.auth.getUser(token);
  if (uErr || !u?.user) { res.status(401).json({ error: 'Invalid token' }); return null; }

  const { data: profile, error: pErr } = await supabase
    .from('profiles')
    .select(KONTO_ZUGANG_FELDER)
    .eq('id', u.user.id)
    .maybeSingle();
  if (pErr || !profile) { res.status(403).json({ error: 'Profile not found' }); return null; }

  const zugang = pruefeKontoZugang(profile, u.user.id);
  if (!zugang.ok) { res.status(zugang.status).json({ error: zugang.error }); return null; }

  return { user: u.user, profile, tenantId: zugang.tenantId, token };
}

/**
 * Beide Zahlungswege prüfen dieselbe Rechnung und deren verbindlichen Standort.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {{ user: any, profile: any, tenantId: string, token: string }} auth
 */
async function rechnungFuer(req, res, auth) {
  if (!['owner', 'employee'].includes(auth.profile.role)
      || (auth.profile.role === 'employee'
        && (!auth.profile.owner_id || auth.profile.is_active !== true))) {
    res.status(403).json({ error: 'Forbidden' });
    return null;
  }

  const { data: inv, error } = await supabase
    .from('invoices')
    .select('id, owner_id, business_id, total_patient, status, payment_status, invoice_number, patient_name, empfaenger_snapshot, prescription_id, verordnung_id, invoice_type, storno_von')
    .eq('id', req.params.id)
    .eq('owner_id', auth.tenantId)
    .maybeSingle();
  if (error) { res.status(500).json({ error: error.message }); return null; }
  if (!inv || inv.owner_id !== auth.tenantId) {
    res.status(404).json({ error: 'Rechnung nicht gefunden' });
    return null;
  }
  if (auth.profile.role === 'owner' && inv.owner_id === auth.user.id) return inv;

  if (!inv.business_id) { res.status(403).json({ error: 'Forbidden' }); return null; }
  const { data: owner, error: ownerErr } = await supabase
    .from('profiles').select('role').eq('id', inv.owner_id).maybeSingle();
  const { data: business, error: businessErr } = await supabase
    .from('businesses').select('id, owner_id')
    .eq('id', inv.business_id).eq('owner_id', inv.owner_id).maybeSingle();
  if (ownerErr || owner?.role !== 'owner' || businessErr
      || business?.id !== inv.business_id || business?.owner_id !== inv.owner_id) {
    res.status(403).json({ error: 'Forbidden' });
    return null;
  }

  // Modulrecht 'abrechnung' für die Praxis der Rechnung: gemeinsame Prüfung in lib/modulrecht.js (get_my_permissions mit dem JWT des
  // Nutzers, Gruppen + Overrides; fail closed). Dieselbe Logik nutzen dokument-mail und der Abrechnungsstatus (guvenlik S-65).
  if (!(await hatAbrechnungsRecht({
    auth: { userId: auth.user.id, role: auth.profile.role }, ownerId: inv.owner_id, businessIds: [inv.business_id], token: auth.token,
  }))) {
    res.status(403).json({ error: 'Forbidden' });
    return null;
  }
  return inv;
}

/**
 * Zuzahlungsrechnung einer gesperrten Ergo-Verordnung? Dann wird sie weder abgeschlossen noch bezahlt gebucht.
 * Zuzahlungsbezug wie `v_ist_zz` in rechnung_zahlung_buchen(): Verordnung und keine Privat-, Selbstzahler- oder
 * BG-Rechnung. Storno und Erstattung fragen hier nicht: Geld zurückgeben bleibt möglich.
 * @param {any} inv
 */
async function geldsperreDerRechnung(inv) {
  const prescriptionId = inv.prescription_id || inv.verordnung_id;
  if (!prescriptionId || RECHNUNGSARTEN.includes(inv.invoice_type)) return null;
  return geldsperreZurVerordnung(supabase, { prescriptionId, tenantId: inv.owner_id });
}

/**
 * Der Kontenrahmen des Mandanten. Beim Angestellten hängt er am Inhaber, nicht
 * am eigenen Profil. Laden erst nach erfolgreicher Rechnungs- und Rechteprüfung.
 * @param {{ tenantId: string }} auth
 */
async function kontenFuer(auth) {
  const { data } = await supabase
    .from('profiles').select('buchungskonten').eq('id', auth.tenantId).maybeSingle();
  const roh = data?.buchungskonten;
  const eigene = Array.isArray(roh)
    ? roh
      .filter((/** @type {any} */ k) => k && typeof k === 'object')
      .map((/** @type {any} */ k) => ({
        code: String(k.code ?? '').replace(/\s+/g, ''),
        label: String(k.label ?? '').trim(),
        aktiv: k.aktiv !== false,
        // Unbekannt/fehlend -> 'sonstiges', gleiche Regel wie
        // module/buchungskonten.js::normalisiereKonten().
        kategorie: Object.keys(ZAHLART_JE_KATEGORIE).includes(k.kategorie) ? k.kategorie : 'sonstiges',
      }))
      .filter(k => k.code && k.label)
    : [];
  return eigene.length ? eigene : STANDARD_KONTEN.map(k => ({ ...k, aktiv: true }));
}

/**
 * Löst einen Kontocode in den zu speichernden Snapshot auf.
 * @param {Array<{ code: string, label: string, kategorie: string, aktiv?: boolean }>} konten
 * @param {unknown} code
 */
function snapshotFuer(konten, code) {
  const gesucht = String(code ?? '').replace(/\s+/g, '');
  if (!gesucht) return null;
  // Deaktivierte Konten werden mitgefunden: sie dürfen nicht mehr angeboten,
  // aber eine laufende Korrektur darf nicht daran scheitern.
  const treffer = konten.find(k => k.code === gesucht);
  return treffer ? { code: treffer.code, label: treffer.label, kategorie: treffer.kategorie } : null;
}

/**
 * GET /api/billing/rechnungen/:id/zahlungen
 * Was wurde auf diese Rechnung schon gebucht und was ist offen?
 */
router.get('/rechnungen/:id/zahlungen', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;

    const inv = await rechnungFuer(req, res, auth);
    if (!inv) return;

    const { data: zeilen, error: zErr } = await supabase
      .from('rechnung_zahlungen')
      .select('id, art, betrag_eur, zahlungsdatum, gegenkonto_code, gegenkonto_label, bemerkung, storniert_zeile_id, created_at')
      .eq('invoice_id', inv.id)
      .order('created_at', { ascending: true });
    if (zErr) return res.status(500).json({ error: 'rechnung_zahlungen: ' + zErr.message });

    const gebucht = (zeilen || []).reduce((/** @type {number} */ s, /** @type {any} */ z) => s + Number(z.betrag_eur || 0), 0);
    const gesamt = Number(inv.total_patient) || 0;

    return res.json({
      rechnung: {
        id: inv.id,
        invoice_number: inv.invoice_number,
        patient_name: inv.patient_name,
        total_patient: gesamt,
        status: inv.status,
        payment_status: inv.payment_status,
        // Zuzahlungsbezug (0188): nur eine Rechnung mit Verordnung, die keine Privat-, Selbstzahler- oder
        // BG-Rechnung ist, reduziert ihren Rest über die Zuzahlungskorrektur statt per Ausbuchung.
        hat_rezeptbezug: !!(inv.prescription_id || inv.verordnung_id) && !RECHNUNGSARTEN.includes(inv.invoice_type),
      },
      zahlungen: zeilen || [],
      bereits_gebucht: Math.round(gebucht * 100) / 100,
      offen: Math.round((gesamt - gebucht) * 100) / 100,
      // kategorie geht mit: das Frontend trennt daran Zahlungskonten
      // (bar/karte/ueberweisung/paypal) von reinen Ausbuchungskonten
      // (sonstiges) im Gegenkonto-Dropdown (Ops #271, 08.09.2026).
      konten: (await kontenFuer(auth)).filter(k => k.aktiv),
    });
  } catch (e) {
    console.error('[rechnungen/zahlungen]', e);
    return res.status(500).json({ error: (e instanceof Error ? e.message : '') || 'Server error' });
  }
});

/**
 * POST /api/billing/rechnungen/:id/zahlung
 *
 * Body: eingegangener_betrag, zahlungsdatum, gegenkonto_code,
 *       restbetrag_modus ('offen_lassen' | 'ausbuchen'),
 *       ausbuchungskonto_code (optional), bemerkung (optional)
 */
router.post('/rechnungen/:id/zahlung', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const inv = await rechnungFuer(req, res, auth);
    if (!inv) return;

    const {
      eingegangener_betrag,
      zahlungsdatum,
      gegenkonto_code,
      restbetrag_modus = 'offen_lassen',
      ausbuchungskonto_code,
      bemerkung,
    } = req.body || {};

    const betrag = Number(eingegangener_betrag);
    if (!Number.isFinite(betrag) || betrag <= 0) {
      return res.status(400).json({ error: 'Der eingegangene Betrag muss über 0 € liegen.' });
    }
    if (!['offen_lassen', 'ausbuchen'].includes(restbetrag_modus)) {
      return res.status(400).json({ error: 'Unbekannte Restbetrag-Behandlung.' });
    }
    if (zahlungsdatum && !/^\d{4}-\d{2}-\d{2}$/.test(zahlungsdatum)) {
      return res.status(400).json({ error: 'Zahlungsdatum muss im Format JJJJ-MM-TT kommen.' });
    }

    // Konto-Snapshot auflösen. Ein unbekannter Code wird abgelehnt statt still
    // durchgereicht — sonst stünde im Journal eine Kontonummer, die es im
    // Rahmen der Praxis nie gab.
    const konten = await kontenFuer(auth);
    const gegenkonto = snapshotFuer(konten, gegenkonto_code);
    if (!gegenkonto) {
      return res.status(400).json({ error: 'Unbekanntes Gegenkonto.' });
    }

    let ausbuchungskonto = null;
    if (restbetrag_modus === 'ausbuchen') {
      ausbuchungskonto = snapshotFuer(konten, ausbuchungskonto_code || AUSBUCHUNGSKONTO_STANDARD);
      if (!ausbuchungskonto) {
        return res.status(400).json({ error: 'Unbekanntes Ausbuchungskonto.' });
      }
    }

    const gesperrt = await geldsperreDerRechnung(inv);
    if (gesperrt) return res.status(gesperrt.status).json({ error: gesperrt.error, code: gesperrt.code });

    // Zahlart folgt aus dem gewählten Konto, nicht umgekehrt (Ops #271,
    // 08.09.2026) — die Funktion selbst rät nichts mehr aus dem Code.
    const zahlart = ZAHLART_JE_KATEGORIE[gegenkonto.kategorie] || 'sonstiges';

    const { data, error } = await supabase.rpc('rechnung_zahlung_buchen', {
      p_invoice_id: inv.id,
      p_owner_id: inv.owner_id,
      p_created_by: auth.user.id,
      p_betrag_eur: betrag,
      p_zahlungsdatum: zahlungsdatum || null,
      p_gegenkonto_code: gegenkonto.code,
      p_gegenkonto_label: gegenkonto.label,
      p_restbetrag_modus: restbetrag_modus,
      p_ausbuchungskonto_code: ausbuchungskonto?.code || null,
      p_ausbuchungskonto_label: ausbuchungskonto?.label || null,
      p_bemerkung: bemerkung || null,
      p_zahlart: zahlart,
    });

    if (error) {
      // Die Funktion wirft sprechende SQLSTATEs; alles andere ist ein echter
      // Serverfehler und soll auch so aussehen.
      const status = STATUS_FUER[error.code || ''] || 500;
      if (status === 500) console.error('[rechnungen/zahlung] rpc:', error);
      return res.status(status).json({ error: error.message });
    }

    // 0180: Den Abschluss eines Entwurfs (Nummer, Datum, Snapshots) erledigt rechnung_zahlung_buchen atomar.
    return res.status(201).json(data);
  } catch (e) {
    console.error('[rechnungen/zahlung]', e);
    return res.status(500).json({ error: (e instanceof Error ? e.message : '') || 'Server error' });
  }
});

/**
 * POST /api/billing/rechnungen/:id/abschliessen
 * #419 B-08/B-10 (Melih 13.12.2026, 0180): Entwurf -> sent atomar über rechnung_abschliessen().
 * Nummer (E6), Ausstellungsdatum und Snapshot-Pflicht setzt der Trigger set_invoice_nummer.
 * owner_id und user_id stammen nur aus der Anmeldung/Rechnung, nie aus dem Body (guvenlik K-0180).
 */
router.post('/rechnungen/:id/abschliessen', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const inv = await rechnungFuer(req, res, auth);
    if (!inv) return;

    if (inv.invoice_type === 'zuzahlung' || inv.storno_von) {
      return res.status(409).json({ error: 'Zuzahlungs- und Storno-Belege werden nicht über „Abschließen“ festgeschrieben.' });
    }
    if ((inv.status || 'draft') !== 'draft') {
      return res.status(409).json({ error: 'Nur Entwürfe können abgeschlossen werden.' });
    }
    const gesperrt = await geldsperreDerRechnung(inv);
    if (gesperrt) return res.status(gesperrt.status).json({ error: gesperrt.error, code: gesperrt.code });

    const { data, error } = await supabase.rpc('rechnung_abschliessen', {
      p_invoice_id: inv.id,
      p_owner_id: inv.owner_id,
      p_user_id: auth.user.id,
    });

    if (error) {
      const status = STATUS_FUER[error.code || ''] || 500;
      if (status === 500) console.error('[rechnungen/abschliessen] rpc:', error);
      return res.status(status).json({ error: error.message });
    }

    return res.status(200).json(data);
  } catch (e) {
    console.error('[rechnungen/abschliessen]', e);
    return res.status(500).json({ error: (e instanceof Error ? e.message : '') || 'Server error' });
  }
});

/**
 * POST /api/billing/rechnungen/:id/zahlungen/:zahlungId/storno
 * K-3 (#419, Konsey 13.12.2026): Atomares Zahlungsstorno über rechnung_zahlung_stornieren().
 */
router.post('/rechnungen/:id/zahlungen/:zahlungId/storno', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const inv = await rechnungFuer(req, res, auth);
    if (!inv) return;

    const zahlungId = String(req.params.zahlungId || '').trim();
    if (!UUID_RE.test(zahlungId)) {
      return res.status(400).json({ error: 'Ungültige Zahlungs-ID.' });
    }

    const { data: zeile, error: zeileErr } = await supabase
      .from('rechnung_zahlungen')
      .select('id')
      .eq('id', zahlungId)
      .eq('invoice_id', inv.id)
      .eq('owner_id', inv.owner_id)
      .maybeSingle();
    if (zeileErr) {
      return res.status(500).json({ error: 'rechnung_zahlungen: ' + zeileErr.message });
    }
    if (!zeile) {
      return res.status(404).json({ error: 'Zahlungsbuchung gehört nicht zu dieser Rechnung.' });
    }

    const { data, error } = await supabase.rpc('rechnung_zahlung_stornieren', {
      p_zahlung_id: zahlungId,
      p_owner_id: inv.owner_id,
      p_created_by: auth.user.id,
      p_grund: normalisiereGrund(req.body?.grund),
    });

    if (error) {
      const status = STATUS_FUER[error.code || ''] || 500;
      if (status === 500) console.error('[rechnungen/zahlung/storno] rpc:', error);
      return res.status(status).json({ error: error.message });
    }

    return res.status(201).json(data);
  } catch (e) {
    console.error('[rechnungen/zahlung/storno]', e);
    return res.status(500).json({ error: (e instanceof Error ? e.message : '') || 'Server error' });
  }
});

/**
 * POST /api/billing/rechnungen/:id/zahlungen/:zahlungId/erstatten
 * Phase 2 (#419 Schritt 8, 0183): Erstattung als eigene Buchungsart (getrennt von Fehlbuchungs-Storno).
 * Hoechstens gezahlter Betrag, Grund Pflicht, atomar ueber rechnung_zahlung_erstatten().
 */
router.post('/rechnungen/:id/zahlungen/:zahlungId/erstatten', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const inv = await rechnungFuer(req, res, auth);
    if (!inv) return;

    const zahlungId = String(req.params.zahlungId || '').trim();
    if (!UUID_RE.test(zahlungId)) {
      return res.status(400).json({ error: 'Ungültige Zahlungs-ID.' });
    }

    const { betrag_eur, erstattungsdatum, gegenkonto_code, grund } = req.body || {};
    const betrag = Number(betrag_eur);
    if (!Number.isFinite(betrag) || betrag <= 0) {
      return res.status(400).json({ error: 'Der Erstattungsbetrag muss über 0 € liegen.' });
    }
    const grundNorm = normalisiereGrund(grund);
    if (!grundNorm) {
      return res.status(400).json({ error: 'Bitte einen Grund für die Erstattung angeben.' });
    }
    if (erstattungsdatum && !/^\d{4}-\d{2}-\d{2}$/.test(erstattungsdatum)) {
      return res.status(400).json({ error: 'Erstattungsdatum muss im Format JJJJ-MM-TT kommen.' });
    }

    const konten = await kontenFuer(auth);
    const gegenkonto = snapshotFuer(konten, gegenkonto_code);
    if (!gegenkonto) {
      return res.status(400).json({ error: 'Unbekanntes Gegenkonto.' });
    }
    const zahlart = ZAHLART_JE_KATEGORIE[gegenkonto.kategorie] || 'sonstiges';

    const { data: zeile, error: zeileErr } = await supabase
      .from('rechnung_zahlungen')
      .select('id')
      .eq('id', zahlungId)
      .eq('invoice_id', inv.id)
      .eq('owner_id', inv.owner_id)
      .maybeSingle();
    if (zeileErr) {
      return res.status(500).json({ error: 'rechnung_zahlungen: ' + zeileErr.message });
    }
    if (!zeile) {
      return res.status(404).json({ error: 'Zahlungsbuchung gehört nicht zu dieser Rechnung.' });
    }

    const { data, error } = await supabase.rpc('rechnung_zahlung_erstatten', {
      p_zahlung_id: zahlungId,
      p_owner_id: inv.owner_id,
      p_created_by: auth.user.id,
      p_betrag_eur: betrag,
      p_erstattungsdatum: erstattungsdatum || null,
      p_gegenkonto_code: gegenkonto.code,
      p_gegenkonto_label: gegenkonto.label,
      p_grund: grundNorm,
      p_zahlart: zahlart,
    });

    if (error) {
      const status = STATUS_FUER[error.code || ''] || 500;
      if (status === 500) console.error('[rechnungen/zahlung/erstatten] rpc:', error);
      return res.status(status).json({ error: error.message });
    }

    return res.status(201).json(data);
  } catch (e) {
    console.error('[rechnungen/zahlung/erstatten]', e);
    return res.status(500).json({ error: (e instanceof Error ? e.message : '') || 'Server error' });
  }
});

/**
 * POST /api/billing/rechnungen/:id/storno
 * K-1 (#419, Konsey 13.12.2026): GoBD-Rechnungsstorno mit Gegenbeleg über rechnung_stornieren().
 */
router.post('/rechnungen/:id/storno', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const inv = await rechnungFuer(req, res, auth);
    if (!inv) return;

    if (inv.invoice_type === 'zuzahlung') {
      return res.status(409).json({ error: 'Zuzahlungsbelege werden über den Zuzahlungs-Storno storniert.' });
    }
    if (inv.storno_von) {
      return res.status(409).json({ error: 'Ein Storno-Beleg kann nicht erneut storniert werden.' });
    }
    if ((inv.status || 'draft') === 'draft') {
      return res.status(409).json({ error: 'Entwürfe können nicht storniert werden — bitte bearbeiten oder verwerfen.' });
    }

    const { data, error } = await supabase.rpc('rechnung_stornieren', {
      p_invoice_id: inv.id,
      p_owner_id: inv.owner_id,
      p_created_by: auth.user.id,
      p_grund: normalisiereGrund(req.body?.grund),
    });

    if (error) {
      const status = STATUS_FUER[error.code || ''] || 500;
      if (status === 500) console.error('[rechnungen/storno] rpc:', error);
      return res.status(status).json({ error: error.message });
    }

    return res.status(201).json(data);
  } catch (e) {
    console.error('[rechnungen/storno]', e);
    return res.status(500).json({ error: (e instanceof Error ? e.message : '') || 'Server error' });
  }
});

export default router;
