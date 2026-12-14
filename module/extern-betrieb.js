/**
 * extern-betrieb.js — Parallelbetrieb mit einem anderen Abrechnungssystem (THEORG o. ä.), Migration 0181.
 *
 * Eine Stelle, die der Oberfläche sagt: Wird die Kassenabrechnung bzw. die Zuzahlung woanders gemacht?
 * Sie blendet nur aus. Durchgesetzt wird im Backend (billing/utils/extern-betrieb.js) und in der Datenbank.
 *
 * Gelesen wird bei jedem Aufruf aus dem Profil des Inhabers: Nach dem Speichern der Einstellung gilt der neue Wert
 * sofort, ohne einen zweiten Zwischenspeicher, der veralten kann.
 */

/** @type {() => { kassenabrechnung_extern?: boolean | null, zuzahlung_kasse?: string | null } | null | undefined} */
let inhaberProfil = () => null;

/** @param {typeof inhaberProfil} hole  liefert das Profil des INHABERS, auch wenn ein Mitarbeiter angemeldet ist */
export function initExternBetrieb(hole) { inhaberProfil = hole; }

export function kasseExtern() { return inhaberProfil()?.kassenabrechnung_extern === true; }
export function zuzahlungExtern() { return inhaberProfil()?.zuzahlung_kasse === 'extern'; }

export const TEXT_ZUZAHLUNG_EXTERN = 'Die Zuzahlung wird laut Einstellung in THEORG / einem anderen System kassiert.';
export const TEXT_KASSE_EXTERN = 'Die Kassenabrechnung läuft laut Einstellung in THEORG / einem anderen System.';

/** Arbeitslisten zeigen keine extern abgerechneten Verordnungen. @param {any} abfrage supabase-Abfrage auf prescriptions */
export function ohneExternAbgerechnete(abfrage) { return abfrage.is('extern_abgerechnet_am', null); }

/**
 * Was zeigt die Verordnung als Status? „extern abgerechnet“ steht über beiden Statusachsen: kein eigener Statuswert,
 * denn unbekannte Werte gelten in der Abrechnung als einreichbar.
 * @param {{ extern_abgerechnet_am?: string | null } | null | undefined} rx @param {string} status
 */
export function anzeigeStatus(rx, status) { return rx?.extern_abgerechnet_am ? 'extern_abgerechnet' : status; }
