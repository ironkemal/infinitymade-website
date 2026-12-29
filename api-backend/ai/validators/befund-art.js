// Die EINE Einteilung je Warnung: Hinweis (Verordnung gilt als bestätigt) oder
// Klärung (bleibt Entwurf). `validateRezept` schreibt sie als `art` an jede Warnung,
// `entwurfStand` (lib/rezept-felder.js) entscheidet damit für beide Speicherrouten.
// Unbekannter Code = Klärung. Blocker bleiben immer Entwurf (`ok: false`).
// Einteilung: gkv-302, 23.12.2026.

/**
 * @typedef {import('./validate.js').ValidatorResult} ValidatorResult
 * @typedef {import('./validate.js').ValidatorBefund} ValidatorBefund
 * @typedef {import('./validate.js').RezeptEingabe} RezeptEingabe
 * @typedef {'hinweis' | 'klaerung'} BefundArt
 * @typedef {(befund: ValidatorBefund, rezept: RezeptEingabe) => BefundArt} Bedingung
 */

const angegeben = (/** @type {unknown} */ wert) => !!String(wert ?? '').trim();

/** @type {Readonly<Record<string, BefundArt | Bedingung>>} */
export const BEFUND_ART = Object.freeze({
  ZUZAHLUNG_BEFREIT: 'hinweis',
  LHB_HINT: 'hinweis',
  ICD_DG_MISMATCH: 'hinweis',
  BLANKO_RED_AMPEL: 'hinweis',
  BLANKO_ZUSATZANGABEN_IGNORIERT: 'hinweis',
  ERGO_NORMALE_VERORDNUNG_STATT_BLANKO: 'hinweis',
  BG_BEGINN_VERSAEUMT: 'hinweis',
  BG_GUELTIGKEIT_ABGELAUFEN: 'hinweis',
  BG_LANGZEIT_KOSTENZUSAGE: 'hinweis',
  BG_LANGZEIT_PAUSE: 'hinweis',
  BG_PAUSE: 'hinweis',

  // Ohne Angaben ist vor Beginn Rücksprache mit der Arztpraxis nötig.
  BLANKO_HINT: (_befund, rezept) =>
    angegeben(rezept.heilmittel) && Number(rezept.anzahl_einheiten) > 0 && angegeben(rezept.frequenz) ? 'hinweis' : 'klaerung',
  // Mit LHB-Kreuz ginge Verordnungsart 04 an die Kasse.
  DG_MISMATCH_LHB: (_befund, rezept) => rezept.is_lhb_bvb ? 'klaerung' : 'hinweis',
  // Die Menge regeln die Mengencodes; hier zählt nur das Kreuz ohne erfüllte oder belegte Bedingung.
  LHB_BVB_HINWEIS: (befund, rezept) => rezept.is_lhb_bvb && (befund.alter_erfuellt === false || befund.beleg_fehlt) ? 'klaerung' : 'hinweis',

  ICD_DG_MISMATCH_STRENG: 'klaerung',
  OVER_HOECHSTMENGE: 'klaerung',
  LHB_BVB_ALTER: 'klaerung',
  LHB_KREUZ_FEHLT: 'klaerung',
  OVER_12_WEEKS_HEURISTIC: 'klaerung',
  // Ergotherapie: ohne Änderung durch die Arztpraxis nicht abrechenbar.
  HM_ERGAENZEND_NICHT_ZULAESSIG: 'klaerung',
  HM_ERGAENZEND_OHNE_MFB_SPB: 'klaerung',
  HM_ERGAENZEND_ZU_VIEL: 'klaerung',
  HM_GRUPPE_NICHT_MOEGLICH: 'klaerung',
  HM_NICHT_ZULAESSIG: 'klaerung',
  HM_POSITION_UNGUELTIG: 'klaerung',
  // Kreuz „LHB / BVB“ ohne lesbaren ICD-10-Code: Die Kassendatei hält an.
  LHB_ICD_FEHLT: 'klaerung',
  LS_FEHLT: 'klaerung',
  LS_UNBEKANNT: 'klaerung',
  START_AFTER_DEADLINE: 'klaerung',

  // Blocker: ohnehin Entwurf.
  ANZAHL_REQUIRED: 'klaerung',
  AUSSTELLUNGSDATUM_INVALID: 'klaerung',
  BLANKO_BEGIN_AFTER_28D: 'klaerung',
  BLANKO_DG_FEHLT: 'klaerung',
  BLANKO_DG_NICHT_ZUGELASSEN: 'klaerung',
  BLANKO_DG_NOT_EX: 'klaerung',
  BLANKO_ENTLASSMANAGEMENT_VERBOTEN: 'klaerung',
  BLANKO_HAKEN_OHNE_TEXT: 'klaerung',
  BLANKO_MARKER_MISSING: 'klaerung',
  BLANKO_NICHT_VERFUEGBAR: 'klaerung',
  BLANKO_TEXT_OHNE_HAKEN: 'klaerung',
  BLANKO_WORT_UND_ANGABEN_FEHLEN: 'klaerung',
  DG_UNKNOWN: 'klaerung',
  INVALID_INPUT: 'klaerung',
  NOT_ON_BLANKO_LIST: 'klaerung',
  NOT_ON_LHB_BVB_LIST: 'klaerung',
  START_BEFORE_AUSSTELLUNG: 'klaerung'
});

/**
 * `nur_hinweis` setzt der Validator selbst, wo ein sonst klärungsbedürftiger Code nur zur Kenntnis dient.
 * @param {ValidatorBefund | { code?: string, nur_hinweis?: boolean } | null | undefined} befund
 * @param {RezeptEingabe} [rezept] Eingabe des Validators; ohne sie bleiben bedingte Codes Klärung
 * @returns {BefundArt}
 */
export function befundArt(befund, rezept) {
  if (befund?.nur_hinweis === true) return 'hinweis';
  const code = befund?.code || '';
  if (!Object.hasOwn(BEFUND_ART, code)) return 'klaerung';
  const art = BEFUND_ART[code];
  if (typeof art !== 'function') return art;
  return rezept ? art(/** @type {ValidatorBefund} */ (befund), rezept) : 'klaerung';
}

/**
 * Kennzeichnet jede Warnung mit `art`, damit die Oberfläche keine eigene Liste braucht.
 * (`hinweis` ist bei LHB/BVB schon als Text belegt.)
 * @param {ValidatorResult} validation
 * @param {RezeptEingabe} [rezept]
 */
export function mitBefundArt(validation, rezept) {
  return { ...validation, warnings: (validation.warnings || []).map(w => ({ ...w, art: befundArt(w, rezept) })) };
}
