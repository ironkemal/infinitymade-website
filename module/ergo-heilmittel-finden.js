/**
 * Ergotherapie-Heilmittel aus Kürzel, Klartext oder Position finden — eine Stelle für alle Eingabewege.
 *
 * Warum: Hand, Barcode, Textscan und Import müssen „MFB“, „motorisch-funktionell“ und „54102“ gleich
 * verstehen, sonst steht dieselbe Verordnung je nach Weg anders in der Datenbank. Die Art erkennt
 * heilmittelArt() (katalog-regeln.js), hier kommen nur Position und Bezeichnung dazu.
 * Zuerst benutzt: verordnung-import-ergo.js, rezept-barcode.js, rezept-text-scan.js.
 *
 * Im Zweifel null: Zwei Heilmittel in einem Text oder ein fremdes Wort daneben entscheidet der Mensch.
 */

import { heilmittelArt } from './katalog-regeln.js?v=20261230pp1';
import { ERGO_GKV_KATALOG, ergoPosition } from './ergo-logo-gkv-katalog.js?v=20261228m3';

/** Parallel- und Gruppenbehandlung: verordnungsfähig, aber keine Karte im Leistungskatalog (Titel wie ergo_positions.js). */
const MEHRERE = {
  X4205: 'Motorisch-funktionelle Behandlung: Parallelbehandlung (2 Patienten) 45 Min',
  X4206: 'Sensomotorisch-perzeptive Behandlung: Parallelbehandlung (2 Patienten) 60 Min',
  X4207: 'Ergoth. Hirnleistungstraining: Parallelbehandlung (2 Patienten) 45 Min',
  X4208: 'Psychisch-funktionelle Behandlung: Parallelbehandlung (2 Patienten) 75 Min',
  X4209: 'Motorisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) 45 Min',
  X4210: 'Sensomotorisch-perzeptive Behandlung: Gruppenbehandlung (3-6 Patienten) 60 Min',
  X4211: 'Ergoth. Hirnleistungstraining: Gruppenbehandlung (3-6 Patienten) 60 Min',
  X4212: 'Psychisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) 105 Min',
};

/** @type {Record<string, string>} */
const TITEL = { ...Object.fromEntries(ERGO_GKV_KATALOG.map(e => [e.code, e.title])), ...MEHRERE };

/** Position je Art: einzeln, Integration, parallel, Gruppe. */
const POSITIONEN = /** @type {Record<string, Record<string, string>>} */ ({
  MFB: { einzeln: 'X4102', integration: 'X4107', parallel: 'X4205', gruppe: 'X4209' },
  SPB: { einzeln: 'X4103', integration: 'X4108', parallel: 'X4206', gruppe: 'X4210' },
  HLT: { einzeln: 'X4104', integration: 'X4112', parallel: 'X4207', gruppe: 'X4211' },
  PFB: { einzeln: 'X4105', integration: 'X4109', parallel: 'X4208', gruppe: 'X4212' },
  THERMO: { einzeln: 'X4301' },
  ANALYSE: { einzeln: 'X4002' },
});

/** Was neben dem Heilmittel stehen darf, ohne ein zweites zu meinen. */
const BEIWORT = /^(?:[\s\d().:×x–-]|einzel\w*|behandlung\w*|therapie|training\w*|integration\w*|parallel\w*|gruppe\w*|orientierte?|ergoth\w*|min(?:uten)?|einheiten|patienten)*$/i;

/** @typedef {{ code: string, titel: string, bezeichnung: string, art: string | null }} ErgoHeilmittel */

/** @param {string} code @returns {ErgoHeilmittel | null} */
function treffer(code) {
  const titel = TITEL[code];
  // Schreibweise der Handeingabe (katalog-suche.js): „X4102 – Titel“.
  return titel ? { code, titel, bezeichnung: `${code} – ${titel}`, art: heilmittelArt(code, '') } : null;
}

/**
 * @param {unknown} roh
 * @returns {ErgoHeilmittel | null}  null = nicht eindeutig ein Ergotherapie-Heilmittel
 */
export function ergoHeilmittelFinden(roh) {
  const s = String(roh ?? '').trim();
  if (!s) return null;
  const kopf = /^([\dX]\d{4})(?!\d)/i.exec(s);
  if (kopf) {
    const code = ergoPosition(kopf[1]);
    return code ? treffer(code) : null;
  }
  const genau = Object.keys(TITEL).find(code => TITEL[code].toLowerCase() === s.toLowerCase());
  if (genau) return treffer(genau);

  /** @type {Set<string>} */
  const arten = new Set();
  for (const teil of s.split(/[+,;&]|\bund\b|\bmit\b/i)) {
    const inTeil = new Set(teil.split('/').map(t => heilmittelArt('', t)).filter(Boolean));
    if (!inTeil.size) { const art = heilmittelArt('', teil); if (art) inTeil.add(art); }
    if (!inTeil.size && !BEIWORT.test(teil)) return null;
    for (const art of inTeil) arten.add(String(art));
  }
  if (arten.size !== 1) return null;
  const form = /gruppe/i.test(s) ? 'gruppe' : /parallel/i.test(s) ? 'parallel' : /integration|\b120\b/i.test(s) ? 'integration' : 'einzeln';
  // Die neuropsychologisch orientierte Behandlung gibt es nur einzeln.
  if (/neuropsycholog/i.test(s) && (form === 'gruppe' || form === 'parallel')) return null;
  const code = POSITIONEN[[...arten][0]]?.[form];
  return code ? treffer(code) : null;
}

/** Arten, die auf Muster 13 als vorrangiges Heilmittel stehen. */
export const ERGO_VORRANGIG = ['MFB', 'SPB', 'HLT', 'PFB'];

/** Einheitlicher Text für das Feld „Heilmittel“ einer Blankoverordnung, auf jedem Eingabeweg. */
export const BLANKO_TEXT = 'Blankoverordnung';
