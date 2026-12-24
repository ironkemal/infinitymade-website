/**
 * menue-mitarbeiter.js — kurzes Menü für Behandelnde (Kemal, 24.12.2026, nach dem Buchner-Vergleich).
 *
 * Was man am Behandlungstag braucht, steht direkt in der Leiste; der Rest liegt zugeklappt unter „Weitere“.
 * Ordnet nur um: Rechte, module_visibility und Plan haben vorher entschieden (renderSidebar), kein Eintrag
 * kommt dazu, keiner fällt weg.
 *
 * Behandelnd = Recht „Anamnese“. Der Empfang (Gruppe „Sekreter“) hat es nicht und behält das gruppierte Menü,
 * weil er Rechnungen und Patientenpost täglich braucht. Inhaber:innen ebenso.
 */
import { hatRecht } from './mitarbeiter-rechte.js?v=20261224bd1';

/** Direkt sichtbar, in dieser Reihenfolge. Fahrtenbuch hat nur, wem es eigens freigegeben wurde. */
const DIREKT = ['overview', 'calendar', 'warteliste', 'kunden', 'verordnungen', 'fussstatus', 'fahrtenbuch'];

/** Sammelgruppe; nur Behandelnde haben Einträge darin, für alle anderen zeichnet renderSidebar sie nicht. */
export const GRUPPE_WEITERE = Object.freeze({
  id: 'weitere',
  labelDe: 'Weitere',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>',
});

/**
 * @template {{ id: string, group?: string, sidebarPosition?: string }} E
 * @param {E[]} eintraege  bereits nach Rechten gefiltert
 * @param {{ rolle?: string | null, rechte?: Record<string, boolean> | null }} person
 * @returns {E[]}
 */
export function menueFuerPerson(eintraege, { rolle, rechte }) {
  if (rolle !== 'employee' || !hatRecht(rechte, 'anamnese')) return eintraege;
  const direkt = DIREKT.flatMap((id) => eintraege.filter((e) => e.id === id)).map((e) => ({ ...e, sidebarPosition: 'top' }));
  const rest = eintraege.filter((e) => !DIREKT.includes(e.id))
    .map((e) => (e.sidebarPosition ? e : { ...e, group: GRUPPE_WEITERE.id }));
  return [...direkt, ...rest];
}
