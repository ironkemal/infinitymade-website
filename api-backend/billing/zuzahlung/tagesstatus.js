// Zuzahlungsstatus je Leistungstag — EINE Quelle für Kassendatei, Soll, Beleg und Korrektur (H1/H2, 22.12.2026).
//
// Vorher galt überall `prescriptions.zuzahlung_befreit`. Das setzt ein Trigger nach dem AUSSTELLUNGSTAG
// (db/SCHEMA-RLS.sql, fn_prescriptions_set_befreit). Lief eine Serie über den Jahreswechsel, blieb der ganze
// Fall befreit bzw. pflichtig, obwohl die Befreiung am 31.12. endete oder im Januar neu begann.
//
// Regel (gkv-302, 22.12.2026):
//   • 10 % nach dem Status am Leistungstag, Verordnungsblattgebühr nach dem ersten Behandlungstag
//     (Verträge § 8: Podologie Abs. 2-3, Physio Abs. 2-4, Ergo Abs. 2-3, SSSST Abs. 2-3).
//   • Kennzeichen (Anlage 3 TP5 V21/V22 § 8.1.3) nach den Wechseln in der Folge Ausstellung → Leistungstage:
//     0 = „1“/„3“ · 1 = „4“ (pflichtig → frei) / „5“ (frei → pflichtig) · ab 2 nicht geregelt → anhalten.
//     Dass der Ausstellungstag die Vergleichsbasis ist, ist Auslegung („nach Ausstellung der Verordnung“).
// Ein Frontend-Spiegel (nur Befreiung, ohne Alter) steht in module/zuzahlung-rechnen.js — Paritätstest dort.

import { inBloecken } from '../../lib/praxis-nutzung.js';
import { ersterBehandlungstagAus, isBefreit, isUnter18, kalendertag } from './calculator.js';

/** @typedef {import('./calculator.js').Befreiungsgrund} Befreiungsgrund */

/** @param {string} code @param {string} text */
function fachfehler(code, text) {
  return Object.assign(new Error(text), { status: 422, code });
}

/** @param {string} tag */
const deutsch = (tag) => tag.split('-').reverse().join('.');

/**
 * Hängt jeder Verordnung die geltenden Befreiungsnachweise des Patienten an (`befreiungen`, leer = keine).
 * Wirft bei einem Lesefehler: ohne Nachweise gerechnet wäre der Betrag still falsch.
 * @param {import('@supabase/supabase-js').SupabaseClient<any>} supabase
 * @param {string} tenantId
 * @param {any[] | null | undefined} rxs  Zeilen mit `patient_id`
 */
export async function haengeBefreiungenAn(supabase, tenantId, rxs) {
  const liste = rxs || [];
  const ids = [...new Set(liste.map((r) => r.patient_id).filter(Boolean))];
  const zeilen = await inBloecken(ids, (teil, von, bis) => supabase.from('zuzahlung_befreiung')
    .select('id, patient_id, jahr, befreit_ab, befreit_bis')
    .eq('owner_id', tenantId).is('aufgehoben_am', null).in('patient_id', teil)
    .order('id', { ascending: true }).range(von, bis));
  /** @type {Map<string, any[]>} */
  const jePatient = new Map();
  for (const z of zeilen) {
    const vorhanden = jePatient.get(z.patient_id);
    if (vorhanden) vorhanden.push(z); else jePatient.set(z.patient_id, [z]);
  }
  for (const rx of liste) rx.befreiungen = jePatient.get(rx.patient_id) || [];
}

/**
 * Das Kennzeichen an der Verordnung ist gesetzt, aber kein geltender Nachweis deckt den Ausstellungstag
 * (z. B. nach dem Abrechnen aufgehoben). Es gilt dann nur im Ausstellungsjahr. Ein Nachweis ohne Enddatum
 * erklärt es ebenfalls: SQL liest ihn als unbefristet, § 62 SGB V nur bis Jahresende.
 * @param {any} rx @param {string | null} ausstellung
 */
function nurKennzeichen(rx, ausstellung) {
  return !!rx.zuzahlung_befreit
    && !(ausstellung && isBefreit(rx.befreiungen, Number(ausstellung.slice(0, 4)), ausstellung))
    && !rx.befreiungen.some((/** @type {any} */ b) => b.befreit_bis == null && (!ausstellung || b.befreit_ab <= ausstellung));
}

