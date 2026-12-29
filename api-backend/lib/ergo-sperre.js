/**
 * Ergotherapie: erbrachte Sitzungen ohne die Termine, die nach einer Pause oder nach dem 12. Tag im Entlassmanagement
 * verfallen sind, und ohne alle, wenn der Beginn nach der Entlassung zu spät war. Die Regel steht in ergo-gueltigkeit.js, hier kommen nur Berliner Kalendertage und der letzte Tag im
 * alten Programm dazu. Browser: module/sitzung-abgleich.js `ergoSperre`.
 */
import { berlinHeute } from './berlin-tag.js';
import { altsystemEinheiten, leseImportVermerk } from './altsystem-vermerk.js';
import { teileErbrachte } from './ergo-gueltigkeit.js';

/** Berliner Kalendertag oder null. @param {string | null | undefined} t */
const tagVon = (t) => (!t || Number.isNaN(Date.parse(t)) ? null : berlinHeute(new Date(t)));

/**
 * Warum: Kassendatei, Zuzahlung, Mahnung und Hausbesuchsprüfung müssen dieselben Termine zählen.
 * Zuerst benutzt: billing/codes/physio-leistungszeilen.js und billing/zuzahlung/verordnung-soll.js.
 * @template {{ done_at?: string | null }} S
 * @param {any} rx  Zeile aus `prescriptions`
 * @param {S[]} sitzungen  erbrachte; Ausstehendes (`geplant`) und Einheiten aus dem alten System (`altsystem`) zählen
 *   nicht für die Pause. Nach einer Sperre fällt auch Ausstehendes weg: dort kommt keine abrechenbare Einheit mehr hinzu.
 * @param {string} bereich  Fachbereich (codes/fachbereich.js); alles außer 'ergo' bleibt unverändert
 * @param {string | null} [heute]  JJJJ-MM-TT, nur für Forderungen: Dann sperrt auch, was niemand mehr rechtzeitig erbringen
 *   kann (Rest nach dem 12. Tag im Entlassmanagement, Pause über 70 Tage). Datei und Planung lassen es weg.
 * @returns {{ abrechenbar: S[], gesperrt: S[], sperre: import('./ergo-gueltigkeit.js').Sperre | null }}  gesperrt: nur Erbrachtes
 */
export function sperreErgo(rx, sitzungen, bereich, heute = null) {
  if (bereich !== 'ergo' || (!sitzungen.length && !heute)) return { abrechenbar: sitzungen, gesperrt: [], sperre: null };
  const ohneTag = (/** @type {any} */ s) => !!(s.geplant || s.altsystem);
  const begonnen = altsystemEinheiten(rx).some((n) => n > 0);
  const { gesperrt, sperre } = teileErbrachte(rx, sitzungen.filter((s) => !ohneTag(s)), {
    tagVon, heute, letzterTagDavor: begonnen ? leseImportVermerk(rx?.hinweise)?.letzterTag ?? null : null,
    ersterTagDavor: begonnen ? tagVon(rx?.behandlungsbeginn) ?? '' : null,
  });
  if (!sperre) return { abrechenbar: sitzungen, gesperrt: [], sperre: null };
  // Beginn zu spät nach der Entlassung: Auch die Einheiten aus dem alten System gehören zur ungültigen Verordnung.
  const zu = new Set(sperre.grund === 'entlassbeginn' ? sitzungen.filter((s) => !(/** @type {any} */ (s)).geplant) : gesperrt);
  return { abrechenbar: sitzungen.filter((s) => !zu.has(s) && !(/** @type {any} */ (s)).geplant), gesperrt: [...zu], sperre };
}
