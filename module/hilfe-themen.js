// @ts-check
/**
 * hilfe-themen.js — Themen der Hilfe („Wie geht das?“), reiner Text + Suche. Keine KI, kein Netz, kein Speicher.
 *
 * Regeln für neue Themen (31.12.2026):
 *  - Ein Schritt = eine Handlung, höchstens zwei kurze Sätze, keine Fremdwörter.
 *  - Kein Thema zu Installation, Wiederherstellung oder Server (konsey/KARARLAR.md 10.10.2026) → Support.
 *  - `ziel` ist ein CSS-Selektor. hilfe.test.js prüft, dass es ihn noch gibt; hilfe-probe.mjs, dass er sichtbar ist.
 *  - `schritteMobil` nur, wenn das Handy andere Knöpfe zeigt; `zielText` wählt dort die Zeile mit diesem Text.
 */
import { normalisiere } from './textbausteine.js?v=20261209f2';

/**
 * @typedef {{ text: string, tipp?: string, ziel?: string, zielText?: string }} HilfeSchritt
 * @typedef {{ id: string, titel: string, worte: string, panel?: string, einstellung?: string,
 *   nurInhaber?: boolean, nurKutu?: boolean, schritte: HilfeSchritt[], schritteMobil?: HilfeSchritt[] }} HilfeThema
 */

