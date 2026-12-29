/**
 * Regeln für Verordnungen der gesetzlichen Unfallversicherung (BG / DGUV) in der Ergotherapie.
 *
 * EINE Regelquelle für Server und Browser: `module/ergo-bg.js` ist eine erzeugte, bytegleiche Kopie
 * (tools/ergo-regeln-erzeugen.mjs). Deshalb hier keine Importe und nur Kalendertage JJJJ-MM-TT.
 *
 * Quellen:
 *   • DGUV Handlungsanleitung — Heilmittel und Rehabilitationsverfahren (Ausgabe Januar 2026, Teil B Ergotherapie):
 *     - Behandlungsbeginn (Z. 365–370): innerhalb von 14 Tagen ab dem angegebenen Datum zum Behandlungsbeginn (Feld 8),
 *       bei dringendem Behandlungsbedarf innerhalb von 7 Tagen. Fehlt Feld 8 oder ist offensichtlich falsch, gilt
 *       ersatzweise das Ausstellungsdatum.
 *     - Gültigkeit (Z. 373–375): grundsätzlich 2 Monate nach dem angegebenen Datum zum Behandlungsbeginn (Feld 8).
 *     - Langzeitverordnung (Z. 388–394): bis 6 Monate (Feld 9), nur nach vorheriger schriftlicher Kostenzusage des
 *       UV-Trägers; verliert bei mehr als 4 Wochen (28 Tagen) Unterbrechung unabhängig vom Grund ihre Gültigkeit.
 *   • DGUV Leistungs- und Gebührenverzeichnis Ergotherapie (gültig ab 01.09.2026, Z. 60–64):
 *     - Eigener DGUV-Tarif; in Praxura ist kein DGUV-Tarif hinterlegt. Der Kassenpreis (§ 125 SGB V) darf nicht still
 *       eingesetzt werden; selbst eingetragene Preise bleiben möglich.
 */

export const BG_BEGINN_TAGE = 14;
export const BG_BEGINN_DRINGEND_TAGE = 7;
export const BG_GUELTIG_MONATE = 2;
export const BG_LANGZEIT_PAUSE_TAGE = 28;
/** Regelverordnung: behandlungsfreie Zeit höchstens 14 Tage (Teil B, Abschnitt „Unterbrechung“). */
export const BG_PAUSE_TAGE = 14;

export const BG_TARIF_FEHLT_TEXT =
  'Für BG-Verordnungen in der Ergotherapie ist kein DGUV-Tarif hinterlegt — der Kassenpreis (§ 125 SGB V) wird nicht übernommen. Bitte den Preis selbst eintragen.';

export const BG_TARIF_FEHLT_KURZ = 'Kein DGUV-Tarif hinterlegt — Preis bitte selbst eintragen';

const MS_TAG = 86400000;

/** @param {unknown} s @returns {s is string} */
const istTag = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** @param {string} tag */
const de = (tag) => tag.split('-').reverse().join('.');

/** @param {string} a @param {string} b */
const tageZwischen = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / MS_TAG);

/** @param {string} tag @param {number} n */
const tagPlus = (tag, n) => new Date(Date.parse(`${tag}T00:00:00Z`) + n * MS_TAG).toISOString().slice(0, 10);

/**
 * Addiert Kalendermonate nach § 188 Abs. 3 BGB (fehlt der Tag im Zielmonat, gilt der Monatsletzte).
 * @param {string} tag @param {number} monate
 */
export function monatePlus(tag, monate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tag);
  if (!m) return null;
  const [jahr, monat, kalTag] = [Number(m[1]), Number(m[2]) - 1 + monate, Number(m[3])];
  const letzter = new Date(Date.UTC(jahr, monat + 1, 0)).getUTCDate();
  return new Date(Date.UTC(jahr, monat, Math.min(kalTag, letzter))).toISOString().slice(0, 10);
}

