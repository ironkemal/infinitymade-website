// Ausfallgebühr (no-show / late-cancel fee) HTTP routes.
//
// POST  /api/billing/ausfall/create      — create Ausfallrechnung for a booking, returns print HTML
// GET   /api/billing/ausfall/list        — all Ausfallrechnungen of the tenant
// GET   /api/billing/ausfall/:id/print   — re-render an existing invoice
// PATCH /api/billing/ausfall/:id/status  — offen → bezahlt | storniert | abgeschrieben
//
// Ausfallhonorar is a private Schadensersatz invoice to the patient (never the
// Krankenkasse), umsatzsteuerfrei. Per-business config lives on businesses.ausfall_*.

import express from 'express';
import { createClient } from '@supabase/supabase-js';
import { kontoZugangSelect, leseBearerToken, pruefeKontoZugang } from '../../lib/konto-zugang.js';
import { renderAusfallrechnung } from '../pdf/ausfallrechnung.template.js';
import { pruefeAusfallFrist, uebersteuerungsNotiz } from '../ausfall/frist.js';
import { standortFuerName, standortFuerZuordnung } from '../ausfall/standort.js';
import { ZAHLARTEN } from '../belegliste/helper.js';
import { ausfallAusstellerSnapshot, ausfallEmpfaengerSnapshot, ausfallRechnungstext, vereinbarungGiltFuerTermin } from '../ausfall/snapshot.js';
import { ausfallFaelligAm, gespeicherteAusfallFaelligkeit } from '../ausfall/faelligkeit.js';
import { istInternerBlocker } from '../../lib/kalender-blocker.js';
import { hatAbrechnungsRecht } from '../../lib/modulrecht.js';
import { praxenFuerPruefung } from './verordnung-status.routes.js';
import { ausfallSperreVerstorben } from '../../lib/verstorben.js';

const router = express.Router();
/** @type {import('@supabase/supabase-js').SupabaseClient<any>} */
const supabase = createClient(
  /** @type {string} */ (process.env.SUPABASE_URL),
  /** @type {string} */ (process.env.SUPABASE_SERVICE_ROLE_KEY),
  { auth: { persistSession: false } }
);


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
    .select(kontoZugangSelect('business_name, phone, city, zip, plz, street, house_number, email, bank_name, iban, bic, steuernummer, praxis_logo_url, invoice_footer_text, ausfall_hinweis, ik_number, praxis_inhaber, owner_first_name, owner_last_name'))
    .eq('id', u.user.id)
    .maybeSingle();
  if (pErr || !profile) { res.status(403).json({ error: 'Profile not found' }); return null; }

  const zugang = pruefeKontoZugang(profile, u.user.id);
  if (!zugang.ok) { res.status(zugang.status).json({ error: zugang.error }); return null; }

  return { user: u.user, profile, tenantId: zugang.tenantId, token };
}

/**
 * R2 Option B: Ausfallrechnung (Erstellen, Liste, Druck) nur für Inhaber oder
 * Mitarbeiter mit Modulrecht 'abrechnung' (fail closed).
 * @param {{ user: any, profile: any, tenantId: string, token: string }} auth
 * @param {string | null} [businessId]
 */
async function darfAusfallAbrechnung(auth, businessId = null) {
  if (auth.profile.role === 'owner' && auth.user.id === auth.tenantId) return true;
  const praxen = await praxenFuerPruefung(supabase, { userId: auth.user.id, ownerId: auth.tenantId, businessId });
  return hatAbrechnungsRecht({ auth: { userId: auth.user.id, role: auth.profile.role }, ownerId: auth.tenantId, businessIds: praxen, token: auth.token });
}

/**
 * Praxis details always come from the owner profile (employee may be logged in)
 * @param {any} profile
 * @param {string} tenantId
 */
async function loadPraxisProfile(profile, tenantId) {
  if (profile.role === 'employee' && profile.owner_id) {
    const { data: ownerProf } = await supabase
      .from('profiles')
      .select('id, business_name, phone, city, zip, plz, street, house_number, email, bank_name, iban, bic, steuernummer, praxis_logo_url, invoice_footer_text, ausfall_hinweis, ik_number, praxis_inhaber, owner_first_name, owner_last_name')
      .eq('id', tenantId)
      .maybeSingle();
    if (ownerProf) return ownerProf;
  }
  return profile;
}

