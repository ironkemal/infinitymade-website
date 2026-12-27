/**
 * logo-zeilen-termin.js — welcher Termin gehört zu welcher Heilmittelzeile einer Logopädie-Verordnung?
 *
 * Warum: Seit S3 stehen auf einer Verordnung bis zu drei Zeilen („5 × 30 Min“ und „5 × 45 Min“). Jeder Weg zum Termin
 * (Termindialog, Serie, offene Termine, Ziehen) braucht dieselbe Antwort: Welche Zeile passt, wie viel ist dort noch
 * offen, und dürfen zwei Einheiten auf einen Tag? Nur Rechnung, kein Netz, keine Oberfläche.
 * Zuerst benutzt: logo-termin.js, termin-verordnung.js, serie-verknuepfen.js, termin-aktionen.js.
 */

import { normalizeBereich } from './heilmittel-zeilen.js?v=20261226s3';
import { LOGO_TEXT, logoPosition, logoZeile, logoZeit, mehrereAmTag } from './logo-zeilen-regeln.js?v=20261226s3';
import { istAktiveSitzung } from './sitzung-aktiv.js?v=20261226s3';
import { istMehrfachItems, terminZiel, zeilenMenge } from './sitzung-abgleich.js?v=20261226s3';

/**
 * @typedef {object} LogoTerminZeile
 * @property {number} index
 * @property {string} name          „Einzel 45 Min“
 * @property {string | null} position
 * @property {number | null} minuten
 * @property {boolean} gruppe
 * @property {boolean} doppelt      verordnete Doppelbehandlung: ein Termin sind zwei Einheiten
 * @property {number} ziel          Termine, die diese Zeile hergibt
 * @property {number} vergeben
 * @property {any[]} offen          freie Einheiten, nach Nummer
 */

/** @param {any} rx */
export const istLogoVerordnung = (rx) => normalizeBereich(rx?.therapie_bereich) === 'logo';

/** Logopädie mit mehreren Heilmittelzeilen? @param {any} rx */
export const logoMehrzeilig = (rx) => istLogoVerordnung(rx) && istMehrfachItems(rx.heilmittel_items) && rx.heilmittel_items.length > 1;

const erledigt = (/** @type {any} */ s) => ['done', 'completed'].includes(s.status);

/**
 * @param {any} rx
 * @param {any[]} [sitzungen]  alle Sitzungen der Verordnung, mit `bookings(status)`
 * @returns {LogoTerminZeile[]}
 */
export function logoZeilen(rx, sitzungen = []) {
  const mehrere = logoMehrzeilig(rx);
  const items = mehrere ? rx.heilmittel_items : [istMehrfachItems(rx?.heilmittel_items) ? rx.heilmittel_items[0] : {
    code: rx?.heilmittel_position, bezeichnung: rx?.heilmittel, einheiten: rx?.anzahl_einheiten, doppelbehandlung: rx?.doppelbehandlung,
  }];
  const aktive = sitzungen.filter(istAktiveSitzung);
  return items.map((/** @type {any} */ it, /** @type {number} */ index) => {
    const z = logoZeile({ code: it?.code || it?.position, bezeichnung: it?.bezeichnung });
    const eigene = aktive.filter((s) => !mehrere || (s.heilmittel_index ?? 0) === index);
    const vergeben = eigene.filter((s) => erledigt(s) || !!s.booking_id).length;
    const doppelt = !!it?.doppelbehandlung;
    const ziel = Number(terminZiel(zeilenMenge(it), doppelt)) || 0;
    const frei = eigene.filter((s) => !erledigt(s) && !s.booking_id).sort((a, b) => a.session_number - b.session_number);
    return {
      index, doppelt, ziel, vergeben,
      name: z?.minuten ? `${z.gruppe ? 'Gruppe' : 'Einzel'} ${z.minuten} Min` : String(it?.bezeichnung || it?.code || `Heilmittel ${index + 1}`),
      position: logoPosition(z?.position || it?.code || it?.position), minuten: z?.minuten ?? null, gruppe: !!z?.gruppe,
      offen: frei.slice(0, Math.max(0, ziel - vergeben)),
    };
  });
}

/**
 * Die Zeile, zu der ein Termin gehört, oder null. Nie geraten: Passt keine Zeile oder passen zwei gleich gut, entscheidet
 * die Praxis. Die Leistung zählt vor der Dauer; die Gruppengröße steht nicht auf der Verordnung, darum genügt dort die Zeit.
 * @param {LogoTerminZeile[]} zeilen
 * @param {{ dienst?: any, minuten?: number | null, hausbesuch?: boolean }} termin  minuten: geplante Dauer; beim Hausbesuch steckt die Fahrt darin
 * @returns {LogoTerminZeile | null}
 */
export function zeileFuerTermin(zeilen, { dienst, minuten, hausbesuch }) {
  if (zeilen.length === 1) return zeilen[0];
  const eine = (/** @type {LogoTerminZeile[]} */ l) => (l.length === 1 ? l[0] : null);
  const position = logoPosition(dienst?.gkv_position_nr) || logoPosition(dienst?.code);
  if (position) {
    const zeit = logoZeit(position);
    return eine(zeilen.filter((z) => z.position === position))
      || (zeit ? eine(zeilen.filter((z) => z.minuten === zeit.minuten && z.gruppe === zeit.gruppe)) : null);
  }
  if (!minuten || hausbesuch) return null;
  return eine(zeilen.filter((z) => z.minuten && z.minuten * (z.doppelt ? 2 : 1) === minuten));
}

/**
 * Darf die Einheit auf diesen Tag? Ohne verordnete Doppelbehandlung ist die zweite Einheit derselben Zeile gesperrt, zwei
 * verschiedene Zeilen oder ein zweiter Doppeltermin brauchen eine Rückfrage. Bei ST3 sind mehrere am Tag vorgesehen.
 * @param {any} rx
 * @param {LogoTerminZeile[]} zeilen
 * @param {number} index            Zeile der neuen Einheit
 * @param {(number | null | undefined)[]} amSelbenTag  Zeilen der Einheiten, die an dem Tag schon stehen
 * @returns {{ halt?: string, frage?: string }}
 */
export function pruefeTag(rx, zeilen, index, amSelbenTag) {
  if (!amSelbenTag.length || mehrereAmTag({ diagnosegruppe: rx?.diagnosegruppe })) return {};
  const gleiche = zeilen.length === 1 || amSelbenTag.some((i) => i === index);
  if (gleiche && !zeilen[index]?.doppelt) return { halt: LOGO_TEXT.selberTag };
  return {
    frage: gleiche ? 'Für diesen Tag ist schon ein Doppeltermin geplant. Trotzdem noch einen eintragen?'
      : 'Für diesen Tag ist schon ein anderes Heilmittel dieser Verordnung geplant. Trotzdem eintragen?',
  };
}
