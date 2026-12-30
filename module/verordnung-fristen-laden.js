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

import { behandlungsbeginnFuerPruefung, istErgoOderLogo } from './behandlungsbeginn-pruefung.js?v=20261230of5';
import { kalendertag } from './zuzahlung-rechnen.js?v=20261230of5';
import { bereichSchluessel } from './verordnung-regeln.js?v=20261230of5';
import { ladeAlleSeiten } from './alle-seiten.js?v=20261227ef2';
import { letzterTag, rechnungOffen } from './rechnungsfrist.js?v=20261230of5';
import { letzterTerminDerVorherigen, mitFolgeregel, tagPlus } from './ergo-gueltigkeit.js?v=20261230of5';

export const RX_FRISTEN_SELECT_VOLL =
  'id,patient_id,ausstellungsdatum,behandlungsbeginn,status,abrechnung_status,is_dringend,is_blanko,is_lhb_bvb,entlassmanagement,entlassungsdatum,unterbrechungen:prescription_unterbrechungen(von,bis,grund),rezeptart,icd10,heilmittel,diagnosegruppe,therapie_bereich,bericht_angefordert,bericht_status,anzahl_einheiten,frequenz,vorrangig_einheiten,ergaenzend_einheiten,heilmittel_items,hinweise,leads!patient_id(id,first_name,last_name,phone,handy,geburtsdatum)';

export const RX_FRISTEN_SELECT_KPI =
  'id,patient_id,ausstellungsdatum,behandlungsbeginn,status,abrechnung_status,is_dringend,entlassmanagement,entlassungsdatum,unterbrechungen:prescription_unterbrechungen(von,bis,grund),rezeptart,heilmittel,diagnosegruppe,therapie_bereich,hinweise';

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
  const ids = [...new Set((rezepte || []).filter((r) => r?.id && !r.behandlungsbeginn && (r.ausstellungsdatum || r.entlassungsdatum)).map((r) => String(r.id)))];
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

/** Früher ausgestellt, sonst kann die Rechnungsfrist (mindestens 273 Tage) nicht in den nächsten 60 Tagen enden. */
const FRIST_NAH_TAGE = 210;

/**
 * Alles, was `fristenAuswerten()` neben den offenen Verordnungen braucht: erste und letzte erbrachte Einheit, dazu fertig
 * behandelte Kassenverordnungen ohne Rechnung (die lädt `ladeOffeneVerordnungenPaginiert()` nicht, ihre Frist läuft aber).
 * Fehler beim Laden: `letzte` ist null, `fertige` leer. Ohne letzte Einheit nennt die Anzeige nur den frühesten Tag und bittet um Prüfung.
 * Zuerst benutzt: ueberblick-ansicht.js und dashboard.js `loadPhysioRezKpis()`.
 * @param {any} supabase
 * @param {{ ownerId: string, rezepte: Record<string, any>[], heute: string, bizScope?: ((q: any, cat: string) => any) | null }} o  heute: JJJJ-MM-TT (Berlin)
 * @returns {Promise<{ erbracht: Map<string, string>, letzte: Map<string, string> | null, fertige: Record<string, any>[] }>}
 */
export async function ladeFristenDaten(supabase, { ownerId, rezepte, heute, bizScope = null }) {
  const bis = tagPlus(heute, -FRIST_NAH_TAGE);
  const [erbracht, fertigeRes] = await Promise.all([ladeErsteErbrachteEinheiten(supabase, rezepte), ladeAlleSeiten((von, ende) => {
    const q = supabase.from('prescriptions').select(RX_FRISTEN_SELECT_VOLL).eq('owner_id', ownerId).eq('status', 'completed')
      .is('extern_abgerechnet_am', null).or('abrechnung_status.is.null,abrechnung_status.eq.bereit').or(`ausstellungsdatum.is.null,ausstellungsdatum.lte.${bis}`);
    return (typeof bizScope === 'function' ? bizScope(q, 'patients') : q).order('id', { ascending: true }).range(von, ende);
  }).catch((error) => ({ data: [], error }))]);
  if (fertigeRes.error) console.warn('[verordnung-fristen-laden/fertige]', fertigeRes.error.message);
  const fertige = fertigeRes.data;
  const nah = [...(rezepte || []), ...fertige].filter((r) => r?.id && String(r.ausstellungsdatum || '').slice(0, 10) <= bis && rechnungOffen(r));
  return { erbracht, letzte: await ladeLetzteErbrachteEinheiten(supabase, nah.map((r) => String(r.id))), fertige };
}

