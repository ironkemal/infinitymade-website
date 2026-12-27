/**
 * vorlagen-logo.js — Vorlagentexte für Logopädie (S11).
 *
 * Die gesäten Standardtexte sprechen von Physiotherapie. Ersetzt wird beim Anzeigen und Drucken nur ein Text, der
 * noch wörtlich dem Standard entspricht; eigene Texte und die gespeicherten Zeilen bleiben unverändert. Erst wer
 * eine Vorlage selbst speichert, speichert den neuen Text mit. Der Druckweg im Backend hat dieselbe Regel in
 * api-backend/lib/vorlagen-logo.js.
 *
 * Erste Verwendung: module/vorlagen-ansicht.js und dashboard.js (Vorlagen).
 */

/** @type {Record<string, Record<string, [string, string]>>} Art → Feld → [Physio-Standard, Logo-Text] */
const ERSATZ = {
  rechnung_privat: { betreff: ['Rechnung für physiotherapeutische Leistungen', 'Rechnung für logopädische Leistungen'] },
  rezeptvorderseite: { praxis_zusatz: ['Physiotherapie & Manuelle Therapie', 'Logopädie'] },
};
const PLATZHALTER = /** @type {Record<string, string>} */ ({
  'Physiotherapie & Manuelle Therapie': 'Logopädie',
  'Rechnung für Physiotherapie': 'Rechnung für Logopädie',
  'Privatrechnung Physiotherapie': 'Privatrechnung Logopädie',
});

/**
 * @param {string} art @param {any} inhalt `content_json` @param {string | null | undefined} sektor
 * @returns {any}
 */
export function logoContent(art, inhalt, sektor) {
  if (sektor !== 'logopaedie' || !inhalt) return inhalt;
  const neu = { ...inhalt };
  for (const [feld, [alt, logo]] of Object.entries(ERSATZ[art] || {})) if (neu[feld] === alt) neu[feld] = logo;
  return neu;
}

/**
 * Standardvorlagen für ein neues Konto.
 * @template {{ vorlage_type: string, content_json: any }} T
 * @param {T[]} saat @param {string | null | undefined} sektor @returns {T[]}
 */
export function logoSeeds(saat, sektor) {
  if (sektor !== 'logopaedie') return saat;
  return saat.map((s) => ({ ...s, content_json: logoContent(s.vorlage_type, s.content_json, sektor) }));
}

/** Beispielzeilen der Vorschau (dashboard.js getVorlagenSampleHtml). @param {string | null | undefined} sektor */
export function vorlagenMusterZeilen(sektor) {
  const [a, b] = sektor === 'logopaedie' ? ['Logopädische Behandlung 45 Min.', 'Logopädische Behandlung 45 Min.'] : ['Krankengymnastik 30 Min.', 'Manuelle Therapie 30 Min.'];
  return [['05.05.2026', a], ['07.05.2026', b], ['12.05.2026', a]]
    .map(([tag, was]) => `<tr><td>${tag}</td><td>${was}</td><td class="num">15,00 €</td></tr>`).join('\n    ');
}

/** Platzhalter im Vorlagen-Formular. @param {any} wurzel @param {string | null | undefined} sektor */
export function passeVorlagenFelderAn(wurzel, sektor) {
  if (sektor !== 'logopaedie' || !wurzel) return;
  for (const feld of wurzel.querySelectorAll('[placeholder]')) feld.placeholder = PLATZHALTER[feld.placeholder] || feld.placeholder;
}
