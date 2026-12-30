/**
 * Prüfung des Therapieplans einer Ergo-Blankoverordnung (Vertrag § 125a, Anlage 1). Eigene Datei, weil Speichern
 * (blanko-plan.js) und Zuzahlung (billing/codes/ergo-blanko-zeilen.js) sie beide brauchen.
 */
import { istBeratung125a, istOhneZi125a } from './ergo-blanko-behandlung.js';

const MAX_TERMINE = 200;
const nein = (/** @type {string} */ error) => /** @type {const} */ ({ ok: false, status: 422, error });
const ganz = (/** @type {unknown} */ n, /** @type {number} */ von, /** @type {number} */ bis) => Number.isInteger(n) && Number(n) >= von && Number(n) <= bis;

/**
 * Form und Vertragsgrenzen: je Termin zusammen 30 bis 180 Minuten, Beratung im Umfeld höchstens an zwei Terminen.
 * @param {any} plan  { termine, frequenz, analyse, zeilen: [{ heilmittel_index, termine, intervalle_je_termin }] }
 * @param {any[] | null | undefined} items  heilmittel_items der Verordnung
 * @returns {{ ok: true, plan: { termine: number, frequenz: string, analyse: boolean, zeilen: Array<{ heilmittel_index: number, termine: number, intervalle_je_termin: number }> } } | { ok: false, status: 422, error: string }}
 */
export function pruefeTherapieplan(plan, items) {
  const frequenz = typeof plan?.frequenz === 'string' ? plan.frequenz.trim() : '';
  if (!ganz(plan?.termine, 1, MAX_TERMINE)) return nein('Bitte die Zahl der geplanten Termine eintragen.');
  if (!frequenz || frequenz.length > 60) return nein('Bitte die geplante Frequenz eintragen, höchstens 60 Zeichen.');
  if (typeof plan.analyse !== 'boolean') return nein('Bitte angeben, ob die Analyse des ergotherapeutischen Bedarfs zu Beginn geplant ist.');
  if (!Array.isArray(plan.zeilen) || !plan.zeilen.length || plan.zeilen.length > 10) return nein('Bitte mindestens ein Heilmittel mit Terminen und Minuten planen.');
  const gesehen = new Set();
  let intervalle = 0;
  const zeilen = [];
  for (const z of plan.zeilen) {
    const i = z?.heilmittel_index, code = Array.isArray(items) && Number.isInteger(i) ? items[i]?.code : null;
    if (!code || gesehen.has(i)) return nein('Ein geplantes Heilmittel ist an dieser Blankoverordnung nicht gewählt.');
    gesehen.add(i);
    if (!ganz(z.termine, 1, plan.termine)) return nein('Kein Heilmittel kann an mehr Terminen geplant sein als insgesamt vorgesehen.');
    if (istOhneZi125a(code) ? z.intervalle_je_termin !== 0 : !ganz(z.intervalle_je_termin, 1, 12)) return nein('Minuten je Termin bitte in Schritten von 15 bis höchstens 180 eintragen.');
    if (istBeratung125a(code) && z.termine > 2) return nein('Die Beratung im häuslichen und sozialen Umfeld ist höchstens an zwei Terminen möglich.');
    intervalle += z.termine * z.intervalle_je_termin;
    zeilen.push({ heilmittel_index: i, termine: z.termine, intervalle_je_termin: z.intervalle_je_termin });
  }
  if (intervalle < plan.termine * 2) return nein('Jeder Termin braucht mindestens 30 Minuten Therapiezeit. Der Plan enthält zu wenig.');
  if (intervalle > plan.termine * 12) return nein('Je Termin sind höchstens 180 Minuten Therapiezeit möglich. Der Plan enthält zu viel.');
  return { ok: true, plan: { termine: plan.termine, frequenz, analyse: plan.analyse, zeilen } };
}
