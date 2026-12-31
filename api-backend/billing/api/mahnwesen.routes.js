// Mahnwesen (dunning) HTTP routes.
//
// GET  /api/billing/mahnwesen/offene        — mahnbare Zuzahlungen, Ausfallrechnungen und Privatrechnungen
// POST /api/billing/mahnwesen/create        — create + render a Mahnung letter (HTML)
// PATCH /api/billing/mahnwesen/:id/status   — mark mahnung bezahlt / abgeschrieben

import express from 'express';
import { createClient } from '@supabase/supabase-js';
import { kontoZugangSelect, leseBearerToken, pruefeKontoZugang } from '../../lib/konto-zugang.js';
import { renderMahnung } from '../pdf/mahnung.template.js';
import { praxisKopf } from '../../lib/rechnung-snapshot.js';
import { fachbereichDerVerordnung } from '../codes/fachbereich.js';
import { SALDO_BELEGARTEN, offeneZuzahlung, saldoJeRezept } from '../zuzahlung/bezahlt.js';
import { mahnStaendeNachSoll } from '../zuzahlung/mahn-stand.js';
import { ladeExternBetrieb } from '../utils/extern-betrieb.js';
import { pruefeStufe, LEVEL_DAYS } from '../mahnwesen/stufe.js';
import { gespeicherteAusfallFaelligkeit, ausfallIstFaellig } from '../ausfall/faelligkeit.js';
import { alleSeiten, inBloecken } from '../../lib/praxis-nutzung.js';
import { berlinHeute } from '../../lib/berlin-tag.js';
import { hatAbrechnungsRecht } from '../../lib/modulrecht.js';
import { MAHNBARE_RECHNUNGSARTEN, RECHNUNG_FELDER, gezahltJeRechnung, istMinderjaehrig, mahnHindernis, rechnungsRest } from '../mahnwesen/rechnung-forderung.js';
import { istVerstorben, MAHNSPERRE_VERSTORBEN } from '../../lib/verstorben.js';

const router = express.Router();
/** @type {import('@supabase/supabase-js').SupabaseClient<any>} */
const supabase = createClient(
  /** @type {string} */ (process.env.SUPABASE_URL),
  /** @type {string} */ (process.env.SUPABASE_SERVICE_ROLE_KEY),
  { auth: { persistSession: false } }
);

// ---------- shared auth helper ----------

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
    .select(kontoZugangSelect('business_name, phone, city, zip, plz, street, house_number, ik_number, email, bank_name, iban, bic'))
    .eq('id', u.user.id)
    .maybeSingle();
  if (pErr || !profile) { res.status(403).json({ error: 'Profile not found' }); return null; }

  const zugang = pruefeKontoZugang(profile, u.user.id);
  if (!zugang.ok) { res.status(zugang.status).json({ error: zugang.error }); return null; }

  return { user: u.user, profile, tenantId: zugang.tenantId };
}

/**
 * Fachbereich der Praxis, nur wenn eine Verordnung keinen eigenen trägt. Warum: Kassendatei und Soll nehmen dann den der
 * Praxis, die Mahnung muss es auch. Zuerst benutzt: GET /mahnwesen/offene.
 * @param {string} tenantId @param {Array<{ therapie_bereich?: string | null }>} rxs
 * @returns {Promise<string | null>}
 */
async function praxisSektor(tenantId, rxs) {
  if (rxs.every((r) => r.therapie_bereich)) return null;
  const { data, error } = await supabase.from('profiles').select('sector').eq('id', tenantId).maybeSingle();
  if (error) throw new Error('profiles: ' + error.message);
  return data?.sector || null;
}

// ---------- neue_faelligkeit helper ----------

/**
 * @param {string | number | Date} date
 * @param {number} days
 */
function addDays(date, days) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

/**
 * Keine mahnbare Zuzahlung? Podologie: maßgeblich ist der beim Abrechnen festgeschriebene Betrag, nicht das Kennzeichen
 * vom Ausstellungstag (H1). Sonst sperrt das Kennzeichen weiter: dort kann der Betrag veraltet sein.
 * @param {{ therapie_bereich?: string | null, zuzahlung_befreit?: boolean | null, zuzahlung_eur?: number | null }} rx
 */