/** @type {HilfeThema[]} */
export const HILFE_THEMEN = [
  {
    id: 'drucker-druckt-nicht', titel: 'Der Drucker druckt nicht',
    worte: 'drucker druckt drucken ausdruck papier geht nicht verbindung verbinden offline leer kaputt',
    schritte: [
      { text: 'Schauen Sie zuerst auf den Drucker. Ist er an? Ist Papier drin? Leuchtet etwas rot?', tipp: 'Bei einem roten Licht steht der Grund meist auf der kleinen Anzeige am Drucker.' },
      { text: 'Schalten Sie den Drucker aus. Warten Sie 10 Sekunden. Schalten Sie ihn wieder an.' },
      { text: 'Drucken Sie jetzt etwas aus einem anderen Programm, zum Beispiel eine beliebige Internetseite.', tipp: 'Klappt das auch nicht? Dann liegt es am Drucker oder am Computer, nicht an Praxura. Weiter geht es mit „Drucker am Computer einrichten“.' },
      { text: 'Klappt es dort? Dann drücken Sie in Praxura noch einmal auf „Drucken“. Ein Druckfenster geht auf.' },
      { text: 'Schauen Sie im Druckfenster auf „Drucker“ oder „Ziel“. Steht dort „Als PDF speichern“ oder ein falscher Name? Wählen Sie Ihren Drucker aus.' },
      { text: 'Drücken Sie unten im Druckfenster auf „Drucken“.', tipp: 'Am Handy klappt das Drucken oft nicht. Nehmen Sie dafür bitte den Computer.' },
    ],
  },
  {
    id: 'drucker-einrichten', titel: 'Drucker am Computer einrichten (Windows)',
    worte: 'drucker einrichten anschliessen verbinden verbindung neu installieren hinzufuegen windows wlan',
    schritte: [
      { text: 'Schalten Sie den Drucker an. Er muss im selben WLAN sein wie der Computer oder mit einem Kabel daran hängen.' },
      { text: 'Klicken Sie unten auf das Windows-Zeichen und dann auf „Einstellungen“.' },
      { text: 'Klicken Sie links auf „Bluetooth und Geräte“ und dann auf „Drucker und Scanner“.' },
      { text: 'Klicken Sie auf „Gerät hinzufügen“. Warten Sie kurz, bis Ihr Drucker in der Liste steht.' },
      { text: 'Klicken Sie neben Ihrem Drucker auf „Hinzufügen“. Fertig!', tipp: 'Praxura benutzt die Drucker, die an diesem Computer eingerichtet sind. In Praxura selbst müssen Sie nichts einstellen.' },
    ],
  },
  {
    id: 'adresse-im-fenster', titel: 'Die Adresse sitzt falsch im Briefumschlag', panel: 'vorlagen',
    worte: 'brief umschlag fenster adresse verschoben verrutscht druck position kuvert',
    schritte: [
      { text: 'Tippen Sie auf „Druck“. Darunter klappt etwas auf.', ziel: '#vorlagenSettingsBtn' },
      { text: 'Tippen Sie auf „Druckeinstellungen“. Dort verschieben Sie die Adresse.', ziel: '#openDruckModalBtn' },
    ],
  },
  {
    id: 'termin-anlegen', titel: 'Einen neuen Termin eintragen', panel: 'calendar',
    worte: 'termin neu anlegen eintragen buchen vereinbaren kalender',
    schritte: [
      { text: 'Tippen Sie auf „+ Termin“. Ein Fenster geht auf.', ziel: '#calAddBookingBtn' },
      { text: 'Wählen Sie den Patienten, die Leistung und die Uhrzeit.' },
      { text: 'Tippen Sie auf „Speichern“. Der Termin steht jetzt im Kalender.', ziel: '#bkSaveBtn' },
    ],
    schritteMobil: [
      { text: 'Tippen Sie unten auf das Plus.', ziel: '.px-mobil-plus' },
      { text: 'Tippen Sie auf „Termin“. Ein Fenster geht auf.', ziel: '.px-blatt .px-blatt-zeile', zielText: 'Termin' },
      { text: 'Wählen Sie den Patienten, die Leistung und die Uhrzeit.' },
      { text: 'Tippen Sie auf „Speichern“. Der Termin steht jetzt im Kalender.', ziel: '#bkSaveBtn' },
    ],
  },
  {
    id: 'patient-anlegen', titel: 'Einen neuen Patienten anlegen', panel: 'kunden',
    worte: 'patient patientin kunde neu anlegen aufnehmen hinzufuegen erfassen',
    schritte: [
      { text: 'Tippen Sie auf das Plus. Ein Fenster geht auf.', ziel: '#leadAddBtn' },
      { text: 'Tragen Sie Vorname, Nachname und Geburtsdatum ein. Felder mit Stern müssen ausgefüllt sein.' },
      { text: 'Tippen Sie auf „Speichern“. Fertig!', ziel: '#leadSaveBtn' },
    ],
  },
  {
    id: 'verordnung-erfassen', titel: 'Eine Verordnung erfassen', panel: 'verordnungen',
    worte: 'verordnung rezept neu erfassen eingeben anlegen scannen foto muster 13',
    schritte: [
      { text: 'Legen Sie die Verordnung bereit. Tippen Sie dann auf das Plus.', ziel: '#vordNeueBtn' },
      { text: 'Folgen Sie dem Fenster und vergleichen Sie jede Angabe mit dem Papier.' },
      { text: 'Stimmt alles? Dann tippen Sie auf „Speichern“.', ziel: '#rzSaveBtn' },
    ],
  },
  {
    id: 'rechnung-schreiben', titel: 'Eine Rechnung schreiben', panel: 'rechnungen',
    worte: 'rechnung schreiben erstellen neu privat selbstzahler',
    schritte: [
      { text: 'Tippen Sie auf „Neue Rechnung“.', ziel: '#invNewBtn' },
      { text: 'Wählen Sie den Patienten und die Leistungen. Prüfen Sie den Betrag, bevor Sie speichern.' },
    ],
  },
  {
    id: 'rechnung-an-andere', titel: 'Rechnung an Eltern, Angehörige oder eine Firma', panel: 'rechnungen',
    worte: 'rechnungsempfänger abweichend andere person eltern mutter vater betreuer angehörige ehepartner firma arbeitgeber adresse',
    schritte: [
      { text: 'Tippen Sie auf „Neue Rechnung“ und wählen Sie den Patienten.', ziel: '#invNewBtn' },
      { text: 'Bei Privat- und Selbstzahlerrechnungen steht darunter „Rechnung geht an“. Tippen Sie auf den Knopf daneben und tragen Sie Name und Anschrift ein.' },
      { text: 'Für eine Firma brauchen Sie die Unterschrift der Patientin bzw. des Patienten. Das Blatt drucken Sie im selben Fenster.' },
    ],
  },
  {
    id: 'abwesenheit', titel: 'Urlaub oder Krankheit eintragen', panel: 'calendar',
    worte: 'urlaub krank krankheit abwesend abwesenheit frei fehlt mitarbeiter',
    schritte: [
      { text: 'Tippen Sie auf „Abwesenheit eintragen“.', ziel: '#calAddLeaveBtn' },
      { text: 'Wählen Sie die Person und die Tage. Speichern Sie.' },
    ],
    schritteMobil: [
      { text: 'Tippen Sie oben rechts auf dieses Zeichen.', ziel: '.px-kal-ansicht' },
      { text: 'Tippen Sie auf „Abwesenheit eintragen“.', ziel: '.px-blatt .px-blatt-zeile', zielText: 'Abwesenheit' },
      { text: 'Wählen Sie die Person und die Tage. Speichern Sie.' },
    ],
  },
  {
    id: 'mitarbeiter-anlegen', titel: 'Einen Mitarbeiter hinzufügen', panel: 'team', nurInhaber: true,
    worte: 'mitarbeiter kollege kollegin team neu hinzufuegen anlegen einladen zugang konto einrichtungscode',
    schritte: [
      { text: 'Tippen Sie auf „Mitarbeiter hinzufügen“.', ziel: '#teamAddBtn' },
      { text: 'Tragen Sie Vorname, Nachname und E-Mail ein.' },
      { text: 'Tippen Sie auf „Speichern“.', ziel: '#aeSaveBtn' },
      { text: 'Jetzt sehen Sie einen Einrichtungscode. Geben Sie ihn dem Mitarbeiter persönlich.', ziel: '#ecCodeDisplay', tipp: 'Der Code gilt 7 Tage. Es wird keine E-Mail verschickt.' },
      { text: 'Der Mitarbeiter öffnet die Anmeldung, wählt „Erstanmeldung mit Einrichtungscode“ und denkt sich selbst ein Passwort aus.' },
    ],
    schritteMobil: [
      { text: 'Tippen Sie auf „Mitarbeiter hinzufügen“.', ziel: '#panel-team .px-blatt-zeile', zielText: 'Mitarbeiter hinzufügen' },
      { text: 'Tragen Sie Vorname, Nachname und E-Mail ein.' },
      { text: 'Tippen Sie auf „Speichern“.', ziel: '#aeSaveBtn' },
      { text: 'Jetzt sehen Sie einen Einrichtungscode. Geben Sie ihn dem Mitarbeiter persönlich.', ziel: '#ecCodeDisplay', tipp: 'Der Code gilt 7 Tage. Es wird keine E-Mail verschickt.' },
      { text: 'Der Mitarbeiter öffnet die Anmeldung, wählt „Erstanmeldung mit Einrichtungscode“ und denkt sich selbst ein Passwort aus.' },
    ],
  },
  {
    id: 'mitarbeiter-passwort', titel: 'Ein Mitarbeiter hat sein Passwort vergessen', panel: 'team', nurInhaber: true,
    worte: 'passwort kennwort vergessen zuruecksetzen anmelden login geht nicht mitarbeiter einrichtungscode abgelaufen',
    schritte: [
      { text: 'Tippen Sie bei der Person auf „Passwort zurücksetzen“.', ziel: '.emp-neuer-code' },
      { text: 'Tippen Sie auf „Code erzeugen“. Das alte Passwort gilt dann nicht mehr.', ziel: '#confirmModalOk' },
      { text: 'Geben Sie der Person den neuen Code. Damit legt sie ein neues Passwort fest.', ziel: '#ecCodeDisplay', tipp: 'Der Code gilt 7 Tage.' },
    ],
    schritteMobil: [
      { text: 'Tippen Sie auf die Person, die ihr Passwort vergessen hat.' },
      { text: 'Tippen Sie auf „Passwort zurücksetzen“.', ziel: '#panel-team .px-blatt-zeile', zielText: 'Passwort zurücksetzen' },
      { text: 'Tippen Sie auf „Code erzeugen“. Das alte Passwort gilt dann nicht mehr.', ziel: '#confirmModalOk' },
      { text: 'Geben Sie der Person den neuen Code. Damit legt sie ein neues Passwort fest.', ziel: '#ecCodeDisplay', tipp: 'Der Code gilt 7 Tage.' },
    ],
  },
  {
    id: 'app-handy', titel: 'Praxura auf das Handy holen', einstellung: 'settingsMitarbeiterAppSection', nurInhaber: true,
    worte: 'app handy telefon smartphone iphone android qr code installieren tablet',
    schritte: [
      { text: 'Hier ist der QR-Code Ihrer Praxis. Öffnen Sie am Handy die Kamera und halten Sie sie auf den Code.', ziel: '#mitarbeiterAppQr' },
      { text: 'Tippen Sie am Handy auf den Link, der erscheint. Die Seite zeigt Ihnen jeden weiteren Schritt.', tipp: 'Android: Praxura-App aus dem Play Store. iPhone: Praxura kommt als Symbol auf den Startbildschirm.' },
      { text: 'Melden Sie sich am Handy mit denselben Daten an wie hier.' },
    ],
    schritteMobil: [
      { text: 'Öffnen Sie Praxura am Computer: Einstellungen, dann „Team“. Dort steht der QR-Code Ihrer Praxis.' },
      { text: 'Halten Sie die Handy-Kamera auf den Code und tippen Sie auf den Link. Die Seite zeigt Ihnen jeden weiteren Schritt.' },
    ],
  },
  {
    id: 'oeffnungszeiten', titel: 'Arbeitszeiten ändern', panel: 'hours',
    worte: 'oeffnungszeiten arbeitszeiten zeiten pause verfuegbarkeit sprechzeiten aendern',
    schritte: [
      { text: 'Tippen Sie in dieser Liste auf die Person, deren Zeiten Sie ändern möchten.', ziel: '#hoursListe' },
      { text: 'Ändern Sie die Uhrzeit beim passenden Tag.', ziel: '#hoursGrid' },
      { text: 'Tippen Sie auf „Speichern“.', ziel: '#hoursSaveBtn' },
    ],
  },
  {
    id: 'sicherung', titel: 'Ist meine Datensicherung gelaufen?', einstellung: 'settingsSystemSection', nurInhaber: true, nurKutu: true,
    worte: 'sicherung datensicherung backup daten sichern verloren',
    schritte: [
      { text: 'Suchen Sie hier die Zeile „Letzte Sicherung“. Dort steht, wann zuletzt gesichert wurde.', ziel: '#settingsSystemSection', tipp: 'Die Sicherung läuft jede Nacht von allein.' },
      { text: 'Steht dort „älter als erlaubt“ oder „Noch keine Sicherung“? Dann schreiben Sie uns bitte gleich.' },
    ],
  },
  {
    id: 'seite-laedt-nicht', titel: 'Praxura lädt nicht oder hängt',
    worte: 'laedt langsam haengt internet verbindung wlan fehler weiss leer geht nicht offline',
    schritte: [
      { text: 'Haben Sie gerade etwas geschrieben? Speichern Sie es zuerst, wenn das noch geht.' },
      { text: 'Laden Sie die Seite neu. Am Computer drücken Sie dafür die Taste F5.' },
      { text: 'Hängt es noch? Öffnen Sie eine andere Internetseite. Geht die auch nicht, liegt es am WLAN oder am Internet.' },
      { text: 'Geht die andere Seite, aber Praxura nicht? Dann schreiben Sie uns.' },
    ],
  },
];