// `standort` ist NICHT dasselbe wie `business`:
//   business  — der Datensatz für Hinweistext und Zuordnung (immer vorhanden)
//   standort  — nur gesetzt, wenn der Name wirklich vom Standort kommen soll
//
// Der Praxisname auf der Rechnung gehört dem Inhaberprofil: dort ändert ihn die
// Praxis in den Einstellungen (Owner-Ebene, siehe CLAUDE.md „Owner seviyesindeki
// ayarlar profiles'a yazılır"). Vorher gewann immer `businesses.business_name`.
// Bei einer Einzelpraxis ist das der beim Onboarding angelegte Eintrag — er
// wandert beim Umbenennen nicht mit, und die Ausfallrechnung trug deshalb noch
// den alten Ladennamen (Beta-2, 12.08.2026). Nur bei mehreren Standorten ist der
// Standortname die richtige Antwort; das entscheidet der Aufrufer.
/**
 * @param {{ praxisProfile: any, userEmail: string, row: any, business: any, standort?: any, patient: any, vorlage: any }} p
 */
function renderInvoiceHtml({ praxisProfile, userEmail, row, business, standort = null, patient, vorlage }) {
  // Eingefrorener Beleg: Kopf, Bank und Empfänger aus dem Snapshot; Altbelege (ohne) wie bisher live.
  const snap = row.aussteller_snapshot || ausfallAusstellerSnapshot(praxisProfile, { standort, userEmail });
  const emp = row.empfaenger_snapshot;
  if (emp) {
    patient = { vorname: emp.name || '', nachname: '', strasse: emp.strasse || '', plz: emp.plzOrt || '', ort: '', geburtsdatum: emp.geburtsdatum || null };
  }

  const bankverbindung = [
    snap.bank?.name,
    snap.bank?.iban ? ('IBAN: ' + snap.bank.iban) : null,
    snap.bank?.bic ? ('BIC: ' + snap.bank.bic) : null
  ].filter(Boolean).join(' · ');

  const createdAt = row.created_at ? new Date(row.created_at) : new Date();

  const gespeichert = gespeicherteAusfallFaelligkeit(row);
  const faelligkeit = gespeichert || new Date(ausfallFaelligAm(createdAt, 14) + 'T12:00:00Z');
  const altHinweis = gespeichert ? '' : 'Altbeleg: Das ursprünglich vereinbarte Zahlungsziel ist nicht gespeichert und nicht nachgewiesen. Angezeigtes Datum: rechnerischer 14-Tage-Ersatzwert; keine Grundlage für automatische Mahnungen.';

  return renderAusfallrechnung({
    praxis: {
      name: snap.name || 'Praxis',
      strasse: snap.strasse,
      plz_ort: snap.plzOrt,
      telefon: snap.telefon,
      steuernummer: snap.steuernummer || '',
      email: snap.email,
    },
    patient,
    rechnung: {
      nummer: `AF-${String(row.rechnung_nr).padStart(4, '0')}`,
      datum: createdAt,
      faelligkeit,
    },
    termin: {
      datum: row.leistung_datum,
      leistung: row.service_name || '',
      reason: row.reason,
    },
    amount_eur: Number(row.amount_eur),
    bankverbindung,
    // Eingefroren beim Anlegen; ältere Belege ohne ausfalltext drucken ihren bisherigen Text weiter.
    unterzeile: snap.ausfalltext?.unterzeile || null,
    hinweisText: snap.ausfalltext?.hinweis || [altHinweis, praxisProfile?.ausfall_hinweis || business?.ausfall_hinweis].filter(Boolean).join(' ') || null,
    logoUrl: praxisProfile.praxis_logo_url || '',
    invoiceFooterText: praxisProfile.invoice_footer_text || '',
    vorlage: vorlage || {},
    zahlung: row.status === 'bezahlt' ? { bezahlt: true, am: row.bezahlt_at || null } : null,
  });
}