/**
 * Ist dies eine BG-/DGUV-Verordnung der Ergotherapie?
 * Greift ausschließlich bei `rezeptart === 'bg'` und Bereich Ergotherapie; Kassen-Ergo, Physio, Podologie und Logo bleiben false.
 * @param {any} rx
 * @returns {boolean}
 */
export function istErgoBg(rx) {
  if (!rx || typeof rx !== 'object') return false;
  if (String(rx.rezeptart ?? '').trim().toLowerCase() !== 'bg') return false;
  const bereich = String(rx.therapie_bereich ?? rx.bereich ?? '').trim().toLowerCase();
  if (bereich) return bereich === 'ergo' || bereich === 'ergotherapie';
  const dg = String(rx.diagnosegruppe ?? '').trim().toUpperCase();
  return /^(?:SB\d|EN\d|PS\d)/.test(dg);
}

/**
 * Ist die BG-Verordnung als Langzeitverordnung (Feld 9) gekennzeichnet?
 * Ohne eigene Datenbankspalte zählen `is_lhb_bvb`, `rezept_typ === 'lhb_bvb'`, `ist_langzeitverordnung` oder „Langzeit“ im Hinweistext.
 * @param {any} rx
 * @returns {boolean}
 */
export function istBgLangzeit(rx) {
  if (!rx || typeof rx !== 'object') return false;
  if (rx.ist_langzeitverordnung === true || rx.is_lhb_bvb === true || rx.lhbKreuz === true) return true;
  if (String(rx.rezept_typ ?? '').trim().toLowerCase() === 'lhb_bvb') return true;
  return /\blangzeit/i.test(String(rx.hinweise ?? ''));
}

/**
 * Stammt eine Leistung aus dem GKV-Katalog (§ 125 SGB V) statt aus den selbst angelegten Preisen der Praxis?
 * @param {any} service
 * @returns {boolean}
 */
export function istGkvLeistung(service) {
  if (!service || typeof service !== 'object') return false;
  return service.is_gkv === true || !!String(service.gkv_position_nr ?? '').trim();
}

/**
 * Bezugsdatum nach DGUV Handlungsanleitung Teil B (Z. 365–375): angegebenes Datum zum Behandlungsbeginn (Feld 8);
 * fehlt es (in Praxura gibt es kein eigenes Feld 8), gilt ersatzweise das Ausstellungsdatum.
 * @param {any} rx
 * @returns {{ datum: string, ersatzweise: boolean } | null}
 */
export function bgBezugsdatum(rx) {
  const feld8 = String(rx?.angegebener_beginn ?? rx?.angegebenerBeginn ?? '').slice(0, 10);
  if (istTag(feld8)) return { datum: feld8, ersatzweise: false };
  const ausst = String(rx?.ausstellungsdatum ?? '').slice(0, 10);
  if (istTag(ausst)) return { datum: ausst, ersatzweise: true };
  return null;
}

/**
 * Spätester Behandlungsbeginn einer BG-Ergo-Verordnung: 14 Tage, dringend 7 Tage (DH Z. 365–370).
 * @param {any} rx
 * @returns {{ frist: string, tage: number, bezugsdatum: string, ersatzweise: boolean } | null}
 */
export function bgBeginnFrist(rx) {
  const bezug = bgBezugsdatum(rx);
  if (!bezug) return null;
  const dringend = !!(rx?.is_dringend ?? rx?.dringend);
  const tage = dringend ? BG_BEGINN_DRINGEND_TAGE : BG_BEGINN_TAGE;
  return { frist: tagPlus(bezug.datum, tage), tage, bezugsdatum: bezug.datum, ersatzweise: bezug.ersatzweise };
}

/**
 * Gültigkeitsende einer BG-Ergo-Regelverordnung: 2 Kalendermonate nach Bezugsdatum (DH Z. 373–375).
 * @param {any} rx
 * @returns {{ bis: string, bezugsdatum: string, ersatzweise: boolean } | null}
 */
