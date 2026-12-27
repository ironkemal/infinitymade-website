// @ts-check
/**
 * leistungen-lagen.js — was einer Leistung noch fehlt, in den Zeilen der Startansicht.
 *
 * Warum eigene Datei: Beide Designs zeichnen die Seite „Leistungen“ selbst (leistungen-ansicht.js, leistungen-praxis.js),
 * die Zählung muss dieselbe sein. Interne Blocker brauchen weder Preis noch Online-Buchung und zählen nirgends mit.
 */
import { kostentraegerTyp } from './leistungen-liste.js?v=20261225bt2';

export const SRV_LAGEN = /** @type {Record<string, { titel: string, text: string, rot?: boolean }>} */ ({
  dauer: { titel: 'Ohne Behandlungsdauer', text: 'Kann so nicht gebucht werden', rot: true },
  preis: { titel: 'Ohne Preis', text: 'Preis für die Rechnung ergänzen' },
  offline: { titel: 'Nicht online sichtbar', text: 'Patienten sehen sie bei der Online-Anfrage nicht' },
});

/** @param {any} l @returns {string[]} Schlüssel aus SRV_LAGEN */
export function pruefLagen(l) {
  if (!l || kostentraegerTyp(l) === 'intern') return [];
  const cfg = l.price_config?.durations;
  const stufen = cfg ? Object.values(cfg).filter((/** @type {any} */ v) => v?.active).map((/** @type {any} */ v) => v.price) : l.duration_minutes || l.price != null ? [l.price] : [];
  return [
    ...(stufen.length ? [] : ['dauer']),
    ...(stufen.length && !stufen.some((p) => Number(p) > 0) ? ['preis'] : []),
    ...(l.online_buchbar === false ? ['offline'] : []),
  ];
}