/** @param {any} booking */
function patientFromBooking(booking) {
  const lead = booking.leads || null;
  if (lead) {
    let geburtsdatum = lead.geburtsdatum || null;
    if (!geburtsdatum && lead.metadata) {
      if (typeof lead.metadata === 'object') {
        geburtsdatum = lead.metadata.geburtsdatum || null;
      } else if (typeof lead.metadata === 'string') {
        try {
          geburtsdatum = JSON.parse(lead.metadata).geburtsdatum || null;
        } catch (_) {}
      }
    }
    return {
      vorname: lead.first_name || '',
      nachname: lead.last_name || '',
      strasse: lead.street || '',
      plz: lead.plz || '',
      ort: lead.city || '',
      geburtsdatum,
    };
  }
  // Fallback: booking without linked patient record
  const parts = (booking.customer_name || '').trim().split(/\s+/);
  return {
    vorname: parts.slice(0, -1).join(' '),
    nachname: parts.slice(-1).join(''),
    strasse: '', plz: '', ort: '',
    geburtsdatum: null,
  };
}

// ============================================================================
// POST /api/billing/ausfall/create
// Body: { bookingId, amountEur, reason ('no_show'|'late_cancel'), notes? }
// Returns text/html invoice for browser printing.
// ============================================================================
router.post('/ausfall/create', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const { user, profile, tenantId } = auth;
    if (!(await darfAusfallAbrechnung(auth))) {
      return res.status(403).json({ error: 'Keine Berechtigung für Ausfallrechnungen.' });
    }

    const { bookingId, amountEur, reason, notes, override } = req.body || {};
    if (!bookingId) return res.status(400).json({ error: 'bookingId required' });
    const amount = Number(amountEur);
    if (!(amount > 0)) return res.status(400).json({ error: 'amountEur must be > 0' });
    if (!['no_show', 'late_cancel'].includes(reason || 'no_show')) {
      return res.status(400).json({ error: "reason must be 'no_show' or 'late_cancel'" });
    }

    // Ausfallgebühr-Einstellungen des Praxisinhabers (Owner-Ebene, nicht pro
    // Standort — siehe migration 20260725000000_ausfall_settings_on_profiles).
    const { data: ausfallCfg } = await supabase
      .from('profiles')
      .select('ausfall_enabled, ausfall_cutoff_hours')
      .eq('id', tenantId)
      .maybeSingle();

    // Fetch owner's default 'rechnung_ausfall' template
    const { data: vorlage } = await supabase
      .from('document_vorlagen')
      .select('content_json')
      .eq('owner_id', tenantId)
      .eq('vorlage_type', 'rechnung_ausfall')
      .eq('is_default', true)
      .maybeSingle();
    const vorlageJson = vorlage?.content_json || {};

    // 1. Fetch booking + patient + service
    const { data: bookingRaw, error: bkErr } = await supabase
      .from('bookings')
      .select(`
        id, owner_id, user_id, business_id, lead_id, customer_name, start_time, status,
        services:service_id (title, code),
        leads:lead_id (id, first_name, last_name, street, plz, city, geburtsdatum, metadata, ausfallvereinbarung_am, verstorben, verstorben_am)
      `)
      .eq('id', bookingId)
      .maybeSingle();
    if (bkErr || !bookingRaw) return res.status(404).json({ error: 'Booking not found' });
    /** @type {any} */
    const booking = bookingRaw;

    const bookingOwner = booking.owner_id || booking.user_id;
    if (bookingOwner !== tenantId) return res.status(403).json({ error: 'Forbidden' });
    if (istInternerBlocker(booking)) {
      return res.status(422).json({ error: 'Interne Kalendereinträge haben keinen Patienten und werden nicht berechnet.', grund: 'interner_eintrag', uebersteuerbar: false });
    }

    // Reserviert heißt: dem Patienten nicht zugesagt, also kein Ausfallhonorar (legal-de). Steht vor der
    // Fristprüfung, damit `override` sie nicht umgeht.
    if (booking.status === 'pending') {
      return res.status(422).json({ error: 'Dieser Termin ist nur reserviert. Für nicht bestätigte Termine gibt es keine Ausfallrechnung.', grund: 'termin_nicht_bestaetigt', uebersteuerbar: false });
    }
    const verstorbenSperre = ausfallSperreVerstorben(booking.leads, booking.start_time);
    if (verstorbenSperre) return res.status(422).json({ error: verstorbenSperre, grund: 'patient_verstorben', uebersteuerbar: false });

    // 1b. Darf für diesen Termin überhaupt abgerechnet werden? (Lücke L1)
    // Bis hierher lief die Prüfung nur im Browser — direkt abgesetzte Aufrufe
    // kamen an ihr vorbei. `override: true` erlaubt der Praxis das bewusste
    // Übersteuern; der Grund wird dann in notes protokolliert.
    const fristPruefung = pruefeAusfallFrist({
      enabled:      ausfallCfg?.ausfall_enabled,
      reason:       reason || 'no_show',
      cutoffHours:  ausfallCfg?.ausfall_cutoff_hours ?? 24,
      terminStart:  booking.start_time,
      override:     override === true,
    });
    if (!fristPruefung.erlaubt) {
      return res.status(422).json({
        error: fristPruefung.meldung,
        grund: fristPruefung.grund,
        uebersteuerbar: fristPruefung.grund !== 'ausfallgebuehr_deaktiviert',
      });
    }

    // 2. Guard: only one open/paid invoice per booking
    const { data: existing } = await supabase
      .from('ausfallrechnungen')
      .select('id, status')
      .eq('owner_id', tenantId)
      .eq('booking_id', bookingId)
      .not('status', 'eq', 'storniert');
    if (existing && existing.length > 0) {
      return res.status(409).json({ error: 'Für diesen Termin existiert bereits eine Ausfallrechnung.' });
    }

    // 3. Standorte des Inhabers — in EINER Abfrage, weil zwei Dinge daraus
    //    folgen: welcher Datensatz gilt (Hinweistext, Zuordnung) und ob der
    //    Standortname überhaupt zählt. Siehe Kommentar an renderInvoiceHtml.
    const { data: alleStandorte } = await supabase
      .from('businesses')
      .select('id, business_name, phone, ausfall_hinweis, is_default')
      .eq('owner_id', tenantId);
    const standorte = alleStandorte || [];
    /** @type {any} */
    const business = standortFuerZuordnung(standorte, booking.business_id);
    const standortName = standortFuerName(standorte, booking.business_id);

    // 4. Insert (rechnung_nr auto-assigned via DB trigger)
    // Übersteuerung und fehlende Ausfallvereinbarung werden in notes festgehalten,
    // damit später nachvollziehbar bleibt, auf welcher Grundlage abgerechnet wurde.
    const notizen = [
      (notes || '').trim() || null,
      uebersteuerungsNotiz(fristPruefung),
      booking.leads && !booking.leads.ausfallvereinbarung_am
        ? 'Hinweis: keine unterschriebene Ausfallvereinbarung hinterlegt.'
        : null,
      booking.leads?.ausfallvereinbarung_am && !vereinbarungGiltFuerTermin(booking.leads.ausfallvereinbarung_am, booking.start_time)
        ? 'Hinweis: Ausfallvereinbarung erst nach dem Termin unterschrieben.'
        : null,
    ].filter(Boolean);

    const praxisProfile = await loadPraxisProfile(profile, tenantId);
    const userEmail = praxisProfile.id === user.id ? (user.email || '') : '';
    const patient = patientFromBooking(booking);

    const createdAt = new Date().toISOString();
    const { data: row, error: insErr } = await supabase
      .from('ausfallrechnungen')
      .insert({
        created_at: createdAt,
        faellig_am: ausfallFaelligAm(createdAt, vorlageJson.zahlungsziel_tage),
        aussteller_snapshot: {
          ...ausfallAusstellerSnapshot(praxisProfile, { standort: standortName, userEmail }),
          ausfalltext: ausfallRechnungstext({
            vereinbarungAm: booking.leads?.ausfallvereinbarung_am,
            terminAm: booking.start_time,
            eigenerHinweis: praxisProfile?.ausfall_hinweis || business?.ausfall_hinweis || vorlageJson.hinweis,
          }),
        },
        empfaenger_snapshot: ausfallEmpfaengerSnapshot(patient),
        owner_id: tenantId,
        business_id: business?.id || booking.business_id || null,
        booking_id: booking.id,
        patient_id: booking.lead_id || null,
        reason: reason || 'no_show',
        amount_eur: amount,
        leistung_datum: booking.start_time,
        service_name: booking.services?.title || null,
        notes: notizen.length ? notizen.join(' · ') : null,
        created_by: user.id,
        status: 'offen',
      })
      .select('*')
      .single();
    if (insErr) return res.status(500).json({ error: 'insert failed: ' + insErr.message });

    // 5. Render
    const html = renderInvoiceHtml({
      praxisProfile,
      userEmail,
      row,
      business,
      standort: standortName,
      patient,
      vorlage: vorlageJson,
    });

    res.set('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (e) {
    console.error('[ausfall/create]', e);
    return res.status(500).json({ error: (e instanceof Error ? e.message : '') || 'Server error' });
  }
});

