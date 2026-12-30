// Zuzahlung calculator for §302 Heilmittel.
//
// Rule (HeilM-RL + §32 SGB V + §43c SGB V):
//   - Zuzahlung = 10 % vom Bruttopreis je Heilmitteleinheit
//   - + Verordnungspauschale je Verordnung: 10,00 € bis 31.12.2026, 15,00 € ab 01.01.2027
//     (blattgebuehrFuer(), Stichtag = erster Behandlungstag)
//   - Pauschale max. = Brutto - prozentuale Zuzahlung (kann nicht negativ werden)
//   - Versicherte unter 18: keine Zuzahlung
//   - Versicherte mit gültiger Befreiung (Belastungsgrenze §62 SGB V): keine Zuzahlung
//   - Positionen mit ZuzahlungsKZ-implizit "frei" (z.B. KG-ZNS Kinder, Bericht,
//     Geburtsvorbereitung): keine Zuzahlung am EHE-Eintrag
//
// All amounts use 2 decimal places, kaufmännische Rundung.

import { berlinHeute, istStichtag } from '../../lib/berlin-tag.js';
import { isDtaDecimal } from '../dta/strict-fields.js';

/**
 * Verordnungsblattgebühr (Pauschale je Verordnung, § 61 Satz 3 SGB V) je Stichtag.
 * 15 € ab 01.01.2027: GKV-Beitragssatzstabilisierungsgesetz v. 24.07.2026,
 * BGBl. 2026 I Nr. 228, Art. 1 Nr. 23, Inkrafttreten Art. 8 Abs. 2 (wissensbank W-43),
 * keine Übergangsregel. Stichtag ist der ERSTE Behandlungstag der Verordnung
 * (Physio W-39 = 20261125_Physiotherapie_Vertrag_125_Anlage_2.txt Z.62; Podologie-,
 * Ergo-, SSSST-Vertrag je „erster Behandlungstag“ — gkv-302 09.12.2026), nicht
 * das Verordnungsdatum. Spiegel im Frontend: module/zuzahlung-rechnen.js (Paritätstest).
 */
export const BLATTGEBUEHR_STAFFEL = Object.freeze([
  Object.freeze({ ab: '0000-01-01', betrag: 10.00 }),
  Object.freeze({ ab: '2027-01-01', betrag: 15.00 }),
]);

/**
 * Kalendertag (JJJJ-MM-TT, Europe/Berlin) aus Date, Zeitstempel, ISO-Tag,
 * JJJJMMTT oder TT.MM.JJJJ. Unbekannt → null.
 * @param {unknown} x
 * @returns {string | null}
 */
export function kalendertag(x) {
  if (x instanceof Date) return Number.isNaN(x.getTime()) ? null : berlinHeute(x);
  if (typeof x !== 'string') return null;
  const s = x.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}[T ]\d/.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? s.slice(0, 10) : berlinHeute(d);
  }
  let m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

/**
 * Frühester Kalendertag einer Liste (Leistungsdaten der Verordnung). Leer → null.
 * @param {Iterable<unknown>} daten
 * @returns {string | null}
 */
export function ersterBehandlungstagAus(daten) {
  let erster = null;
  for (const d of daten || []) {
    const t = kalendertag(d);
    if (t && (erster === null || t < erster)) erster = t;
  }
  return erster;
}

/**
 * Höchstbetrag der Verordnungsblattgebühr für eine Verordnung.
 * Ohne ersten Behandlungstag (noch nichts erbracht): heute (Berlin) — der erste
 * Behandlungstag kann nicht in der Vergangenheit liegen.
 * @param {unknown} [ersterBehandlungstag]
 * @returns {number}
 */
export function blattgebuehrFuer(ersterBehandlungstag) {
  const tag = kalendertag(ersterBehandlungstag) || berlinHeute();
  let betrag = BLATTGEBUEHR_STAFFEL[0].betrag;
  for (const st of BLATTGEBUEHR_STAFFEL) if (st.ab <= tag) betrag = st.betrag;
  return betrag;
}