/**
 * @param {any} rx  mit `befreiungen` (haengeBefreiungenAn), `ausstellungsdatum`, `zuzahlung_befreit`
 * @param {string | Date | null | undefined} geburtsdatum
 * @returns {(tag: string | null) => Befreiungsgrund | null}  null = zuzahlungspflichtig
 */
export function befreiungsgrundJeTag(rx, geburtsdatum) {
  if (!Array.isArray(rx?.befreiungen)) throw new Error('Befreiungsnachweise der Verordnung wurden nicht geladen.');
  const ausstellung = kalendertag(rx.ausstellungsdatum);
  let kennzeichen = false;
  try {
    isBefreit(rx.befreiungen, 0);   // prüft jeden Nachweis, auch wenn später keiner gebraucht wird
    kennzeichen = nurKennzeichen(rx, ausstellung);
  } catch {
    throw fachfehler('BEFREIUNGSNACHWEIS_UNGUELTIG', 'Die Zuzahlungsbefreiung des Patienten hat ungültige Datumsangaben. Bitte die Befreiung in der Patientenakte prüfen.');
  }
  return (tag) => {
    if (!tag) return kennzeichen ? 'verordnung' : null;
    if (isUnter18(geburtsdatum, tag)) return 'unter_18';
    if (isBefreit(rx.befreiungen, Number(tag.slice(0, 4)), tag)) return 'befreiungsausweis';
    return kennzeichen && (!ausstellung || tag.slice(0, 4) === ausstellung.slice(0, 4)) ? 'verordnung' : null;
  };
}

/**
 * Erster Behandlungstag der Verordnung (Stichtag der Blattgebühr). `behandlungsbeginn` zählt mit, wenn er
 * plausibel ist: übernommene Verordnungen begannen im alten Programm, ihre Tage fehlen hier (H2).
 * @param {any} rx @param {Iterable<unknown>} tage @param {string} heute JJJJ-MM-TT
 * @returns {string | null}
 */
export function ersterBehandlungstagDerVerordnung(rx, tage, heute) {
  const beginn = kalendertag(rx?.behandlungsbeginn);
  const ausstellung = kalendertag(rx?.ausstellungsdatum);
  const plausibel = beginn && beginn <= heute && (!ausstellung || beginn >= ausstellung);
  return ersterBehandlungstagAus([plausibel ? beginn : null, ...tage]);
}

/**
 * Hält an, solange Behandlungstage fehlen: der erste Tag entscheidet über 10 € oder 15 €, und eine
 * Verordnung wird erst nach vollständiger Erbringung abgerechnet (Richtlinien-Text § 302; Physio § 18
 * Abs. 11, Ergo Abs. 11, SSSST Abs. 12).
 * @param {any} rx @param {string} erster @param {number} altsystemTage erfasste Tage mit herkunft='altsystem'
 * @param {string} wer
 */
function pruefeVollstaendigeTage(rx, erster, altsystemTage, wer) {
  const beginn = kalendertag(rx.behandlungsbeginn);
  const altsystem = /Aus Altsystem übernommen/.test(String(rx.hinweise || ''));
  if (beginn && beginn < erster) {
    throw fachfehler('BEHANDLUNGSTAGE_FEHLEN', `${wer}: Die Behandlung begann am ${deutsch(beginn)}, erfasst ist sie erst ab ${deutsch(erster)}. `
      + (altsystem
        ? 'Bitte die Tage aus dem Altsystem nachtragen („Aus Altsystem übernommen“). Vom ersten Tag hängt die Verordnungspauschale ab.'
        : 'Bitte die fehlenden Tage nachtragen. Stimmt der Behandlungsbeginn nicht, die Verordnung bearbeiten und speichern — dann wird er neu ermittelt.'));
  }
  const erwartet = Number(/Teilweise im Altsystem erbracht: (\d+)/.exec(String(rx.hinweise || ''))?.[1]) || 0;
  if (altsystemTage < erwartet) {
    throw fachfehler('BEHANDLUNGSTAGE_FEHLEN', `${wer}: Im Altsystem wurden ${erwartet} Einheit(en) erbracht, nachgetragen sind ${altsystemTage}. `
      + 'Bitte die fehlenden Tage nachtragen („Aus Altsystem übernommen“). Vom ersten Tag hängt die Verordnungspauschale ab.');
  }
}