export function bgGueltigBis(rx) {
  const bezug = bgBezugsdatum(rx);
  if (!bezug) return null;
  const bis = monatePlus(bezug.datum, BG_GUELTIG_MONATE);
  return bis ? { bis, bezugsdatum: bezug.datum, ersatzweise: bezug.ersatzweise } : null;
}

/**
 * Prüft bei einer BG-Langzeitverordnung, ob die Behandlung mehr als 4 Wochen (28 Tage) unterbrochen wurde (DH Z. 391–394).
 * Der Grund der Unterbrechung spielt laut Quelle keine Rolle.
 * @param {ReadonlyArray<string | null | undefined>} termine  erbrachte Behandlungstage (JJJJ-MM-TT)
 * @param {{ heute?: string | null, grenze?: number }} [opts]
 * @returns {{ von: string, bis: string, tage: number, laufend: boolean } | null}
 */
export function bgLangzeitPause(termine, { heute = null, grenze = BG_LANGZEIT_PAUSE_TAGE } = {}) {
  const tage = (termine || []).filter(istTag).sort();
  if (!tage.length) return null;
  for (let i = 1; i < tage.length; i++) {
    const abstand = tageZwischen(tage[i - 1], tage[i]);
    if (abstand > grenze) {
      return { von: tage[i - 1], bis: tage[i], tage: abstand, laufend: false };
    }
  }
  const stichtag = istTag(heute) ? heute : null;
  if (stichtag) {
    const letzter = tage[tage.length - 1];
    const abstand = tageZwischen(letzter, stichtag);
    if (abstand > grenze) {
      return { von: letzter, bis: stichtag, tage: abstand, laufend: true };
    }
  }
  return null;
}

/**
 * Erklärung zum Bezugsdatum, wenn Feld 8 fehlt.
 * @param {boolean} ersatzweise
 */
export const bgBezugsText = (ersatzweise) => (
  ersatzweise
    ? 'ab Ausstellung gerechnet (Feld 8 „Datum zum Behandlungsbeginn“ fehlt in Praxura)'
    : 'ab angegebenem Behandlungsbeginn (Feld 8)'
);

/**
 * Alle DGUV-Frist- und Langzeit-Warnungen einer BG-Ergo-Verordnung. Warnt immer, blockiert nie.
 * @param {any} rx
 * @param {{ heute?: string | null, termine?: ReadonlyArray<string | null | undefined> }} [opts]
 * @returns {Array<{ code: 'BG_BEGINN_VERSAEUMT' | 'BG_GUELTIGKEIT_ABGELAUFEN' | 'BG_LANGZEIT_KOSTENZUSAGE' | 'BG_LANGZEIT_PAUSE' | 'BG_PAUSE', level: 'warning', msg: string }>}
 */