/** Letzte erbrachte Einheit je Verordnung (JJJJ-MM-TT, Berlin). Ein Lesefehler ergibt null, nie eine halbe Karte. @param {any} supabase @param {string[]} ids @returns {Promise<Map<string, string> | null>} */
async function ladeLetzteErbrachteEinheiten(supabase, ids) {
  /** @type {Map<string, string>} */
  const letzte = new Map();
  try {
    for (let i = 0; i < ids.length; i += 100) {
      const teil = ids.slice(i, i + 100);
      const [s, p] = await Promise.all([
        ladeAlleSeiten((von, bis) => supabase.from('prescription_sessions').select('id, prescription_id, done_at').in('prescription_id', teil).in('status', ['done', 'completed']).order('id', { ascending: true }).range(von, bis)),
        ladeAlleSeiten((von, bis) => supabase.from('podologie_behandlungen').select('id, verordnung_id, behandlungsdatum').in('verordnung_id', teil).is('storniert_am', null).order('id', { ascending: true }).range(von, bis)),
      ]);
      if (s.error || p.error) throw new Error((s.error || p.error).message);
      for (const [id, wann] of [...s.data.map((z) => [z.prescription_id, z.done_at]), ...p.data.map((z) => [z.verordnung_id, z.behandlungsdatum])]) {
        const tag = letzterTag([letzte.get(id), wann]);
        if (tag) letzte.set(id, tag);
      }
    }
  } catch (e) { console.warn('[verordnung-fristen-laden/letzte]', e instanceof Error ? e.message : e); return null; }
  return letzte;
}

/**
 * Ergotherapie: letzter Termin der vorherigen Verordnung im selben Fall, je Verordnung. Liegt der eigene erste Termin
 * höchstens 28 Tage danach, bleibt eine verspätet begonnene Folgeverordnung gültig (Vertrag § 7 Abs. 5). Gelesen wird
 * nur, wenn der Beginn nach der kürzesten Frist liegt. Spiegel: api-backend/lib/behandlungsbeginn.js `letzterTerminDavor`.
 * Fehler beim Laden: leere Karte. Die Meldung bleibt dann stehen und nennt die Ausnahme selbst.
 * Zuerst benutzt: verordnung-uebersicht.js `ladeVerordnungen()`.
 * @param {any} supabase
 * @param {Array<Record<string, any>>} rezepte  id, patient_id, therapie_bereich, ausstellungsdatum, icd10, icd10_2, diagnosegruppe,
 *   is_blanko, rezeptart, prescription_sessions(status, done_at). Für Blanko, Privat und BG gilt die Ausnahme nicht, dort bleibt die Karte leer.
 * @returns {Promise<Map<string, string>>}  Verordnung → JJJJ-MM-TT
 */
export async function ladeFolgeTermine(supabase, rezepte) {
  /** @type {Map<string, string>} */
  const treffer = new Map();
  const spaet = (rezepte || []).filter((r) => r?.patient_id && mitFolgeregel(r) && bereichSchluessel(r.therapie_bereich) === 'ergotherapie').flatMap((r) => {
    const ausstellung = kalendertag(r.ausstellungsdatum), beginn = kalendertag(behandlungsbeginnFuerPruefung(r, r.prescription_sessions));
    return ausstellung && beginn && beginn > tagPlus(ausstellung, 14) ? [{ rx: { ...r, ausstellungsdatum: ausstellung }, beginn }] : [];
  });
  const patienten = [...new Set(spaet.map((s) => s.rx.patient_id))];
  try {
    for (let i = 0; i < patienten.length; i += 100) {
      const { data, error } = await supabase.from('prescriptions')
        .select('id, patient_id, status, is_blanko, rezeptart, ausstellungsdatum, icd10, icd10_2, diagnosegruppe, prescription_sessions(status, done_at)')
        .eq('therapie_bereich', 'ergo').in('patient_id', patienten.slice(i, i + 100));
      if (error) throw new Error(error.message);
      const alle = (data || []).map((/** @type {any} */ a) => ({ ...a, tage: (a.prescription_sessions || [])
        .filter((/** @type {any} */ s) => s?.status === 'done' && s.done_at).map((/** @type {any} */ s) => kalendertag(s.done_at)) }));
      for (const { rx, beginn } of spaet) {
        const tag = letzterTerminDerVorherigen(rx, alle.filter((/** @type {any} */ a) => a.patient_id === rx.patient_id), beginn);
        if (tag) treffer.set(String(rx.id), tag);
      }
    }
  } catch (e) { console.warn('[verordnung-fristen-laden/folge]', e instanceof Error ? e.message : e); }
  return treffer;
}

/** Dasselbe für eine Verordnung; '' = keine vorherige. Zuerst benutzt: `bereitschaftsFehler()`. @param {any} supabase @param {Record<string, any>} rx */
export const ladeFolgeTermin = async (supabase, rx) => (await ladeFolgeTermine(supabase, [rx])).get(String(rx?.id)) || '';
