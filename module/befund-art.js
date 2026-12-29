/**
 * befund-art.js — Hinweis (Verordnung gilt als bestätigt) oder Klärung (bleibt Entwurf).
 *
 * Spiegel von api-backend/ai/validators/befund-art.js: gleiche Codes, gleiche Bedingungen
 * (Parität in befund-art.test.js). Über den gespeicherten Stand entscheidet der Server; ohne diese
 * Einteilung fragte die Maske bei jedem Hinweis „Als Entwurf speichern?“ und erzwang den Entwurf.
 * Nicht zu verwechseln mit `schwere`: die steuert nur die Darstellung. Unbekannter Code = Klärung.
 */

/** @typedef {'hinweis' | 'klaerung'} BefundArt */

const angegeben = (/** @type {unknown} */ wert) => !!String(wert ?? '').trim();

/** @type {Readonly<Record<string, BefundArt | ((befund: any, vo: any) => BefundArt)>>} */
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

  BLANKO_HINT: (_befund, vo) => angegeben(vo.heilmittel) && Number(vo.anzahl) > 0 && angegeben(vo.frequenz) ? 'hinweis' : 'klaerung',
  DG_MISMATCH_LHB: (_befund, vo) => vo.lhbKreuz ? 'klaerung' : 'hinweis',
  LHB_BVB_HINWEIS: (befund, vo) => vo.lhbKreuz && (befund.alter_erfuellt === false || befund.beleg_fehlt) ? 'klaerung' : 'hinweis',

  ICD_DG_MISMATCH_STRENG: 'klaerung',
  OVER_HOECHSTMENGE: 'klaerung',
  LHB_BVB_ALTER: 'klaerung',
  LHB_KREUZ_FEHLT: 'klaerung',
  OVER_12_WEEKS_HEURISTIC: 'klaerung',
  HM_ERGAENZEND_NICHT_ZULAESSIG: 'klaerung',
  HM_ERGAENZEND_OHNE_MFB_SPB: 'klaerung',
  HM_ERGAENZEND_ZU_VIEL: 'klaerung',
  HM_GRUPPE_NICHT_MOEGLICH: 'klaerung',
  HM_NICHT_ZULAESSIG: 'klaerung',
  HM_POSITION_UNGUELTIG: 'klaerung',
  LHB_ICD_FEHLT: 'klaerung',
  LS_FEHLT: 'klaerung',
  LS_UNBEKANNT: 'klaerung',
  START_AFTER_DEADLINE: 'klaerung',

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
  START_BEFORE_AUSSTELLUNG: 'klaerung',
});

/** Browsername → Servercode, wo derselbe Befund anders heißt. */
export const SERVER_CODE = Object.freeze({
  UEBER_HOECHSTMENGE: 'OVER_HOECHSTMENGE',
  LHB_UEBER_12_WOCHEN: 'OVER_12_WEEKS_HEURISTIC',
  FRIST_VERSAEUMT: 'START_AFTER_DEADLINE',
  BEGINN_VOR_AUSSTELLUNG: 'START_BEFORE_AUSSTELLUNG',
  PFLICHT_ANZAHL: 'ANZAHL_REQUIRED',
  DG_UNBEKANNT: 'DG_UNKNOWN',
});

/**
 * @param {{ code?: string, schwere?: string, [k: string]: any } | null | undefined} befund
 * @param {any} [vo]  Eingabe von `pruefeVerordnung()`; ohne sie bleiben bedingte Codes Klärung
 * @returns {BefundArt}
 */
export function befundArt(befund, vo) {
  if (befund?.schwere === 'hinweis') return 'hinweis';
  if (befund?.schwere === 'blocker') return 'klaerung';   // auch ICD_DG_MISMATCH in der strengen Fassung
  const code = befund?.code || '';
  const ziel = Object.hasOwn(SERVER_CODE, code) ? SERVER_CODE[/** @type {keyof typeof SERVER_CODE} */ (code)] : code;
  if (!Object.hasOwn(BEFUND_ART, ziel)) return 'klaerung';
  const art = BEFUND_ART[ziel];
  if (typeof art !== 'function') return art;
  return vo ? art(befund, vo) : 'klaerung';
}
