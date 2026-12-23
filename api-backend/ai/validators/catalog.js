// Catalog loader — lazy reads JSON files once at module load.
//
// heilmittel-catalog.json   → built from KBV Diagnoseliste (build-catalog.py)
// diagnosegruppen.json      → hand-curated Höchstmenge/frequency per DG

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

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
 * @param {object} obj
 * @param {string} key
 * @returns {boolean}
 */
function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * Lookup an ICD-10 code in a catalog map (`lhb_bvb` or `blanko_physio_shoulder`).
 * Matches exact key first, then asterisk partner (`G73.6` <-> `G73.6*`),
 * 4-char subcategory wildcards (`XXX.Y-`), 3-char category wildcards (`XXX.-`),
 * and the inclusive `C00-C97` oncology range when present.
 * @param {Record<string, any> | null | undefined} entries
 * @param {unknown} icd
 * @returns {any}
 */
function lookupCatalogEntry(entries, icd) {
  if (!entries || typeof icd !== 'string') return null;
  const raw = icd.trim().toUpperCase().replace(/\s+-$/, '-');
  if (!raw) return null;

  if (hasOwn(entries, raw)) return entries[raw];

  const base = raw.endsWith('*') ? raw.slice(0, -1) : raw;
  if (raw.endsWith('*') && hasOwn(entries, base)) return entries[base];
  if (!raw.endsWith('*') && hasOwn(entries, `${base}*`)) return entries[`${base}*`];

  if (/^[A-Z]\d{2}\.\d/.test(base)) {
    const subKey = `${base.slice(0, 5)}-`;
    if (hasOwn(entries, subKey)) return entries[subKey];
  }

  if (/^[A-Z]\d{2}(?:\.|$)/.test(base)) {
    const catKey = `${base.slice(0, 3)}.-`;
    if (hasOwn(entries, catKey)) return entries[catKey];
  }

  const cRangeMatch = base.match(/^C(\d{2})(?:\.|$)/);
  if (cRangeMatch && hasOwn(entries, 'C00-C97')) {
    const num = Number(cRangeMatch[1]);
    if (num >= 0 && num <= 97) return entries['C00-C97'];
  }

  return null;
}

/**
 * Lookup ICD-10 in LHB/BVB index. Returns entry or null.
 * Diagnosen, die erst zu einem Stichtag auf die Liste kommen, gelten nur für ab dann ausgestellte Verordnungen.
 * @param {unknown} icd
 * @param {unknown} [ausstellungsdatum] JJJJ-MM-TT; ohne Datum gilt nur der bisherige Listenstand
 * @returns {Record<string, any> | null}
 */
export function lookupLhbBvb(icd, ausstellungsdatum) {
  const neu = heilmittelCatalog.lhb_bvb_kuenftig;
  const tag = typeof ausstellungsdatum === 'string' ? ausstellungsdatum.slice(0, 10) : '';
  if (neu && /^\d{4}-\d{2}-\d{2}$/.test(tag) && tag >= neu.gueltig_ab) {
    const treffer = lookupCatalogEntry(neu.eintraege, icd);
    if (treffer) return treffer;
  }
  return lookupCatalogEntry(heilmittelCatalog.lhb_bvb, icd);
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