const FUELL = new Set('ich wie wo was der die das den dem ein eine einen einem mein meine meinen ist sind kann man nicht und mit im in am an auf zu zum zur es bitte hilfe mir wir'.split(' '));

/** Tätigkeiten, die zu vielen Themen passen: zählen wenig, das Ding („Patient“, „Drucker“) entscheidet. */
const ALLGEMEIN = /^(neu(e|er|en|es|em)?|anlegen|lege|hinzufuegen|eintragen|erfassen|eingeben|erstellen|einrichten|aendern|geht|machen)$/;

/** Kleiner Tippfehler erlaubt (ein Zeichen anders, zu viel oder zu wenig), erst ab 5 Buchstaben. @param {string} a @param {string} b */
function fastGleich(a, b) {
  if (a.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const ra = a.slice(i), rb = b.slice(i);
  return ra.slice(1) === rb.slice(1) || ra === rb.slice(1) || ra.slice(1) === rb || (ra[0] === rb[1] && ra[1] === rb[0] && ra.slice(2) === rb.slice(2));
}

/** @param {string} w @param {string} kandidat */
function wortPunkte(w, kandidat) {
  if (w === kandidat) return 4;
  if (w.length >= 3 && kandidat.startsWith(w)) return 3;
  if (kandidat.length >= 4 && w.startsWith(kandidat)) return 2;
  return fastGleich(w, kandidat) ? 2 : 0;
}

/**
 * Bestes Thema zuerst. Ohne brauchbares Suchwort: alle Themen in der festen Reihenfolge.
 * @param {string} frage
 * @param {HilfeThema[]} [themen]
 */
export function sucheHilfe(frage, themen = HILFE_THEMEN) {
  const zerlege = (/** @type {string} */ t) => /** @type {string[]} */ (normalisiere(t).split(/[^a-z0-9]+/).filter(Boolean));
  const alle = zerlege(frage);
  const woerter = alle.filter((w) => !FUELL.has(w));
  if (!woerter.length) return alle.length ? [] : [...themen];
  return themen.map((thema, i) => {
    const titel = zerlege(thema.titel), worte = zerlege(thema.worte);
    let punkte = 0;
    for (const w of woerter) {
      const t = Math.max(0, ...titel.map((k) => wortPunkte(w, k))), s = Math.max(0, ...worte.map((k) => wortPunkte(w, k)));
      punkte += Math.max(t * 1.5, s) * (ALLGEMEIN.test(w) ? 0.25 : 1);
    }
    return { thema, punkte, i };
  }).filter((x) => x.punkte > 0).sort((a, b) => b.punkte - a.punkte || a.i - b.i).map((x) => x.thema);
}