// ============================================================================
// GET /api/billing/ausfall/list
// ============================================================================
router.get('/ausfall/list', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const { tenantId } = auth;
    if (!(await darfAusfallAbrechnung(auth))) {
      return res.status(403).json({ error: 'Keine Berechtigung für Ausfallrechnungen.' });
    }

    const { data: rows, error } = await supabase
      .from('ausfallrechnungen')
      .select(`
        id, rechnung_nr, reason, amount_eur, leistung_datum, service_name,
        status, notes, created_at, bezahlt_at, booking_id,
        leads:patient_id (first_name, last_name),
        bookings:booking_id (customer_name)
      `)
      .eq('owner_id', tenantId)
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) return res.status(500).json({ error: error.message });

    return res.json((rows || []).map((/** @type {any} */ r) => ({
      id: r.id,
      rechnung_nr: r.rechnung_nr,
      nummer: `AF-${String(r.rechnung_nr).padStart(4, '0')}`,
      reason: r.reason,
      amount_eur: r.amount_eur,
      leistung_datum: r.leistung_datum,
      service_name: r.service_name,
      status: r.status,
      created_at: r.created_at,
      bezahlt_at: r.bezahlt_at,
      patient_name: r.leads
        ? `${r.leads.first_name || ''} ${r.leads.last_name || ''}`.trim()
        : (r.bookings?.customer_name || '—'),
    })));
  } catch (e) {
    console.error('[ausfall/list]', e);
    return res.status(500).json({ error: (e instanceof Error ? e.message : '') || 'Server error' });
  }
});

