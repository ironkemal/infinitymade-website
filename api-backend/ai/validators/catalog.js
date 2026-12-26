// Catalog loader — lazy reads JSON files once at module load.
//
// heilmittel-catalog.json   → built from KBV Diagnoseliste (build-catalog.py)
// diagnosegruppen.json      → hand-curated Höchstmenge/frequency per DG

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { lhbEintrag, lookupCatalogEntry } from './katalogRules.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * @param {string} name
 * @returns {any}
 */
function loadJson(name) {
  return JSON.parse(readFileSync(join(__dirname, name), 'utf-8'));
}

export const heilmittelCatalog = loadJson('heilmittel-catalog.json');
export const diagnosegruppen = loadJson('diagnosegruppen.json');

/**
 * Logopädie: ein Code ohne Punkt („F801“) wird für die Listensuche wie „F80.1“ gelesen.
 * Andere Bereiche bleiben unverändert.
 * @param {unknown} icd
 * @param {unknown} diagnosegruppe
 * @returns {unknown}
 */
export function icdFuerListe(icd, diagnosegruppe) {
  if (typeof icd !== 'string' || !/^\s*(?:ST[1-4]|SP[1-6]|RE[12]|SF|SC)\b/i.test(String(diagnosegruppe || ''))) return icd;
  return icd.trim().replace(/^([A-Z]\d{2})(\d{1,2})(?![\d.])/i, '$1.$2');
}

/**
 * Lookup ICD-10 in LHB/BVB index. Returns entry or null.
 * Diagnosen, die erst zu einem Stichtag auf die Liste kommen, gelten nur für ab dann ausgestellte Verordnungen.
 * @param {unknown} icd
 * @param {unknown} [ausstellungsdatum] JJJJ-MM-TT; ohne Datum gilt nur der bisherige Listenstand
 * @returns {Record<string, any> | null}
 */
export function lookupLhbBvb(icd, ausstellungsdatum) {
  return lhbEintrag(heilmittelCatalog, icd, ausstellungsdatum);
}

/**
 * Lookup ICD-10 in Blanko physio shoulder index. Returns entry or null.
 * @param {unknown} icd
 * @returns {Record<string, any> | null}
 */
export function lookupBlankoShoulder(icd) {
  return lookupCatalogEntry(heilmittelCatalog.blanko_physio_shoulder, icd);
}

/**
 * Resolve Diagnosegruppe metadata.
 * Accepts e.g. "WS2", "EX", "ZN1", "SB1", "SB 1", "SP4", "DF", "DF-a", "UI1".
 * Normalizes whitespace and strips trailing -a/-b/-c suffix before lookup.
 * Searches physio, podologie (skipping _-prefixed meta keys), ergo, and logo.
 * Returns hoechstmenge/orientierende_menge/frequency_hint or null.
 * @param {string | null | undefined} dg
 * @returns {Record<string, any> | null}
 */
export function getDiagnosegruppe(dg) {
  if (!dg) return null;
  // Leerzeichen normalisieren ("SB 1" -> "SB1") und Suffix -a/-b/-c abschneiden (z. B. DF-a -> DF)
  const key = dg.trim().replace(/\s+/g, '').replace(/-[abc]$/i, '');
  if (!key || key.startsWith('_')) return null;
  const bereiche = [
    diagnosegruppen.physio,
    diagnosegruppen.podologie,
    diagnosegruppen.ergo,
    diagnosegruppen.logo,
  ];
  for (const bereich of bereiche) {
    if (bereich && Object.prototype.hasOwnProperty.call(bereich, key)) {
      return bereich[key];
    }
  }
  return null;
}

/**
 * Eingabe auf den Gruppenschlüssel bringen: „sb1 a“, „SB1-a“, „SB 1“ -> „SB1“.
 * @param {unknown} dg
 * @returns {string}
 */
export function dgSchluessel(dg) {
  return String(dg ?? '').trim().replace(/(?:[\s-]+|(?<=\d))[abc]$/i, '').replace(/\s+/g, '').toUpperCase();
}

/**
 * Physio- oder Ergo-Verordnung? Der genannte Fachbereich entscheidet, ohne ihn die Diagnosegruppe.
 * @param {{ therapie_bereich?: string | null, diagnosegruppe?: string | null }} rezept
 * @returns {boolean}
 */
export function istPhysioOderErgo({ therapie_bereich: bereich, diagnosegruppe }) {
  if (bereich) return /^(physio|ergo)/i.test(bereich);
  const dg = dgSchluessel(diagnosegruppe);
  return [diagnosegruppen.physio, diagnosegruppen.ergo].some((gruppen) => Object.prototype.hasOwnProperty.call(gruppen, dg));
}

/**
 * Sektor, dem eine Diagnosegruppe allein gehört (Ergotherapie, Logopädie), sonst null.
 * @param {unknown} dg
 * @returns {'ergotherapie' | 'logopaedie' | null}
 */
export function sektorDerGruppe(dg) {
  const code = dgSchluessel(dg);
  if (Object.prototype.hasOwnProperty.call(diagnosegruppen.ergo, code)) return 'ergotherapie';
  return Object.prototype.hasOwnProperty.call(diagnosegruppen.logo, code) ? 'logopaedie' : null;
}

/**
 * Katalogeintrag mit abgebildetem Heilmittelkatalog (Ergotherapie, Logopädie), sonst null.
 * Ein anderer genannter Fachbereich bekommt keinen Eintrag.
 * @param {string | null | undefined} dg
 * @param {string | null | undefined} [therapieBereich]
 * @returns {{ code: string, gruppe: Record<string, any> } | null}
 */
export function getKatalogGruppe(dg, therapieBereich) {
  const code = dgSchluessel(dg);
  const gruppe = getDiagnosegruppe(code);
  const sektor = sektorDerGruppe(code);
  if (!gruppe || !sektor) return null;
  if (therapieBereich && !(sektor === 'ergotherapie' ? /^ergo/i : /^(?:stimme|logo)/i).test(therapieBereich)) return null;
  return { code, gruppe };
}

/**
 * Returns the ICD-rule map for all Podologie Diagnosegruppen.
 * Keys with leading _ are metadata and excluded.
 * Shape: { DF: {...}, NF: {...}, QF: {...}, UI1: {...}, UI2: {...} }
 * @returns {Record<string, any>}
 */
export function getIcdDgRules() {
  const podo = diagnosegruppen.podologie || {};
  return Object.fromEntries(
    Object.entries(podo).filter(([k]) => !k.startsWith('_'))
  );
}

export const BLANKO_AMPEL = diagnosegruppen.blanko_ampel;
/**
 * Zusatzvergütung der Physio-Blankoverordnung für den Behandlungstag (§ 125a-Vertrag, Anlage 2).
 * @param {string} tag JJJJ-MM-TT
 * @returns {{ ab: string, physiotherapeutische_diagnostik: number, bedarfsdiagnostik: number, mehraufwandspauschale?: number }}
 */
export function blankoVerguetungFuer(tag) {
  const fenster = diagnosegruppen.blanko_verguetung_eur.fenster;
  return [...fenster].reverse().find((/** @type {{ ab: string }} */ f) => f.ab <= tag) || fenster[0];
}