function ohneZuzahlung(rx) {
  return !(Number(rx.zuzahlung_eur) > 0) || (!!rx.zuzahlung_befreit && rx.therapie_bereich !== 'podo');
}

/**
 * Alle Zuzahlungskorrekturen zu diesen Verordnungen, für den Abzug in `offeneZuzahlung()`. Ein Lesefehler wirft:
 * Ohne sie könnte die Mahnung verrechnetes Guthaben noch einmal fordern.
 * @param {string} tenantId @param {string[]} ids
 */
const ladeKorrekturen = (tenantId, ids) => inBloecken(ids, (teil, a, z) => supabase.from('zuzahlung_korrekturen')
  .select('id, prescription_id, grund_code, alt_betrag_eur, neu_betrag_eur, erfasst_am').eq('owner_id', tenantId).in('prescription_id', teil)
  .order('id', { ascending: true }).range(a, z));

/**
 * Adresse aus der Akte. Fehlt der Patient dort (gelöscht oder nie verknüpft), gilt der Empfänger der Rechnung.
 * @param {string} tenantId @param {any} inv
 */
async function patientZuRechnung(tenantId, inv) {
  const id = inv.lead_id || inv.patient_id;
  if (id) {
    const { data, error } = await supabase.from('leads').select('verstorben, first_name, last_name, street, plz, city, geburtsdatum')
      .eq('id', id).eq('owner_id', tenantId).maybeSingle();
    if (error) throw error;
    if (data?.last_name || data?.first_name) return data;
  }
  const e = inv.empfaenger_snapshot || {};
  // Abweichender Empfänger (0211): Schuldner bleibt der Patient, die Mahnung geht nie an die Anschrift des Dritten.
  if (e.art === 'dritter') return { first_name: '', last_name: e.behandelt || inv.patient_name || '', street: '', plz: '', city: '', geburtsdatum: null };
  return { first_name: '', last_name: e.name || inv.patient_name || '', street: e.strasse || '', plz: '', city: e.plzOrt || '', geburtsdatum: e.geburtsdatum || null };
}

/**
 * Überfällige Privatrechnungen mit offenem Rest. Mitarbeiter sehen nur Rechnungen der Praxen, für die sie das Recht
 * „abrechnung“ haben, Rechnungen ohne Praxis nur der Inhaber — wie die Datenbankregel für `invoices`.
 * @param {{ tenantId: string, user: any, role: string, token: string | null }} p
 */
async function faelligeRechnungen({ tenantId, user, role, token }) {
  const alle = await alleSeiten((a, z) => supabase.from('invoices').select(RECHNUNG_FELDER)
    .eq('owner_id', tenantId).eq('status', 'sent').is('storno_von', null)
    .in('invoice_type', MAHNBARE_RECHNUNGSARTEN).lt('faellig_am', berlinHeute())
    .order('id', { ascending: true }).range(a, z));
  let zeilen = alle.filter((/** @type {any} */ r) => !mahnHindernis(r));
  if (!(role === 'owner' && user.id === tenantId)) {
    const praxen = [...new Set(zeilen.map((/** @type {any} */ r) => r.business_id).filter(Boolean))];
    const erlaubt = new Set((await Promise.all(praxen.map(async (id) => (
      await hatAbrechnungsRecht({ auth: { userId: user.id, role }, ownerId: tenantId, businessIds: [id], token }) ? id : null)))).filter(Boolean));
    zeilen = zeilen.filter((/** @type {any} */ r) => erlaubt.has(r.business_id));
  }
  if (!zeilen.length) return [];
  const gezahlt = await gezahltJeRechnung(supabase, tenantId, zeilen.map((/** @type {any} */ r) => r.id));
  const patienten = await inBloecken([...new Set(zeilen.map((/** @type {any} */ r) => r.lead_id || r.patient_id).filter(Boolean))],
    (teil, a, z) => supabase.from('leads').select('id, verstorben, first_name, last_name, geburtsdatum').eq('owner_id', tenantId).in('id', teil)
      .order('id', { ascending: true }).range(a, z));
  const person = new Map(patienten.map((/** @type {any} */ p) => [p.id, p]));
  return zeilen.map((/** @type {any} */ inv) => ({ inv, ...rechnungsRest(inv, gezahlt.get(inv.id)), patient: person.get(inv.lead_id || inv.patient_id) || null }))
    .filter((r) => r.rest > 0);
}