// ============================================================================
// GET /api/billing/ausfall/:id/print — re-render existing invoice
// ============================================================================
router.get('/ausfall/:id/print', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const { user, profile, tenantId } = auth;

    const { data: row, error } = await supabase
      .from('ausfallrechnungen')
      .select(`
        *,
        leads:patient_id (first_name, last_name, street, plz, city, geburtsdatum, metadata),
        bookings:booking_id (customer_name),
        businesses:business_id (id, business_name, phone, ausfall_hinweis)
      `)
      .eq('id', req.params.id)
      .maybeSingle();
    if (error || !row) return res.status(404).send('Ausfallrechnung nicht gefunden');
    if (row.owner_id !== tenantId) return res.status(403).send('Kein Zugriff');
    if (!(await darfAusfallAbrechnung(auth, row.business_id || null))) {
      return res.status(403).send('Keine Berechtigung für Ausfallrechnungen.');
    }

    // Fetch owner's default 'rechnung_ausfall' template
    const { data: vorlage } = await supabase
      .from('document_vorlagen')
      .select('content_json')
      .eq('owner_id', tenantId)
      .eq('vorlage_type', 'rechnung_ausfall')
      .eq('is_default', true)
      .maybeSingle();
    const vorlageJson = vorlage?.content_json || {};

    const praxisProfile = await loadPraxisProfile(profile, tenantId);
    
    let geburtsdatum = null;
    if (row.leads) {
      geburtsdatum = row.leads.geburtsdatum || null;
      if (!geburtsdatum && row.leads.metadata) {
        if (typeof row.leads.metadata === 'object') {
          geburtsdatum = row.leads.metadata.geburtsdatum || null;
        } else if (typeof row.leads.metadata === 'string') {
          try {
            geburtsdatum = JSON.parse(row.leads.metadata).geburtsdatum || null;
          } catch (_) {}
        }
      }
    }

    const patient = row.leads
      ? {
          vorname: row.leads.first_name || '',
          nachname: row.leads.last_name || '',
          strasse: row.leads.street || '',
          plz: row.leads.plz || '',
          ort: row.leads.city || '',
          geburtsdatum,
        }
      : patientFromBooking({ customer_name: row.bookings?.customer_name || '' });

    // Gleiche Regel wie beim Erstellen: der Standortname zählt nur bei mehreren
    // Standorten. Seit 0076 kommt der Kopf aus row.aussteller_snapshot; nur
    // Altbelege ohne Snapshot zeigen hier noch den heutigen Praxisnamen.
    const { data: alleStandorte } = await supabase
      .from('businesses')
      .select('id')
      .eq('owner_id', tenantId);
    // row.businesses ist der Join über row.business_id — die Entscheidung
    // braucht nur noch zu wissen, ob es mehrere Standorte gibt.
    const standortName = standortFuerName(alleStandorte || [], row.business_id)
      ? (row.businesses || null)
      : null;

    const html = renderInvoiceHtml({
      praxisProfile,
      userEmail: praxisProfile.id === user.id ? (user.email || '') : '',
      row,
      business: row.businesses || null,
      standort: standortName,
      patient,
      vorlage: vorlageJson,
    });

    res.set('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (e) {
    console.error('[ausfall/print]', e);
    return res.status(500).send('Server-Fehler: ' + (e instanceof Error ? e.message : String(e)));
  }
});

