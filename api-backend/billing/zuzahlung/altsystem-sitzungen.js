// Übernommene, schon begonnene Ergo-Verordnung: die Einheiten aus dem alten System zählen als erbracht.
//
// Warum: In `prescription_sessions` stehen nur die Termine ab der Übernahme. Bei einem Abbruch zählt für die Zuzahlung nur
// Erbrachtes; ohne die alten Einheiten fehlte ihr Anteil im Soll, abgezogen wurde der alte Betrag aber ganz (E11a, Korrektur 1:
// 21,86 € statt 39,65 €). Zuerst benutzt: berechneZuzahlungSoll, dann Korrektur, „extern abgerechnet“ und offene Posten.
//
// Nicht für die Kassendatei: Sie hält begonnene Verordnungen an, bis die alten Tage nachgetragen sind (tagesstatus.js).

import { altsystemEinheiten, altsystemVermerkFehler, leseImportVermerk, pruefeAltsystemVermerk } from '../../lib/altsystem-vermerk.js';
import { mengenDeckel } from '../../lib/mengendeckel.js';
import { kalendertag } from './calculator.js';

/** @param {string} iso */
const deutsch = (iso) => iso.split('-').reverse().join('.');

/**
 * Warum sich mit den alten Einheiten nicht rechnen lässt, als Satzteil; null = kein Hindernis. Die zulässige Menge wird frisch gerechnet,
 * Altbestand trägt sie nicht. Zuerst benutzt: Liste „extern abgerechnet“, die auch dann lesbar bleiben muss, wenn `mitAltsystemSitzungen` anhält.
 * @param {any} rx @param {string} [heute]
 */
export function altsystemHindernis(rx, heute) {
  const deckel = rx?.therapie_bereich === 'ergo' ? mengenDeckel(rx, 'ergo') : null;
  return altsystemVermerkFehler(rx, heute, deckel?.ueber ? deckel.zeilen : null);
}

/**
 * Dieselbe Verordnung mit einer erbrachten Zeile je alter Einheit, datiert auf den ersten Behandlungstag (danach richten
 * sich Preis und Verordnungspauschale). Hausbesuch und ergänzendes Heilmittel gelten wie verordnet, einmal je alter
 * Behandlung: Der Import kennt nur die Zahl der Einheiten.
 * @template T
 * @param {T} rx  mit `hinweise`, `behandlungsbeginn` und `prescription_sessions`
 * @param {string} [heute]  JJJJ-MM-TT (Berlin)
 * @returns {T}  dasselbe Objekt, wenn es keine alten Einheiten gibt
 * @throws 422, wenn der Vermerk nicht stimmen kann (30 von 10 Einheiten) oder mehr alte Einheiten nennt als zulässig: anhalten statt raten
 */
export function mitAltsystemSitzungen(rx, heute) {
  const v = /** @type {any} */ (rx);
  if ((v.prescription_sessions || []).some((/** @type {any} */ s) => s.altsystem)) return rx;
  pruefeAltsystemVermerk(v, heute, v.therapie_bereich === 'ergo' ? mengenDeckel(v, 'ergo') : null);
  const alt = altsystemEinheiten(v);
  if (!alt.some((n) => n > 0)) return rx;
  const beginn = kalendertag(v.behandlungsbeginn);
  const items = Array.isArray(v.heilmittel_items) ? v.heilmittel_items : [];
  let ergaenzend = v.ergaenzend_position ? Number(v.ergaenzend_einheiten) || Infinity : 0;
  /** @type {any[]} */
  const zeilen = [];
  alt.forEach((anzahl, index) => {
    const jeTermin = (items[index]?.einheiten != null ? items[index].doppelbehandlung : v.doppelbehandlung) ? 2 : 1;
    for (let n = 0; n < anzahl; n++) {
      const neueBehandlung = n % jeTermin === 0;
      zeilen.push({
        id: `altsystem:${zeilen.length + 1}`, status: 'done', done_at: beginn, heilmittel_index: index, altsystem: true, ohneTermin: true,
        ergaenzend_erbracht: neueBehandlung && ergaenzend-- > 0, bookings: { hausbesuch: neueBehandlung && !!v.hausbesuch },
      });
    }
  });
  return { ...v, prescription_sessions: [...zeilen, ...(v.prescription_sessions || [])] };
}

/**
 * Die alten Einheiten haben kein eigenes Datum. Galten am ersten und am letzten alten Tag verschiedene Preise oder
 * Befreiungen, ist ihr Betrag nicht bestimmbar: dann anhalten statt raten.
 * @param {any} rx
 * @param {(tag: string) => { stand: string, ohnePreis: boolean }} am  Preis und Befreiung der alten Zeilen an diesem Tag
 */
export function pruefeAltsystemStand(rx, am) {
  if (!altsystemEinheiten(rx).some((n) => n > 0)) return;
  const halt = (/** @type {string} */ grund) => Object.assign(new Error(`${grund} Bitte den Betrag über „Zuzahlung korrigieren“ selbst eintragen.`),
    { status: 422, code: 'ALTSYSTEM_BETRAG_OFFEN' });
  const erster = kalendertag(rx.behandlungsbeginn);
  if (!erster) throw halt('Der erste Behandlungstag im alten System fehlt, die Zuzahlung der alten Einheiten ist nicht bestimmbar.');
  const vermerk = leseImportVermerk(rx.hinweise);
  const letzter = vermerk?.letzterTag || vermerk?.uebernommenAm;
  if (am(erster).ohnePreis) throw halt(`Für den ersten Behandlungstag im alten System (${deutsch(erster)}) ist kein Vertragspreis hinterlegt.`);
  if (letzter && letzter > erster && am(erster).stand !== am(letzter).stand) {
    throw halt(`Zwischen dem ersten und dem letzten Behandlungstag im alten System (${deutsch(erster)} bis ${deutsch(letzter)}) hat sich der Preis oder die Befreiung geändert.`);
  }
}