// ============================================================================
// GET /api/billing/mahnwesen/offene
// Rezepte mit offener Zuzahlung, offene Ausfallrechnungen und offene
// Privatrechnungen, deren Fälligkeit überschritten ist. Alle Forderungsarten in
// einer Liste, unterschieden durch das Feld `art`.
// ============================================================================
router.get('/mahnwesen/offene', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const { tenantId } = auth;

    // 1. Fetch prescriptions with unpaid Zuzahlung that have been billed.
    //    Alle Lesungen hier seitenweise bzw. in ID-Blöcken (PostgREST endet still nach
    //    1000 Zeilen, lange IN-Listen scheitern an der URL); ein Lesefehler wirft.
    const rxAlle = await alleSeiten((a, z) => supabase
      .from('prescriptions')
      .select(`
        id, owner_id, patient_id, therapie_bereich, zuzahlung_eur, zuzahlung_altsystem_eur, zuzahlung_befreit,
        abrechnung_id, ausstellungsdatum, zuzahlung_kassiert_am,
        leads:patient_id (verstorben, first_name, last_name, versichertennummer, street, plz, city)
      `)
      .eq('owner_id', tenantId)
      .gt('zuzahlung_eur', 0)
      // Podologie: `zuzahlung_eur` schreibt die Abrechnung je Leistungstag fest. Das Kennzeichen gilt nur für den
      // Ausstellungstag und verdeckte sonst die Zuzahlung nach dem Jahreswechsel (H1, 22.12.2026).
      .or('zuzahlung_befreit.eq.false,therapie_bereich.eq.podo')
      .not('abrechnung_id', 'is', null)
      .order('id', { ascending: true }).range(a, z));
    // Zuzahlung extern kassiert (0181): Praxura kennt die Zahlungen nicht und mahnt sie nicht. Ausfallrechnungen bleiben.
    const { zuzahlung: zuzahlungExtern } = await ladeExternBetrieb(supabase, tenantId);
    const rxRows = zuzahlungExtern ? [] : rxAlle;

    // Kein frueher Ausstieg mehr, wenn es keine offenen Rezepte gibt — sonst
    // blieben die Ausfallrechnungen weiter unsichtbar.
    const rxIds = (rxRows || []).map(r => r.id);

    // 2. Bezahlt-Status je Rezept. Die Regel steht in zuzahlung/bezahlt.js,
    //    damit Mahnwesen und Statistik nicht auseinanderlaufen — genau das war
    //    vorher der Fall.
    //    Ein Fehler bei dieser Abfrage darf NICHT durchrutschen: ohne Belege
    //    saehe jedes Rezept unbezahlt aus und alle Patienten bekaemen eine
    //    Mahnung.
    const paidEntries = await inBloecken(rxIds, (teil, a, z) => supabase
      .from('belegliste')
      .select('id, prescription_id, amount_eur')
      .eq('owner_id', tenantId)
      .in('type', SALDO_BELEGARTEN)
      .in('prescription_id', teil)
      .order('id', { ascending: true }).range(a, z));

    const saldoByRx = saldoJeRezept(paidEntries);
    const korrekturen = await ladeKorrekturen(tenantId, rxIds);
    const sector = await praxisSektor(tenantId, rxRows);
    const standByRx = await mahnStaendeNachSoll({ supabase, tenantId, sector, rxs: rxRows, saldoByRx, staende: new Map(rxRows.map(rx => [rx.id, offeneZuzahlung({
      rx, saldo: saldoByRx.get(rx.id) || 0, korrekturen: korrekturen.filter((/** @type {any} */ k) => k.prescription_id === rx.id) })])) });

    // 3. Offene Ausfallrechnungen, deren Zahlungsziel überschritten ist.
    //    Ausfallhonorar ist eine Privatforderung — sie darf genauso gemahnt
    //    werden wie eine offene Zuzahlung, hatte aber bisher keinen Weg dorthin.
    let afRows;
    try {
      afRows = await alleSeiten((von, bis) => supabase
        .from('ausfallrechnungen')
        .select(`
          id, rechnung_nr, amount_eur, status, created_at, faellig_am, leistung_datum, service_name,
          leads:patient_id (verstorben, first_name, last_name, street, plz, city)
        `)
        .eq('owner_id', tenantId)
        .eq('status', 'offen')
        .order('id', { ascending: true })
        .range(von, bis));
    } catch (afErr) {
      return res.status(500).json({ error: 'ausfallrechnungen: ' + (afErr instanceof Error ? afErr.message : String(afErr)) });
    }

    const afFaellig = (afRows || []).filter(af => ausfallIstFaellig(af));

    // 3b. Privatrechnungen mit abgelaufenem Zahlungsziel (0194). Altbelege ohne gespeichertes Ziel bleiben draußen.
    const reFaellig = await faelligeRechnungen({ tenantId, user: auth.user, role: auth.profile.role, token: leseBearerToken(req) });

    // 4. Bisherige Mahnungen zu allen Forderungsarten
    const afIds = afFaellig.map(a => a.id);
    // id muss mit: das Frontend hängt daran die Knöpfe "Bezahlt" und "Abschreiben" (data-mw).
    // sent_at, nicht created_at: die Tabelle mahnungen hat kein created_at (database_v28_mahnwesen.sql).
    // Neueste zuerst; jede Quelle liegt in genau einem Block, also bleibt die erste Zeile je Quelle die letzte Mahnung.
    // Ein Lesefehler wirft: ohne Historie zeigte die Liste jede Mahnstufe als „keine“.
    /** @param {'prescription_id' | 'ausfallrechnung_id' | 'invoice_id'} spalte @param {string[]} ids */
    const mahnungenZu = (spalte, ids) => inBloecken(ids, (teil, a, z) => supabase
      .from('mahnungen')
      .select('id, prescription_id, ausfallrechnung_id, invoice_id, level, status, sent_at')
      .eq('owner_id', tenantId)
      .in(spalte, teil)
      .order('sent_at', { ascending: false }).order('id', { ascending: true }).range(a, z));
    const mahnungen = [...await mahnungenZu('prescription_id', rxIds), ...await mahnungenZu('ausfallrechnung_id', afIds),
      ...await mahnungenZu('invoice_id', reFaellig.map(r => r.inv.id))];

    // Build a map: Quellen-ID → letzte Mahnung
    const latestMahnung = new Map();
    for (const m of mahnungen) {
      const key = m.prescription_id || m.ausfallrechnung_id || m.invoice_id;
      if (key && !latestMahnung.has(key)) {
        latestMahnung.set(key, {
          id: m.id,
          level: m.level,
          status: m.status,
          sent_at: m.sent_at,
        });
      }
    }

    // 5. Build response — exclude paid prescriptions
    /** @type {any[]} */
    const result = (/** @type {any[]} */ (rxRows || []))
      .map(rx => ({ rx, stand: /** @type {ReturnType<typeof offeneZuzahlung>} */ (standByRx.get(rx.id)) }))
      .filter(({ stand }) => !stand.bezahlt)
      .map(({ rx, stand }) => ({
        art: 'zuzahlung',
        id: rx.id,
        patient: {
          first_name: rx.leads?.first_name || '',
          last_name:  rx.leads?.last_name  || '',
        },
        // Nur der Restbetrag wird gemahnt. Seit die Bezahlt-Pruefung den vollen
        // Betrag verlangt, tauchen Teilzahler wieder in dieser Liste auf — mit
        // rx.zuzahlung_eur wuerde die Mahnung Geld fordern, das schon da ist.
        zuzahlung_eur:    stand.rest,
        zuzahlung_gesamt: fachbereichDerVerordnung(rx, sector) === 'ergo' ? stand.gesamt : rx.zuzahlung_eur,
        bereits_gezahlt:  stand.gezahlt,
        abrechnung_id:    rx.abrechnung_id,
        ausstellungsdatum: rx.ausstellungsdatum,
        verstorben:       istVerstorben(rx.leads),
        latest_mahnung:   latestMahnung.get(rx.id) || null,
      }));

    for (const af of /** @type {any[]} */ (afFaellig)) {
      result.push({
        art: 'ausfall',
        id: af.id,
        patient: {
          first_name: af.leads?.first_name || '',
          last_name:  af.leads?.last_name  || '',
        },
        // Auf eine Ausfallrechnung gibt es keine Teilzahlungen im Kassenbuch —
        // sie ist offen oder bezahlt. Deshalb ist der offene Betrag der volle.
        zuzahlung_eur:    Number(af.amount_eur),
        zuzahlung_gesamt: Number(af.amount_eur),
        bereits_gezahlt:  0,
        rechnung_nr:      `AF-${String(af.rechnung_nr).padStart(4, '0')}`,
        leistung_datum:   af.leistung_datum,
        service_name:     af.service_name,
        ausstellungsdatum: af.created_at,
        verstorben:       istVerstorben(af.leads),
        latest_mahnung:   latestMahnung.get(af.id) || null,
      });
    }

    for (const { inv, gesamt, gezahlt, rest, patient } of reFaellig) {
      result.push({
        art: 'rechnung',
        id: inv.id,
        patient: patient
          ? { first_name: patient.first_name || '', last_name: patient.last_name || '' }
          : { first_name: '', last_name: String(inv.patient_name || '').trim() },
        zuzahlung_eur:    rest,
        zuzahlung_gesamt: gesamt,
        bereits_gezahlt:  gezahlt,
        rechnung_nr:      inv.invoice_number,
        ausstellungsdatum: inv.issued_at,
        faellig_am:       inv.faellig_am,
        minderjaehrig:    istMinderjaehrig(patient?.geburtsdatum, berlinHeute()),
        verstorben:       istVerstorben(patient),
        latest_mahnung:   latestMahnung.get(inv.id) || null,
      });
    }

    return res.json(result);
  } catch (e) {
    console.error('[mahnwesen/offene]', e);
    // Lesefehler aus alleSeiten/inBloecken sind PostgREST-Objekte, kein Error.
    const meldung = e && typeof e === 'object' && 'message' in e ? String(e.message) : '';
    return res.status(500).json({ error: meldung || 'Server error' });
  }
});

