/**
 * „Täglich“ und „2x täglich“ bei Physiotherapie, Ergotherapie und Logopädie: eine Regel für die Kassendatei und die Abrechnungsauswahl.
 *
 * module/taeglich-regel.js ist eine Kopie dieser Datei: nur hier ändern, dann `node tools/ergo-regeln-erzeugen.mjs`.
 */

const JE_TAG = '(?:t[äa]gl(?:ich|\\.)?|tgl\\.?|(?:(?:am|pro|je)\\s+|/\\s*)Tag)';
const MEHRMALS = '(?:(?:[1-9]\\s*(?:x|×|mal)?\\s*(?:[-–]|bis)\\s*)?[2-9]\\s*(?:x|×|mal)|(?:zwei|drei|vier|mehr)mals?|mehrfach)';
/** Ganzer Text wie „2x täglich“, „täglich 2x“, „mehrmals am Tag“ oder „täglich, bis zu mehreren Einheiten pro Tag“ (Katalog, ST3). */
const MEHRMALS_TAEGLICH = new RegExp(`^(?:${MEHRMALS}\\s*${JE_TAG}|t[äa]glich,?\\s*${MEHRMALS}|(?:t[äa]glich,?\\s*)?(?:bis zu\\s+)?mehreren?\\s+Einheiten\\s+${JE_TAG})$`, 'i');
const TAEGLICH = /^(?:1\s*(?:x|mal\b)\s*)?t[äa]gl(?:ich|\.)?$/i;

const lies = (/** @type {unknown} */ freq) => String(freq ?? '').trim();

/**
 * Text des Halts, wenn die Verordnung mehrere Behandlungen am Tag nennt, sonst null.
 * Warum: Die Auswahl zeigt den Halt vor dem Erstellen mit demselben Satz wie der Server.
 * Zuerst benutzt: haltBeiMehrmalsTaeglich() und die Abrechnungsauswahl.
 * @param {unknown} freq
 * @returns {string | null}
 */
export function mehrmalsTaeglichText(freq) {
  const text = lies(freq);
  if (!MEHRMALS_TAEGLICH.test(text)) return null;
  return `Für ‚${text}‘ ist in der Kassendatei kein Wert festgelegt. Die Behandlung kann weitergehen, die Abrechnung wartet. Bitte den Wert bei der Datenannahmestelle der Krankenkasse erfragen.`;
}

/**
 * „Täglich“ geht als „7“ in Feld 17. Annahme, bis der GKV-Spitzenverband antwortet (E53).
 * Zuerst benutzt: therapiefrequenzAusText() und die Abrechnungsauswahl.
 * @param {unknown} freq
 */
export const istTaeglich = (freq) => TAEGLICH.test(lies(freq));

export const TAEGLICH_HINWEIS = '‚Täglich‘ geht als 7 Behandlungen pro Woche in die Kassendatei. Eine amtliche Festlegung dazu gibt es noch nicht.';
