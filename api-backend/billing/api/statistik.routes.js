// Statistik / Analytics HTTP routes.
//
// GET /api/billing/statistik   — aggregated KPI stats for the authenticated tenant

import express from 'express';
import { createClient } from '@supabase/supabase-js';
import { KONTO_ZUGANG_FELDER, leseBearerToken, pruefeKontoZugang } from '../../lib/konto-zugang.js';
import { ladeOffenePosten, offeneSummen } from '../offene-posten/offene-posten.js';
import { loadTherapeutenStatistik } from '../statistik/therapeuten.js';
import { heilmittelSchluessel } from '../statistik/heilmittel-schluessel.js';
import { alleSeiten } from '../../lib/praxis-nutzung.js';
import { belegArtFuerAnzeige, rechnungsartRechnungen } from '../../lib/beleg-art.js';
import { berlinHeute, berlinMonatsgrenzen, berlinTagesgrenzen } from '../../lib/berlin-tag.js';

/**
 * Verschiebt ein Jahr/Monat-Paar per reiner Monatsarithmetik (kein Date.setMonth-Überlauf).
 * @param {number} jahr
 * @param {number} monatNr  1..12
 * @param {number} delta
 * @returns {string} 'YYYY-MM'
 */
function monatVerschieben(jahr, monatNr, delta) {
  const gesamt = jahr * 12 + (monatNr - 1) + delta;
  const j = Math.floor(gesamt / 12);
  const m = ((gesamt % 12) + 12) % 12 + 1;
  return `${String(j).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
}

/**
 * Gruppiert einen Zeitstempel in seinen Berliner Kalendermonat ('YYYY-MM').
 * @param {unknown} zeitstempel
 * @returns {string}
 */
export function berlinMonatKey(zeitstempel) {
  if (typeof zeitstempel === 'string' && /^\d{4}-\d{2}$/.test(zeitstempel)) return zeitstempel;
  const d = zeitstempel instanceof Date ? zeitstempel : new Date(String(zeitstempel || ''));
  if (Number.isNaN(d.getTime())) return String(zeitstempel || '').slice(0, 7);
  return berlinHeute(d).slice(0, 7);
}

/**
 * Berechnet das exakte Monatsfenster in Europe/Berlin (DST-sicher, ohne
 * Monatsende-Überlauf wie bei `setMonth` an Tagen 29–31; Zusatz 9.3a).
 *
 * @param {number} monate  1..12
 * @param {Date} [jetzt]
 */
export function statistikMonatsfenster(monate, jetzt = new Date()) {
  const aktuell = berlinMonatsgrenzen(jetzt);
  if (!aktuell) throw new Error('Ungültiger Zeitpunkt für Statistikfenster');
  const [jahr, monatNr] = aktuell.monat.split('-').map(Number);
  const monateListe = Array.from({ length: monate }, (_, idx) =>
    monatVerschieben(jahr, monatNr, -(monate - 1 - idx))
  );
  const ersterMonat = monateListe[0];
  const vorMonat = monatVerschieben(jahr, monatNr, -1);
  const cutoffGrenze = berlinTagesgrenzen(`${ersterMonat}-01`);
  const vorMonatGrenze = berlinTagesgrenzen(`${vorMonat}-01`);
  if (!cutoffGrenze || !vorMonatGrenze) throw new Error('Berliner Monatsgrenzen nicht bestimmbar');
  return {
    monateListe,
    cutoffIso: cutoffGrenze.von,
    cutoffDate: `${ersterMonat}-01`,
    startOfThisMonth: aktuell.von,
    startOfLastMonth: vorMonatGrenze.von,
  };
}

const FORDERUNGS_BASIS_TYPEN = new Set(['zuzahlung', 'ausfall']);

/**
 * Entscheidet, ob ein Kassenbuch-Beleg in die Reihe `bezahlt` (Forderungen:
 * Zuzahlung + Ausfall inkl. deren Stornos) gehört (Zusatz 9.3b).
 *
 * - `zuzahlung`, `ausfall`: immer ja
 * - `rechnung`, `barverkauf`, sonstige: nein (nur in `umsatz`)
 * - `storno`: folgt dem Originalbeleg (`storno_von`), sofern bekannt.
 *   Ohne `storno_von` (Altstorno / Rezept-Saldo-Storno):
 *   - `invoice_id` ohne `prescription_id` → Rechnungs-Storno → nein
 *   - `prescription_id` gesetzt → Zuzahlungs-Storno → ja
 *   - weder noch (Altstorno ohne Referenz) → konservativ ja (Abwärtskompatibilität)
 *
 * @param {{ type?: string | null, storno_von?: string | null, prescription_id?: string | null, invoice_id?: string | null }} b
 * @param {Map<string, string>} [originalTypById]
 * @param {Set<string>} [rechnungsartIds]  Rechnungen privat/selbstzahler/bg: deren Belege sind nie Forderung (F-J1)
 * @returns {boolean}
 */
export function istForderungsBeleg(b, originalTypById = new Map(), rechnungsartIds = new Set()) {
  if (!b || !b.type) return false;
  // Zahlung/Storno/Erstattung zu einer Privat-, Selbstzahler- oder BG-Rechnung ist Umsatz, keine Zuzahlung,
  // auch wenn rechnung_zahlung_buchen sie mit Verordnung als 'zuzahlung' gespeichert hat (F-J1, 14.12.2026).
  if (b.invoice_id && rechnungsartIds.has(String(b.invoice_id))) return false;
  if (FORDERUNGS_BASIS_TYPEN.has(b.type)) return true;
  if (b.type !== 'storno' && b.type !== 'erstattung') return false;
  if (b.type === 'storno' && b.storno_von) {
    const origTyp = originalTypById.get(String(b.storno_von));
    if (origTyp) return FORDERUNGS_BASIS_TYPEN.has(origTyp);
  }
  if (b.invoice_id && !b.prescription_id) return false;
  if (b.prescription_id) return true;
  return true;
}

/**
 * Alle Zeilen einer Auswertungsabfrage. Eine einfache Abfrage endet still bei 1000 Zeilen, die Summen wären dann zu
 * klein, ohne dass es jemand merkt. Lesefehler kommen wie gewohnt als `error` zurück.
 * @param {() => any} baue  Abfrage ohne Sortierung und Bereich
 * @returns {Promise<{ data: any[], error: any }>}
 */
async function alleZeilen(baue) {
  try {
    return { data: await alleSeiten((von, bis) => baue().order('id', { ascending: true }).range(von, bis)), error: null };
  } catch (error) {
    return { data: [], error };
  }
}

const router = express.Router();
/** @type {import('@supabase/supabase-js').SupabaseClient<any>} */
const supabase = createClient(
  /** @type {string} */ (process.env.SUPABASE_URL),
  /** @type {string} */ (process.env.SUPABASE_SERVICE_ROLE_KEY),
  { auth: { persistSession: false } }
);

// ---------- shared auth helper (same pattern as mahnwesen.routes.js) ----------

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
    .single();
  if (pErr || !profile) { res.status(403).json({ error: 'Profile not found' }); return null; }

  const zugang = pruefeKontoZugang(profile, u.user.id);
  if (!zugang.ok) {
    if (zugang.error === 'Konto gelöscht' || zugang.error === 'Zugang deaktiviert') {
      res.status(zugang.status).json({ error: zugang.error });
      return null;
    }
    res.status(403).json({ error: 'Nur für Praxisinhaber verfügbar', code: 'NUR_INHABER' });
    return null;
  }

  return { user: u.user, profile, tenantId: zugang.tenantId };
}

// ============================================================================
// GET /api/billing/statistik
// Query params:
//   monate — number of months to look back (default 6, max 12)
// ============================================================================
router.get('/statistik', async (/** @type {import('express').Request} */ req, /** @type {import('express').Response} */ res) => {
  try {
    const auth = await resolveAuth(req, res);
    if (!auth) return;
    // guvenlik 14.11.2026: strenge Form — Rolle owner UND Mandant = eingeloggte Person.
    if (auth.profile.role !== 'owner' || auth.tenantId !== auth.user.id) {
      return res.status(403).json({ error: 'Nur für Praxisinhaber verfügbar', code: 'NUR_INHABER' });
    }
    const { tenantId } = auth;

    // Clamp monate: 1..12, default 6
    const monate = Math.min(12, Math.max(1, parseInt(String(req.query.monate ?? ''), 10) || 6));

    // Monatsgrenzen in Europe/Berlin (ohne UTC-Drift und ohne setMonth-Überlauf an Tagen 29–31)
    const {
      monateListe,
      cutoffIso,
      cutoffDate,
      startOfThisMonth,
      startOfLastMonth,
    } = statistikMonatsfenster(monate);

    // Offene Posten kommen aus der EINEN gemeinsamen Quelle (Ops #419, Schritt 5): dieselbe Summe wie Liste und
    // Überblick. Lassen sie sich nicht lesen, sind die Felder null („–“) — nie 0 € und nie eine Teilsumme.
    const offenPromise = ladeOffenePosten({ supabase, tenantId }).catch((e) => {
      console.error('[statistik/offene-posten]', e?.code || e?.name || 'Fehler');
      return null;
    });

    const [
      belegResult,
      leadsResult,
      neueLeadsResult,
      sessionsResult,
      abrechnungResult,
      noShowResult,
      mahnungenResult,
      therapeuten,
      ausfallResult,
      aerztePrescriptionsResult,
    ] = await Promise.all([
      // 1. Kassenbuch im Zeitraum. `type` wird mitgelesen, weil die Grafik
      //    Forderungen (Zuzahlung + Ausfall) gegen Offenes stellt — ein
      //    Barverkauf gehört nicht in diesen Vergleich, wohl aber in den
      //    Gesamtumsatz.
      alleZeilen(() => supabase
        .from('belegliste')
        .select('id, created_at, amount_eur, type, prescription_id, invoice_id, storno_von')
        .eq('owner_id', tenantId)
        .gte('created_at', cutoffIso)),

      // 2. Patienten: nur gezählt, es kommt keine Zeile über die Leitung
      supabase
        .from('leads')
        .select('id', { count: 'exact', head: true })
        .eq('owner_id', tenantId),
      supabase
        .from('leads')
        .select('id', { count: 'exact', head: true })
        .eq('owner_id', tenantId)
        .gte('created_at', startOfThisMonth),

      // 3. Session stats — sessions done this month + last month
      alleZeilen(() => supabase
        .from('prescription_sessions')
        .select('id, done_at, status, prescriptions!inner(owner_id)')
        .eq('prescriptions.owner_id', tenantId)
        .eq('status', 'done')
        .gte('done_at', startOfLastMonth)),

      // 4. Abrechnung stats
      alleZeilen(() => supabase
        .from('abrechnung')
        .select('id, status, total_eur, created_at')
        .eq('owner_id', tenantId)
        .gte('created_at', cutoffIso)),

      // 6. No-show & abgeschlossene Termine im Zeitraum direkt aus `bookings` (K-01, #419):
      //    Seit 14.09.2026 (`termin-nicht-erschienen.js`) stehen No-Shows ausschließlich
      //    auf `bookings.status = 'no_show'` (VO-Einheiten werden auf `'planned'` freigegeben),
      //    und Selbstzahler-Termine haben keine `prescription_sessions`.
      alleZeilen(() => supabase
        .from('bookings')
        .select('id, status')
        .eq('owner_id', tenantId)
        .in('status', ['completed', 'no_show'])
        .gte('start_time', cutoffIso)),

      // 7. Mahnung conversion
      //    sent_at statt created_at: die Tabelle mahnungen hat kein created_at
      //    (database_v28_mahnwesen.sql). Die Abfrage lief bisher in einen Fehler
      //    und die Mahnungs-Kennzahlen standen deshalb immer auf 0.
      alleZeilen(() => supabase
        .from('mahnungen')
        .select('id, status, sent_at')
        .eq('owner_id', tenantId)
        .gte('sent_at', cutoffIso)),

      // 8. Termine je Therapeut, ohne Blocker; Abfragefehler nicht verschlucken.
      loadTherapeutenStatistik(supabase, tenantId, cutoffIso),

      // 9. Bezahlte Ausfallrechnungen im Zeitraum (offene kommen aus ladeOffenePosten, ohne Zeitfenster)
      alleZeilen(() => supabase
        .from('ausfallrechnungen')
        .select('id')
        .eq('owner_id', tenantId)
        .eq('status', 'bezahlt')
        .gte('created_at', cutoffIso)),

      // 11. Überweisende Ärzte — seit 04.09.2026 EIN Fetch für beide Zweige:
      //     Physio/Ergo/Logo UND Podologie stehen in `prescriptions`. Vorher
      //     zwei getrennte Abfragen (Pool 1 `prescriptions`, Pool 2
      //     `verordnungen`) — seit der Zusammenlegung der Verordnungstöpfe
      //     wäre das eine Doppelzählung: dieselbe podologische Zeile hätte in
      //     beiden Pools gestanden. `therapie_bereich` entscheidet unten in
      //     der Auswertung, welches Feld die Heilmittel trägt.
      alleZeilen(() => supabase
        .from('prescriptions')
        .select('id, arzt_id, patient_id, patient_name, heilmittel, heilmittel_items, heilmittel_position, diagnosegruppe, ausstellungsdatum, therapie_bereich, aerzte:arzt_id(id, arzt_name, lanr, fachrichtung, telefon, email)')
        .eq('owner_id', tenantId)
        .not('arzt_id', 'is', null)
        .gte('ausstellungsdatum', cutoffDate)),
    ]);

    // Check for fatal errors
    if (belegResult.error) return res.status(500).json({ error: 'belegliste: ' + belegResult.error.message });
    const leadsFehler = leadsResult.error || neueLeadsResult.error;
    if (leadsFehler) return res.status(500).json({ error: 'leads: ' + leadsFehler.message });
    if (abrechnungResult.error) return res.status(500).json({ error: 'abrechnung: ' + abrechnungResult.error.message });
    // Sessions query may fail if table doesn't exist yet — treat as empty
    const sessionRows = sessionsResult.error ? [] : (sessionsResult.data || []);

    /** @param {unknown} v */
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

    // ── 1a. Einnahmen je Monat aus dem Kassenbuch ───────────────────────────
    // Stornos liegen mit negativem Betrag in der Tabelle (siehe
    // billing/belegliste/helper.js), die Summe rechnet sie also von selbst raus.
    //
    // Zwei getrennte Reihen:
    //   umsatz  = alle Zahlungseingänge, auch Privat-/Selbstzahlerrechnungen. Das Diagramm zeigt sie als „Bezahlt“,
    //             weil „Offen“ seit 14.12.2026 ebenfalls Rechnungen enthält.
    //   bezahlt = nur Zuzahlung und Ausfall samt Stornos (Bedeutung unverändert).
    const belege = belegResult.data || [];
    /** @type {Map<string, string>} */
    const originalTypById = new Map();
    /** @type {Map<string, string>} Beleg-ID → Rechnung, für Storno-Originale */
    const originalRechnung = new Map();
    for (const b of belege) {
      if (b?.id && b?.type) originalTypById.set(String(b.id), String(b.type));
      if (b?.id && b?.invoice_id) originalRechnung.set(String(b.id), String(b.invoice_id));
    }
    const fehlendeStornoZiele = [...new Set(
      belege
        .filter(b => b?.type === 'storno' && b.storno_von && !originalTypById.has(String(b.storno_von)))
        .map(b => String(b.storno_von))
    )];
    for (let i = 0; i < fehlendeStornoZiele.length; i += 200) {
      const block = fehlendeStornoZiele.slice(i, i + 200);
      const { data, error } = await supabase
        .from('belegliste')
        .select('id, type, invoice_id')
        .eq('owner_id', tenantId)
        .in('id', block);
      if (error) return res.status(500).json({ error: 'belegliste: ' + error.message });
      for (const orig of (data || [])) {
        if (orig?.id && orig?.type) {
          originalTypById.set(String(orig.id), String(orig.type));
          if (orig.invoice_id) originalRechnung.set(String(orig.id), String(orig.invoice_id));
        }
      }
    }
    /** @type {Set<string>} */
    let rechnungsartIds;
    try {
      rechnungsartIds = await rechnungsartRechnungen(supabase, tenantId, [...belege.map(b => b?.invoice_id), ...originalRechnung.values()]);
    } catch (e) {
      return res.status(500).json({ error: 'invoices: ' + (/** @type {any} */ (e)?.message || 'Lesefehler') });
    }
    // Storno eines Originals zu einer solchen Rechnung folgt dessen angezeigter Art.
    for (const [id, inv] of originalRechnung) {
      const typ = originalTypById.get(id);
      if (typ) originalTypById.set(id, belegArtFuerAnzeige(typ, rechnungsartIds.has(inv) ? 'privat' : null));
    }

    /** @type {Record<string, number>} */
    const umsatzByMonth = {};
    /** @type {Record<string, number>} */
    const bezahltByMonth = {};
    for (const b of belege) {
      const key = berlinMonatKey(b.created_at); // "2026-04" in Europe/Berlin
      const betrag = Number(b.amount_eur || 0);
      umsatzByMonth[key] = (umsatzByMonth[key] || 0) + betrag;
      if (istForderungsBeleg(b, originalTypById, rechnungsartIds)) {
        bezahltByMonth[key] = (bezahltByMonth[key] || 0) + betrag;
      }
    }

    // ── 1b. Offen je Monat ───────────────────────────────────────────────────
    const offen = await offenPromise;
    /** @type {Record<string, number>} */
    const offenByMonth = {};
    for (const p of offen?.posten || []) {
      const key = String(p.datum || '').slice(0, 7);
      if (key) offenByMonth[key] = (offenByMonth[key] || 0) + p.betrag;
    }

    const monatlich = monateListe.map((key) => ({
      monat: key,
      umsatz: r2(umsatzByMonth[key]),    // alle Belegarten — Bedeutung wie bisher
      bezahlt: r2(bezahltByMonth[key]),  // nur Zuzahlung + Ausfall, ohne Rechnungen (Bedeutung wie bisher)
      offen: offen ? r2(offenByMonth[key]) : null,
    }));

    // ── 2. Patient stats ─────────────────────────────────────────────────────
    const gesamt = leadsResult.count ?? 0;
    const neu_diesen_monat = neueLeadsResult.count ?? 0;

    // ── 3. Session stats ─────────────────────────────────────────────────────
    const sitzungen_diesen_monat = sessionRows.filter(s => s.done_at >= startOfThisMonth).length;
    const sitzungen_letzten_monat = sessionRows.filter(
      s => s.done_at >= startOfLastMonth && s.done_at < startOfThisMonth
    ).length;

    // ── 4. Abrechnung stats ──────────────────────────────────────────────────
    const abrRows = abrechnungResult.data || [];
    const abr_gesamt = abrRows.length;
    const abr_akzeptiert = abrRows.filter(a => a.status === 'accepted').length;
    const abr_abgelehnt = abrRows.filter(a => a.status === 'rejected').length;
    const summe_akzeptiert = abrRows
      .filter(a => a.status === 'accepted')
      .reduce((sum, a) => sum + Number(a.total_eur || 0), 0);

    // ── 5. Offene Posten ─────────────────────────────────────────────────────
    // `offen_gesamt_summe` umfasst alles Offene, auch älter als das Diagramm; der Anteil davor kommt separat mit.
    const summen = offen ? offeneSummen(offen.posten) : null;
    const fensterStart = monatlich.length ? monatlich[0].monat : null;
    const offen_ausserhalb_fenster = !offen ? null : fensterStart
      ? r2(Object.entries(offenByMonth)
          .filter(([key]) => key < fensterStart)
          .reduce((s, [, betrag]) => s + betrag, 0))
      : 0;

    // ── 6. No-show rate ───────────────────────────────────────────────────────
    const noShowBookingRows = noShowResult.error ? [] : (noShowResult.data || []);
    const noShowCount = noShowBookingRows.filter(b => b.status === 'no_show').length;
    const completedCount = noShowBookingRows.filter(b => b.status === 'completed').length;
    const totalForRate = completedCount + noShowCount;
    const noShowRate = totalForRate > 0 ? Math.round((noShowCount / totalForRate) * 100) : 0;

    // ── 7. Mahnung conversion ─────────────────────────────────────────────────
    const mahnRows = mahnungenResult.error ? [] : (mahnungenResult.data || []);
    const mahnGesamt = mahnRows.length;
    const mahnBezahlt = mahnRows.filter(m => m.status === 'bezahlt').length;
    const mahnOffen = mahnRows.filter(m => !['bezahlt', 'abgeschrieben'].includes(m.status)).length;

    // ── 9. Überweisende Ärzte ─────────────────────────────────────────────────
    // Seit 04.09.2026 EIN Fetch (oben, Abfrage 11) für Physio/Ergo/Logo UND
    // Podologie — beide stehen in `prescriptions`. `therapie_bereich`
    // entscheidet unten, ob die Heilmittel aus dem Skalarfeld `heilmittel`
    // oder aus der JSON-Liste `heilmittel_items` (Podologie) kommen.
    /** @type {Record<string, any>} */
    const arztMap = {};

    /**
     * Zählt eine Verordnung auf das Konto ihres Arztes.
     * @param {{ arzt: any, arztId: string | null | undefined, patientKey: string | null, heilmittel: string | string[] | null | undefined, diagnosegruppe: string | null | undefined, datum: string | null | undefined }} p
     */
    function erfasseVerordnung({ arzt, arztId, patientKey, heilmittel, diagnosegruppe, datum }) {
      if (!arztId) return;
      if (!arztMap[arztId]) {
        arztMap[arztId] = {
          id:            arztId,
          name:          arzt?.arzt_name || 'Unbekannt',
          lanr:          arzt?.lanr || null,
          fachrichtung:  arzt?.fachrichtung || null,
          telefon:       arzt?.telefon || null,
          email:         arzt?.email || null,
          verordnungen:  0,
          _patienten:    new Set(),
          _heilmittel:   {},
          _diagnosen:    {},
          letzte_verordnung: null
        };
      }
      const e = arztMap[arztId];
      e.verordnungen++;
      if (patientKey) e._patienten.add(patientKey);
      for (const hm of (/** @type {string[]} */ ([])).concat(heilmittel || [])) {
        if (hm) e._heilmittel[hm] = (e._heilmittel[hm] || 0) + 1;
      }
      if (diagnosegruppe) e._diagnosen[diagnosegruppe] = (e._diagnosen[diagnosegruppe] || 0) + 1;
      if (datum && (!e.letzte_verordnung || datum > e.letzte_verordnung)) e.letzte_verordnung = datum;
    }

    for (const rx of (aerztePrescriptionsResult?.error ? [] : (aerztePrescriptionsResult?.data || []))) {
      const istPodo = rx.therapie_bereich === 'podo';
      // Nach Positionsnummer gebündelt (Fund 8, QA 17.11.2026) — siehe heilmittel-schluessel.js.
      const heilmittel = heilmittelSchluessel(rx);
      erfasseVerordnung({
        arzt:           rx.aerzte,
        arztId:         rx.arzt_id,
        // Podologie kennt Zeilen ohne verknüpfte Akte (Freitextname beim
        // Anlegen) — der Namensschlüssel ist dort der einzige Patientenbezug.
        patientKey:     rx.patient_id || (istPodo && rx.patient_name ? `name:${rx.patient_name}` : null),
        heilmittel,
        diagnosegruppe: rx.diagnosegruppe,
        datum:          rx.ausstellungsdatum
      });
    }

    /** @param {Record<string, number>} obj */
    const top = (obj, n = 3) => Object.entries(obj)
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([wert, anzahl]) => ({ wert, anzahl }));

    const aerzte = Object.values(arztMap)
      .map(e => ({
        id:                e.id,
        name:              e.name,
        lanr:              e.lanr,
        fachrichtung:      e.fachrichtung,
        telefon:           e.telefon,
        email:             e.email,
        patienten:         e._patienten.size,
        verordnungen:      e.verordnungen,
        letzte_verordnung: e.letzte_verordnung,
        top_heilmittel:    top(e._heilmittel),
        top_diagnosen:     top(e._diagnosen)
      }))
      // Nach überwiesenen Patienten sortieren — das ist die Frage, die der
      // Inhaber stellt: wer schickt uns die meisten Patienten?
      .sort((a, b) => b.patienten - a.patienten || b.verordnungen - a.verordnungen);

    return res.json({
      monatlich,
      patienten: {
        gesamt,
        neu_diesen_monat,
      },
      sitzungen: {
        diesen_monat: sitzungen_diesen_monat,
        letzten_monat: sitzungen_letzten_monat,
      },
      abrechnung: {
        gesamt: abr_gesamt,
        akzeptiert: abr_akzeptiert,
        abgelehnt: abr_abgelehnt,
        summe_akzeptiert: Math.round(summe_akzeptiert * 100) / 100,
      },
      offene_zuzahlungen: summen?.zuzahlung.anzahl ?? null,
      offene_zuzahlungen_summe: summen?.zuzahlung.summe ?? null,
      offene_rechnungen: summen?.rechnung.anzahl ?? null,
      offene_rechnungen_summe: summen?.rechnung.summe ?? null,
      offen_gesamt_summe: summen?.gesamt.summe ?? null,
      zuzahlungen_ungeklaert: offen?.ungeklaert.length ?? null,
      zuzahlung_extern: offen?.zuzahlungExtern ?? null,
      // Anteil von offen_gesamt_summe, der älter ist als das Diagramm-Fenster und
      // deshalb in keinem gelben Balken auftaucht.
      offen_ausserhalb_fenster,
      ausfallrechnungen: {
        offen: summen?.ausfall.anzahl ?? null,
        offen_summe: summen?.ausfall.summe ?? null,
        bezahlt: ausfallResult.error ? null : (ausfallResult.data || []).length,
      },
      no_show: { count: noShowCount, rate: noShowRate },
      mahnungen: { gesamt: mahnGesamt, bezahlt: mahnBezahlt, offen: mahnOffen },
      therapeuten,
      aerzte,
    });
  } catch (e) {
    console.error('[billing/statistik]', e);
    return res.status(500).json({ error: (e instanceof Error ? e.message : '') || 'Server error' });
  }
});

export default router;
