/**
 * module/verordnung-fristen-laden.js — Gemeinsamer, paginierter Lader für offene
 * Verordnungen (Dashboard-Rezept-KPI, Dashboard-Handlungsbedarf und Überblick).
 *
 * Warum ein gemeinsamer Lader (F-01 / Zusatz 9.2a):
 * - Bisher filterten Dashboard-Handlungsbedarf und Überblick fälschlich auf
 *   `rejected` (existiert in `prescriptions.status` nicht), ließen `cancelled`
 *   durch und brachen bei `.limit(150)` ohne Pagination ab.
 * - `#physioRezKpi` lud eigene Felder ohne `ausstellungsdatum`/`is_dringend`.
 * - Hier läuft eine einheitliche Keyset-Pagination über `id ASC` (Seitengröße 200),
 *   damit auch Praxen mit >150 bzw. >200 offenen Verordnungen exakte Zähler sehen.
 */

import { behandlungsbeginnFuerPruefung, istErgoOderLogo } from './behandlungsbeginn-pruefung.js?v=20261226e11';

export const RX_FRISTEN_SELECT_VOLL =
  'id,patient_id,ausstellungsdatum,behandlungsbeginn,status,abrechnung_status,is_dringend,is_blanko,is_lhb_bvb,entlassmanagement,entlassungsdatum,rezeptart,icd10,heilmittel,diagnosegruppe,therapie_bereich,bericht_angefordert,bericht_status,anzahl_einheiten,frequenz,vorrangig_einheiten,ergaenzend_einheiten,heilmittel_items,hinweise,leads!patient_id(id,first_name,last_name,phone,handy,geburtsdatum)';

export const RX_FRISTEN_SELECT_KPI =
  'id,patient_id,ausstellungsdatum,behandlungsbeginn,status,abrechnung_status,is_dringend,entlassmanagement,entlassungsdatum,heilmittel,diagnosegruppe,therapie_bereich';

/**
 * Lädt alle offenen Verordnungen eines Inhabers seitenweise per stabiler ID-Keyset-Pagination.
 *
 * @param {any} supabase
 * @param {{
 *   ownerId: string,
 *   select?: string,
 *   bizScope?: ((q: any, cat: string) => any) | null,
 *   seitenGroesse?: number,
 *   maxSeiten?: number,
 * }} opts
 * @returns {Promise<{ data: Array<Record<string, any>>, error: any, abgebrochen?: boolean }>}
 */
export async function ladeOffeneVerordnungenPaginiert(
  supabase,
  { ownerId, select = RX_FRISTEN_SELECT_VOLL, bizScope = null, seitenGroesse = 200, maxSeiten = 25 } = {}
) {
  if (!supabase || !ownerId) return { data: [], error: null };
  const rows = [];
  let cursor = null;

  for (let seite = 0; seite < maxSeiten; seite++) {
    let q = supabase
      .from('prescriptions')
      .select(select)
      .eq('owner_id', ownerId)
      .not('status', 'in', '(completed,billed,cancelled)')
      .is('extern_abgerechnet_am', null)   // 0181: in THEORG o. ä. abgerechnet = keine offene Frist mehr
      .order('id', { ascending: true })
      .limit(seitenGroesse);
    if (typeof bizScope === 'function') q = bizScope(q, 'patients');
    if (cursor !== null) q = q.gt('id', cursor);

    const { data, error } = await q;
    if (error) return { data: rows, error };
    if (!Array.isArray(data) || data.length === 0) break;

    const letzter = data[data.length - 1]?.id ?? null;
    if (letzter === null || (cursor !== null && String(letzter) <= String(cursor))) {
      rows.push(...data);
      return { data: rows, error: null, abgebrochen: true };
    }
    rows.push(...data);
    cursor = letzter;
    if (data.length < seitenGroesse) break;
  }

  return { data: rows, error: null };
}

const BERLIN_TAG = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });

/**
 * Erste nachweislich erbrachte Einheit je Verordnung OHNE `behandlungsbeginn` (YYYY-MM-DD, Berlin).
 * Befund A2 (01.12.2026): Der Beginn blieb leer, wenn eine Einheit über einen Korrekturweg erledigt
 * wurde; die Überblick-Frist „Behandlungsbeginn“ blieb dann stehen. Nachweis ist nur eine erbrachte
 * Einheit (gkv-302: § 15 HeilM-RL) — Physio/Ergo/Logo: `prescription_sessions` done/completed,
 * Podologie: nicht stornierte `podologie_behandlungen`. Termine allein zählen nicht.
 * Ergo/Logo: dieselbe Regel wie Prüfung und Maske (behandlungsbeginn-pruefung.js), also nur `done` mit `done_at`.
 * Fehler beim Laden: leere Karte, die Anzeige bleibt dann wie bisher (keine Frist verschwindet).
 * @param {any} supabase
 * @param {Array<Record<string, any>>} rezepte
 * @returns {Promise<Map<string, string>>}
 */
export async function ladeErsteErbrachteEinheiten(supabase, rezepte) {
  /** @type {Map<string, string>} */
  const erste = new Map();
  const ids = [...new Set((rezepte || []).filter((r) => r?.id && !r.behandlungsbeginn && r.ausstellungsdatum).map((r) => String(r.id)))];
  if (!supabase || !ids.length) return erste;
  const abgeleitet = new Set(rezepte.filter((r) => istErgoOderLogo(r?.therapie_bereich)).map((r) => String(r.id)));
  /** @param {string} id @param {string | null | undefined} tag */
  const merke = (id, tag) => { if (id && tag && (!erste.has(id) || tag < /** @type {string} */ (erste.get(id)))) erste.set(id, tag); };
  try {
    for (let i = 0; i < ids.length; i += 100) {
      const teil = ids.slice(i, i + 100);
      const [s, p] = await Promise.all([
        supabase.from('prescription_sessions').select('prescription_id, status, done_at, created_at').in('prescription_id', teil).in('status', ['done', 'completed']).order('done_at', { ascending: true }).limit(5000),
        supabase.from('podologie_behandlungen').select('verordnung_id, behandlungsdatum').in('verordnung_id', teil).is('storniert_am', null).order('behandlungsdatum', { ascending: true }).limit(5000),
      ]);
      if (s.error && p.error) return new Map();
      if (!s.error) {
        for (const rx of rezepte.filter((r) => istErgoOderLogo(r?.therapie_bereich) && teil.includes(String(r.id)))) {
          merke(String(rx.id), behandlungsbeginnFuerPruefung(rx, (s.data || []).filter((z) => z.prescription_id === rx.id)));
        }
        for (const z of s.data || []) {
          if (abgeleitet.has(z.prescription_id)) continue;
          const ts = z.done_at || z.created_at;
          merke(z.prescription_id, ts ? BERLIN_TAG.format(new Date(ts)) : null);
        }
      }
      if (!p.error) {
        for (const z of p.data || []) merke(z.verordnung_id, z.behandlungsdatum ? String(z.behandlungsdatum).slice(0, 10) : null);
      }
    }
  } catch { return new Map(); }
  return erste;
}
