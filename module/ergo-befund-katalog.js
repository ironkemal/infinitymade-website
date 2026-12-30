/**
 * ergo-befund-katalog.js — Felder und Auswahlwerte des ergotherapeutischen Befunds.
 *
 * Nur eigene, allgemeine Begriffe: keine Testinhalte, keine Skalentexte, keine Auswertung.
 * Testnamen dienen allein der Nennung. Die Selbsteinschätzung 0–10 ist eine eigene Angabe.
 */

export const ERGO_FORM_VERSION = 1;

/** Vorgabe jedes Skalenfelds. „unauffällig“ ist nie vorausgewählt. */
export const NICHT_GEPRUEFT = 'nicht_geprueft';

export const SKALA4 = [
  { id: NICHT_GEPRUEFT, label: 'nicht geprüft' },
  { id: 'unauffaellig', label: 'unauffällig' },
  { id: 'leicht', label: 'leicht eingeschränkt' },
  { id: 'deutlich', label: 'deutlich eingeschränkt' },
];

export const TONUS = [
  { id: 'normal', label: 'normal' },
  { id: 'erhoeht', label: 'erhöht' },
  { id: 'vermindert', label: 'vermindert' },
  { id: 'wechselnd', label: 'wechselnd' },
];

export const BEREICHE = [
  { id: 'selbstversorgung', label: 'Selbstversorgung' },
  { id: 'produktivitaet', label: 'Produktivität (Arbeit, Haushalt, Schule)' },
  { id: 'freizeit', label: 'Freizeit' },
];

export const HILFE = [
  { id: 'selbststaendig', label: 'selbstständig' },
  { id: 'hilfsmittel', label: 'mit Hilfsmittel' },
  { id: 'anleitung', label: 'Anleitung oder Aufsicht' },
  { id: 'teilweise', label: 'teilweise Hilfe' },
  { id: 'voll', label: 'volle Hilfe' },
];

export const ZIEL_STAND = [
  { id: 'offen', label: 'offen' },
  { id: 'teilweise', label: 'teilweise' },
  { id: 'erreicht', label: 'erreicht' },
];

export const SOZIALFORM = [
  { id: 'einzel', label: 'Einzel' },
  { id: 'gruppe', label: 'Gruppe' },
];

export const DOMINANZ = [
  { id: 'rechts', label: 'rechts' },
  { id: 'links', label: 'links' },
  { id: 'beide', label: 'beide' },
];

/**
 * Zuschaltbare Blöcke. `diagnosegruppe` wählt den Block vor; `skala` sind die Felder mit SKALA4.
 */
export const BLOECKE = [
  {
    id: 'hand', label: 'Hand', diagnosegruppe: 'SB',
    skala: [
      { id: 'oedem', label: 'Ödem' },
      { id: 'narbe', label: 'Narbe' },
      { id: 'kraft', label: 'Kraft' },
      { id: 'feinmotorik', label: 'Feinmotorik und Greifen' },
      { id: 'sensibilitaet', label: 'Sensibilität' },
    ],
  },
  {
    id: 'neuro', label: 'Neuro und Entwicklung', diagnosegruppe: 'EN',
    skala: [
      { id: 'koordination', label: 'Koordination' },
      { id: 'gleichgewicht', label: 'Gleichgewicht' },
      { id: 'wahrnehmung', label: 'Wahrnehmung' },
      { id: 'aufmerksamkeit', label: 'Aufmerksamkeit' },
      { id: 'gedaechtnis', label: 'Gedächtnis' },
      { id: 'handlungsplanung', label: 'Handlungsplanung' },
      { id: 'orientierung', label: 'Orientierung' },
    ],
  },
  {
    id: 'psyche', label: 'Psyche', diagnosegruppe: 'PS',
    skala: [
      { id: 'antrieb', label: 'Antrieb' },
      { id: 'belastbarkeit', label: 'Belastbarkeit' },
      { id: 'stimmung', label: 'Stimmung' },
      { id: 'interaktion', label: 'Interaktion' },
      { id: 'tagesstruktur', label: 'Tagesstruktur' },
    ],
  },
];

/** Nur Namen zum Antippen, das Feld bleibt Freitext. */
export const TEST_VORSCHLAEGE = ['COPM', 'DASH', 'Nine-Hole-Peg-Test', 'Box-and-Block-Test', 'M-ABC-2', 'FEW-3'];

/** Höchstzahl je Liste (Betätigungsprobleme, Ziele, Testergebnisse). */
export const MAX_ZEILEN = 3;

/** Freiwillige Produktangaben zur temporären Schiene (Punkt 7, legal-1.md § 4). */
export const SCHIENE_CE = [
  { id: 'ja', label: 'ja' },
  { id: 'nein', label: 'nein' },
];

export const SCHIENE_EINORDNUNG = [
  { id: 'offen', label: 'offen' },
  { id: 'angepasst', label: 'angepasstes Serienprodukt' },
  { id: 'sonderanfertigung', label: 'Sonderanfertigung' },
];
