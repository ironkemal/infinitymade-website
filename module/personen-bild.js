/**
 * personen-bild.js — kleine Zeichnung neben dem Patientennamen: Frau, Mann oder neutral.
 *
 * Warum (25.12.2026): In Liste, Akte und Terminpanel stand nur Text. Ein ruhiges Bild am Namen zeigt sofort, wo die
 * Person anfängt und die Angaben aufhören, und hilft, die falsche Akte früher zu bemerken.
 *
 * Regeln:
 *   · Das Bild folgt NUR dem gespeicherten Geschlecht (module/geschlecht.js). Nie aus Vorname oder Anrede raten.
 *     Divers und ohne Angabe: neutrale Figur.
 *   · Selbst gezeichnet, drei Formen, für alle dieselben Farben (design/seiten.css, Klassen `pb-*`). Kein Foto.
 *   · Nur Schmuck: aria-hidden. Das Geschlecht steht als Wort in der Akte.
 * Erste Verwendung: patientenliste.js, patientenkarte.js, termin-aktionen.js.
 */
import { normalisiereGeschlecht } from './geschlecht.js?v=20260816';

const SCHULTERN = '<path class="pb-kleid" d="M5 49c0-10.6 8-15.6 19-15.6S43 38.4 43 49Z"/>';
const KOPF = '<path class="pb-hals" d="M20.2 25h7.6v7.2c0 2.2-1.7 3.7-3.8 3.7s-3.8-1.5-3.8-3.7Z"/><ellipse class="pb-haut" cx="24" cy="19.5" rx="7.9" ry="9.1"/>';
const FIGUR = {
  f: `<path class="pb-haar" d="M24 7C16 7 11.8 12.3 11.8 19.2c0 5.8-.7 10-2.5 13.7 3 2.7 8.7 3.9 14.7 3.9s11.7-1.2 14.7-3.9c-1.8-3.7-2.5-7.9-2.5-13.7C36.2 12.3 32 7 24 7Z"/>${SCHULTERN}${KOPF}<path class="pb-haar" d="M15.5 20.6c4.3-.6 8-2.9 9.9-6.3 1.5 3 4 5.3 7.2 6.3.8-7-2.7-11.3-8.5-11.3s-9.3 4.3-8.6 11.3Z"/>`,
  m: `${SCHULTERN}<path class="pb-kragen" d="m18.5 34 5.5 5.5 5.5-5.5"/>${KOPF}<path class="pb-haar" d="M15.3 19.8C13.7 11.6 17.6 7.2 24.3 7.2c6.5 0 10 4.6 8.4 12.6-.5-2.8-1.4-4.7-2.7-5.9-3.3 1.4-8.4 1.3-11.7-.2-1.6 1.2-2.5 3.2-3 6.1Z"/>`,
  neutral: '<path class="pb-form" d="M6 49c0-10.3 7.7-15.2 18-15.2S42 38.7 42 49Z"/><circle class="pb-form" cx="24" cy="20" r="9.2"/>',
};

/** Welche Zeichnung gehört zu diesem Wert? @param {unknown} geschlecht @returns {'f' | 'm' | 'neutral'} */
export function figurFuer(geschlecht) {
  const code = normalisiereGeschlecht(geschlecht);
  return code === 'f' || code === 'm' ? code : 'neutral';
}

/** Regeln für `pb-*` gibt es nur im neuen Design; im alten bleibt alles, wie es war. */
const altesDesign = () => !!globalThis.document && document.documentElement?.dataset?.design !== 'neu';

/**
 * Bild als HTML, im alten Design leer. Der Wert wird nie ausgegeben, nur zugeordnet.
 * @param {{ geschlecht?: unknown, metadata?: Record<string, any> | null } | null | undefined} lead
 * @param {'klein' | 'mittel' | 'gross'} [groesse]  36, 44 oder 56 px
 */
export function personenBild(lead, groesse = 'mittel') {
  if (altesDesign()) return '';
  const figur = figurFuer(lead?.geschlecht || lead?.metadata?.geschlecht);
  return `<span class="pb pb--${groesse}" data-figur="${figur}" aria-hidden="true"><svg viewBox="0 0 48 48" focusable="false">${FIGUR[figur]}</svg></span>`;
}

/**
 * Setzt das Bild vor ein Element, das schon im Dokument steht (Überschrift eines Fensters). Mehrfach aufrufbar.
 * `lead === null` entfernt das Bild.
 * @param {Element | null} vor
 * @param {Parameters<typeof personenBild>[0]} lead
 * @param {'klein' | 'mittel' | 'gross'} [groesse]
 */
export function setzePersonenBild(vor, lead, groesse = 'mittel') {
  if (!vor) return;
  const alt = vor.previousElementSibling;
  if (alt?.classList?.contains('pb')) alt.remove();
  if (lead && !altesDesign()) vor.insertAdjacentHTML('beforebegin', personenBild(lead, groesse));
}