// ============================================================================
// POST /api/billing/mahnwesen/create
// Body: { prescriptionId, level } ODER { ausfallrechnungId, level } ODER { invoiceId, level }
// Genau eine der Quellen. Returns text/html Mahnung letter.
// ============================================================================
router.post('/mahnwesen/create', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const { user, profile, tenantId } = auth;
    if (profile.role !== 'owner') {
      return res.status(403).json({ error: 'Nur der Inhaber darf Mahnungen erstellen.' });
    }

    const { prescriptionId, ausfallrechnungId, invoiceId, level } = req.body || {};
    const quellen = [prescriptionId, ausfallrechnungId, invoiceId].filter(Boolean).length;
    if (!quellen) {
      return res.status(400).json({ error: 'prescriptionId, ausfallrechnungId oder invoiceId erforderlich' });
    }
    if (quellen > 1) {
      return res.status(400).json({ error: 'Nur eine Forderung je Mahnung: Rezept, Ausfallrechnung oder Rechnung.' });
    }
    const istAusfall = !!ausfallrechnungId;
    const istRechnung = !!invoiceId;

    // 1. Forderung laden und prüfen
    /** @type {any} */
    let rx = null;
    /** @type {any} */
    let af = null;
    /** @type {any} */
    let inv = null;
    /** @type {any} */
    let patientRow = null;
    /** @type {string | null} */
    let quelleId = null;

    if (istAusfall) {
      const { data, error } = await supabase
        .from('ausfallrechnungen')
        .select(`
          id, owner_id, patient_id, amount_eur, status, created_at, faellig_am, rechnung_nr,
          leads:patient_id (verstorben, first_name, last_name, street, plz, city)
        `)
        .eq('id', ausfallrechnungId)
        .maybeSingle();
      if (error || !data) return res.status(404).json({ error: 'Ausfallrechnung nicht gefunden' });
      if (data.owner_id !== tenantId) return res.status(403).json({ error: 'Forbidden' });
      if (data.status !== 'offen') {
        return res.status(400).json({ error: 'Diese Ausfallrechnung ist nicht mehr offen.' });
      }
      if (!gespeicherteAusfallFaelligkeit(data)) {
        return res.status(409).json({ error: 'Altbeleg: ursprüngliches Zahlungsziel nicht nachgewiesen. Keine automatische Mahnung möglich.' });
      }
      if (!ausfallIstFaellig(data)) return res.status(400).json({ error: 'Diese Ausfallrechnung ist noch nicht überfällig.' });
      af = data; patientRow = data.leads; quelleId = data.id;
    } else if (istRechnung) {
      const { data, error } = await supabase.from('invoices').select(RECHNUNG_FELDER)
        .eq('id', invoiceId).eq('owner_id', tenantId).maybeSingle();
      if (error) return res.status(500).json({ error: 'invoices: ' + error.message });
      if (!data) return res.status(404).json({ error: 'Rechnung nicht gefunden' });
      const hindernis = mahnHindernis(data);
      if (hindernis) return res.status(409).json({ error: hindernis });
      inv = data; quelleId = data.id;
      patientRow = await patientZuRechnung(tenantId, data);
    } else {
      const { data, error: rxErr } = await supabase
        .from('prescriptions')
        .select(`
          id, owner_id, patient_id, therapie_bereich, zuzahlung_eur, zuzahlung_befreit,
          abrechnung_id, ausstellungsdatum, zuzahlung_kassiert_am,
          leads:patient_id (verstorben, first_name, last_name, street, plz, city, versichertennummer)
        `)
        .eq('id', prescriptionId)
        .maybeSingle();

      if (rxErr || !data) return res.status(404).json({ error: 'Prescription not found' });
      if (data.owner_id !== tenantId) return res.status(403).json({ error: 'Forbidden' });
      if (!data.abrechnung_id) return res.status(400).json({ error: 'Prescription not yet billed' });
      if (ohneZuzahlung(data)) {
        return res.status(400).json({ error: 'No unpaid Zuzahlung on this prescription' });
      }
      rx = data; patientRow = data.leads; quelleId = data.id;
    }

    if (istVerstorben(patientRow)) return res.status(409).json({ error: MAHNSPERRE_VERSTORBEN, code: 'PATIENT_VERSTORBEN' });

    // 1b. Mahnstufe gegen die Historie prüfen. Vorher bestimmte der Aufrufer sie
    //     frei — Stufe 3 ("letzte Mahnung", kündigt Folgen an) liess
    //     sich als allererste Mahnung verschicken.
    const { data: bisherige, error: historieErr } = await supabase
      .from('mahnungen')
      .select('level')
      .eq('owner_id', tenantId)
      .eq(istRechnung ? 'invoice_id' : istAusfall ? 'ausfallrechnung_id' : 'prescription_id', quelleId);
    if (historieErr) return res.status(500).json({ error: 'mahnungen: ' + historieErr.message });

    const stufenPruefung = pruefeStufe(level, bisherige || []);
    if (!stufenPruefung.ok) return res.status(400).json({ error: stufenPruefung.fehler });
    const lvl = /** @type {number} */ (stufenPruefung.stufe);

    // 2. Fetch owner profile for praxis details (may differ from logged-in employee)
    /** @type {any} */
    let praxisProfile = profile;
    if (profile.role === 'employee' && profile.owner_id) {
      const { data: ownerProf } = await supabase
        .from('profiles')
        .select('id, business_name, phone, city, zip, plz, street, house_number, ik_number, email, bank_name, iban, bic')
        .eq('id', profile.owner_id)
        .maybeSingle();
      if (ownerProf) praxisProfile = ownerProf;
    }

    // 3. Compute neue_faelligkeit
    const now = new Date();
    const daysToAdd = /** @type {Record<number, number>} */ (LEVEL_DAYS)[lvl] ?? 14;
    const neue_faelligkeit = addDays(now, daysToAdd);

    // Ursprüngliche Fälligkeit und Rechnungsnummer je Forderungsart.
    // Zuzahlung: Ausstellungsdatum + 14 Tage. Ausfall und Privatrechnung: ausschließlich
    // die bei Ausstellung gespeicherte Fälligkeit, unabhängig von aktuellen Vorlagen.
    const original_faelligkeit = istAusfall || istRechnung
      ? /** @type {Date} */ (gespeicherteAusfallFaelligkeit(istRechnung ? inv : af))
      : (rx.ausstellungsdatum ? addDays(new Date(rx.ausstellungsdatum), 14) : now);

    const original_rechnung_nr = istRechnung ? String(inv.invoice_number || '') : istAusfall
      ? `AF-${String(af.rechnung_nr).padStart(4, '0')}`
      : `ZU-${rx.id.slice(0, 8).toUpperCase()}`;

    let betrag = istRechnung ? 0 : istAusfall ? Number(af.amount_eur) : Number(rx.zuzahlung_eur);
    let bereitsGezahlt = 0;
    if (istRechnung) {
      // Stand der Rechnung und Zahlungen direkt vor dem Schreiben, aus demselben Grund wie unten.
      const { data: aktuell, error: aktuellErr } = await supabase.from('invoices').select(RECHNUNG_FELDER)
        .eq('id', inv.id).eq('owner_id', tenantId).maybeSingle();
      if (aktuellErr) return res.status(500).json({ error: 'invoices: ' + aktuellErr.message });
      const hindernis = mahnHindernis(aktuell);
      if (hindernis) return res.status(409).json({ error: hindernis });
      const stand = rechnungsRest(aktuell, (await gezahltJeRechnung(supabase, tenantId, [inv.id])).get(inv.id));
      if (stand.rest <= 0) return res.status(409).json({ error: 'Diese Rechnung ist bereits bezahlt.' });
      betrag = stand.rest;
      bereitsGezahlt = stand.gezahlt;
    } else if (!istAusfall) {
      // Direkt vor dem Schreiben erneut prüfen: Zwischen Auswahl und Erstellung
      // kann bereits kassiert worden sein. Ohne gemeinsame DB-Transaktion bleibt
      // eine parallele Zahlung nach dieser Prüfung weiterhin möglich.
      const { data: aktuell, error: aktuellErr } = await supabase
        .from('prescriptions')
        .select('id, therapie_bereich, zuzahlung_eur, zuzahlung_altsystem_eur, zuzahlung_befreit, abrechnung_id, zuzahlung_kassiert_am')
        .eq('owner_id', tenantId)
        .eq('id', rx.id)
        .maybeSingle();
      if (aktuellErr) return res.status(500).json({ error: 'prescriptions: ' + aktuellErr.message });
      if (!aktuell) return res.status(404).json({ error: 'Prescription not found' });
      if (!aktuell.abrechnung_id || ohneZuzahlung(aktuell)) {
        return res.status(400).json({ error: 'No unpaid Zuzahlung on this prescription' });
      }
      const { data: belege, error: belegErr } = await supabase
        .from('belegliste')
        .select('prescription_id, amount_eur')
        .eq('owner_id', tenantId)
        .in('type', SALDO_BELEGARTEN)
        .in('prescription_id', [rx.id]);
      if (belegErr) return res.status(500).json({ error: 'belegliste: ' + belegErr.message });
      const saldo = saldoJeRezept(belege || []).get(rx.id) || 0;
      const stand = /** @type {import('../zuzahlung/mahn-stand.js').MahnStand} */ ((await mahnStaendeNachSoll({ supabase, tenantId, sector: await praxisSektor(tenantId, [aktuell]), rxs: [aktuell], saldoByRx: new Map([[rx.id, saldo]]),
        staende: new Map([[rx.id, offeneZuzahlung({ rx: aktuell, saldo, korrekturen: await ladeKorrekturen(tenantId, [rx.id]) })]]) })).get(rx.id));
      if (stand.unklar) return res.status(409).json({ error: 'Der Zuzahlungsbetrag dieser Verordnung ist nicht bestimmbar. Bitte zuerst die Behandlungstage und Heilmittel in der Verordnung prüfen.' });
      if (stand.bezahlt) {
        return res.status(400).json({ error: 'Diese Zuzahlung ist bereits bezahlt.' });
      }
      betrag = stand.rest;
    }

    // 4. Insert into mahnungen (mahnung_nr auto-assigned via DB trigger → insert null/0)
    const { data: mahnungRow, error: insErr } = await supabase
      .from('mahnungen')
      .insert({
        owner_id:           tenantId,
        prescription_id:    rx?.id ?? null,
        ausfallrechnung_id: af?.id ?? null,
        // Nur bei Rechnungen mitgeben: Die übrigen Wege bleiben unverändert.
        ...(istRechnung ? { invoice_id: inv.id } : {}),
        patient_id:         istRechnung ? (inv.lead_id || inv.patient_id || null) : istAusfall ? af.patient_id : rx.patient_id,
        level:              lvl,
        amount_eur:         betrag,
        original_faelligkeit: original_faelligkeit.toISOString(),
        neue_faelligkeit:   neue_faelligkeit.toISOString(),
        sent_at:            now.toISOString(),
        status:             'offen',
      })
      .select('id, mahnung_nr')
      .single();

    if (insErr) return res.status(500).json({ error: 'mahnungen insert failed: ' + insErr.message });

    // 5. Render HTML letter

    const bankverbindung = [
      praxisProfile.bank_name,
      praxisProfile.iban ? ('IBAN: ' + praxisProfile.iban) : null,
      praxisProfile.bic ? ('BIC: ' + praxisProfile.bic) : null
    ].filter(Boolean).join(' · ');

    const html = renderMahnung({
      // Ersatz-E-Mail nur für den druckenden Inhaber, nie die eines Mitarbeiters (KHS §4 Snapshot (v)).
      praxis: praxisKopf(praxisProfile, { ersatzEmail: praxisProfile.id === user.id ? (user.email || '') : '' }),
      patient: {
        vorname:  patientRow?.first_name || '',
        nachname: patientRow?.last_name  || '',
        strasse:  patientRow?.street     || '',
        plz:      patientRow?.plz        || '',
        ort:      patientRow?.city       || '',
      },
      forderungsart:          istRechnung ? 'rechnung' : istAusfall ? 'ausfall' : 'zuzahlung',
      vertretung:             istRechnung && istMinderjaehrig(patientRow?.geburtsdatum, berlinHeute()),
      bereits_gezahlt:        bereitsGezahlt,
      level:                  lvl,
      mahnung_nr:             mahnungRow.mahnung_nr ?? 0,
      amount_eur:             betrag,
      original_rechnung_nr,
      original_faelligkeit,
      neue_faelligkeit,
      bankverbindung:         bankverbindung || '',
      datum:                  now,
    });

    res.set('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (e) {
    console.error('[mahnwesen/create]', e);
    return res.status(500).json({ error: (e instanceof Error ? e.message : '') || 'Server error' });
  }
});

