// Offene Posten — EINE Quelle für Liste, Überblick-Kachel, Startseite und Auswertung (Ops #419, Restplan Schritt 5).
//
// Vorher nannten drei Anzeigen drei Summen: Rechnungen mit Teilzahlung zählten voll, Ausfallrechnungen fehlten in
// der Kachel oder fielen nach sechs Monaten aus der Auswertung, Physio-Zuzahlungen fehlten überall
// (`prescriptions.zuzahlung_eur` ist dort leer).
//
//   Rechnung      Rechnungsbetrag − Σ rechnung_zahlungen. Nur ausgestellt; keine Entwürfe, Stornos, Gegenbelege.
//                 „Bezahlt“ ohne Zahlungszeile (Altfall) ist bezahlt.
//   Ausfall       status 'offen', ohne Zeitfenster.
//   Zuzahlung     Forderung aus zuzahlung/verordnung-soll.js − Kassenbuch − was per VKZ 03 schon bei der Kasse
//                 gefordert ist. Erst ab der ersten erbrachten Behandlung (gkv-302 14.12.2026: eine Rechnung macht
//                 sie nicht früher fällig). Nie für befreite Tage, nie bei „Zuzahlung extern“. Zuzahlungsrechnung und
//                 Verordnung sind EINE Forderung, der Betrag kommt von der Verordnung.
//   Eine Mahnung „bezahlt“/„abgeschrieben“ ändert die Forderung nicht (mahnwesen.routes.js) — nur ein Beleg tut das.
//   Nicht berechenbare Zuzahlungen werden gezählt (`ungeklaert`), nie als 0 € ausgegeben.

import { berlinHeute } from '../../lib/berlin-tag.js';
import { alleSeiten, inBloecken } from '../../lib/praxis-nutzung.js';
import { altsystemEinheiten } from '../../lib/altsystem-vermerk.js';
import { ladeExternBetrieb } from '../utils/extern-betrieb.js';
import { verordnungFestschreiben } from '../api/betriebsart.js';
import { SALDO_BELEGARTEN, istZuzahlungBezahlt, saldoJeRezept } from '../zuzahlung/bezahlt.js';
import { SOLL_FELDER, ermittleZuzahlungSollStapel } from '../zuzahlung/verordnung-soll.js';

const RX_FELDER = `${SOLL_FELDER}, business_id, patient_name, zuzahlung_kassiert_am, name:patient_id (first_name, last_name)`;
/** Zuzahlungsforderung liegt bei der Kasse (§ 43c SGB V, Anlage 1 Kap. 7.4.2) — vorher ist sie nur vorbereitet. */
const BEI_DER_KASSE = new Set(['gesendet', 'accepted', 'paid']);
const ZUZAHLUNGS_TYPEN = new Set(['zuzahlung', 'gkv']);

/**
 * @typedef {object} OffenerPosten
 * @property {'rechnung'|'ausfall'|'zuzahlung'} art
 * @property {string} id                 Rechnung, Ausfallrechnung oder Verordnung
 * @property {string} bezeichnung        z. B. „Privatrechnung“
 * @property {string | null} nummer
 * @property {string | null} patient_id
 * @property {string} patient
 * @property {string} [empfaenger]       Rechnung geht an diese Person oder Firma statt an den Patienten
 * @property {boolean} [kosten_dritter]  schriftliche Kostenübernahme: dort nachfragen, keine Mahnung
 * @property {string | null} datum       JJJJ-MM-TT, ab dann offen
 * @property {number | null} tage
 * @property {number} gesamt
 * @property {number} bezahlt
 * @property {number} betrag             offener Rest
 * @property {string | null} business_id nur intern (Rechtefilter), die Route gibt ihn nicht aus
 * @property {boolean} [nachkassieren]   Zuzahlung: schon einmal kassiert, jetzt der Rest
 */

/** @param {unknown} v */
const cent = (v) => Math.round((Number(v) || 0) * 100);
/** @param {unknown} v @returns {string | null} */
const tag = (v) => {
  const s = String(v || '');
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : berlinHeute(d);
};
/** @param {string | null} von @param {string} bis */
const tageZwischen = (von, bis) => (von ? Math.max(0, Math.round((Date.parse(bis) - Date.parse(von)) / 86400000)) : null);
/** @param {any} p @param {string | null | undefined} [ersatz] */
const name = (p, ersatz) => [p?.last_name, p?.first_name].filter(Boolean).join(', ') || String(ersatz || '').trim() || 'Ohne Namen';

/** @param {string | null} typ */
function rechnungsBezeichnung(typ) {
  return ({ privat: 'Privatrechnung', selbstzahler: 'Selbstzahlerrechnung', bg: 'BG-Rechnung', gkv: 'Zuzahlungsrechnung', zuzahlung: 'Zuzahlungsrechnung' })[String(typ)] || 'Rechnung';
}

