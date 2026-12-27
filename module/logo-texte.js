/**
 * logo-texte.js — feste Texte der App, die für Logopädie fachlich falsch wären (S11).
 *
 * Setzt außerdem `<html data-fachbereich="logo">`; daran lesen später gezeichnete Bausteine (Räume,
 * Zertifikats-Assistent) ab, dass sie kein Physio- oder Podo-Beispiel zeigen sollen.
 *
 * Erste Verwendung: dashboard.js beim Start, direkt nach applyI18n().
 */

const QUELLEN = 'Diese Software enthält Referenzdaten aus amtlichen und vertraglichen Quellen: '
  + 'ICD-10-GM (Bundesinstitut für Arzneimittel und Medizinprodukte, BfArM) · Kostenträgerdatei (GKV-Spitzenverband) · '
  + 'Vergütungssätze Stimm-, Sprech-, Sprach- und Schlucktherapie (Anlage 2 zum Vertrag nach § 125 Abs. 1 SGB V) · '
  + 'Heilmittel-Richtlinie und Diagnosegruppen (Gemeinsamer Bundesausschuss, G-BA). Maßgeblich ist stets die jeweils '
  + 'aktuelle, vom Herausgeber veröffentlichte Fassung, nicht der in dieser Software gespeicherte Datenbestand.';

/** @param {any} doc @param {string | null | undefined} sektor */
export function passeLogoTexteAn(doc, sektor) {
  if (sektor !== 'logopaedie') return;
  doc.documentElement.dataset.fachbereich = 'logo';
  const setze = (/** @type {string} */ id, /** @type {string} */ text) => { const e = doc.getElementById(id); if (e) e.textContent = text; };
  setze('settingsQuellenText', QUELLEN);
  const leer = doc.getElementById('notesEmpty');
  if (leer) { leer.removeAttribute?.('data-i18n'); leer.textContent = 'Links eine Person auswählen, um ihre Dokumentation zu öffnen.'; }
}
