/**
 * bereich-verlassen.js — Rückfrage, bevor ein Bereichswechsel ungespeicherte Eingaben löscht.
 *
 * Notizen, Verfügbarkeit, Tagesbehandlung und Fußbefund fragten beim Wechsel der Person, nicht aber beim
 * Klick in die Seitenleiste: der Bereich lädt beim Zurückkommen neu, der getippte Text war weg.
 * Jeder Bereich meldet hier einmal an, woran er offene Eingaben erkennt; `switchPanel` und das Schließen
 * des Fensters fragen an EINER Stelle. Bereiche, die ihren Entwurf behalten (Anamnese), melden nichts an.
 */
import { darfVerwerfen } from './verwerfen-schutz.js?v=20261225bt4';

/** @typedef {{ geaendert: () => boolean, was: string, verworfen?: () => void, geblieben?: () => void }} Wache */
/** @type {Map<string, Wache>} */
const wachen = new Map();

/** @param {string} bereich Panel-Kennung @param {Wache} wache */
export function schuetzeBereich(bereich, wache) { wachen.set(bereich, wache); }

/**
 * Vor jedem Bereichswechsel. true = weiter.
 * @param {string} aktiv  Bereich, der verlassen (oder neu geladen) wird
 * @param {(o: any) => Promise<any>} frage  `showConfirmModal`
 */
export async function bereichVerlassenErlaubt(aktiv, frage) {
  const w = wachen.get(aktiv);
  if (!w?.geaendert()) return true;
  if (await darfVerwerfen(frage, w.was)) { w.verworfen?.(); return true; }
  w.geblieben?.();
  return false;
}

/** Fenster schließen oder neu laden: der Browser fragt. @param {() => string} aktiv @param {Window} [win] */
export function warneVorSchliessen(aktiv, win = window) {
  win.addEventListener('beforeunload', (e) => {
    if (wachen.get(aktiv())?.geaendert()) { e.preventDefault(); e.returnValue = ''; }
  });
}