/**
 * @typedef {'verordnung'|'befreiungsausweis'|'unter_18'} Befreiungsgrund
 *
 * @typedef {object} ZuzahlungSession
 * @property {number} preis_eur
 * @property {number|string|null} [zuzahlung_eur_position]
 * @property {boolean} [position_frei]
 *
 * @typedef {object} ProTagSession
 * @property {string} datum
 * @property {number|string} preis_eur
 * @property {number|string|null} [zuzahlung_eur_position]
 * @property {boolean} [position_frei]
 *
 * @typedef {object} Befreiungsnachweis
 * @property {number} jahr
 * @property {string} befreit_ab
 * @property {string|null} [befreit_bis]
 *
 * @typedef {object} PatientFall
 * @property {string|Date|null} [geburtsdatum]
 * @property {boolean|null} [befreit_im_jahr]
 * @property {string|null} [insurance_type]
 *
 * @typedef {object} PatientProTag
 * @property {string|Date|null} [geburtsdatum]
 * @property {boolean|null} [befreit_im_jahr]
 * @property {Befreiungsnachweis[]|null} [befreiungen]
 * @property {string|null} [insurance_type]
 *
 * @typedef {object} PrivatZuzahlungErgebnis
 * @property {0} zuzahlung_eur
 * @property {false} befreit
 * @property {'privat'} grund
 *
 * @typedef {object} AbrechnungsfallZuzahlungErgebnis
 * @property {number} brutto
 * @property {number} prozZuzahlung
 * @property {number} pauschZuzahlung
 * @property {number} gesZuzahlung
 * @property {number} netto
 * @property {Befreiungsgrund|null} befreiungsgrund
 *
 * @typedef {object} TagZuzahlungEintrag
 * @property {string} datum
 * @property {Befreiungsgrund|null} befreiungsgrund
 * @property {number} zuzahlung
 *
 * @typedef {object} AbrechnungsfallZuzahlungProTagErgebnis
 * @property {number} brutto
 * @property {number} prozZuzahlung
 * @property {number} pauschZuzahlung
 * @property {number} gesZuzahlung
 * @property {number} netto
 * @property {Befreiungsgrund|null} befreiungsgrund
 * @property {string} ersterBehandlungstag
 * @property {Befreiungsgrund|null} ersterTagBefreiungsgrund
 * @property {TagZuzahlungEintrag[]} tage
 */

/** @param {number|string} v @returns {number} */
const r2 = (v) => Math.round((+v + Number.EPSILON) * 100) / 100;

/**
 * @param {ZuzahlungSession} opts
 * @returns {number} Zuzahlung for one session.
 */
export function calcSessionZuzahlung({ preis_eur, zuzahlung_eur_position, position_frei = false }) {
  if (position_frei) return 0;
  if (zuzahlung_eur_position != null) return r2(zuzahlung_eur_position);
  // Fallback: 10 % vom Bruttopreis
  return r2(preis_eur * 0.10);
}

/**
 * Löst eine Katalogposition in Preis + Zuzahlung auf.
 *
 * Wichtig: die Katalogdateien (physio_positions.js, podologie_positions.js)
 * kennen drei verschiedene Zustände, die vorher alle mit `??` in denselben
 * 10-%-Fall gekippt sind:
 *
 *   1. Position gefunden, `zuzahlung` ist eine Zahl  → dieser Betrag gilt.
 *   2. Position gefunden, `zuzahlung` ist `null`     → die Position ist
 *      zuzahlungsfrei. Betrifft KG-ZNS Kinder (X0708/X0728/X0709), X0805,
 *      Therapiebericht (X1906), Übermittlungsgebühr (X9701),
 *      Geburtsvorbereitung/Rückbildung (21901/21904) sowie in der Podologie
 *      78220 und 78530. Diese Fälle mit 10 % zu belasten, belastet Patienten
 *      mit einer Zuzahlung, die sie gar nicht schulden.
 *   3. Position gar nicht gefunden (unbekannter/leerer Code) → wir wissen es
 *      nicht und rechnen ersatzweise mit 10 % vom Bruttopreis.
 *
 * @param {{ preis?: number|null, zuzahlung?: number|string|null }|null|undefined} pos  Treffer aus findPosition/findPodologiePosition
 * @param {number} priceUnit           Bruttopreis je Einheit
 * @returns {{ preisUnit: number, zuzahlungUnit: number, positionFrei: boolean, gefunden: boolean }}
 */
