// Zentrale Preis- und Zuzahlungsauflösung für alle Abrechnungswege.
//
// Warum es diese Datei gibt (Aufgabe 2 der Loop-Liste "Kassieren"):
// Vorher holten die gedruckte Patientenrechnung und die §302-Datei an die Kasse
// ihre Beträge auf getrennten Wegen — die Druckrouten fragten `heilmittel_tarif`
// gar nicht ab, die §302-Route schon. Ein geänderter Tarif in der DB liess beide
// auseinanderlaufen: der Patient bekam eine Rechnung über einen anderen Betrag,
// als die Kasse gemeldet bekam. Ab jetzt ruft jeder Weg `resolvePreis()`.
//
// Entscheidung Melih, 10.08.2026: Der Katalog gewinnt.
//
// 13.09.2026 (gkv-302-Review, O-96): `heilmittel_tarif` als Preis-Override
// ENTFERNT. Der Code widersprach der eigenen Entscheidung oben — ein DB-Tarif
// übersteuerte den Katalogpreis, sobald einer vorlag, und lag praktisch immer
// vor (16 Bundesländer × alle Positionen geseedet). Grund für die Entfernung,
// nicht nur Aufräumen: Anlage 2 zum Vertrag § 125 Abs. 1 SGB V Physiotherapie
// kennt KEINE Bundesland-Dimension — bundesweit ein einziger "Preis in Euro"
// (Lesefassung gültig ab 01.01.2026, Teil A; der Begriff "Bundesland" kommt im
// gesamten Dokument nicht vor). Die Tabelle trug seit ihrer Erzeugung
// (26.05.2026, `seed_tarifs.js`) für alle 16 Länder denselben Wert — keine
// echte Regionalisierung, nur eine zweite Kopie desselben Preises.
// `gueltig_bis` stand dabei unbefristet (NULL) und die Seed-Datei lief nie
// wieder — das nächste reale Preisfenster (frühestens 01.01.2027, Anlage 2
// Teil B (7)/(9)) hätte die DB-Zeile NICHT verdrängt: die §302-Datei hätte
// weiter den 2026er-Preis getragen, still, ohne Fehler. Die automatische
// GKV-Preisprüfung (Ops-Karte #213, preise_autoupdate.mjs) hatte Physio
// deshalb schon vorsorglich auf `autoWrite:false` stehen — mit dieser
// Entfernung kann sie wieder scharf geschaltet werden.
//
// Die Zuzahlung kommt IMMER aus dem Katalog bzw. aus der 10-%-Regel — nie aus
// dem Ja/Nein-Feld `zuzahlung_pflicht`, das die exakten veröffentlichten Beträge
// verlor (Podologie 78010 = 3,52 €, nicht "irgendwie 10 %").
//
// Quellen der Preise:
//   Podologie → billing/codes/podologie_positions.js  (GKV Anlage 2, zwei Preisfenster)
//   Physio    → billing/codes/physio_positions.js     (Bundesvertrag §125)
//   Ergo      → billing/codes/ergo_positions.js       (Bundesvertrag §125, Anlage 2)
//               billing/codes/ergo-125a.js            (Bundesvertrag §125a Blankoverordnung, Anlage 2)
//   Logopädie → billing/codes/logo_positions.js       (Bundesvertrag §125 SSSST, Anlage 2)
// Welche Liste gilt, entscheidet billing/codes/fachbereich.js. Ein unbekannter Bereich ist ein
// Fehler, er wird nie still mit Physio-Preisen gerechnet.

import { fachbereichKanon, findeBereichPosition } from '../codes/fachbereich.js';
import { pruefeErgoSperre } from '../codes/ergo-125a.js';
import { findPodologiePosition, istPodologiePositionZulaessigFuerVerordnung } from '../codes/podologie_positions.js';
import { resolvePositionZuzahlung } from '../zuzahlung/calculator.js';
import { istStichtag } from '../../lib/berlin-tag.js';
import { BG_TARIF_FEHLT_TEXT } from '../../lib/ergo-bg.js';

