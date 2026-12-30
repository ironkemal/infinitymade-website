/**
 * api-backend/lib/heilmittel-items-pruefen.js
 *
 * Validiert heilmittel_items auf dem Server für Verordnungen / Muster 13.
 *
 * Regeln:
 * - null oder undefined -> gültig
 * - Kein Array -> 422
 * - Altes Podologie-Format (Strings oder Objekte ohne einheiten) -> bleibt unverändert gültig
 * - Strukturiertes Format mit Einheiten:
 *   - Maximal 3 Elemente
 *   - Jedes Element: {code: /^[A-Z0-9]{4,6}$/, einheiten: 1..60 (Ganzzahl), doppelbehandlung: bool, bezeichnung: string<=80}
 *   - Gleicher code darf nicht mehrfach vorkommen
 *   - Mehrere Heilmittel (>1) nur in Physiotherapie und Ergotherapie (physio, ergo und Varianten)
 *   - anzahl_einheiten = Summe aller Einheiten
 */

import { normalizeBereich } from '../billing/codes/fachbereich.js';
import { istSchienePosition } from './ergo-schiene.js';
import { pruefeBlankoHeilmittelAuswahl } from './ergo-blanko-behandlung.js';

export { normalizeBereich };

const RE_CODE = /^[A-Z0-9]{4,6}$/;

const EINZEL_FEHLER = 'Ungültige Anzahl der Behandlungseinheiten: ganze Zahl zwischen 1 und 60 erwartet.';

/**
 * @param {unknown} items
 * @param {{ therapie_bereich?: unknown, einzelEinheiten?: unknown, is_blanko?: boolean, diagnosegruppe?: unknown }} [opts]
 *   einzelEinheiten: `anzahl_einheiten` der Verordnung. Gilt nur, wenn keine Zeilen mit
 *   Einheiten kommen (ein Heilmittel) — dann dieselbe Grenze 1..60 wie je Zeile unten.
 *   Live-Gesamttest 10.12.2026 (B-06): einzeilig wurden 136 und 6136 still gespeichert,
 *   mehrzeilig kam für dieselbe Zahl 422.
 */
export function pruefeHeilmittelItems(items, { therapie_bereich, einzelEinheiten, is_blanko = false, diagnosegruppe } = {}) {
  const normBereichVorab = normalizeBereich(therapie_bereich);
  const dgNorm = String(diagnosegruppe ?? '').trim().toUpperCase().replace(/\s+/g, '').replace(/-?[A-D]$/, '');
  const hatEinheitenVorab = Array.isArray(items) && items.some(it => it && typeof it === 'object' && it.einheiten != null && String(it.einheiten).trim() !== '');
  if (normBereichVorab === 'ergo' && is_blanko && (!hatEinheitenVorab || ['SB1', 'PS3', 'PS4'].includes(dgNorm))) {
    const blankoRes = pruefeBlankoHeilmittelAuswahl(items, { diagnosegruppe });
    if (!blankoRes.ok) return { ok: false, status: blankoRes.status, error: blankoRes.error };
    return { ok: true, items: blankoRes.items, summeEinheiten: null };
  }
  const n = Number(einzelEinheiten);
  // Boolean statt fertigem Fehlerobjekt: die Rückgaben bleiben Objektliterale, sonst verliert
  // die abgeleitete Ergebnis-Union `status`/`items`/… (Typecheck, 11.12.2026).
  const einzelFehler = !(einzelEinheiten === null || einzelEinheiten === undefined || einzelEinheiten === ''
    || (Number.isInteger(n) && n >= 1 && n <= 60));
  if (items === null || items === undefined) {
    if (einzelFehler) return { ok: false, status: 422, error: EINZEL_FEHLER };
    return { ok: true, items: null, summeEinheiten: null };
  }

  if (!Array.isArray(items)) {
    return {
      ok: false,
      status: 422,
      error: 'Ungültiges Format für Heilmittel-Positionen: Array oder null erwartet.'
    };
  }

  if (items.length === 0) {
    if (einzelFehler) return { ok: false, status: 422, error: EINZEL_FEHLER };
    return { ok: true, items: null, summeEinheiten: null };
  }

  // Altes Podologie-Format prüfen:
  // Wenn Einträge Strings sind oder Objekte, bei denen KEIN Eintrag einheiten hat
  const hatEinheiten = items.some(it => it && typeof it === 'object' && it.einheiten != null && String(it.einheiten).trim() !== '');
  if (!hatEinheiten) {
    if (einzelFehler) return { ok: false, status: 422, error: EINZEL_FEHLER };
    return { ok: true, items, summeEinheiten: null, isLegacy: true };
  }

  if (items.length > 3) {
    return {
      ok: false,
      status: 422,
      error: 'Maximal 3 vorrangige Heilmittel zulässig.'
    };
  }

  const normBereich = normalizeBereich(therapie_bereich);
  if (items.length > 1 && normBereich !== 'physio' && normBereich !== 'ergo') {
    return {
      ok: false,
      status: 422,
      error: 'Mehrere vorrangige Heilmittel sind nur in der Physiotherapie und Ergotherapie zulässig.'
    };
  }

  const seenCodes = new Set();
  let summeEinheiten = 0;
  const bereinigt = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it || typeof it !== 'object' || Array.isArray(it)) {
      return {
        ok: false,
        status: 422,
        error: `Heilmittel an Position ${i + 1} ist kein gültiges Objekt.`
      };
    }

    const code = String(it.code || '').trim().toUpperCase();
    if (!RE_CODE.test(code)) {
      return {
        ok: false,
        status: 422,
        error: `Ungültige Positionsnummer „${it.code || ''}“ an Position ${i + 1}: 4 bis 6 alphanumerische Zeichen erwartet.`
      };
    }

    if (istSchienePosition(code)) {
      return {
        ok: false,
        status: 422,
        error: 'Temporäre Schienen gehören nicht in die Heilmittelzeilen, sondern in den Bereich „Schienen“ der Verordnung.'
      };
    }

    if (seenCodes.has(code)) {
      return {
        ok: false,
        status: 422,
        error: `Die Positionsnummer „${code}“ darf nicht mehrfach verordnet werden.`
      };
    }
    seenCodes.add(code);

    const einheiten = Number(it.einheiten);
    if (!Number.isInteger(einheiten) || einheiten < 1 || einheiten > 60) {
      return {
        ok: false,
        status: 422,
        error: `Ungültige Einheitenanzahl für Position „${code}“: ganze Zahl zwischen 1 und 60 erwartet.`
      };
    }
    summeEinheiten += einheiten;

    if (it.doppelbehandlung !== undefined && typeof it.doppelbehandlung !== 'boolean') {
      return {
        ok: false,
        status: 422,
        error: `Ungültiger Wert für Doppelbehandlung bei Position „${code}“: Boolean erwartet.`
      };
    }

    if (it.bezeichnung !== undefined && it.bezeichnung !== null) {
      if (typeof it.bezeichnung !== 'string' || it.bezeichnung.length > 80) {
        return {
          ok: false,
          status: 422,
          error: `Bezeichnung für Position „${code}“ darf maximal 80 Zeichen lang sein.`
        };
      }
    }

    bereinigt.push({
      code,
      einheiten,
      doppelbehandlung: Boolean(it.doppelbehandlung),
      ...(it.bezeichnung ? { bezeichnung: it.bezeichnung.trim() } : {})
    });
  }

  return {
    ok: true,
    items: bereinigt.length > 1 ? bereinigt : (bereinigt.length === 1 ? bereinigt : null),
    summeEinheiten
  };
}