export function resolvePositionZuzahlung(pos, priceUnit) {
  const preisUnit = Number(priceUnit) || 0;

  if (!pos) {
    return { preisUnit, zuzahlungUnit: r2(preisUnit * 0.10), positionFrei: false, gefunden: false };
  }
  if (pos.zuzahlung == null) {
    return { preisUnit, zuzahlungUnit: 0, positionFrei: true, gefunden: true };
  }
  return { preisUnit, zuzahlungUnit: r2(pos.zuzahlung), positionFrei: false, gefunden: true };
}

/**
 * Compute Abrechnungsfall (per prescription) totals.
 *
 * @param {object} opts
 * @param {ZuzahlungSession[]} opts.sessions    [{ preis_eur, zuzahlung_eur_position, position_frei? }]
 * @param {PatientFall|null} [opts.patient]     { geburtsdatum, befreit_im_jahr }
 * @param {Date|string|null} [opts.behandlungsende]  Reference date for age check
 * @param {boolean} [opts.verordnung_zuzahlungsfrei=false]  ZuzahlungsKZ ≠ '0' / '3'
 * @param {unknown} [opts.ersterBehandlungstag]  Stichtag der Verordnungsblattgebühr (blattgebuehrFuer)
 * @param {boolean} [opts.pauschaleFrei=false]  erster Behandlungstag war befreit (tagesstatus.js) → keine Pauschale
 * @returns {PrivatZuzahlungErgebnis|AbrechnungsfallZuzahlungErgebnis}
 */
export function calcAbrechnungsfallZuzahlung({
  sessions,
  patient,
  behandlungsende,
  verordnung_zuzahlungsfrei = false,
  ersterBehandlungstag,
  pauschaleFrei = false,
}) {
  if (patient?.insurance_type === 'privat') {
    return { zuzahlung_eur: 0, befreit: false, grund: 'privat' };
  }

  const brutto = r2(sessions.reduce((a, s) => a + (+s.preis_eur || 0), 0));

  /** @type {Befreiungsgrund|null} */
  let befreiungsgrund = null;
  if (verordnung_zuzahlungsfrei) befreiungsgrund = 'verordnung';
  if (patient?.befreit_im_jahr) befreiungsgrund = 'befreiungsausweis';
  if (isUnter18(patient?.geburtsdatum, behandlungsende)) befreiungsgrund = 'unter_18';

  if (befreiungsgrund) {
    return {
      brutto,
      prozZuzahlung:   0,
      pauschZuzahlung: 0,
      gesZuzahlung:    0,
      netto:           brutto,
      befreiungsgrund,
    };
  }

  let pflichtigBrutto = 0;
  let prozZuzahlung = 0;
  for (const s of sessions) {
    const zu = calcSessionZuzahlung(s);
    prozZuzahlung = r2(prozZuzahlung + zu);
    if (!s.position_frei && zu > 0) {
      pflichtigBrutto = r2(pflichtigBrutto + (+s.preis_eur || 0));
    }
  }
  // Verordnungsblattgebühr je Verordnung (10 € / ab 2027 15 €, Stichtag erster
  // Behandlungstag), gedeckelt auf das verbleibende pflichtige Brutto
  const pauschZuzahlung = pauschaleFrei ? 0 : Math.max(0, Math.min(blattgebuehrFuer(ersterBehandlungstag), r2(pflichtigBrutto - prozZuzahlung)));
  const gesZuzahlung    = r2(prozZuzahlung + pauschZuzahlung);
  const netto           = r2(brutto - gesZuzahlung);

  return { brutto, prozZuzahlung, pauschZuzahlung, gesZuzahlung, netto, befreiungsgrund: null };
}

