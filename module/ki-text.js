/**
 * ki-text.js — Bereinigung von KI-Entwürfen für Patientennachrichten (rein, testbar).
 *
 * Der Server umrahmt jede Anfrage-Nachricht selbst mit `Hallo {Vorname},` und
 * `Freundliche Grüße {Praxis}` (api-backend/lib/mail-entwurf.js, entwurfNachricht).
 * Schreibt das Modell trotzdem Anrede oder Grußformel, stünde beides doppelt in der
 * Mail. Diese Funktionen entfernen solche Zeilen, bevor der Text ins Feld kommt.
 */
'use strict';

const ANREDE_PRAEFIX = '(?:sehr\\s+geehrte[rn]?(?:/r)?|liebe[rn]?|hallo|guten\\s+(?:tag|morgen|abend)|moin|grüß\\s+gott)';
// Anrede + Name bis zum ersten Komma/Ausrufezeichen/Doppelpunkt; danach darf Text folgen.
const ANREDE_MIT_REST = new RegExp(`^\\s*${ANREDE_PRAEFIX}\\b[^,!:\\n]{0,60}[,!:]\\s*(.*)$`, 'i');
// Reine Anredezeile ohne Satzzeichen (z. B. "Guten Tag").
const ANREDE_NUR = new RegExp(`^\\s*${ANREDE_PRAEFIX}\\b[^,!:\\n]{0,40}$`, 'i');
const GRUSS_ZEILE = /^\s*(mit\s+(freundlichen|besten|herzlichen)\s+grüßen|freundliche\s+grüße|beste\s+grüße|herzliche\s+grüße|viele\s+grüße|liebe\s+grüße|schöne\s+grüße|ihr\s+praxisteam|ihre\s+praxis)\b[^\n]*$/i;

/**
 * Entfernt eine führende Anredezeile und einen abschließenden Grußblock.
 * Der Fließtext bleibt unverändert; mehrfache Leerzeilen am Rand fallen weg.
 * @param {string} text
 * @returns {string}
 */
export function bereinigeKiNachricht(text) {
  let zeilen = String(text || '').replace(/\r\n/g, '\n').split('\n');

  // Anrede nur ganz oben (erste nicht-leere Zeile). Steht Text in derselben Zeile
  // ("Sehr geehrte Frau Muster, wir schlagen …"), bleibt der Text erhalten.
  const erste = zeilen.findIndex(z => z.trim() !== '');
  if (erste !== -1) {
    const m = zeilen[erste].match(ANREDE_MIT_REST);
    if (m) {
      const rest = m[1].trim();
      zeilen = rest
        ? [rest.charAt(0).toUpperCase() + rest.slice(1), ...zeilen.slice(erste + 1)]
        : zeilen.slice(erste + 1);
    } else if (ANREDE_NUR.test(zeilen[erste])) {
      zeilen = zeilen.slice(erste + 1);
    }
  }

  // Gruß nur im letzten Block: ab der ersten Grußzeile alles abschneiden,
  // wenn danach höchstens 3 kurze Zeilen (Name/Praxis) folgen.
  for (let i = Math.max(0, zeilen.length - 4); i < zeilen.length; i++) {
    if (GRUSS_ZEILE.test(zeilen[i])) {
      const rest = zeilen.slice(i + 1).filter(z => z.trim() !== '');
      if (rest.every(z => z.trim().length <= 60)) {
        zeilen = zeilen.slice(0, i);
      }
      break;
    }
  }

  return zeilen.join('\n').trim();
}

/**
 * Baut die Vorschau, wie die Nachricht beim Patienten beginnt: Der Server setzt in beiden
 * Versandwegen (SMTP-Layout und Box-Mailentwurf) `Hallo {Vorname},` davor. Grußformel und
 * Praxisname ergänzt der Server je nach Weg selbst, sie stehen darum nicht in der Vorschau.
 * @param {{ text: string, vorname?: string }} opts
 * @returns {string}
 */
export function baueMailVorschau({ text, vorname = '' }) {
  const hallo = `Hallo ${String(vorname || '').trim()},`.replace(' ,', ',');
  return `${hallo}\n\n${String(text || '').trim()}`;
}
