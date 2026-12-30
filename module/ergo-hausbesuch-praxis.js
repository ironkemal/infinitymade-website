/**
 * ergo-hausbesuch-praxis.js — Hinweis, wenn der Hausbesuch an der Anschrift der eigenen Praxis stattfände (E18d).
 *
 * Warum: Sind Praxissitz und Behandlungsort gleich, etwa im Betreuten Wohnen, zahlt die Kasse keinen Hausbesuch
 * (Ergo-Vertrag § 125, Anlage 2 vom 29.06.2026, Regelungen zum Hausbesuch, Abs. 6). Nur ein Hinweis: Eine Anschrift im selben Haus kann eine
 * eigene Wohnung sein, das weiß nur die Praxis.
 * Zuerst benutzt: verordnung-klaerung.js `mountKlaerung()`.
 */
import { istKassenVerordnung } from './ergo-gueltigkeit.js?v=20261230of4';
import { istErgoVerordnung } from './sitzung-abgleich.js?v=20261230of4';

const text = (/** @type {unknown} */ v) => String(v ?? '').trim();

/** „Musterstraße 12 a“ und „Musterstr. 12A“ sind dieselbe Anschrift. @param {unknown} v */
const glatt = (v) => text(v).toLowerCase().replace(/ß/g, 'ss').replace(/strasse\b/g, 'str').replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Steht die Anschrift der Praxis im Behandlungsort? Der abweichende Ort (Freitext) geht vor der Wohnadresse.
 * @param {{ street?: string | null, house_number?: string | null, zip?: string | null, plz?: string | null } | null | undefined} praxis
 * @param {{ street?: string | null, plz?: string | null, behandlungsort?: string | null } | null | undefined} patient
 */
export function istPraxisAnschrift(praxis, patient) {
  const strasse = [praxis?.street, praxis?.house_number].map(text).filter(Boolean).join(' ');
  const plz = text(praxis?.zip) || text(praxis?.plz);
  // Ohne Hausnummer oder Postleitzahl wäre es geraten.
  if (!/\d/.test(strasse) || !/^\d{5}$/.test(plz)) return false;
  const abweichend = text(patient?.behandlungsort);
  if (!abweichend) return text(patient?.plz) === plz && glatt(patient?.street) === glatt(strasse);
  const plzImText = abweichend.match(/\b\d{5}\b/)?.[0];
  if (plzImText && plzImText !== plz) return false;
  const ort = glatt(abweichend.replace(/\b\d{5}\b/g, ' ')), suche = glatt(strasse), stelle = ort.indexOf(suche);
  // „Hauptstr. 1“ steckt auch in „Hauptstr. 12“ und „Hauptstr. 1a“.
  return stelle >= 0 && !(/^\d/.test(ort.slice(stelle + suche.length)) || new RegExp(`${/\d+\s*\p{L}?$/u.exec(strasse)?.[0] ?? ''}\\s?[a-z]\\b`, 'iu').test(abweichend));
}

/**
 * @param {any} supabase @param {any} rx
 * @returns {Promise<string[]>}
 */
export async function hausbesuchAnPraxis(supabase, rx) {
  if (!rx?.hausbesuch || !rx.patient_id || !istErgoVerordnung(rx) || !istKassenVerordnung(rx)) return [];
  const [praxis, standort, patient] = await Promise.all([
    supabase.from('profiles').select('street, house_number, zip, plz').eq('id', rx.owner_id).maybeSingle(),
    rx.business_id ? supabase.from('businesses').select('street, house_number, zip').eq('id', rx.business_id).maybeSingle() : { data: null, error: null },
    supabase.from('leads').select('street, plz, behandlungsort').eq('id', rx.patient_id).maybeSingle(),
  ]);
  const fehler = praxis.error || standort.error || patient.error;
  if (fehler) throw fehler;
  if (![praxis.data, standort.data].some((p) => istPraxisAnschrift(p, patient.data))) return [];
  return ['Der Behandlungsort hat dieselbe Anschrift wie die Praxis. Findet die Behandlung am Praxissitz statt, zahlt die Kasse keinen Hausbesuch. Dann bitte den Haken „Hausbesuch“ entfernen.'];
}