/**
 * Zuzahlung je Leistungstag (gkv-302 07.11.2026; Physio/Podo-Vertrag § 8 Abs. 2/4, Anlage 1 TP5 V21 EHE/GZF):
 *   - Alter (18) und Befreiung (§ 62) gelten je LEISTUNGSTAG; 10 % nur fuer Tage mit Zuzahlungspflicht.
 *   - Verordnungsblattgebuehr (10 EUR, ab 01.01.2027 15 EUR) haengt am ersten Behandlungstag der Verordnung: ist der frei, entfaellt sie.
 *     (Wortlaut belegt nur "erster Behandlungstag"; dass Alter/§62 dort gelten, ist Auslegung — offene Frage.)
 *   - Alter: Geburtstag selbst zaehlt als 18 (SGB V §32 Abs.2, BGB §§187 Abs.2/188 Abs.2;
 *     archivierte Auszuege wissensbank/gemeinsam/gesetze/, W-29/W-30).
 * Jede Session braucht `datum` (YYYY-MM-DD, Berliner Leistungstag). Fehlt eines: Fehler, nie raten.
 * Befreiung: patient.befreiungen = [{ jahr, befreit_ab, befreit_bis }] (isBefreit je Tag).
 * Ein ungebundenes Jahresflag ersetzt keinen jahresbezogenen Nachweis.
 *
 * @param {object} opts
 * @param {ProTagSession[]} opts.sessions
 * @param {PatientProTag|null} [opts.patient]
 * @param {boolean} [opts.verordnung_zuzahlungsfrei=false]
 * @param {string} [opts.ersterBehandlungstag]
 * @param {boolean} [opts.blattgebuehrBereitsErhoben=false]
 * @returns {PrivatZuzahlungErgebnis|AbrechnungsfallZuzahlungProTagErgebnis}
 */
export function calcAbrechnungsfallZuzahlungProTag({
  sessions,
  patient,
  verordnung_zuzahlungsfrei = false,
  ersterBehandlungstag,
  blattgebuehrBereitsErhoben = false,
}) {
  if (patient?.insurance_type === 'privat') return { zuzahlung_eur: 0, befreit: false, grund: 'privat' };
  if (!Array.isArray(sessions) || sessions.length === 0) throw new Error('Zuzahlung je Tag: keine Sitzungen.');
  if (typeof blattgebuehrBereitsErhoben !== 'boolean') {
    throw new Error('Zuzahlung je Tag: Blattgebuehr-Status ist ungueltig.');
  }
  if ((patient?.befreit_im_jahr === true || patient?.befreiungen != null) && !Array.isArray(patient?.befreiungen)) {
    throw new Error('Befreiungsnachweis: jahresgebundene Nachweise fehlen oder sind ungueltig.');
  }
  for (const s of sessions) {
    if (!istStichtag(s.datum)) {
      throw new Error('Zuzahlung je Tag: Leistungstag fehlt oder ist ungueltig.');
    }
    if (!isDtaDecimal(s.preis_eur, 10, { positive: true })) {
      throw new Error('Zuzahlung je Tag: Leistungsbetrag fehlt oder ist ungueltig.');
    }
    if (s.zuzahlung_eur_position != null &&
        (!isDtaDecimal(s.zuzahlung_eur_position, 10) || Number(s.zuzahlung_eur_position) > Number(s.preis_eur))) {
      throw new Error('Zuzahlung je Tag: Positionszuzahlung ist ungueltig.');
    }
  }
  const sortiert = [...sessions].sort((a, b) => a.datum.localeCompare(b.datum));
  const ersttag = ersterBehandlungstag === undefined ? sortiert[0].datum : ersterBehandlungstag;
  if (!istStichtag(ersttag) || ersttag > sortiert[0].datum) {
    throw new Error('Zuzahlung je Tag: Erster Behandlungstag fehlt oder ist ungueltig.');
  }
  // Validate every supplied certificate even when age or prescription status exempts all days.
  if (patient?.befreiungen) isBefreit(patient.befreiungen, Number(ersttag.slice(0, 4)), ersttag);
  /** @param {string} datum @returns {Befreiungsgrund|null} */
  const grundAm = (datum) => {
    if (verordnung_zuzahlungsfrei) return 'verordnung';
    if (isUnter18(patient?.geburtsdatum, datum)) return 'unter_18';
    const jahr = +datum.slice(0, 4);
    if (isBefreit(patient?.befreiungen, jahr, datum)) {
      return 'befreiungsausweis';
    }
    return null;
  };
  const tage = sortiert.map(s => {
    const grund = grundAm(s.datum);
    return { datum: s.datum, preis_eur: Number(s.preis_eur), grund, zuz: grund ? 0 : calcSessionZuzahlung(/** @type {ZuzahlungSession} */ (s)) };
  });
  const brutto = r2(tage.reduce((a, t) => a + t.preis_eur, 0));
  if (!isDtaDecimal(brutto, 10)) throw new Error('Zuzahlung je Tag: Gesamtbetrag ueberschreitet die Feldgrenze.');
  const prozZuzahlung = r2(tage.reduce((a, t) => a + t.zuz, 0));
  const ersterTagBefreiungsgrund = grundAm(ersttag);
  const ersterTagPflichtig = ersterTagBefreiungsgrund === null && !blattgebuehrBereitsErhoben;
  const pflichtigBrutto = r2(tage.filter(t => t.grund === null).reduce((a, t) => a + t.preis_eur, 0));
  const pauschZuzahlung = ersterTagPflichtig ? Math.max(0, Math.min(blattgebuehrFuer(ersttag), r2(pflichtigBrutto - prozZuzahlung))) : 0;
  const gesZuzahlung = r2(prozZuzahlung + pauschZuzahlung);
  const alleFrei = tage.every(t => t.grund !== null);
  return {
    brutto, prozZuzahlung, pauschZuzahlung, gesZuzahlung, netto: r2(brutto - gesZuzahlung),
    befreiungsgrund: alleFrei ? tage[0].grund : null,
    ersterBehandlungstag: ersttag,
    ersterTagBefreiungsgrund,
    tage: tage.map(({ datum, grund, zuz }) => ({ datum, befreiungsgrund: grund, zuzahlung: zuz })),
  };
}