/** @param {unknown} n */
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** @typedef {Error & { status?: number, code?: string }} PreisError */

/**
 * Löst Preis und Zuzahlung einer Position für ein Leistungsdatum auf.
 *
 * @param {object}  [opts]
 * @param {string | null} [opts.bereich]  jede Schreibweise aus fachbereich.js; leer oder 'praxis' = Physio
 * @param {string}  opts.code             gespeicherter Code ('X0501' oder '78010')
 * @param {string|null} [opts.datum=null] Leistungsdatum ISO. Ohne Angabe: heute bzw.
 *                                        aktuellstes Preisfenster.
 * @param {string|null} [opts.verordnungsdatum=null] Ausstellungsdatum ISO (Podologie § 3a/§ 3b
 *                                        Nagelspangen-Systemwechsel zum 01.10.2025).
 * @param {string}  [opts.abrechnungscode] Standard je Bereich: 22 Physio, 26 Ergo, 23 Logopädie
 * @param {boolean} [opts.abrechnung=false]
 * @param {boolean | null} [opts.blanko=false]  Blankoverordnung (`prescriptions.is_blanko`); wirkt nur in der Ergotherapie
 * @param {string | null} [opts.rezeptart=null] Verordnungsart (`bg` sperrt in der Ergotherapie den § 125-Kassenpreis)
 * @param {number | null} [opts.betrag_eur=null]  freier Betrag für Positionen ohne Festpreis (temporäre Schiene)
 *
 * @returns {{
 *   preis_eur: number, zuzahlung_eur: number, position_frei: boolean,
 *   gefunden: boolean, quelle: string, ausserhalb_preisfenster: boolean,
 *   verordnungssystem_passt: boolean,
 *   katalogPosition: object|null
 * }}
 */
