/**
 * heilmittel-fristen.js — Fristen rund um die Heilmittelverordnung.
 *
 * Warum eine eigene Datei
 * ───────────────────────
 * Die Frist stand als nackte Zahl im Speicherpfad der Muster-13-Maske
 * (`14 : 84`). 84 Tage hat keine Quelle — weder in der Heilmittel-Richtlinie
 * noch in einer der Anlagen 3. Damit die Zahl nicht ein zweites Mal
 * unbelegt irgendwo auftaucht, steht sie ab jetzt an genau einer Stelle,
 * mit dem Paragrafen daneben.
 *
 * Quelle
 * ──────
 * [Q] HeilM-RL i. d. F. vom 15.05.2025 (iK 05.08.2025), § 15 „Beginn der
 *     Heilmittelbehandlung":
 *       (1) 1Die Behandlung hat innerhalb von 28 Kalendertagen nach
 *           Verordnung zu beginnen. 2Liegt ein dringlicher Behandlungsbedarf
 *           vor, hat die Behandlung spätestens innerhalb von 14 Kalendertagen
 *           zu beginnen. 3Dies ist auf der Verordnung kenntlich zu machen.
 *       (2) Kann die Heilmittelbehandlung in den genannten Zeiträumen nach
 *           Absatz 1 nicht aufgenommen werden, verliert die Verordnung ihre
 *           Gültigkeit.
 *     Datei: `wissensbank/gemeinsam/heilmittel-richtlinie/HeilM-RL_2025-05-15_iK-2025-08-05.txt:678-682`
 *
 * § 15 steht im allgemeinen Teil der Richtlinie („Grundsätze der
 * Heilmittelverordnung") und gilt deshalb für ALLE Fachbereiche — Physio,
 * Ergo, Logopädie, Podologie, Ernährungstherapie. Die Anlage 3 Podologie
 * (16.06.2025, Abschnitt 3 e) wiederholt ihn nur wortgleich.
 *
 * Entlassmanagement (28.12.2026)
 * ──────────────────────────────
 * [Q] HeilM-RL § 16a Abs. 3, gleiche Datei ab Zeile 736 (unverändert in der Fassung ab 01.01.2027):
 *       1Die Heilmittelbehandlung aus der Verordnung nach Absatz 1 muss abweichend von § 15
 *       innerhalb von sieben Kalendertagen nach der Entlassung […] aufgenommen werden und […]
 *       innerhalb von zwölf Kalendertagen nach der Entlassung abgeschlossen sein. 2Die nicht
 *       […] in Anspruch genommenen Behandlungseinheiten verfallen.
 * Beide Fristen zählen ab der Entlassung, nicht ab der Ausstellung; „dringlich" ändert nichts.
 * Zählweise wie im Abrechnungsriegel `api-backend/billing/dta/physio-verfahren.js`.
 *
 * Was diese Datei NICHT abbildet
 * ──────────────────────────────
 * § 16 Absatz 4: wird die Behandlung länger als 14 Kalendertage ohne
 * angemessene Begründung unterbrochen, verliert die Verordnung ebenfalls ihre
 * Gültigkeit. Das ist keine Frist ab Ausstellung, sondern eine laufende
 * Bedingung während der Serie — sie gehört an die Terminkette, nicht hierher
 * (Reform S1.9: `module/frequenz-pruefung.js`, dort mit den Podologie-
 * spezifischen Einschränkungen aus dem FAK Nr. 11).
 */

import { alsBerlinDatum } from './berlin-datum.js';

/** [Q] § 15 Abs. 1 Satz 1 und 2 — Kalendertage ab Verordnungsdatum. */
export const BEHANDLUNGSBEGINN_TAGE = { dringend: 14, normal: 28 };

/** [Q] § 16a Abs. 3 — Kalendertage ab Entlassung aus dem Krankenhaus. */
export const ENTLASS_TAGE = { beginn: 7, abschluss: 12 };

/**
 * Bestätigtes Entlassmerkmal (Migration 0112). `entlassmanagement` null/false = keine Sonderfrist.
 * @typedef {{ entlassmanagement?: boolean|null, entlassungsdatum?: string|null }} EntlassAngaben
 */

/**
 * Spätester Behandlungsbeginn. Wird die Frist versäumt, verliert die
 * Verordnung ihre Gültigkeit (§ 15 Abs. 2) — deshalb ist dieses Datum das,
 * was in `prescriptions.gueltig_bis` gehört.
 *
 * @param {string|null|undefined} ausstellungsdatum  ISO-Datum "YYYY-MM-DD"
 * @param {boolean} [istDringend]       Feld „dringlicher Behandlungsbedarf"
 * @param {EntlassAngaben|null} [entlass]  bei `entlassmanagement === true` zählt § 16a (7 Tage ab Entlassung);
 *   fehlt dann das Entlassungsdatum, ist die Frist unbekannt (null), nie ersatzweise 28 Tage.
 * @returns {string|null} ISO-Datum, oder null bei fehlender/ungültiger Eingabe
 */
