/**
 * Temporäre Schienen in der Kassendatei der Ergotherapie (E7).
 *
 * Warum getrennt von physio-leistungszeilen.js: Eine Schiene ist zuzahlungsfrei und kein Behandlungstermin. Ihr
 * Abgabetag darf weder den ersten Behandlungstag (Blattgebühr) noch Pausen verschieben, und ein fehlender Betrag darf
 * die Zuzahlung am ersten Tag nicht aufhalten (Vertrag § 8, Anlage 2 B Abs. 4). Deshalb stehen Schienen nur in Datei
 * und Dateibetrag, nicht in Soll und Quittung.
 * Zuerst benutzt: mapPrescriptionToDtaShape (abrechnung.routes.js) und betraegeDerKassendatei (verordnung-soll.js).
 */
import { berlinHeute } from '../../lib/berlin-tag.js';
import { hatMotorischOderSensomotorisch, istSchienePosition, pruefeSchienenAbrechnung, schienePositionFuer } from '../../lib/ergo-schiene.js';
import { sperreErgo } from '../../lib/ergo-sperre.js';

const halt = (/** @type {string} */ message, /** @type {string} */ code, status = 422) => Object.assign(new Error(message), { status, code });
const abgabetag = (/** @type {any} */ sc) => String(sc?.abgegeben_am || '').slice(0, 10);

/** Sitzungen der Datei ohne Schienen, für alles, was Behandlungstage zählt. @template {{ positionsnummer?: unknown }} S @param {S[]} sessions @returns {S[]} */
export const ohneSchienen = (sessions) => (sessions || []).filter((s) => !istSchienePosition(s?.positionsnummer));

/**
 * Schienen als Leistungszeilen. Gleiche Position mit gleichem Betrag am selben Tag wird eine Zeile mit Anzahl
 * (Anlage 1 TP5 V21, EHE je Tag und Position).
 * @param {any} rx
 * @returns {Array<{ id: string, sessionId: string, done_at: string | null, code: string, anzahl: number, art: 'schiene', betrag_eur: number | null, session: { id: string, done_at: string | null } }>}
 */
export function schienenZeilen(rx) {
  /** @type {Map<string, any>} */
  const zeilen = new Map();
  for (const [i, sc] of (Array.isArray(rx?.schienen) ? rx.schienen : []).entries()) {
    const code = schienePositionFuer(sc, !!rx.is_blanko);
    const tag = abgabetag(sc) || null;
    const betrag_eur = Number.isInteger(sc?.betrag_cent) ? sc.betrag_cent / 100 : null;
    const schluessel = `${code}|${tag}|${betrag_eur}`;
    const da = zeilen.get(schluessel);
    if (da) { da.anzahl += 1; continue; }
    const id = `schiene:${i}`;
    zeilen.set(schluessel, { id, sessionId: id, done_at: tag, code, anzahl: 1, art: 'schiene', betrag_eur, session: { id, done_at: tag } });
  }
  return [...zeilen.values()];
}

/**
 * Hält die ganze Verordnung an, wenn eine Schiene so nicht in die Kassendatei darf (keine Teilabrechnung, § 18 Abs. 11).
 * @param {{ rx: any, fertig: any[], heute: string }} p  fertig: erbrachte Sitzungen
 */
export function haltBeiSchienen({ rx, fertig, heute }) {
  const schienen = Array.isArray(rx?.schienen) ? rx.schienen : [];
  if (!schienen.length) return;
  // Das Terminfenster speichert Schienen direkt in die Datenbank. Die Regel aus pruefeSchienenEingabe() muss deshalb auch hier halten.
  if (!hatMotorischOderSensomotorisch(rx)) {
    throw halt('Eine temporäre Schiene ist nur zusammen mit motorisch-funktioneller oder sensomotorisch-perzeptiver Behandlung abrechenbar. Bitte die Schiene in der Verordnung entfernen oder das Heilmittel prüfen.', 'SCHIENE_OHNE_HAUPTLEISTUNG');
  }
  const tagVon = (/** @type {any} */ s) => (s?.done_at && !Number.isNaN(Date.parse(s.done_at)) ? berlinHeute(new Date(s.done_at)) : '');
  const abschlusstag = [...fertig.map(tagVon), ...schienen.map(abgabetag)].filter(Boolean).sort().at(-1) || null;
  const { abrechenbar } = sperreErgo(rx, fertig, 'ergo');
  const abrechenbareTage = abrechenbar.map(tagVon).filter(Boolean);
  const pruefung = pruefeSchienenAbrechnung(schienen, {
    abschlusstag, blanko: !!rx.is_blanko, termine: abrechenbar.length, heute,
  });
  if (!pruefung.ok) throw halt(pruefung.message, pruefung.code, pruefung.status);

  /** @type {Map<string, number>} */
  const betragJeTag = new Map();
  for (const [i, sc] of schienen.entries()) {
    const tag = abgabetag(sc);
    // Wird danach noch abrechenbar behandelt, galt die Verordnung auch am Abgabetag. Sonst zählt der Abstand zum letzten Termin.
    if (!abrechenbareTage.some((t) => t >= tag)) {
      const probe = { done_at: `${tag}T12:00:00Z` };
      // Ein begründeter Zeitraum deckt auch eine Abgabe mittendrin: Er endet für diese Prüfung am Abgabetag.
      const unterbrechungen = (rx.unterbrechungen || []).map((/** @type {any} */ u) => (u.von < tag && tag < u.bis ? { ...u, bis: tag } : u));
      const { gesperrt, sperre } = sperreErgo({ ...rx, unterbrechungen }, [...fertig.filter((s) => tagVon(s) && tagVon(s) < tag), probe], 'ergo');
      if (gesperrt.includes(probe)) {
        if (String(sperre?.grund || '').startsWith('entlass')) {
          throw halt(`Schiene ${i + 1} wurde abgegeben, als die Verordnung nicht mehr gültig war. Sie kann nicht mit der Kasse abgerechnet werden.`, 'ERGO_SCHIENE_NACH_ABLAUF');
        }
        // § 7 Abs. 3a lässt nur Behandlungseinheiten verfallen. Für Schienen steht nichts im Vertrag.
        throw halt(`Schiene ${i + 1} wurde nach einer langen Pause abgegeben. Ob die Kasse sie dann bezahlt, ist nicht geregelt. Bitte bei der Krankenkasse nachfragen oder im Kasten „Termine“ den Grund der Pause eintragen.`, 'ERGO_SCHIENE_NACH_PAUSE');
      }
    }
    const schluessel = `${schienePositionFuer(sc, !!rx.is_blanko)}|${tag}`;
    const vorher = betragJeTag.get(schluessel);
    if (vorher !== undefined && vorher !== sc.betrag_cent) {
      throw halt('Zwei Schienen mit verschiedenen Beträgen am selben Tag: Wie sie in die Kassendatei gehören, ist nicht geregelt. Bitte vor der Abrechnung bei der Annahmestelle erfragen.', 'ERGO_SCHIENE_GLEICHER_TAG');
    }
    betragJeTag.set(schluessel, sc.betrag_cent);
  }
}