// ============================================================================
// PATCH /api/billing/ausfall/:id/status
// Body: { status } — 'bezahlt' | 'storniert' | 'abgeschrieben'
// On 'bezahlt': GoBD Belegliste entry (type 'ausfall').
// ============================================================================
router.patch('/ausfall/:id/status', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const { user, profile, tenantId } = auth;
    if (profile.role !== 'owner') {
      return res.status(403).json({ error: 'Nur der Inhaber darf den Status einer Ausfallrechnung ändern.' });
    }

    const { status, zahlart } = req.body || {};
    if (!['bezahlt', 'storniert', 'abgeschrieben'].includes(status)) {
      return res.status(400).json({ error: "status must be 'bezahlt', 'storniert' or 'abgeschrieben'" });
    }
    // Pflicht, nicht nur geprüft wenn vorhanden — sonst kann ein alter Client
    // (Bundle vor diesem Deploy) oder ein direkter API-Aufruf ohne zahlart
    // weiterhin eine belegliste-Zeile mit zahlart=NULL erzeugen, genau die
    // Lücke, die dieser Dialog schliessen sollte (§146 AO).
    if (status === 'bezahlt' && !ZAHLARTEN.includes(zahlart)) {
      return res.status(400).json({ error: `Zahlart erforderlich. Erlaubt: ${ZAHLARTEN.join(', ')}.` });
    }

    // Status und Zahlung müssen in EINER DB-Transaktion geschrieben werden.
    // Kein REST-Fallback: ohne Migration bleibt die Rechnung vollständig unverändert.
    const { error } = await supabase.rpc('ausfall_status_buchen', {
      p_owner_id: tenantId,
      p_actor_id: user.id,
      p_ausfall_id: req.params.id,
      p_status: status,
      p_zahlart: status === 'bezahlt' ? zahlart : null,
    });
    if (error) {
      if (['PGRST202', '42883'].includes(error.code)) return res.status(503).json({ error: 'Ausfallbuchung noch nicht verfügbar. Datenbankmigration erforderlich.' });
      if (error.code === 'P0002') return res.status(404).json({ error: 'Ausfallrechnung nicht gefunden.' });
      if (error.code === '42501') return res.status(403).json({ error: 'Kein Zugriff.' });
      if (error.code === '23514') return res.status(409).json({ error: error.message });
      return res.status(500).json({ error: 'Ausfallbuchung fehlgeschlagen. Status und Zahlungsbeleg wurden nicht geändert.' });
    }

    return res.json({ ok: true });
  } catch (e) {
    console.error('[ausfall/status]', e);
    return res.status(500).json({ error: (e instanceof Error ? e.message : '') || 'Server error' });
  }
});

export default router;