export function bgVerordnungHinweise(rx, { heute = null, termine = [] } = {}) {
  if (!istErgoBg(rx)) return [];
  /** @type {Array<{ code: 'BG_BEGINN_VERSAEUMT' | 'BG_GUELTIGKEIT_ABGELAUFEN' | 'BG_LANGZEIT_KOSTENZUSAGE' | 'BG_LANGZEIT_PAUSE' | 'BG_PAUSE', level: 'warning', msg: string }>} */
  const hinweise = [];
  // Beendete Verordnungen altern nicht weiter: dort zählen nur die erbrachten Termine.
  const beendet = ['completed', 'billed', 'cancelled'].includes(rx?.status);
  const stichtag = istTag(heute) && !beendet ? heute : null;
  const beginnIst = istTag(String(rx?.behandlungsbeginn ?? '').slice(0, 10))
    ? String(rx.behandlungsbeginn).slice(0, 10)
    : null;
  const frist = bgBeginnFrist(rx);
  if (frist) {
    const dringend = !!(rx?.is_dringend ?? rx?.dringend);
    const bezugHinweis = bgBezugsText(frist.ersatzweise);
    if (beginnIst && beginnIst > frist.frist) {
      hinweise.push({
        code: 'BG_BEGINN_VERSAEUMT',
        level: 'warning',
        msg: `BG-Beginnfrist überschritten: Beginn am ${de(beginnIst)}, spätestens war der ${de(frist.frist)} (${frist.tage} Tage${dringend ? ', dringend' : ''}, ${bezugHinweis}). Bitte mit dem UV-Träger oder der verordnenden Praxis klären.`,
      });
    } else if (!beginnIst && stichtag && stichtag > frist.frist) {
      hinweise.push({
        code: 'BG_BEGINN_VERSAEUMT',
        level: 'warning',
        msg: `BG-Beginnfrist abgelaufen: Spätester Beginn war der ${de(frist.frist)} (${frist.tage} Tage${dringend ? ', dringend' : ''}, ${bezugHinweis}). Bitte mit dem UV-Träger oder der verordnenden Praxis klären.`,
      });
    }
  }

  const langzeit = istBgLangzeit(rx);
  if (!langzeit) {
    const gueltig = bgGueltigBis(rx);
    if (gueltig) {
      const letzterTermin = (termine || []).filter(istTag).sort().pop() || null;
      const pruefTag = (letzterTermin && letzterTermin > gueltig.bis) ? letzterTermin : (stichtag && stichtag > gueltig.bis ? stichtag : null);
      if (pruefTag) {
        hinweise.push({
          code: 'BG_GUELTIGKEIT_ABGELAUFEN',
          level: 'warning',
          msg: `BG-Verordnung seit ${de(gueltig.bis)} abgelaufen (Gültigkeit 2 Monate, ${bgBezugsText(gueltig.ersatzweise)}). Bitte mit dem UV-Träger klären.`,
        });
      }
    }
    const pause = bgLangzeitPause(termine, { heute: stichtag, grenze: BG_PAUSE_TAGE });
    if (pause) {
      hinweise.push({
        code: 'BG_PAUSE',
        level: 'warning',
        msg: `BG-Verordnung: ${pause.laufend ? `Seit dem letzten Termin am ${de(pause.von)} sind ${pause.tage} Tage vergangen` : `Behandlung vom ${de(pause.von)} bis ${de(pause.bis)} um ${pause.tage} Tage unterbrochen`}. Zulässig sind höchstens ${BG_PAUSE_TAGE} Tage. Bitte mit dem UV-Träger klären.`,
      });
    }
  } else {
    if (!String(rx?.bg_kostenzusage_datum ?? '').trim()) {
      hinweise.push({
        code: 'BG_LANGZEIT_KOSTENZUSAGE',
        level: 'warning',
        msg: 'BG-Langzeitverordnung: Vor Beginn ist eine schriftliche Kostenzusage des UV-Trägers erforderlich — bitte Datum der Kostenzusage erfassen.',
      });
    }
    const pause = bgLangzeitPause(termine, { heute: stichtag });
    if (pause) {
      hinweise.push({
        code: 'BG_LANGZEIT_PAUSE',
        level: 'warning',
        msg: pause.laufend
          ? `BG-Langzeitverordnung: Seit dem letzten Termin am ${de(pause.von)} sind ${pause.tage} Tage vergangen. Bei mehr als 4 Wochen (${BG_LANGZEIT_PAUSE_TAGE} Tagen) Unterbrechung verliert die Langzeitverordnung unabhängig vom Grund ihre Gültigkeit.`
          : `BG-Langzeitverordnung: Behandlung um ${pause.tage} Tage unterbrochen (vom ${de(pause.von)} bis ${de(pause.bis)}). Bei mehr als 4 Wochen (${BG_LANGZEIT_PAUSE_TAGE} Tagen) Unterbrechung verliert die Langzeitverordnung unabhängig vom Grund ihre Gültigkeit.`,
      });
    }
  }

  return hinweise;
}