/** @param {any} rx */
const wer = (rx) => `Verordnung ${String(rx.id || '').slice(0, 8)}${rx.patient_name ? ` (${rx.patient_name})` : ''}`;

/**
 * Wird der Patient zwischen den Leistungen 18 und ist nicht jeder Tag ohnehin frei, ist die Zuzahlung ungeklärt.
 * Physio § 8 Abs. 3 / Ergo § 8 Abs. 2: offen, ob ein Kreuz „frei“ auf der Verordnung nach dem 18. Geburtstag weiter gilt.
 * @param {any} rx  mit `befreiungen` (haengeBefreiungenAn)
 * @param {string | null | undefined} geburtsdatum @param {unknown[]} tage erbrachte Leistungen
 * @returns {Error | null}
 */
export function alterswechselFehler(rx, geburtsdatum, tage) {
  const leistungstage = [...new Set(tage.map(kalendertag))].filter((t) => t !== null).sort();
  if (!leistungstage.length || !isUnter18(geburtsdatum, leistungstage[0]) || isUnter18(geburtsdatum, leistungstage[leistungstage.length - 1])) return null;
  const grundAm = befreiungsgrundJeTag(rx, geburtsdatum);
  return leistungstage.every((t) => grundAm(t) !== null) ? null
    : fachfehler('ZUZAHLUNG_ALTERSWECHSEL_OFFEN', `${wer(rx)}: Volljährigkeit zwischen den Leistungen. Bitte die Zuzahlung vor der Abrechnung mit der Krankenkasse klären.`);
}

/**
 * Zuzahlungsangaben für die Kassendatei. Wirft 422, wo die Regeln keine eindeutige Antwort geben.
 * @param {{ rx: any, geburtsdatum?: string | null, tage: unknown[], podo?: boolean, altsystemTage?: number }} p
 * @returns {{ kennzeichen: '1'|'3'|'4'|'5', pauschaleFrei: boolean, freiAm: (tag: string | null) => boolean }}
 */
export function zuzahlungFuerKassendatei({ rx, geburtsdatum = null, tage, podo = false, altsystemTage = 0 }) {
  const grundAm = befreiungsgrundJeTag(rx, geburtsdatum);
  const freiAm = (/** @type {string | null} */ tag) => grundAm(tag) !== null;
  const leistungstage = [...new Set(tage.map(kalendertag))].filter((t) => t !== null).sort();
  const erster = leistungstage[0];
  if (!erster) return { kennzeichen: freiAm(null) ? '1' : '3', pauschaleFrei: freiAm(null), freiAm };

  pruefeVollstaendigeTage(rx, erster, altsystemTage, wer(rx));

  const ausstellung = kalendertag(rx.ausstellungsdatum) || erster;
  const letzter = leistungstage[leistungstage.length - 1];
  if (letzter.slice(0, 4) !== ausstellung.slice(0, 4) && nurKennzeichen(rx, ausstellung)) {
    throw fachfehler('BEFREIUNGSNACHWEIS_FEHLT', `${wer(rx)}: Als befreit gekennzeichnet, aber ohne gültigen Nachweis über den Jahreswechsel. Bitte die Befreiung in der Patientenakte erfassen.`);
  }
  const alterswechsel = podo ? null : alterswechselFehler(rx, geburtsdatum, leistungstage);
  if (alterswechsel) throw alterswechsel;

  const folge = [ausstellung, ...leistungstage].map(freiAm);
  const wechsel = folge.filter((frei, i) => i > 0 && frei !== folge[i - 1]).length;
  if (wechsel > 1) {
    throw fachfehler('ZUZAHLUNG_STATUS_MEHRFACH', `${wer(rx)}: Die Zuzahlungsbefreiung wechselt während der Behandlung mehrmals. Dafür gibt es kein eindeutiges Kennzeichen — bitte mit der Krankenkasse klären.`);
  }
  return {
    kennzeichen: wechsel === 0 ? (folge[0] ? '1' : '3') : (folge[0] ? '5' : '4'),
    pauschaleFrei: freiAm(erster),
    freiAm,
  };
}
