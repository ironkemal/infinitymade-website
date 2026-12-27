/**
 * anfrage-logo-texte.js — Beispieltexte der öffentlichen Terminanfrage für eine Logopädie-Praxis (S11).
 *
 * booking-request.html trägt Physio-Beispiele („Massage“, „Lumbago“, „WS2“) und das Wort „Rezept“. Für Logopädie
 * stehen dort neutrale Texte mit „Verordnung“. Andere Fachbereiche bleiben, wie sie sind.
 *
 * Erste Verwendung: booking-request.js, sobald der Fachbereich der Praxis bekannt ist.
 */

/** @type {[string, 'placeholder' | 'textContent', string][]} */
const TEXTE = [
  ['#leistungSuche', 'placeholder', 'Leistung suchen'],
  ['#gkvIcd10', 'placeholder', 'ICD-10-Code, falls bekannt'],
  ['#bgDiagnose', 'placeholder', 'Diagnose laut Unterlagen'],
  ['#gkvDiagnosegruppe', 'placeholder', 'Kürzel, falls bekannt'],
  ['#gkvDiagnosegruppeHinweis', 'textContent', 'Steht auf der Verordnung, meist als Kürzel.'],
  ['#pay-gkv .card-desc', 'textContent', 'z. B. AOK, TK, Barmer — mit Verordnung vom Arzt.'],
  ['#pay-selbst .card-desc', 'textContent', 'Ohne Verordnung vom Arzt.'],
];

/** @param {any} doc @param {string | null | undefined} bereich `public_praxis_sector` */
export function passeAnfrageTexteAn(doc, bereich) {
  if (!String(bereich || '').startsWith('logo')) return;
  for (const [wo, was, text] of TEXTE) {
    const e = doc.querySelector(wo);
    if (e) e[was] = text;
  }
}