export function behandlungsbeginnFrist(ausstellungsdatum, istDringend, entlass) {
  if (entlass?.entlassmanagement === true) return plusTage(entlass.entlassungsdatum, ENTLASS_TAGE.beginn);
  if (!ausstellungsdatum) return null;
  return plusTage(ausstellungsdatum, istDringend ? BEHANDLUNGSBEGINN_TAGE.dringend : BEHANDLUNGSBEGINN_TAGE.normal);
}

/**
 * Letzter Tag, an dem Einheiten einer Entlass-Verordnung erbracht werden dürfen (§ 16a Abs. 3 Satz 2).
 * @param {EntlassAngaben|null|undefined} entlass
 * @returns {string|null} null = kein Entlassmanagement oder kein gültiges Entlassungsdatum
 */
export function entlassAbschlussFrist(entlass) {
  return entlass?.entlassmanagement === true ? plusTage(entlass.entlassungsdatum, ENTLASS_TAGE.abschluss) : null;
}

/**
 * Kalendertage addieren, ohne Verschiebung durch Zeitzone oder Zeitumstellung.
 * @param {string|null|undefined} datum
 * @param {number} tage
 * @returns {string|null}
 */
function plusTage(datum, tage) {
  if (!datum) return null;
  const roh = String(datum).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(roh);
  if (m) {
    const j = Number(m[1]), mo = Number(m[2]), t = Number(m[3]);
    const d = new Date(Date.UTC(j, mo - 1, t));
    if (d.getUTCFullYear() !== j || d.getUTCMonth() !== mo - 1 || d.getUTCDate() !== t) return null;
    d.setUTCDate(d.getUTCDate() + tage);
    return d.toISOString().slice(0, 10);
  }
  const d = new Date(datum);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

/**
 * Reine Prüfung: liegt der ERSTE geplante Termin einer Verordnung noch
 * innerhalb der Beginn-Frist aus `behandlungsbeginnFrist()`?
 *
 * Reform S1.9 (29.09.2026): vorher prüfte das niemand — eine Verordnung liess
 * sich Wochen nach Ablauf der Frist noch verplanen, ohne jede Meldung.
 * Absichtlich eine reine Funktion (kein Supabase, kein DOM): der Aufrufer
 * entscheidet, ob es überhaupt der erste Termin ist (kein Sitzungsbuch in der
 * Podologie, siehe `verordnung-termine.js`) und reicht nur die vier Werte rein.
 *
 * Tageszählung in Europe/Berlin, nicht UTC — ein Termin um 23:30 Uhr darf
 * nicht durch eine Zeitzonenverschiebung auf den Folgetag rutschen.
 *
 * @param {object} [p]
 * @param {Date|string} [p.ersterTermin]   geplantes Datum/Zeit des ersten Termins
 * @param {?string} [p.ausstellungsdatum]  ISO-Datum "YYYY-MM-DD"
 * @param {boolean} [p.istDringend]
 * @param {?string} [p.behandlungsbeginn]  gesetzt = die Behandlung läuft schon
 * @param {EntlassAngaben|null} [p.entlass]
 * @returns {{ok:boolean, frist?:string, meldung?:string}}
 */
export function pruefeBehandlungsbeginn({ ersterTermin, ausstellungsdatum, istDringend, behandlungsbeginn, entlass } = {}) {
  if (behandlungsbeginn) return { ok: true };
  const frist = behandlungsbeginnFrist(ausstellungsdatum, istDringend, entlass);
  const terminTag = berlinTag(ersterTermin);
  if (!frist || !terminTag || terminTag <= frist) return { ok: true };
  const regel = entlass?.entlassmanagement === true
    ? `nach der Entlassung am ${deDatum(entlass.entlassungsdatum)} innerhalb von 7 Kalendertagen (HeilM-RL § 16a Abs. 3)`
    : `vom ${deDatum(ausstellungsdatum)} muss bis spätestens ${deDatum(frist)} begonnen werden (dringlich: 14 Tage, sonst 28 Tage, HeilM-RL § 15)`;
  return {
    ok: false,
    frist,
    meldung: entlass?.entlassmanagement === true
      ? `Behandlungsbeginn verpasst: Die Verordnung muss ${regel} begonnen werden — also spätestens bis ${deDatum(frist)}. `
        + `Der erste Termin am ${deDatum(terminTag)} liegt danach — die Verordnung wäre ungültig.`
      : `Behandlungsbeginn verpasst: Die Verordnung ${regel}. `
        + `Der erste Termin am ${deDatum(terminTag)} liegt danach — die Verordnung wäre ungültig.`,
  };
}

/**
 * Kalendertag in Europe/Berlin als "YYYY-MM-DD", oder null bei ungültiger Eingabe.
 * @param {Date|string|null|undefined} datum
 * @returns {string|null}
 */
function berlinTag(datum) {
  if (!datum) return null;
  return alsBerlinDatum(datum) || null;
}

/**
 * @param {string|null|undefined} isoTag
 * @returns {string}
 */
function deDatum(isoTag) {
  if (!isoTag) return '—';
  const [j, m, t] = isoTag.split('-');
  return `${t}.${m}.${j}`;
}