export function resolvePreis({
  bereich,
  code,
  datum = null,
  verordnungsdatum = null,
  abrechnungscode,
  abrechnung = false,
  blanko = false,
  rezeptart = null,
  betrag_eur = null,
} = /** @type {{ code: string }} */ ({})) {
  if (abrechnung && !istStichtag(datum)) {
    /** @type {PreisError} */
    const error = new Error('Für die Abrechnung ist ein gültiges Leistungsdatum erforderlich.');
    error.status = 422;
    error.code = 'PREIS_LEISTUNGSDATUM_UNGUELTIG';
    throw error;
  }
  const fachbereich = fachbereichKanon(bereich) || (['', 'praxis'].includes(String(bereich ?? '').trim().toLowerCase()) ? 'physio' : null);
  if (!fachbereich) {
    /** @type {PreisError} */
    const error = new Error(`Für den Bereich „${bereich}“ gibt es keine Preisliste.`);
    error.status = 422;
    error.code = 'PREIS_BEREICH_UNBEKANNT';
    throw error;
  }
  const istPodologie = fachbereich === 'podo';
  if (fachbereich === 'ergo' && String(rezeptart ?? '').trim().toLowerCase() === 'bg') {
    /** @type {PreisError} */
    const error = new Error(BG_TARIF_FEHLT_TEXT);
    error.status = 422;
    error.code = 'PREIS_DGUV_FEHLT';
    throw error;
  }

  // 1. Katalogposition — Preisfenster richtet sich immer nach dem Leistungs-/Behandlungsdatum.
  const katalogPosition = fachbereich === 'podo'
    ? findPodologiePosition(code, datum || undefined)
    : findeBereichPosition(fachbereich, code, abrechnungscode, datum);
  if (fachbereich === 'ergo') pruefeErgoSperre({ position: katalogPosition, blanko });

  if (abrechnung && (!katalogPosition || ('ausserhalb_preisfenster' in katalogPosition && katalogPosition.ausserhalb_preisfenster))) {
    /** @type {PreisError} */
    const error = new Error('Für diese Leistung liegt am Leistungsdatum kein gültiger Vertragspreis vor.');
    error.status = 422;
    error.code = !katalogPosition ? 'PREIS_POSITION_UNBEKANNT' : 'PREIS_FENSTER_FEHLT';
    throw error;
  }
  const verordnungssystem_passt = !(
    istPodologie &&
    katalogPosition &&
    verordnungsdatum &&
    istStichtag(verordnungsdatum) &&
    !istPodologiePositionZulaessigFuerVerordnung(/** @type {any} */ (katalogPosition), verordnungsdatum)
  );
  if (abrechnung && !verordnungssystem_passt) {
    /** @type {PreisError} */
    const error = new Error(
      `Positionsnummer ${code} ist für das Verordnungsdatum ${verordnungsdatum} nicht zulässig ` +
      '(Podologie-Vertrag § 3a/§ 3b: Nagelspangen-Systemwechsel zum 01.10.2025).'
    );
    error.status = 422;
    error.code = 'PREIS_POSITION_VERORDNUNGSDATUM';
    throw error;
  }
  if (abrechnung && !istPodologie && /^\d{5}$/.test(String(code))
      && katalogPosition && 'positionsnummer' in katalogPosition
      && katalogPosition.positionsnummer !== String(code)) {
    /** @type {PreisError} */
    const error = new Error('Positionsnummer passt nicht zur abrechnenden Leistungserbringergruppe.');
    error.status = 422;
    error.code = 'PREIS_POSITION_FALSCHE_LE_GRUPPE';
    throw error;
  }

  // Schienen in der Ergotherapie haben laut Anlage 2 keinen festen Preis. 0 € wäre eine falsche
  // Rechnung, deshalb auch in der Vorschau ein Fehler, solange kein Betrag > 0 mitgegeben wird.
  let preis_eur;
  let quelle;
  if (katalogPosition && katalogPosition.preis == null) {
    const frei = betrag_eur != null ? Number(betrag_eur) : NaN;
    if (!Number.isFinite(frei) || frei <= 0) {
      /** @type {PreisError} */
      const error = new Error(
        katalogPosition.kat === 'Schiene'
          ? `Für die temporäre Schiene (${code}) fehlt der Betrag (muss größer als 0,00 € sein). Bitte den Betrag in der Verordnung eintragen.`
          : `Für die Position ${code} ist im Vertrag kein fester Preis hinterlegt.`
      );
      error.status = 422;
      error.code = 'PREIS_NICHT_FESTGELEGT';
      throw error;
    }
    preis_eur = r2(frei);
    quelle = 'eingabe';
  } else {
    preis_eur = r2(katalogPosition?.preis ?? 0);
    quelle = katalogPosition ? 'katalog' : 'unbekannt';
  }

  // 2. Zuzahlung — immer über den Katalog. Zuzahlungsfreie Positionen
  //    bleiben frei; der veröffentlichte exakte Betrag gilt, solange die
  //    Position gefunden wurde. Nur wenn sie es NICHT wurde (gefunden:false),
  //    greift in resolvePositionZuzahlung() das gesetzliche Netz: 10 % des
  //    Preises (§ 61 SGB V) — kein Übersteuerungsfall mehr, sondern der einzig
  //    verbliebene "kein Katalogeintrag"-Fall (billing/zuzahlung/calculator.js).
  const basis = resolvePositionZuzahlung(katalogPosition, preis_eur);
  const zuzahlung_eur = basis.zuzahlungUnit;

  return {
    preis_eur,
    zuzahlung_eur,
    position_frei: basis.positionFrei,
    gefunden: basis.gefunden,
    quelle,
    ausserhalb_preisfenster: !!(katalogPosition && 'ausserhalb_preisfenster' in katalogPosition && katalogPosition.ausserhalb_preisfenster),
    verordnungssystem_passt,
    katalogPosition: katalogPosition || null,
  };
}
