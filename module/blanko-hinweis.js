// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf (Cache-Busting, siehe CLAUDE.md)
import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import { datumDe, alsISODatum } from './datum.js?v=20261001a';
import { blankoGueltigBis } from './ergo-gueltigkeit.js?v=20261230pp1';
import { istErgoBlankoDg, ERGO_BLANKO_TEXTE } from './katalog-regeln.js?v=20261230pp1';
import { renderBlankoAmpelHtml } from './ergo-blanko-behandlung.js?v=20261230pp1';
export { ladeBlankoAmpeln } from './ergo-blanko-behandlung.js?v=20261230pp1';

/**
 * Bewusst keine Vergütungsampel: Vertragsgrenzen und Zählbasis sind noch nicht
 * fachbereichsspezifisch bestätigt (Ops #291). Nullwerte sind kein Verbrauch 0.
 * Für Ergotherapie (§ 125a, E9a): zeigt Gültigkeitsdatum (16 Wochen) und den
 * ehrlichen Hinweis zur noch aktiven Abrechnungssperre.
 * Erster Einsatz: Rezeptkarten in der Patientenakte und Verordnungsansicht.
 *
 * @param {{ rezept_typ?: string|null, is_blanko?: boolean|null, gueltig_bis?: string|null, ausstellungsdatum?: string|null, therapie_bereich?: string|null, diagnosegruppe?: string|null }|null|undefined} rx
 * @param {number | any} [dokumentiert]
 * @param {Date} [heute]
 * @returns {string}
 */
export function renderBlankoHinweis(rx, dokumentiert = 0, heute = new Date()) {
  if (!rx || !(rx.rezept_typ === 'blanko' || rx.is_blanko === true)) return '';
  const anzahl = Number.isSafeInteger(dokumentiert) && dokumentiert >= 0 ? dokumentiert : null;
  const istErgo = rx.therapie_bereich ? /^ergo/i.test(String(rx.therapie_bereich)) : istErgoBlankoDg(rx.diagnosegruppe);
  // Nur ein echter Kalendertag darf in HTML gelangen, kein freier Rezepttext.
  const rohTag = typeof rx.gueltig_bis === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rx.gueltig_bis)
    ? rx.gueltig_bis
    : (istErgo ? (blankoGueltigBis(rx.ausstellungsdatum) || '') : '');
  const zeit = rohTag ? new Date(rohTag + 'T12:00:00Z') : null;
  const datum = zeit && !Number.isNaN(zeit.getTime()) && zeit.toISOString().slice(0, 10) === rohTag
    ? datumDe(rohTag) : '';
  const heuteTag = alsISODatum(heute);
  const resttage = datum && heuteTag
    ? Math.round((Date.parse(rohTag + 'T12:00:00Z') - Date.parse(heuteTag + 'T12:00:00Z')) / 86400000) : null;
  const frist = resttage === null ? '' : resttage < 0 ? ' (abgelaufen)' : ` (noch ${resttage === 1 ? '1 Tag' : `${resttage} Tage`})`;

  if (istErgo) {
    return `<div class="blanko-budget-card">
    <div class="blanko-budget-header">
      <strong>Blankoverordnung${datum ? `, gültig bis ${datum}` : ''}</strong>
      ${frist ? `<span>${frist.trim()}</span>` : ''}
    </div>
    <div data-blanko-ampel-rx="${String(/** @type {any} */ (rx).id ?? '').replace(/[^\w-]/g, '')}">${renderBlankoAmpelHtml(rx)}</div>
    <p>${ERGO_BLANKO_TEXTE.abrechnungSperre}.</p>
    ${anzahl === null ? '' : `<span>${anzahl}${fb(' Sitzung')}${anzahl === 1 ? '' : 'en'} dokumentiert</span>`}
  </div>`;
  }

  return `<div class="blanko-budget-card">
    <div class="blanko-budget-header">
      <strong>Blankoverordnung</strong>
      <span class="ampel-badge">Vergütungszone nicht geprüft</span>
      ${datum ? `<span>Gültig bis: ${datum}${frist}</span>` : ''}
    </div>
    <p>Vergütungszone nicht berechenbar: Bestätigte Vertragsgrenzen und eine geprüfte Zählbasis fehlen. Bitte vor der Abrechnung fachlich prüfen.</p>
    ${anzahl === null ? '' : `<span>${anzahl}${fb(' Sitzung')}${anzahl === 1 ? '' : 'en'} dokumentiert</span>`}
  </div>`;
}