/**
 * @param {string|Date|null|undefined} geburtsdatum
 * @param {Date|string|null} [referenceDate]
 * @returns {boolean}
 */
export function isUnter18(geburtsdatum, referenceDate = new Date()) {
  if (!geburtsdatum) return false;
  const [gb, ref] = [geburtsdatum, referenceDate].map(
    /** @param {string|Date|null|undefined} value @returns {string|null} */
    value => {
      if (istStichtag(/** @type {unknown} */ (value))) return /** @type {string} */ (value);
      // Preserve timestamp callers, but never normalize an impossible ISO date.
      if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) && !istStichtag(value.slice(0, 10))) return null;
      const d = value instanceof Date ? value : typeof value === 'string' ? new Date(value) : null;
      return d && !Number.isNaN(d.getTime()) ? berlinHeute(d) : null;
    }
  );
  if (!gb || !ref) return false;
  let age = Number(ref.slice(0, 4)) - Number(gb.slice(0, 4));
  if (ref.slice(5) < gb.slice(5)) age--;
  return age < 18;
}

/**
 * Inclusive certificate dates; Date instances refer to the Berlin calendar day.
 *
 * @param {Befreiungsnachweis[]|null|undefined} befreiungenForPatient
 * @param {number} jahr
 * @param {Date|string|null} [referenceDate]
 * @returns {boolean}
 */
export function isBefreit(befreiungenForPatient, jahr, referenceDate = new Date()) {
  if (befreiungenForPatient == null) return false;
  if (!Array.isArray(befreiungenForPatient)) throw new Error('Befreiungsnachweis: Liste ist ungueltig.');
  for (const b of befreiungenForPatient) {
    if (!b || !Number.isInteger(b.jahr) || !istStichtag(b.befreit_ab) ||
        Number(b.befreit_ab.slice(0, 4)) !== b.jahr ||
        (b.befreit_bis != null && (!istStichtag(b.befreit_bis) || b.befreit_bis < b.befreit_ab ||
          Number(b.befreit_bis.slice(0, 4)) !== b.jahr))) {
      throw new Error('Befreiungsnachweis: Datumsgrenzen oder Jahresbindung sind ungueltig.');
    }
  }
  const tag = istStichtag(referenceDate) ? referenceDate
    : referenceDate instanceof Date && !Number.isNaN(referenceDate.getTime())
      ? berlinHeute(referenceDate) : null;
  if (!istStichtag(tag)) throw new Error('Befreiung: Leistungstag ist ungueltig.');
  if (Number(tag.slice(0, 4)) !== jahr) return false;
  const nachweise = befreiungenForPatient.filter(b => b?.jahr === jahr);
  return nachweise.some(b => b.befreit_ab <= tag && (b.befreit_bis == null || tag <= b.befreit_bis));
}