// ============================================================================
// PATCH /api/billing/mahnwesen/:id/status
// Body: { status } — 'bezahlt' | 'abgeschrieben'
//
// Setzt bewusst NUR den Status der Mahnung, nicht den der zugrunde liegenden
// Forderung. Eine bezahlte Ausfallrechnung wird über
// PATCH /billing/ausfall/:id/status gebucht — nur dort entsteht der
// GoBD-Beleglisteneintrag. Würde hier mitgezogen, fehlte der Beleg.
// ============================================================================
router.patch('/mahnwesen/:id/status', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    const { tenantId, profile } = auth;
    if (profile.role !== 'owner') {
      return res.status(403).json({ error: 'Nur der Inhaber darf den Mahnungsstatus ändern.' });
    }

    const { status } = req.body || {};
    if (!['bezahlt', 'abgeschrieben'].includes(status)) {
      return res.status(400).json({ error: "status must be 'bezahlt' or 'abgeschrieben'" });
    }

    // Verify ownership
    const { data: existing, error: fetchErr } = await supabase
      .from('mahnungen')
      .select('id, owner_id')
      .eq('id', req.params.id)
      .maybeSingle();

    if (fetchErr || !existing) return res.status(404).json({ error: 'Mahnung not found' });
    if (existing.owner_id !== tenantId) return res.status(403).json({ error: 'Forbidden' });

    const { error: upErr } = await supabase
      .from('mahnungen')
      .update({ status })
      .eq('id', req.params.id);

    if (upErr) return res.status(500).json({ error: upErr.message });

    return res.json({ ok: true });
  } catch (e) {
    console.error('[mahnwesen/status]', e);
    return res.status(500).json({ error: (e instanceof Error ? e.message : '') || 'Server error' });
  }
});

export default router;
