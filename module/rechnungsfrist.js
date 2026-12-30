/**
 * Bis wann muss die Rechnung einer Kassenverordnung bei der Annahmestelle eingegangen sein?
 *
 * Verträge nach § 125 SGB V, jeweils § 18 Abs. 5 (Ergotherapie, Logopädie, Physiotherapie, Podologie, gleicher Wortlaut):
 * 9 Kalendermonate, gerechnet vom Ende des Monats, in dem die Leistungen abgeschlossen wurden. Es zählt der Eingang der
 * Rechnung, danach zahlt die Kasse nicht mehr. Bis 28.12.2026 rechneten Akte und Überblick 274 Tage ab Beginn.
 */
import { datumDe } from './datum.js?v=20261001a';
import { istKassenVerordnung } from './ergo-gueltigkeit.js?v=20261230of3';
import { altsystemLetzterTag } from './sitzung-abgleich.js?v=20261230of3';
import { kalendertag } from './zuzahlung-rechnen.js?v=20261230of3';

/** So viele Tage vorher melden sich Akte und Überblick. */
export const RECHNUNG_VORLAUF = 60;

/** Letzter Tag für den Rechnungseingang. Zuerst benutzt: `rechnungsfrist()`. @param {unknown} letzteBehandlung @returns {string | null} JJJJ-MM-TT */
export function rechnungBis(letzteBehandlung) {
  const tag = kalendertag(letzteBehandlung);
  if (!tag) return null;
  const [jahr, monat] = tag.split('-').map(Number);
  return new Date(Date.UTC(jahr, monat + 9, 0)).toISOString().slice(0, 10);
}

/** Spätester Tag einer Liste. @param {Iterable<unknown>} daten @returns {string | null} */
export function letzterTag(daten) {
  /** @type {string | null} */
  let letzter = null;
  for (const d of daten || []) {
    const t = kalendertag(d);
    if (t && (letzter === null || t > letzter)) letzter = t;
  }
  return letzter;
}

/** Noch keine Rechnung gestellt? Für Absetzungen und Nachforderungen gelten andere Fristen. @param {Record<string, any>} rx */
export const rechnungOffen = (rx) => istKassenVerordnung(rx) && !rx.extern_abgerechnet_am && ['', 'bereit'].includes(rx.abrechnung_status || '');

/**
 * Rechnungsfrist einer Verordnung ohne Rechnung. Bei laufender Behandlung zählt die letzte erbrachte Einheit: Kommt der
 * Patient nicht mehr, war sie der Abschluss. Zuerst benutzt: verordnung-gueltigkeit.js `fristHinweise()`.
 * @param {Record<string, any>} rx  rezeptart, abrechnung_status, extern_abgerechnet_am, hinweise
 * @param {{ letzte?: unknown, beginn?: unknown, heute: string }} o  letzte erbrachte Einheit; null = geladen, keine da;
 *   undefined = nicht ladbar, dann ist auch der letzte Tag im alten Programm nur ein Mindeststand
 * @returns {{ bis: string, tage: number, gesamt: number, unsicher: boolean } | null}  unsicher: Die letzte Einheit ist unbekannt, die Frist kann später enden.
 */
export function rechnungsfrist(rx, { letzte, beginn, heute }) {
  if (!rechnungOffen(rx)) return null;
  const letzter = letzterTag([letzte, altsystemLetzterTag(rx)]);
  const ab = letzter || kalendertag(beginn);
  const bis = rechnungBis(ab);
  if (!ab || !bis) return null;
  const tage = (/** @type {string} */ von) => Math.round((Date.parse(bis) - Date.parse(von)) / 86400000);
  return { bis, tage: tage(kalendertag(heute) || heute), gesamt: tage(ab), unsicher: !letzter || letzte === undefined };
}

/**
 * Satz zur Frist. Zuerst benutzt: verordnung-gueltigkeit.js `fristHinweise()`.
 * @param {{ bis: string, tage: number, unsicher?: boolean }} f
 */
export function rechnungsfristSatz({ bis, tage, unsicher = false }) {
  if (unsicher && tage <= RECHNUNG_VORLAUF) return `Rechnungsfrist prüfen: Sie endet frühestens am ${datumDe(bis)}. Maßgeblich ist die letzte Behandlung, sie ist hier nicht bekannt.`;
  if (tage < 0) return `Rechnungsfrist am ${datumDe(bis)} abgelaufen. Ohne frühere Einreichung zahlt die Kasse nicht mehr.`;
  return `Rechnung bis spätestens ${datumDe(bis)} (Eingang bei der Annahmestelle).`;
}

/** Hinweis je Zeile der Abrechnungsliste. Zuerst benutzt: abrechnung-auswahl.js. @param {Iterable<unknown>} tage erbrachte Einheiten @param {string} heute @returns {{ art: 'info' | 'warn', text: string }[]} */
export function rechnungsfristZeile(tage, heute) {
  const f = rechnungsfrist({}, { letzte: letzterTag(tage), heute });
  return f ? [{ art: f.tage <= RECHNUNG_VORLAUF ? 'warn' : 'info', text: rechnungsfristSatz(f) }] : [];
}