/**
 * Wirft bei jedem Lesefehler: eine Teilsumme wäre falsch, ohne dass es jemand merkt.
 * @param {{ supabase: any, tenantId: string, heute?: string }} p
 * @returns {Promise<{ posten: OffenerPosten[], ungeklaert: Array<{ id: string, business_id: string | null }>, zuzahlungExtern: boolean }>}
 */
export async function ladeOffenePosten({ supabase, tenantId, heute = berlinHeute() }) {
  const [extern, inhaber] = await Promise.all([
    ladeExternBetrieb(supabase, tenantId),
    supabase.from('profiles').select('sector').eq('id', tenantId).maybeSingle(),
  ]);
  if (inhaber.error) throw inhaber.error;

  const [rechnungen, ausfaelle, verordnungen] = await Promise.all([
    alleSeiten((von, bis) => supabase.from('invoices')
      .select('id, invoice_number, invoice_type, issued_at, created_at, total_patient, status, payment_status, storno_von, patient_name, empfaenger_snapshot, lead_id, patient_id, business_id, prescription_id, verordnung_id')
      .eq('owner_id', tenantId).eq('status', 'sent').is('storno_von', null)
      .order('id', { ascending: true }).range(von, bis)),
    alleSeiten((von, bis) => supabase.from('ausfallrechnungen')
      .select('id, rechnung_nr, amount_eur, created_at, patient_id, business_id, leads:patient_id (first_name, last_name)')
      .eq('owner_id', tenantId).eq('status', 'offen')
      .order('id', { ascending: true }).range(von, bis)),
    extern.zuzahlung ? [] : alleSeiten((von, bis) => supabase.from('prescriptions').select(RX_FELDER)
      .eq('owner_id', tenantId).or('rezeptart.is.null,rezeptart.eq.kassen')
      .order('id', { ascending: true }).range(von, bis)),
  ]);

  /** @type {OffenerPosten[]} */
  const posten = [];
  /** @param {Omit<OffenerPosten, 'tage'|'gesamt'|'bezahlt'|'betrag'>} p @param {number} gesamt Cent @param {number} bezahlt Cent */
  const merke = (p, gesamt, bezahlt) => {
    const offen = Math.min(gesamt, gesamt - bezahlt);   // negativer Saldo (Storno ohne Original) erhöht die Forderung nicht
    if (offen <= 0) return;
    posten.push({ ...p, tage: tageZwischen(p.datum, heute), gesamt: gesamt / 100, bezahlt: (gesamt - offen) / 100, betrag: offen / 100 });
  };

  // Zuzahlungsrechnungen zu einer Kassenverordnung sind Beleg, keine zweite Forderung.
  const kassenRx = new Map(verordnungen.map((/** @type {any} */ r) => [r.id, r]));
  /** @type {Map<string, any>} */
  const belegJeRx = new Map();
  const eigenstaendig = rechnungen.filter((r) => {
    if (r.payment_status === 'paid') return false;
    if (!ZUZAHLUNGS_TYPEN.has(r.invoice_type)) return true;
    if (extern.zuzahlung) return false;
    const rxId = r.prescription_id || r.verordnung_id;
    if (!rxId || !kassenRx.has(rxId)) return true;
    belegJeRx.set(rxId, r);
    return false;
  });

  const zahlungen = await inBloecken(eigenstaendig.map((r) => r.id), (teil, von, bis) => supabase.from('rechnung_zahlungen')
    .select('id, invoice_id, betrag_eur').eq('owner_id', tenantId).in('invoice_id', teil).order('id', { ascending: true }).range(von, bis));
  /** @type {Map<string, number>} */
  const gezahlt = new Map();
  for (const z of zahlungen) gezahlt.set(z.invoice_id, (gezahlt.get(z.invoice_id) || 0) + cent(z.betrag_eur));
  for (const r of eigenstaendig) {
    merke({
      art: 'rechnung', id: r.id, bezeichnung: rechnungsBezeichnung(r.invoice_type), nummer: r.invoice_number || null,
      patient_id: r.lead_id || r.patient_id || null, patient: String(r.patient_name || '').trim() || 'Ohne Namen',
      ...(r.empfaenger_snapshot?.art === 'dritter' ? { empfaenger: r.empfaenger_snapshot.name, kosten_dritter: !!r.empfaenger_snapshot.kostenuebernahme_am } : {}),
      datum: tag(r.issued_at || r.created_at), business_id: r.business_id || null,
    }, cent(r.total_patient), gezahlt.get(r.id) || 0);
  }

  for (const a of ausfaelle) {
    merke({
      art: 'ausfall', id: a.id, bezeichnung: 'Ausfallrechnung', nummer: a.rechnung_nr == null ? null : `AF-${String(a.rechnung_nr).padStart(4, '0')}`,
      patient_id: a.patient_id || null, patient: name(a.leads), datum: tag(a.created_at), business_id: a.business_id || null,
    }, cent(a.amount_eur), 0);
  }

  // Nur was schon fällig sein kann: erbracht, podologisch (deren Behandlungen lädt der Stapelweg). Das Kennzeichen
  // `zuzahlung_befreit` siebt nicht aus: es gilt für den Ausstellungstag, im neuen Jahr kann Zuzahlung anfallen (H1).
  // Übernommene Ergo-Verordnung: die Behandlung hat schon im alten System begonnen.
  const kandidaten = verordnungen.filter((/** @type {any} */ r) => r.therapie_bereich === 'podo' || altsystemEinheiten(r).some((n) => n > 0)
    || (r.prescription_sessions || []).some((/** @type {any} */ s) => s.status === 'done'));
  const ids = kandidaten.map((/** @type {any} */ r) => r.id);
  const [sollJeRx, belege, kassenforderungen] = await Promise.all([
    ermittleZuzahlungSollStapel({ supabase, rxs: kandidaten, tenantId, sector: inhaber.data?.sector || null, heute }),
    inBloecken(ids, (teil, von, bis) => supabase.from('belegliste').select('id, prescription_id, amount_eur')
      .eq('owner_id', tenantId).in('type', SALDO_BELEGARTEN).in('prescription_id', teil).order('id', { ascending: true }).range(von, bis)),
    inBloecken(ids, (teil, von, bis) => supabase.from('abrechnung_zeile').select('id, prescription_id, abrechnung:abrechnung_id!inner (total_eur, status, betriebsart)')
      .eq('owner_id', tenantId).eq('abrechnung.verarbeitungskennzeichen', '03').in('prescription_id', teil).order('id', { ascending: true }).range(von, bis)),
  ]);
  /** @type {Map<string, number>} */
  const beiKasse = new Map();
  for (const z of kassenforderungen) {
    if (!BEI_DER_KASSE.has(z.abrechnung?.status) || !verordnungFestschreiben(z.abrechnung.betriebsart)) continue;
    beiKasse.set(z.prescription_id, (beiKasse.get(z.prescription_id) || 0) + cent(z.abrechnung.total_eur));
  }
  const saldo = saldoJeRezept(belege);
  /** @type {Array<{ id: string, business_id: string | null }>} */
  const ungeklaert = [];
  for (const rx of kandidaten) {
    const s = sollJeRx.get(rx.id);
    const ist = saldo.get(rx.id) || 0;
    if (s?.totals.befreiungsgrund) continue;   // alle Tage befreit oder unter 18
    if (!s || s.unbekannt) {
      if (cent(ist) <= 0 && !rx.zuzahlung_kassiert_am && !beiKasse.has(rx.id)) ungeklaert.push({ id: rx.id, business_id: rx.business_id || null });
      continue;
    }
    if (istZuzahlungBezahlt({ zuzahlungEur: s.forderung, kassiertAm: rx.zuzahlung_kassiert_am, saldo: ist })) continue;
    const ersteBehandlung = s.erbracht.sitzungen.filter((z) => !z.geplant && z.done_at).map((z) => tag(z.done_at)).sort()[0];
    if (!ersteBehandlung) continue;
    const beleg = belegJeRx.get(rx.id);
    merke({
      art: 'zuzahlung', id: rx.id, bezeichnung: 'Zuzahlung', nummer: beleg?.invoice_number || null,
      patient_id: rx.patient_id || null, patient: name(rx.name, rx.patient_name),
      datum: ersteBehandlung, business_id: rx.business_id || null,
      nachkassieren: !!rx.zuzahlung_kassiert_am,
    }, cent(s.forderung) - (beiKasse.get(rx.id) || 0), cent(ist));
  }

  posten.sort((a, b) => String(a.datum || '').localeCompare(String(b.datum || '')) || a.patient.localeCompare(b.patient, 'de') || a.id.localeCompare(b.id));
  return { posten, ungeklaert, zuzahlungExtern: extern.zuzahlung };
}

/** Summen in Cent gerechnet. @param {OffenerPosten[]} posten */
export function offeneSummen(posten) {
  const leer = () => ({ anzahl: 0, summe: 0 });
  const s = { gesamt: leer(), rechnung: leer(), ausfall: leer(), zuzahlung: leer() };
  for (const p of posten) {
    for (const ziel of [s.gesamt, s[p.art]]) { ziel.anzahl += 1; ziel.summe += cent(p.betrag); }
  }
  for (const z of Object.values(s)) z.summe /= 100;
  return s;
}
